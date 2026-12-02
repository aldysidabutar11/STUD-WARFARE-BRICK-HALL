// tests/session.test.ts — sesi room online (net/Session.ts) & koneksi (net/Peer.ts) tanpa WebRTC sungguhan (QA 2026-12-02):
//  • ONL-07  bergabung ulang wajib membawa bukti milik tab pemain (dulu cukup pid → slot & nama dirampas, saling tendang tanpa henti)
//  • SEC-02  signaling tanpa autentikasi: 'bye' / 'deny' / welcome palsu, banjir offer & hello
//  • SEC-05  banjir aksi & pesan reliable, tipe data jaringan (objek dengan toString rusak)
//  • SEC-08b ping dengan nonce (dulu stempel waktu yang digemakan klien → ping palsu ±0)
// Peer tiruan (vi.mock: tersambung otomatis saat host menerima offer tiruan), signaling tiruan dalam memori (penyerang bisa memalsukan
// `from`), RTCPeerConnection tiruan untuk Peer asli (vi.importActual).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/core/BlackBox', () => ({ blackbox: { log: () => {} } }));
vi.mock('../src/net/Peer', () => {
  /** Peer tiruan: pesan diantar lewat microtask (kanal data asli juga asinkron); tersambung otomatis begitu host menerima offer
   *  milik Peer klien (ditandai lewat isi sdp). */
  class FakePeer {
    static all: FakePeer[] = [];
    static failNext = 0;        // konstruktor melempar (batas RTCPeerConnection browser)
    static descOk = true;       // offer/answer dianggap sah?
    static autoOpen = true;     // offer diterima host → kanal langsung terbuka
    static offers = new Map<string, FakePeer>();
    static n = 0;
    sent: Record<string, unknown>[] = [];
    signals: string[] = [];
    limit: number[] | null = null;
    relDropped = 0;
    backlog = 0;
    opened = false;
    closed = false;
    other: FakePeer | null = null;
    onOpen: (() => void) | null = null;
    onClose: (() => void) | null = null;
    onRel: ((m: Record<string, unknown>) => void) | null = null;
    onUnr: ((b: ArrayBuffer) => void) | null = null;
    constructor(readonly remoteId: string, private readonly signal: (k: string, d: unknown) => void, _ice: unknown,
      readonly initiator: boolean) {
      if (FakePeer.failNext > 0) { FakePeer.failNext--; throw new Error('Cannot create so many PeerConnections'); }
      FakePeer.all.push(this);
    }
    get open() { return this.opened && !this.closed; }
    limitRel(a: number, b: number, c: number) { this.limit = [a, b, c]; }
    async start() {
      if (!this.initiator) return;
      const sdp = 'v=0 tiruan #' + ++FakePeer.n;
      FakePeer.offers.set(sdp, this);
      this.signal('offer', { type: 'offer', sdp });
    }
    onSignal(kind: string, data: unknown) {
      this.signals.push(kind);
      const ok = kind === 'ice' || FakePeer.descOk;
      if (ok && kind === 'offer' && !this.initiator && !this.other) {
        const c = FakePeer.offers.get(String((data as { sdp?: unknown } | null)?.sdp));
        if (c && FakePeer.autoOpen) queueMicrotask(() => FakePeer.connect(c, this));
      }
      return Promise.resolve(ok);
    }
    static connect(a: FakePeer, b: FakePeer) {
      if (a.closed || b.closed) return;
      a.other = b; b.other = a; a.opened = b.opened = true;
      a.onOpen?.(); b.onOpen?.();
    }
    sendRel(m: Record<string, unknown>) {
      if (this.closed) return;
      const json = JSON.stringify(m);
      this.sent.push(JSON.parse(json));
      const o = this.other;
      if (o && this.opened) queueMicrotask(() => { if (!o.closed) o.onRel?.(JSON.parse(json)); });
    }
    sendUnr(b: ArrayBuffer) { const o = this.other; if (o && this.opened) queueMicrotask(() => { if (!o.closed) o.onUnr?.(b); }); }
    close() {
      if (this.closed) return;
      this.closed = true;
      this.onClose?.();
      const o = this.other;
      if (o) queueMicrotask(() => o.close());
    }
  }
  return { Peer: FakePeer };
});

import { Peer } from '../src/net/Peer';
import {
  ACT_BURST, ACT_REFILL, NetClient, NetHost, PENDING_MAX, REL_MAX_CHARS, cleanKey, rejoinKey, rejoinVerdict, sameKey,
  type ClientHooks, type HostHooks, type Profile,
} from '../src/net/Session';
import { LocalSignaling, randomHex, type SignalKind, type SignalMsg, type Signaling } from '../src/net/Signaling';
import { Lobby, type RoomSettings } from '../src/game/Lobby';
import { XCFG } from '../src/config/extraConfig';

interface FP {
  remoteId: string; initiator: boolean; sent: Record<string, unknown>[]; signals: string[]; limit: number[] | null;
  opened: boolean; closed: boolean; other: FP | null; relDropped: number;
  onOpen: (() => void) | null; onClose: (() => void) | null; onRel: ((m: Record<string, unknown>) => void) | null;
  readonly open: boolean; close(): void;
}
const Fake = Peer as unknown as { all: FP[]; failNext: number; descOk: boolean; autoOpen: boolean; offers: Map<string, FP> };

// ───────────────────────────── signaling tiruan (satu kanal room; filter `to` di penerima seperti Supabase / BroadcastChannel)
class Bus {
  parties = new Set<FakeSig>();
  log: SignalMsg[] = [];
  /** Penyerang: setiap hello dijawab deny 'full' palsu SEBELUM host sempat menjawab. */
  autoDeny = false;
  /** Penyerang: setiap hello dijawab welcome siaran '*' palsu SEBELUM host. */
  fakeStar = false;
  deliver(m: SignalMsg) {
    this.log.push(m);
    for (const p of [...this.parties]) p.receive(m);
    if (m.kind === 'hello' && this.autoDeny) this.deliver({ from: 'ATK', to: m.from, kind: 'deny', data: 'full' });
    if (m.kind === 'hello' && this.fakeStar) this.deliver({ from: 'ATK', to: '*', kind: 'welcome', data: { code: CODE } });
  }
}
let sigN = 0;
class FakeSig implements Signaling {
  readonly label = 'uji';
  readonly internet = false;
  private on: ((m: SignalMsg) => void) | null = null;
  constructor(private readonly bus: Bus, readonly id = 'sig' + ++sigN) {}
  async join(_room: string, on: (m: SignalMsg) => void) { this.on = on; this.bus.parties.add(this); }
  send(to: string, kind: SignalKind, data?: unknown) {
    const m: SignalMsg = { from: this.id, to, kind, data };
    queueMicrotask(() => this.bus.deliver(m));
  }
  leave() { this.bus.parties.delete(this); this.on = null; }
  receive(m: SignalMsg) {
    if (this.on && m.from !== this.id && (m.to === '*' || m.to === this.id)) this.on(JSON.parse(JSON.stringify(m)) as SignalMsg);
  }
}
/** Pesan penyerang di kanal room (`from` apa saja). */
const forge = (bus: Bus, m: SignalMsg) => queueMicrotask(() => bus.deliver(m));

// ───────────────────────────── host & klien
const CODE = 'K7RB2X';
const S = (): RoomSettings => ({ mode: 'tdm', scoreLimit: 50, timeLimit: 10, roundsToWin: 5, difficulty: 'normal', fillBots: true, map: 'brickhall', allTalk: true });
const K1 = 'a1'.repeat(32), K2 = 'b2'.repeat(32);   // bukti tiruan (64 heksadesimal) — dua tab berbeda
/** setImmediate asli (tidak dipalsukan fake timers; tipe Node tidak dipasang di tsconfig) — semua microtask tuntas tiap putaran. */
const immediate = (globalThis as unknown as { setImmediate: (f: () => void) => void }).setImmediate;
const settle = async (n = 4) => { for (let i = 0; i < n; i++) await new Promise<void>((r) => immediate(r)); };
const cleanup: (() => void)[] = [];

async function makeHost(bus: Bus, o: { inMatch?: boolean; extra?: string[] } = {}) {
  const L = new Lobby(CODE, S());
  L.join('Host', { local: true });
  for (const n of o.extra ?? []) L.join(n);   // pemain dari host lama (host hasil pindah host: belum ada bukti tercatat)
  const st = { inMatch: !!o.inMatch, changed: 0, left: [] as string[], rejoined: [] as string[], loadouts: 0, chats: [] as unknown[][],
    afk: [] as string[] };
  const hooks: HostHooks = {
    lobby: () => L, inMatch: () => st.inMatch, onLobbyChanged: () => { st.changed++; }, onCommands: () => {},
    onPeerLeft: (pid, left) => { st.left.push(pid + (left ? ':keluar' : ':putus')); }, onLoadout: () => { st.loadouts++; }, onPings: () => {},
    canRejoin: (pid) => { const p = L.find(pid); return !!p && !p.local && !p.sim; },
    onPeerRejoined: (pid) => { st.rejoined.push(pid); }, onAfk: (pid, on) => { st.afk.push(pid + ':' + on); },
    onChat: (pid, scope, text) => { st.chats.push([pid, scope, text]); },
  };
  const sig = new FakeSig(bus, 'HOST');
  const host = new NetHost(sig, hooks, []);
  await host.open(CODE);
  cleanup.push(() => host.close());
  const peers = () => (host as unknown as { peers: Map<string, unknown> }).peers;
  return { L, host, sig, st, peers };
}

const profile = (name: unknown): Profile => ({ name: name as string, variant: 'm', weapon: 'm416', scope: 'reddot', pistol: 'deagle', pscope: 'iron', melee: 'knife' });

/** Klien bergabung (hello → welcome → offer → kanal terbuka → join). Hasil bisa belum ada (ditahan / menunggu jatah host). */
function startClient(bus: Bus, name: unknown, o: { rejoin?: string; key?: string; helloSec?: number } = {}) {
  const sig = new FakeSig(bus);
  const closed: string[] = [];
  const hooks: ClientHooks = { onLobby() {}, onStart() {}, onEvent() {}, onSnapshot() {}, onClosed: (r) => { closed.push(r); }, onPings() {} };
  const client = new NetClient(sig, hooks, [], () => Promise.resolve(o.key ?? K1));
  cleanup.push(() => client.leave());
  const box: { result: { ok: boolean; reason?: string } | null } = { result: null };
  const done = client.join(CODE, profile(name), 10, o.helloSec ?? 4, o.rejoin ?? null).then((r) => { box.result = r; return r; });
  const cPeer = () => Fake.all.find((p) => p.initiator && p.remoteId !== '' && (client as unknown as { peer: FP | null }).peer === p)
    ?? null;
  const hPeer = () => Fake.all.find((p) => !p.initiator && p.remoteId === sig.id) ?? null;
  return { client, sig, closed, done, box, cPeer, hPeer };
}
async function joinClient(bus: Bus, name: unknown, o: { rejoin?: string; key?: string } = {}) {
  const c = startClient(bus, name, o);
  await settle();
  return c;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance', 'Date'] });
  Fake.all.length = 0; Fake.failNext = 0; Fake.descOk = true; Fake.autoOpen = true; Fake.offers.clear();
});
afterEach(() => {
  for (const f of cleanup.splice(0)) f();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('Bergabung ulang wajib bukti milik tab (ONL-07)', () => {
  it('pid orang lain dengan bukti salah / tanpa bukti ditolak; koneksi, slot & nama pemilik tidak diganggu', async () => {
    const bus = new Bus(), H = await makeHost(bus);
    const A = await joinClient(bus, 'Korban', { key: K1 });
    expect(A.box.result).toEqual({ ok: true });
    expect(A.client.pid).toBe('p2');
    // penyerang tahu kode room & pid (terlihat di state room): bukti tab lain, kosong, rusak, terpotong
    for (const key of [K2, '', 'zz', K1.slice(0, 63), K1.toUpperCase()]) {
      const C = await joinClient(bus, 'Penyusup', { rejoin: 'p2', key });
      expect(C.box.result, key).toEqual({ ok: false, reason: 'started' });
      expect(C.client.pid).toBeNull();
    }
    await vi.advanceTimersByTimeAsync(300);   // koneksi yang ditolak ditutup setelah deny terkirim
    const ah = A.hPeer()!;
    expect(ah.closed).toBe(false);
    expect(ah.sent.some((m) => m.t === 'kicked')).toBe(false);
    expect(A.closed).toEqual([]);
    expect(A.client.connected).toBe(true);
    expect(H.host.pids()).toEqual(['p2']);
    expect(H.L.find('p2')!.name).toBe('Korban');
    expect(H.L.players).toHaveLength(2);
    expect(H.st.rejoined).toEqual([]);
    expect(H.st.left).toEqual([]);
    expect(H.peers().size).toBe(1);           // koneksi penyerang sudah dibuang
    // koneksi korban masih dipakai host: aksi korban tetap diproses
    ah.onRel!({ t: 'act', a: 'ready', ready: true });
    expect(H.L.find('p2')!.ready).toBe(true);
  });

  it('bukti benar (refresh / tab duplikat) → koneksi lama dapat "kicked" lalu ditutup tanpa "teman keluar"; tab lama berhenti', async () => {
    const bus = new Bus(), H = await makeHost(bus);
    const A = await joinClient(bus, 'Korban', { key: K1 });
    const ah = A.hPeer()!;
    const A2 = await joinClient(bus, 'Korban', { rejoin: 'p2', key: K1 });
    expect(A2.box.result).toEqual({ ok: true });
    expect(A2.client.pid).toBe('p2');
    expect(ah.sent.at(-1)).toEqual({ t: 'kicked', why: 'replaced' });
    await vi.advanceTimersByTimeAsync(300);
    // tab lama: onClosed('replaced') → Game tidak pindah host (dulu 'lost' → migrate → rebutan bolak-balik ±46× / 30 s) & pesannya
    // "bergabung dari tab/perangkat lain", bukan "dikeluarkan oleh host"
    expect(A.closed).toEqual(['replaced']);
    expect(ah.closed).toBe(true);
    expect(H.host.pids()).toEqual(['p2']);
    expect(H.host.connected).toBe(1);
    expect(H.st.left).toEqual([]);
    expect(H.st.rejoined).toEqual(['p2']);
    expect(H.L.players).toHaveLength(2);
  });

  it('host baru hasil pindah host (belum ada catatan): bukti pertama dicatat, bukti lain sesudahnya ditolak', async () => {
    const bus = new Bus(), H = await makeHost(bus, { inMatch: true, extra: ['Korban'] });
    const B = await joinClient(bus, 'Korban', { rejoin: 'p2', key: K2 });
    expect(B.box.result).toEqual({ ok: true });
    const C = await joinClient(bus, 'Penyusup', { rejoin: 'p2', key: K1 });
    expect(C.box.result).toEqual({ ok: false, reason: 'started' });
    expect(B.client.connected).toBe(true);
    const B2 = await joinClient(bus, 'Korban', { rejoin: 'p2', key: K2 });
    expect(B2.box.result).toEqual({ ok: true });
    expect(H.st.rejoined).toEqual(['p2', 'p2']);
    // pemain baru di tengah match tetap ditolak ('started' lewat signaling — ditahan helloEvery), pemain lokal tidak bisa direbut
    const N = await joinClient(bus, 'Baru');
    const Hp = await joinClient(bus, 'Host palsu', { rejoin: 'p1', key: K1 });
    expect(N.box.result).toBeNull();
    await vi.advanceTimersByTimeAsync(XCFG.net.helloEvery * 1000 + 10);
    expect(N.box.result).toEqual({ ok: false, reason: 'started' });
    expect(Hp.box.result).toEqual({ ok: false, reason: 'started' });
    expect(H.L.find('p1')!.local).toBe(true);
    expect(H.host.pids()).toEqual(['p2']);
  });

  it('rahasia tidak pernah lewat signaling: hello hanya nama (+ pid); bukti hanya di pesan join lewat kanal WebRTC', async () => {
    const bus = new Bus(), H = await makeHost(bus, { inMatch: true, extra: ['Korban'] });
    const A = await joinClient(bus, 'Korban', { rejoin: 'p2', key: K1 });
    expect(A.box.result).toEqual({ ok: true });
    const hellos = bus.log.filter((m) => m.kind === 'hello');
    expect(hellos.length).toBeGreaterThan(0);
    for (const h of hellos) expect(Object.keys(h.data as object).sort()).toEqual(['name', 'rejoin']);
    for (const m of bus.log) expect(JSON.stringify(m)).not.toContain(K1);
    expect(A.cPeer()!.sent.find((m) => m.t === 'join')).toMatchObject({ t: 'join', rejoin: 'p2', key: K1 });
    // bukti tidak ikut room yang disiarkan host
    expect(JSON.stringify(H.L.toState())).not.toContain(K1);
  });

  it('keputusan host murni: catatan kosong → catat; sama → ok; beda / tanpa / rusak → tolak', () => {
    expect(rejoinVerdict(undefined, K1)).toBe('record');
    expect(rejoinVerdict(undefined, null)).toBe('ok');
    expect(rejoinVerdict(K1, K1)).toBe('ok');
    expect(rejoinVerdict(K1, K2)).toBe('deny');
    expect(rejoinVerdict(K1, null)).toBe('deny');
    expect(cleanKey(K1)).toBe(K1);
    expect(cleanKey('ab'.repeat(16))).toBe('ab'.repeat(16));      // rahasia mentah (tanpa Web Crypto subtle)
    for (const v of [K1.toUpperCase(), 'ab'.repeat(20), '', 5, null, { toString: 1, valueOf: 1 }]) expect(cleanKey(v)).toBeNull();
    expect(sameKey('abc', 'abc')).toBe(true);
    expect(sameKey('abc', 'abd')).toBe(false);
    expect(sameKey('ab', 'abc')).toBe(false);
  });

  it('rahasia tab: 128 bit acak kripto di sessionStorage (bertahan saat refresh, tab lain beda); bukti SHA-256 terikat id host', async () => {
    vi.useRealTimers();
    const store = new Map<string, string>();
    vi.stubGlobal('sessionStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); },
      removeItem: (k: string) => { store.delete(k); } });
    vi.resetModules();
    const m1 = await import('../src/net/Session');
    const s1 = m1.tabSecret();
    expect(s1).toMatch(/^[0-9a-f]{32}$/);
    expect(store.get('studwarfare.rejoinsec.v1')).toBe(s1);
    expect(m1.tabSecret()).toBe(s1);
    vi.resetModules();
    expect((await import('../src/net/Session')).tabSecret()).toBe(s1);        // halaman dimuat ulang di tab yang sama
    store.clear();
    vi.resetModules();
    const s3 = (await import('../src/net/Session')).tabSecret();               // tab lain (sessionStorage sendiri)
    expect(s3).not.toBe(s1);
    const kA = await rejoinKey('HOST-A', s1);
    expect(kA).toMatch(/^[0-9a-f]{64}$/);
    expect(await rejoinKey('HOST-A', s1)).toBe(kA);
    expect(await rejoinKey('HOST-B', s1)).not.toBe(kA);   // host palsu (id signaling lain) tidak mendapat bukti yang berlaku di host asli
    expect(await rejoinKey('HOST-A', s3)).not.toBe(kA);
    expect(kA).not.toContain(s1);
  });
});

describe('Signaling tanpa autentikasi (SEC-02)', () => {
  it("'bye' palsu atas nama teman yang tersambung diabaikan (dulu host memutus korban ≤ 0.8 s)", async () => {
    const bus = new Bus(), H = await makeHost(bus);
    const A = await joinClient(bus, 'Korban');
    forge(bus, { from: A.sig.id, to: 'HOST', kind: 'bye' });
    await settle();
    await vi.advanceTimersByTimeAsync(1000);
    expect(A.hPeer()!.closed).toBe(false);
    expect(H.host.pids()).toEqual(['p2']);
    expect(A.closed).toEqual([]);
  });

  it('banjir offer tanpa welcome (520): tidak ada koneksi dibuat; gabung sah sesudahnya berhasil', async () => {
    const bus = new Bus(), H = await makeHost(bus);
    for (let i = 0; i < 520; i++) forge(bus, { from: 'fake' + i, to: 'HOST', kind: 'offer', data: { type: 'offer', sdp: 'v=0 rusak' } });
    await settle();
    expect(Fake.all).toHaveLength(0);
    expect(H.peers().size).toBe(0);
    const A = await joinClient(bus, 'Teman');
    expect(A.box.result).toEqual({ ok: true });
  });

  it('banjir hello + offer: koneksi tertunda ≤ PENDING_MAX, deskripsi rusak langsung dibuang, jatah pulih → gabung sah berhasil', async () => {
    const bus = new Bus(), H = await makeHost(bus);
    for (let i = 0; i < 60; i++) forge(bus, { from: 'h' + i, to: '*', kind: 'hello', data: { name: 'x' } });
    await settle();
    expect(bus.log.filter((m) => m.kind === 'welcome')).toHaveLength(PENDING_MAX);
    Fake.descOk = false;
    for (let i = 0; i < 60; i++) forge(bus, { from: 'h' + i, to: 'HOST', kind: 'offer', data: { type: 'offer', sdp: 'v=0 rusak' } });
    await settle();
    expect(Fake.all).toHaveLength(PENDING_MAX);
    expect(Fake.all.every((p) => p.closed)).toBe(true);   // offer rusak → koneksi langsung ditutup
    expect(H.peers().size).toBe(0);
    Fake.descOk = true;
    // jatah koneksi baru habis → hello sah belum dijawab; klien mengulang hello tiap helloEvery → dijawab setelah jatah pulih
    const A = startClient(bus, 'Teman');
    await settle();
    expect(A.box.result).toBeNull();
    await vi.advanceTimersByTimeAsync(XCFG.net.helloEvery * 1000 + 50);
    await settle();
    expect(A.box.result).toEqual({ ok: true });
    expect(H.host.pids()).toEqual(['p2']);
  });

  it('koneksi tertunda yang tidak pernah join ditutup setelah connectTimeout; konstruktor Peer melempar → host tidak crash', async () => {
    const bus = new Bus(), H = await makeHost(bus);
    forge(bus, { from: 'x1', to: '*', kind: 'hello', data: { name: 'x' } });
    await settle();
    forge(bus, { from: 'x1', to: 'HOST', kind: 'offer', data: { type: 'offer', sdp: 'v=0 sah tapi tidak pernah join' } });
    await settle();
    expect(H.peers().size).toBe(1);
    // offer ulangan untuk koneksi yang sama tidak membuat koneksi kedua
    forge(bus, { from: 'x1', to: 'HOST', kind: 'offer', data: { type: 'offer', sdp: 'v=0 ulang' } });
    await settle();
    expect(Fake.all).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(XCFG.net.connectTimeout * 1000 + 10);
    expect(Fake.all[0].closed).toBe(true);
    expect(H.peers().size).toBe(0);
    Fake.failNext = 1;
    forge(bus, { from: 'y1', to: '*', kind: 'hello', data: { name: 'y' } });
    await settle();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    forge(bus, { from: 'y1', to: 'HOST', kind: 'offer', data: { type: 'offer', sdp: 'v=0 y' } });
    await settle();
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
    expect(H.peers().size).toBe(0);
    const A = await joinClient(bus, 'Teman');
    expect(A.box.result).toEqual({ ok: true });
    expect(A.hPeer()!.limit).toEqual([REL_MAX_CHARS, expect.any(Number), expect.any(Number)]);   // batas pesan teman dipasang
  });

  it('klien: welcome siaran "*" (host palsu) diabaikan; welcome yang ditujukan ke kita dari host asli diterima', async () => {
    const bus = new Bus();
    await makeHost(bus);
    bus.fakeStar = true;
    const A = await joinClient(bus, 'Korban');
    expect(A.box.result).toEqual({ ok: true });
    expect(A.cPeer()!.remoteId).toBe('HOST');
    expect(Fake.all.filter((p) => p.initiator).map((p) => p.remoteId)).toEqual(['HOST']);
  });

  it('klien: deny palsu ditahan — welcome host asli dalam jendela itu menang; tanpa host → gagal setelah helloEvery', async () => {
    const bus = new Bus();
    await makeHost(bus);
    bus.autoDeny = true;   // penyerang menjawab setiap hello lebih cepat dari host (dulu gabung gagal 'full' dalam 4–9 ms)
    const A = await joinClient(bus, 'Korban');
    expect(A.box.result).toEqual({ ok: true });
    const bus2 = new Bus();
    bus2.autoDeny = true;
    const B = startClient(bus2, 'Sendirian');
    await settle();
    expect(B.box.result).toBeNull();
    await vi.advanceTimersByTimeAsync(XCFG.net.helloEvery * 1000 + 10);
    expect(B.box.result).toEqual({ ok: false, reason: 'full' });
    // deny yang tidak ditujukan ke kita (siaran) diabaikan → tanpa host: 'notfound' setelah jendela hello
    const bus3 = new Bus();
    const C = startClient(bus3, 'Lain', { helloSec: 2 });
    await settle();
    forge(bus3, { from: 'ATK', to: '*', kind: 'deny', data: 'full' });
    await settle();
    await vi.advanceTimersByTimeAsync(2100);
    expect(C.box.result).toEqual({ ok: false, reason: 'notfound' });
  });

  it('id signaling dari Web Crypto (bukan Math.random + jam); pesan kanal berbentuk rusak dibuang', async () => {
    vi.useRealTimers();
    const spy = vi.spyOn(Math, 'random');
    const a = randomHex(8), b = randomHex(8), s = new LocalSignaling();
    expect(a).toMatch(/^[0-9a-f]{16}$/);
    expect(a).not.toBe(b);
    expect(s.id).toMatch(/^[0-9a-f]{16}$/);
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
    const got: SignalMsg[] = [];
    await s.join('UJIRM2', (m) => got.push(m));
    const raw = new BroadcastChannel('sw-room-UJIRM2');
    for (const bad of [null, 5, 'x', { from: 5, to: '*', kind: 'hello' }, { from: 'x'.repeat(65), to: '*', kind: 'hello' },
      { from: '', to: '*', kind: 'hello' }, { from: 'a', kind: 'hello' }]) raw.postMessage(bad);
    raw.postMessage({ from: 'teman', to: '*', kind: 'hello', data: { name: 'ok' } });
    await new Promise((r) => setTimeout(r, 50));
    raw.close(); s.leave();
    expect(got.map((m) => m.from)).toEqual(['teman']);
  });
});

describe('Banjir pesan & tipe data jaringan (SEC-05)', () => {
  it(`1000 aksi beruntun → siaran ≤ ${ACT_BURST}; aksi tanpa perubahan tidak disiarkan; nama objek → "Teman"`, async () => {
    const bus = new Bus(), H = await makeHost(bus);
    const A = await joinClient(bus, { toString: 1, valueOf: 1 });   // String(objek) dulu melempar di host
    expect(A.box.result).toEqual({ ok: true });
    expect(H.L.find('p2')!.name).toBe('Teman');
    const hp = A.hPeer()!, lobbies = () => hp.sent.filter((m) => m.t === 'lobby').length;
    const c0 = H.st.changed, l0 = lobbies();
    for (let i = 0; i < 1000; i++) hp.onRel!({ t: 'act', a: 'ready', ready: i % 2 === 0 });
    expect(H.st.changed - c0).toBeLessThanOrEqual(ACT_BURST);
    expect(lobbies() - l0).toBeLessThanOrEqual(ACT_BURST);
    await vi.advanceTimersByTimeAsync(5000);   // jatah aksi pulih
    const p = H.L.find('p2')!, c1 = H.st.changed;
    hp.onRel!({ t: 'act', a: 'ready', ready: p.ready });
    hp.onRel!({ t: 'act', a: 'team', team: p.team });
    hp.onRel!({ t: 'act', a: 'team', team: 'ungu' });
    hp.onRel!({ t: 'act', a: 'loadout', weapon: p.weapon, scope: p.scope, pistol: p.pistol, pscope: p.pscope, melee: p.melee, variant: p.variant });
    // nilai rusak diabaikan, tidak ditafsirkan (dulu !!"tidak" = siap, !!"ya" = AFK nyala)
    const r0 = p.ready;
    hp.onRel!({ t: 'act', a: 'ready', ready: r0 ? 0 : 'tidak' });
    hp.onRel!({ t: 'act', a: 'afk', on: 'ya' });
    expect(p.ready).toBe(r0);
    expect(H.st.afk).toEqual([]);
    expect(H.st.changed).toBe(c1);
    expect(H.st.loadouts).toBe(0);
    hp.onRel!({ t: 'act', a: 'ready', ready: !p.ready });
    expect(H.st.changed).toBe(c1 + 1);
    hp.onRel!({ t: 'act', a: 'loadout', weapon: 'akm', scope: 'iron', pistol: 'deagle', pscope: 'iron', melee: 'knife', variant: 'f' });
    expect(H.st.changed).toBe(c1 + 2);
    expect(H.st.loadouts).toBe(1);
    // nilai jaringan berbentuk objek dengan toString rusak: tidak melempar di host
    await vi.advanceTimersByTimeAsync(2000);   // jatah aksi pulih
    hp.onRel!({ t: 'act', a: 'chat', scope: 'all', text: { toString: 1, valueOf: 1 } });
    expect(H.st.chats.at(-1)).toEqual(['p2', 'all', { toString: 1, valueOf: 1 }]);
    hp.onRel!({ t: 'pong', ts: { toString: 1, valueOf: 1 } });
    hp.onRel!({ t: 'pong', id: { toString: 1, valueOf: 1 } });
  });

  it('aksi keadaan lewat batas tidak hilang: yang terakhir per jenis diterapkan saat jatah pulih; aksi yang lebih baru menang', async () => {
    const bus = new Bus(), H = await makeHost(bus);
    const A = await joinClient(bus, 'Teman');
    const hp = A.hPeer()!, p = H.L.find('p2')!;
    for (let i = 0; i < ACT_BURST; i++) hp.onRel!({ t: 'act', a: 'ready', ready: i % 2 === 0 });   // jatah habis
    const lo = (weapon: string) => ({ t: 'act', a: 'loadout', weapon, scope: 'iron', pistol: 'deagle', pscope: 'iron', melee: 'knife', variant: 'f' });
    for (const w of ['akm', 'vector', 'm249', 'awm']) hp.onRel!(lo(w));      // pemain memilih-milih senjata cepat di layar Loadout
    hp.onRel!({ t: 'act', a: 'ready', ready: true });
    hp.onRel!({ t: 'act', a: 'afk', on: true });
    hp.onRel!({ t: 'act', a: 'afk', on: false });
    hp.onRel!({ t: 'act', a: 'chat', scope: 'all', text: 'lewat batas' });   // chat lewat batas dibuang (batas & umpan balik sendiri)
    expect(p.weapon).toBe('m416');
    await vi.advanceTimersByTimeAsync(2000);
    expect([p.weapon, p.variant, p.ready]).toEqual(['awm', 'f', true]);       // keadaan AKHIR pemain, bukan yang pertama / di tengah
    expect(H.st.afk).toEqual(['p2:false']);
    expect(H.st.chats).toEqual([]);
    // aksi lebih baru yang datang saat jatah ada menggantikan aksi lama yang masih menunggu (tidak ditimpa belakangan)
    for (let i = 0; i < ACT_BURST + 2; i++) hp.onRel!({ t: 'act', a: 'team', team: i % 2 ? 'blue' : 'red' });
    const pending = 'blue';
    await vi.advanceTimersByTimeAsync(ACT_REFILL * 1000 + 1);                 // satu jatah pulih, pengatur waktu belum jalan
    hp.onRel!({ t: 'act', a: 'team', team: pending === 'blue' ? 'red' : 'blue' });
    await vi.advanceTimersByTimeAsync(2000);
    expect(p.team).toBe('red');
  });

  it('teman yang terus membanjiri host ±10 s dikeluarkan; teman biasa tidak', async () => {
    const bus = new Bus(), H = await makeHost(bus);
    const A = await joinClient(bus, 'Banjir');
    const B = await joinClient(bus, 'Kalem');
    expect(H.host.pids()).toEqual(['p2', 'p3']);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    for (let t = 0; t < 14; t++) {
      for (let i = 0; i < 40; i++) A.hPeer()!.onRel!({ t: 'act', a: 'ready', ready: i % 2 === 0 });
      B.hPeer()!.onRel!({ t: 'act', a: 'ready', ready: t % 2 === 0 });
      await vi.advanceTimersByTimeAsync(1000);
    }
    warn.mockRestore();
    expect(A.hPeer()!.sent.some((m) => m.t === 'kicked')).toBe(true);
    expect(A.hPeer()!.closed).toBe(true);
    expect(B.hPeer()!.sent.some((m) => m.t === 'kicked')).toBe(false);
    expect(H.host.pids()).toEqual(['p3']);
  });
});

describe('Ping dengan nonce (SEC-08b)', () => {
  it('nonce acak per putaran (tanpa stempel waktu); pong palsu / tebakan / ulangan tidak mengubah ping; klien menggemakan nonce', async () => {
    const bus = new Bus(), H = await makeHost(bus);
    const A = await joinClient(bus, 'Teman');
    const hp = A.hPeer()!, cp = A.cPeer()!;
    await vi.advanceTimersByTimeAsync(XCFG.net.pingEvery * 1000);
    await settle();
    const png1 = hp.sent.filter((m) => m.t === 'png').at(-1)!;
    expect(typeof png1.id).toBe('number');
    expect(png1.ts).toBeUndefined();
    expect(cp.sent.filter((m) => m.t === 'pong').at(-1)).toEqual({ t: 'pong', id: png1.id });   // klien asli: gema nonce
    expect(H.host.pings()).toEqual({ p2: 0 });
    // klien nakal: berhenti membalas otomatis, mencoba memalsukan ping kecil
    cp.onRel = null;
    await vi.advanceTimersByTimeAsync(XCFG.net.pingEvery * 1000);
    const png2 = hp.sent.filter((m) => m.t === 'png').at(-1)!;
    expect(png2.id).not.toBe(png1.id);
    await vi.advanceTimersByTimeAsync(100);
    hp.onRel!({ t: 'pong', ts: performance.now() });          // gaya lama: gema stempel waktu (dulu → ping ±0)
    hp.onRel!({ t: 'pong', id: (png2.id as number) + 1 });     // tebakan
    hp.onRel!({ t: 'pong', id: String(png2.id) });
    hp.onRel!({ t: 'pong', id: png1.id });                     // nonce lama yang sudah dipakai
    expect(H.host.pings()).toEqual({ p2: 0 });
    hp.onRel!({ t: 'pong', id: png2.id });                     // balasan sah 100 ms setelah ping dikirim
    expect(H.host.pings()).toEqual({ p2: 40 });                // EMA 0 × 0.6 + 100 × 0.4
    hp.onRel!({ t: 'pong', id: png2.id });                     // nonce sekali pakai
    expect(H.host.pings()).toEqual({ p2: 40 });
  });
});

// ───────────────────────────── Peer ASLI dengan RTCPeerConnection tiruan
class FakeDC {
  readyState = 'open';
  binaryType = '';
  bufferedAmount = 0;
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  constructor(readonly label: string) {}
  send() {}
  close() { this.readyState = 'closed'; }
}
class FakeRTC {
  onicecandidate: unknown = null;
  onconnectionstatechange: unknown = null;
  ondatachannel: ((ev: { channel: FakeDC }) => void) | null = null;
  connectionState = 'new';
  private local: unknown = null;
  remote: unknown = null;
  ice: unknown[] = [];
  createDataChannel(label: string) { return new FakeDC(label); }
  async createOffer() { return { type: 'offer', sdp: 'v=0\r\noffer' }; }
  async createAnswer() { return { type: 'answer', sdp: 'v=0\r\nanswer' }; }
  async setRemoteDescription(d: { sdp?: unknown }) {
    if (!d || typeof d.sdp !== 'string' || !d.sdp.startsWith('v=0\r\n')) throw new Error('SDP rusak');
    this.remote = d;
  }
  async setLocalDescription(d: unknown) { this.local = d; }
  get localDescription() { const l = this.local; return l ? { toJSON: () => l } : null; }
  async addIceCandidate(c: unknown) { this.ice.push(c); }
  close() {}
}

describe('Peer asli: batas pesan reliable & urutan signaling', () => {
  async function realPeer(signal: (k: string, d: unknown) => void = () => {}) {
    vi.stubGlobal('RTCPeerConnection', FakeRTC);
    const { Peer: Real } = await vi.importActual<typeof import('../src/net/Peer')>('../src/net/Peer');
    const p = new Real('teman', signal as never, [], false);
    const pc = p.pc as unknown as FakeRTC, r = new FakeDC('r'), u = new FakeDC('u');
    pc.ondatachannel!({ channel: r });
    pc.ondatachannel!({ channel: u });
    return { p, pc, r };
  }

  it('host: pesan kebesaran / kebanyakan dibuang SEBELUM JSON.parse; tanpa batas (klien) semua diterima', async () => {
    const { p, r } = await realPeer();
    expect(p.open).toBe(true);
    const got: unknown[] = [];
    p.onRel = (m) => got.push(m);
    r.onmessage!({ data: JSON.stringify({ t: 'save', s: 'x'.repeat(100_000) }) });   // klien: host boleh mengirim pesan besar
    expect(got).toHaveLength(1);
    p.limitRel(100, 2, 3);
    const parse = vi.spyOn(JSON, 'parse');
    r.onmessage!({ data: JSON.stringify({ t: 'act', a: 'chat', text: 'x'.repeat(256 * 1024) }) });
    expect(parse).not.toHaveBeenCalled();
    expect(p.relDropped).toBe(1);
    parse.mockRestore();
    for (let i = 0; i < 10; i++) r.onmessage!({ data: '{"t":"act"}' });
    expect(got).toHaveLength(1 + 3);                 // 3 beruntun
    expect(p.relDropped).toBe(1 + 7);
    await vi.advanceTimersByTimeAsync(1000);         // +2 / detik
    for (let i = 0; i < 5; i++) r.onmessage!({ data: '{"t":"act"}' });
    expect(got).toHaveLength(1 + 3 + 2);
  });

  it('offer rusak lalu offer sah → yang sah dipakai; offer berikutnya diabaikan; hanya offer rusak → false; ICE tertunda maks 64', async () => {
    vi.useRealTimers();
    const sigs: [string, unknown][] = [];
    const { p, pc } = await realPeer((k, d) => sigs.push([k, d]));
    const a = p.onSignal('offer', { type: 'offer', sdp: 'rusak' });
    const b = p.onSignal('offer', { type: 'offer', sdp: 'v=0\r\nsah' });
    expect(await a).toBe(true);                       // masih ada offer lain yang mengantre
    expect(await b).toBe(true);
    expect(sigs.filter((s) => s[0] === 'answer')).toHaveLength(1);
    expect((pc.remote as { sdp: string }).sdp).toBe('v=0\r\nsah');
    expect(await p.onSignal('offer', { type: 'offer', sdp: 'v=0\r\npalsu' })).toBe(true);   // ulangan / palsu: koneksi tetap
    expect(sigs.filter((s) => s[0] === 'answer')).toHaveLength(1);
    expect((pc.remote as { sdp: string }).sdp).toBe('v=0\r\nsah');
    const q = await realPeer();
    expect(await q.p.onSignal('offer', { type: 'offer', sdp: 'rusak' })).toBe(false);
    const z = await realPeer();
    for (let i = 0; i < 200; i++) await z.p.onSignal('ice', { candidate: 'c' + i });
    expect((z.p as unknown as { pendingIce: unknown[] }).pendingIce).toHaveLength(64);
  });
});
