// src/game/BombRules.ts — aturan MURNI mode Bomb Mission (diuji Vitest, tanpa three.js/DOM): matriks menang ronde, damage ledakan
// C4, tempo beep, pembagian penyerang per ronde & tukar sisi, deteksi zona bom, giliran pembawa C4, syarat menjinakkan.
import { BOMB_CFG } from '../config/bombConfig';

const B = BOMB_CFG;
export type TeamColor = 'blue' | 'red';
export type BombRole = 'att' | 'def';
/** Alasan ronde selesai (banner & statistik). */
export type RoundReason = 'elim' | 'detonated' | 'defused' | 'time';
export interface BombSiteDef { id: 'A' | 'B'; min: readonly [number, number, number]; max: readonly [number, number, number];
  botPlant: readonly [number, number, number] }

export interface RoundInput {
  attAlive: number; defAlive: number;
  planted: boolean; detonated: boolean; defused: boolean;
  /** Waktu ronde habis (sebelum C4 ditanam). */
  timeUp: boolean;
}
export interface RoundResult { winner: BombRole; reason: RoundReason }

/**
 * Matriks menang ronde (dokumen §6.2 + keputusan pengguna 2026-11-27): meledak → penyerang; dijinakkan → bertahan; kedua tim habis
 * bersamaan → sebelum tanam bertahan, sesudah tanam penyerang; bertahan habis → penyerang (walau belum tanam); penyerang habis
 * sebelum tanam → bertahan, sesudah tanam → ronde berlanjut (wajib dijinakkan); waktu habis sebelum tanam → bertahan (sedang
 * menanam saat 0:00 tetap kalah). null = ronde berlanjut.
 */
export function bombRoundResult(i: RoundInput): RoundResult | null {
  if (i.detonated) return { winner: 'att', reason: 'detonated' };
  if (i.defused) return { winner: 'def', reason: 'defused' };
  if (i.attAlive <= 0 && i.defAlive <= 0) return i.planted ? { winner: 'att', reason: 'elim' } : { winner: 'def', reason: 'elim' };
  if (i.defAlive <= 0) return { winner: 'att', reason: 'elim' };
  if (i.attAlive <= 0 && !i.planted) return { winner: 'def', reason: 'elim' };
  if (i.timeUp && !i.planted) return { winner: 'def', reason: 'time' };
  return null;
}

/** Damage ledakan C4: round(250 × max(0, 1 − (r / 32)²) × okklusi) — pola K-400 berskala besar (penuh ≥ 100 sampai 24.8 u). */
export function c4Damage(r: number, occlusion: number): number {
  const c = B.c4, k = Math.max(0, 1 - (r / c.blastRadius) ** 2);
  return Math.round(c.blastMaxDamage * k * Math.max(0, Math.min(1, occlusion)));
}

/** Interval beep C4 menurut sisa sumbu (makin rapat mendekati ledakan). */
export function beepInterval(left: number): number {
  for (const s of B.c4.beepIntervals) if (left > s.aboveSec) return s.interval;
  return B.c4.beepIntervals[B.c4.beepIntervals.length - 1].interval;
}

/** Tim penyerang pada ronde ke-n (1…): SELALU B.attackers (Merah) — tanpa tukar sisi (keputusan pengguna 2026-12-01). */
export const attackersOf = (_round: number): TeamColor => B.attackers;
export const roleOf = (team: TeamColor, round: number): BombRole => (attackersOf(round) === team ? 'att' : 'def');

/** Nama area di Bomb Mission: basis map dinamai menurut PERAN — kelompok slot 'red' = basis penyerang, 'blue' = basis bertahan
 *  (Meridian Vault berlabel "Spawn Merah/Biru"; map bom lain memakai nama tempat yang netral). */
export function bombZoneName(name: string): string {
  return name === 'Spawn Merah' ? 'Spawn Penyerang' : name === 'Spawn Biru' ? 'Spawn Bertahan' : name;
}

/** Zona bom yang memuat titik (kaki) — null bila di luar semua zona. Batas inklusif. */
export function siteAt(x: number, y: number, z: number, sites: readonly BombSiteDef[]): 'A' | 'B' | null {
  for (const s of sites) {
    if (x >= s.min[0] && x <= s.max[0] && y >= s.min[1] - 0.05 && y <= s.max[1] && z >= s.min[2] && z <= s.max[2]) return s.id;
  }
  return null;
}

/** Pembawa C4 bergilir adil: penyerang yang paling jarang membawa (seri → acak). −1 bila tidak ada penyerang. */
export function pickCarrier(ids: readonly number[], carried: ReadonlyMap<number, number>, rnd: () => number): number {
  if (!ids.length) return -1;
  let min = Infinity;
  for (const id of ids) min = Math.min(min, carried.get(id) ?? 0);
  const pool = ids.filter(id => (carried.get(id) ?? 0) === min);
  return pool[Math.min(pool.length - 1, Math.floor(rnd() * pool.length))];
}

export interface P3 { x: number; y: number; z: number }

/** Node nav terdekat menurut jarak 3D SESUNGGUHNYA yang tidak lebih tinggi dari maxY (C4 jatuh tidak bisa naik; tanpa saring lantai —
 *  NavGraph.nearest memilih node "selantai" ±levelTol, yang untuk C4 di atas mayat setinggi 1.8 memilih panggung B / platform Mid
 *  puluhan unit jauhnya). Tidak ada node ≤ maxY → terdekat tanpa batas tinggi. −1 bila daftar kosong. */
export function nearestNode3D(nodes: readonly P3[], x: number, y: number, z: number, maxY = Infinity): number {
  let best = -1, bd = Infinity, any = -1, ad = Infinity;
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i], d = (n.x - x) ** 2 + (n.y - y) ** 2 + (n.z - z) ** 2;
    if (d < ad) { ad = d; any = i; }
    if (n.y <= maxY && d < bd) { bd = d; best = i; }
  }
  return best >= 0 ? best : any;
}

/** Ada node nav setinggi y (± tol) dalam radius datar r dari (x, z): titik pijak itu bagian dari jaringan jalan (lantai, panggung,
 *  balkon), bukan puncak peti / rak / atap tanpa node. */
export function nodeLevelNear(nodes: readonly P3[], x: number, y: number, z: number, r: number, tol: number): boolean {
  for (const n of nodes) if (Math.abs(n.y - y) <= tol && (n.x - x) ** 2 + (n.z - z) ** 2 <= r * r) return true;
  return false;
}

/** Ambang "keluar map" C4 jatuh: node nav terendah − outBelow (lantai sah di bawah 0 — hangar Apex −5, es Lonceng −3 — bukan keluar
 *  map; dulu ambang tetap −3 → C4 di hangar / es dipindah & dibuat ulang tiap tick). */
export function c4OutY(nodes: readonly P3[]): number {
  let m = Infinity;
  for (const n of nodes) m = Math.min(m, n.y);
  return (Number.isFinite(m) ? m : 0) - B.c4.outBelow;
}

/** Syarat menjinakkan secara geometri: ≤ defuseRadius dari C4 (datar) & menghadap C4 ≤ defuseMaxAngleDeg (arah yaw saja; konvensi
 *  game: maju = (−sin yaw, −cos yaw)). Pemain tepat di atas C4 (< 0.4 u) selalu boleh. */
export function canDefuseFrom(px: number, pz: number, yaw: number, bx: number, bz: number): boolean {
  const dx = bx - px, dz = bz - pz, d = Math.hypot(dx, dz);
  if (d > B.c4.defuseRadius) return false;
  if (d < 0.4) return true;
  const cos = (-Math.sin(yaw) * dx - Math.cos(yaw) * dz) / d;
  return cos >= Math.cos(B.c4.defuseMaxAngleDeg * Math.PI / 180);
}
