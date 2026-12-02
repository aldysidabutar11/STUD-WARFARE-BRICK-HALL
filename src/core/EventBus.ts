// src/core/EventBus.ts — event bus bertipe (GDD §2.6)
// + ketahanan (QA 2026-12-02, STB-02): satu handler yang melempar tidak membatalkan handler lain & sisa langkah game (dulu exception
//   di handler 'footstep' → sisa fixedUpdate batal → … → game beku tanpa pesan). Exception yang ditangkap dilaporkan (reportCaught).
import type * as THREE from 'three';
import type { WeaponId } from '../config/weaponsData';
import type { MeleeId } from '../config/weaponsExtra';
import { blackbox, stackBrief } from './BlackBox';

/** Jeda minimum (ms) antar-laporan dari sumber yang sama: exception yang berulang tiap frame/tick tidak membanjiri konsol & kotak hitam. */
const REPORT_EVERY_MS = 1000;
const reportedAt = new Map<string, number>();
/** Jumlah exception yang ditangkap (agar game tetap jalan) sejak halaman dimuat — diagnosa / uji. */
export const caught = { count: 0 };

/** Laporkan exception yang DITANGKAP agar game tetap jalan (loop game / handler event): konsol + kotak hitam, maks sekali per sumber
 *  per detik. Hanya dipanggil saat error (jalur normal tanpa alokasi). */
export function reportCaught(where: string, err: unknown) {
  caught.count++;
  const now = Date.now(), last = reportedAt.get(where);
  if (last !== undefined && now - last < REPORT_EVERY_MS) return;
  reportedAt.set(where, now);
  console.error(`[${where}]`, err);
  const msg = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
  blackbox.log('error', `${where}: ${msg}${stackBrief(err)}`);
}

export type HitPart = 'head' | 'upper' | 'lower' | 'limb';
/** Material permukaan (langkah kaki, tumbukan peluru, pantulan granat). sand/metal: map luar ruang (Steel Yard); glass: Boston;
 *  water: air dangkal Candi Arunika (kolam bisa diseberangi). */
export type SurfaceMaterial = 'wood' | 'tile' | 'carpet' | 'sand' | 'metal' | 'glass' | 'water' | 'snow';
export type MatchStateName = 'MENU' | 'LOADOUT' | 'COUNTDOWN' | 'PLAYING' | 'ROUND_END' | 'ENDED' | 'RESULTS';
export type KillWeapon = WeaponId | 'k400' | 'fall' | 'melee' | MeleeId | 'c4';
/** Jenis serangan jarak dekat: pukul popor (F) atau pisau (tebas/tusuk). */
export type MeleeKind = 'butt' | 'slash' | 'stab';

export interface GameEvents {
  /** end = titik kena (dunia/tubuh) atau ujung jangkauan — dipakai tracer killcam. */
  shot: { shooterId: number; weaponId: WeaponId; origin: THREE.Vector3; dir: THREE.Vector3; end: THREE.Vector3 };
  hit: { attackerId: number; victimId: number; part: HitPart; damage: number; headshot: boolean; dist: number;
    fromX: number; fromZ: number;
    /** Klien online: tembakan/pisau sendiri yang kena menurut prediksi lokal (host mengonfirmasi kemudian). */
    predicted?: boolean };
  kill: { killerId: number; victimId: number; weaponId: KillWeapon; headshot: boolean };
  assist: { entityId: number; victimId: number; flash?: boolean };
  death: { entityId: number; impulse: THREE.Vector3; grenade: boolean };
  spawn: { entityId: number; slot: number };
  melee: { entityId: number; phase: 'swing' | 'hit' | 'wall'; position: THREE.Vector3; kind: MeleeKind };
  'weapon:drop': { entityId: number; position: THREE.Vector3 };
  'weapon:pickup': { entityId: number; weaponId: WeaponId };
  'grenade:explode': { position: THREE.Vector3; ownerId: number };
  /** Bomb Mission: perubahan keadaan C4 (host & klien; audio, HUD, bot, jaringan). id = entitas pelaku (−1 bila tidak ada). */
  bomb: { kind: 'carry' | 'drop' | 'plantStart' | 'plantStop' | 'planted' | 'defuseStart' | 'defuseStop' | 'defused' | 'detonated';
    id: number; site: 'A' | 'B' | null; position: THREE.Vector3 };
  'flash:explode': { position: THREE.Vector3; ownerId: number; inHand?: boolean };
  /** Panel kaca destruktibel pecah (Boston). index = urutan MapDef.breakables. */
  'glass:break': { index: number; position: THREE.Vector3 };
  'grenade:bounce': { position: THREE.Vector3; speed: number; material: SurfaceMaterial };
  footstep: { entityId: number; material: SurfaceMaterial; position: THREE.Vector3; loud: boolean; land?: boolean };
  'match:state': { state: MatchStateName; scores: [number, number]; timeLeft: number };
  impact: { position: THREE.Vector3; normal: THREE.Vector3; material: SurfaceMaterial | 'book' | 'body' };
  /** Reload selongsong (shotgun tabung): 0 mulai, 1 tiap selongsong masuk, 2 selesai. Reload magazen → 'reloadCue'. */
  reload: { entityId: number; stage: 0 | 1 | 2 };
  /** Cue animasi reload (combat/reloadAnim CUE: magazen keluar, kantong, magazen masuk, tepuk, kokang, slide, bolt, tutup, sabuk,
   *  laras patah, selongsong terlempar, klip) — dipancarkan rig karakter TPS saat timeline melewatinya (bunyi; sinkron dengan animasi,
   *  juga untuk boneka online). */
  reloadCue: { entityId: number; cue: number };
  /** Benda reload dilepas (magazen lama, selongsong S686, klip Kar98k): pose dunia benda (titik pasang) + arah keluarnya → vfx/MagDrops.
   *  matrix & axis = objek sementara milik pengirim (salin segera). kind: dari tangan / meluncur dari lubangnya / terlempar / klip. */
  'mag:drop': { entityId: number; geometry: THREE.BufferGeometry; matrix: THREE.Matrix4; axis: THREE.Vector3;
    kind: 'hand' | 'slide' | 'eject' | 'clip'; count: number; step: THREE.Vector3;
    /** Topeng layer mesh senjata pengirim: pemain lokal (layer 1, tak terlihat kamera FPS) → benda jatuh ikut tersembunyi sebentar
     *  (viewmodel sudah menampilkan salinannya jatuh keluar layar), lalu jadi benda dunia biasa (layer 0). */
    layers: number;
    /** Material senjata pengirim (skin senjata) — benda yang jatuh berskin sama; kosong = material senjata dasar. */
    material?: THREE.Material };
  /** Benda reload yang jatuh menumbuk lantai / dinding (bunyi). */
  'mag:land': { position: THREE.Vector3; speed: number; material: SurfaceMaterial; shell: boolean };
  /** Kokang pompa / bolt setelah tembakan (bunyi & animasi). */
  cycle: { entityId: number; kind: 'pump' | 'bolt' };
  dryfire: { entityId: number };
  pin: { entityId: number };
}

type Handler<T> = (payload: T) => void;

export class EventBus {
  private handlers = new Map<keyof GameEvents, Handler<unknown>[]>();

  on<K extends keyof GameEvents>(type: K, fn: Handler<GameEvents[K]>): () => void {
    let list = this.handlers.get(type);
    if (!list) { list = []; this.handlers.set(type, list); }
    list.push(fn as Handler<unknown>);
    return () => this.off(type, fn);
  }

  off<K extends keyof GameEvents>(type: K, fn: Handler<GameEvents[K]>): void {
    const list = this.handlers.get(type);
    if (!list) return;
    const i = list.indexOf(fn as Handler<unknown>);
    if (i >= 0) list.splice(i, 1);
  }

  emit<K extends keyof GameEvents>(type: K, payload: GameEvents[K]): void {
    const list = this.handlers.get(type);
    if (!list) return;
    for (let i = 0; i < list.length; i++) {
      // satu handler gagal tidak menghentikan handler lain maupun pemancar (langkah fisika / tembakan / ledakan yang sedang berjalan)
      try { list[i](payload); } catch (err) { reportCaught('event ' + type, err); }
    }
  }
}

export const bus = new EventBus();
