// tests/netcode.test.ts — netcode online (QA 2026-12-02, grup G1): epoch match di paket perintah & snapshot (teman tidak beku
// sesudah Main Lagi), bidikan tembakan klien SEBELUM recoil (hit hantu), validasi data host di klien (HTML / NaN / keadaan palsu),
// jatah perintah menurut waktu nyata (speed hack 2×), pembatas pesan AFK & banjir ganti karakter, siaran ganti karakter di tengah
// match, granat klien tanpa Set baru per frame. HostRep/ClientRep asli dengan entitas & ctx tiruan (tanpa jaringan / three render).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { ctx, type Ctx } from '../src/game/ctx';
import { bus, type GameEvents, type MatchStateName } from '../src/core/EventBus';
import { XCFG } from '../src/config/extraConfig';
import { CFG } from '../src/config/gameConfig';
import { newStats, type Entity } from '../src/entities/Entity';
import type { MoveIntent } from '../src/entities/PlayerController';
import type { NetClient, NetHost } from '../src/net/Session';
import { MatchManager } from '../src/game/MatchManager';
import { noteShotAim, shotAim } from '../src/combat/Ballistics';
import { WeaponSystem, type TriggerInput } from '../src/combat/WeaponSystem';
import { WEAPONS, type WeaponId } from '../src/config/weaponsData';
import { makeRng } from '../src/core/Rng';
import {
  H, I, MSG, NET_NUM_MAX, decodeCommands, decodeSnapshot, encodeCommands, encodeSnapshot, epochOf, msgType, qPitch, qYaw, shotTagBits,
  shotTagOf,
  type Command, type Snapshot,
} from '../src/net/protocol';
import { CmdBudget, CommandQueue, SEQ_RESTART_GAP, ShotAim } from '../src/net/sync';
import {
  ClientRep, HostRep, RemoteHuman, afkNoticeDue, cleanKillWeapon, finNum, parseHitEvent, parseMState, parseStatsRow,
} from '../src/net/NetMatch';

const NET = XCFG.net, STEP = CFG.world.fixedStep;
const OLD_SEED = 0x1234abcd, NEW_SEED = 0x55667788;
const D2R = THREE.MathUtils.degToRad;

const cmd = (seq: number, o: Partial<Command> = {}): Command =>
  ({ seq, mx: 0, mz: -1, yaw: 0.5, pitch: 0, held: 0, imp: 0, viewTick: 100 + seq, ...o });
/** Lewat kabel sungguhan: encode → decode (epoch dari header paket). */
const wire = (cmds: Command[], epoch: number) => decodeCommands(encodeCommands(cmds, epoch));
const intent = (): MoveIntent => ({ ix: 0, iz: -1, yaw: 0, jump: false, sprint: false, crouch: false, ads: false, cooking: false,
  wantFire: false, speedMult: 1 });
const aimDir = (yaw: number, pitch: number) => {
  const cp = Math.cos(pitch);
  return new THREE.Vector3(-Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp);
};
const angDeg = (a: THREE.Vector3, b: THREE.Vector3) => THREE.MathUtils.radToDeg(a.angleTo(b));
const snap = (o: Partial<Snapshot> = {}): Snapshot => ({
  tick: 100, ack: 0, epoch: epochOf(NEW_SEED), match: { state: 3, sb: 1, sr: 2, timeLeft: 300, countdown: 0, round: 1 },
  ents: [], own: null, nades: [], shots: [], fx: [], ...o,
});

/** Entitas tiruan secukupnya untuk HostRep/ClientRep (pid = pemain remote di host). */
function fakeEnt(id: number, pid: string | null, o: Record<string, unknown> = {}): Entity {
  const looks: string[] = [];
  const e = {
    id, name: 'P' + id, team: id <= 5 ? 'blue' : 'red', isPlayer: false, remote: pid ? new RemoteHuman(pid) : null, bot: null,
    puppet: false, alive: false, hp: 100, yaw: 0, pitch: 0, firePend: 0, meleeT: -1, moveMult: 1, grenadeState: 'NONE', bombUse: false,
    streak: 0, respawnT: 0, ping: 0, protectT: 0, grenades: 1, flashes: 1, lastDamageT: 0,
    intent: intent(),
    weapon: { holdingGun: true, adsActive: false, adsWant: false, shotsFired: 0 },
    loadout: { weapon: 'm416', scope: 'reddot', pistol: 'deagle', pscope: 'iron', melee: 'knife' }, pendingLoadout: null,
    stats: newStats(),
    char: { variant: 'm', protectT: 0, looks, setVariant(v: string) { this.variant = v; looks.push(v); }, setVisible() {} },
    ctrl: { setEnabled() {}, fixedUpdate() {}, syncCollider() {}, setState: vi.fn() },
    pos: new THREE.Vector3(), renderPos: new THREE.Vector3(),
    ...o,
  };
  return e as unknown as Entity;
}
/** Riwayat setVariant entitas tiruan. */
const looksOf = (e: Entity) => (e.char as unknown as { looks: string[] }).looks;

function fakeHostNet() {
  const all: Record<string, unknown>[] = [], to: [string, Record<string, unknown>][] = [];
  const net = {
    sendAll: (m: Record<string, unknown>) => { all.push(m); },
    sendTo: (pid: string, m: Record<string, unknown>) => { to.push([pid, m]); },
    sendUnr: () => {}, pids: () => [] as string[], backlog: () => 0, ping: () => 40, connected: 1,
  };
  return { net: net as unknown as NetHost, all, to };
}
const fakeClient = () => ({ sendCommands: () => {} }) as unknown as NetClient;

type DriveFn = (e: Entity, r: RemoteHuman, dt: number) => void;
const hosts: HostRep[] = [];
/** HostRep asli untuk entitas tiruan; senjata (driveWeapons) diganti `drive` (tembakan diuji lewat hook ctx.net.shotAim). */
function makeHost(ents: Entity[], net = fakeHostNet().net, drive: DriveFn = () => {}) {
  ctx.entities = ents; ctx.byId = new Map(ents.map(e => [e.id, e]));
  const hr = new HostRep(net);
  (hr as unknown as { drive: DriveFn }).drive = drive;
  hr.begin();
  hosts.push(hr);
  return hr;
}
const sendLooks = (hr: HostRep) => (hr as unknown as { sendLooks: () => void }).sendLooks();

/** Jam waktu nyata host (CmdBudget membaca performance.now). */
let clock = 0;

beforeEach(() => {
  clock = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => clock * 1000);
  ctx.time = 0; ctx.fixedIndex = 0; ctx.player = null;
  ctx.net.role = 'host'; ctx.net.seed = NEW_SEED;
  ctx.net.onShot = null; ctx.net.rewind = null; ctx.net.restore = null; ctx.net.predictHit = null; ctx.net.shotAim = null;
  ctx.entities = []; ctx.byId = new Map();
  ctx.match = { locked: false, mode: 'tdm', countdown: 0, state: 'PLAYING', winner: 'draw', roundWinner: null, roundReason: null,
    applyNet: vi.fn() } as unknown as Ctx['match'];
  ctx.bomb = { lockFor: () => false, applyNet: vi.fn() } as unknown as Ctx['bomb'];
  ctx.hud = { toast: vi.fn() } as unknown as Ctx['hud'];
  ctx.settings = { difficulty: 'normal' } as unknown as Ctx['settings'];
  ctx.grenades = { netSet: vi.fn(), netPrune: vi.fn(), explodeFx: vi.fn(), flashFx: vi.fn(), clear: vi.fn() } as unknown as Ctx['grenades'];
  ctx.deathFx = { spawn: vi.fn(), clear: vi.fn() } as unknown as Ctx['deathFx'];
  ctx.spawns = { applySpawn: vi.fn() } as unknown as Ctx['spawns'];
  ctx.breakables = { breakPanel: vi.fn(), reset: vi.fn() } as unknown as Ctx['breakables'];
});
afterEach(() => {
  for (const h of hosts) h.end();
  hosts.length = 0;
  for (const e of ctx.entities) if (e.bot) { e.bot.dispose(); e.bot = null; }
  shotAim.set = false;
  vi.restoreAllMocks();
});

// ───────────────────────────────────────────────────────────── ONL-01
describe('ONL-01 epoch match: Main Lagi / Ulangi tidak membekukan teman', () => {
  it('paket perintah: [CMD][n][epoch u16] + 17 B per perintah; paket terpotong / n palsu tidak melempar', () => {
    const buf = encodeCommands([cmd(1), cmd(2), cmd(3)], 0xabcd);
    expect(msgType(buf)).toBe(MSG.CMD);
    expect(buf.byteLength).toBe(4 + 3 * 17);
    for (let len = 0; len <= buf.byteLength; len++) {
      const out = decodeCommands(buf.slice(0, len));
      expect(out).toHaveLength(len < 4 ? 0 : Math.floor((len - 4) / 17));
      for (const c of out) expect(c.epoch).toBe(0xabcd);
    }
    const lie = new Uint8Array(encodeCommands([cmd(9)], 7));
    lie[1] = 255;                                                         // jumlah palsu
    expect(decodeCommands(lie.buffer)).toHaveLength(1);
    expect(epochOf(0x1_0000_abcd)).toBe(0xabcd);
    expect(epochOf(-1)).toBe(0xffff);
  });

  it('perintah ClientRep match lama (epoch lama, seq ±1700) dibuang & bukan tanda hidup; seq 1… match baru langsung jalan', () => {
    const e = fakeEnt(2, 'p2'), r = e.remote!;
    const hr = makeHost([e]);
    expect(hr.epoch).toBe(epochOf(NEW_SEED));
    r.silentT = 4;
    // klien belum memproses 'start' → masih mengirim perintah match lama (dulu: lastSeq antrean baru melonjak ke 1702)
    hr.onCommands('p2', wire([cmd(1700), cmd(1701), cmd(1702)], epochOf(OLD_SEED)));
    expect(r.queue.pending).toBe(0);
    expect(r.queue.lastSeq).toBe(0);
    expect(r.silentT).toBe(4);                                            // paket basi tidak menunda deteksi AFK
    // ClientRep baru: seq mulai dari 1
    let seq = 0;
    for (let t = 0; t < 30; t++) {
      clock += STEP;
      seq++;
      hr.onCommands('p2', wire([cmd(Math.max(1, seq - 2)), cmd(Math.max(1, seq - 1)), cmd(seq)].filter((c, i, a) =>
        a.findIndex(x => x.seq === c.seq) === i), hr.epoch));
      if (t === 0) expect(r.silentT).toBe(0);
      hr.fixedRemote(STEP);
    }
    expect(r.queue.lastSeq).toBe(30);                                     // tiap perintah match baru diproses (dulu: 0 sampai seq > 1702)
  });

  it('jaring pengaman antrean (epoch kebetulan sama): seq jauh di bawah lastSeq pada antrean kosong = sesi baru', () => {
    const q = new CommandQueue(NET.cmdQueueMax);
    q.push([cmd(1698), cmd(1699), cmd(1700)]);
    while (q.pending) q.next(STEP, NET.idleCmd);
    expect(q.lastSeq).toBe(1700);
    q.push([cmd(1700 - SEQ_RESTART_GAP)]);                                // hanya terlambat → tetap basi
    q.push([cmd(1400)]);                                                  // sangat terlambat (> 2 s) tapi bukan awal sesi → basi
    expect(q.pending).toBe(0);
    expect(q.lastSeq).toBe(1700);
    q.push([cmd(1), cmd(2), cmd(3)]);                                     // ClientRep baru
    expect(q.pending).toBe(3);
    expect(q.next(STEP, NET.idleCmd)!.cmd.seq).toBe(1);
    const busy = new CommandQueue(NET.cmdQueueMax);                       // antrean berisi → seq rendah tidak memulai ulang
    busy.push([cmd(1699), cmd(1700)]); busy.next(STEP, NET.idleCmd);
    busy.push([cmd(5)]);
    expect(busy.pending).toBe(1);
    expect(busy.next(STEP, NET.idleCmd)!.cmd.seq).toBe(1700);
  });

  it('snapshot: epoch ikut di header; klien membuang snapshot match lain (layar hasil lama tidak menimpa match baru)', () => {
    const out = decodeSnapshot(encodeSnapshot(snap({ epoch: 0x4242 })))!;
    expect(out.epoch).toBe(0x4242);
    ctx.net.role = 'client'; ctx.net.seed = NEW_SEED;
    const cr = new ClientRep(fakeClient());
    const applyNet = ctx.match.applyNet as unknown as ReturnType<typeof vi.fn>;
    cr.onSnapshot(decodeSnapshot(encodeSnapshot(snap({ epoch: epochOf(OLD_SEED), tick: 500, match: { state: 6, sb: 50, sr: 3,
      timeLeft: 0, countdown: 0, round: 1 } })))!);
    expect(cr.diag.snaps).toBe(0);
    expect(applyNet).not.toHaveBeenCalled();
    cr.onSnapshot(decodeSnapshot(encodeSnapshot(snap({ tick: 10 })))!);
    expect(cr.diag.snaps).toBe(1);
    expect(applyNet).toHaveBeenCalledTimes(1);
  });
});

// ───────────────────────────────────────────────────────────── SEN-01
describe('SEN-01 bidikan tembakan klien sebelum recoil (hit hantu)', () => {
  it('klien: bidikan dicatat di awal tembakan & dipakai TEPAT satu perintah (+ tag nomor tembakan)', () => {
    ctx.net.role = 'client';
    const cr = new ClientRep(fakeClient());
    const p = fakeEnt(1, null, { isPlayer: true, yaw: 1.0, pitch: 0.1 }), it = intent();
    p.weapon.shotsFired = 3;                                              // WeaponSystem menaikkan shotsFired sebelum fireOne
    noteShotAim(p);
    p.yaw += D2R(0.3); p.pitch += D2R(1.2);                               // recoil tembakan itu (rig.addLook)
    p.weapon.shotsFired = 4; noteShotAim(p);                              // tembakan kedua di frame yang sama tidak menimpa
    const c1 = cr.command(it, p);
    expect(c1.yaw).toBe(qYaw(1.0));
    expect(c1.pitch).toBe(qPitch(0.1));
    expect(shotTagOf(c1.held)).toBe((3 % 3) + 1);                         // tembakan ke-3
    expect(c1.held & 63).toBe(0);                                         // bit tombol lain tidak tersentuh tag
    expect(it.yaw).toBe(c1.yaw);                                          // prediksi gerak klien = host
    expect(shotAim.set).toBe(false);
    const c2 = cr.command(it, p);                                         // perintah berikutnya: bidikan sekarang, tanpa SHOT
    expect(shotTagOf(c2.held)).toBe(0);
    expect(c2.pitch).toBe(qPitch(p.pitch));
    // hanya pemain lokal klien online
    ctx.net.role = 'host'; noteShotAim(p); expect(shotAim.set).toBe(false);
    ctx.net.role = 'offline'; noteShotAim(p); expect(shotAim.set).toBe(false);
    ctx.net.role = 'client'; noteShotAim(fakeEnt(3, null)); expect(shotAim.set).toBe(false);
    noteShotAim(p); expect(shotAim.set).toBe(true);
    new ClientRep(fakeClient());                                          // match baru: penanda lama dibuang
    expect(shotAim.set).toBe(false);
  });

  it('host: tembakan remote memakai bidikan tembakan bernomor sama walau jadwal tembak host jatuh 0–6 perintah kemudian', () => {
    // klien (ClientRep asli): tembakan ke-5 di frame N → recoil 1.2° → perintah N+1 (tag) … N+9 (bidikan sesudah recoil)
    ctx.net.role = 'client';
    const cr = new ClientRep(fakeClient());
    const AIM = { yaw: 2.0, pitch: -0.05 };
    const p = fakeEnt(1, null, { isPlayer: true, yaw: AIM.yaw, pitch: AIM.pitch }), it = intent();
    p.weapon.shotsFired = 5; noteShotAim(p);
    p.yaw += D2R(0.4); p.pitch += D2R(1.2);
    const sent = [cr.command(it, p)];
    for (let k = 0; k < 8; k++) { p.pitch += D2R(0.05); sent.push(cr.command(it, p)); }
    const clientDir = aimDir(qYaw(AIM.yaw), qPitch(AIM.pitch));
    ctx.net.role = 'host';
    const fire = (atSeq: number, shotN: number) => {
      const e = fakeEnt(2, 'p2'), r = e.remote!;
      let used: boolean | null = null;
      const dir = new THREE.Vector3(), naive = new THREE.Vector3();
      const hr = makeHost([e], undefined, (ent) => {
        if (r.queue.lastSeq !== atSeq) return;
        ent.weapon.shotsFired = shotN;                                  // WeaponSystem host: shotsFired++ lalu fireOne
        naive.copy(aimDir(ent.yaw, ent.pitch));                         // kode lama: yaw/pitch perintah sekarang
        used = ctx.net.shotAim!(ent, dir);
        if (!used) dir.copy(naive);
      });
      hr.onCommands('p2', wire(sent, hr.epoch));
      for (let t = 0; t < sent.length; t++) { clock += STEP; hr.fixedRemote(STEP); }
      return { used, dir, naive };
    };
    for (let late = 0; late <= 6; late++) {
      const f = fire(1 + late, 5);
      expect(f.used).toBe(true);
      expect(angDeg(f.dir, clientDir)).toBeLessThan(0.05);               // host = prediksi klien
      if (late > 0) expect(angDeg(f.naive, clientDir)).toBeGreaterThan(1); // dulu: satu hentakan recoil lebih tinggi
    }
    expect(fire(2, 6).used).toBe(false);                                   // tembakan lain tidak memakai bidikan ini
    expect(fire(9, 5).used).toBe(false);                                   // > 6 perintah: kedaluwarsa
  });

  it('host terlambat satu tembakan: bidikan tembakan berikutnya yang sudah tiba tidak menimpa bidikan tembakan yang belum keluar', () => {
    // klien: tembakan 5 (perintah 1), tembakan 6 (perintah 3) — host baru menembak 5 di perintah 4 & 6 di perintah 5
    ctx.net.role = 'client';
    const cr = new ClientRep(fakeClient());
    const p = fakeEnt(1, null, { isPlayer: true, yaw: 0.7, pitch: 0 }), it = intent();
    const want: THREE.Vector3[] = [];
    const shoot = (n: number) => {
      p.weapon.shotsFired = n; want[n] = aimDir(qYaw(p.yaw), qPitch(p.pitch)); noteShotAim(p); p.pitch += D2R(1.2);
    };
    shoot(5);
    const sent = [cr.command(it, p), cr.command(it, p)];
    shoot(6);
    sent.push(cr.command(it, p), cr.command(it, p), cr.command(it, p));
    ctx.net.role = 'host';
    const e = fakeEnt(2, 'p2'), r = e.remote!;
    const got: [number, boolean, number][] = [];
    const hr = makeHost([e], undefined, (ent) => {
      const n = r.queue.lastSeq === 4 ? 5 : r.queue.lastSeq === 5 ? 6 : 0;
      if (!n) return;
      ent.weapon.shotsFired = n;
      const dir = new THREE.Vector3(), used = ctx.net.shotAim!(ent, dir);
      got.push([n, used, used ? angDeg(dir, want[n]) : 99]);
    });
    hr.onCommands('p2', wire(sent, hr.epoch));
    for (let t = 0; t < sent.length; t++) { clock += STEP; hr.fixedRemote(STEP); }
    expect(got.map(g => [g[0], g[1]])).toEqual([[5, true], [6, true]]);    // dulu (satu slot + paritas): tembakan 5 kehilangan bidikannya
    for (const g of got) expect(g[2]).toBeLessThan(0.05);
  });

  it('semprot AUTO (WeaponSystem asli, FPS klien/host & jitter beragam): host = bidikan tembakan klien; kode lama ±1 hentakan', () => {
    // 432 semprotan M416 (klien 60/90/144/165 Hz × host 60/90/144 Hz × 3/6/15 peluru, latensi 2–5 tick, jitter 0–2 tick, jari dilepas
    // acak sebelum peluru berikutnya) + 3 senjata × 6 kasus tetap 15 peluru (M416, AKM, Vector). Tanpa gerak mouse: galat 0 (host
    // memakai bidikan bertag, atau menembak lebih dulu dengan bidikan perintah = bidikan sebelum tembakan itu). Dengan tarikan
    // kompensasi recoil 14°/s: sisa galat = gerak mouse ≤ 2 tick saat host menembak LEBIH DULU dari klien (≤ 0.47°); kode lama 0.7–1.9°.
    const rr = makeRng(99);
    let errStill = 0, errPull = 0, old = 0, n = 0;
    const take = (r: ReturnType<typeof spray>, pull: number) => {
      if (pull) errPull = Math.max(errPull, r.maxErr); else errStill = Math.max(errStill, r.maxErr);
      old = Math.max(old, r.maxOld); n++;
    };
    const cases = [
      { clientHz: 90, hostHz: 90, hostPhase: 0.004, lat: 3, jitter: 0 },
      { clientHz: 144, hostHz: 60, hostPhase: 0.009, lat: 4, jitter: 2 },
      { clientHz: 60, hostHz: 144, hostPhase: 0.002, lat: 2, jitter: 1.5 },
    ];
    for (const weapon of ['m416', 'akm', 'vector'] as WeaponId[]) for (const [i, c] of cases.entries()) for (const pull of [0, 14]) {
      const r = spray({ ...c, weapon, pull, shots: 15, seed: 11 + i });
      expect(r.maxOld).toBeGreaterThan(0.6 * WEAPONS[weapon].recoilVert);   // kode lama: bidikan sesudah recoil
      take(r, pull);
    }
    for (const clientHz of [60, 90, 144, 165]) for (const hostHz of [60, 90, 144]) for (const shots of [3, 6, 15]) for (let k = 0; k < 12; k++) {
      const pull = k % 2 ? 14 : 0;
      take(spray({ weapon: 'm416', shots, clientHz, hostHz, hostPhase: rr() / hostHz, lat: 2 + rr() * 3, jitter: rr() * 2, pull,
        seed: 1000 + n, release: rr() * 0.95 }), pull);
    }
    expect(n).toBe(18 + 432);
    expect(errStill).toBeLessThan(0.01);
    expect(errPull).toBeLessThan(0.6);
    expect(old).toBeGreaterThan(1.8);
  });

  it('ShotAim: cincin per nomor tembakan — sekali pakai, tembakan lewat dibuang, kedaluwarsa, clear (AFK / bergabung ulang)', () => {
    const tag = (n: number, o: Partial<Command> = {}) => cmd(100 + n, { held: H.FIRE | shotTagBits(n), ...o });
    const a = new ShotAim(3);
    expect(a.take(1)).toBe(false);
    expect([shotTagBits(0), shotTagBits(1), shotTagBits(2), shotTagBits(3)]).toEqual([64, 128, 192, 64]);
    a.onCommand(tag(7, { yaw: 1, pitch: 0.2 }));
    expect(a.pending).toBe(true);
    expect(a.take(7)).toBe(true);
    expect([a.yaw, a.pitch]).toEqual([1, 0.2]);
    expect(a.take(7)).toBe(false);                                        // sekali pakai
    a.onCommand(tag(8, { yaw: 2 })); a.onCommand(tag(9, { yaw: 3 }));     // dua bidikan menunggu (host terlambat)
    expect(a.take(8)).toBe(true); expect(a.yaw).toBe(2);
    expect(a.take(9)).toBe(true); expect(a.yaw).toBe(3);
    a.onCommand(tag(10));                                                 // host menembak 11 lebih dulu (cepat) → 10 sudah lewat
    expect(a.take(11)).toBe(false);
    expect(a.take(13)).toBe(false);                                       // bidikan 10 (slot sama dengan 13) sudah dibuang
    a.onCommand(tag(14));
    for (let k = 0; k < 3; k++) a.onCommand(cmd(200 + k));
    expect(a.pending).toBe(true);
    a.onCommand(cmd(203));                                                // > keep perintah
    expect(a.pending).toBe(false);
    a.onCommand(tag(15)); a.clear();
    expect(a.take(15)).toBe(false);
  });
});

/** Simulasi semprot AUTO dengan WeaponSystem ASLI di kedua sisi: klien (frame `clientHz`: perintah di fixed tick awal frame, lalu
 *  senjata di update frame — urutan GameLoop) → jaringan (paket 3 perintah terakhir, latensi + jitter acak per paket, tick) → host
 *  (frame `hostHz`; perintah satu per tick, kejar bila menumpuk; jadwal tembak memakai ctx.time frame host). Recoil vertikal /
 *  horizontal senjata per peluru + tarikan mouse kompensasi `pull` °/s; jari dilepas `release` × interval sesudah peluru ke-`shots`.
 *  maxErr = sudut terbesar bidikan tembakan ke-n di host vs di klien (prediksi hitmarker klien); maxOld = sama untuk kode lama
 *  (perintah membawa bidikan saat perintah dibuat = sesudah recoil). clientShots ≠ hostShots = keterbatasan jadwal tembak per waktu
 *  host (±1 peluru terakhir di ±8% semprotan; dicatat, bukan cakupan bidikan). */
function spray(o: { weapon: WeaponId; shots: number; clientHz: number; hostHz: number; hostPhase: number; lat: number; jitter: number;
  pull: number; seed: number; release?: number }) {
  const rnd = makeRng(o.seed), def = WEAPONS[o.weapon];
  const cw = new WeaponSystem(1), hw = new WeaponSystem(2);
  cw.setLoadout(o.weapon, 'reddot'); hw.setLoadout(o.weapon, 'reddot'); cw.refill(); hw.refill();
  const ct: TriggerInput = { pressed: false, held: false, reload: false, modeSwitch: false, ads: false, sprinting: false };
  const ht: TriggerInput = { ...ct };
  const clientAim: { yaw: number; pitch: number }[] = [];
  const mark = { set: false, yaw: 0, pitch: 0, n: 0 };
  const oldAim = new Map<number, { yaw: number; pitch: number }>();
  const inflight: { at: number; cmds: Command[] }[] = [], recent: Command[] = [];
  const q = new CommandQueue(NET.cmdQueueMax), aim = new ShotAim();
  let yaw = 1.0, pitch = 0, seq = 0, held = 0, imp = 0, cAcc = 0, cTime = 0, hAcc = 0, hTime = 0, hYaw = 0, hPitch = 0, cmdSeq = 0;
  let tc = 0, th = o.hostPhase, used = 0, maxErr = 0, maxOld = 0, hostShots = 0, lastShotT = -1;
  const interval = 60 / def.rpm, relAfter = (o.release ?? 0) * interval;   // jari dilepas relAfter s sesudah peluru terakhir
  const dtc = 1 / o.clientHz, dth = 1 / o.hostHz;
  const err = (a: { yaw: number; pitch: number }, b: { yaw: number; pitch: number }) => angDeg(aimDir(a.yaw, a.pitch), aimDir(b.yaw, b.pitch));
  while (tc < 4 && th < 4) {
    if (tc <= th) {                                                      // frame klien
      cAcc += dtc;
      while (cAcc >= STEP) {
        cAcc -= STEP;
        const shot = mark.set; mark.set = false;
        const c: Command = { seq: ++seq, mx: 0, mz: 0, yaw: qYaw(shot ? mark.yaw : yaw), pitch: qPitch(shot ? mark.pitch : pitch),
          held: held | (shot ? shotTagBits(mark.n) : 0), imp, viewTick: 0 };
        oldAim.set(c.seq, { yaw: qYaw(yaw), pitch: qPitch(pitch) });
        imp = 0;
        recent.push(c); if (recent.length > NET.cmdRedundancy) recent.shift();   // paket = 3 perintah terakhir (ClientRep.afterStep)
        inflight.push({ at: tc + (o.lat + rnd() * o.jitter) * STEP, cmds: recent.slice() });
      }
      cTime += dtc;
      pitch -= D2R(o.pull) * dtc;                                        // tarikan mouse melawan recoil
      const want = tc >= 0.05 && (cw.shotsFired < o.shots || cTime < lastShotT + relAfter);
      ct.pressed = want && !held; ct.held = want;
      if (ct.pressed) imp |= I.FIRE_P;
      held = want ? H.FIRE : 0;
      cw.update(dtc, cTime, ct, () => {
        const n = cw.shotsFired;
        lastShotT = cTime;
        clientAim[n] = { yaw: qYaw(yaw), pitch: qPitch(pitch) };
        if (!mark.set) { mark.set = true; mark.yaw = yaw; mark.pitch = pitch; mark.n = n; }
        pitch += D2R(def.recoilVert); yaw += D2R((rnd() * 2 - 1) * def.recoilHorz);
      });
      tc += dtc;
    } else {                                                             // frame host
      hAcc += dth;
      while (hAcc >= STEP) {
        hAcc -= STEP;
        for (let i = 0; i < inflight.length;) if (inflight[i].at <= th) { q.push(inflight[i].cmds); inflight.splice(i, 1); } else i++;
        for (let k = q.pending > NET.cmdCatchUp ? 2 : 1; k > 0; k--) {
          const n = q.next(STEP, NET.idleCmd);
          if (!n) break;
          const c = n.cmd;
          cmdSeq = c.seq; aim.onCommand(c); hYaw = c.yaw; hPitch = c.pitch;
          ht.pressed = !!(c.imp & I.FIRE_P); ht.held = !!(c.held & H.FIRE);
          hw.update(STEP, hTime, ht, () => {
            const m = hw.shotsFired, u = aim.take(m);
            if (u) used++;
            hostShots++;
            const ha = u ? { yaw: aim.yaw, pitch: aim.pitch } : { yaw: hYaw, pitch: hPitch };
            if (!clientAim[m]) return;                                   // tembakan host yang tidak pernah ditembakkan klien
            maxErr = Math.max(maxErr, err(ha, clientAim[m]));
            maxOld = Math.max(maxOld, err(oldAim.get(cmdSeq)!, clientAim[m]));
          });
        }
      }
      hTime += dth;
      th += dth;
    }
  }
  return { clientShots: cw.shotsFired, hostShots, used, maxErr, maxOld };
}

// ───────────────────────────────────────────────────────────── SEC-01a
describe('SEC-01a data host di klien: id senjata, statistik, bagian tubuh, notice', () => {
  it('cleanKillWeapon: id dikenal diteruskan, selain itu "melee"', () => {
    for (const w of ['m416', 'awm', 'deagle', 'k400', 'c4', 'fall', 'melee', 'knife', 'karambit', 'tomahawk']) expect(cleanKillWeapon(w)).toBe(w);
    for (const w of ['<img src=x onerror=alert(1)>', '', 'M416', '__proto__', 'constructor', 7, null, undefined, { id: 'm416' }, ['m416']])
      expect(cleanKillWeapon(w)).toBe('melee');
  });

  it('event kill ber-HTML: korban tetap mati, killfeed menerima "melee"', () => {
    ctx.net.role = 'client';
    const v = fakeEnt(7, null, { alive: true }), k = fakeEnt(2, null);
    ctx.entities = [k, v]; ctx.byId = new Map([[2, k], [7, v]]);
    const cr = new ClientRep(fakeClient());
    const got: GameEvents['kill'][] = [];
    const off = bus.on('kill', (p) => got.push(p));
    try {
      cr.onEvent({ e: 'kill', k: 2, v: 7, w: '<img src=x onerror=alert(1)>', hs: 'yes', ix: 'a', iy: {}, iz: Infinity });
      cr.onEvent({ e: 'kill', k: { toString: () => 2 }, v: 7, w: 'm416' });   // dulu Number({…}) → melempar / NaN
    } finally { off(); }
    expect(got).toHaveLength(1);
    expect(got[0]).toEqual({ killerId: 2, victimId: 7, weaponId: 'melee', headshot: false });
    expect(v.alive).toBe(false);
    expect(k.stats.kills).toBe(1);
  });

  it('baris statistik: string / objek / NaN / Infinity → angka finit 0…1e7; ping −3…99999; baris rusak dilewati', () => {
    expect(parseStatsRow(null)).toBeNull();
    expect(parseStatsRow('x')).toBeNull();
    expect(parseStatsRow([1, 2, 3])).toBeNull();
    expect(parseStatsRow(['1', 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])).toBeNull();
    const row = parseStatsRow([3, '<b>X</b>', NaN, Infinity, -5, 1e12, { a: 1 }, null, 2.6, [], 4, 'p', -1])!;
    expect(row).toEqual([3, 0, 0, 0, 0, 1e7, 0, 0, 3, 0, 4, -1, 0, 0]);
    expect(parseStatsRow([3, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, -2, 1, 2])).toEqual([3, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, -2, 1, 2]);
    ctx.net.role = 'client';
    const e = fakeEnt(3, null);
    ctx.entities = [e]; ctx.byId = new Map([[3, e]]);
    const cr = new ClientRep(fakeClient());
    cr.onEvent({ e: 'stats', s: [[3, '<b>X</b>', NaN, { valueOf: () => 1 }, 'x', 1, 2, 3, 4, 5, 6]] });
    cr.onEvent({ e: 'stats', s: 'bukan array' });
    for (const [key, val] of Object.entries(e.stats)) {
      expect(Number.isFinite(val), key).toBe(true);
      expect(val, key).toBeGreaterThanOrEqual(0);
    }
    expect(e.ping).toBe(-1);
  });

  it('event hit: bagian tubuh palsu / angka rusak diabaikan; notice: hanya teks, maks 200 karakter', () => {
    const ok = { a: 2, v: 7, p: 'head', d: 41, hs: true, dist: 12.5, fx: 1, fz: -3 };
    expect(parseHitEvent(ok)).toEqual({ attackerId: 2, victimId: 7, part: 'head', damage: 41, headshot: true, dist: 12.5, fromX: 1, fromZ: -3 });
    expect(parseHitEvent({ ...ok, p: '<b>' })).toBeNull();
    expect(parseHitEvent({ ...ok, p: 'toString' })).toBeNull();
    expect(parseHitEvent({ ...ok, d: 'x' })).toBeNull();
    expect(parseHitEvent({ ...ok, fx: NaN })).toBeNull();
    ctx.net.role = 'client';
    const cr = new ClientRep(fakeClient());
    let hits = 0;
    const off = bus.on('hit', () => { hits++; });
    try {
      cr.onEvent({ e: 'hit', ...ok, p: 'kepala' });
      cr.onEvent({ e: 'hit', ...ok, d: Infinity });
      expect(hits).toBe(0);
      cr.onEvent({ e: 'hit', ...ok });
      expect(hits).toBe(1);
    } finally { off(); }
    const toast = ctx.hud.toast as unknown as ReturnType<typeof vi.fn>;
    cr.onEvent({ e: 'notice', text: { a: 1 } });
    cr.onEvent({ e: 'notice' });
    expect(toast).not.toHaveBeenCalled();
    cr.onEvent({ e: 'notice', text: 'x'.repeat(5000) });
    expect(toast).toHaveBeenCalledTimes(1);
    expect((toast.mock.calls[0][0] as string).length).toBe(200);
  });
});

// ───────────────────────────────────────────────────────────── SEC-04
describe('SEC-04 jatah perintah per waktu nyata (speed hack)', () => {
  /** Satu tick host pada waktu nyata `clock` (jam dimajukan pemanggil). */
  const tick = (hr: HostRep) => hr.fixedRemote(STEP);

  it('klien membanjiri 2 perintah per tick selama 600 tick → host menjalankan ≤ 600 + batas jatah (dulu ±1200: 2× cepat)', () => {
    const e = fakeEnt(2, 'p2');
    let ran = 0;
    const hr = makeHost([e], undefined, () => { ran++; });               // drive = sekali per perintah yang dijalankan (take)
    let seq = 0;
    for (let t = 0; t < 600; t++) {
      clock = t * STEP;
      hr.onCommands('p2', wire([cmd(++seq), cmd(++seq)], hr.epoch));
      tick(hr);
    }
    expect(ran).toBeLessThanOrEqual(600 + NET.cmdQueueMax + CFG.world.maxSubSteps);
    expect(ran).toBeGreaterThanOrEqual(600);                               // perintah biasa tetap 1 per tick
  });

  it('jitter 3 tick lalu lag 10 tick → kejar selesai ≤ 12 tick, tanpa perintah hilang', () => {
    const e = fakeEnt(2, 'p2'), r = e.remote!;
    let ran = 0;
    const hr = makeHost([e], undefined, () => { ran++; });
    let seq = 0, maxPend = 0;
    const out: Command[] = [];
    const deliver = () => { hr.onCommands('p2', wire(out.splice(0), hr.epoch)); };
    for (let t = 0; t < 300; t++) {                                       // jitter: paket tiba bertiga tiap 3 tick
      clock = t * STEP; out.push(cmd(++seq));
      if (t % 3 === 2) deliver();
      tick(hr); maxPend = Math.max(maxPend, r.queue.pending);
    }
    expect(maxPend).toBeLessThanOrEqual(NET.cmdCatchUp);
    deliver();
    for (let t = 300; t < 310; t++) { clock = t * STEP; out.push(cmd(++seq)); tick(hr); }   // lag 10 tick: tidak ada paket
    clock = 310 * STEP; out.push(cmd(++seq)); deliver();                 // semuanya tiba sekaligus
    let n = 0;
    tick(hr);
    while (r.queue.pending > NET.cmdCatchUp && n < 60) { n++; clock = (310 + n) * STEP; out.push(cmd(++seq)); deliver(); tick(hr); }
    expect(n).toBeLessThanOrEqual(12);
    expect(ran + r.queue.pending).toBe(seq);                               // tidak ada yang dibuang / digabung
  });

  it('host tersendat (tick hilang) → antrean sah tetap dikejar; jam klien 0.1% lebih cepat tidak menumpuk', () => {
    const e = fakeEnt(2, 'p2'), r = e.remote!;
    let ran = 0;
    const hr = makeHost([e], undefined, () => { ran++; });
    let seq = 0, real = 0;
    for (let t = 0; t < 60; t++) { clock = (real = t) * STEP; hr.onCommands('p2', wire([cmd(++seq)], hr.epoch)); tick(hr); }
    for (let k = 0; k < 10; k++) { clock = ++real * STEP; hr.onCommands('p2', wire([cmd(++seq)], hr.epoch)); }   // 10 tick tanpa frame host
    for (let k = 0; k < CFG.world.maxSubSteps; k++) tick(hr);              // GameLoop: maks maxSubSteps tick sekaligus, sisanya hilang
    let n = 0;
    while (r.queue.pending > NET.cmdCatchUp && n < 60) { n++; clock = ++real * STEP; hr.onCommands('p2', wire([cmd(++seq)], hr.epoch)); tick(hr); }
    expect(n).toBeLessThanOrEqual(12);
    expect(ran + r.queue.pending).toBe(seq);
    // jam klien 0.1% lebih cepat: 20 000 tick host → ±20 020 perintah, antrean tetap pendek (kelonggaran jatah 0.2%)
    let maxPend = 0, cSeq = seq;
    const base = real;
    for (let t = 1; t <= 20000; t++) {
      clock = (base + t) * STEP;
      const want = seq + Math.floor(t * 1.001);
      const batch: Command[] = [];
      while (cSeq < want) batch.push(cmd(++cSeq));
      if (batch.length) hr.onCommands('p2', wire(batch, hr.epoch));
      tick(hr); maxPend = Math.max(maxPend, r.queue.pending);
    }
    expect(maxPend).toBeLessThanOrEqual(NET.cmdCatchUp + 2);
    expect(ran + r.queue.pending).toBe(cSeq);
  });

  it('CmdBudget: jatah maks cap, kejar hanya dengan jatah ≥ 2, reset', () => {
    const b = new CmdBudget(5, STEP, 1);
    b.accrue(0);
    expect(b.value).toBe(1);
    expect(b.canCatchUp(10, 3)).toBe(false);
    b.accrue(100 * STEP);
    expect(b.value).toBe(5);                                              // dibatasi cap
    expect(b.canCatchUp(3, 3)).toBe(false);                               // antrean tidak menumpuk
    expect(b.canCatchUp(4, 3)).toBe(true);
    for (let i = 0; i < 20; i++) b.spend();
    expect(b.value).toBe(-5);
    b.accrue(99 * STEP);                                                  // jam mundur: diabaikan
    expect(b.value).toBe(-5);
    b.reset();
    expect(b.value).toBe(1);
  });
});

// ───────────────────────────────────────────────────────────── SEC-07a
describe('SEC-07a angka tak-finit & keadaan palsu dari host', () => {
  it('decodeSnapshot: waktu match rusak → null; entitas / keadaan sendiri / granat / efek rusak → rekaman itu saja dibuang', () => {
    const own = { x: 1, y: 2, z: 3, vx: 0, vz: 0, velY: 0, crouchT: 0, coyote: 0, jumpBuf: 0, airCap: 9, peakY: 2, stepPhase: 1,
      grounded: true, crouched: false, sprinting: false, crouchQueued: null, ammo: 30, reserve: 90, modeIdx: 0, grenades: 1, shots: 0,
      flashes: 1, ammo2: 7, reserve2: 21, mode2: 0 };
    const ent = (id: number, x: number) => ({ id, flags: 1, x, y: 0, z: 0, yaw: 0, pitch: 0, vx: 0, vz: 0, hp: 100, crouchT: 0, slot: 0,
      gstate: 0, meleeKind: 0, meleeT: -1, reloadP: -1, throwAnimT: -1, stepPhase: 0 });
    const s = snap({ ents: [ent(1, 5), ent(2, NaN), ent(3, 1e30), ent(4, -7)], own: { ...own, velY: NaN },
      nades: [{ id: 1, x: Infinity, y: 0, z: 0, fuse: 1, owner: 1, kind: 'frag' }, { id: 2, x: 1, y: 2, z: 3, fuse: 1, owner: 1, kind: 'flash' }],
      shots: [{ shooter: 1, x: NaN, y: 0, z: 0, kind: 1, nx: 0, ny: 1, nz: 0, mat: 0, victim: 0, part: 0 }],
      fx: [{ type: 2, ent: 1, a: 0, x: 0, y: -Infinity, z: 0 }, { type: 5, ent: 1, a: 1, x: 0, y: 1, z: 0 }] });
    const out = decodeSnapshot(encodeSnapshot(s))!;
    expect(out).not.toBeNull();
    expect(out.ents.map(e => e.id)).toEqual([1, 4]);
    expect(out.own).toBeNull();
    expect(out.nades.map(n => n.id)).toEqual([2]);
    expect(out.shots).toHaveLength(0);
    expect(out.fx.map(f => f.type)).toEqual([5]);
    expect(decodeSnapshot(encodeSnapshot(snap({ own })))!.own).toMatchObject({ x: 1, velY: 0, ammo: 30 });
    expect(decodeSnapshot(encodeSnapshot(snap({ match: { state: 3, sb: 0, sr: 0, timeLeft: NaN, countdown: 0, round: 1 } })))).toBeNull();
    expect(decodeSnapshot(encodeSnapshot(snap({ match: { state: 3, sb: 0, sr: 0, timeLeft: 1, countdown: Infinity, round: 1 } })))).toBeNull();
    expect(NET_NUM_MAX).toBeGreaterThanOrEqual(1e6);                       // posisi, waktu, fase langkah sah jauh di bawahnya
    expect(finNum(12.5)).toBe(12.5);
    for (const v of [NaN, Infinity, -Infinity, 1e300, '3', null, undefined, {}, { valueOf: () => 3 }]) expect(finNum(v)).toBeNaN();
  });

  it('rekonsiliasi menolak keadaan sendiri tak-finit (kamera klien tidak NaN permanen)', () => {
    ctx.net.role = 'client';
    const p = fakeEnt(1, null, { isPlayer: true, alive: true });
    ctx.player = p; ctx.entities = [p]; ctx.byId = new Map([[1, p]]);
    const cr = new ClientRep(fakeClient());
    const own = { x: NaN, y: 2, z: 3, vx: 0, vz: 0, velY: 0, crouchT: 0, coyote: 0, jumpBuf: 0, airCap: 9, peakY: 2, stepPhase: 1,
      grounded: true, crouched: false, sprinting: false, crouchQueued: null, ammo: 30, reserve: 90, modeIdx: 0, grenades: 1, shots: 0,
      flashes: 1, ammo2: 7, reserve2: 21, mode2: 0 };
    cr.onSnapshot(snap({ own }));                                          // jalur langsung (tanpa decode) tetap aman
    expect(p.ctrl.setState).not.toHaveBeenCalled();
    expect(cr.smooth.toArray().every(Number.isFinite)).toBe(true);
  });

  it('mstate: keadaan tak dikenal / angka rusak diabaikan; pemenang tak dikenal → seri', () => {
    expect(parseMState({ s: 'XYZ', sb: 1, sr: 2, tl: 3, r: 1 })).toBeNull();
    expect(parseMState({ s: 'toString', sb: 1, sr: 2, tl: 3, r: 1 })).toBeNull();
    expect(parseMState({ s: 'PLAYING', sb: 'a', sr: 2, tl: 3, r: 1 })).toBeNull();
    expect(parseMState({ s: 'RESULTS', sb: 5, sr: 2, tl: 0, r: 1, w: '<b>', rw: 'blue', rr: 'hack' }))
      .toEqual({ s: 'RESULTS', w: 'draw', rw: 'blue', rr: null, sb: 5, sr: 2, tl: 0, r: 1 });
    ctx.net.role = 'client';
    const cr = new ClientRep(fakeClient());
    const applyNet = ctx.match.applyNet as unknown as ReturnType<typeof vi.fn>;
    cr.onEvent({ e: 'mstate', s: 'XYZ', w: 'red', sb: 1, sr: 1, tl: 10, r: 1 });
    expect(applyNet).not.toHaveBeenCalled();
    expect(ctx.match.winner).toBe('draw');
    cr.onEvent({ e: 'mstate', s: 'ENDED', w: 'red', sb: 1, sr: 1, tl: 10, r: 1 });
    expect(applyNet).toHaveBeenCalledTimes(1);
    expect(ctx.match.winner).toBe('red');
  });

  it('MatchManager.applyNet: keadaan tak dikenal & angka tak-finit diabaikan, skor & ronde dijepit', () => {
    ctx.teams = { scores: { blue: 0, red: 0 } } as unknown as Ctx['teams'];
    ctx.props = { reset: vi.fn() } as unknown as Ctx['props'];
    ctx.vfx = { clear: vi.fn() } as unknown as Ctx['vfx'];
    const mm = new MatchManager();
    mm.puppet = true;
    mm.applyNet('XYZ' as MatchStateName, 1, 2, 3, 0, 1);
    expect(mm.state).toBe('MENU');
    mm.applyNet('PLAYING', NaN, 0, 10, 0, 1);
    expect(mm.state).toBe('MENU');
    mm.applyNet('PLAYING', 1e9, -4, 10, 0, 1e6);
    expect(mm.state).toBe('PLAYING');
    expect(ctx.teams.scores).toEqual({ blue: 0xffff, red: 0 });
    expect(mm.round).toBe(255);
  });

  it('event ber-angka wajib (spawn, boom, flashbang, assist, glass) dengan angka rusak diabaikan tanpa melempar', () => {
    ctx.net.role = 'client';
    const e = fakeEnt(4, null, { alive: true });
    ctx.entities = [e]; ctx.byId = new Map([[4, e]]);
    const cr = new ClientRep(fakeClient());
    const evil = { toString: () => { throw new Error('x'); }, valueOf: () => { throw new Error('x'); } };
    const assists: unknown[] = [];
    const off = bus.on('assist', (p) => assists.push(p));
    try {
      expect(() => {
        cr.onEvent({ e: 'spawn', id: 4, x: 'a', y: 0, z: 0, yaw: 0 });
        cr.onEvent({ e: 'spawn', id: 4, x: 1, y: evil, z: 0, yaw: 0 });
        cr.onEvent({ e: 'boom', x: NaN, y: 0, z: 0, o: 1 });
        cr.onEvent({ e: 'flashbang', x: 0, y: 0, z: 0, o: 'p' });
        cr.onEvent({ e: 'assist', id: evil, v: 2 });
        for (const i of [-1, 1.5, 'a', null, 1e30]) cr.onEvent({ e: 'glass', i });
      }).not.toThrow();
    } finally { off(); }
    expect(ctx.spawns.applySpawn).not.toHaveBeenCalled();
    expect(ctx.grenades.explodeFx).not.toHaveBeenCalled();
    expect(ctx.grenades.flashFx).not.toHaveBeenCalled();
    expect(ctx.breakables.breakPanel).not.toHaveBeenCalled();
    expect(assists).toHaveLength(0);
    cr.onEvent({ e: 'spawn', id: 4, x: 1, y: 2, z: 3, yaw: 0.5 });
    cr.onEvent({ e: 'glass', i: 2 });
    expect(ctx.spawns.applySpawn).toHaveBeenCalledTimes(1);
    expect(ctx.breakables.breakPanel).toHaveBeenCalledWith(2);
  });
});

// ───────────────────────────────────────────────────────────── SEC-05b
describe('SEC-05b banjir AFK / ganti karakter dari satu klien', () => {
  it('afkNoticeDue: maks 2 pesan per pemain tiap afkAfter detik; siklus AFK sah selalu tampil', () => {
    const gap = NET.afkAfter;
    const run = (events: [number, '' | 'client'][]) => {
      let at = -Infinity, at2 = -Infinity, shown = 0;
      for (const [t, reason] of events) if (afkNoticeDue(reason, at2, t, gap)) { shown++; at2 = at; at = t; }
      return shown;
    };
    const flood: [number, '' | 'client'][] = Array.from({ length: 300 }, (_, i) => [i * 0.01, i % 2 === 0 ? 'client' : '']);
    expect(run(flood)).toBe(2);
    expect(run([[0, 'client'], [20, ''], [20 + gap, 'client'], [21 + gap, ''], [40 + 2 * gap, 'client']])).toBe(5);
    expect(afkNoticeDue('gone', 5, 5.01, gap)).toBe(true);
  });

  it('HostRep: 300 AFK bolak-balik dalam 3 s → ≤ 2 pesan; AFK sah → terputus → kembali sesudahnya tetap tampil', () => {
    const e = fakeEnt(2, 'p2'), h = fakeHostNet();
    const hr = makeHost([e], h.net);
    const notices = () => h.all.filter(m => m.e === 'notice').length;
    for (let i = 0; i < 300; i++) { ctx.time = i * 0.01; hr.setClientAfk('p2', i % 2 === 0); }
    expect(notices()).toBeLessThanOrEqual(2);
    expect(e.remote!.afk).toBe('');
    ctx.time = 3 + NET.afkAfter; hr.setClientAfk('p2', true);             // pause sah ≥ afkAfter kemudian
    expect(notices()).toBe(3);
    ctx.time += 2; hr.onPeerLeft('p2');                                    // terputus: selalu diumumkan (tidak dihitung)
    expect(notices()).toBe(4);
    ctx.time += 1; hr.onPeerRejoined('p2');
    hr.onCommands('p2', wire([cmd(1)], hr.epoch));                          // perintah pertama sesudah bergabung ulang → "kembali"
    expect(e.remote!.afk).toBe('');
    expect(notices()).toBe(5);
    expect(h.all.at(-1)).toMatchObject({ e: 'notice', text: 'P2 kembali' });
  });

  it('pembawa C4 terputus → C4 tetap dibawa slotnya (dimainkan bot), tidak dijatuhkan (keputusan pengguna 2026-12-02)', () => {
    const e = fakeEnt(2, 'p2'), h = fakeHostNet();
    const hr = makeHost([e], h.net);
    const touched: string[] = [];
    // BombSystem tiruan yang mencatat setiap anggota yang TIDAK ada (dulu onPeerLeft memanggil dropIfCarrier → C4 jatuh lalu langsung
    // dipungut lagi oleh slot yang sama, kini dimainkan bot)
    ctx.bomb = new Proxy({ lockFor: () => false, applyNet: vi.fn() } as Record<string, unknown>, {
      get(t, k) { if (typeof k === 'string' && !(k in t)) touched.push(k); return t[k as string]; },
    }) as unknown as Ctx['bomb'];
    hr.onPeerLeft('p2');
    expect(e.remote!.afk).toBe('gone');
    expect(touched).toEqual([]);
  });

  it('setLoadout: pesan tanpa perubahan diabaikan; 300 ganti karakter bergantian → 1 setVariant per siaran', () => {
    const e = fakeEnt(2, 'p2'), h = fakeHostNet();
    const hr = makeHost([e], h.net);
    const lo = { weapon: 'm416', scope: 'reddot', pistol: 'deagle', pscope: 'iron', melee: 'knife' } as const;
    hr.setLoadout('p2', { ...lo }, 'm');
    expect(e.pendingLoadout).toBeNull();
    const V = ['pharaoh', 'titan', 'valkyrie', 'v', 'frost', 'reaper'] as const;
    for (let i = 0; i < 300; i++) hr.setLoadout('p2', { ...lo, weapon: 'akm' }, V[i % V.length]);
    expect(looksOf(e)).toEqual([]);                                        // belum dipasang di tengah banjir
    expect(e.pendingLoadout).toMatchObject({ weapon: 'akm' });
    sendLooks(hr);
    expect(looksOf(e)).toEqual(['reaper']);                                // pesan terakhir (299 % 6 = 5)
    expect(h.all.filter(m => m.e === 'look')).toEqual([{ t: 'ev', e: 'look', id: 2, v: 'reaper' }]);
    sendLooks(hr);
    expect(h.all.filter(m => m.e === 'look')).toHaveLength(1);              // tanpa perubahan → tanpa siaran
  });
});

// ───────────────────────────────────────────────────────────── ONL-02
describe('ONL-02 ganti karakter di tengah match terlihat semua pemain', () => {
  it('host: varian pemain host & remote disiarkan sekali; spawn memasang varian yang tertunda', () => {
    const me = fakeEnt(1, null), friend = fakeEnt(6, 'p2'), h = fakeHostNet();
    const hr = makeHost([me, friend], h.net);
    sendLooks(hr);
    expect(h.all.filter(m => m.e === 'look')).toHaveLength(0);              // = varian di pesan 'start'
    me.char.setVariant('nova');                                            // Game.setLoadout di host
    hr.setLoadout('p2', { ...friend.loadout }, 'titan');
    sendLooks(hr);
    expect(h.all.filter(m => m.e === 'look')).toEqual([{ t: 'ev', e: 'look', id: 1, v: 'nova' }, { t: 'ev', e: 'look', id: 6, v: 'titan' }]);
    expect(friend.char.variant).toBe('titan');
    hr.setLoadout('p2', { ...friend.loadout }, 'frost');
    bus.emit('spawn', { entityId: 6, slot: 0 });                           // respawn sebelum siaran berikutnya
    expect(friend.char.variant).toBe('frost');
    expect(h.all.at(-1)).toMatchObject({ e: 'spawn', id: 6, v: 'frost' });
    sendLooks(hr);
    expect(h.all.filter(m => m.e === 'look')).toHaveLength(2);              // spawn sudah membawa varian baru
  });

  it('klien: event look divalidasi (varian dikenal, entitas ada, bukan pemain sendiri)', () => {
    ctx.net.role = 'client';
    const me = fakeEnt(1, null, { isPlayer: true }), b = fakeEnt(7, null);
    ctx.player = me; ctx.entities = [me, b]; ctx.byId = new Map([[1, me], [7, b]]);
    const cr = new ClientRep(fakeClient());
    cr.onEvent({ e: 'look', id: 7, v: '<script>' });
    cr.onEvent({ e: 'look', id: 7, v: '__proto__' });
    cr.onEvent({ e: 'look', id: 99, v: 'titan' });
    cr.onEvent({ e: 'look', id: 1, v: 'titan' });                          // karakter sendiri sudah diganti lokal
    expect(looksOf(b)).toEqual([]);
    expect(looksOf(me)).toEqual([]);
    cr.onEvent({ e: 'look', id: 7, v: 'titan' });
    cr.onEvent({ e: 'look', id: 7, v: 'titan' });
    expect(looksOf(b)).toEqual(['titan']);
  });
});

// ───────────────────────────────────────────────────────────── PERF-01a
describe('PERF-01a granat klien tanpa Set baru per frame', () => {
  it('netPrune menerima Set yang SAMA tiap frame, isinya mengikuti snapshot', () => {
    ctx.net.role = 'client';
    const cr = new ClientRep(fakeClient());
    const prune = ctx.grenades.netPrune as unknown as ReturnType<typeof vi.fn>;
    const nade = (id: number) => ({ id, x: id, y: 1, z: 2, fuse: 1.5, owner: 3, kind: 'frag' as const });
    cr.onSnapshot(snap({ tick: 10, nades: [nade(3), nade(4)] }));
    cr.update(1 / 90);
    const s1 = prune.mock.calls[0][0] as Set<number>;
    expect([...s1].sort()).toEqual([3, 4]);
    expect(ctx.grenades.netSet).toHaveBeenCalledTimes(2);
    cr.onSnapshot(snap({ tick: 12, nades: [nade(4)] }));
    cr.update(1 / 90); cr.update(1 / 90);
    expect(prune.mock.calls[1][0]).toBe(s1);
    expect(prune.mock.calls[2][0]).toBe(s1);
    expect([...s1]).toEqual([4]);
  });
});
