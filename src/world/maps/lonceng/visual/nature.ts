// src/world/maps/lonceng/visual/nature.ts — alam & lingkungan Lembah Lonceng: tanah salju / jalan batu bulat / lantai batu per petak 2 u
// (warna verteks makro), tebing parit sungai + es sungai, tebing gunung bersalju (dipahat MASUK ke balok collider), pinus (batang +
// rok daun dari kerucut hull yang SAMA dengan collider), gundukan salju (hull), manusia salju (bola = collider), rel kereta, cerobong
// asap rumah, papan & spanduk, decal zona, latar hutan pinus & lereng salju di luar batas map. Tanpa collider selain yang ada di layout.
import * as THREE from 'three';
import type { Box } from '../../../MapData';
import type { Geo, V3 } from '../../steelyard/visual/geo';
import { hashStr } from '../../steelyard/visual/geo';
import { makeRng, type Rng } from '../../../../core/Rng';
import { vnoise } from '../../steelyard/visual/textures';
import { LC_BOUNDS, LC_PINES, LC_SITES, LC_SNOWBANKS, LC_SNOWMEN, SNOWMAN_BALLS, pineTiers } from '../layout';
import { C, icicles, stringLights, type K } from './deco';
import { pineSkirt } from './emit';
import { SIGN_UV } from './textures';
import type { SmokeSource } from '../../arunika/visual/smoke';

// ───────────────────────── tanah
type Surf = 'snow' | 'cobble' | 'stone';
/** Jenis permukaan tanah di titik (x, z): jalan batu di pasar/alun-alun/plaza/lorong, lantai batu di peron & katedral, sisanya salju. */
export function surfKind(x: number, z: number): Surf {
  const ax = Math.abs(x);
  if (z > 62 && ax < 40) return 'stone';                                     // peron stasiun
  if (x > -58.5 && x < -39.5 && z > -58.5 && z < -37.5) return 'stone';      // lantai katedral
  if (ax < 28 && z > 16 && z < 54) return 'cobble';                          // pasar & alun-alun stasiun
  if (ax < 28 && z > -30 && z < 4) return 'cobble';                          // alun-alun Natal
  if (ax < 5 && z <= -30 && z > -64) return 'cobble';                        // Jalan Lilin
  if (ax < 20 && z <= -44 && z >= -50) return 'cobble';                      // Gang Roti Jahe
  if (x < -38 && z <= -22 && z > -36) return 'cobble';                       // plaza katedral
  if (z <= -64 && ax < 40) return ax < 6 || (z > -71 && z < -66) ? 'cobble' : 'snow';   // jalan setapak pondok
  if (ax >= 28 && ax <= 38 && z > 34 && z < 40) return 'cobble';             // gang rumah
  if (ax > 16 && ax < 20 && z > 54 && z < 62) return 'stone';                // lorong tiket (lantai)
  if (ax > 8 && ax < 16 && z >= 54 && z <= 62) return 'stone';
  return 'snow';
}
const _nz = vnoise(16, 16, 9171), _nz2 = vnoise(64, 64, 9173);
function mix(a: number, b: number, t: number): number {
  const ar = (a >> 16) & 255, ag = (a >> 8) & 255, ab = a & 255, br = (b >> 16) & 255, bg = (b >> 8) & 255, bb = b & 255;
  const k = Math.max(0, Math.min(1, t));
  return (Math.round(ar + (br - ar) * k) << 16) | (Math.round(ag + (bg - ag) * k) << 8) | Math.round(ab + (bb - ab) * k);
}
function groundTint(x: number, z: number, s: Surf): number {
  const n = _nz((x + 200) / 160, (z + 200) / 160), m = _nz2((x + 200) / 60, (z + 200) / 60);
  if (s === 'stone') return mix(0xb8b4ac, 0xd0ccc4, m);
  if (s === 'cobble') return mix(0xd6d6d6, 0xf2f2f2, n * 0.6 + m * 0.4);
  return mix(0xeef2f8, 0xfafcff, n);
}
/** Petak tanah 2 × 2 u di area main (di luar parit sungai; petak tertutup balok padat besar dilewati). */
export function emitGround(g: Geo, boxes: readonly Box[]) {
  const solid = boxes.filter(b => b.style !== 'l_ground' && b.style !== 'l_river' && b.min[1] <= 0.01 && b.max[1] >= 3 &&
    (b.max[0] - b.min[0]) * (b.max[2] - b.min[2]) >= 16);
  const covered = (x0: number, z0: number, x1: number, z1: number) =>
    solid.some(b => b.min[0] <= x0 && b.max[0] >= x1 && b.min[2] <= z0 && b.max[2] >= z1);
  const S = 2;
  for (let x = LC_BOUNDS.x[0]; x < LC_BOUNDS.x[1]; x += S) for (let z = LC_BOUNDS.z[0]; z < LC_BOUNDS.z[1]; z += S) {
    if (z + S > 4 && z < 16) continue;                                         // parit sungai
    if (covered(x, z, x + S, z + S)) continue;
    const s = surfKind(x + S / 2, z + S / 2);
    const k: K = s === 'cobble' ? 'cobble' : s === 'stone' ? 'stone' : 'snow';
    const c = (px: number, pz: number) => new THREE.Color().setHex(groundTint(px, pz, s), THREE.SRGBColorSpace);
    g.colorC(c(x, z).add(c(x + S, z)).add(c(x + S, z + S)).add(c(x, z + S)).multiplyScalar(0.25));
    const y = 0.001;
    g.quad(k, [x, y, z + S], [x + S, y, z + S], [x + S, y, z], [x, y, z], [x, z + S, x + S, z + S, x + S, z, x, z]);
  }
  // karpet merah lorong tengah katedral
  g.color(0x8a1a22); g.quad('fabric', [-50, 0.02, -37.6], [-48, 0.02, -37.6], [-48, 0.02, -51], [-50, 0.02, -51], [0, 0, 2, 0, 2, 13.4, 0, 13.4]);
}

// ───────────────────────── sungai beku: es, tebing parit, ujung sungai
export function emitRiver(g: Geo, rng: Rng) {
  const xa = LC_BOUNDS.x[0], xb = LC_BOUNDS.x[1];
  g.color(0xcfe4f2);
  g.quad('ice', [xa, -3 + 0.002, 16], [xb, -3 + 0.002, 16], [xb, -3 + 0.002, 4], [xa, -3 + 0.002, 4], [xa, 16, xb, 16, xb, 4, xa, 4], 60, 6);
  // salju tertiup di tepi es (kaki tebing)
  g.color(C.snow);
  for (const z0 of [4, 15.2]) g.quad('snow', [xa, -2.99, z0 + 0.8], [xb, -2.99, z0 + 0.8], [xb, -2.99, z0], [xa, -2.99, z0], [xa, z0 + 0.8, xb, z0 + 0.8, xb, z0, xa, z0], 30, 1);
  // tebing parit granit (muka Selatan tanah Utara di z 16, muka Utara tanah Selatan di z 4)
  g.color(C.granite);
  g.quad('stone', [xb, -3, 16], [xa, -3, 16], [xa, 0, 16], [xb, 0, 16], [xb, -3, xa, -3, xa, 0, xb, 0], 30, 2);
  g.quad('stone', [xa, -3, 4], [xb, -3, 4], [xb, 0, 4], [xa, 0, 4], [xa, -3, xb, -3, xb, 0, xa, 0], 30, 2);
  g.color(C.graniteLight);
  g.box('stone', xa, -0.25, 15.85, xb, 0.002, 16.0, { skip: { py: true, pz: true } });
  g.box('stone', xa, -0.25, 4.0, xb, 0.002, 4.15, { skip: { py: true, nz: true } });
  icicles(g, true, xa, xb, 15.84, -0.25, rng, 0.9); icicles(g, true, xa, xb, 4.16, -0.25, rng, 0.9);
  // ujung Barat (di balik air terjun beku) & Timur: dinding batu + gorong-gorong berjeruji
  g.color(C.granite);
  g.quad('stone', [-60, -3, 4], [-60, -3, 16], [-60, 0, 16], [-60, 0, 4], [4, -3, 16, -3, 16, 0, 4, 0]);
  g.quad('stone', [60, -3, 16], [60, -3, 4], [60, 0, 4], [60, 0, 16], [16, -3, 4, -3, 4, 0, 16, 0]);
  g.color(0x0b0f16); g.quad('paint', [59.98, -3, 13], [59.98, -3, 7], [59.98, -0.6, 7], [59.98, -0.6, 13]);
  g.color(C.iron); for (let z = 7.4; z < 13; z += 0.6) g.box('metal', 59.7, -3, z - 0.06, 59.95, -0.6, z + 0.06);
  g.color(C.graniteLight); g.box('stone', 59.6, -0.6, 6.6, 60, -0.2, 13.4);
}

// ───────────────────────── tebing gunung bersalju (dipahat ke dalam balok collider)
function rockFace(g: Geo, o: V3, u: V3, n: V3, L: number, H: number, depth: number, seed: number) {
  const nA = vnoise(8, 4, seed), nB = vnoise(32, 12, seed + 1);
  const nu = Math.max(2, Math.round(L / 2.4)), nv = Math.max(2, Math.round(H / 1.6));
  g.color(0xc4c0bc);
  g.grid('rock', nu, nv, (s, t) => {
    const foot = Math.min(1, t / 0.06);
    const d = (nA(s * L / 40, t) * 0.75 + nB(s * L / 12, t * 3) * 0.35) * depth * foot * foot;
    const y = t * H - (t > 0.98 ? nB(s * 7, 0.3) * 1.2 : 0);
    return [o[0] + u[0] * s * L - n[0] * d, y, o[2] + u[2] * s * L - n[2] * d];
  }, (s, t) => [s * L, t * H]);
}
function cliffTop(g: Geo, b: Box) {
  const [x0, , z0] = b.min, [x1, y1, z1] = b.max;
  g.color(C.snow);
  g.quad('snow', [x0, y1 - 0.05, z1], [x1, y1 - 0.05, z1], [x1, y1 - 0.05, z0], [x0, y1 - 0.05, z0], [x0, z1, x1, z1, x1, z0, x0, z0]);
}
export function emitCliffs(g: Geo, boxes: readonly Box[]) {
  const by = (id: string) => boxes.find(b => b.id === id)!;
  const W = by('OUT_W'), E = by('OUT_E'), S = by('OUT_S'), SW = by('BLK_SW'), SE = by('BLK_SE'), N = by('OUT_N');
  rockFace(g, [-60, 0, 84], [0, 0, -1], [1, 0, 0], 168, W.max[1], 1.1, 8411);
  rockFace(g, [60, 0, -84], [0, 0, 1], [-1, 0, 0], 168, E.max[1], 1.1, 8413);
  rockFace(g, [-40, 0, -80], [1, 0, 0], [0, 0, 1], 80, S.max[1], 1.1, 8415);
  rockFace(g, [-40, 0, -64], [0, 0, -1], [1, 0, 0], 16, SW.max[1], 0.9, 8417);
  rockFace(g, [-60, 0, -64], [1, 0, 0], [0, 0, 1], 20, SW.max[1], 0.9, 8419);
  rockFace(g, [40, 0, -80], [0, 0, 1], [-1, 0, 0], 16, SE.max[1], 0.9, 8421);
  rockFace(g, [40, 0, -64], [1, 0, 0], [0, 0, 1], 20, SE.max[1], 0.9, 8423);
  for (const b of [W, E, S, SW, SE]) cliffTop(g, b);
  // tanggul salju Utara di belakang kereta (muka Selatan z 80) + puncak
  g.color(C.snow);
  g.quad('snow', [60, 0, 80], [-60, 0, 80], [-60, N.max[1], 80], [60, N.max[1], 80], [60, 0, -60, 0, -60, N.max[1], 60, N.max[1]], 40, 3);
  cliffTop(g, N);
}

// ───────────────────────── pinus, gundukan salju, manusia salju
export function emitPines(g: Geo) {
  for (const [id, x, z, h] of LC_PINES) {
    const rng = makeRng(hashStr(id));
    g.color(0x5a3a24); g.prismY('timber', x, z, 0.35, 0, 2.2, 7, { rTop: 0.28, top: false });
    for (const [y0, y1, r0, r1] of pineTiers(h)) pineSkirt(g, x, z, y0, y1, r0, r1, 10, rng, 0x2c5a36);
  }
}
export function emitSnowbanks(g: Geo) {
  g.color(C.snow);
  // puncak TIDAK dikolapskan ke satu titik (normal nol → normalize() = NaN di shader → peta lingkungan hitam): cincin teratas 0.94 + tutup
  const T = 0.94;
  for (const [, cx, cz, rx, rz, h] of LC_SNOWBANKS) {
    g.grid('snow', 12, 4, (s, t) => {
      const a = s * Math.PI * 2, q = t * T * Math.PI / 2, rr = Math.cos(q), y = h * Math.sin(q);
      return [cx + Math.cos(a) * rx * rr, y, cz + Math.sin(a) * rz * rr];
    }, (s, t) => [s * Math.PI * (rx + rz), t * h], undefined, true);
    const q = T * Math.PI / 2, yt = h * Math.sin(q), rr = Math.cos(q);
    g.push(new THREE.Matrix4().makeScale(rx, 1, rz).setPosition(cx, 0, cz));
    g.disc('snow', 0, yt, 0, rr, 12, 1);
    g.pop();
  }
}
/** Bola tanpa kutub kolaps (lintang ±0.94·90° + tutup cakram) — normal tidak pernah nol. */
function sphere(g: Geo, k: K, cx: number, cy: number, cz: number, r: number, seg = 12) {
  const P = 0.94 * Math.PI / 2;
  g.grid(k, seg, Math.max(4, seg / 2), (s, t) => {
    const a = s * Math.PI * 2, p = -P + t * 2 * P;
    return [cx + Math.cos(a) * Math.cos(p) * r, cy + Math.sin(p) * r, cz + Math.sin(a) * Math.cos(p) * r];
  }, (s, t) => [s * Math.PI * 2 * r, t * Math.PI * r], undefined, true);
  g.disc(k, cx, cy + Math.sin(P) * r, cz, Math.cos(P) * r, seg, 1);
  g.disc(k, cx, cy - Math.sin(P) * r, cz, Math.cos(P) * r, seg, -1);
}
export function emitSnowmen(g: Geo) {
  for (const [, x, z] of LC_SNOWMEN) {
    g.color(C.snow);
    for (const [y, r] of SNOWMAN_BALLS) sphere(g, 'snow', x, y, z, r, 14);
    const [hy, hr] = SNOWMAN_BALLS[2], [my, mr] = SNOWMAN_BALLS[1];
    const face = Math.atan2(-x, -z);                          // menghadap ke tengah map
    const fx = Math.sin(face), fz = Math.cos(face);
    g.color(0x111111);
    for (const s of [-1, 1]) g.boxC('paint', x + fx * hr * 0.92 + fz * s * 0.25, hy + 0.15, z + fz * hr * 0.92 - fx * s * 0.25, 0.12, 0.12, 0.12);
    for (let i = 0; i < 3; i++) { const yy = my - 0.4 + i * 0.4; g.boxC('paint', x + fx * mr * 0.97, yy, z + fz * mr * 0.97, 0.14, 0.14, 0.14); }
    g.color(0xf07020);
    g.push(new THREE.Matrix4().makeRotationY(face).multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2)).premultiply(new THREE.Matrix4().makeTranslation(x + fx * hr * 0.9, hy, z + fz * hr * 0.9)));
    g.prismY('paint', 0, 0, 0.1, 0, 0.6, 6, { rTop: 0.01, bottom: true });
    g.pop();
    g.color(C.red); g.prismY('fabric', x, z, mr * 0.78, hy - hr - 0.05, hy - hr + 0.25, 12, { smooth: true });
    g.color(0x151515); g.prismY('paint', x, z, hr * 1.05, hy + hr * 0.7, hy + hr * 0.78, 12); g.prismY('paint', x, z, hr * 0.68, hy + hr * 0.78, hy + hr * 1.7, 12);
    g.color(C.red); g.prismY('fabric', x, z, hr * 0.7, hy + hr * 0.85, hy + hr * 1.0, 12, { top: false });
    g.color(0x4a3020);
    for (const s of [-1, 1]) {
      const ax = x + fz * s * (mr + 0.8), az = z - fx * s * (mr + 0.8);
      g.push(new THREE.Matrix4().makeRotationY(face).multiply(new THREE.Matrix4().makeRotationZ(s * 1.0)).premultiply(new THREE.Matrix4().makeTranslation(ax, my + 0.2, az)));
      g.box('timber', -0.05, -0.9, -0.05, 0.05, 0.9, 0.05);
      g.pop();
    }
  }
}

// ───────────────────────── rel kereta, cerobong & asap, papan, decal zona
export function emitTracks(g: Geo) {
  g.color(0x5a4030);
  for (let x = -60; x < 60; x += 1.1) g.box('wood', x, 0, 75.6, x + 0.45, 0.12, 79.4);
  g.color(0x6a6e76);
  for (const z of [76.4, 78.6]) g.box('metal', -60, 0.12, z - 0.07, 60, 0.3, z + 0.07);
  g.color(C.snow);
  for (let x = -60; x < 60; x += 4) g.box('snow', x, 0, 79.5, x + 3.6, 0.35, 80);
}
/** Cerobong batu bata di bubungan rumah/toko (visual di atas atap) → sumber asap. */
export function emitChimneys(g: Geo, boxes: readonly Box[]): SmokeSource[] {
  const out: SmokeSource[] = [];
  for (const b of boxes) {
    if (b.style !== 'l_house' && b.style !== 'l_shop') continue;
    const [x0, , z0] = b.min, [x1, y1, z1] = b.max, alongZ = z1 - z0 >= x1 - x0, L = alongZ ? z1 - z0 : x1 - x0;
    const n = Math.max(1, Math.round(L / 10)), rng = makeRng(hashStr(b.id) + 7);
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n, cx = alongZ ? (x0 + x1) / 2 + (rng() - 0.5) * 2.5 : x0 + t * (x1 - x0), cz = alongZ ? z0 + t * (z1 - z0) : (z0 + z1) / 2 + (rng() - 0.5) * 2.5;
      const top = y1 + 4.8 + rng() * 0.8;
      g.color(0xb85a40); g.box('brick', cx - 0.45, y1 + 1.0, cz - 0.45, cx + 0.45, top, cz + 0.45, { sub: 1.5 });
      g.color(C.graniteDark); g.box('stone', cx - 0.55, top, cz - 0.55, cx + 0.55, top + 0.25, cz + 0.55);
      out.push({ x: cx, y: top + 0.3, z: cz, n: 14, rise: 5.5, spread: 1.0, size: 1.0, life: 6.5, color: 0xc8ccd4, alpha: 0.2 });
    }
  }
  return out;
}
function signAt(g: Geo, side: 'n' | 's', plane: number, a0: number, a1: number, y0: number, y1: number, r: readonly number[], out = 0.06) {
  const [u0, v0, u1, v1] = r, z = side === 's' ? plane - out : plane + out;
  g.color(0xffffff, 1);
  if (side === 's') g.quad('sign', [a1, y0, z], [a0, y0, z], [a0, y1, z], [a1, y1, z], [u0, v0, u1, v0, u1, v1, u0, v1]);
  else g.quad('sign', [a0, y0, z], [a1, y0, z], [a1, y1, z], [a0, y1, z], [u0, v0, u1, v0, u1, v1, u0, v1]);
}
export function emitSigns(g: Geo, rng: Rng) {
  // spanduk "SELAMAT NATAL" di atas mulut Utara Jembatan Lonceng (antara tiang lampu parapet, di atas kepala)
  // (di kaki ramp: tiang di samping ramp, spanduk di atas kepala 6.4…7.75 — terbaca dari pasar)
  g.color(C.iron); g.box('metal', -6.6, 7.8, 25.3, 6.6, 7.95, 25.45);
  for (const x of [-6.5, 6.5]) g.box('metal', x - 0.1, 0, 25.28, x + 0.1, 8.1, 25.48);
  signAt(g, 'n', 25.45, -5.4, 5.4, 6.4, 7.75, SIGN_UV.natal, 0.02);
  signAt(g, 's', 25.3, -5.4, 5.4, 6.4, 7.75, SIGN_UV.natal, 0.02);
  stringLights(g, [-6.6, 7.75, 25.38], [6.6, 7.75, 25.38], 26, 0.15, rng);
  // "PASAR NATAL" di muka Selatan sayap stasiun (menghadap pasar)
  signAt(g, 's', 54, -34, -22, 6.2, 7.7, SIGN_UV.market);
  signAt(g, 's', 54, 22, 34, 6.2, 7.7, SIGN_UV.market);
  // papan "PONDOK KAYU" di atas pintu pondok
  signAt(g, 'n', -77, -2.6, 2.6, 4.3, 5.6, SIGN_UV.pondok);
}
export function emitDecals(g: Geo) {
  for (const s of LC_SITES) {
    const [x, y, z] = s.botPlant, h = 4, k: K = s.id === 'A' ? 'decalA' : 'decalB';
    const cx = s.id === 'A' ? -49 : 42, cz = s.id === 'A' ? -49 : -46, yy = (s.id === 'A' ? 0 : 1.5) + 0.03;
    void x; void y; void z;
    g.color(0xffffff);
    g.quad(k, [cx - h, yy, cz + h], [cx + h, yy, cz + h], [cx + h, yy, cz - h], [cx - h, yy, cz - h], [0, 1, 1, 1, 1, 0, 0, 0]);
  }
}

// ───────────────────────── latar di luar batas: lereng salju & hutan pinus, lampu desa jauh di lembah Utara
function bgPine(g: Geo, x: number, z: number, y: number, h: number, rng: Rng) {
  const r = h * 0.3;
  g.color(0x1f3c2a, 0.8 + rng() * 0.3);
  g.prismY('bgPine', x, z, r, y + h * 0.15, y + h * 0.6, 6, { rTop: r * 0.45, top: false, phase: rng() });
  g.prismY('bgPine', x, z, r * 0.72, y + h * 0.45, y + h, 6, { rTop: 0.05, top: false, phase: rng() });
}
export function emitBackdrop(g: Geo) {
  const rng = makeRng(8801);
  // lereng naik di balik tebing Barat/Timur/Selatan (pita quad salju) + pinus
  const slope = (side: 'w' | 'e' | 's') => {
    for (let i = 0; i < 4; i++) {
      const d0 = 4 + i * 18, d1 = d0 + 18, h0 = 14 + i * 7, h1 = h0 + 7;
      g.color(C.snow, 0.92 - i * 0.04);
      if (side === 'w') g.quad('bgSnow', [-60 - d0, h0, 90], [-60 - d0, h0, -90], [-60 - d1, h1, -90], [-60 - d1, h1, 90], [d0, 90, d0, -90, d1, -90, d1, 90], 1, 8);
      else if (side === 'e') g.quad('bgSnow', [60 + d0, h0, -90], [60 + d0, h0, 90], [60 + d1, h1, 90], [60 + d1, h1, -90], [d0, -90, d0, 90, d1, 90, d1, -90], 1, 8);
      else g.quad('bgSnow', [-70, h0, -80 - d0], [70, h0, -80 - d0], [70, h1, -80 - d1], [-70, h1, -80 - d1], [-70, d0, 70, d0, 70, d1, -70, d1], 8, 1);
    }
    for (let k = 0; k < 70; k++) {
      const d = 6 + rng() * 66, h = 9 + rng() * 9, y = 14 + (d - 4) * (7 / 18) - 0.5;
      if (side === 'w') bgPine(g, -60 - d, -88 + rng() * 176, y, h, rng);
      else if (side === 'e') bgPine(g, 60 + d, -88 + rng() * 176, y, h, rng);
      else bgPine(g, -68 + rng() * 136, -80 - d, y, h, rng);
    }
  };
  slope('w'); slope('e'); slope('s');
  // lembah Utara di balik kereta: dataran salju menurun + pondok berlampu jauh
  g.color(C.snow, 0.9);
  g.quad('bgSnow', [-90, 9, 84], [90, 9, 84], [90, 2, 170], [-90, 2, 170], [-90, 84, 90, 84, 90, 170, -90, 170], 6, 6);
  for (let k = 0; k < 60; k++) bgPine(g, -88 + rng() * 176, 88 + rng() * 70, 9 - (rng() * 6), 8 + rng() * 8, rng);
  for (let k = 0; k < 16; k++) {
    const x = -80 + rng() * 160, z = 110 + rng() * 50, y = 9 - (z - 84) * (7 / 86);
    g.color(0x6a4a32); g.box('bgPine', x - 1.5, y, z - 1.2, x + 1.5, y + 2.2, z + 1.2);
    g.color(C.snow); g.box('bgSnow', x - 1.8, y + 2.2, z - 1.5, x + 1.8, y + 2.7, z + 1.5);
    g.color(C.warm, 1.5); g.boxC('glow', x, y + 1.1, z - 1.21, 0.8, 0.7, 0.02);
  }
}
