// src/net/Session.ts — sesi room online. HOST: mendengar kode room di signaling, menerima teman (WebRTC), room (Lobby) dipegang
// host & disiarkan ke klien; aksi klien (pindah tim, siap, loadout, keluar) divalidasi host. KLIEN: bergabung lewat kode, menerima
// cermin room, mengirim aksi. Saat match: biner perintah/snapshot lewat kanal unreliable; event penting lewat kanal reliable.
// Keamanan (QA 2026-12-02 — signaling TANPA autentikasi: siapa pun yang tahu kode room bisa membaca kanal & memalsukan `from`):
//  • bergabung ulang dengan pid lama wajib membawa BUKTI milik tab pemain itu (rahasia per tab, lihat tabSecret / rejoinKey) — dulu
//    cukup pid: orang lain merebut slot & nama pemain, pemilik & perebut saling tendang tanpa henti
//  • host: koneksi tertunda & laju koneksi baru dibatasi, offer hanya dari id yang sudah diberi welcome, 'bye' signaling diabaikan,
//    pesan & aksi teman dibatasi (ukuran + laju), aksi tanpa perubahan tidak disiarkan
//  • klien: hanya welcome / deny yang DITUJUKAN ke dirinya; deny ditahan sebentar (welcome host asli dalam jendela itu menang)
//  • ping diukur dengan nonce acak (dulu stempel waktu yang digemakan klien → ping palsu ±0 → pengganti host pertama)
import { cleanVariant, type Variant } from '../entities/variants';
import { Lobby, cleanName } from '../game/Lobby';
import { RateLimit } from '../game/Chat';
import { cleanLoadout, type Loadout } from '../combat/Loadout';
import { Peer } from './Peer';
import { MSG, decodeCommands, decodeSnapshot, msgType, type Command, type Snapshot } from './protocol';
import { randomHex, type SignalMsg, type Signaling } from './Signaling';
import type { Team } from '../entities/BlockyCharacter';
import { XCFG } from '../config/extraConfig';
import { parsePlan, type Plan } from './Migration';

export interface Profile { name: string; variant: Variant; weapon: string; scope: string; pistol: string; pscope: string; melee: string; mobile?: boolean }
export type JoinFail = 'notfound' | 'full' | 'started' | 'timeout' | 'failed';

export { cleanLoadout };

// ───────────────────────────── batas host (angka teknis jaringan, bukan gameplay)
/** Koneksi tertunda (welcome terkirim / offer diterima, belum 'join') maksimal sekaligus = isi room penuh: saat pindah host SEMUA
 *  teman menyambung ulang bersamaan (batas lebih kecil menahan sebagian → pengganti berikutnya bisa naik jadi host tandingan). Dulu
 *  tanpa batas: 520 offer palsu → 496 RTCPeerConnection macet + "Cannot create so many PeerConnections" → gabung sah gagal. */
export const PENDING_MAX = 2 * XCFG.lobby.teamSize;
/** Jatah koneksi baru (diambil saat welcome): PENDING_MAX beruntun lalu 1 tiap PEER_REFILL detik — Chrome baru melepas
 *  RTCPeerConnection yang ditutup saat GC. Jatah habis → hello tidak dijawab dulu (klien mengulang hello tiap helloEvery). */
const PEER_REFILL = 1;
/** Balasan signaling host (welcome / deny): 30 beruntun lalu 1 tiap 0.1 s — banjir hello tidak membuat host membanjiri kanal. */
const REPLY_BURST = 30, REPLY_REFILL = 0.1;
/** welcome ke id yang sama dikirim ulang paling cepat tiap … ms (hello yang hilang diulang klien tiap helloEvery). */
const WELCOME_GAP_MS = 500;
/** Pesan reliable dari teman: panjang JSON maks (pesan sah terbesar = 'join' ±0.4 KB / chat ≤ 400 huruf) & laju (pesan per detik,
 *  beruntun) — dicek di Peer SEBELUM JSON.parse. Klien tidak membatasi host (cadangan 'save' / susunan 'start' bisa besar). */
export const REL_MAX_CHARS = 16384;
const REL_RATE = 30, REL_BURST = 60;
/** Aksi room ('act': tim, siap, loadout, chat, AFK) per teman: 8 beruntun lalu 1 tiap 1/6 s. Dulu SETIAP aksi menyiarkan room &
 *  menggambar ulang layar room host + semua teman tanpa batas (400 aksi → host hanya 21 frame dalam 4 s). */
export const ACT_BURST = 8;
export const ACT_REFILL = 1 / 6;
/** Aksi KEADAAN: saat jatah habis yang terakhir per jenis disimpan & diterapkan begitu jatah pulih — keadaan akhir teman (loadout,
 *  siap, tim, AFK) tidak pernah hilang, hanya siarannya yang dibatasi. Chat yang lewat batas dibuang (punya batas & umpan balik sendiri). */
const STATE_ACTS: ReadonlySet<string> = new Set(['team', 'ready', 'loadout', 'afk']);
/** Teman yang terus melewati batas pesan ±10 s (putaran ping berturut-turut) dikeluarkan. */
const FLOOD_ROUNDS = Math.max(1, Math.ceil(10 / XCFG.net.pingEvery));
/** Jeda sebelum koneksi ditutup setelah pesan terakhirnya (kicked / deny) agar pesan itu sempat terkirim. */
const FLUSH_MS = 150;
/** Deskripsi SDP dari kanal: bentuk wajar dulu sebelum RTCPeerConnection dibuat. */
const SDP_MAX = 32768;
const PID_RE = /^p\d{1,6}$/;

const isDesc = (d: unknown, type: 'offer' | 'answer'): boolean => {
  const r = d as Record<string, unknown> | null;
  return !!r && typeof r === 'object' && r.type === type && typeof r.sdp === 'string' && r.sdp.length > 0 && r.sdp.length <= SDP_MAX;
};

// ───────────────────────────── bukti bergabung ulang
const SECRET_KEY = 'studwarfare.rejoinsec.v1';
const SECRET_RE = /^[0-9a-f]{32}$/;
/** Bukti di pesan 'join': SHA-256 heksadesimal (64) atau rahasia mentah (32 — tanpa Web Crypto subtle). */
const KEY_RE = /^(?:[0-9a-f]{32}|[0-9a-f]{64})$/;
let secretMem = '';

/** Rahasia bergabung ulang milik TAB ini: 128 bit acak kripto, dibuat sekali & disimpan di sessionStorage (bertahan saat refresh →
 *  tiket "Kembali ke match" tetap mengembalikan slot lama; ikut tersalin bila tab diduplikasi — tab baru itu mengambil alih & tab lama
 *  berhenti; hilang saat tab ditutup). Penyimpanan diblokir → hanya di memori halaman (pindah host tetap jalan). localStorage tetap
 *  khusus settings. */
export function tabSecret(): string {
  if (secretMem) return secretMem;
  let s: string | null = null;
  try { s = typeof sessionStorage === 'undefined' ? null : sessionStorage.getItem(SECRET_KEY); } catch { s = null; }
  if (!s || !SECRET_RE.test(s)) {
    s = randomHex(16);
    try { if (typeof sessionStorage !== 'undefined') sessionStorage.setItem(SECRET_KEY, s); } catch { /* penyimpanan penuh / diblokir */ }
  }
  secretMem = s;
  return s;
}

/** Bukti kepemilikan pid untuk SATU host: SHA-256("sw-rejoin|" + id signaling host + "|" + rahasia tab), heksadesimal. Rahasia mentah
 *  tidak pernah keluar dari tab & tidak pernah lewat signaling (hanya di pesan 'join' lewat WebRTC terenkripsi); bukti yang diterima
 *  host palsu (id signaling lain) tidak berlaku di host asli. Tanpa Web Crypto subtle (halaman http non-localhost) → rahasia apa adanya. */
export async function rejoinKey(hostId: string, secret: string): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) return secret;
  try {
    const d = new Uint8Array(await subtle.digest('SHA-256', new TextEncoder().encode('sw-rejoin|' + hostId + '|' + secret)));
    let s = '';
    for (const x of d) s += x.toString(16).padStart(2, '0');
    return s;
  } catch { return secret; }
}

/** Bukti dari jaringan → heksadesimal sah atau null. */
export const cleanKey = (v: unknown): string | null => (typeof v === 'string' && KEY_RE.test(v) ? v : null);

/** Bandingkan bukti tanpa berhenti di karakter pertama yang beda (waktu tidak membocorkan awalan yang benar). */
export function sameKey(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

/** Keputusan host atas 'join' bergabung ulang (murni, diuji). rec = bukti tercatat untuk pid itu di host INI (undefined = belum ada:
 *  host baru hasil pindah host / pid dari host lama → bukti pertama yang datang dicatat; kode room baru hanya diketahui anggota lewat
 *  pesan 'plan'), key = bukti yang dibawa. 'deny' = orang lain yang tahu kode room & pid → ditolak, koneksi pemilik tidak diganggu. */
export function rejoinVerdict(rec: string | undefined, key: string | null): 'ok' | 'record' | 'deny' {
  if (rec === undefined) return key ? 'record' : 'ok';
  return key !== null && sameKey(rec, key) ? 'ok' : 'deny';
}

const nonceBuf = new Uint32Array(1);
/** Nonce ping acak (0 … 2³¹−1): klien tidak bisa menebak & membalas sebelum menerima ping. */
function pingNonce(): number {
  const c = globalThis.crypto;
  if (c && typeof c.getRandomValues === 'function') c.getRandomValues(nonceBuf);
  else nonceBuf[0] = Math.floor(Math.random() * 0xffffffff);
  return nonceBuf[0] >>> 1;
}

// ───────────────────────────── HOST
export interface HostHooks {
  lobby(): Lobby | null;
  inMatch(): boolean;
  onLobbyChanged(): void;
  onCommands(pid: string, cmds: Command[]): void;
  /** Pemain terputus / keluar (room: sudah dikeluarkan dari Lobby; match: slot diambil alih bot). left = keluar dengan sengaja. */
  onPeerLeft(pid: string, left: boolean): void;
  /** Pemain mengganti loadout/karakter (room: sudah dicatat di Lobby; match: berlaku pada spawn berikutnya). */
  onLoadout(pid: string, lo: Loadout, variant: Variant): void;
  /** Ping teman diperbarui (tiap XCFG.net.pingEvery detik). */
  onPings(): void;
  /** Pemain lama (pid sudah ada di room, bukan pemain lokal, sedang tidak tersambung) boleh bergabung ulang — juga di tengah
   *  match (sambung ulang setelah koneksi putus / pindah host). Buktinya diperiksa NetHost (rejoinVerdict). */
  canRejoin(pid: string): boolean;
  /** Pemain bergabung ulang dengan pid lamanya. Match berjalan → Game mengirim susunan + cadangan untuk melanjutkan. */
  onPeerRejoined(pid: string): void;
  /** Teman melapor AFK (pause / tab tersembunyi ≥ afkAfter detik) atau kembali. */
  onAfk(pid: string, on: boolean): void;
  /** Host baru hasil pindah host bertemu host lain di kode yang sama dengan klaim lebih kuat → mengalah ke pemenang (pid). */
  onYield?(winner: string): void;
  /** Teman mengirim chat (mentah dari jaringan — Game memvalidasi, membatasi laju & meneruskan ke penerima). */
  onChat?(pid: string, scope: unknown, text: unknown, quick: boolean): void;
  /** Paket suara dari teman (biner MSG.VOICE; Game/VoiceSystem memvalidasi & meneruskan ke penerima yang berhak). */
  onVoice?(pid: string, buf: ArrayBuffer): void;
}

/** Klaim host baru hasil pindah host (disiarkan di signaling): lebih banyak teman tersambung menang; seri → urutan pengganti
 *  lebih awal; seri → pid. Murni (diuji). */
export interface HostClaim { pid: string; rank: number; peers: number }
export function claimBeats(a: HostClaim, b: HostClaim): boolean {
  return a.peers !== b.peers ? a.peers > b.peers : a.rank !== b.rank ? a.rank < b.rank : a.pid < b.pid;
}
export function parseClaim(d: unknown): HostClaim | null {
  const r = d as Record<string, unknown> | null;
  if (!r || typeof r !== 'object' || typeof r.pid !== 'string' || !PID_RE.test(r.pid)) return null;
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : -1);
  return { pid: r.pid, rank: n(r.rank), peers: Math.max(0, n(r.peers)) };
}

/** Satu koneksi teman di host. rtt = ping terhaluskan (ms), −1 = belum terukur. */
interface HostPeer {
  peer: Peer; pid: string | null; rtt: number; left?: boolean;
  /** Dibuang (diganti koneksi baru pemilik pid / 'join' ditolak / kedaluwarsa): semua pesannya diabaikan sampai tertutup. */
  dead?: boolean;
  /** Batas aksi room + jumlah aksi & pesan yang dibuang (deteksi banjir berkelanjutan di putaran ping). */
  acts: RateLimit; actDrops: number; dropsSeen: number; floodRounds: number;
  /** Aksi keadaan terakhir per jenis yang menunggu jatah (lihat STATE_ACTS) + pengatur waktunya. */
  late: Map<string, Record<string, unknown>> | null; lateTimer: ReturnType<typeof setTimeout> | null;
  /** Ping: nonce & waktu kirim dua putaran terakhir (balasan telat satu putaran tetap dihitung); live = belum dibalas. */
  pingId: number; pingAt: number; pingLive: boolean; pingId2: number; pingAt2: number; pingLive2: boolean;
  /** Batas waktu koneksi tertunda (belum 'join'). */
  expire: ReturnType<typeof setTimeout> | null;
}

export class NetHost {
  private readonly peers = new Map<string, HostPeer>();
  /** id signaling yang sudah diberi welcome (jatah koneksi tertunda): batas waktu offer-nya & waktu welcome terakhir (ms). */
  private readonly welcomed = new Map<string, { until: number; sent: number }>();
  /** Bukti bergabung ulang per pid — HANYA di memori host ini (tidak ikut toState / rencana / cadangan / siaran apa pun). */
  private readonly keys = new Map<string, string>();
  private readonly peerRate = new RateLimit(PENDING_MAX, PEER_REFILL);
  private readonly replyRate = new RateLimit(REPLY_BURST, REPLY_REFILL);
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  /** Host baru hasil pindah host: pid & urutan pengganti kita (null = host pembuat room — kodenya baru, tidak mungkin bentrok). */
  claim: { pid: string; rank: number } | null = null;
  private claimTimer: ReturnType<typeof setInterval> | null = null;
  private yielded = false;
  constructor(readonly sig: Signaling, private hooks: HostHooks, private ice: RTCIceServer[]) {}

  async open(code: string) {
    await this.sig.join(code, (m) => this.onSignal(m));
    this.pingTimer ??= setInterval(() => this.pingRound(), XCFG.net.pingEvery * 1000);
    if (this.claim) { this.beacon(); this.claimTimer ??= setInterval(() => this.beacon(), XCFG.net.claimEvery * 1000); }
  }

  private myClaim(): HostClaim | null { return this.claim ? { ...this.claim, peers: this.connected } : null; }
  /** Siarkan klaim host di kanal room (dua pengganti yang naik bersamaan saling menemukan). */
  private beacon() { const c = this.myClaim(); if (c && !this.yielded) this.sig.send('*', 'host', c); }

  /** Ping: nonce acak ke tiap teman (dibalas apa adanya → RTT dari waktu kirim yang dicatat host), lalu siarkan ping terakhir semua
   *  teman. Sekalian: teman yang terus membanjiri host (pesan/aksi dibuang di setiap putaran selama ±10 s) dikeluarkan. */
  private pingRound() {
    const now = performance.now();
    for (const e of this.peers.values()) {
      if (!e.pid || e.dead) continue;
      const drops = e.peer.relDropped + e.actDrops;
      e.floodRounds = drops > e.dropsSeen ? e.floodRounds + 1 : 0;
      e.dropsSeen = drops;
      if (e.floodRounds >= FLOOD_ROUNDS) { console.warn('[net] teman membanjiri host dengan pesan — dikeluarkan:', e.pid); this.kickEntry(e); continue; }
      if (!e.peer.open) continue;
      const id = pingNonce();
      e.pingId2 = e.pingId; e.pingAt2 = e.pingAt; e.pingLive2 = e.pingLive;
      e.pingId = id; e.pingAt = now; e.pingLive = true;
      e.peer.sendRel({ t: 'png', id });
    }
    const p = this.pings();
    if (Object.keys(p).length) { this.sendAll({ t: 'pings', p }); this.hooks.onPings(); }
  }

  /** Ping tiap teman terhubung (ms, dibulatkan). */
  pings(): Record<string, number> {
    const out: Record<string, number> = {};
    for (const e of this.peers.values()) if (e.pid && e.peer.open && e.rtt >= 0) out[e.pid] = Math.round(e.rtt);
    return out;
  }
  ping(pid: string): number | null { for (const e of this.peers.values()) if (e.pid === pid && e.rtt >= 0) return Math.round(e.rtt); return null; }

  /** Jumlah teman terhubung (sudah masuk room). */
  get connected() { let n = 0; for (const e of this.peers.values()) if (e.pid && e.peer.open) n++; return n; }

  /** Koneksi tertunda (sudah offer, belum 'join'). */
  private pending() { let n = 0; for (const e of this.peers.values()) if (!e.pid && !e.dead) n++; return n; }

  private onSignal(m: SignalMsg) {
    if (m.kind === 'host') {
      const other = parseClaim(m.data), mine = this.myClaim();
      if (!other || !mine || this.yielded || other.pid === mine.pid) return;
      if (claimBeats(other, mine)) { this.yielded = true; this.hooks.onYield?.(other.pid); }
      else this.beacon();   // kita menang → segera beri tahu (yang kalah tidak perlu menunggu siaran berikutnya)
      return;
    }
    const now = performance.now();
    if (m.kind === 'hello') {
      const L = this.hooks.lobby();
      if (!L || this.peers.has(m.from)) return;
      // pemain lama yang bergabung ulang (pid-nya masih di room) dijawab — juga di tengah match / room penuh; buktinya diperiksa
      // saat 'join' (rahasia tidak pernah lewat signaling)
      const rj = (m.data as { rejoin?: unknown } | null | undefined)?.rejoin;
      const back = typeof rj === 'string' && this.rejoinable(rj);
      if (!back && (this.hooks.inMatch() || L.full)) { this.reply(m.from, 'deny', this.hooks.inMatch() ? 'started' : 'full', now); return; }
      this.welcome(m.from, L.code, now);
      return;
    }
    if (m.kind === 'offer') {
      const e = this.peers.get(m.from);
      // offer ulangan untuk koneksi yang ada: Peer mengabaikannya bila deskripsi jarak jauh sudah terpasang
      if (e) { if (!e.dead) void e.peer.onSignal('offer', m.data); return; }
      // tanpa welcome dari host ini (banjir offer buta) / bentuk rusak → tidak ada RTCPeerConnection yang dibuat
      const w = this.welcomed.get(m.from);
      if (!w || w.until <= now || !isDesc(m.data, 'offer')) return;
      this.welcomed.delete(m.from);
      this.accept(m.from, m.data);
    } else if (m.kind === 'ice') {
      const e = this.peers.get(m.from);
      if (e && !e.dead) void e.peer.onSignal('ice', m.data);
    }
    // 'bye' signaling DIABAIKAN: `from` bisa dipalsukan siapa pun di kanal (dulu memutus teman mana pun ≤ 0.8 s). Keluar sah lewat
    // pesan reliable 'leave' / koneksi WebRTC tertutup; koneksi tertunda yang ditinggal kedaluwarsa sendiri (connectTimeout).
  }

  /** Jawab hello: jatah koneksi tertunda dicatat untuk id ini (offer-nya diterima sampai connectTimeout). Jatah penuh / laju koneksi
   *  baru terlampaui → diam: klien mengulang hello tiap helloEvery sampai ada tempat. */
  private welcome(from: string, code: string, now: number) {
    let w = this.welcomed.get(from);
    if (!w || w.until <= now) {
      for (const [id, x] of this.welcomed) if (x.until <= now) this.welcomed.delete(id);
      if (this.pending() + this.welcomed.size >= PENDING_MAX || !this.peerRate.take(now / 1000)) return;
      w = { until: now + XCFG.net.connectTimeout * 1000, sent: Number.NEGATIVE_INFINITY };
      this.welcomed.set(from, w);
    }
    if (now - w.sent < WELCOME_GAP_MS) return;
    if (this.reply(from, 'welcome', { code }, now)) w.sent = now;
  }

  private reply(to: string, kind: 'welcome' | 'deny', data: unknown, now: number): boolean {
    if (!this.replyRate.take(now / 1000)) return false;
    this.sig.send(to, kind, data);
    return true;
  }

  /** Offer dari id yang sudah diberi welcome → koneksi teman baru (tertunda sampai 'join'). */
  private accept(id: string, offer: unknown) {
    let peer: Peer;
    try { peer = new Peer(id, (k, d) => this.sig.send(id, k, d), this.ice, false); }
    catch (err) { console.warn('[net] koneksi teman tidak bisa dibuat:', err); return; }   // mis. batas RTCPeerConnection browser
    peer.limitRel(REL_MAX_CHARS, REL_RATE, REL_BURST);
    const e: HostPeer = { peer, pid: null, rtt: -1, acts: new RateLimit(ACT_BURST, ACT_REFILL), actDrops: 0, dropsSeen: 0, floodRounds: 0,
      late: null, lateTimer: null, pingId: 0, pingAt: 0, pingLive: false, pingId2: 0, pingAt2: 0, pingLive2: false, expire: null };
    this.peers.set(id, e);
    this.wire(id, e);
    // belum 'join' dalam connectTimeout → ditutup (koneksi setengah jadi / ditinggal tidak menumpuk)
    e.expire = setTimeout(() => { e.expire = null; this.drop(id, e); }, XCFG.net.connectTimeout * 1000);
    // deskripsi rusak & tidak ada yang lain mengantre → koneksi ini tidak akan pernah tersambung → langsung dibuang
    peer.onSignal('offer', offer).then((ok) => { if (!ok) this.drop(id, e); }, () => this.drop(id, e));
  }

  /** Pengatur waktu milik satu koneksi (batas tertunda, aksi keadaan yang menunggu) dihentikan. */
  private stopTimers(e: HostPeer) {
    if (e.expire) { clearTimeout(e.expire); e.expire = null; }
    if (e.lateTimer) { clearTimeout(e.lateTimer); e.lateTimer = null; }
    e.late = null;
  }

  /** Buang koneksi yang belum masuk room (tertunda / ditolak / kedaluwarsa) tanpa "teman keluar". */
  private drop(id: string, e: HostPeer) {
    if (e.pid) return;   // sudah masuk room: jalur keluar biasa (onClose)
    if (this.peers.get(id) === e) this.peers.delete(id);
    this.stopTimers(e);
    e.dead = true; e.peer.onClose = null; e.peer.close();
  }

  /** Tolak 'join' (room penuh / sudah mulai / bukti salah): pesan deny lalu koneksi ditutup. */
  private refuse(id: string, e: HostPeer, reason: 'full' | 'started') {
    e.dead = true;
    e.peer.sendRel({ t: 'deny', reason });
    setTimeout(() => this.drop(id, e), FLUSH_MS);
  }

  /** Koneksi lama pid yang bergabung ulang (basi, atau tab lain milik pemain yang sama): 'kicked' dulu — tab itu berhenti & TIDAK ikut
   *  pindah host (tidak ada rebutan bolak-balik) — lalu ditutup tanpa "teman keluar". */
  private retire(id: string, e: HostPeer) {
    if (this.peers.get(id) === e) this.peers.delete(id);
    this.stopTimers(e);
    e.dead = true; e.pid = null; e.peer.onClose = null;
    e.peer.sendRel({ t: 'kicked', why: 'replaced' });
    setTimeout(() => e.peer.close(), FLUSH_MS);
  }

  private wire(id: string, e: HostPeer) {
    e.peer.onRel = (msg) => { if (!e.dead) this.onRel(id, e, msg); };
    e.peer.onUnr = (buf) => {
      if (!e.pid || e.dead) return;
      const t = msgType(buf);
      if (t === MSG.CMD) this.hooks.onCommands(e.pid, decodeCommands(buf));
      else if (t === MSG.VOICE) this.hooks.onVoice?.(e.pid, buf);
    };
    e.peer.onClose = () => {
      if (this.peers.get(id) === e) this.peers.delete(id);
      this.stopTimers(e);
      if (!e.pid || e.dead) return;
      // di tengah match pemain tetap tercatat di room (slotnya dimainkan bot) → bisa bergabung ulang; di room biasa dikeluarkan
      if (!this.hooks.inMatch() || e.left) this.hooks.lobby()?.leave(e.pid);
      this.hooks.onPeerLeft(e.pid, !!e.left);
      this.broadcastLobby(); this.hooks.onLobbyChanged();
    };
  }

  private onRel(id: string, e: HostPeer, msg: Record<string, unknown>) {
    const L = this.hooks.lobby();
    if (!L) return;
    if (msg.t === 'join' && !e.pid) { this.onJoin(id, e, msg, L); return; }
    if (!e.pid) return;
    if (msg.t === 'pong') this.onPong(e, msg.id);
    else if (msg.t === 'act') this.onAct(id, e, e.pid, msg, L);
    else if (msg.t === 'leave') { e.left = true; e.peer.close(); }
  }

  private onJoin(id: string, e: HostPeer, msg: Record<string, unknown>, L: Lobby) {
    const key = cleanKey(msg.key);
    const rj = typeof msg.rejoin === 'string' ? msg.rejoin : null;
    if (rj && this.rejoinable(rj)) {
      const v = rejoinVerdict(this.keys.get(rj), key);
      // bukti salah / tidak ada untuk pid yang buktinya sudah tercatat = orang lain yang tahu kode room & pid → ditolak; koneksi
      // pemilik TIDAK diganggu (dulu slot & nama korban langsung diserahkan dan korban diputus)
      if (v === 'deny') { this.refuse(id, e, 'started'); return; }
      if (v === 'record' && key) this.keys.set(rj, key);
      // koneksi lama pid ini (basi — ICE baru menyatakan putus ±30 s — atau tab lain milik pemain yang sama) → diganti
      for (const [id2, e2] of this.peers) if (e2 !== e && e2.pid === rj) this.retire(id2, e2);
      const p = L.find(rj)!, lo = cleanLoadout(msg.weapon, msg.scope, msg.pistol, msg.pscope, msg.melee);
      p.variant = cleanVariant(msg.variant); Object.assign(p, lo); p.host = false; p.mobile = msg.mobile === true;
      this.admit(e, rj);
      this.broadcastLobby(); this.hooks.onLobbyChanged();
      this.hooks.onPeerRejoined(rj);
      return;
    }
    if (this.hooks.inMatch() || L.full) { this.refuse(id, e, this.hooks.inMatch() ? 'started' : 'full'); return; }
    // nama dari jaringan: hanya string (dulu String(objek) bisa melempar di host); kosong / tak terlihat → nama bawaan
    const p = L.join(cleanName(msg.name) || 'Teman');
    if (!p) { this.refuse(id, e, 'full'); return; }
    if (key) this.keys.set(p.id, key);
    const lo = cleanLoadout(msg.weapon, msg.scope, msg.pistol, msg.pscope, msg.melee);
    p.variant = cleanVariant(msg.variant); Object.assign(p, lo); p.mobile = msg.mobile === true;
    this.admit(e, p.id);
    this.broadcastLobby(); this.hooks.onLobbyChanged();
  }

  /** Koneksi resmi milik pid (bukan tertunda lagi). */
  private admit(e: HostPeer, pid: string) {
    e.pid = pid;
    if (e.expire) { clearTimeout(e.expire); e.expire = null; }
    e.peer.sendRel({ t: 'you', pid });
  }

  /** Balasan ping: hanya nonce yang benar-benar dikirim host ini (satu kali pakai); RTT dari waktu kirim yang dicatat host. */
  private onPong(e: HostPeer, id: unknown) {
    if (typeof id !== 'number') return;
    let at: number;
    if (e.pingLive && id === e.pingId) { at = e.pingAt; e.pingLive = false; }
    else if (e.pingLive2 && id === e.pingId2) { at = e.pingAt2; e.pingLive2 = false; }
    else return;
    const rtt = performance.now() - at;
    if (rtt >= 0 && rtt < 10000) e.rtt = e.rtt < 0 ? rtt : e.rtt * 0.6 + rtt * 0.4;
  }

  private onAct(id: string, e: HostPeer, pid: string, msg: Record<string, unknown>, L: Lobby) {
    if (!L.find(pid)) return;
    const kind = typeof msg.a === 'string' ? msg.a : '';
    if (!e.acts.take(performance.now() / 1000)) {
      // banjir aksi: dibuang — aksi keadaan disimpan (yang terakhir per jenis) & diterapkan saat jatah pulih
      e.actDrops++;
      if (STATE_ACTS.has(kind)) {
        (e.late ??= new Map()).set(kind, msg);
        e.lateTimer ??= setTimeout(() => this.flushLate(id, e), ACT_REFILL * 1000 + 5);
      }
      return;
    }
    e.late?.delete(kind);   // aksi yang lebih baru menggantikan yang masih menunggu (tidak ditimpa nilai lama belakangan)
    this.applyAct(e, pid, msg, L);
  }

  /** Terapkan aksi keadaan yang menunggu jatah (urutan masuk); sisa → dijadwalkan lagi. Koneksi sudah tidak dipakai → dibuang. */
  private flushLate(id: string, e: HostPeer) {
    e.lateTimer = null;
    const L = this.hooks.lobby(), late = e.late;
    if (!late || !L || !e.pid || e.dead || this.peers.get(id) !== e) { e.late = null; return; }
    for (const [kind, msg] of late) {
      if (!e.acts.take(performance.now() / 1000)) break;
      late.delete(kind);
      this.applyAct(e, e.pid, msg, L);
    }
    if (late.size) e.lateTimer = setTimeout(() => this.flushLate(id, e), ACT_REFILL * 1000 + 5);
    else e.late = null;
  }

  private applyAct(e: HostPeer, pid: string, msg: Record<string, unknown>, L: Lobby) {
    const p = L.find(pid);
    if (!p || e.dead) return;
    let changed = false;
    // nilai rusak (bukan tim / boolean) diabaikan, tidak ditafsirkan (dulu !!"tidak" = siap, !!"ya" = AFK)
    if (msg.a === 'team') changed = (msg.team === 'blue' || msg.team === 'red') && L.switchTeam(pid, msg.team as Team);
    else if (msg.a === 'ready') changed = typeof msg.ready === 'boolean' && L.setReady(pid, msg.ready);
    else if (msg.a === 'afk') { if (typeof msg.on === 'boolean') this.hooks.onAfk(pid, msg.on); return; }
    else if (msg.a === 'chat') { this.hooks.onChat?.(pid, msg.scope, msg.text, msg.quick === true); return; }
    else if (msg.a === 'loadout') {
      const lo = cleanLoadout(msg.weapon, msg.scope, msg.pistol, msg.pscope, msg.melee), v = cleanVariant(msg.variant);
      if (p.variant === v && p.weapon === lo.weapon && p.scope === lo.scope && p.pistol === lo.pistol && p.pscope === lo.pscope
        && p.melee === lo.melee) return;
      Object.assign(p, lo); p.variant = v;
      this.hooks.onLoadout(pid, lo, v);
      changed = true;
    }
    // aksi yang tidak mengubah apa pun tidak disiarkan (dulu SETIAP aksi → siaran room + gambar ulang layar room semua orang)
    if (changed) { this.broadcastLobby(); this.hooks.onLobbyChanged(); }
  }

  /** pid sedang tersambung ke host ini. */
  private connectedPid(pid: string) { for (const e of this.peers.values()) if (e.pid === pid && e.peer.open) return true; return false; }
  /** pid lama yang boleh bergabung ulang (ada di room, bukan pemain lokal). Koneksi lamanya boleh masih tampak hidup: pemiliknya
   *  bisa saja kehilangan host & menyambung ulang (bukti tetap diperiksa; koneksi lama diganti saat 'join'). */
  private rejoinable(pid: string) { return this.hooks.canRejoin(pid); }

  /** Kembali ke room setelah match: pemain yang tidak tersambung lagi dikeluarkan dari room. */
  prune() {
    const L = this.hooks.lobby();
    if (!L) return;
    const gone = L.players.filter(p => !p.local && !p.sim && !this.connectedPid(p.id)).map(p => p.id);
    for (const pid of gone) L.leave(pid);
    if (gone.length) { this.broadcastLobby(); this.hooks.onLobbyChanged(); }
  }

  /** Rencana pengganti host ke semua teman. */
  sendPlan(plan: Plan) { this.sendAll({ t: 'plan', code: plan.code, order: plan.order }); }

  /** Serah-terima host: rencana (pengganti pilihan di urutan pertama) + cadangan + susunan match ke semua, lalu room ditutup
   *  setelah jeda singkat agar pesan sampai. Teman yang menerima 'handover' tidak menganggap 'bye' sebagai room ditutup. */
  handover(plan: Plan, save: unknown, start: unknown): Promise<void> {
    this.sendAll({ t: 'handover', plan, save, start });
    return new Promise((res) => setTimeout(() => { this.close(); res(); }, 400));
  }

  broadcastLobby() {
    const L = this.hooks.lobby();
    if (!L) return;
    const state = L.toState();
    for (const e of this.peers.values()) if (e.pid) e.peer.sendRel({ t: 'lobby', state });
  }

  /** Pesan reliable ke satu klien. */
  sendTo(pid: string, msg: Record<string, unknown>) { for (const e of this.peers.values()) if (e.pid === pid) e.peer.sendRel(msg); }

  /** Pesan reliable ke semua klien di room. */
  sendAll(msg: Record<string, unknown>) { for (const e of this.peers.values()) if (e.pid) e.peer.sendRel(msg); }

  /** Biner unreliable ke satu klien (dilewati bila antrean kirimnya menumpuk — data basi lebih buruk daripada tidak ada). */
  sendUnr(pid: string, buf: ArrayBuffer) {
    for (const e of this.peers.values()) if (e.pid === pid && e.peer.backlog < XCFG.net.backlogDrop) e.peer.sendUnr(buf);
  }

  /** Byte yang masih antre dikirim ke satu klien (upload host tersumbat → kurangi laju snapshot klien itu). */
  backlog(pid: string): number { for (const e of this.peers.values()) if (e.pid === pid) return e.peer.backlog; return 0; }

  /** id pemain room yang sedang terhubung. */
  pids(): string[] { const out: string[] = []; for (const e of this.peers.values()) if (e.pid && e.peer.open) out.push(e.pid); return out; }

  kick(pid: string) { for (const e of this.peers.values()) if (e.pid === pid) this.kickEntry(e); }
  private kickEntry(e: HostPeer) { e.peer.sendRel({ t: 'kicked' }); setTimeout(() => e.peer.close(), FLUSH_MS); }

  close() {
    if (this.pingTimer) { clearInterval(this.pingTimer); this.pingTimer = null; }
    if (this.claimTimer) { clearInterval(this.claimTimer); this.claimTimer = null; }
    this.sendAll({ t: 'bye' });
    for (const e of [...this.peers.values()]) { this.stopTimers(e); e.peer.onClose = null; e.peer.close(); }
    this.peers.clear(); this.welcomed.clear(); this.keys.clear();
    this.sig.leave();
  }
}

// ───────────────────────────── KLIEN
/** Sebab koneksi klien ke host berakhir (lihat ClientHooks.onClosed). */
export type ClientEnd = 'host' | 'kicked' | 'replaced' | 'lost';

export interface ClientHooks {
  onLobby(): void;
  onStart(msg: Record<string, unknown>): void;
  onEvent(msg: Record<string, unknown>): void;
  onSnapshot(s: Snapshot): void;
  /** Koneksi berakhir: 'host' (host keluar / room ditutup), 'kicked' (dikeluarkan host), 'replaced' (slot diambil alih tab / perangkat
   *  lain milik pemain yang sama — bergabung ulang dengan bukti sah), 'lost'. */
  onClosed(reason: ClientEnd): void;
  /** Ping semua pemain diperbarui host. */
  onPings(): void;
  /** Rencana pengganti host / cadangan pertandingan / serah-terima host dari host (pindah host). */
  onPlan?(plan: Plan): void;
  onSave?(raw: unknown): void;
  onHandover?(plan: Plan | null, save: unknown, start: unknown): void;
  /** Pesan chat dari host (divalidasi Game lewat parseChat) / chat kita ditolak host (alasan untuk ditampilkan). */
  onChat?(msg: Record<string, unknown>): void;
  onChatDeny?(reason: string): void;
  /** Paket suara dari host (sudah disaring host). */
  onVoice?(buf: ArrayBuffer): void;
}

export class NetClient {
  pid: string | null = null;
  lobby: Lobby | null = null;
  /** Ping tiap pemain room ke host (ms), dari host. */
  pings: Record<string, number> = {};
  private peer: Peer | null = null;
  private hostId: string | null = null;
  private ended = false;
  /** Waktu pesan terakhir dari host (ms) + pemeriksa "host diam" (koneksi P2P baru dinyatakan gagal ±30 s). */
  private lastRx = 0;
  private watch: ReturnType<typeof setInterval> | null = null;
  /** proof: bukti bergabung ulang untuk host ber-id signaling tertentu (bawaan: rahasia tab ini, lihat rejoinKey; uji memakai tiruan). */
  constructor(readonly sig: Signaling, private hooks: ClientHooks, private ice: RTCIceServer[],
    private proof: (hostId: string) => Promise<string> = (h) => rejoinKey(h, tabSecret())) {}

  get connected() { return !!this.peer?.open && !!this.pid; }
  /** Detik sejak pesan terakhir dari host (overlay "koneksi tersendat"). */
  get silence() { return this.lastRx ? (performance.now() - this.lastRx) / 1000 : 0; }

  /** Gabung room lewat kode: hello → welcome dari host → WebRTC → join → cermin room.
   *  helloSec = batas menunggu host menjawab (kode salah / room sudah ditutup); timeoutSec = batas total termasuk WebRTC. */
  join(code: string, profile: Profile, timeoutSec: number, helloSec = timeoutSec, rejoin: string | null = null): Promise<{ ok: true } | { ok: false; reason: JoinFail }> {
    return new Promise<{ ok: true } | { ok: false; reason: JoinFail }>((resolve) => {
      let done = false, subscribed = false;
      /** deny dari signaling yang sedang ditahan (bisa palsu — welcome host asli dalam jendela helloEvery menang). */
      let denied: JoinFail | null = null, denyTimer: ReturnType<typeof setTimeout> | null = null;
      const finish = (r: { ok: true } | { ok: false; reason: JoinFail }) => {
        if (done) return;
        done = true; clearTimeout(timer); clearTimeout(helloTimer); clearInterval(resend);
        if (denyTimer) clearTimeout(denyTimer);
        if (!r.ok) this.close(false);
        resolve(r);
      };
      // alasan gagal: 'failed' = kanal signaling tidak tersambung (internet KITA), 'notfound' = tersambung tapi tidak ada host
      // yang menjawab, 'timeout' = host menjawab tapi WebRTC tidak tersambung (pindah host membedakan ketiganya)
      const noHost = (): JoinFail => denied ?? (subscribed ? 'notfound' : 'failed');
      let timer = setTimeout(() => finish({ ok: false, reason: this.hostId ? 'timeout' : noHost() }), timeoutSec * 1000);
      const helloTimer = setTimeout(() => { if (!this.hostId) finish({ ok: false, reason: noHost() }); }, helloSec * 1000);
      // hello diulang tiap helloEvery s: broadcast bisa hilang saat kanal baru tersambung, host baru hasil pindah host bisa baru siap
      // beberapa detik kemudian, dan host yang jatah koneksinya penuh menjawab belakangan. hello TIDAK membawa rahasia apa pun.
      const hello = rejoin ? { name: profile.name, rejoin } : { name: profile.name };
      const resend = setInterval(() => { if (subscribed && !this.hostId && !done) this.sig.send('*', 'hello', hello); }, XCFG.net.helloEvery * 1000);
      const onSignal = (m: SignalMsg) => {
        if (m.kind === 'welcome') {
          // hanya welcome yang DITUJUKAN ke kita & yang pertama: siaran '*' = host palsu di kanal (dulu korban masuk room palsu 8/8)
          if (this.hostId || done || m.to !== this.sig.id) return;
          this.hostId = m.from;
          // host ditemukan → waktu sambung WebRTC dihitung dari sini (jawaban bisa datang di akhir jendela hello)
          clearTimeout(timer);
          timer = setTimeout(() => finish({ ok: false, reason: 'timeout' }), Math.max(3, timeoutSec - helloSec) * 1000);
          const peer = new Peer(m.from, (k, d) => this.sig.send(m.from, k, d), this.ice, true);
          this.peer = peer;
          // bukti bergabung ulang terikat id host ini — dihitung sekarang, dikirim HANYA di 'join' lewat WebRTC
          const key = this.proof(m.from).catch(() => '');
          peer.onOpen = () => {
            void key.then((k) => { if (this.peer === peer && !this.ended) peer.sendRel({ t: 'join', ...profile, ...(rejoin ? { rejoin } : {}), key: k }); });
          };
          peer.onRel = (msg) => {
            this.lastRx = performance.now();
            if (msg.t === 'you') { if (typeof msg.pid === 'string' && PID_RE.test(msg.pid)) this.pid = msg.pid; }
            else if (msg.t === 'deny') finish({ ok: false, reason: msg.reason === 'started' ? 'started' : 'full' });
            else if (msg.t === 'lobby' && this.pid) {
              this.lobby = Lobby.fromState(msg.state as never, this.pid);
              finish({ ok: true });
              this.hooks.onLobby();
            } else if (msg.t === 'png') {
              // gema nonce saja (ts: host versi lama yang masih menghitung dari stempel waktu)
              peer.sendRel({ t: 'pong', id: typeof msg.id === 'number' ? msg.id : undefined, ts: typeof msg.ts === 'number' ? msg.ts : undefined });
            } else if (msg.t === 'pings' && msg.p && typeof msg.p === 'object') {
              const p: Record<string, number> = {};
              for (const [k, v] of Object.entries(msg.p as Record<string, unknown>)) if (typeof v === 'number' && Number.isFinite(v)) p[k] = Math.max(0, Math.round(v));
              this.pings = p; this.hooks.onPings();
            } else if (msg.t === 'plan') { const pl = parsePlan(msg); if (pl) this.hooks.onPlan?.(pl); }
            else if (msg.t === 'save') this.hooks.onSave?.(msg.s);
            else if (msg.t === 'handover') this.hooks.onHandover?.(parsePlan(msg.plan), msg.save, msg.start);
            else if (msg.t === 'chat') this.hooks.onChat?.(msg);
            else if (msg.t === 'chatno') this.hooks.onChatDeny?.(typeof msg.reason === 'string' ? msg.reason : '');
            else if (msg.t === 'start') this.hooks.onStart(msg);
            else if (msg.t === 'ev') this.hooks.onEvent(msg);
            else if (msg.t === 'bye') this.end('host');
            else if (msg.t === 'kicked') this.end(msg.why === 'replaced' ? 'replaced' : 'kicked');
          };
          peer.onUnr = (buf) => {
            this.lastRx = performance.now();
            const t = msgType(buf);
            if (t === MSG.SNAP) { const s = decodeSnapshot(buf); if (s) this.hooks.onSnapshot(s); }
            else if (t === MSG.VOICE) this.hooks.onVoice?.(buf);
          };
          peer.onClose = () => { if (!done) finish({ ok: false, reason: 'timeout' }); else this.end('lost'); };
          void peer.start();
        } else if (m.kind === 'deny') {
          // deny lewat signaling bisa dikirim siapa pun di kanal (dulu gabung gagal 'full' dalam 4–9 ms): hanya yang ditujukan ke kita,
          // ditahan helloEvery detik — welcome host asli dalam jendela itu menang (hello terus diulang)
          if (this.hostId || done || denied || m.to !== this.sig.id) return;
          denied = m.data === 'started' ? 'started' : m.data === 'full' ? 'full' : 'failed';
          denyTimer = setTimeout(() => { if (!this.hostId) finish({ ok: false, reason: denied ?? 'failed' }); }, XCFG.net.helloEvery * 1000);
        } else if (m.from === this.hostId && (m.kind === 'answer' || m.kind === 'ice')) void this.peer?.onSignal(m.kind, m.data);
      };
      this.sig.join(code, onSignal).then(() => { subscribed = true; this.sig.send('*', 'hello', hello); },
        () => finish({ ok: false, reason: 'failed' }));
    }).then((r) => {
      if (r.ok) {
        // host diam terlalu lama (laptop host mati / internetnya putus): ICE baru menyatakan gagal ±30 s → putuskan sendiri
        this.lastRx = performance.now();
        this.watch = setInterval(() => {
          if (!this.ended && performance.now() - this.lastRx > XCFG.net.hostSilence * 1000) this.end('lost');
        }, 1000);
      }
      return r;
    });
  }

  private end(reason: ClientEnd) {
    if (this.ended) return;
    this.ended = true;
    this.close(false);
    this.hooks.onClosed(reason);
  }

  act(a: Record<string, unknown>) { this.peer?.sendRel({ t: 'act', ...a }); }
  sendCommands(buf: ArrayBuffer) { this.peer?.sendUnr(buf); }
  /** Paket suara ke host (kanal unreliable). */
  sendVoice(buf: ArrayBuffer) { this.peer?.sendUnr(buf); }

  /** Keluar room (memberi tahu host). */
  leave() { this.peer?.sendRel({ t: 'leave' }); this.close(true); }

  private close(sayBye: boolean) {
    this.ended = true;
    if (this.watch) { clearInterval(this.watch); this.watch = null; }
    // 'bye' signaling: host versi ini mengabaikannya (bisa dipalsukan); host versi lama memakainya untuk melepas koneksi tertunda
    if (sayBye && this.hostId) this.sig.send(this.hostId, 'bye');
    if (this.peer) { this.peer.onClose = null; this.peer.close(); this.peer = null; }
    this.sig.leave();
  }
}
