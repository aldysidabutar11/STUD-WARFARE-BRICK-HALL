// src/net/NetMatch.ts — replikasi saat match online (host otoritatif ↔ klien).
// HOST: pemain remote digerakkan perintah jaringan (satu per tick, aturan senjata sama dengan pemain lokal — PlayerActions),
//       snapshot 20 Hz per klien (+ keadaan gerak lengkapnya untuk rekonsiliasi), event penting lewat kanal reliable,
//       lag compensation: riwayat hitbox per frame → tembakan remote diuji terhadap posisi yang DILIHAT penembak (maks 250 ms).
// KLIEN: gerak sendiri diprediksi (KCC lokal) lalu dikoreksi dengan memutar ulang perintah yang belum dikonfirmasi; pemain lain &
//        granat diinterpolasi dengan jeda ADAPTIF (±50 ms jaringan bagus … 200 ms buruk); damage/kill/spawn/skor hanya dari host,
//        tapi hitmarker & suara kena serangan sendiri tampil instan (prediksi, dikonfirmasi host tanpa ganda).
import { parseBombNet } from '../combat/C4Bomb';
import { isVariant } from '../entities/variants';
import * as THREE from 'three';
import { ctx } from '../game/ctx';
import { bus, type GameEvents, type HitPart, type KillWeapon, type MatchStateName, type MeleeKind } from '../core/EventBus';
import { XCFG } from '../config/extraConfig';
import { CFG } from '../config/gameConfig';
import type { Entity } from '../entities/Entity';
import type { CtrlState, MoveIntent } from '../entities/PlayerController';
import { PART_KEYS, type PartKey } from '../entities/BlockyCharacter';
import { TacticalBot } from '../entities/TacticalBot';
import { FIRE_PEND_TICKS, type TriggerInput } from '../combat/WeaponSystem';
import type { GrenadeInput } from '../combat/GrenadeK400';
import type { Slot } from '../combat/Slots';
import { castShot, shotAim, waterSplash } from '../combat/Ballistics';
import { sameLoadout, type Loadout } from '../combat/Loadout';
import type { Variant } from '../entities/CharacterArt';
import { isWeaponId } from '../config/weaponsData';
import { isMeleeId } from '../config/weaponsExtra';
import type { RoundReason } from '../game/BombRules';
import type { Winner } from '../game/MatchManager';
import { CmdBudget, CommandHistory, CommandQueue, HitLedger, HostClock, InterpBuffer, ShotAim, SnapStats } from './sync';
import {
  EF, H, I, MATCH_STATES, SHOT_PELLET, encodeCommands, encodeSnapshot, epochOf, netNumOk, packBounce, qAxis, qPitch, qYaw, shotTagBits,
  unpackBounce,
  type Command, type EntState, type MiscFx, type OwnState, type ShotFx, type Snapshot,
} from './protocol';
import { SURFACE_COLOR, surfaceCode, surfaceOf } from '../world/surfaces';
import { physics } from '../physics/Physics';
import { driveWeapons, emptyFrame, frameFromCommand, type ActionFrame } from '../game/PlayerActions';
import { cleanLoadout, type NetClient, type NetHost } from './Session';
import { captureSave } from './Resume';

const NET = XCFG.net, STEP = CFG.world.fixedStep;
/** Efek kosmetik (MiscFx) per snapshot — batas host saat mengumpulkan & batas klien saat memutar (host nakal tidak bisa membanjiri). */
const MAX_FX = 32;
/** Kode slot di snapshot (urutan tetap; 'flash' dulu tidak tercatat → tampil sebagai senapan). */
const SLOTS: Slot[] = ['ar', 'knife', 'grenade', 'flash', 'pistol'];
const GSTATES = ['NONE', 'EQUIP', 'READY', 'COOKING', 'THROWN'] as const;
const MKINDS: MeleeKind[] = ['butt', 'slash', 'stab'];
const NPART = PART_KEYS.length;
const _v = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _n = new THREE.Vector3();

/** Kenapa pemain remote sedang dimainkan bot: '' = dikendalikan pemiliknya; 'client' = dia melapor AFK (pause / tab
 *  tersembunyi); 'silent' = tidak ada perintah sama sekali ≥ silentAfk s; 'gone' = koneksinya putus (bisa bergabung ulang);
 *  'connecting' = sudah bergabung ulang, menunggu perintah pertamanya. */
export type AfkReason = '' | 'client' | 'silent' | 'gone' | 'connecting';

/** Pesan "AFK — dimainkan bot" / "kembali" di layar semua pemain: maks 2 per pemain tiap `gap` detik (satu siklus AFK sah: pergi ≥
 *  afkAfter s lalu kembali = 2 pesan, siklus berikutnya baru setelah ≥ afkAfter s lagi → tidak pernah tertahan). Klien nakal yang
 *  bolak-balik AFK 300× dulu memunculkan 300 toast di tiap pemain. prev2At = waktu pesan ke-2 terakhir (pesan 'terputus' tidak
 *  dihitung); 'gone' (terputus) selalu tampil. */
export const afkNoticeDue = (reason: AfkReason, prev2At: number, now: number, gap: number) => reason === 'gone' || now - prev2At >= gap;

// ───────────────────────────── validasi data host di klien (host jahat / palsu / bug tidak boleh merusak halaman teman)
/** Angka dari pesan JSON: hanya number finit & wajar (|v| ≤ NET_NUM_MAX), selain itu NaN (Number({toString:1}) dulu melempar
 *  TypeError di handler; Number('a') = NaN dulu sampai ke AudioParam / kamera). */
export const finNum = (v: unknown) => (typeof v === 'number' && netNumOk(v) ? v : Number.NaN);
const fin0 = (v: unknown) => (typeof v === 'number' && netNumOk(v) ? v : 0);

/** Senjata pembunuh di event 'kill' (tampil di killfeed / killcam): id yang dikenal, selain itu 'melee' — kill tetap diproses. */
export function cleanKillWeapon(w: unknown): KillWeapon {
  return w === 'k400' || w === 'c4' || w === 'fall' || w === 'melee' || isMeleeId(w) || isWeaponId(w) ? w : 'melee';
}

/** Baris statistik papan skor dari host: [id, kill, mati, assist, skor, tembakan, kena, hs kena, hs kill, damage, streak terbaik,
 *  ping, tanam, jinak]. null = baris rusak (bukan array / id tak-finit / < 11 kolom). Statistik = bilangan bulat 0…1e7 (rusak → 0);
 *  ping −3…99999 (−1 bot, −2 host, −3 belum terukur; rusak → −1). */
export function parseStatsRow(row: unknown): number[] | null {
  if (!Array.isArray(row) || row.length < 11 || typeof row[0] !== 'number' || !Number.isFinite(row[0])) return null;
  const out = [row[0] as number];
  for (let i = 1; i < 14; i++) {
    const v: unknown = row[i], ok = typeof v === 'number' && Number.isFinite(v);
    out.push(i === 11 ? (ok ? Math.max(-3, Math.min(99999, Math.round(v as number))) : -1) : ok ? Math.max(0, Math.min(1e7, Math.round(v as number))) : 0);
  }
  return out;
}

const HIT_PARTS: readonly HitPart[] = ['head', 'upper', 'lower', 'limb'];
/** Event 'hit' dari host: bagian tubuh dikenal & semua angka finit, selain itu null (diabaikan). */
export function parseHitEvent(m: Record<string, unknown>): GameEvents['hit'] | null {
  const a = finNum(m.a), v = finNum(m.v), d = finNum(m.d), dist = finNum(m.dist), fx = finNum(m.fx), fz = finNum(m.fz);
  if (!HIT_PARTS.includes(m.p as HitPart) || !Number.isFinite(a + v + d + dist + fx + fz)) return null;
  return { attackerId: a, victimId: v, part: m.p as HitPart, damage: d, headshot: m.hs === true, dist, fromX: fx, fromZ: fz };
}

/** Event 'mstate' dari host: keadaan harus dikenal & angka finit (null = diabaikan); pemenang tak dikenal → seri / tidak ada. */
export function parseMState(m: Record<string, unknown>): { s: MatchStateName; w: Winner; rw: Winner | null; rr: RoundReason | null;
  sb: number; sr: number; tl: number; r: number } | null {
  const s = m.s, sb = finNum(m.sb), sr = finNum(m.sr), tl = finNum(m.tl), r = finNum(m.r);
  if (typeof s !== 'string' || !(MATCH_STATES as string[]).includes(s) || !Number.isFinite(sb + sr + tl + r)) return null;
  const win = (x: unknown): Winner | null => (x === 'blue' || x === 'red' || x === 'draw' ? x : null);
  const rr = m.rr === 'elim' || m.rr === 'detonated' || m.rr === 'defused' || m.rr === 'time' ? m.rr : null;
  return { s: s as MatchStateName, w: win(m.w) ?? 'draw', rw: win(m.rw), rr, sb, sr, tl, r };
}

/** Host: kendali manusia di perangkat lain (antrean perintah + masukan senjata miliknya). */
export class RemoteHuman {
  readonly queue = new CommandQueue(NET.cmdQueueMax);
  /** Jatah perintah menurut waktu nyata: kejar antrean (2 perintah per tick) hanya setelah ada waktu tanpa perintah — klien yang
   *  membanjiri perintah tetap dijalankan 1 per tick (anti speed hack). Batas = antrean penuh + tick yang bisa hilang saat host
   *  tersendat (GameLoop maxSubSteps) → antrean sah sesudah host tersendat tetap dikejar habis. */
  readonly budget = new CmdBudget(NET.cmdQueueMax + CFG.world.maxSubSteps, STEP);
  /** Bidikan klien SAAT menembak per nomor tembakan (perintah ber-tag) untuk tembakan host (Ballistics.fireOne lewat ctx.net.shotAim). */
  readonly aim = new ShotAim();
  /** Waktu (ctx.time) dua pesan AFK / kembali terakhir pemain ini (pembatas pesan, lihat afkNoticeDue). */
  noticeAt = -Infinity;
  notice2At = -Infinity;
  readonly frame: ActionFrame = emptyFrame();
  readonly trig: TriggerInput = { pressed: false, held: false, reload: false, modeSwitch: false, ads: false, sprinting: false };
  readonly gIn: GrenadeInput = { equip: null, toSlot: null, lPress: false, lHeld: false, lRelease: false, rPress: false, rHeld: false, rRelease: false };
  /** Tick host yang sedang dilihat klien ini (lag compensation tembakannya). */
  viewTick = 0;
  /** Tick ini ada perintah (senjata digerakkan setelah world.step) / tidak ada (pemain ditahan). */
  has = false;
  get frozen() { return !this.has; }
  /** Sedang dimainkan bot (lihat AfkReason) & detik sejak perintah terakhir diterima. */
  afk: AfkReason = '';
  silentT = 0;
  constructor(readonly pid: string) {}
}

// ───────────────────────────── lag compensation (host)
class LagComp {
  private hist = new Map<number, { ticks: Float64Array; mats: Float32Array; n: number; i: number }>();
  private saved = new Float32Array(16 * NPART * 16);
  private rewound: Entity[] = [];
  private readonly N = NET.lagCompHistory;
  private lastTick = -1e9;

  /** Setelah animasi per frame: simpan matriks dunia hitbox semua entitas hidup (jarak antar sampel ≥ ½ tick → riwayat ±0.4 s
   *  berapa pun FPS host). */
  record(tick: number) {
    if (tick - this.lastTick < 0.5 && tick >= this.lastTick) return;
    this.lastTick = tick;
    for (const e of ctx.entities) {
      if (!e.alive) continue;
      let h = this.hist.get(e.id);
      if (!h) { h = { ticks: new Float64Array(this.N), mats: new Float32Array(this.N * NPART * 16), n: 0, i: 0 }; this.hist.set(e.id, h); }
      const o = h.i * NPART * 16, hb = e.char.hitboxes;
      for (let p = 0; p < NPART; p++) h.mats.set(hb[p].matrixWorld.elements, o + p * 16);
      h.ticks[h.i] = tick; h.i = (h.i + 1) % this.N; if (h.n < this.N) h.n++;
    }
  }

  /** Pasang matriks hitbox lawan pada tick yang dilihat penembak (dibatasi lagCompMax). */
  rewind(shooter: Entity, tick: number, nowTick: number): boolean {
    const t = Math.max(nowTick - NET.lagCompMax * 60, Math.min(nowTick, tick));
    this.rewound.length = 0;
    for (const e of ctx.entities) {
      if (!e.alive || e === shooter || this.rewound.length >= 16) continue;
      const h = this.hist.get(e.id);
      if (!h || !h.n) continue;
      let best = -1, bd = Infinity;
      for (let j = 0; j < h.n; j++) { const d = Math.abs(h.ticks[j] - t); if (d < bd) { bd = d; best = j; } }
      if (best < 0) continue;
      const k = this.rewound.length, hb = e.char.hitboxes;
      for (let p = 0; p < NPART; p++) {
        this.saved.set(hb[p].matrixWorld.elements, (k * NPART + p) * 16);
        hb[p].matrixWorld.fromArray(h.mats, (best * NPART + p) * 16);
      }
      this.rewound.push(e);
    }
    return this.rewound.length > 0;
  }

  restore() {
    this.rewound.forEach((e, k) => { const hb = e.char.hitboxes; for (let p = 0; p < NPART; p++) hb[p].matrixWorld.fromArray(this.saved, (k * NPART + p) * 16); });
    this.rewound.length = 0;
  }

  forget(id: number) { this.hist.delete(id); }
}

const meleeIdx = (k: MeleeKind) => Math.max(0, MKINDS.indexOf(k));

/** Keadaan entitas untuk snapshot. */
function entState(e: Entity): EntState {
  const c = e.ctrl, w = e.weapon;
  const flags = (e.alive ? EF.ALIVE : 0) | (c.grounded ? EF.GROUNDED : 0) | (c.crouched ? EF.CROUCHED : 0) | (c.sprinting ? EF.SPRINT : 0)
    | (w.adsActive ? EF.ADS : 0) | (e.protectT > 0 ? EF.PROTECT : 0) | (w.reloading ? EF.RELOAD : 0) | (w.hasPrimary ? EF.PRIMARY : 0)
    | (e.throwOver ? EF.THROW_OVER : 0) | (w.reloadEmpty ? EF.RELOAD_EMPTY : 0);
  return { id: e.id, flags, x: c.pos.x, y: c.pos.y, z: c.pos.z, yaw: e.yaw, pitch: e.pitch, vx: c.vel.x, vz: c.vel.z, hp: Math.round(e.hp),
    crouchT: c.crouchT, slot: Math.max(0, SLOTS.indexOf(w.slot)), gstate: Math.max(0, GSTATES.indexOf(e.grenadeState)), meleeKind: meleeIdx(e.meleeKind),
    meleeT: e.meleeT, reloadP: w.reloadProgress, throwAnimT: e.throwAnimT, stepPhase: c.stepPhase };
}

function ownState(e: Entity): OwnState {
  const s = e.ctrl.getState(), w = e.weapon, g = w.primary, p = w.secondary;
  return { ...s, ammo: g.ammo, reserve: g.reserve, modeIdx: g.modeIdx, grenades: e.grenades, shots: w.shotsFired, flashes: e.flashes,
    ammo2: p.ammo, reserve2: p.reserve, mode2: p.modeIdx };
}

// ───────────────────────────── HOST
export class HostRep {
  private readonly lag = new LagComp();
  private readonly byPid = new Map<string, Entity>();
  private tickN = 0;
  private statsT = 0;
  private bombT = 0;
  private saveT = 0;
  private nowTick = 0;
  private shots: ShotFx[] = [];
  private fx: MiscFx[] = [];
  private offs: (() => void)[] = [];
  private deathImp = new Map<number, { x: number; y: number; z: number; grenade: boolean }>();
  /** Upload host tersumbat untuk klien tertentu → klien itu menerima snapshot 15 Hz sampai waktu ini (efek dibawa ke snapshot
   *  berikutnya agar tidak hilang). */
  private slowUntil = new Map<string, number>();
  private carry = new Map<string, { shots: ShotFx[]; fx: MiscFx[] }>();
  private baseN = 0;
  /** Epoch match ini (header paket perintah & snapshot) — perintah ClientRep match sebelumnya dibuang. */
  readonly epoch: number;
  /** Varian karakter terakhir yang diketahui klien per entitas ('start' / spawn / 'look') — ganti karakter di tengah match tersiar. */
  private readonly looks = new Map<number, Variant>();
  /** Varian yang diminta pemain remote (setLoadout) & belum dipasang: dipasang + disiarkan tiap statsEvery (sendLooks) atau saat dia
   *  spawn → klien yang membanjiri ganti karakter (300 pesan bergantian) memicu maks 1 setVariant per detik, bukan 300 (±300 ms). */
  private readonly wantLook = new Map<number, Variant>();

  constructor(private net: NetHost) { this.epoch = epochOf(ctx.net.seed); }
  /** Room dibuka ulang di tengah match (host tanpa teman gagal gabung ke room teman) → replikasi pindah ke koneksi baru. */
  rebind(net: NetHost) { this.net = net; }

  /** Setelah entitas dibuat, sebelum match dimulai (spawn pertama ikut tersiar). */
  begin() {
    this.byPid.clear();
    for (const e of ctx.entities) if (e.remote) this.byPid.set(e.remote.pid, e);
    ctx.net.onShot = (e, kind, end, n, mat, victim, part) => {
      if (this.shots.length < NET.maxShotFx) this.shots.push({ shooter: e.id, x: end.x, y: end.y, z: end.z, kind,
        nx: n?.x ?? 0, ny: n?.y ?? 0, nz: n?.z ?? 0, mat, victim, part });
    };
    // tembakan bot yang sedang memainkan pemain AFK tidak di-rewind (viewTick-nya milik pemain, sudah basi)
    ctx.net.rewind = (shooter) => (shooter.remote && !shooter.remote.afk && shooter.remote.viewTick > 0
      ? this.lag.rewind(shooter, shooter.remote.viewTick, this.nowTick) : false);
    ctx.net.restore = () => this.lag.restore();
    ctx.net.shotAim = (e, out) => this.remoteAim(e, out);
    this.looks.clear();
    for (const e of ctx.entities) this.looks.set(e.id, e.char.variant);   // = varian di pesan 'start'
    const on = <K extends keyof GameEvents>(k: K, fn: (p: GameEvents[K]) => void) => this.offs.push(bus.on(k, fn));
    const all = (m: Record<string, unknown>) => this.net.sendAll({ t: 'ev', ...m });
    on('spawn', (p) => {
      const e = ctx.byId.get(p.entityId);
      if (!e) return;
      const want = this.wantLook.get(e.id);   // karakter yang dipilih di tengah match berlaku paling lambat saat spawn berikutnya
      if (want) { this.wantLook.delete(e.id); this.applyLook(want, e.id); }
      this.looks.set(e.id, e.char.variant);
      all({ e: 'spawn', id: e.id, x: e.pos.x, y: e.pos.y, z: e.pos.z, yaw: e.yaw, w: e.loadout.weapon, s: e.loadout.scope,
        p: e.loadout.pistol, ps: e.loadout.pscope, m: e.loadout.melee, v: e.char.variant });
    });
    on('death', (p) => this.deathImp.set(p.entityId, { x: p.impulse.x, y: p.impulse.y, z: p.impulse.z, grenade: p.grenade }));
    on('kill', (p) => {
      const d = this.deathImp.get(p.victimId);
      all({ e: 'kill', k: p.killerId, v: p.victimId, w: p.weaponId, hs: p.headshot, ix: d?.x ?? 0, iy: d?.y ?? 0, iz: d?.z ?? 0, gr: d?.grenade ?? false });
    });
    on('assist', (p) => all({ e: 'assist', id: p.entityId, v: p.victimId, fl: !!p.flash }));
    on('hit', (p) => {   // hanya untuk penyerang & korban (hitmarker / indikator arah / angka damage)
      const msg = { t: 'ev', e: 'hit', a: p.attackerId, v: p.victimId, p: p.part, d: p.damage, hs: p.headshot, dist: p.dist, fx: p.fromX, fz: p.fromZ };
      const a = ctx.byId.get(p.attackerId)?.remote?.pid, v = ctx.byId.get(p.victimId)?.remote?.pid;
      if (a) this.net.sendTo(a, msg);
      if (v && v !== a) this.net.sendTo(v, msg);
    });
    on('match:state', (p) => all({ e: 'mstate', s: p.state, w: ctx.match.winner, rw: ctx.match.roundWinner, rr: ctx.match.roundReason,
      r: ctx.match.round, sb: p.scores[0], sr: p.scores[1], tl: p.timeLeft }));
    on('grenade:explode', (p) => all({ e: 'boom', x: p.position.x, y: p.position.y, z: p.position.z, o: p.ownerId }));
    // flashbang: tiap klien menghitung silau layarnya sendiri dari kameranya (arah pandang, jarak, dinding)
    on('flash:explode', (p) => all({ e: 'flashbang', x: p.position.x, y: p.position.y, z: p.position.z, o: p.ownerId, h: p.inHand ? 1 : 0 }));
    on('glass:break', (p) => all({ e: 'glass', i: p.index }));
    on('melee', (p) => this.pushFx(p.phase === 'swing' ? 1 : p.phase === 'hit' ? 2 : 3, p.entityId, meleeIdx(p.kind), p.position));
    on('grenade:bounce', (p) => this.pushFx(4, 0, packBounce(surfaceCode(p.material), p.speed), p.position));
    on('reload', (p) => { const e = ctx.byId.get(p.entityId); if (e) this.pushFx(5, e.id, p.stage, e.pos); });
    on('dryfire', (p) => { const e = ctx.byId.get(p.entityId); if (e) this.pushFx(6, e.id, 0, e.pos); });
    on('pin', (p) => { const e = ctx.byId.get(p.entityId); if (e) this.pushFx(7, e.id, 0, e.pos); });
    on('cycle', (p) => { const e = ctx.byId.get(p.entityId); if (e) this.pushFx(8, e.id, p.kind === 'bolt' ? 1 : 0, e.pos); });
  }

  private pushFx(type: number, ent: number, a: number, pos: { x: number; y: number; z: number }) {
    if (this.fx.length < MAX_FX) this.fx.push({ type, ent, a, x: pos.x, y: pos.y, z: pos.z });
  }

  onCommands(pid: string, cmds: Command[]) {
    const e = this.byPid.get(pid), r = e?.remote;
    if (!e || !r || !cmds.length) return;
    // paket match lain (ClientRep lama yang masih mengirim saat match baru dimulai: Main Lagi / Ulangi) → dibuang SEBELUM antrean &
    // bukan tanda hidup. Dulu seq basinya (±1700) mengunci antrean baru: perintah match baru (seq 1…) dianggap basi sampai seq > 1700
    for (const c of cmds) if (c.epoch !== this.epoch) return;
    r.queue.push(cmds); r.silentT = 0;
    if (r.afk === 'silent' || r.afk === 'connecting') this.setAfk(e, '');   // perintah datang lagi → kendali kembali ke pemiliknya
  }

  /** Pemain remote dimainkan bot sementara (AFK / terputus / menyambung ulang) atau kembali dikendalikan pemiliknya. */
  setAfk(e: Entity, reason: AfkReason, quiet = false) {
    const r = e.remote;
    if (!r || r.afk === reason) return;
    const was = r.afk;
    r.afk = reason;
    r.aim.clear();
    if (reason) {
      if (!e.bot) { e.bot = new TacticalBot(e, ctx.settings.difficulty, 20 + e.id); if (e.alive) e.bot.onSpawn(); }
    } else {
      if (e.bot) { e.bot.dispose(); e.bot = null; }
      r.has = false; r.silentT = 0;
      const it = e.intent; it.ix = 0; it.iz = 0; it.jump = false; it.sprint = false; it.wantFire = false;
    }
    if (quiet) return;
    const text = reason === 'gone' ? `${e.name} terputus — dimainkan bot sampai kembali`
      : reason === 'client' || reason === 'silent' ? `${e.name} AFK — dimainkan bot`
      : !reason && was ? `${e.name} kembali` : '';
    if (!text || !afkNoticeDue(reason, r.notice2At, ctx.time, NET.afkAfter)) return;
    // 'terputus' tidak dihitung (selalu tampil; tidak bisa dibanjiri lewat pesan) → "kembali" sesudah bergabung ulang tetap tampil
    if (reason !== 'gone') { r.notice2At = r.noticeAt; r.noticeAt = ctx.time; }
    this.notice(text);
  }

  /** Pesan singkat di layar semua pemain. */
  notice(text: string) { ctx.hud.toast(text); this.net.sendAll({ t: 'ev', e: 'notice', text }); }

  /** Teman melapor AFK (pause / tab tersembunyi ≥ afkAfter s) atau kembali. */
  setClientAfk(pid: string, on: boolean) {
    const e = this.byPid.get(pid), r = e?.remote;
    if (!e || !r) return;
    if (on) { if (!r.afk) this.setAfk(e, 'client'); } else if (r.afk === 'client') this.setAfk(e, '');
  }

  /** Teman bergabung ulang (pid lama): sesi baru → seq perintah mulai dari awal; bot tetap bermain sampai perintah pertamanya. */
  onPeerRejoined(pid: string) {
    const e = this.byPid.get(pid), r = e?.remote;
    if (!e || !r) return;
    r.queue.restart(); r.budget.reset(); r.aim.clear(); r.silentT = 0; r.has = false;
    this.slowUntil.delete(pid); this.carry.delete(pid);
    this.setAfk(e, 'connecting', true);
  }

  /** Fixed step, sebelum KCC: perintah berikutnya tiap pemain remote → niat gerak. Antrean menumpuk DAN ada jatah waktu nyata
   *  tersimpan → satu perintah ekstra disimulasikan penuh dulu (kejar). Tanpa perintah → pemain ditahan tick ini (Game memanggil
   *  ctrl.hold()). */
  fixedRemote(dt: number) {
    const now = performance.now() / 1000;
    for (const e of this.byPid.values()) {
      const r = e.remote;
      if (!r) continue;
      r.budget.accrue(now);
      r.silentT += dt;
      if (!r.afk && r.silentT > NET.silentAfk) this.setAfk(e, 'silent');
      if (r.afk) {   // dimainkan bot: perintah yang masuk dibuang tapi tetap di-ack (prediksi klien terkoreksi ke posisi bot)
        while (r.queue.pending) r.queue.next(dt, NET.idleCmd);
        r.has = false;
        continue;
      }
      // kejar hanya dengan jatah tersimpan: klien yang terus mengirim 2 perintah per tick dulu dijalankan 2 langkah KCC per tick
      // selamanya (speed hack: 17 u/s, reload/ADS/masak granat 2× cepat); antrean sah sesudah lag / host tersendat tetap dikejar
      if (r.budget.canCatchUp(r.queue.pending, NET.cmdCatchUp) && this.take(e, r, dt)) {
        r.budget.spend();
        if (e.alive) { e.ctrl.fixedUpdate(dt, e.intent, e.weapon.adsActive, e.weapon.adsWant); e.ctrl.syncCollider(); }
      }
      if (this.take(e, r, dt)) r.budget.spend();
    }
  }

  private take(e: Entity, r: RemoteHuman, dt: number): boolean {
    const n = r.queue.next(dt, NET.idleCmd);
    r.has = !!n;
    if (!n) return false;
    const c = n.cmd, it = e.intent, control = e.alive && !ctx.match.locked;
    r.viewTick = c.viewTick;
    e.yaw = c.yaw; e.pitch = c.pitch;
    r.aim.onCommand(c);   // bidikan tembakan klien (tag tembakan) dicatat SEBELUM senjata digerakkan
    e.bombUse = ctx.match.mode === 'bomb' && control && !!(c.held & H.USE);
    // tombol senjata DULU, baru niat gerak: tombol di perintah ini diproses klien di frame SEBELUM tick-nya, jadi gerak prediksinya
    // memakai keadaan senjata sesudahnya (ADS, niat ADS, pegang senjata, masak granat) — juga posisi tembak = posisi saat klien
    // menembak. Dulu senjata remote baru jalan sesudah world.step → tiap klik kanan sambil jalan = koreksi prediksi di klien.
    frameFromCommand(c, n.prevHeld, r.frame);
    this.drive(e, r, dt);
    if (c.imp & I.FIRE_P) e.firePend = FIRE_PEND_TICKS; else if (e.firePend > 0) e.firePend--;   // = Game.fixedUpdate (klien)
    it.ix = control ? c.mx : 0; it.iz = control ? c.mz : 0; it.yaw = c.yaw;
    it.jump = control && !!(c.imp & I.JUMP);
    it.sprint = control && !!(c.held & H.SPRINT); it.crouch = !!(c.held & H.CROUCH);
    it.cooking = e.grenadeState === 'COOKING';
    it.wantFire = e.weapon.holdingGun && (!!(c.held & H.FIRE) || e.firePend > 0) && e.meleeT < 0;
    it.speedMult = e.moveMult;
    if (ctx.bomb.lockFor(e, e.bombUse)) { it.ix = 0; it.iz = 0; it.jump = false; it.sprint = false; it.wantFire = false; }
    return true;
  }

  /** Senjata/granat/pisau pemain remote dengan aturan yang sama persis dengan pemain lokal (PlayerActions). */
  private drive(e: Entity, r: RemoteHuman, dt: number) {
    driveWeapons(e, r.frame, dt, { active: e.alive && !ctx.match.locked && !ctx.bomb.lockFor(e, e.bombUse), adsMode: 'hold', practice: false },
      r.trig, r.gIn);
  }

  /** Klien mengganti loadout di tengah match: berlaku pada spawn berikutnya (sama dengan pemain lokal). Karakter (varian) dipasang
   *  ≤ statsEvery kemudian & tersiar ke semua klien lewat 'look' (sendLooks). Pesan yang tidak mengubah apa pun diabaikan; banjir ganti
   *  karakter digabung (dulu tiap pesan = setVariant → 300 pesan membuat frame host tersendat ±300 ms). */
  setLoadout(pid: string, lo: Loadout, variant: Variant) {
    const e = this.byPid.get(pid);
    if (!e) return;
    if (!sameLoadout(lo, e.pendingLoadout ?? e.loadout)) e.pendingLoadout = lo;
    if (variant === e.char.variant) this.wantLook.delete(e.id); else this.wantLook.set(e.id, variant);
  }

  /** Pasang varian yang diminta (callback tetap untuk Map.forEach → tanpa alokasi). */
  private readonly applyLook = (v: Variant, id: number) => {
    const e = ctx.byId.get(id);
    if (e && e.char.variant !== v) e.char.setVariant(v);
  };

  /** fireOne (host) untuk penembak remote: arah = bidikan klien SAAT menembak tembakan bernomor sama (perintah ber-tag, sebelum
   *  recoil, belum kedaluwarsa); false = yaw/pitch perintah sekarang. Bot yang memainkan pemain AFK
   *  memakai bidikannya sendiri. */
  private remoteAim(e: Entity, out: THREE.Vector3): boolean {
    const r = e.remote;
    if (!r || r.afk || e.bot || !r.aim.take(e.weapon.shotsFired)) return false;
    const cp = Math.cos(r.aim.pitch);
    out.set(-Math.sin(r.aim.yaw) * cp, Math.sin(r.aim.pitch), -Math.cos(r.aim.yaw) * cp);   // = Entity.aimDir
    return true;
  }

  /** Ganti karakter (varian) di tengah match — pemain remote lewat setLoadout, pemain host lewat Game.setLoadout — dulu hanya
   *  terlihat di host & pemain itu sendiri sampai respawn → tiap statsEvery dibandingkan & disiarkan ke semua klien ('look'). */
  private sendLooks() {
    if (this.wantLook.size) { this.wantLook.forEach(this.applyLook); this.wantLook.clear(); }
    for (const e of ctx.entities) {
      const v = e.char.variant;
      if (this.looks.get(e.id) === v) continue;
      this.looks.set(e.id, v);
      this.net.sendAll({ t: 'ev', e: 'look', id: e.id, v });
    }
  }

  /** Setelah world.step: snapshot 20 Hz (per klien: ack perintah + keadaan geraknya) & statistik tiap detik. Senjata pemain remote
   *  sudah dijalankan di take() sebelum geraknya (urutan yang sama dengan prediksi klien). */
  afterStep() {
    this.statsT += STEP;
    if (this.statsT >= NET.statsEvery) { this.statsT = 0; this.sendStats(); this.sendLooks(); }
    if (ctx.match.mode === 'bomb') {
      this.bombT += STEP;
      if (ctx.bomb.dirty || this.bombT >= 0.5) { this.bombT = 0; ctx.bomb.dirty = false; this.net.sendAll({ t: 'ev', e: 'bomb', b: ctx.bomb.netState() }); }
    }
    // cadangan lengkap pertandingan → teman mana pun bisa melanjutkan sebagai host bila host ini hilang (pindah host)
    this.saveT += STEP;
    if (this.saveT >= NET.saveEvery && this.net.connected > 0) { this.saveT = 0; this.net.sendAll({ t: 'save', s: captureSave() }); }
    if (++this.tickN % NET.snapEvery !== 0) return;
    const m = ctx.match;
    const base = {
      epoch: this.epoch, tick: ctx.fixedIndex,
      match: { state: Math.max(0, MATCH_STATES.indexOf(m.state)), sb: ctx.teams.scores.blue, sr: ctx.teams.scores.red, timeLeft: m.timeLeft,
        countdown: m.countdown, round: m.round },
      ents: ctx.entities.map(entState), nades: [] as Snapshot['nades'], shots: this.shots, fx: this.fx,
    };
    ctx.grenades.forEachNet((id, x, y, z, fuse, owner, kind) => base.nades.push({ id: id & 0xffff, x, y, z, fuse, owner, kind }));
    const now = performance.now() / 1000, odd = (++this.baseN & 1) === 1;
    for (const pid of this.net.pids()) {
      const e = this.byPid.get(pid);
      if (!e?.remote) continue;
      if (this.net.backlog(pid) > NET.backlogSlow) this.slowUntil.set(pid, now + NET.slowHold);
      let c = this.carry.get(pid);
      if (odd && (this.slowUntil.get(pid) ?? 0) > now) {   // lewati snapshot ini untuk klien lambat; efeknya ikut snapshot berikut
        if (!c) { c = { shots: [], fx: [] }; this.carry.set(pid, c); }
        for (const x of base.shots) if (c.shots.length < NET.maxShotFx) c.shots.push(x);
        for (const x of base.fx) if (c.fx.length < MAX_FX) c.fx.push(x);
        continue;
      }
      const shots = c?.shots.length ? c.shots.concat(base.shots).slice(-NET.maxShotFx) : base.shots;
      const fx = c?.fx.length ? c.fx.concat(base.fx).slice(-MAX_FX) : base.fx;
      if (c) { c.shots.length = 0; c.fx.length = 0; }
      this.net.sendUnr(pid, encodeSnapshot({ ...base, shots, fx, ack: e.remote.queue.lastSeq, own: e.alive ? ownState(e) : null }));
    }
    this.shots = []; this.fx = [];
  }

  /** Per frame setelah animasi: riwayat hitbox (lag compensation). */
  frame(tick: number) { this.nowTick = tick; this.lag.record(tick); }

  /** Statistik papan skor + ping tiap pemain (ms; −1 bot, −2 host, −3 belum terukur). */
  private sendStats() {
    for (const e of ctx.entities) e.ping = e === ctx.player ? -2 : e.remote && !e.remote.afk ? (this.net.ping(e.remote.pid) ?? -3) : -1;
    const s = ctx.entities.map(e => [e.id, e.stats.kills, e.stats.deaths, e.stats.assists, e.stats.score, e.stats.shots, e.stats.hits,
      e.stats.hsHits, e.stats.hsKills, e.stats.damage, e.stats.bestStreak, e.ping, e.stats.plants, e.stats.defuses]);
    this.net.sendAll({ t: 'ev', e: 'stats', s });
  }

  /** Teman terputus di tengah match: slotnya dimainkan bot (permintaan pengguna) — pid tetap dipetakan ke entitasnya sehingga
   *  dia bisa bergabung ulang & mengambil kembali slotnya. */
  onPeerLeft(pid: string) {
    const e = this.byPid.get(pid);
    if (!e) return;
    this.slowUntil.delete(pid); this.carry.delete(pid);
    e.ping = -1;
    // Bomb Mission: pembawa C4 yang terputus TETAP membawa C4 — slotnya langsung dimainkan bot (keputusan pengguna 2026-12-02). Dulu C4
    // dijatuhkan lalu 1 tick kemudian dipungut lagi oleh slot yang sama (pengumuman "C4 jatuh" palsu, QA #2 ONL-03).
    this.setAfk(e, 'gone');
  }

  end() {
    for (const off of this.offs) off();
    this.offs = [];
    ctx.net.onShot = null; ctx.net.rewind = null; ctx.net.restore = null; ctx.net.shotAim = null;
  }
}

// ───────────────────────────── KLIEN
interface CmdExtra { speedMult: number; cooking: boolean; wantFire: boolean; ads: boolean; aim: boolean }
interface NadeTrack { a: { t: number; x: number; y: number; z: number }; b: { t: number; x: number; y: number; z: number }; fuse: number; owner: number;
  seen: number; kind: 'frag' | 'flash' }

export class ClientRep {
  private readonly clock = new HostClock(60, 1.5);
  /** Jeda interpolasi adaptif (diukur dari jitter & paket hilang aliran snapshot). */
  private readonly snap = new SnapStats({ min: NET.interpMin, max: NET.interpMax, safety: NET.interpSafety, window: NET.interpWindow,
    rise: NET.interpRise, fall: NET.interpFall }, NET.interpInit);
  /** Kena hasil prediksi menunggu konfirmasi host. */
  private readonly ledger = new HitLedger(NET.hitConfirmWindow);
  private readonly bufs = new Map<number, InterpBuffer>();
  private readonly hist = new CommandHistory<CtrlState>(256);
  private readonly extra: (CmdExtra | null)[] = new Array(256).fill(null);
  private readonly nades = new Map<number, NadeTrack>();
  /** id granat yang masih ada di snapshot terakhir (= kunci `nades`, dirawat di onSnapshot) → netPrune tanpa Set baru tiap frame. */
  private readonly liveNades = new Set<number>();
  private readonly lastStep = new Map<number, number>();
  /** Epoch match ini (header paket perintah & snapshot). */
  readonly epoch: number;
  private readonly st: EntState = { id: 0, flags: 0, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, vx: 0, vz: 0, hp: 0, crouchT: 0, slot: 0, gstate: 0,
    meleeKind: 0, meleeT: -1, reloadP: -1, throwAnimT: -1, stepPhase: 0 };
  private readonly it: MoveIntent = { ix: 0, iz: 0, yaw: 0, jump: false, sprint: false, crouch: false, ads: false, cooking: false, wantFire: false, speedMult: 1 };
  private seq = 0;
  private tickN = 0;
  private snapN = 0;
  private lastSnapTick = 0;
  /** Koreksi posisi pemain lokal yang dihaluskan (ditambahkan ke posisi render, meluruh). */
  readonly smooth = new THREE.Vector3();
  /** Tombol ditahan (diisi Game per frame dari ActionFrame lokal). */
  held = 0;
  /** Impuls sejak perintah terakhir (OR; dikosongkan saat perintah dibuat). */
  imp = 0;
  /** Tick host yang sedang digambar (interpolasi) — dikirim di perintah untuk lag compensation. */
  renderTick = 0;
  /** Statistik diagnostik (overlay / uji). */
  readonly diag = { snaps: 0, corrections: 0, lastErr: 0 };

  constructor(private net: NetClient) {
    this.epoch = epochOf(ctx.net.seed);
    shotAim.set = false;
    ctx.net.predictHit = (v, a, dmg, part) => this.predictHit(v, a, dmg, part);
  }

  /** Jeda interpolasi saat ini (ms) & laju snapshot yang diterima (Hz) — overlay F3. */
  get delayMs() { return (this.snap.delay / 60) * 1000; }
  get snapHz() { return 60 / this.snap.interval; }

  /** Serangan sendiri kena musuh (prediksi lokal; lag compensation host membuat hasilnya ±sama) → hitmarker & suara instan. */
  private predictHit(v: Entity, a: Entity, dmg: number, part: HitPart) {
    this.ledger.predict(v.id, performance.now() / 1000);
    bus.emit('hit', { attackerId: a.id, victimId: v.id, part, damage: dmg, headshot: part === 'head', dist: a.pos.distanceTo(v.pos),
      fromX: a.pos.x, fromZ: a.pos.z, predicted: true });
  }

  /** Fixed step pemain lokal: perintah dari niat gerak (dikuantisasi sama dengan host). Ada tembakan sejak perintah lalu → yaw/pitch
   *  perintah ini = bidikan SAAT tembakan pertamanya (sebelum recoil; Ballistics.shotAim) + tag nomor tembakan → host menembak dengan
   *  bidikan yang sama persis (dulu satu hentakan recoil lebih tinggi = "hit hantu"). it.yaw ikut → gerak prediksi = host. */
  command(it: MoveIntent, p: Entity): Command {
    const shot = shotAim.set;
    shotAim.set = false;
    const c: Command = {
      seq: ++this.seq, mx: qAxis(it.ix), mz: qAxis(it.iz), yaw: qYaw(shot ? shotAim.yaw : p.yaw), pitch: qPitch(shot ? shotAim.pitch : p.pitch),
      held: this.held | (it.crouch ? H.CROUCH : 0) | (it.sprint ? H.SPRINT : 0) | (shot ? shotTagBits(shotAim.n) : 0),
      imp: this.imp | (it.jump ? I.JUMP : 0),
      viewTick: Math.max(0, Math.round(this.renderTick)),
    };
    this.imp = 0;
    it.ix = c.mx; it.iz = c.mz; it.yaw = c.yaw;
    this.extra[c.seq % 256] = { speedMult: it.speedMult, cooking: it.cooking, wantFire: it.wantFire, ads: p.weapon.adsActive, aim: p.weapon.adsWant };
    return c;
  }

  /** Setelah world.step: simpan hasil prediksi untuk seq ini; kirim perintah (+ beberapa sebelumnya: tahan paket hilang). */
  afterStep(c: Command, p: Entity) {
    this.hist.put(c, p.ctrl.getState());
    if (++this.tickN % NET.cmdEvery === 0) this.net.sendCommands(encodeCommands(this.hist.recent(this.seq, NET.cmdRedundancy), this.epoch));
  }

  onSnapshot(s: Snapshot) {
    if ((s.epoch ?? this.epoch) !== this.epoch) return;   // snapshot match lain (mis. layar hasil match lama sesudah Main Lagi)
    if (s.tick <= this.lastSnapTick) return;   // datang terlambat / tidak berurutan
    this.lastSnapTick = s.tick;
    this.diag.snaps = ++this.snapN;
    const nowSec = performance.now() / 1000;
    const late = this.clock.ready ? this.clock.tickAt(nowSec) - s.tick : 0;   // telat dibanding kedatangan tercepat (tick)
    this.clock.onSnapshot(s.tick, nowSec);
    this.snap.onSnapshot(s.tick, late, nowSec);
    const p = ctx.player;
    for (const es of s.ents) {
      if (p && es.id === p.id) {
        if (p.alive) { p.hp = es.hp; p.protectT = es.flags & EF.PROTECT ? 0.5 : 0; p.char.protectT = p.protectT; }
        continue;
      }
      let b = this.bufs.get(es.id);
      if (!b) { b = new InterpBuffer(); this.bufs.set(es.id, b); }
      b.push({ ...es, tick: s.tick });
    }
    if (p && p.alive && s.own) this.reconcile(s.ack, s.own, p);
    const m = s.match;
    ctx.match.applyNet((MATCH_STATES[m.state] ?? 'PLAYING') as MatchStateName, m.sb, m.sr, m.timeLeft, m.countdown, m.round);
    for (const n of s.nades) {
      const tr = this.nades.get(n.id);
      if (!tr) {
        this.nades.set(n.id, { a: { t: s.tick, x: n.x, y: n.y, z: n.z }, b: { t: s.tick, x: n.x, y: n.y, z: n.z }, fuse: n.fuse, owner: n.owner, seen: s.tick, kind: n.kind });
        this.liveNades.add(n.id);
      } else { tr.a = tr.b; tr.b = { t: s.tick, x: n.x, y: n.y, z: n.z }; tr.fuse = n.fuse; tr.owner = n.owner; tr.seen = s.tick; }
    }
    for (const [id, tr] of this.nades) if (tr.seen !== s.tick) { this.nades.delete(id); this.liveNades.delete(id); }
    // batas = batas host (maxShotFx tembakan / MAX_FX efek per snapshot): host nakal tidak bisa membanjiri raycast & VFX klien
    for (let i = 0, n = Math.min(s.shots.length, NET.maxShotFx); i < n; i++) {
      const f = s.shots[i];
      if (!p || f.shooter !== p.id) this.remoteShot(f);
    }
    for (let i = 0, n = Math.min(s.fx.length, MAX_FX); i < n; i++) {
      const f = s.fx[i];
      if (!p || f.ent !== p.id || f.type === 4) this.playFx(f);
    }
  }

  /** Bandingkan prediksi pada seq ack dengan host; bila meleset: pakai keadaan host lalu putar ulang perintah sesudahnya. */
  private reconcile(ack: number, own: OwnState, p: Entity) {
    // keadaan host tak-finit (decodeSnapshot sudah menolaknya; jaga-jaga untuk jalur lain) → jangan diterapkan: NaN di KCC = kamera
    // NaN permanen
    if (!Number.isFinite(own.x + own.y + own.z + own.vx + own.vz + own.velY + own.crouchT + own.coyote + own.jumpBuf + own.airCap
      + own.peakY + own.stepPhase)) return;
    const pred = this.hist.state(ack);
    const err = pred ? Math.hypot(pred.x - own.x, pred.y - own.y, pred.z - own.z) : Infinity;
    // amunisi/granat: ikut host saat tidak sedang menembak/reload/granat (prediksi tidak berebut dengan konfirmasi)
    const w = p.weapon;
    if (!(this.held & H.FIRE) && w.reloadT < 0 && p.grenadeState === 'NONE' && this.seq - ack < 20) {
      const g = w.primary, q = w.secondary;
      g.ammo = own.ammo; g.reserve = own.reserve; g.modeIdx = Math.min(own.modeIdx, g.def.modes.length - 1);
      q.ammo = own.ammo2; q.reserve = own.reserve2; q.modeIdx = Math.min(own.mode2, q.def.modes.length - 1);
      p.grenades = own.grenades; p.flashes = own.flashes; w.shotsFired = own.shots;
    }
    if (pred && err <= NET.correctEps && pred.grounded === own.grounded && pred.crouched === own.crouched) return;
    this.diag.corrections++; this.diag.lastErr = err === Infinity ? -1 : err;
    const c = p.ctrl;
    _a.copy(p.renderPos);
    c.setState(own);
    c.quiet = true;
    for (const cmd of this.hist.after(ack, this.seq)) {
      const x = this.extra[cmd.seq % 256], it = this.it;
      it.ix = cmd.mx; it.iz = cmd.mz; it.yaw = cmd.yaw; it.jump = !!(cmd.imp & I.JUMP);
      it.sprint = !!(cmd.held & H.SPRINT); it.crouch = !!(cmd.held & H.CROUCH);
      it.cooking = x?.cooking ?? false; it.wantFire = x?.wantFire ?? false; it.speedMult = x?.speedMult ?? 1;
      c.fixedUpdate(STEP, it, x?.ads ?? false, x?.aim ?? false);
      c.syncCollider();
      this.hist.setState(cmd.seq, c.getState());
    }
    c.quiet = false;
    this.smooth.add(_a.sub(c.pos));
    if (!(this.smooth.lengthSq() <= 9)) this.smooth.set(0, 0, 0);   // teleport / beda besar / tak-finit: tanpa penghalusan
  }

  /** Per frame (sebelum animasi): pemain lain & granat di posisi interpolasi; langkah kaki boneka; koreksi meluruh. */
  update(dt: number) {
    this.clock.update(dt);
    this.snap.update(dt * 60);
    this.renderTick = this.clock.ready ? this.clock.tickAt(performance.now() / 1000) - this.snap.delay : 0;
    for (const e of ctx.entities) {
      if (!e.puppet || !e.alive) continue;
      const b = this.bufs.get(e.id);
      if (!b || !b.sample(this.renderTick, this.st, NET.extrapTicks)) continue;
      this.applyPuppet(e, this.st);
    }
    this.nades.forEach(this.nadeFrame);
    ctx.grenades.netPrune(this.liveNades);   // dulu new Set(...) tiap frame (alokasi di hot loop)
    this.smooth.multiplyScalar(Math.exp(-dt / NET.smoothT));
  }

  /** Granat di posisi interpolasi (callback tetap → tanpa alokasi iterator per frame). */
  private readonly nadeFrame = (tr: NadeTrack, id: number) => {
    const span = tr.b.t - tr.a.t, k = span > 0 ? Math.max(0, Math.min(1, (this.renderTick - tr.a.t) / span)) : 1;
    ctx.grenades.netSet(id, tr.a.x + (tr.b.x - tr.a.x) * k, tr.a.y + (tr.b.y - tr.a.y) * k, tr.a.z + (tr.b.z - tr.a.z) * k, tr.fuse, tr.owner, tr.kind);
  };

  private applyPuppet(e: Entity, s: EntState) {
    const c = e.ctrl, w = e.weapon;
    c.pos.set(s.x, s.y, s.z); c.prevPos.copy(c.pos);
    c.body.setNextKinematicTranslation({ x: s.x, y: s.y, z: s.z });
    c.vel.set(s.vx, 0, s.vz); c.crouchT = s.crouchT;
    c.grounded = !!(s.flags & EF.GROUNDED); c.sprinting = !!(s.flags & EF.SPRINT); c.crouched = !!(s.flags & EF.CROUCHED);
    // langkah kaki dari fase kontinu host
    const prev = this.lastStep.get(e.id) ?? s.stepPhase;
    if (Math.floor(s.stepPhase) > Math.floor(prev) && c.grounded && Math.hypot(s.vx, s.vz) > 1) {
      bus.emit('footstep', { entityId: e.id, material: physics.surfaceBelow(c.pos.x, c.pos.y, c.pos.z), position: c.pos, loud: c.sprinting, land: false });
    }
    this.lastStep.set(e.id, s.stepPhase);
    c.prevStepPhase = c.stepPhase = s.stepPhase;
    e.yaw = s.yaw; e.pitch = s.pitch;
    w.slot = SLOTS[s.slot] ?? 'ar'; w.hasPrimary = !!(s.flags & EF.PRIMARY); w.adsActive = !!(s.flags & EF.ADS);
    w.reloadT = s.reloadP >= 0 ? 0 : -1; w.netReload = s.reloadP >= 0 ? s.reloadP : null; w.netReloadEmpty = !!(s.flags & EF.RELOAD_EMPTY);
    e.grenadeState = GSTATES[s.gstate] ?? 'NONE'; e.throwOver = !!(s.flags & EF.THROW_OVER); e.throwAnimT = s.throwAnimT;
    e.meleeKind = MKINDS[s.meleeKind] ?? 'butt'; e.meleeT = s.meleeT;
    e.hp = s.hp; e.protectT = s.flags & EF.PROTECT ? 0.5 : 0; e.char.protectT = e.protectT;
  }

  private pelletN = 0;

  /** Tembakan pemain lain: kilat moncong, tracer, selongsong, bekas kena, suara (event), dorongan buku lokal. */
  private remoteShot(f: ShotFx) {
    const e = ctx.byId.get(f.shooter);
    if (!e || !e.alive) return;
    e.muzzleWorld(_a);
    _b.set(f.x, f.y, f.z);
    _v.copy(_b).sub(_a); const dist = _v.length(); if (dist > 1e-4) _v.divideScalar(dist); else _v.set(0, 0, -1);
    // pellet tambahan shotgun: hanya bekas kena (+ sebagian tracer); kilat, suara & selongsong sekali per tembakan
    const pellet = (f.kind & SHOT_PELLET) !== 0, kind = f.kind & 7;
    if (!pellet) {
      ctx.vfx.muzzleFlash(_a, _v, !!e.weapon.def.suppressed);
      if (++e.weapon.shotsFired % CFG.combat.tracerEvery.bot === 0) ctx.vfx.tracer(_a, _b);
      ctx.vfx.shell(e, false);
      bus.emit('shot', { shooterId: e.id, weaponId: e.weapon.def.id, origin: _a.clone(), dir: _v.clone(), end: _b.clone() });
    } else if ((this.pelletN++ & 3) === 0) ctx.vfx.tracer(_a, _b);
    e.eye(_n); _v.copy(_b).sub(_n).normalize();
    castShot(_n, _v, 0, e);   // buku di lintasan terdorong (lokal, kosmetik); hasil kena diabaikan (host yang menentukan)
    _n.set(f.nx, f.ny, f.nz);
    if (kind === 2) {
      const v = ctx.byId.get(f.victim);
      if (v) ctx.vfx.bodyHit(_b, v, (PART_KEYS[f.part] ?? 'upper') as PartKey);
      bus.emit('impact', { position: _b.clone(), normal: _n.clone(), material: 'body' });
    } else if (kind === 1) {
      const mat = surfaceOf(f.mat);
      if (mat === 'water') waterSplash(_b);
      else { ctx.vfx.decal(_b, _n); ctx.vfx.chips(_b, _n, SURFACE_COLOR[mat], 4); ctx.vfx.puff(_b, _n, SURFACE_COLOR[mat]); }
      bus.emit('impact', { position: _b.clone(), normal: _n.clone(), material: mat });
    }
  }

  private playFx(f: MiscFx) {
    const pos = new THREE.Vector3(f.x, f.y, f.z);
    if (f.type <= 3) bus.emit('melee', { entityId: f.ent, phase: f.type === 1 ? 'swing' : f.type === 2 ? 'hit' : 'wall', position: pos, kind: MKINDS[f.a] ?? 'butt' });
    else if (f.type === 4) { const b = unpackBounce(f.a); bus.emit('grenade:bounce', { position: pos, speed: b.speed, material: surfaceOf(b.mat) }); }
    else if (f.type === 5) bus.emit('reload', { entityId: f.ent, stage: Math.min(2, f.a) as 0 | 1 | 2 });
    else if (f.type === 6) bus.emit('dryfire', { entityId: f.ent });
    else if (f.type === 7) bus.emit('pin', { entityId: f.ent });
    else if (f.type === 8) bus.emit('cycle', { entityId: f.ent, kind: f.a === 1 ? 'bolt' : 'pump' });
  }

  /** Event reliable dari host. Data host TIDAK dipercaya (host jahat / palsu / bug): angka wajib harus finit (selain itu event
   *  diabaikan — NaN dulu mematikan kamera & audio klien), teks & id divalidasi sebelum sampai ke HUD / killfeed / papan skor. */
  onEvent(m: Record<string, unknown>) {
    const p = ctx.player, num = (k: string) => finNum(m[k]);
    switch (m.e) {
      case 'spawn': {
        const e = ctx.byId.get(num('id')), x = num('x'), y = num('y'), z = num('z'), yaw = num('yaw');
        if (!e || !Number.isFinite(x + y + z + yaw)) break;
        const lo = cleanLoadout(m.w, m.s, m.p, m.ps, m.m);
        if (!sameLoadout(lo, e.loadout)) e.pendingLoadout = lo;
        if (isVariant(m.v) && e !== p && e.char.variant !== m.v) e.char.setVariant(m.v);
        this.bufs.get(e.id)?.clear(); this.lastStep.delete(e.id);
        ctx.spawns.applySpawn(e, x, y - 0.05, z, yaw);
        if (e === p) this.smooth.set(0, 0, 0);
        break;
      }
      case 'kill': this.applyKill(m); break;
      case 'assist': {
        const id = num('id'), v = num('v');
        if (!Number.isFinite(id + v)) break;
        const a = ctx.byId.get(id);
        if (a) { a.stats.assists++; a.stats.score += XCFG.announce.assistScore; }
        bus.emit('assist', { entityId: id, victimId: v, flash: m.fl === true });
        break;
      }
      case 'hit': {
        const h = parseHitEvent(m);   // bagian tubuh palsu / angka rusak → diabaikan
        if (!h) break;
        if (p && h.victimId === p.id) p.lastDamageT = ctx.time;   // HP sendiri dari snapshot (absolut, tanpa hitung ganda)
        // serangan sendiri yang sudah tampil saat prediksi → jangan tampil dua kali
        if (p && h.attackerId === p.id && h.victimId !== p.id && this.ledger.confirm(h.victimId, performance.now() / 1000)) break;
        bus.emit('hit', h);
        break;
      }
      case 'boom': case 'flashbang': {
        const x = num('x'), y = num('y'), z = num('z'), o = num('o');
        if (!Number.isFinite(x + y + z + o)) break;
        if (m.e === 'boom') ctx.grenades.explodeFx(new THREE.Vector3(x, y, z), o);
        else ctx.grenades.flashFx(new THREE.Vector3(x, y, z), o, m.h === 1);
        break;
      }
      case 'glass': { const i = num('i'); if (Number.isInteger(i) && i >= 0) ctx.breakables.breakPanel(i); break; }
      case 'mstate': {
        const s = parseMState(m);   // keadaan tak dikenal / angka rusak → diabaikan
        if (!s) break;
        ctx.match.winner = s.w; ctx.match.roundWinner = s.rw; ctx.match.roundReason = s.rr;
        ctx.match.applyNet(s.s, s.sb, s.sr, s.tl, ctx.match.countdown, s.r);
        break;
      }
      case 'stats': {
        const rows = m.s;
        if (!Array.isArray(rows)) break;
        for (let i = 0, n = Math.min(rows.length, 64); i < n; i++) {
          const row = parseStatsRow(rows[i]);   // string / objek / NaN / Infinity → 0 (dulu masuk apa adanya → toFixed bukan fungsi)
          const e = row && ctx.byId.get(row[0]);
          if (!row || !e) continue;
          const st = e.stats;
          [st.kills, st.deaths, st.assists, st.score, st.shots, st.hits, st.hsHits, st.hsKills, st.damage, st.bestStreak] = row.slice(1, 11);
          e.ping = row[11]; st.plants = row[12]; st.defuses = row[13];
        }
        break;
      }
      case 'notice': if (typeof m.text === 'string') ctx.hud.toast(m.text.slice(0, 200)); break;
      case 'bomb': { const b = parseBombNet(m.b); if (b) ctx.bomb.applyNet(b); break; }
      case 'look': {   // pemain lain ganti karakter di tengah match (host: sendLooks); karakter sendiri sudah diganti lokal
        const e = ctx.byId.get(num('id'));
        if (e && e !== p && isVariant(m.v) && e.char.variant !== m.v) e.char.setVariant(m.v);
        break;
      }
    }
  }

  /** Kill dari host: korban tetap mati di klien walau id senjatanya tidak dikenal ('melee'); impuls rusak → 0. */
  private applyKill(m: Record<string, unknown>) {
    const kId = finNum(m.k), vId = finNum(m.v);
    if (!Number.isFinite(kId + vId)) return;
    const v = ctx.byId.get(vId), k = ctx.byId.get(kId), hs = m.hs === true;
    if (v && v.alive) {
      v.alive = false; v.hp = 0; v.stats.deaths++; v.grenadeState = 'NONE'; v.meleeT = -1; v.streak = 0;
      v.respawnT = CFG.player.respawnDelay;   // hanya tampilan hitung mundur — spawn tetap dari host
      const imp = new THREE.Vector3(fin0(m.ix), fin0(m.iy), fin0(m.iz));
      ctx.deathFx.spawn(v, imp);
      v.char.setVisible(false); v.ctrl.setEnabled(false);
      bus.emit('death', { entityId: v.id, impulse: imp, grenade: m.gr === true });
    }
    if (k && v && k !== v && k.team !== v.team) {
      k.stats.kills++; k.stats.score += XCFG.scoring.kill + (hs ? XCFG.scoring.headshotBonus : 0);
      if (hs) k.stats.hsKills++;
      k.streak++; k.stats.bestStreak = Math.max(k.stats.bestStreak, k.streak);
    }
    bus.emit('kill', { killerId: kId, victimId: vId, weaponId: cleanKillWeapon(m.w), headshot: hs });
  }

  /** Diagnostik: jumlah entitas yang punya data interpolasi. */
  get tracked() { return this.bufs.size; }

  /** Keadaan terbaru yang DITERIMA untuk entitas (lebih baru dari posisi tampil yang tertinggal jeda interpolasi) — pindah host. */
  latestState(id: number) { return this.bufs.get(id)?.latest ?? null; }
}
