// src/world/maps/arunika/visual/emit.ts — geometri bangunan Candi Arunika (koordinat dunia, bucket per material = 1 draw call).
// Setiap balok denah (AR_BOXES) digambar sesuai gayanya DI DALAM tapak collider-nya (collider = visual): candi andesit bertingkat
// dengan relief & ratna, gapura candi bentar bata merah, tembok kompleks, wihara berplester, rumah desa, pendopo jati, stupa
// (genta = hull yang sama dengan collider), tangga batu berundak di atas ramp, prop pasar. Alam (tanah, pohon, tebing, air, latar)
// ada di nature.ts.
import * as THREE from 'three';
import type { Box } from '../../../MapData';
import { stairFrame } from '../../../MapData';
import type { Geo, V3 } from '../../steelyard/visual/geo';
import { hashStr } from '../../steelyard/visual/geo';
import { makeRng } from '../../../../core/Rng';
import {
  AR_HULLS, AR_STAIRS, BELL_SEG, SMALL_BELL, STUPA_BELL, altarParts, bellParts, bentarParts, cartParts, chamferRings, columnParts, lanternParts,
  balusParts, pillarParts, ratnaPrisms, rockParts, templeParts, ruinParts, stallParts, statueParts, stupaParts, stupaSParts, urnParts, wallCap, wellParts,
  type ArHull, type BellProfile, type ChamferPart, type ColBox, type PrismDef,
} from '../layout';
import type { ArMat } from './materials';

type K = ArMat;
export const COL = {
  and: 0xa7a49c, andDark: 0x84827b, andMoss: 0x9aa08a, andLight: 0xc2beb3, andWarm: 0xb0a596,
  brick: 0xf4e6df, brickDark: 0xd2bdb4, plaster: 0xf4eee3, plasterDirt: 0xd8cfbf,
  tile: 0xf2e4da, teak: 0xa06e48, teakDark: 0x6c4830, woodGray: 0xa49a8c, bamboo: 0xe4c98e, cloth: 0xc9473a,
  bronze: 0xc09060, gold: 0xf0c868, dark: 0x2a2622, flame: 0xffc070,
} as const;

/** Pita mendatar mengelilingi tapak (lis/cornice): balok di (x0..x1, z0..z1) membesar `out` (≤ 0 → di dalam tapak). */
function band(g: Geo, k: K, x0: number, x1: number, z0: number, z1: number, y0: number, y1: number, out = 0) {
  g.box(k, x0 - out, y0, z0 - out, x1 + out, y1, z1 + out);
}

/** Panel relief di 4 muka balok (quad menempel 0.012 u di luar muka). Tinggi panel dibagi pita ±1.1 u (v = jumlah pita) → motif
 *  tidak melar di panel tinggi (aling-aling). */
function reliefPanels(g: Geo, x0: number, x1: number, z0: number, z1: number, y0: number, y1: number, margin = 0.4, faces = 'nsew') {
  const o = 0.012, nb = Math.max(1, Math.round((y1 - y0) / 1.1));
  const run = (len: number) => Math.max(0.5, len - margin * 2);
  if (faces.includes('s')) {        // muka −Z
    const L = run(x1 - x0), a = (x0 + x1) / 2 - L / 2, b = a + L;
    g.quad('relief', [b, y0, z0 - o], [a, y0, z0 - o], [a, y1, z0 - o], [b, y1, z0 - o], [0, 0, L, 0, L, nb, 0, nb]);
  }
  if (faces.includes('n')) {
    const L = run(x1 - x0), a = (x0 + x1) / 2 - L / 2, b = a + L;
    g.quad('relief', [a, y0, z1 + o], [b, y0, z1 + o], [b, y1, z1 + o], [a, y1, z1 + o], [0, 0, L, 0, L, nb, 0, nb]);
  }
  if (faces.includes('w')) {
    const L = run(z1 - z0), a = (z0 + z1) / 2 - L / 2, b = a + L;
    g.quad('relief', [x0 - o, y0, a], [x0 - o, y0, b], [x0 - o, y1, b], [x0 - o, y1, a], [0, 0, L, 0, L, nb, 0, nb]);
  }
  if (faces.includes('e')) {
    const L = run(z1 - z0), a = (z0 + z1) / 2 - L / 2, b = a + L;
    g.quad('relief', [x1 + o, y0, b], [x1 + o, y0, a], [x1 + o, y1, a], [x1 + o, y1, b], [0, 0, L, 0, L, nb, 0, nb]);
  }
}

/** Ratna kecil (finial berbentuk permata/stupa mini) di (x, y, z), lebar w, tinggi h — prisma segi-8 menyempit. */
function ratna(g: Geo, k: K, x: number, y: number, z: number, w: number, h: number) {
  for (const p of ratnaPrisms(x, y, z, w, h)) prismOf(g, k, p);       // = collider puncak yasti (layout.ratnaPrisms)
}

/** Pintu semu candi: bingkai cekung gelap + ambang + kepala kala di atasnya, di muka balok (dir = normal muka). */
function falseDoor(g: Geo, cx: number, cz: number, dir: 'n' | 's' | 'e' | 'w', y0: number, w: number, h: number) {
  const o = 0.014, dx = dir === 'e' ? 1 : dir === 'w' ? -1 : 0, dz = dir === 'n' ? 1 : dir === 's' ? -1 : 0;
  const tx = dz !== 0 ? 1 : 0, tz = dx !== 0 ? 1 : 0;              // arah sepanjang muka
  const P = (s: number, y: number, d = 0): V3 => [cx + tx * s + dx * (o + d), y, cz + tz * s + dz * (o + d)];
  const flip = dir === 's' || dir === 'e';
  const q = (k: K, s0: number, s1: number, ya: number, yb: number, d = 0) => {
    if (flip) g.quad(k, P(s1, ya, d), P(s0, ya, d), P(s0, yb, d), P(s1, yb, d));
    else g.quad(k, P(s0, ya, d), P(s1, ya, d), P(s1, yb, d), P(s0, yb, d));
  };
  // lapis ≥ 0.014 u (dulu bingkai 0.016 & ceruk 0.018 dari muka: jarak 0.002 → z-fighting dari 30–65 u, QA 2026-12-02)
  g.color(COL.andLight); q('stone', -w / 2 - 0.35, w / 2 + 0.35, y0, y0 + h + 0.35, 0.002);    // bingkai (0.016 dari muka)
  g.color(COL.dark); q('paint', -w / 2, w / 2, y0, y0 + h, 0.016);                                  // ceruk gelap (0.030)
  g.color(COL.andDark); q('relief', -w / 2 - 0.5, w / 2 + 0.5, y0 + h + 0.35, y0 + h + 1.25, 0.006);   // kepala kala (0.020)
}

// ───────────────────────── emiter per gaya
type Emit = (g: Geo, b: Box) => void;
/** Balok dari ColBox (bentuk bersama collider). */
function boxOf(g: Geo, k: K, c: ColBox, o?: Parameters<Geo['box']>[7]) { g.box(k, c.min[0], c.min[1], c.min[2], c.max[0], c.max[1], c.max[2], o); }
/** Prisma tegak dari PrismDef (bentuk bersama collider). */
function prismOf(g: Geo, k: K, p: PrismDef, o: { smooth?: boolean; top?: boolean; bottom?: boolean; uvScale?: number; vScale?: number } = {}) {
  g.prismY(k, p.cx, p.cz, p.r0, p.y0, p.y1, p.n, { ...o, phase: p.phase ?? 0, rTop: p.r1 });
}
/** Quad yang PASTI menghadap `out` (urutan titik dibalik bila perlu) — muka terbalik = di-cull dari sisi yang terlihat = tembus pandang. */
export function quadOut(g: Geo, k: K, p0: V3, p1: V3, p2: V3, p3: V3, out: V3, uv?: number[]) {
  const ax = p1[0] - p0[0], ay = p1[1] - p0[1], az = p1[2] - p0[2], bx = p3[0] - p0[0], by = p3[1] - p0[1], bz = p3[2] - p0[2];
  if ((ay * bz - az * by) * out[0] + (az * bx - ax * bz) * out[1] + (ax * by - ay * bx) * out[2] >= 0) { g.quad(k, p0, p1, p2, p3, uv); return; }
  const u = uv ?? [0, 0, 1, 0, 1, 1, 0, 1];
  g.quad(k, p0, p3, p2, p1, [u[0], u[1], u[6], u[7], u[4], u[5], u[2], u[3]]);
}
/** Segitiga yang PASTI menghadap `out`. */
export function triOut(g: Geo, k: K, a: V3, b: V3, c: V3, out: V3) {
  const n0 = (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]), n1 = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]);
  const n2 = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  if (n0 * out[0] + n1 * out[1] + n2 * out[2] >= 0) g.tri(k, a, b, c); else g.tri(k, a, c, b);
}
const EMIT: Partial<Record<string, Emit>> = {};

/** Candi Induk, candi perwara, cetiya: tingkat andesit. Kaki = lis + panel relief; tubuh = pintu semu + pilaster; atap = cornice +
 *  ratna di sudut; puncak (tingkat paling kecil, ≤ 1.5 u) = ratna. */
function templeTier(g: Geo, b: Box, color: number) {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max, w = x1 - x0, d = z1 - z0, h = y1 - y0;
  const n = Number(b.id.split('_').pop());
  g.color(color);
  if (w <= 1.5 && d <= 1.5) { ratna(g, 'stone', (x0 + x1) / 2, y0, (z0 + z1) / 2, Math.min(w, d), h); return; }
  if (n === 1) {                                                   // kaki: kaki, pita tengah masuk, lis = collider (layout.templeParts)
    const [kaki, pita, lis] = templeParts(b)!.boxes;
    boxOf(g, 'stone', kaki, { sub: 2 });
    g.color(COL.andDark); boxOf(g, 'stone', pita);
    g.color(color); boxOf(g, 'stone', lis);
    if (h >= 2) reliefPanels(g, x0 + 0.12, x1 - 0.12, z0 + 0.12, z1 - 0.12, y0 + 0.6, y1 - 0.7, 0.6);
    return;
  }
  const body = h >= 2.6 && n === 2;
  g.box('stone', x0, y0, z0, x1, y1 - 0.3, z1, { sub: 2 });
  g.color(COL.andLight); band(g, 'stone', x0 - 0, x1, z0, z1, y1 - 0.3, y1);
  if (body) {
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, dw = Math.min(2.2, w * 0.32), dh = Math.min(3.0, h * 0.62);
    if (!b.id.startsWith('BS_')) falseDoor(g, cx, z0, 's', y0 + 0.2, dw, dh);
    falseDoor(g, cx, z1, 'n', y0 + 0.2, dw, dh);
    if (!b.id.startsWith('W_SHRINE')) falseDoor(g, x0, cz, 'w', y0 + 0.2, dw, dh);
    falseDoor(g, x1, cz, 'e', y0 + 0.2, dw, dh);
  } else if (w > 2.5) {                                           // atap: ratna kecil di sudut (di dalam tapak)
    g.color(COL.and);
    const r = Math.min(0.5, w * 0.1), hh = Math.min(0.9, h * 0.5);
    for (const [x, z] of [[x0 + r, z0 + r], [x1 - r, z0 + r], [x0 + r, z1 - r], [x1 - r, z1 - r]] as const)
      ratna(g, 'stone', x, y1 - hh - 0.3, z, r * 2, hh);
  }
}
EMIT.a_temple = (g, b) => templeTier(g, b, COL.and);
EMIT.a_shrine = (g, b) => templeTier(g, b, b.id.startsWith('W_') ? COL.andMoss : COL.andWarm);

/** Menara candi bentar (bata merah Majapahit): tingkat menyempit, lis andesit di tiap peralihan, bidang dalam rata. */
function bentarTier(g: Geo, b: Box) {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max, n = Number(b.id.split('_').pop() ?? '1');
  g.color(COL.brick);
  g.box('brick', x0, y0, z0, x1, y1 - 0.35, z1, { sub: 3 });
  g.color(COL.andLight); g.box('stone', x0, y1 - 0.35, z0, x1, y1, z1);
  if (n === 1 || isNaN(n)) { g.color(COL.andDark); g.box('stone', x0, y0, z0, x1, y0 + 0.5, z1); }
}
EMIT.a_tower = bentarTier;
EMIT.a_bentar = (g, b) => {
  const [x0, y0, z0] = b.min, [x1, , z1] = b.max, [lo, mid, top] = bentarParts(b);      // tingkat = collider
  g.color(COL.andDark); g.box('stone', x0, y0, z0, x1, y0 + 0.6, z1);
  g.color(COL.brick); g.box('brick', x0, y0 + 0.6, z0, x1, 7, z1, { sub: 3 });
  g.color(COL.andLight); g.box('stone', x0, 7, z0, x1, lo.max[1], z1);
  g.color(COL.brick); g.box('brick', mid.min[0], mid.min[1], z0, mid.max[0], 10.4, z1);
  g.color(COL.andLight); g.box('stone', mid.min[0], 10.4, z0, mid.max[0], mid.max[1], z1);
  g.color(COL.brick); boxOf(g, 'brick', top);
};

/** Tembok: bata (kompleks candi, gapura), plester + lis genteng (wihara & spawn Biru), pagar papan jati (dermaga). */
EMIT.a_wall = (g, b) => {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max, id = b.id;
  if (id.startsWith('MON_') || id.startsWith('BS_')) {             // wihara: plester putih di kaki andesit, lis genteng
    g.color(COL.andDark); g.box('stone', x0, y0, z0, x1, y0 + 1.2, z1, { sub: 4 });
    const cap = wallCap(b);                                          // = collider prisma pelana
    g.color(COL.plaster); g.box('plaster', x0, y0 + 1.2, z0, x1, y1 - cap, z1, { sub: 3, skip: { py: true } });
    g.color(COL.tile); roofCap(g, x0, x1, z0, z1, y1 - cap, y1);
    if (id.startsWith('MON_') && (y1 - y0) >= 9 && (x1 - x0) * (z1 - z0) > 60) windows(g, b);
    return;
  }
  if (id.startsWith('RS_')) {                                      // dermaga: kaki batu + papan jati tegak + atap kecil
    g.color(COL.andDark); g.box('stone', x0, y0, z0, x1, y0 + 0.7, z1, { sub: 4 });
    const cap = wallCap(b);                                          // = collider prisma pelana
    g.color(COL.woodGray); g.box('wood', x0, y0 + 0.7, z0, x1, y1 - cap, z1, { sub: 3, grain: 1, skip: { py: true } });
    g.color(COL.teakDark); for (let x = x0 + 2; x < x1 - 0.5; x += 4) g.box('wood', x - 0.15, y0 + 0.7, z0 - 0.0, x + 0.15, y1 - cap, z1, { grain: 1 });
    for (let z = z0 + 2; z < z1 - 0.5; z += 4) g.box('wood', x0, y0 + 0.7, z - 0.15, x1, y1 - cap, z + 0.15, { grain: 1 });
    g.color(COL.tile); roofCap(g, x0, x1, z0, z1, y1 - cap, y1);
    return;
  }
  // kompleks candi / gapura: bata merah, kaki & lis andesit, panel relief setiap ±8 u, pilaster
  g.color(COL.andDark); g.box('stone', x0, y0, z0, x1, y0 + 1.0, z1, { sub: 4 });
  g.color(COL.brick); g.box('brick', x0, y0 + 1.0, z0, x1, y1 - 0.6, z1, { sub: 3, skip: { py: true } });
  g.color(COL.andLight); g.box('stone', x0, y1 - 0.6, z0, x1, y1, z1, { sub: 4 });
  const long = Math.max(x1 - x0, z1 - z0);
  if (long >= 12 && y1 - y0 >= 8) {
    const alongZ = z1 - z0 > x1 - x0, n = Math.floor(long / 8);
    for (let i = 0; i < n; i++) {
      const s0 = (alongZ ? z0 : x0) + (long - n * 8) / 2 + i * 8 + 1.2, s1 = s0 + 5.6;
      if (alongZ) reliefPanels(g, x0, x1, s0, s1, y0 + 3.2, y0 + 4.4, 0, 'we');
      else reliefPanels(g, s0, s1, z0, z1, y0 + 3.2, y0 + 4.4, 0, 'ns');
    }
  }
};

/** Lis atap genteng di puncak tembok: lereng dua sisi dari tepi (y0) ke bubungan tengah (y1) — di dalam tapak tembok. */
function roofCap(g: Geo, x0: number, x1: number, z0: number, z1: number, y0: number, y1: number) {
  // semua muka lewat quadOut/triOut — dulu KEENAMNYA berurutan titik terbalik: dari tanah puncak tembok tembus ke langit
  const alongZ = z1 - z0 >= x1 - x0;
  if (alongZ) {
    const cx = (x0 + x1) / 2;
    quadOut(g, 'tile', [x0, y0, z1], [x0, y0, z0], [cx, y1, z0], [cx, y1, z1], [-1, 1, 0]);
    quadOut(g, 'tile', [x1, y0, z0], [x1, y0, z1], [cx, y1, z1], [cx, y1, z0], [1, 1, 0]);
    triOut(g, 'tile', [x0, y0, z0], [x1, y0, z0], [cx, y1, z0], [0, 0, -1]);
    triOut(g, 'tile', [x1, y0, z1], [x0, y0, z1], [cx, y1, z1], [0, 0, 1]);
  } else {
    const cz = (z0 + z1) / 2;
    quadOut(g, 'tile', [x0, y0, z0], [x1, y0, z0], [x1, y1, cz], [x0, y1, cz], [0, 1, -1]);
    quadOut(g, 'tile', [x1, y0, z1], [x0, y0, z1], [x0, y1, cz], [x1, y1, cz], [0, 1, 1]);
    triOut(g, 'tile', [x0, y0, z1], [x0, y0, z0], [x0, y1, cz], [-1, 0, 0]);
    triOut(g, 'tile', [x1, y0, z0], [x1, y0, z1], [x1, y1, cz], [1, 0, 0]);
  }
}

/** Jendela berkisi kayu di muka panjang tembok wihara (ceruk gelap + kisi). */
function windows(g: Geo, b: Box) {
  const [x0, , z0] = b.min, [x1, , z1] = b.max, alongZ = z1 - z0 > x1 - x0, L = alongZ ? z1 - z0 : x1 - x0;
  const o = 0.016;
  for (let s = 3; s < L - 2; s += 5) {
    const a = (alongZ ? z0 : x0) + s, c = a + 1.6, ya = 4.2, yb = 6.4;
    for (const side of [0, 1]) {
      if (alongZ) {
        const x = side ? x1 + o : x0 - o;
        g.color(COL.dark);
        if (side) g.quad('paint', [x, ya, c], [x, ya, a], [x, yb, a], [x, yb, c]); else g.quad('paint', [x, ya, a], [x, ya, c], [x, yb, c], [x, yb, a]);
        g.color(COL.teakDark);
        for (let t = a + 0.3; t < c; t += 0.4) g.box('wood', x - 0.04, ya, t - 0.05, x + 0.04, yb, t + 0.05, { grain: 1 });
      } else {
        const z = side ? z1 + o : z0 - o;
        g.color(COL.dark);
        if (side) g.quad('paint', [a, ya, z], [c, ya, z], [c, yb, z], [a, yb, z]); else g.quad('paint', [c, ya, z], [a, ya, z], [a, yb, z], [c, yb, z]);
        g.color(COL.teakDark);
        for (let t = a + 0.3; t < c; t += 0.4) g.box('wood', t - 0.05, ya, z - 0.04, t + 0.05, yb, z + 0.04, { grain: 1 });
      }
    }
  }
}

/** Ambang gerbang (bata/andesit) dengan kepala kala di kedua muka. */
EMIT.a_lintel = (g, b) => {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max;
  const mon = b.id.startsWith('MON_');
  g.color(mon ? COL.plaster : COL.brick);
  g.box(mon ? 'plaster' : 'brick', x0, y0 + 0.4, z0, x1, y1 - 0.6, z1);
  g.color(COL.andLight); g.box('stone', x0, y0, z0, x1, y0 + 0.4, z1); g.box('stone', x0, y1 - 0.6, z0, x1, y1, z1);
  const alongZ = z1 - z0 > x1 - x0, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  if (alongZ) { reliefPanels(g, x0, x1, cz - 1.2, cz + 1.2, y0 + 0.7, y0 + 2.1, 0, 'we'); }
  else reliefPanels(g, cx - 1.2, cx + 1.2, z0, z1, y0 + 0.7, y0 + 2.1, 0, 'ns');
};

/** Rumah desa (tembok 6): kaki andesit, dinding papan jati berpanel (gebyok) di sisi pasar/jalur, pintu & jendela. Atap = hull. */
EMIT.a_house = (g, b) => {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max;
  g.color(COL.andDark); g.box('stone', x0, y0, z0, x1, y0 + 0.8, z1, { sub: 4 });
  g.color(COL.plasterDirt); g.box('plaster', x0, y0 + 0.8, z0, x1, y1, z1, { sub: 3, skip: { py: true } });
  g.color(COL.teakDark); g.box('wood', x0 - 0.0, y1 - 0.35, z0, x1, y1, z1);
  // panel kayu, pintu & jendela di kedua muka panjang (X tetap)
  const o = 0.015;
  for (const side of [0, 1]) {
    const x = side ? x1 + o : x0 - o;
    for (let z = z0 + 1.5; z < z1 - 1.5; z += 6) {
      const door = Math.floor((z - z0) / 6) % 2 === 0;
      g.color(COL.teak);
      const za = z, zb = z + (door ? 2.2 : 2.6), ya = door ? y0 + 0.8 : 2.4, yb = door ? 4.4 : 4.4;
      if (side) g.quad('wood', [x, ya, zb], [x, ya, za], [x, yb, za], [x, yb, zb]); else g.quad('wood', [x, ya, za], [x, ya, zb], [x, yb, zb], [x, yb, za]);
      g.color(COL.teakDark);
      g.box('wood', x - 0.06, ya - 0.12, za - 0.12, x + 0.06, yb + 0.12, za);
      g.box('wood', x - 0.06, ya - 0.12, zb, x + 0.06, yb + 0.12, zb + 0.12);
      g.box('wood', x - 0.06, yb, za - 0.12, x + 0.06, yb + 0.14, zb + 0.12);
      if (!door) for (let t = za + 0.4; t < zb; t += 0.45) g.box('wood', x - 0.05, ya, t - 0.04, x + 0.05, yb, t + 0.04, { grain: 1 });
    }
  }
};

/** Teras stupa: sisi andesit (kaki, pita relief, cornice), puncak berlantai batu besar. */
EMIT.a_terrace = (g, b) => {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max;
  g.color(COL.andDark); g.box('stone', x0, y0, z0, x1, y0 + 0.5, z1, { sub: 3, skip: { py: true } });
  g.color(COL.and); g.box('stone', x0, y0 + 0.5, z0, x1, y1 - 0.4, z1, { sub: 3, skip: { py: true, ny: true } });
  g.color(COL.andLight); g.box('stone', x0, y1 - 0.4, z0, x1, y1, z1, { sub: 3, skip: { py: true, ny: true } });
  g.color(COL.and); g.box('paving', x0, y1 - 0.01, z0, x1, y1, z1, { skip: { ny: true, px: true, nx: true, pz: true, nz: true }, sub: 4 });
  reliefPanels(g, x0, x1, z0, z1, y0 + 0.9, y0 + 2.1, 0.8);
};

/** Pagar batu teras (1.2): dinding rendah berelief + lis atas bergerigi kecil (di dalam tapak). */
EMIT.a_balus = (g, b) => {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max, [kaki, badan, lis] = balusParts(b);   // = collider
  g.color(COL.andDark); boxOf(g, 'stone', kaki);
  g.color(COL.and); boxOf(g, 'stone', badan, { skip: { ny: true } });
  g.color(COL.andLight); boxOf(g, 'stone', lis);
  const alongZ = z1 - z0 > x1 - x0;
  if (alongZ) reliefPanels(g, x0 + 0.06, x1 - 0.06, z0, z1, y0 + 0.3, y1 - 0.35, 0.3, 'we');
  else reliefPanels(g, x0, x1, z0 + 0.06, z1 - 0.06, y0 + 0.3, y1 - 0.35, 0.3, 'ns');
};

/** Panggung pendopo: kaki andesit berlis, lantai papan jati. */
EMIT.a_plinth = (g, b) => {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max;
  g.color(COL.andDark); g.box('stone', x0, y0, z0, x1, y0 + 0.3, z1, { sub: 3, skip: { py: true } });
  g.color(COL.and); g.box('stone', x0, y0 + 0.3, z0, x1, y1 - 0.25, z1, { sub: 3, skip: { py: true, ny: true } });
  g.color(COL.andLight); g.box('stone', x0, y1 - 0.25, z0, x1, y1 - 0.02, z1, { skip: { py: true, ny: true } });
  g.color(COL.teak); g.box('wood', x0, y1 - 0.02, z0, x1, y1, z1, { grain: 0, sub: 4, skip: { ny: true } });
};

/** Tiang jati di atas umpak batu, sunduk (kepala) berukir. */
EMIT.a_column = (g, b) => {
  const P = columnParts(b);                                           // = collider (umpak, alas, tiang, sunduk)
  g.color(COL.andDark); boxOf(g, 'stone', P.base);
  g.color(COL.and); prismOf(g, 'stone', P.plinth);
  g.color(COL.teak); prismOf(g, 'wood', P.shaft, { smooth: true, uvScale: 1, vScale: 1 });
  g.color(COL.teakDark); boxOf(g, 'wood', P.cap);
  g.color(COL.gold); prismOf(g, 'gold', P.ring, { smooth: true });
};

/** Pelat langit-langit pendopo / balai genta: plafon tumpang sari berundak (kayu) di bawah, lis tepi. */
EMIT.a_roof = (g, b) => {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max;
  g.color(COL.teakDark); g.box('wood', x0, y0, z0, x1, y1, z1, { sub: 4 });
  g.color(COL.teak);
  for (let i = 1; i <= 3; i++) {                                   // bingkai berundak di sisi bawah (sedikit di bawah pelat)
    const ins = i * 1.6, yy = y0 - 0.01 * i;
    if (x1 - x0 - ins * 2 < 1 || z1 - z0 - ins * 2 < 1) break;
    g.quad('wood', [x0 + ins, yy, z0 + ins], [x1 - ins, yy, z0 + ins], [x1 - ins, yy, z1 - ins], [x0 + ins, yy, z1 - ins]);
  }
  g.color(COL.gold); g.box('gold', x0, y0 + 0.35, z0 - 0.0, x1, y0 + 0.5, z1);
};

/** Lapak pasar: meja jati berkaki + dagangan (buah, kain, keranjang) + kanopi kain di tiang bambu (di atas kepala, tanpa collider). */
EMIT.a_stall = (g, b) => {
  const [x0, , z0] = b.min, [x1, y1, z1] = b.max, P = stallParts(b);    // meja, baki & tumpukan dagangan = collider per benda
  g.color(COL.teak); boxOf(g, 'wood', P.top, { grain: 0 });
  g.color(COL.teakDark); boxOf(g, 'wood', P.body, { grain: 1 });
  for (const c of P.cells) {
    g.color(0xc8a464); boxOf(g, 'weave', c.tray);
    if (c.good) { g.color(c.color); boxOf(g, 'paint', c.good); }
  }
  // kanopi kain + tiang bambu (di atas kepala, tanpa collider)
  const cloth = [0xc9473a, 0x2f6fae, 0xe0a33c, 0x3f8f5a][P.clothIdx];
  g.color(COL.bamboo);
  for (const [x, z] of [[x0 + 0.1, z0 + 0.1], [x1 - 0.1, z0 + 0.1], [x0 + 0.1, z1 - 0.1], [x1 - 0.1, z1 - 0.1]] as const)
    g.prismY('wood', x, z, 0.07, y1, 5.4, 6);
  g.color(cloth);
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, alongX = x1 - x0 >= z1 - z0;
  if (alongX) {
    g.quad('weave', [x0 - 0.3, 5.2, z0 - 0.4], [x1 + 0.3, 5.2, z0 - 0.4], [x1 + 0.3, 5.75, cz], [x0 - 0.3, 5.75, cz]);
    g.quad('weave', [x1 + 0.3, 5.2, z1 + 0.4], [x0 - 0.3, 5.2, z1 + 0.4], [x0 - 0.3, 5.75, cz], [x1 + 0.3, 5.75, cz]);
    g.quad('weave', [x0 - 0.3, 5.75, cz], [x1 + 0.3, 5.75, cz], [x1 + 0.3, 5.2, z0 - 0.4], [x0 - 0.3, 5.2, z0 - 0.4]);
    g.quad('weave', [x1 + 0.3, 5.75, cz], [x0 - 0.3, 5.75, cz], [x0 - 0.3, 5.2, z1 + 0.4], [x1 + 0.3, 5.2, z1 + 0.4]);
  } else {
    g.quad('weave', [x0 - 0.4, 5.2, z1 + 0.3], [x0 - 0.4, 5.2, z0 - 0.3], [cx, 5.75, z0 - 0.3], [cx, 5.75, z1 + 0.3]);
    g.quad('weave', [x1 + 0.4, 5.2, z0 - 0.3], [x1 + 0.4, 5.2, z1 + 0.3], [cx, 5.75, z1 + 0.3], [cx, 5.75, z0 - 0.3]);
  }
};

/** Tumpukan peti kayu: 2 × 2 × 2 peti berbingkai (memenuhi tapak). */
EMIT.a_crate = (g, b) => {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max, nx = Math.max(1, Math.round((x1 - x0) / 1.5)), nz = Math.max(1, Math.round((z1 - z0) / 1.5));
  const ny = Math.max(1, Math.round((y1 - y0) / 2)), sx = (x1 - x0) / nx, sy = (y1 - y0) / ny, sz = (z1 - z0) / nz;
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) for (let k = 0; k < nz; k++) {
    const a = x0 + i * sx, c = y0 + j * sy, e = z0 + k * sz, t = ((i * 7 + j * 3 + k * 5) % 4) / 10;
    // badan tanpa muka atas & bawah: bingkai atas/bawah berupa pelat penuh yang menutupinya (dulu sebidang → z-fighting di tutup peti)
    g.color(COL.teak, 0.85 + t); g.box('wood', a + 0.04, c, e + 0.04, a + sx - 0.04, c + sy - 0.02, e + sz - 0.04, { grain: 0, skip: { py: true, ny: true } });
    g.color(COL.teakDark, 0.9 + t);
    const f = 0.12;
    g.box('wood', a, c, e, a + sx, c + f, e + sz); g.box('wood', a, c + sy - f - 0.02, e, a + sx, c + sy - 0.02, e + sz);
    // tiang sudut DI ANTARA bingkai bawah & atas (dulu sepanjang peti → muka luarnya menumpuk sebidang dengan bingkai, serat beda: z-fighting)
    for (const [px, pz] of [[a, e], [a + sx - f, e], [a, e + sz - f], [a + sx - f, e + sz - f]] as const) g.box('wood', px, c + f, pz, px + f, c + sy - f - 0.02, pz + f, { grain: 1, skip: { py: true, ny: true } });
  }
};

/** Besek (wadah anyaman bambu persegi) bertumpuk memenuhi tapak. */
EMIT.a_basket = (g, b) => {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max, ny = Math.round((y1 - y0) / 0.6);
  for (let j = 0; j < ny; j++) {
    const y = y0 + j * (y1 - y0) / ny, yy = y + (y1 - y0) / ny, ins = (j % 2) * 0.06;
    g.color(COL.bamboo, 0.88 + (j % 3) * 0.06); g.box('weave', x0 + ins, y, z0 + ins, x1 - ins, yy - 0.04, z1 - ins);
    g.color(0x9c7a44); g.box('weave', x0 + ins, yy - 0.04, z0 + ins, x1 - ins, yy, z1 - ins);
  }
};

/** Gerobak kayu: bak papan sampai tanah (collider penuh), 2 roda besar di sisi, kayu penarik. */
EMIT.a_cart = (g, b) => {
  const P = cartParts(b);                                             // bak, papan atas, 2 roda = collider
  g.color(COL.teakDark); boxOf(g, 'wood', P.body, { grain: 0 });
  g.color(COL.teak); boxOf(g, 'wood', P.top, { grain: 0 });
  // roda (cakram tebal, sumbu Z) di kedua sisi: tapak roda + muka luar & dalam (orientasi dijamin quadOut/triOut)
  for (const wh of P.wheels) {
    g.color(COL.teakDark);
    const R = (a: number, z: number): V3 => [wh.cx + Math.cos(a) * wh.r, wh.cy + Math.sin(a) * wh.r, z];
    for (let i = 0; i < wh.n; i++) {
      const a0 = (i / wh.n) * Math.PI * 2, a1 = ((i + 1) / wh.n) * Math.PI * 2, am = (a0 + a1) / 2;
      quadOut(g, 'wood', R(a0, wh.za), R(a1, wh.za), R(a1, wh.zb), R(a0, wh.zb), [Math.cos(am), Math.sin(am), 0]);
      for (const [z, sg] of [[wh.za, -1], [wh.zb, 1]] as const) triOut(g, 'wood', [wh.cx, wh.cy, z], R(a0, z), R(a1, z), [0, 0, sg]);
    }
  }
};

/** Lentera batu: alas, tiang, rumah lampu berjendela (api menyala), atap kecil. */
EMIT.a_lantern = (g, b) => {
  const P = lanternParts(b);                                          // tiap bagian = collider
  g.color(COL.andDark); boxOf(g, 'stone', P.base);
  g.color(COL.and); boxOf(g, 'stone', P.shaft);
  g.color(COL.andLight); boxOf(g, 'stone', P.ledge);
  g.color(COL.and); for (const q of P.posts) boxOf(g, 'stone', q);        // rumah lampu: 4 tiang sudut + api
  g.color(COL.flame, 1.6); boxOf(g, 'glow', P.flame);
  g.color(COL.andLight); boxOf(g, 'stone', P.slab);
  g.color(COL.and); prismOf(g, 'stone', P.roof);
};

/** Arca: dwarapala (penjaga berlutut, gada, mata melotot) di gapura; Buddha duduk di atas teratai di taman B. */
EMIT.a_statue = (g, b) => {
  const [, y0] = b.min, P = statueParts(b), { cx, cz, w } = P;          // tiap bagian = collider
  g.color(COL.andDark); boxOf(g, 'stone', P.base);
  g.color(COL.andMoss);
  if (P.buddha) {                                                     // Buddha bersila
    const B = P.buddha;
    prismOf(g, 'stone', B.lotus, { smooth: true });
    g.color(COL.and);
    boxOf(g, 'stone', B.lap);                                         // pangkuan
    boxOf(g, 'stone', B.body);                                        // badan
    prismOf(g, 'stone', B.head, { smooth: true });                    // kepala
    prismOf(g, 'stone', B.ush);                                       // ushnisha
    return;
  }
  // dwarapala: menghadap ke luar gapura (Utara, +Z)
  const D = P.dvara!;
  boxOf(g, 'stone', D.legs);                                          // lutut/kaki
  g.color(COL.and);
  boxOf(g, 'stone', D.body);                                          // badan gemuk
  boxOf(g, 'stone', D.head);                                          // kepala besar
  g.color(COL.andLight);
  boxOf(g, 'stone', D.crown);                                         // mahkota rambut ikal
  g.color(COL.dark);
  for (const s of [-1, 1]) g.boxC('paint', cx + s * w * 0.1, y0 + 3.45, cz + w * 0.245, 0.22, 0.2, 0.02);   // mata melotot
  g.color(COL.andDark);
  boxOf(g, 'stone', D.club);                                          // gada
};

/** Bibir kolam: lis batu berpuncak membulat. */
EMIT.a_pond = (g, b) => {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max;
  g.color(COL.andDark); g.box('stone', x0, y0, z0, x1, y1 - 0.08, z1);
  g.color(COL.andLight); g.box('stone', x0, y1 - 0.08, z0, x1, y1, z1);
};

/** Sumur batu segi-8 + rangka kayu & kerekan (di atas collider 1.2). */
EMIT.a_well = (g, b) => {
  const P = wellParts(b), { cx, cz, r, rIn, y0, y1, water, phase } = P;   // dinding, bibir, muka air, tiang = collider
  g.color(COL.andDark); g.prismY('stone', cx, cz, r, y0, y1 - 0.15, 8, { phase, top: false });
  g.color(COL.andLight); g.prismY('stone', cx, cz, r, y1 - 0.15, y1, 8, { phase, top: false });
  g.disc('stone', cx, y1, cz, r, 8, 1, phase, 1, rIn);                // bibir atas (cincin) — dulu tidak ada: celah tembus pandang
  g.color(COL.andDark); g.prismY('stone', cx, cz, rIn, water, y1, 8, { phase, top: false, inward: true });   // dinding dalam bibir
  g.color(0x2e4446); g.disc('paint', cx, water, cz, rIn, 8, 1, phase); // muka air gelap
  g.color(COL.teakDark);
  for (const q of P.posts) boxOf(g, 'wood', q, { grain: 1 });
  boxOf(g, 'wood', P.bar);
  g.color(COL.teak); g.prismY('wood', cx, cz, 0.18, 2.2, 2.7, 8);
};

/** Altar persembahan pendopo: meja batu + sesaji (keranjang bunga) + lilin menyala. */
EMIT.a_altar = (g, b) => {
  const [, , z0] = b.min, [, y1] = b.max, P = altarParts(b), { cx } = P;  // kaki, badan, papan, keranjang, bunga = collider
  g.color(COL.andDark); boxOf(g, 'stone', P.base);
  g.color(COL.and); boxOf(g, 'stone', P.body);
  g.color(COL.andLight); boxOf(g, 'stone', P.slab);
  g.color(0xc8a464); boxOf(g, 'weave', P.basket);
  for (const f of P.flowers) { g.color(f.color); boxOf(g, 'paint', f.box); }
  for (const s of [-1, 1]) {
    g.color(0xf2ead6); g.prismY('paint', cx + s * 0.75, z0 + 0.35, 0.05, y1 - 0.3, y1 - 0.1, 6);
    g.color(COL.flame, 1.8); g.boxC('glow', cx + s * 0.75, y1 - 0.05, z0 + 0.35, 0.05, 0.1, 0.05);
  }
};

/** Genta perunggu di rangka jati (balai genta). */
EMIT.a_bell = (g, b) => {
  const P = bellParts(b), { cx, cz } = P;                             // rangka, balok, genta (lathe = hull), batang = collider
  for (let i = 0; i < 2; i++) {
    g.color(COL.teakDark); boxOf(g, 'wood', P.posts[i], { grain: 1 });
    g.color(COL.andDark); boxOf(g, 'stone', P.feet[i]);
  }
  g.color(COL.teakDark); boxOf(g, 'wood', P.beam);
  g.color(COL.gold); boxOf(g, 'gold', P.trim);
  g.color(COL.bronze); lathe(g, 'bronze', cx, cz, P.prof, P.seg, true);
  g.color(COL.bronze, 0.45); g.disc('bronze', cx, P.prof[0][0], cz, P.prof[0][1], P.seg, -1);   // mulut genta (dulu terbuka dari bawah)
  g.color(COL.bronze, 0.6); boxOf(g, 'bronze', P.rod);
};

/** Pilar batu rebah (berukir) sepanjang Z + kepala pilar patah. */
EMIT.a_pillar = (g, b) => {
  const P = pillarParts(b);                                           // silinder segi-10 + kepala patah = collider
  g.color(COL.andMoss);
  g.push(rotX90(P.cx, P.cy, P.zc));
  g.prismY('stone', 0, 0, P.r, P.za - P.zc, P.zb - P.zc, P.n, { smooth: true, bottom: true });
  g.pop();
  g.color(COL.and); boxOf(g, 'stone', P.head);
};

/** Transform: sumbu Y lokal → sumbu Z dunia, pusat (x, y, z). */
function rotX90(x: number, y: number, z: number) { return new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(x, y, z); }

/** Bak tanaman batu + perdu kamboja kecil di atasnya (daun di atas collider). */
EMIT.a_planter = (g, b) => {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max, r = 0.25;
  g.color(COL.andDark); g.box('stone', x0, y0, z0, x1, y1 - 0.3, z1);
  // bibir batu = cincin 4 balok & tanah 0.03 di bawah bibir (dulu bibir balok penuh + tanah dengan muka atas sebidang → z-fighting
  // batu ↔ tanah di puncak pot zona B, QA 2026-12-02)
  g.color(COL.andLight);
  g.box('stone', x0, y1 - 0.3, z0, x1, y1, z0 + r); g.box('stone', x0, y1 - 0.3, z1 - r, x1, y1, z1);
  g.box('stone', x0, y1 - 0.3, z0 + r, x0 + r, y1, z1 - r); g.box('stone', x1 - r, y1 - 0.3, z0 + r, x1, y1, z1 - r);
  g.color(0x4a3a2a); g.box('paint', x0 + r, y1 - 0.3, z0 + r, x1 - r, y1 - 0.03, z1 - r, { skip: { ny: true } });
};

/** Aling-aling: batu berelief (wihara) / sekat anyaman bambu berbingkai jati (dermaga). */
EMIT.a_aling = (g, b) => {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max, alongZ = z1 - z0 > x1 - x0;
  if (b.id.startsWith('RS_')) {
    g.color(COL.andDark); g.box('stone', x0, y0, z0, x1, y0 + 0.4, z1);
    g.color(COL.bamboo); g.box('weave', x0 + 0.08, y0 + 0.4, z0 + 0.08, x1 - 0.08, y1 - 0.3, z1 - 0.08, { sub: 2 });
    g.color(COL.teakDark); g.box('wood', x0, y1 - 0.3, z0, x1, y1, z1);
    const L = alongZ ? z1 - z0 : x1 - x0;
    for (let s = 0; s <= L + 0.01; s += L / Math.max(1, Math.round(L / 3))) {
      if (alongZ) g.box('wood', x0, y0 + 0.4, Math.min(z1 - 0.2, z0 + s), x1, y1 - 0.3, Math.min(z1, z0 + s + 0.2), { grain: 1 });
      else g.box('wood', Math.min(x1 - 0.2, x0 + s), y0 + 0.4, z0, Math.min(x1, x0 + s + 0.2), y1 - 0.3, z1, { grain: 1 });
    }
    return;
  }
  g.color(COL.andDark); g.box('stone', x0, y0, z0, x1, y0 + 0.6, z1);
  g.color(COL.and); g.box('stone', x0, y0 + 0.6, z0, x1, y1 - 0.5, z1, { sub: 3 });
  g.color(COL.andLight); g.box('stone', x0, y1 - 0.5, z0, x1, y1, z1);
  if (alongZ) reliefPanels(g, x0, x1, z0, z1, y0 + 1.2, y1 - 1.0, 0.6, 'we');
  else reliefPanels(g, x0, x1, z0, z1, y0 + 1.2, y1 - 1.0, 0.6, 'ns');
};

/** Tungku dupa perunggu di atas umpak batu (asap: partikel di build.ts). */
EMIT.a_urn = (g, b) => {
  const P = urnParts(b), { cx, cz, w } = P;                           // umpak + bejana (lathe = hull) = collider
  g.color(COL.andDark); boxOf(g, 'stone', P.base);
  g.color(COL.bronze);
  lathe(g, 'bronze', cx, cz, P.prof, P.seg, true);
  g.color(0x5a4a3a); g.disc('paint', cx, 2.18, cz, w * 0.3, 12, 1);
  g.color(0xff8040, 1.4); g.boxC('glow', cx, 2.22, cz, 0.3, 0.06, 0.3);
};

// ───────────────────────── lathe & hull
/** Permukaan putar (genta, umpak bulat): profil [y, r] dari bawah ke atas, `seg` segi, normal halus; cap = tutup atas. */
export function lathe(g: Geo, k: K, cx: number, cz: number, prof: readonly (readonly [number, number])[], seg: number, cap = false, uvU = 1) {
  const n = prof.length;
  g.grid(k, seg, n - 1, (s, t) => {
    const a = s * Math.PI * 2, f = t * (n - 1), i = Math.min(n - 2, Math.floor(f)), u = f - i;
    const y = prof[i][0] + (prof[i + 1][0] - prof[i][0]) * u, r = prof[i][1] + (prof[i + 1][1] - prof[i][1]) * u;
    return [cx + Math.cos(a) * r, y, cz + Math.sin(a) * r];
  }, (s, t) => [s * uvU, t], undefined, true);
  if (cap) g.disc(k, cx, prof[n - 1][0], cz, prof[n - 1][1], seg, 1);
}

/** Genta stupa (profil = collider hull, segi BELL_SEG): induk andesit polos + sabuk; kecil = kisi wajik. */
function bell(g: Geo, cx: number, cz: number, prof: BellProfile, small: boolean) {
  g.color(small ? COL.andLight : COL.and);
  // fase segi sama dengan bellPts (sudut 0 di +X) → permukaan visual = collider
  lathe(g, small ? 'lattice' : 'stone', cx, cz, prof, BELL_SEG, true, small ? 8 : 6);
  if (!small) { g.color(COL.andLight); g.prismY('stone', cx, cz, prof[1][1] + 0.01, prof[1][0] - 0.18, prof[1][0] + 0.12, BELL_SEG, { smooth: true }); }
}

/** Atap pelana genteng (rumah desa): 2 lereng + tutup pelana kayu + bubungan. pts = gablePts (6 titik). */
function gableRoof(g: Geo, pts: number[]) {
  const P = (i: number): V3 => [pts[i * 3], pts[i * 3 + 1], pts[i * 3 + 2]];
  const [a, b, c, d, r0, r1] = [P(0), P(1), P(2), P(3), P(4), P(5)];   // a(x0,z0) b(x1,z0) c(x0,z1) d(x1,z1) r0(z0) r1(z1)
  g.color(COL.tile);
  const L = Math.hypot(r0[0] - a[0], r0[1] - a[1]), Z = c[2] - a[2];
  // urutan verteks: muka depan menghadap KELUAR (dulu terbalik: lereng dekat tak tergambar, yang tampak sisi dalam lereng jauh)
  g.quad('tile', a, c, r1, r0, [0, 0, Z, 0, Z, L, 0, L]);
  g.quad('tile', d, b, r0, r1, [0, 0, Z, 0, Z, L, 0, L]);
  g.color(COL.plasterDirt);
  g.tri('plaster', b, a, r0); g.tri('plaster', c, d, r1);
  g.color(COL.tile, 0.8);
  g.box('tile', r0[0] - 0.25, r0[1] - 0.15, r0[2], r0[0] + 0.25, r0[1] + 0.05, r1[2]);
  g.color(COL.teakDark);
  g.box('wood', a[0], a[1] - 0.3, a[2], c[0] + 0.25, a[1], c[2]);
  g.box('wood', b[0] - 0.25, b[1] - 0.3, b[2], d[0], b[1], d[2]);
  // langit-langit lis (soffit) di bawah atap = muka bawah hull — dulu tidak ada: dari gang, lis 0.5 u yang menjorok tembus ke langit
  const e = 0.005;
  quadOut(g, 'wood', [a[0], a[1] - e, a[2]], [b[0], b[1] - e, b[2]], [d[0], d[1] - e, d[2]], [c[0], c[1] - e, c[2]], [0, -1, 0]);
}

/** Limas terpancung (rok / brunjung joglo): 4 lereng genteng + tutup atas; mahkota (mustaka) bila puncak runcing. */
function frustumRoof(g: Geo, pts: number[], top: boolean) {
  const P = (i: number): V3 => [pts[i * 3], pts[i * 3 + 1], pts[i * 3 + 2]];
  const [b0, b1, b2, b3, t0, t1, t2, t3] = [P(0), P(1), P(2), P(3), P(4), P(5), P(6), P(7)];
  g.color(COL.tile);
  const slope = (p0: V3, p1: V3, p2: V3, p3: V3) => {
    const W = Math.hypot(p1[0] - p0[0], p1[2] - p0[2]), H = Math.hypot((p3[0] + p2[0]) / 2 - (p0[0] + p1[0]) / 2, p3[1] - p0[1], (p3[2] + p2[2]) / 2 - (p0[2] + p1[2]) / 2);
    g.quad('tile', p0, p1, p2, p3, [0, 0, W, 0, W, H, 0, H]);
  };
  slope(b1, b0, t0, t1);       // −Z
  slope(b2, b3, t3, t2);       // +Z
  slope(b0, b2, t2, t0);       // −X
  slope(b3, b1, t1, t3);       // +X
  g.quad('tile', t0, t2, t3, t1);
  g.color(COL.tile, 0.75);
  // jurai (bubungan miring) di 4 sudut
  for (const [p, q] of [[b0, t0], [b1, t1], [b2, t2], [b3, t3]] as const) {
    const mx = (p[0] + q[0]) / 2, my = (p[1] + q[1]) / 2, mz = (p[2] + q[2]) / 2;
    g.boxC('tile', mx, my + 0.05, mz, 0.22, 0.12, 0.22);
  }
  if (top) {
    const cx = (t0[0] + t3[0]) / 2, cz = (t0[2] + t3[2]) / 2, y = t0[1];
    g.color(COL.tile, 0.7); g.box('tile', t0[0], y, t0[2] + 0.2, t3[0], y + 0.2, t3[2] - 0.2);
    g.color(COL.gold); ratna(g, 'gold', cx, y + 0.18, cz, 0.6, 1.1);
  }
}

export function emitHull(g: Geo, h: ArHull) {
  if (h.id === 'A_STUPA_BELL') { bell(g, -42, -43, STUPA_BELL, false); return; }
  if (h.id.endsWith('_BELL')) {
    let cx = 0, cz = 0;
    const n = h.pts.length / 3;
    for (let i = 0; i < n; i++) { cx += h.pts[i * 3]; cz += h.pts[i * 3 + 2]; }
    bell(g, cx / n, cz / n, SMALL_BELL, true);
    return;
  }
  if (h.id.endsWith('_ROOF')) { gableRoof(g, h.pts); return; }
  if (h.id.endsWith('_SKIRT')) { frustumRoof(g, h.pts, false); return; }
  if (h.id.endsWith('_PEAK')) frustumRoof(g, h.pts, true);
}

/** Stupa induk: lapik bertingkat (lis teratai), harmika, yasti + payung (chattra) — di dalam balok collider masing-masing. */
EMIT.a_stupa = (g, b) => {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, w = x1 - x0;
  if (b.id === 'A_STUPA_1') {                                       // lapik berundak = collider
    const [kaki, tengah, atas] = stupaParts(b)!.boxes;
    g.color(COL.andDark); boxOf(g, 'stone', kaki);
    g.color(COL.and); boxOf(g, 'stone', tengah);
    g.color(COL.andLight); boxOf(g, 'stone', atas);
    reliefPanels(g, x0 + 0.3, x1 - 0.3, z0 + 0.3, z1 - 0.3, y0 + 0.65, y0 + 1.45, 0.2);
    return;
  }
  if (b.id === 'A_STUPA_2') {                                       // harmika
    g.color(COL.andLight); g.box('stone', x0, y0, z0, x1, y1, z1);
    g.color(COL.and); g.box('stone', x0 - 0.0, y0 + 0.3, z0, x1, y0 + 0.7, z1);
    return;
  }
  const [yasti, ...chattra] = stupaParts(b)!.prisms.slice(0, 4);    // yasti + chattra (payung bertumpuk) = collider; ratna di bawah
  g.color(COL.and); prismOf(g, 'stone', yasti);
  // payung chattra & dasar ratna lebih lebar dari yasti di bawahnya → muka BAWAH terlihat dari teras (dulu terbuka: dari bawah langit
  // tembus lewat cincin dasar ratna Y 14.6, padahal collider prisma pejal — sapuan kedalaman 2026-12-02)
  for (const p of chattra) { g.color(COL.andLight); prismOf(g, 'stone', p, { bottom: true }); }
  g.color(COL.gold);
  ratnaPrisms(cx, y1 - 0.4, cz, w * 0.5, 0.4).forEach((p, i) => prismOf(g, 'gold', p, { bottom: i === 0 }));   // = ratna()
};
/** Lapik stupa kecil 3 × 3 (genta = hull kisi). */
EMIT.a_stupaS = (g, b) => {
  const [kaki, badan] = stupaSParts(b);                               // = collider
  g.color(COL.andDark); boxOf(g, 'stone', kaki);
  g.color(COL.and); boxOf(g, 'stone', badan);
};

/** Reruntuhan: tembok batu lumutan, tepi atas gompal sedikit (di dalam tapak). */
EMIT.a_ruin = (g, b) => {
  const P = ruinParts(b);                                             // badan + ruas gompal (tinggi acak per id) = collider
  g.color(COL.andMoss); boxOf(g, 'stone', P.body, { sub: 2 });
  P.segs.forEach((q, i) => { g.color(i % 2 ? COL.andMoss : COL.andDark); boxOf(g, 'stone', q); });
};
EMIT.a_ruinT = (g, b) => {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max;
  g.color(COL.andMoss); g.box('stone', x0, y0, z0, x1, y1 - 0.4, z1, { sub: 2 });
  g.color(COL.and); g.box('stone', x0, y1 - 0.4, z0, x1, y1, z1);
  if (b.id.endsWith('_1')) reliefPanels(g, x0, x1, z0, z1, y0 + 1.6, y0 + 2.8, 0.6, b.min[0] < -50 ? 'nse' : 'nsw');
};

/** Batu besar: 2 blok bersudut terpotong (chamfer) menyatu di dalam tapak — bentuk = collider (layout.rockParts). */
EMIT.a_rock = (g, b) => {
  const [lo, hi] = rockParts(b);
  g.color(0xa39c90); chamferBox(g, 'rock', lo);
  g.color(0x9a948a); chamferBox(g, 'rock', hi);
};
function chamferBox(g: Geo, k: K, p: ChamferPart) {
  // badan oktagonal (sudut tegak terpotong) + tepi atas miring — cincin yang SAMA dengan hull collider (layout.chamferRings)
  const { A, B, C } = chamferRings(p), y1 = p.y1;
  for (let i = 0; i < 8; i++) {
    const j = (i + 1) % 8;
    g.quad(k, A[j], A[i], B[i], B[j]);
    g.quad(k, B[j], B[i], C[i], C[j]);
  }
  g.fan(k, y1, C.map(p => [p[0], p[2]] as [number, number]), 1);
}

/** Atap gua: lempeng batu kasar + stalaktit di bawah + tepi bergerigi. */
EMIT.a_cave = (g, b) => {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max, rng = makeRng(hashStr(b.id));
  g.color(0x8f897e); g.box('rock', x0, y0, z0, x1, y1, z1, { sub: 3 });
  g.color(0x857f74);
  const n = Math.round((x1 - x0) * (z1 - z0) / 26);
  for (let i = 0; i < n; i++) {
    const x = x0 + 1 + rng() * (x1 - x0 - 2), z = z0 + 1 + rng() * (z1 - z0 - 2), r = 0.18 + rng() * 0.32, L = 0.4 + rng() * 1.1;
    g.prismY('rock', x, z, r * 0.12, y0 - L, y0 + 0.01, 6, { rTop: r, top: false });
  }
};

/** Dispatcher: gambar satu balok menurut gayanya (gaya tak dikenal → balok andesit polos). */
export function emitBox(g: Geo, b: Box) {
  if (b.style === 'hidden' || b.style === 'a_ground' || b.style === 'a_cliff' || b.style === 'a_embank' || b.style === 'a_trunk') return;
  const f = EMIT[b.style];
  if (f) { f(g, b); return; }
  g.color(COL.and); g.box('stone', b.min[0], b.min[1], b.min[2], b.max[0], b.max[1], b.max[2]);
}

/** Tangga batu berundak di atas ramp (collider = ramp licin; anak tangga visual). Sisi = blok andesit penuh. */
export function emitStairs(g: Geo) {
  for (const s of AR_STAIRS) {
    const f = stairFrame(s), rise = f.y1 - f.y0, steps = Math.max(2, Math.round(rise / 0.3));
    const along = f.top - f.foot, run = along / steps;
    for (let i = 0; i < steps; i++) {
      const a = f.foot + run * i, c = a + run, yTop = f.y0 + rise * (i + 1) / steps;
      g.color(i % 2 ? COL.and : COL.andLight);
      if (f.axis === 'z') g.box('stone', f.x[0], f.y0, Math.min(a, c), f.x[1], yTop, Math.max(a, c), { skip: { ny: true } });
      else g.box('stone', Math.min(a, c), f.y0, f.z[0], Math.max(a, c), yTop, f.z[1], { skip: { ny: true } });
    }
  }
}

/** Semua bangunan & hull. */
export function emitArchitecture(g: Geo, boxes: readonly Box[]) {
  for (const b of boxes) emitBox(g, b);
  for (const h of AR_HULLS) emitHull(g, h);
  emitStairs(g);
}
