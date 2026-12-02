// src/net/Peer.ts — satu koneksi WebRTC host↔klien dengan 2 DataChannel: 'r' reliable berurutan (JSON: lobby, event penting)
// dan 'u' UNRELIABLE tanpa urutan & tanpa retransmit (biner: perintah & snapshot) — paket hilang tidak menahan paket berikutnya
// (beda dengan WebSocket/TCP). Klien = pemrakarsa (membuat kanal + offer); host menjawab.
import type { SignalKind } from './Signaling';
import { blackbox } from '../core/BlackBox';
import { DEBUG } from '../core/debugGate';

/** Uji jaringan buruk (debug, di URL kedua sisi): ?netlag=ms&netjitter=ms&netloss=% — kirim ditunda (reliable tetap berurutan),
 *  paket unreliable dibuang acak. Ping ≈ 2 × netlag bila dipasang di host & klien. Hanya dev server / ?debug=1 (core/debugGate): di
 *  situs publik link room yang disisipi &netloss=90 dulu benar-benar merusak koneksi korban. */
const NETSIM = (() => {
  if (typeof location === 'undefined' || !DEBUG) return null;
  const q = new URLSearchParams(location.search);
  const lag = Number(q.get('netlag') ?? 0) || 0, jit = Number(q.get('netjitter') ?? 0) || 0, loss = (Number(q.get('netloss') ?? 0) || 0) / 100;
  return lag > 0 || jit > 0 || loss > 0 ? { lag, jit, loss } : null;
})();

/** Kandidat ICE yang ditahan sebelum deskripsi jarak jauh terpasang (koneksi sah: ±5–20) — banjir kandidat palsu lewat signaling
 *  tidak menumpuk tanpa batas. */
const ICE_PENDING_MAX = 64;

export class Peer {
  readonly pc: RTCPeerConnection;
  private rel: RTCDataChannel | null = null;
  private unr: RTCDataChannel | null = null;
  private pendingIce: RTCIceCandidateInit[] = [];
  private remoteSet = false;
  /** Pesan signaling diproses berurutan (offer/answer/ICE): offer/answer rusak yang datang duluan tidak mengunci yang sah, dan
   *  offer/answer setelah deskripsi jarak jauh terpasang (ulangan / palsu dari siapa pun di kanal) diabaikan. */
  private sigChain: Promise<unknown> = Promise.resolve();
  private descQueued = 0;
  private opened = false;
  private closed = false;
  private relAt = 0;   // NETSIM: jadwal kirim reliable terakhir (urutan dijaga)
  /** Batas pesan reliable MASUK (dipasang host untuk koneksi teman, lihat limitRel) — dicek SEBELUM JSON.parse. */
  private relMax = Infinity;
  private relRate = 0;
  private relBurst = 0;
  private relTokens = 0;
  private relT = 0;
  /** Pesan reliable masuk yang dibuang karena batas ukuran/laju (host memeriksa banjir yang berlanjut). */
  relDropped = 0;
  onOpen: (() => void) | null = null;
  onClose: (() => void) | null = null;
  onRel: ((msg: Record<string, unknown>) => void) | null = null;
  onUnr: ((buf: ArrayBuffer) => void) | null = null;

  constructor(readonly remoteId: string, private signal: (kind: SignalKind, data: unknown) => void, ice: RTCIceServer[],
    private readonly initiator: boolean) {
    this.pc = new RTCPeerConnection({ iceServers: ice });
    this.pc.onicecandidate = (ev) => { if (ev.candidate) this.signal('ice', ev.candidate.toJSON()); };
    this.pc.onconnectionstatechange = () => {
      const s = this.pc.connectionState;
      // kotak hitam: urutan status (connecting → connected → disconnected → failed …) menjelaskan putusnya koneksi
      blackbox.log('koneksi', `${this.initiator ? 'ke host' : 'dari teman'} ${remoteId.slice(0, 6)}: ${s}`);
      if (s === 'failed' || s === 'closed') this.close();
    };
    if (initiator) {
      this.attach(this.pc.createDataChannel('r', { ordered: true }));
      this.attach(this.pc.createDataChannel('u', { ordered: false, maxRetransmits: 0 }));
    } else this.pc.ondatachannel = (ev) => this.attach(ev.channel);
  }

  private attach(ch: RTCDataChannel) {
    ch.binaryType = 'arraybuffer';
    if (ch.label === 'r') {
      this.rel = ch;
      ch.onmessage = (ev) => {
        if (typeof ev.data !== 'string') return;
        // batas host (teman nakal): pesan kebesaran / kebanyakan dibuang sebelum diurai — dulu JSON sebesar apa pun diparse
        if (ev.data.length > this.relMax || !this.relTake()) { this.relDropped++; return; }
        let msg: unknown;
        try { msg = JSON.parse(ev.data); } catch { return; }   // pesan rusak dari jaringan: abaikan
        // penanganan pesan DI LUAR try: error di logika room/match = bug → tetap terlihat (konsol + kotak hitam), dulu ikut ditelan
        // sebagai "pesan rusak" sehingga keadaan bisa rusak diam-diam
        if (msg && typeof msg === 'object') this.onRel?.(msg as Record<string, unknown>);
      };
    } else {
      this.unr = ch;
      ch.onmessage = (ev) => { if (ev.data instanceof ArrayBuffer) this.onUnr?.(ev.data); };
    }
    ch.onopen = () => this.checkOpen();
    ch.onclose = () => this.close();
    this.checkOpen();
  }

  private checkOpen() {
    if (this.opened || this.rel?.readyState !== 'open' || this.unr?.readyState !== 'open') return;
    this.opened = true; this.onOpen?.();
  }

  get open() { return this.opened && !this.closed; }
  /** Data unreliable yang belum terkirim (byte) — host melewati snapshot bila jaringan klien tersumbat. */
  get backlog() { return this.unr?.bufferedAmount ?? 0; }

  /** Batas pesan reliable masuk: panjang maks (karakter JSON) + token bucket (pesan/detik, beruntun). Dipasang HOST untuk koneksi
   *  teman; klien tanpa batas (host mengirim 'save'/'start' yang besar). */
  limitRel(maxChars: number, rate: number, burst: number) {
    this.relMax = maxChars; this.relRate = rate; this.relBurst = burst; this.relTokens = burst; this.relT = performance.now();
  }
  private relTake(): boolean {
    if (this.relRate <= 0) return true;
    const now = performance.now();
    this.relTokens = Math.min(this.relBurst, this.relTokens + Math.max(0, now - this.relT) / 1000 * this.relRate);
    this.relT = now;
    if (this.relTokens < 1) return false;
    this.relTokens -= 1;
    return true;
  }

  /** Klien: buat offer. */
  async start() {
    if (!this.initiator) return;
    const offer = await this.pc.createOffer();
    await this.pc.setLocalDescription(offer);
    this.signal('offer', this.pc.localDescription?.toJSON() ?? offer);
  }

  /** Pesan signaling untuk koneksi ini (diproses berurutan). false = offer/answer tidak valid dan tidak ada deskripsi lain yang
   *  terpasang / mengantre (koneksi ini tidak akan pernah tersambung → host membuangnya segera). */
  onSignal(kind: SignalKind, data: unknown): Promise<boolean> {
    const desc = kind === 'offer' || kind === 'answer';
    if (desc) this.descQueued++;
    const run = this.sigChain.then(() => this.applySignal(kind, data)).then((ok) => {
      if (desc) this.descQueued--;
      return ok || this.remoteSet || this.descQueued > 0;
    });
    this.sigChain = run.catch(() => undefined);
    return run;
  }

  private async applySignal(kind: SignalKind, data: unknown): Promise<boolean> {
    if (this.closed) return false;
    try {
      if (kind === 'offer' && !this.initiator) {
        if (this.remoteSet) return true;   // ulangan / palsu: koneksi yang ada tetap
        await this.pc.setRemoteDescription(data as RTCSessionDescriptionInit);
        this.remoteSet = true; await this.flushIce();
        const ans = await this.pc.createAnswer();
        await this.pc.setLocalDescription(ans);
        this.signal('answer', this.pc.localDescription?.toJSON() ?? ans);
      } else if (kind === 'answer' && this.initiator) {
        if (this.remoteSet) return true;
        await this.pc.setRemoteDescription(data as RTCSessionDescriptionInit);
        this.remoteSet = true; await this.flushIce();
      } else if (kind === 'ice') {
        const c = data as RTCIceCandidateInit;
        if (this.remoteSet) await this.pc.addIceCandidate(c);
        else if (this.pendingIce.length < ICE_PENDING_MAX) this.pendingIce.push(c);
      }
      return true;
    } catch {
      // kandidat ICE rusak: abaikan (koneksi tetap bisa jalan); deskripsi rusak: koneksi tidak akan tersambung
      return kind === 'ice';
    }
  }

  private async flushIce() {
    const list = this.pendingIce; this.pendingIce = [];
    for (const c of list) { try { await this.pc.addIceCandidate(c); } catch { /* abaikan */ } }
  }

  sendRel(msg: Record<string, unknown>) {
    if (this.rel?.readyState !== 'open') return;
    const data = JSON.stringify(msg);
    if (!NETSIM) { this.rel.send(data); return; }
    const now = performance.now(), at = Math.max(this.relAt, now + NETSIM.lag + Math.random() * NETSIM.jit);
    this.relAt = at;
    setTimeout(() => { if (this.rel?.readyState === 'open') this.rel.send(data); }, at - now);
  }

  sendUnr(buf: ArrayBuffer) {
    if (this.unr?.readyState !== 'open') return;
    if (!NETSIM) { this.unr.send(buf); return; }
    if (Math.random() < NETSIM.loss) return;
    setTimeout(() => { if (this.unr?.readyState === 'open') this.unr.send(buf); }, NETSIM.lag + Math.random() * NETSIM.jit);
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    try { this.rel?.close(); this.unr?.close(); this.pc.close(); } catch { /* sudah tertutup */ }
    this.onClose?.();
  }
}
