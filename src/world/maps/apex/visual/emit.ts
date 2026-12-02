// src/world/maps/apex/visual/emit.ts — geometri bangunan, VTOL, reaktor & prop Apex Skyport, bucket per material (Geo = 1 draw call per
// bucket). SEMUA ditulis dalam koordinat D2 (dokumen × 2: Merah/Barat −X, Biru/Timur +X, menara +Z, hangar −Z); build.ts memasang
// putaran D2 → game (rotY +90°) di akar Geo sekali. Setiap balok denah digambar sesuai gayanya DI DALAM tapak collider-nya
// (collider = visual; hiasan tipis ≤ 0.1 u menempel muka, lampu kecil di lantai, rangka atap & antena di atas kepala dikecualikan).
// Pilar reaktor, nacelle & hidung VTOL dibangun dari bentuk yang SAMA dengan collider hull-nya (layout.ts).
import * as THREE from 'three';
import type { Geo, V3 } from '../../steelyard/visual/geo';
import { hashStr } from '../../steelyard/visual/geo';
import { makeRng, type Rng } from '../../../../core/Rng';
import { AP_D2, AP_D2_STAIRS, AP_SHAPE, AP_SLOPED_RAILS, NACELLES, REACTORS, VTOL_NOSE, apRailParts, jerseyProfile, toD2, toGame, type D2Box } from '../layout';
import { C, type ApMat } from './materials';
import { SIGN_UV } from './textures';

type K = ApMat;
type Side = 'n' | 's' | 'e' | 'w';

/** Lampu bake (koordinat GAME): sumber cahaya hangat di kanal pantul LightBake. */
export const LAMPS: { x: number; y: number; z: number; r: number; v: number }[] = [];
const lamp = (x: number, y: number, z: number, r = 2, v = 0.7) => { const [gx, gz] = toGame(x, z); LAMPS.push({ x: gx, y, z: gz, r, v }); };

// ───────────────────────── perkakas muka (D2 lokal)
function faceP(side: Side, plane: number, s: number, y: number, out = 0): V3 {
  switch (side) {
    case 's': return [s, y, plane - out];
    case 'n': return [s, y, plane + out];
    case 'w': return [plane - out, y, s];
    default: return [plane + out, y, s];
  }
}
/** Quad tegak di muka balok (a0 < a1 sepanjang muka), menghadap keluar; UV dunia (u sepanjang, v = y) × uvs. */
function faceQuad(g: Geo, k: K, side: Side, plane: number, a0: number, a1: number, y0: number, y1: number, out = 0.02, uvs = 1,
  uvOverride?: number[]) {
  const P = (s: number, y: number) => faceP(side, plane, s, y, out);
  const uv = (s: number, y: number) => [s * uvs, y * uvs];
  if (side === 's' || side === 'e')
    g.quad(k, P(a1, y0), P(a0, y0), P(a0, y1), P(a1, y1), uvOverride ?? [...uv(a1, y0), ...uv(a0, y0), ...uv(a0, y1), ...uv(a1, y1)]);
  else g.quad(k, P(a0, y0), P(a1, y0), P(a1, y1), P(a0, y1), uvOverride ?? [...uv(a0, y0), ...uv(a1, y0), ...uv(a1, y1), ...uv(a0, y1)]);
}
/** Papan atlas (SIGN_UV) di muka. */
function signQuad(g: Geo, side: Side, plane: number, a0: number, a1: number, y0: number, y1: number, r: readonly number[], out = 0.05, mul = 1) {
  const [u0, v0, u1, v1] = r;
  g.color(0xffffff, mul);
  faceQuad(g, 'sign', side, plane, a0, a1, y0, y1, out, 1, side === 's' || side === 'e' ? [u0, v0, u1, v0, u1, v1, u0, v1] : [u0, v0, u1, v0, u1, v1, u0, v1]);
}
/** Quad yang PASTI menghadap `out`: bila normal urutan titik (p1−p0)×(p3−p0) berlawanan, urutan dibalik (p0, p3, p2, p1) beserta UV-nya.
 *  Muka terbalik = di-cull dari sisi yang terlihat → tampak bolong (laporan pengguna 2026-11-30: ramp terowongan Timur, ramp VTOL, …). */
function quadO(g: Geo, k: K, p0: V3, p1: V3, p2: V3, p3: V3, out: V3, uv?: number[], nu = 1, nv = 1) {
  const ax = p1[0] - p0[0], ay = p1[1] - p0[1], az = p1[2] - p0[2], bx = p3[0] - p0[0], by = p3[1] - p0[1], bz = p3[2] - p0[2];
  const nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
  if (nx * out[0] + ny * out[1] + nz * out[2] >= 0) { g.quad(k, p0, p1, p2, p3, uv, nu, nv); return; }
  const u = uv ?? [0, 0, 1, 0, 1, 1, 0, 1];
  g.quad(k, p0, p3, p2, p1, [u[0], u[1], u[6], u[7], u[4], u[5], u[2], u[3]], nv, nu);
}
/** Segitiga yang PASTI menghadap `out` (urutan dibalik bila perlu). */
function triO(g: Geo, k: K, a: V3, b: V3, c: V3, out: V3) {
  const n0 = (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]), n1 = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]);
  const n2 = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  if (n0 * out[0] + n1 * out[1] + n2 * out[2] >= 0) g.tri(k, a, b, c); else g.tri(k, a, c, b);
}

/** Muka-muka balok D2 & bidangnya. */
function faces(b: D2Box): { side: Side; plane: number; a0: number; a1: number }[] {
  return [
    { side: 's', plane: b.z[0], a0: b.x[0], a1: b.x[1] }, { side: 'n', plane: b.z[1], a0: b.x[0], a1: b.x[1] },
    { side: 'w', plane: b.x[0], a0: b.z[0], a1: b.z[1] }, { side: 'e', plane: b.x[1], a0: b.z[0], a1: b.z[1] },
  ];
}
/** Quad mendatar menghadap atas (x0 < x1, z0 < z1) dipecah ≤ `sub` u (gradasi bake halus). */
function topQuad(g: Geo, k: K, x0: number, z0: number, x1: number, z1: number, y: number, sub = 4) {
  const nu = Math.max(1, Math.ceil((x1 - x0) / sub)), nv = Math.max(1, Math.ceil((z1 - z0) / sub));
  g.quad(k, [x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], [x0, -z1, x1, -z1, x1, -z0, x0, -z0], nu, nv, [0, 1, 0]);
}
/** Quad mendatar menghadap bawah (langit-langit). */
function bottomQuad(g: Geo, k: K, x0: number, z0: number, x1: number, z1: number, y: number, sub = 4) {
  const nu = Math.max(1, Math.ceil((x1 - x0) / sub)), nv = Math.max(1, Math.ceil((z1 - z0) / sub));
  g.quad(k, [x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1], [x0, z0, x1, z0, x1, z1, x0, z1], nu, nv, [0, -1, 0]);
}
/** Pita hazard mendatar (lantai) sepanjang X atau Z. */
function hazardStrip(g: Geo, x0: number, z0: number, x1: number, z1: number, y = 0.015) {
  g.color(0xffffff);
  g.quad('hazard', [x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], [x0, -z1, x1, -z1, x1, -z0, x0, -z0], 1, 1, [0, 1, 0]);
}
/** Lampu titik kecil di lantai (suar landasan): kubah datar menyala. */
function beacon(g: Geo, x: number, z: number, y: number, col: number = C.amber, bake = 0.35) {
  g.color(C.black); g.boxC('metal', x, y + 0.04, z, 0.5, 0.08, 0.5);
  g.color(col, 2.2); g.boxC('glow', x, y + 0.12, z, 0.3, 0.1, 0.3);
  if (bake > 0) lamp(x, y + 1, z, 1.4, bake);
}
/** Lampu strip langit-langit (menyala) + sumber bake. */
function ceilingLight(g: Geo, x: number, z: number, y: number, len: number, alongX: boolean, bake = 0.6) {
  // pelat dudukan menempel di BAWAH plafon (y − 0.04 … y) & tabung menyala di bawahnya. Dulu pelat di y … y + 0.06 → muka bawahnya
  // sebidang dengan plafon (z-fighting pelat ↔ plafon di semua lampu bunker, menara, skybridge & bawah menara; QA 2026-12-02)
  g.color(0xfff3dc, 2.0);
  if (alongX) g.boxC('glow', x, y - 0.07, z, len, 0.06, 0.35); else g.boxC('glow', x, y - 0.07, z, 0.35, 0.06, len);
  g.color(C.steelDark); if (alongX) g.boxC('metal', x, y - 0.02, z, len + 0.2, 0.04, 0.5, { skip: { py: true } }); else g.boxC('metal', x, y - 0.02, z, 0.5, 0.04, len + 0.2, { skip: { py: true } });
  if (bake > 0) lamp(x, y - 1.2, z, 2.6, bake);
}

// ───────────────────────── dek, landasan, catwalk, fasad gedung
/** Lantai Y 0 (aspal helipad, pelat dek, grating catwalk), dinding lubang hangar & parit, fasad gedung di bawah dek. */
function emitDeck(g: Geo) {
  // aspal helipad (X −40…40, Z −22…26) + pelat dek di sekelilingnya
  g.color(0x5a6370); topQuad(g, 'pad', -40, -22, 40, 26, 0, 4);
  g.color(C.deck);
  topQuad(g, 'deck', -88, -22, -40, 60, 0); topQuad(g, 'deck', 40, -22, 88, 60, 0); topQuad(g, 'deck', -40, 26, 40, 60, 0);
  topQuad(g, 'deck', -40, -24, 40, -22, 0); topQuad(g, 'deck', -46, -24, -40, -22, 0); topQuad(g, 'deck', 40, -24, 46, -22, 0);
  for (const [x0, x1, z0, z1] of [[-88, -48, -48, -22], [48, 88, -48, -22], [-88, -70, -56, -48], [70, 88, -56, -48], [-88, -70, -60, -56],
    [70, 88, -60, -56]] as const) topQuad(g, 'deck', x0, z0, x1, z1, 0);
  // grating catwalk hangar
  g.color(C.grate); topQuad(g, 'grate', -46, -30, 46, -24, 0, 3);
  // bagian bawah bunker = lantai dalam ruang lebih gelap (dipakai warna verteks yang sama; bake menggelapkan)
  // dinding lubang hangar di bawah catwalk (Z −30, Y −5…0) + garis hazard di bibirnya
  g.color(0x4e5660); faceQuad(g, 'steel', 's', -30, -46, 46, -5, 0, 0, 0.25);
  hazardStrip(g, -40, -30, 40, -29.3, 0.016);
  // dinding & lantai parit terowongan (beton), garis hazard di bibir parit
  g.color(C.concDark);
  for (const sx of [-1, 1]) {
    const xa = sx < 0 ? -70 : 48, xb = sx < 0 ? -48 : 70;
    faceQuad(g, 'conc', 's', -48, xa, xb, -5, 0, 0, 0.25);
    faceQuad(g, 'conc', 'n', -56, xa, xb, -5, 0, 0, 0.25);
    g.color(C.conc); topQuad(g, 'conc', sx < 0 ? -50 : 46, -56, sx < 0 ? -46 : 50, -48, -5, 2);
    hazardStrip(g, sx < 0 ? -47.6 : 46.4, -56, sx < 0 ? -46.4 : 47.6, -48, -4.985);
    g.color(C.concDark);
  }
  // lantai beton hangar + garis cat kuning (jalur forklift) & bingkai zona
  g.color(0x9a978f); topQuad(g, 'conc', -46, -58, 46, -30, -5, 4);
  g.color(C.yellow, 0.95);
  for (const z of [-31.2, -56.8]) g.box('paint', -44, -5, z - 0.12, 44, -4.985, z + 0.12, { skip: { ny: true } });
  for (const x of [-26, 26]) g.box('paint', x - 0.12, -5, -56, x + 0.12, -4.985, -32, { skip: { ny: true } });
  // fasad gedung pencakar langit di bawah dek (keliling peta, turun ke lautan awan) + list baja di tepi dek
  const Yb = -34;     // di bawah lautan awan (Y −22) tidak terlihat
  g.color(0xd8dde4);
  faceQuad(g, 'facade', 'n', 60, -88, 88, Yb, -6, 0, 1); faceQuad(g, 'facade', 's', -60, -88, 88, Yb, -6, 0, 1);
  faceQuad(g, 'facade', 'w', -88, -60, 60, Yb, -6, 0, 1); faceQuad(g, 'facade', 'e', 88, -60, 60, Yb, -6, 0, 1);
  g.color(C.steelDark);
  for (const f of [{ side: 'n' as Side, plane: 60, a0: -88, a1: 88 }, { side: 's' as Side, plane: -60, a0: -88, a1: 88 },
    { side: 'w' as Side, plane: -88, a0: -60, a1: 60 }, { side: 'e' as Side, plane: 88, a0: -60, a1: 60 }]) {
    faceQuad(g, 'steel', f.side, f.plane, f.a0, f.a1, -6, 0, 0, 0.25);
    g.color(C.yellow, 0.9); faceQuad(g, 'paint', f.side, f.plane, f.a0, f.a1, -0.35, 0, 0.03); g.color(C.steelDark);
  }
  // marka: garis taksi kuning dari pintu bunker ke landasan, lingkar suar di tepi segi delapan landasan
  g.color(C.yellow, 0.9);
  for (const sx of [-1, 1]) g.box('paint', sx < 0 ? -60 : 40, 0, 1.75, sx < 0 ? -40 : 60, 0.02, 2.25, { skip: { ny: true } });
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2, r = 22.8;
    beacon(g, 4 + Math.cos(a) * r * 1.0, 2 + Math.sin(a) * r * 0.98, 0, i % 2 ? C.amber : 0xfff0c0, i % 4 === 0 ? 0.3 : 0);
  }
}

// ───────────────────────── gaya balok
type Emit = (g: Geo, b: D2Box, rng: Rng) => void;
const EMIT: Partial<Record<string, Emit>> = {};

/** Balok penuh dengan muka bawah dilewati bila di lantai. */
function solid(g: Geo, k: K, b: D2Box, o: Parameters<Geo['box']>[7] = {}) {
  g.box(k, b.x[0], b.y[0], b.z[0], b.x[1], b.y[1], b.z[1], { sub: 3, ...o, skip: { ny: b.y[0] <= 0.05 && b.y[0] >= -0.05 || b.y[0] <= -4.95, ...(o.skip ?? {}) } });
}

/** Dinding hangar: panel baja gelap, pilaster I-beam tipis di muka dalam, lampu dinding, pita hazard di kaki dinding lubang. */
EMIT.x_hangar = (g, b) => {
  g.color(0x56606c); solid(g, 'steel', b, { skip: { ny: true } });
  const h = b.y[1] - b.y[0];
  if (h < 3) return;
  for (const f of faces(b)) {
    const len = f.a1 - f.a0;
    if (len < 4) continue;
    // pilaster tiap 8 u
    for (let s = Math.ceil((f.a0 + 2) / 8) * 8; s < f.a1 - 1; s += 8) {
      g.color(C.steelDark); faceQuad(g, 'metal', f.side, f.plane, s - 0.35, s + 0.35, Math.max(b.y[0], -5), b.y[1], 0.06);
    }
    // pita hazard di kaki dinding (lantai hangar & dek)
    for (const yb of [-5, 0]) if (b.y[0] <= yb && b.y[1] >= yb + 1.4) { g.color(0xffffff); faceQuad(g, 'hazard', f.side, f.plane, f.a0, f.a1, yb, yb + 0.5, 0.03, 1); }
  }
};
/** Ambang pintu: baja + rangka hazard. */
EMIT.x_lintel = (g, b) => {
  const hangar = b.id.startsWith('HW') || b.id.startsWith('CAT'), team = b.id.startsWith('RB') ? C.red : b.id.startsWith('BB') ? C.blue : null;
  g.color(hangar ? 0x56606c : b.id.startsWith('AT') || b.id.startsWith('OF') ? C.tower : 0x6a727c);
  solid(g, 'steel', b);
  for (const f of faces(b)) {
    if (f.a1 - f.a0 < 2) continue;
    g.color(0xffffff); faceQuad(g, 'hazard', f.side, f.plane, f.a0, f.a1, b.y[0], b.y[0] + 0.35, 0.03, 1);
    if (team !== null) { g.color(team, 1.8); faceQuad(g, 'glow', f.side, f.plane, f.a0 + 0.3, f.a1 - 0.3, b.y[0] + 0.45, b.y[0] + 0.6, 0.04); }
  }
};
/** Atap: muka atas baja bergelombang abu, muka bawah panel gelap. */
EMIT.x_roof = (g, b) => {
  g.color(0x8a919a); g.box('cont', b.x[0], b.y[1] - 0.01, b.z[0], b.x[1], b.y[1], b.z[1], { skip: { ny: true }, sub: 4 });
  g.color(0x4a5159); g.box('steel', b.x[0], b.y[0], b.z[0], b.x[1], b.y[1] - 0.01, b.z[1], { skip: { py: true }, sub: 4 });
};
/** Dinding bunker (Merah/Biru): kaki beton, panel baja, pita warna tim menyala, lambang tim di atas pintu depan luar. */
function bunkerWall(team: number, emblem: readonly number[]): Emit {
  return (g, b) => {
    g.color(0x8f8b84); g.box('conc', b.x[0], 0, b.z[0], b.x[1], Math.min(1.2, b.y[1]), b.z[1], { skip: { ny: true }, sub: 3 });
    if (b.y[1] > 1.2) { g.color(0x5c646e); g.box('steel', b.x[0], 1.2, b.z[0], b.x[1], b.y[1], b.z[1], { skip: { ny: true }, sub: 3 }); }
    for (const f of faces(b)) {
      if (f.a1 - f.a0 < 2.5 || b.y[1] < 6) continue;
      g.color(team, 1.7); faceQuad(g, 'glow', f.side, f.plane, f.a0 + 0.2, f.a1 - 0.2, 6.6, 6.85, 0.03);
    }
    // lambang tim di atas pintu depan (muka luar), papan di sekat dalam
    if (b.id.endsWith('_F2') || b.id.endsWith('_F1')) {
      const out = b.x[0] > 0 ? 'w' : 'e', plane = out === 'w' ? b.x[0] : b.x[1];
      if (b.id.endsWith('_F2')) signQuad(g, out, plane, 6, 11, 2.4, 5.4, emblem, 0.05, 1.1);
    }
  };
}
EMIT.x_wallR = bunkerWall(C.red, SIGN_UV.red);
EMIT.x_wallB = bunkerWall(C.blue, SIGN_UV.blue);

/** Barikade bunker: tumpukan peti amunisi hijau zaitun 3 tingkat + sudut baja + pita hazard. */
EMIT.x_barr = (g, b, rng) => {
  const tiers = 3, th = (b.y[1] - b.y[0]) / tiers, alongZ = b.z[1] - b.z[0] > b.x[1] - b.x[0];
  const L = alongZ ? b.z[1] - b.z[0] : b.x[1] - b.x[0], n = Math.max(1, Math.round(L / 2.5)), seg = L / n;
  // inti gelap di dalam tumpukan: celah 0.04 antar-peti dulu tembus pandang (garis cahaya menembus barikade spawn). Ujungnya 0.07 di
  // dalam ujung barikade = 0.05 di belakang muka ujung peti pertama/terakhir (dulu sebidang di +0.02: z-fighting gelap ↔ peti, QA MAP-03)
  g.color(0x16191c);
  if (alongZ) g.box('metal', b.x[0] + 0.1, b.y[0], b.z[0] + 0.07, b.x[1] - 0.1, b.y[1] - 0.05, b.z[1] - 0.07, { skip: { ny: true, py: true } });
  else g.box('metal', b.x[0] + 0.07, b.y[0], b.z[0] + 0.1, b.x[1] - 0.07, b.y[1] - 0.05, b.z[1] - 0.1, { skip: { ny: true, py: true } });
  for (let t = 0; t < tiers; t++) for (let i = 0; i < n; i++) {
    const a0 = (alongZ ? b.z[0] : b.x[0]) + i * seg, a1 = a0 + seg, y0 = b.y[0] + t * th, y1 = y0 + th;
    g.color(C.olive, 0.85 + rng() * 0.3);
    if (alongZ) g.box('cont', b.x[0], y0, a0 + 0.02, b.x[1], y1, a1 - 0.02, { skip: { ny: t === 0 } });
    else g.box('cont', a0 + 0.02, y0, b.z[0], a1 - 0.02, y1, b.z[1], { skip: { ny: t === 0 } });
  }
  g.color(0xffffff);
  for (const f of faces(b)) if (f.a1 - f.a0 > 4) faceQuad(g, 'hazard', f.side, f.plane, f.a0, f.a1, b.y[1] - 0.4, b.y[1], 0.03, 1);
};
/** Meja taktis holo (Merah): kaki baja, permukaan menyala biru, layar samping. */
EMIT.x_table = (g, b) => {
  g.color(C.steelDark); g.box('metal', b.x[0] + 0.3, 0, b.z[0] + 0.3, b.x[1] - 0.3, b.y[1] - 0.25, b.z[1] - 0.3, { skip: { ny: true } });
  g.color(0x23282e); g.box('paint', b.x[0], b.y[1] - 0.25, b.z[0], b.x[1], b.y[1], b.z[1]);
  g.color(0x2a8ab0, 1.0); g.box('glow', b.x[0] + 0.25, b.y[1], b.z[0] + 0.25, b.x[1] - 0.25, b.y[1] + 0.02, b.z[1] - 0.25, { skip: { ny: true } });
  g.color(C.cyan, 1.5);
  for (let i = 1; i < 4; i++) g.box('glow', b.x[0] + 0.25, b.y[1] + 0.02, b.z[0] + i * (b.z[1] - b.z[0]) / 4 - 0.04, b.x[1] - 0.25, b.y[1] + 0.03, b.z[0] + i * (b.z[1] - b.z[0]) / 4 + 0.04, { skip: { ny: true } });
  g.color(0xffffff, 1.2);
  for (const f of faces(b)) faceQuad(g, 'screen', f.side, f.plane, f.a0 + 0.5, f.a1 - 0.5, 0.9, 1.9, 0.05, 1, [0.25, 0.5, 0.5, 0.5, 0.5, 1, 0.25, 1]);
};
/** Rak senjata (Biru): rangka baja + peti senjata. */
EMIT.x_rack = (g, b, rng) => {
  g.color(C.steelDark); g.box('metal', b.x[0], 0, b.z[0], b.x[1], 0.3, b.z[1], { skip: { ny: true } });
  for (const [x, z] of [[b.x[0] + 0.1, b.z[0] + 0.1], [b.x[1] - 0.1, b.z[0] + 0.1], [b.x[0] + 0.1, b.z[1] - 0.1], [b.x[1] - 0.1, b.z[1] - 0.1]] as const)
    g.boxC('metal', x, b.y[1] / 2, z, 0.2, b.y[1], 0.2);
  g.box('metal', b.x[0], b.y[1] - 0.15, b.z[0], b.x[1], b.y[1], b.z[1]);
  for (let i = 0; i < 4; i++) {
    const z0 = b.z[0] + 0.3 + i * (b.z[1] - b.z[0] - 0.6) / 4;
    g.color(C.olive, 0.8 + rng() * 0.3); g.box('cont', b.x[0] + 0.25, 0.3, z0 + 0.05, b.x[1] - 0.25, 1.1, z0 + (b.z[1] - b.z[0] - 0.6) / 4 - 0.05);
  }
  g.color(0x1d2024); for (let i = 0; i < 6; i++) g.box('metal', b.x[0] + 0.4 + i * 0.55, 1.3, b.z[0] + 0.4, b.x[0] + 0.55 + i * 0.55, 2.2, b.z[1] - 0.4);
};

/** Truk tangki bahan bakar / bowser: sasis gelap, tangki membulat (bevel di dalam tapak), roda, papan "BAHAN BAKAR". */
EMIT.x_truck = (g, b, rng) => {
  const alongZ = b.z[1] - b.z[0] > b.x[1] - b.x[0];
  const [x0, x1] = b.x, [z0, z1] = b.z, y0 = b.y[0], y1 = b.y[1];
  // sasis & roda (di dalam tapak)
  g.color(0x24282c); g.box('metal', x0, y0, z0, x1, y0 + 1.1, z1, { skip: { ny: true } });
  g.color(0x141516);
  const nw = 3;
  for (let i = 0; i < nw; i++) {
    const t = (i + 0.5) / nw;
    // roda menonjol 0.02 dari sisi sasis/tangki (dulu muka luarnya sebidang → z-fighting roda ↔ sasis/tangki)
    if (alongZ) for (const x of [x0 - 0.02, x1 - 0.48]) g.box('paint', x, y0, z0 + t * (z1 - z0) - 0.7, x + 0.5, y0 + 1.2, z0 + t * (z1 - z0) + 0.7);
    else for (const z of [z0 - 0.02, z1 - 0.48]) g.box('paint', x0 + t * (x1 - x0) - 0.7, y0, z, x0 + t * (x1 - x0) + 0.7, y0 + 1.2, z + 0.5);
  }
  // tangki: badan + bevel atas (chamfer 0.6 di dalam tapak)
  const col = rng() < 0.5 ? 0xd8d4c8 : 0xc6cbd2, ch = AP_SHAPE.truckChamfer;          // = collider hull (layout.truckProfile)
  g.color(col);
  g.box('paint', x0, y0 + 1.1, z0, x1, y1 - ch, z1, { skip: { ny: true } });
  if (alongZ) {
    g.box('paint', x0 + ch, y1 - ch, z0, x1 - ch, y1, z1, { skip: { ny: true } });
    quadO(g, 'paint', [x0, y1 - ch, z1], [x0, y1 - ch, z0], [x0 + ch, y1, z0], [x0 + ch, y1, z1], [-1, 1, 0]);
    quadO(g, 'paint', [x1, y1 - ch, z0], [x1, y1 - ch, z1], [x1 - ch, y1, z1], [x1 - ch, y1, z0], [1, 1, 0]);
    // tutup segitiga bevel di kedua ujung (dulu tidak ada: dari ujung truk tampak lubang segitiga tembus ke langit)
    for (const [z, s] of [[z0, -1], [z1, 1]] as const) {
      triO(g, 'paint', [x0, y1 - ch, z], [x0 + ch, y1 - ch, z], [x0 + ch, y1, z], [0, 0, s]);
      triO(g, 'paint', [x1, y1 - ch, z], [x1 - ch, y1 - ch, z], [x1 - ch, y1, z], [0, 0, s]);
    }
  } else {
    g.box('paint', x0, y1 - ch, z0 + ch, x1, y1, z1 - ch, { skip: { ny: true } });
    quadO(g, 'paint', [x0, y1 - ch, z0], [x1, y1 - ch, z0], [x1, y1, z0 + ch], [x0, y1, z0 + ch], [0, 1, -1]);
    quadO(g, 'paint', [x1, y1 - ch, z1], [x0, y1 - ch, z1], [x0, y1, z1 - ch], [x1, y1, z1 - ch], [0, 1, 1]);
    for (const [x, s] of [[x0, -1], [x1, 1]] as const) {
      triO(g, 'paint', [x, y1 - ch, z0], [x, y1 - ch, z0 + ch], [x, y1, z0 + ch], [s, 0, 0]);
      triO(g, 'paint', [x, y1 - ch, z1], [x, y1 - ch, z1 - ch], [x, y1, z1 - ch], [s, 0, 0]);
    }
  }
  // pita kuning & papan peringatan di kedua sisi panjang
  for (const f of faces(b)) {
    if (f.a1 - f.a0 < 5) continue;
    g.color(C.yellow); faceQuad(g, 'paint', f.side, f.plane, f.a0 + 0.3, f.a1 - 0.3, y0 + 2.4, y0 + 2.7, 0.02);
    signQuad(g, f.side, f.plane, (f.a0 + f.a1) / 2 - 2, (f.a0 + f.a1) / 2 + 2, y0 + 3.1, y0 + 4.1, SIGN_UV.fuel, 0.04);
  }
  // tangga & pegangan di atas (hiasan)
  g.color(C.steelDark);
  if (alongZ) g.box('metal', x0 + 1.2, y1, z0 + 1, x1 - 1.2, y1 + 0.08, z1 - 1, { skip: { ny: true } });
  else g.box('metal', x0 + 1, y1, z0 + 1.2, x1 - 1, y1 + 0.08, z1 - 1.2, { skip: { ny: true } });
};
/** Kabin truk: kotak bercat, kaca depan gelap, lampu depan. */
EMIT.x_cab = (g, b) => {
  const [x0, x1] = b.x, [z0, z1] = b.z, y0 = b.y[0], y1 = b.y[1];
  g.color(0x24282c); g.box('metal', x0, y0, z0, x1, y0 + 1.1, z1, { skip: { ny: true } });
  g.color(0xc9a23a); g.box('paint', x0, y0 + 1.1, z0, x1, y1, z1, { skip: { ny: true } });
  // kaca depan di ujung Utara (+Z D2; tangki di Selatan kabin)
  const front: Side = 'n', plane = z1;
  g.color(0x1a2430); faceQuad(g, 'paint', front, plane, x0 + 0.3, x1 - 0.3, y1 - 1.6, y1 - 0.3, 0.02);
  g.color(0xfff4d0, 2.0);
  for (const x of [x0 + 0.5, x1 - 0.9]) faceQuad(g, 'glow', front, plane, x, x + 0.4, y0 + 1.3, y0 + 1.6, 0.03);
};
/** Peti pasokan kayu (berlapis 2 bila ≥ 4 u) dengan sudut & pita baja, stensil. */
function crate(g: Geo, b: D2Box, rng: Rng, green: boolean) {
  const H = b.y[1] - b.y[0], tiers = H > 5 ? 3 : H > 3 ? 2 : 1, th = H / tiers;
  for (let t = 0; t < tiers; t++) {
    const y0 = b.y[0] + t * th, y1 = y0 + th, ins = t > 0 ? 0.08 : 0;
    if (green) g.color(C.olive, 0.85 + rng() * 0.3); else g.color(C.crate, 0.85 + rng() * 0.25);
    g.box(green ? 'cont' : 'wood', b.x[0] + ins, y0, b.z[0] + ins, b.x[1] - ins, y1, b.z[1] - ins, { skip: { ny: t === 0 && y0 > -0.05 && y0 < 0.05 } });
    g.color(0x2c2f33);
    for (const f of faces(b)) {
      faceQuad(g, 'metal', f.side, f.plane + (f.side === 'n' || f.side === 'e' ? -ins : ins), f.a0 + ins, f.a0 + ins + 0.18, y0, y1, 0.03);
      faceQuad(g, 'metal', f.side, f.plane + (f.side === 'n' || f.side === 'e' ? -ins : ins), f.a1 - ins - 0.18, f.a1 - ins, y0, y1, 0.03);
      faceQuad(g, 'metal', f.side, f.plane + (f.side === 'n' || f.side === 'e' ? -ins : ins), f.a0 + ins, f.a1 - ins, y1 - 0.15, y1, 0.03);
    }
  }
  if (green) for (const f of faces(b)) if (f.a1 - f.a0 >= 2.5 && rng() < 0.6) {
    const m = (f.a0 + f.a1) / 2;
    signQuad(g, f.side, f.plane, m - 0.6, m + 0.6, b.y[0] + 0.5, b.y[0] + 1.7, rng() < 0.5 ? SIGN_UV.stencilA : SIGN_UV.stencilB, 0.04, 0.9);
  }
}
EMIT.x_crate = (g, b, rng) => crate(g, b, rng, false);
EMIT.x_crateG = (g, b, rng) => crate(g, b, rng, true);
/** Tangki IBC: kubus plastik putih susu di dalam sangkar besi + palet. */
EMIT.x_ibc = (g, b) => {
  const [x0, x1] = b.x, [z0, z1] = b.z, y0 = b.y[0], y1 = b.y[1];
  g.color(0x8a6a44); g.box('wood', x0, y0, z0, x1, y0 + 0.35, z1, { skip: { ny: true } });
  // tangki rapat ke sangkar (inset 0.05; dulu 0.12 → dari sudut miring tampak celah tembus di antara sangkar & tangki)
  g.color(0xe9e6da); g.box('paint', x0 + 0.05, y0 + 0.35, z0 + 0.05, x1 - 0.05, y1 - 0.1, z1 - 0.05);
  g.color(0x6c7178);
  for (let y = y0 + 0.6; y < y1; y += 0.75) for (const f of faces(b)) faceQuad(g, 'metal', f.side, f.plane, f.a0, f.a1, y, y + 0.09, 0);
  for (const f of faces(b)) for (let s = f.a0; s <= f.a1 + 1e-6; s += (f.a1 - f.a0) / 4) faceQuad(g, 'metal', f.side, f.plane, s - 0.05, s + 0.05, y0 + 0.35, y1, 0);
  g.box('metal', x0, y1 - 0.1, z0, x1, y1, z1);
};
/** Barrier beton jersey: profil trapesium di dalam tapak + garis kuning-hitam & lubang angkat. */
EMIT.x_barrier = (g, b) => {
  const alongZ = b.z[1] - b.z[0] > b.x[1] - b.x[0], [x0, x1] = b.x, [z0, z1] = b.z, y0 = b.y[0], y1 = b.y[1];
  g.color(0xbcb6aa);
  // profil yang SAMA dengan collider hull (layout.jerseyProfile)
  if (alongZ) {
    const cx = (x0 + x1) / 2;
    g.extrude('conc', jerseyProfile(x1 - x0, y1 - y0).map(([a, y]) => [cx + a, y0 + y] as [number, number]), 'xy', z0, z1, { uvScale: 1 });
  } else {
    const cz = (z0 + z1) / 2;
    g.extrude('conc', jerseyProfile(z1 - z0, y1 - y0).map(([a, y]) => [cz + a, y0 + y] as [number, number]), 'zy', x0, x1, { uvScale: 1 });
  }
  g.color(0xffffff);
  for (const f of faces(b)) if (f.a1 - f.a0 > 2) faceQuad(g, 'hazard', f.side, f.plane, f.a0 + 0.1, f.a1 - 0.1, y0 + 0.4, y0 + 0.75, 0.02, 1);
};
/** Kontainer / pod kargo bergelombang: ditumpuk bila tinggi (2 unit), pintu & batang kunci di satu ujung, siku sudut. */
function container(g: Geo, b: D2Box, rng: Rng, base: number) {
  const H = b.y[1] - b.y[0], n = H > 6.5 ? 2 : H > 4.5 ? 2 : 1, uh = H / n, alongZ = b.z[1] - b.z[0] > b.x[1] - b.x[0];
  for (let i = 0; i < n; i++) {
    const y0 = b.y[0] + i * uh, y1 = y0 + uh, col = i % 2 ? (base === C.contBlue ? C.contOrange : C.contBlue) : base;
    g.color(col, 0.88 + rng() * 0.2);
    g.box('cont', b.x[0], y0, b.z[0], b.x[1], y1, b.z[1], { grain: 1, skip: { ny: i === 0 } });
    g.color(0x2a2d31);
    for (const f of faces(b)) {
      faceQuad(g, 'metal', f.side, f.plane, f.a0, f.a0 + 0.22, y0, y1, 0.03); faceQuad(g, 'metal', f.side, f.plane, f.a1 - 0.22, f.a1, y0, y1, 0.03);
      faceQuad(g, 'metal', f.side, f.plane, f.a0, f.a1, y0, y0 + 0.18, 0.03); faceQuad(g, 'metal', f.side, f.plane, f.a0, f.a1, y1 - 0.18, y1, 0.03);
    }
    // pintu di ujung: batang kunci tegak
    const end: Side = alongZ ? (rng() < 0.5 ? 'n' : 's') : (rng() < 0.5 ? 'e' : 'w');
    const ef = faces(b).find(f => f.side === end)!;
    g.color(0x3a3e43);
    for (const t of [0.22, 0.4, 0.6, 0.78]) { const s = ef.a0 + t * (ef.a1 - ef.a0); faceQuad(g, 'metal', end, ef.plane, s - 0.05, s + 0.05, y0 + 0.2, y1 - 0.2, 0.06); }
  }
}
EMIT.x_contB = (g, b, rng) => container(g, b, rng, C.contBlue);
EMIT.x_contO = (g, b, rng) => container(g, b, rng, C.contOrange);
/** Generator / trafo / unit HVAC / unit daya darat: rumah baja hijau abu, kisi ventilasi, papan tegangan tinggi, lampu status. */
EMIT.x_gen = (g, b, rng) => {
  const [x0, x1] = b.x, [z0, z1] = b.z, y0 = b.y[0], y1 = b.y[1];
  g.color(0x2a2d31); g.box('metal', x0, y0, z0, x1, y0 + 0.3, z1, { skip: { ny: true } });
  g.color(rng() < 0.5 ? 0x6f7a6a : 0x7c858f); g.box('paint', x0, y0 + 0.3, z0, x1, y1, z1, { sub: 3 });
  for (const f of faces(b)) {
    const L = f.a1 - f.a0;
    if (L < 2) continue;
    g.color(0x2b2f34);
    for (let s = f.a0 + 0.5; s < f.a1 - 0.6; s += 1.1) faceQuad(g, 'metal', f.side, f.plane, s, s + 0.7, y0 + 0.8, Math.min(y1 - 0.5, y0 + 2.6), 0.03);
    if (y1 - y0 > 3.5 && rng() < 0.6) signQuad(g, f.side, f.plane, (f.a0 + f.a1) / 2 - 1.2, (f.a0 + f.a1) / 2 + 1.2, y0 + 2.9, y0 + 3.5, SIGN_UV.danger, 0.04);
    g.color(rng() < 0.5 ? 0x5aff7a : C.amber, 2.0); faceQuad(g, 'glow', f.side, f.plane, f.a1 - 0.6, f.a1 - 0.4, y1 - 0.6, y1 - 0.4, 0.04);
  }
  g.color(0x3a3f45); g.box('metal', x0 + 0.4, y1, z0 + 0.4, x1 - 0.4, y1 + 0.05, z1 - 0.4, { skip: { ny: true } });
};
/** Pagar pengaman kuning: tiang tiap ±2 u + rel atas & tengah, di dalam tapak. */
EMIT.x_rail = (g, b) => {   // bagian = collider (layout.apRailParts)
  g.color(C.yellow);
  for (const p of apRailParts(b)) g.box('paint', p.x[0], p.y[0], p.z[0], p.x[1], p.y[1], p.z[1], p.tag === 'post' ? { skip: { ny: true } } : {});
};
/** Kolom baja (di bawah menara): profil gelap + pita hazard di kaki + lampu sorot bawah menara. */
EMIT.x_pillar = (g, b) => {
  g.color(C.steelDark); solid(g, 'metal', b);
  g.color(0xffffff); for (const f of faces(b)) faceQuad(g, 'hazard', f.side, f.plane, f.a0, f.a1, b.y[0], b.y[0] + 1.0, 0.02, 1);
};
/** Dinding menara (ATC / Kantor Operasi) & inti/dermaga bawah menara: panel terang, pita jendela kecil menyala di atas kepala. */
EMIT.x_tower = (g, b, rng) => {
  const core = b.y[0] < 1;
  if (core) {   // inti lift & dermaga di bawah menara: beton + pintu lift baja + lampu
    g.color(0xa6a29a); solid(g, 'conc', b);
    for (const f of faces(b)) {
      if (f.a1 - f.a0 < 3.5) continue;
      const m = (f.a0 + f.a1) / 2;
      g.color(0x8c949d); faceQuad(g, 'metal', f.side, f.plane, m - 1.2, m + 1.2, 0, 3.6, 0.04);
      g.color(0x2a2e33); faceQuad(g, 'metal', f.side, f.plane, m - 0.03, m + 0.03, 0, 3.6, 0.05);
      g.color(0xfff0c8, 1.8); faceQuad(g, 'glow', f.side, f.plane, m - 0.4, m + 0.4, 3.9, 4.1, 0.05);
      g.color(0xffffff); faceQuad(g, 'hazard', f.side, f.plane, f.a0, f.a1, 0, 0.6, 0.03, 1);
    }
    return;
  }
  g.color(C.tower); solid(g, 'steel', b);
  for (const f of faces(b)) {
    if (f.a1 - f.a0 < 3) continue;
    g.color(0x2a3440);
    for (let s = f.a0 + 1; s < f.a1 - 1.6; s += 2.4) faceQuad(g, 'paint', f.side, f.plane, s, s + 1.4, 10.4, 11.3, 0.03);
    g.color(C.yellow, 0.9); faceQuad(g, 'paint', f.side, f.plane, f.a0, f.a1, 6, 6.3, 0.02);
    if (rng() < 0.3) { g.color(0xff3a2a, 2.2); faceQuad(g, 'glow', f.side, f.plane, f.a0 + 0.3, f.a0 + 0.6, 11.6, 11.9, 0.04); }
  }
};
/** Lantai menara & skybridge: muka atas grating, sisi & bawah panel gelap + lampu sorot bawah (ruang bawah 5.4). */
EMIT.x_slab = (g, b) => {
  g.color(C.grate); topQuad(g, 'grate', b.x[0], b.z[0], b.x[1], b.z[1], b.y[1], 3);
  g.color(0x3e454d); bottomQuad(g, 'steel', b.x[0], b.z[0], b.x[1], b.z[1], b.y[0], 4);
  for (const f of faces(b)) { g.color(0x4a5159); faceQuad(g, 'steel', f.side, f.plane, f.a0, f.a1, b.y[0], b.y[1], 0); }
  g.color(C.yellow, 0.9);
  for (const f of faces(b)) faceQuad(g, 'paint', f.side, f.plane, f.a0, f.a1, b.y[0] + 0.05, b.y[0] + 0.2, 0.02);
  // lampu bawah menara/skybridge
  for (let x = b.x[0] + 4; x < b.x[1] - 2; x += 9) for (let z = b.z[0] + 4; z < b.z[1] - 2; z += 9) ceilingLight(g, x, z, b.y[0], 2.4, true, 0.45);
};
/** Konsol radar / meja operasi di bawah kaca: badan gelap miring, layar menghadap ke dalam ruangan, tombol menyala. */
EMIT.x_console = (g, b, rng) => {
  const [x0, x1] = b.x, [z0, z1] = b.z, y0 = b.y[0], y1 = b.y[1];
  const S = AP_SHAPE.consoleSlope, B = AP_SHAPE.consoleBack;                          // = collider hull (layout.apColShape)
  g.color(0x2a2f36); g.box('paint', x0, y0, z0, x1, y1 - S, z1, { skip: { ny: true } });
  // permukaan miring menghadap ke dalam (+Z): dari z1 (rendah) ke z0 (tinggi)
  g.color(0x353b43); quadO(g, 'paint', [x0, y1 - S, z1], [x1, y1 - S, z1], [x1, y1, z0 + B], [x0, y1, z0 + B], [0, 1, 0.3]);
  g.box('paint', x0, y1 - S, z0, x1, y1, z0 + B);
  for (let x = x0 + 0.6; x < x1 - 1.2; x += 2.2) {
    const k = Math.floor(rng() * 8), u0 = (k % 4) / 4, v0 = k < 4 ? 0.5 : 0;
    g.color(0xffffff, 1.1);
    g.quad('screen', [x, y1 - 0.48, z1 - 0.15], [x + 1.6, y1 - 0.48, z1 - 0.15], [x + 1.6, y1 - 0.02, z0 + 0.6], [x, y1 - 0.02, z0 + 0.6],
      [u0, v0, u0 + 0.25, v0, u0 + 0.25, v0 + 0.5, u0, v0 + 0.5]);
    g.color(rng() < 0.5 ? 0x5aff8a : C.amber, 2.0); g.boxC('glow', x + 0.4, y1 - 0.62, z1 + 0.02, 0.12, 0.06, 0.04);
  }
  lamp((x0 + x1) / 2, y1 + 1, z1 + 1.5, 3, 0.35);
};
/** Rak server: hitam, baris LED berkedip (statis), pintu kisi. */
EMIT.x_server = (g, b, rng) => {
  g.color(0x16181b); solid(g, 'paint', b);
  for (const f of faces(b)) {
    for (let y = b.y[0] + 0.6; y < b.y[1] - 0.4; y += 0.45) {
      g.color(0x2a2e33); faceQuad(g, 'metal', f.side, f.plane, f.a0 + 0.2, f.a1 - 0.2, y, y + 0.32, 0.02);
      for (let s = f.a0 + 0.35; s < f.a1 - 0.3; s += 0.35) if (rng() < 0.55) { g.color(rng() < 0.7 ? 0x4aff7a : 0x5ab8ff, 2.2); faceQuad(g, 'glow', f.side, f.plane, s, s + 0.08, y + 0.12, y + 0.2, 0.03); }
    }
  }
};
/** Loker baja kantor operasi: pintu berkisi, label. */
EMIT.x_locker = (g, b) => {
  g.color(0x6f7882); solid(g, 'steel', b);
  for (const f of faces(b)) for (let s = f.a0 + 0.05; s < f.a1 - 0.5; s += 0.75) {
    g.color(0x4f575f); faceQuad(g, 'metal', f.side, f.plane, s + 0.03, s + 0.05, b.y[0] + 0.2, b.y[1] - 0.3, 0.02);
    g.color(0x2c3137); for (let y = b.y[1] - 1.2; y < b.y[1] - 0.5; y += 0.18) faceQuad(g, 'metal', f.side, f.plane, s + 0.15, s + 0.6, y, y + 0.06, 0.02);
  }
};
/** Meja supervisor / operasi: daun meja + 2 monitor menyala. */
EMIT.x_desk = (g, b, rng) => {
  const [x0, x1] = b.x, [z0, z1] = b.z, y0 = b.y[0], y1 = b.y[1];
  const I = AP_SHAPE.deskInset, T = AP_SHAPE.deskTop;                                 // = 2 balok collider (layout.apColShape)
  g.color(0x3a3f46); g.box('paint', x0 + I, y0, z0 + I, x1 - I, y1 - T, z1 - I, { skip: { ny: true } });
  g.color(0x5c4632); g.box('wood', x0, y1 - T, z0, x1, y1, z1);
  for (const x of [x0 + 1.2, x1 - 2.2]) {
    const k = Math.floor(rng() * 8), u0 = (k % 4) / 4, v0 = k < 4 ? 0.5 : 0;
    g.color(0x1b1e22); g.box('metal', x, y1, z0 + 0.6, x + 1, y1 + 0.7, z0 + 0.75);
    g.color(0xffffff, 1.1); g.quad('screen', [x + 0.05, y1 + 0.08, z0 + 0.76], [x + 0.95, y1 + 0.08, z0 + 0.76], [x + 0.95, y1 + 0.65, z0 + 0.76], [x + 0.05, y1 + 0.65, z0 + 0.76],
      [u0, v0, u0 + 0.25, v0, u0 + 0.25, v0 + 0.5, u0, v0 + 0.5]);
  }
};
/** Kusen jendela panoramik: baja gelap. */
EMIT.x_mullion = (g, b) => { g.color(0x2a2f35); solid(g, 'metal', b); };
/** Dinding kaca tahan peluru skybridge: kaca + kusen tegak tiap ±4 u + list atas/bawah. */
EMIT.x_glassS = (g, b) => {
  const alongX = b.x[1] - b.x[0] >= b.z[1] - b.z[0];
  // ujung kaca 0.01 di dalam kusen ujung (dulu muka ujung sebidang dengan kusen → kaca berkedip di atas kusen)
  g.color(C.glassTint); g.box('glass', b.x[0] + (alongX ? 0.01 : 0.1), b.y[0], b.z[0] + (alongX ? 0.1 : 0.01), b.x[1] - (alongX ? 0.01 : 0.1), b.y[1], b.z[1] - (alongX ? 0.1 : 0.01));
  g.color(0x2a2f35);
  const a0 = alongX ? b.x[0] : b.z[0], a1 = alongX ? b.x[1] : b.z[1], n = Math.max(1, Math.round((a1 - a0) / 4));
  for (let i = 0; i <= n; i++) {
    const s = Math.min(a1 - 0.08, Math.max(a0 + 0.08, a0 + (i / n) * (a1 - a0)));
    if (alongX) g.box('metal', s - 0.08, b.y[0], b.z[0], s + 0.08, b.y[1], b.z[1]); else g.box('metal', b.x[0], b.y[0], s - 0.08, b.x[1], b.y[1], s + 0.08);
  }
  if (alongX) { g.box('metal', b.x[0], b.y[0], b.z[0], b.x[1], b.y[0] + 0.25, b.z[1]); g.box('metal', b.x[0], b.y[1] - 0.15, b.z[0], b.x[1], b.y[1], b.z[1]); }
  else { g.box('metal', b.x[0], b.y[0], b.z[0], b.x[1], b.y[0] + 0.25, b.z[1]); g.box('metal', b.x[0], b.y[1] - 0.15, b.z[0], b.x[1], b.y[1], b.z[1]); }
};
/** Tembok parit terowongan: beton + tutup kuning-hitam. Tutup menjorok 0.01 ke luar di keempat sisi & muka atas beton dilewati: dulu
 *  sisi tutup (0.01 u terbawah) sebidang dengan sisi beton → z-fighting pita tipis di bibir tembok (QA MAP-03). */
EMIT.x_parapet = (g, b) => {
  g.color(0xb2ada3); solid(g, 'conc', b, { sub: 3, skip: { py: true } });
  g.color(0xffffff);
  g.box('hazard', b.x[0] - 0.01, b.y[1] - 0.01, b.z[0] - 0.01, b.x[1] + 0.01, b.y[1] + 0.01, b.z[1] + 0.01, { uvScale: 1 });
};
/** Matras pendaratan drop: garis hazard. */
EMIT.x_mat = (g, b) => { g.color(0xffffff); g.box('hazard', b.x[0], b.y[0], b.z[0], b.x[1], b.y[1], b.z[1], { skip: { ny: true } }); };
/** Kereta bagasi (cadangan gaya). */
EMIT.x_cart = (g, b, rng) => crate(g, b, rng, false);

// ───────────────────────── hangar: rangka atap, skylight, lampu, papan
function emitHangarExtras(g: Geo) {
  // rangka atap (di atas kepala: bawah atap 7.6, rangka 6.8…7.6 — catwalk Y 0 + karakter 5 + lompat 1.38 < 6.8)
  g.color(0x3a4048);
  for (let z = -56; z <= -26; z += 6) {
    g.box('metal', -46, 7.2, z - 0.15, 46, 7.6, z + 0.15);
    for (let x = -44; x < 44; x += 4) {
      const len = Math.hypot(4, 0.4), ang = Math.atan2(0.4, 4) * (Math.round(x / 4) % 2 ? 1 : -1);
      g.push(new THREE.Matrix4().makeRotationZ(ang).setPosition(x + 2, 7.0, z));
      g.box('metal', -len / 2, -0.06, -0.06, len / 2, 0.06, 0.06);
      g.pop();
    }
    g.box('metal', -46, 6.85, z - 0.1, 46, 7.0, z + 0.1);
  }
  // bingkai & palang skylight (Y 7.6…8.2)
  for (const sx of [-1, 1]) {
    const x0 = sx < 0 ? -28 : 12, x1 = sx < 0 ? -12 : 28;
    g.color(C.yellow, 0.85);
    g.box('paint', x0, 8.2, -50, x1, 8.4, -49.7); g.box('paint', x0, 8.2, -38.3, x1, 8.4, -38);
    g.color(0x30363d);
    for (let x = x0 + 4; x < x1; x += 4) g.box('metal', x - 0.1, 7.7, -50, x + 0.1, 8.1, -38);
  }
  // lampu gantung industri di bawah rangka
  for (const z of [-54, -44, -34]) for (const x of [-38, -26, -10, 10, 26, 38]) {
    if (Math.abs(Math.abs(x) - 20) < 6 && z === -44) continue;
    g.color(0x2a2d31); g.box('metal', x - 0.03, 6.2, z - 0.03, x + 0.03, 6.85, z + 0.03);
    g.prismY('metal', x, z, 0.55, 5.9, 6.2, 8, { rTop: 0.2 });
    g.color(0xfff1d6, 2.2); g.disc('glow', x, 5.89, z, 0.45, 8, -1);
    lamp(x, 3.5, z, 3.2, 0.75);
  }
  // papan nama di atas pintu tengah (muka luar, menghadap helipad) & di dinding dalam Selatan
  signQuad(g, 'n', -22, -8, 8, 6.2, 7.5, SIGN_UV.hangar, 0.06);
  signQuad(g, 'n', -58, -10, 10, 3.2, 5.0, SIGN_UV.hangar, 0.06, 0.9);
  // kabel tebal di lantai (datar) dari pilar reaktor ke dinding Selatan
  g.color(0x141618);
  for (const r of REACTORS) for (const dx of [-1.2, 1.2]) g.box('metal', r.x + dx - 0.12, -5, -57.9, r.x + dx + 0.12, -4.88, r.z - r.r * 0.9);
}

/** Pilar inti reaktor (oktagon collider): alas baja, panel energi cyan berdenyut di tiap sisi dengan rangka sangkar gelap, cincin baja,
 *  tutup ventilasi menembus skylight. */
function emitReactors(g: Geo) {
  const ph = Math.PI / 8;
  for (const r of REACTORS) {
    g.color(0x3a4149); g.prismY('steel', r.x, r.z, r.r, r.y0, r.y0 + 1.4, 8, { phase: ph, top: false });
    g.color(C.reactor, 1.0); g.prismY('reactor', r.x, r.z, r.r, r.y0 + 1.4, 6.6, 8, { phase: ph, top: false, uvScale: 1 / (2 * Math.PI * r.r), vScale: 1 / 8 });
    g.color(0x3a4149); g.prismY('steel', r.x, r.z, r.r, 6.6, r.y1, 8, { phase: ph });
    // sangkar: tiang di tiap sudut oktagon + cincin
    g.color(C.cage);
    for (let i = 0; i < 8; i++) {
      const a = ph + (i / 8) * Math.PI * 2, x = r.x + Math.cos(a) * (r.r - 0.05), z = r.z + Math.sin(a) * (r.r - 0.05);
      g.pushAt(x, 0, z, -a);
      g.box('metal', -0.1, r.y0 + 1.4, -0.16, 0.1, 6.6, 0.16);
      g.pop();
    }
    for (const y of [-2.2, 0.6, 3.4]) g.prismY('metal', r.x, r.z, r.r + 0.06, y, y + 0.35, 8, { phase: ph });
    // ventilasi & cincin menyala di puncak (di atas atap)
    g.color(0x22262b); g.prismY('metal', r.x, r.z, r.r * 0.55, r.y1, r.y1 + 0.5, 8, { phase: ph });
    // cincin menyala di kaki ventilasi (dulu Y 9.0…9.15 jari-jari 0.62r = terkubur di dalam pilar, tak pernah terlihat)
    g.color(C.reactor, 1.6); g.prismY('glow', r.x, r.z, r.r * 0.62, r.y1, r.y1 + 0.15, 8, { phase: ph });
    // garis bahaya melingkar di lantai
    g.color(C.yellow, 0.95);
    for (let i = 0; i < 16; i++) {
      const a0 = (i / 16) * Math.PI * 2, a1 = ((i + 0.5) / 16) * Math.PI * 2, R0 = r.r + 0.6, R1 = r.r + 1.0;
      quadO(g, 'paint', [r.x + Math.cos(a0) * R0, -4.985, r.z + Math.sin(a0) * R0], [r.x + Math.cos(a0) * R1, -4.985, r.z + Math.sin(a0) * R1],
        [r.x + Math.cos(a1) * R1, -4.985, r.z + Math.sin(a1) * R1], [r.x + Math.cos(a1) * R0, -4.985, r.z + Math.sin(a1) * R0], [0, 1, 0]);
    }
  }
}

// ───────────────────────── VTOL tiltrotor (kabin bisa dimasuki: lantai 0.3, ruang dalam 5.2)
function emitVtol(g: Geo) {
  const body = 0x939caa, dark = 0x5a616c;
  // lantai kabin (lantai baja beralur di dalam) + lambung bawah
  g.color(0x30353b); g.box('vtol', -7, 0, -3.6, 16, 0.3, 7.6, { skip: { ny: true, py: true } });
  g.color(0x4c535c); topQuad(g, 'grate', -7, -2.8, 16, 6.8, 0.305, 3);
  g.color(0x30353b); topQuad(g, 'vtol', -2, 6.8, 4, 7.6, 0.3, 2);                  // ambang pintu samping
  // dinding samping & atap (luar abu militer, dalam lebih gelap + kursi lipat + lampu merah)
  g.color(body);
  g.box('vtol', -7, 0.3, -3.6, 16, 5.5, -2.8, { sub: 3 });
  g.box('vtol', -7, 0.3, 6.8, -2, 5.5, 7.6, { sub: 3 });
  g.box('vtol', 4, 0.3, 6.8, 16, 5.5, 7.6, { sub: 3 });
  g.box('vtol', -7, 5.5, -3.6, 16, 6, 7.6, { sub: 3 });
  // garis panel & jendela bulat kecil (di atas pinggang), pintu samping berbingkai hazard
  g.color(dark);
  // garis panel; x 2 di sisi Utara = di tengah pintu samping (dulu garis gelap tegak melayang di lubang pintu) → dilewati
  // lapis hiasan sisi (jarak antarlapis ≥ 0.01, dulu garis panel & sponson sama-sama 0.02 → z-fighting): sponson 0.02, garis panel 0.03,
  // pita kuning 0.04, stensil & bingkai pintu 0.05
  for (const z of [-3.6, 7.6]) for (const x of [-4, 2, 8, 13]) if (z < 0 || x < -2 || x > 4) faceQuad(g, 'metal', z < 0 ? 's' : 'n', z, x - 0.04, x + 0.04, 0.3, 5.5, 0.03);
  g.color(0x1c2630);
  for (const x of [-5, 0.5, 7, 11.5]) {
    faceQuad(g, 'glass', 's', -3.6, x - 0.5, x + 0.5, 3.4, 4.3, 0.025);
    if (x < -2 || x > 4) faceQuad(g, 'glass', 'n', 7.6, x - 0.5, x + 0.5, 3.4, 4.3, 0.025);
  }
  g.color(0xffffff);
  // bingkai pintu hazard di muka dinding samping kusen (dulu ±0.2 menjorok ke lubang pintu: strip melayang tanpa dinding di belakangnya)
  for (const [a0, a1] of [[-2.4, -2], [4, 4.4]] as const) faceQuad(g, 'hazard', 'n', 7.6, a0, a1, 0.3, 5.5, 0.05, 1);
  // interior: kursi lipat merah di kedua dinding, jaring kargo, lampu merah redup
  for (const z of [-2.8, 6.8]) for (let x = -5.5; x < 15; x += 1.6) {
    if (z > 0 && x > -3 && x < 9) continue;
    g.color(0x8a2a24);
    const zi = z < 0 ? z : z - 0.55;
    g.box('paint', x, 1.7, zi, x + 1.2, 1.82, zi + 0.55);
    g.box('paint', x, 1.82, z < 0 ? z : z - 0.08, x + 1.2, 2.9, z < 0 ? z + 0.08 : z);
  }
  g.color(0xff5a3a, 1.1);
  for (const x of [-3, 4, 11]) for (const z of [-1.8, 5.8]) g.boxC('glow', x, 5.47, z, 0.9, 0.05, 0.16);
  lamp(4, 3.5, 2, 3, 0.4);
  // hidung/kokpit (hull VT_NOSE): loft 3 penampang, kaca kokpit di muka atas depan
  const S = VTOL_NOSE;
  const P = (i: number, z: 0 | 1, y: 0 | 1): V3 => [S[i][0], y ? S[i][4] : S[i][3], z ? S[i][2] : S[i][1]];
  for (let i = 0; i < S.length - 1; i++) {
    const a = i, c = i + 1;
    g.color(body);
    g.quad('vtol', P(c, 0, 1), P(c, 1, 1), P(a, 1, 1), P(a, 0, 1));                 // atas
    g.quad('vtol', P(a, 0, 0), P(a, 1, 0), P(c, 1, 0), P(c, 0, 0));                 // bawah
    g.quad('vtol', P(a, 1, 0), P(a, 1, 1), P(c, 1, 1), P(c, 1, 0));                 // sisi Utara (+Z)
    g.quad('vtol', P(c, 0, 0), P(c, 0, 1), P(a, 0, 1), P(a, 0, 0));                 // sisi Selatan (−Z)
  }
  const n = S.length - 1;
  g.color(body); quadO(g, 'vtol', P(n, 0, 0), P(n, 0, 1), P(n, 1, 1), P(n, 1, 0), [-1, 0, 0]);   // ujung hidung (menghadap −X)
  // sekat kokpit di ujung depan kabin (menghadap +X ke DALAM kabin). Dulu urutan titiknya menghadap −X → di-cull dari dalam kabin:
  // pemain di kabin melihat tembus ke helipad lewat hidung, padahal hull kokpit menahan gerak & peluru (dinding tak terlihat).
  g.color(0x454c55); quadO(g, 'vtol', P(0, 1, 0), P(0, 1, 1), P(0, 0, 1), P(0, 0, 0), [1, 0, 0]);
  // pintu kokpit tertutup + jendela intip gelap (hiasan, sedikit di depan sekat)
  g.color(0x5d6670); quadO(g, 'metal', [-6.97, 0.3, 0.8], [-6.97, 4.6, 0.8], [-6.97, 4.6, 3.2], [-6.97, 0.3, 3.2], [1, 0, 0]);
  g.color(0x141c24); quadO(g, 'metal', [-6.95, 3.1, 1.45], [-6.95, 4.0, 1.45], [-6.95, 4.0, 2.55], [-6.95, 3.1, 2.55], [1, 0, 0]);
  g.color(0xffffff);
  // tiang bingkai berhenti di bawah palang atas (dulu tumpang di sudut: UV pita beda → kedip tekstur)
  for (const z of [0.6, 3.2]) quadO(g, 'hazard', [-6.96, 0.3, z], [-6.96, 4.6, z], [-6.96, 4.6, z + 0.2], [-6.96, 0.3, z + 0.2], [1, 0, 0]);
  quadO(g, 'hazard', [-6.96, 4.6, 0.6], [-6.96, 4.8, 0.6], [-6.96, 4.8, 3.4], [-6.96, 4.6, 3.4], [1, 0, 0]);
  // kaca kokpit: sedikit di luar muka atas & sisi penampang 1→2 bagian atas
  const lerp = (p: V3, q: V3, t: number): V3 => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t];
  const off = (p: V3, d: V3): V3 => [p[0] + d[0], p[1] + d[1], p[2] + d[2]];
  g.color(0x2c3c4c);
  {
    const a0 = P(1, 0, 1), a1 = P(1, 1, 1), c0 = P(2, 0, 1), c1 = P(2, 1, 1);
    g.quad('metal', off(lerp(c0, a0, 0.1), [0, 0.03, 0]), off(lerp(c1, a1, 0.1), [0, 0.03, 0]), off(lerp(a1, c1, 0.15), [0, 0.03, 0]), off(lerp(a0, c0, 0.15), [0, 0.03, 0]));
    for (const zs of [0, 1] as const) {
      const top0 = P(1, zs, 1), top1 = P(2, zs, 1), bot0 = P(1, zs, 0), bot1 = P(2, zs, 0);
      const m0 = lerp(bot0, top0, 0.62), m1 = lerp(bot1, top1, 0.62), d: V3 = [0, 0, zs ? 0.03 : -0.03];
      quadO(g, 'metal', off(m0, d), off(m1, d), off(lerp(top1, m1, 0.1), d), off(lerp(top0, m0, 0.1), d), [0, 0.3, zs ? 1 : -1]);
    }
  }
  // probe pengisian bahan bakar & lampu navigasi
  g.color(0x2a2d31); g.box('metal', -15.6, 3.0, 1.9, -14.9, 3.2, 2.1);
  g.color(0xff2a2a, 2.4); g.boxC('glow', -7, 5.9, -3.65, 0.25, 0.25, 0.1);
  g.color(0x2aff5a, 2.4); g.boxC('glow', -7, 5.9, 7.65, 0.25, 0.25, 0.1);
  // punuk badan atas (di atas atap: tak terjangkau, tanpa collider) — siluet pesawat, bukan kotak
  g.color(body);
  g.extrude('vtol', [[-2.6, 6], [6.6, 6], [5.4, 7.0], [3.8, 7.5], [0.4, 7.5], [-1.4, 7.0]], 'zy', -6.2, 12.5, { uvScale: 1, caps: false });
  for (const [x0, x1] of [[-6.2, -7.6], [12.5, 15.4]] as const) {      // ujung punuk meruncing ke depan & belakang
    const tip: V3 = [x1, 6.05, 2], out: V3 = [Math.sign(x1 - x0), 0.3, 0];
    const ring: V3[] = [[x0, 6, -2.6], [x0, 7.0, -1.4], [x0, 7.5, 0.4], [x0, 7.5, 3.8], [x0, 7.0, 5.4], [x0, 6, 6.6]];
    for (let i = 0; i < ring.length - 1; i++) triO(g, 'vtol', ring[i], ring[i + 1], tip, out);
  }
  // pita kuning & sponson roda gelap di sisi bawah, badan bawah gelap
  for (const z of [-3.6, 7.6]) {
    const side: Side = z < 0 ? 's' : 'n';
    // sisi Utara dipotong di pintu samping (D2 x −2…4): dulu panel gelap 0.3…1.7 menutupi lubang pintu dari luar (tanpa collider)
    g.color(0x4a5059);
    if (side === 's') faceQuad(g, 'vtol', side, z, -7, 16, 0.3, 1.7, 0.02, 1);
    else { faceQuad(g, 'vtol', side, z, -7, -2, 0.3, 1.7, 0.02, 1); faceQuad(g, 'vtol', side, z, 4, 16, 0.3, 1.7, 0.02, 1); }
    g.color(C.yellow, 0.9);
    if (side === 's') faceQuad(g, 'paint', side, z, -7, 16, 1.7, 1.95, 0.04);
    else { faceQuad(g, 'paint', side, z, -7, -2, 1.7, 1.95, 0.04); faceQuad(g, 'paint', side, z, 4, 16, 1.7, 1.95, 0.04); }
  }
  // sayap tinggi (balok VT_WING) dengan tepi meruncing di dalam tapak
  g.color(0xa2abb7); g.box('vtol', -2, 6, -15, 7, 6.8, 19, { sub: 3 });
  // tepi depan sayap: 0.01 di luar muka bawah/atas/ujung sayap (dulu sebidang → z-fighting metal ↔ vtol di bawah sayap, zona A; QA MAP-03)
  g.color(0x6a717c); g.box('metal', -2.05, 5.99, -15.01, -1.6, 6.81, 19.01);
  g.color(0x5a616c); g.box('vtol', 5.4, 6.05, -14, 7.05, 6.5, -4); g.box('vtol', 5.4, 6.05, 8, 7.05, 6.5, 18);   // flap
  g.color(dark); for (const z of [-10, -4, 10, 14]) g.box('metal', -2, 6.79, z - 0.05, 7, 6.82, z + 0.05);
  // nacelle (hull oktagon) + kubah rotor + lampu ujung
  for (const nc of NACELLES) {
    g.color(0x8a93a0); g.prismY('vtol', nc.x, nc.z, nc.r, nc.y0, nc.y1, 8, { phase: Math.PI / 8, bottom: true });
    g.color(0x30353c); g.prismY('metal', nc.x, nc.z, nc.r + 0.03, nc.y0 + 0.8, nc.y0 + 1.1, 8, { phase: Math.PI / 8, top: false });
    g.color(0x2a2f35); g.prismY('metal', nc.x, nc.z, nc.r * 0.9, nc.y1 - 1.2, nc.y1 - 1.0, 8, { phase: Math.PI / 8, top: false });
    g.color(0x3a4048); g.prismY('metal', nc.x, nc.z, 0.6, nc.y1, nc.y1 + 0.45, 8, { rTop: 0.25 });
    g.color(nc.z < 0 ? 0xff2a2a : 0x2aff5a, 2.4); g.boxC('glow', nc.x, nc.y0 + 0.2, nc.z + (nc.z < 0 ? -nc.r : nc.r), 0.25, 0.25, 0.1);
  }
  // ekor: sirip tegak + stabilizer (balok VT_FIN / VT_STAB)
  g.color(body); g.box('vtol', 13, 6, 1, 16, 9.6, 3); g.color(0xa2abb7); g.box('vtol', 13, 9.6, -5, 17, 10, 9);
  g.color(0xb8382c); g.box('paint', 13.6, 8.2, 0.98, 15.4, 9.0, 3.02);                 // pita merah sirip
  g.color(0xff2a2a, 2.2); g.boxC('glow', 16.9, 9.8, 2, 0.12, 0.2, 0.2);
  // roda pendarat (di dalam tapak lambung, sisi luar bawah)
  g.color(0x141516);
  // menonjol 0.03 dari sisi lambung (dulu muka luar sebidang dengan sisi lantai kabin → z-fighting)
  for (const x of [-4, 10]) for (const z of [-3.63, 7.13]) g.box('paint', x - 0.6, 0, z, x + 0.6, 0.3, z + 0.5);
  // stensil "A-01" di badan
  signQuad(g, 's', -3.6, 7.5, 12.5, 4.4, 5.2, SIGN_UV.stencilA, 0.05, 0.85);
}

// ───────────────────────── menara, skybridge: lampu langit-langit, radar, antena, papan
function emitTowerExtras(g: Geo) {
  for (const sx of [-1, 1]) {
    const x0 = sx < 0 ? -50 : 22, x1 = sx < 0 ? -22 : 50, cx = (x0 + x1) / 2;
    // lampu langit-langit dalam ruang
    for (const z of [38, 46, 53]) for (const x of [cx - 8, cx, cx + 8]) ceilingLight(g, x, z, 12, 3, true, 0.55);
    // papan nama di muka Selatan (atas kaca) & muka luar ujung
    signQuad(g, 's', 31, cx - 7, cx + 7, 12.0, 12.55, sx < 0 ? SIGN_UV.atc : SIGN_UV.ops, 0.06);
    // pagar atap & antena
    g.color(C.yellow, 0.9);
    for (const [ax0, az0, ax1, az1] of [[x0 - 1, 31, x1 + 1, 31.15], [x0 - 1, 56.85, x1 + 1, 57], [x0 - 1, 31, x0 - 0.85, 57], [x1 + 0.85, 31, x1 + 1, 57]] as const)
      g.box('paint', ax0, 12.6, az0, ax1, 13.5, az1);
    g.color(0x3a4048);
    if (sx < 0) {     // ATC: tiang radar (piringan berputar = mesh animasi di build.ts) + kubah cuaca
      g.prismY('metal', cx, 46, 0.35, 12.6, 16.2, 8);
      g.color(0xe8eaec); g.prismY('paint', cx + 8, 40, 1.4, 12.6, 13.4, 12); g.prismY('paint', cx + 8, 40, 1.4, 13.4, 14.6, 12, { rTop: 0.2 });
      g.color(0xff2a2a, 2.4); g.boxC('glow', cx, 16.35, 46, 0.3, 0.3, 0.3);
    } else {          // Kantor Operasi: antena kisi + parabola statis
      g.prismY('metal', cx + 6, 50, 0.25, 12.6, 18, 6);
      g.color(0xff2a2a, 2.4); g.boxC('glow', cx + 6, 18.1, 50, 0.3, 0.3, 0.3);
      g.color(0xe8eaec); g.prismY('paint', cx - 6, 44, 1.6, 13.4, 13.9, 14, { rTop: 0.6 }); g.color(0x3a4048); g.prismY('metal', cx - 6, 44, 0.3, 12.6, 13.4, 6);
    }
    lamp(cx, 9, 44, 6, 0.5);
  }
  // skybridge: lampu atap + lantai, papan "APEX SKYPORT" di sisi Selatan atap
  for (let x = -18; x <= 18; x += 6) ceilingLight(g, x, 46, 11.6, 2.4, false, 0.4);
  signQuad(g, 's', 39.95, -10, 10, 11.65, 12.6, SIGN_UV.apex, 0.06);
  // tiang bendera angin (kantong angin) di sudut Utara
  for (const sx of [-1, 1]) {
    g.color(0xd8dde2); g.box('metal', sx * 87.8 - 0.1, 1.2, 58.6, sx * 87.8 + 0.1, 7.5, 58.8);
    g.color(0xff6a2a); g.boxC('paint', sx * 87.8 - sx * 1.0, 7.1, 58.7, 2.0, 0.5, 0.5);
  }
}

// ───────────────────────── tangga & pagar miring
function emitStairs(g: Geo) {
  for (const s of AP_D2_STAIRS) {
    const tunnel = s.id.startsWith('R_T'), vtol = s.id === 'R_VT' || s.id === 'R_VD';
    const along = s.top - s.foot, rise = s.y1 - s.y0, [c0, c1] = s.cross;
    if (vtol) {           // ramp kargo & baji ambang pintu samping: pelat baja + garis hazard (sumbu naik X atau Z D2)
      g.color(0x5a626c);
      const P = (a: number, y: number, c: number): V3 => (s.axis === 'x' ? [a, y, c] : [c, y, a]);
      quadO(g, 'vtol', P(s.foot, s.y0 + 0.01, c0), P(s.foot, s.y0 + 0.01, c1), P(s.top, s.y1 + 0.01, c1), P(s.top, s.y1 + 0.01, c0), [0, 1, 0]);
      // sisi baji ramp (dulu tidak ada: dari samping tampak celah 0…0.3 u di bawah tepi ramp, padahal collider prisma padat)
      g.color(0x3e454e);
      for (const [c, sgn] of [[c0, -1], [c1, 1]] as const) {
        triO(g, 'vtol', P(s.foot, s.y0, c), P(s.top, s.y0, c), P(s.top, s.y1 + 0.01, c), s.axis === 'x' ? [0, 0, sgn] : [sgn, 0, 0]);
      }
      g.color(0xffffff);
      for (const c of [c0 + 0.3, c1 - 0.7]) quadO(g, 'hazard', P(s.foot, 0.03, c), P(s.foot, 0.03, c + 0.4), P(s.top, s.y1 + 0.03, c + 0.4), P(s.top, s.y1 + 0.03, c), [0, 1, 0]);
      continue;
    }
    if (tunnel) {         // ramp beton bergaris + dinding samping (tembok parit)
      g.color(0xa39f96);
      const y0 = s.y0, y1 = s.y1;
      quadO(g, 'conc', [s.foot, y0, c1], [s.foot, y0, c0], [s.top, y1, c0], [s.top, y1, c1], [0, 1, 0], [s.foot, c1, s.foot, c0, s.top, c0, s.top, c1], 6, 2);
      g.color(C.yellow, 0.9);
      for (const c of [c0 + 0.25, c1 - 0.45]) quadO(g, 'paint', [s.foot, y0 + 0.02, c + 0.2], [s.foot, y0 + 0.02, c], [s.top, y1 + 0.02, c], [s.top, y1 + 0.02, c + 0.2], [0, 1, 0]);
      continue;
    }
    // tangga baja: anak tangga grating + pinggir baja
    const steps = Math.max(2, Math.round(rise / 0.3)), run = along / steps;
    for (let i = 0; i < steps; i++) {
      const a = s.foot + run * i, c = a + run, yTop = s.y0 + rise * (i + 1) / steps;
      g.color(i % 2 ? 0x7c848e : 0x88909a);
      if (s.axis === 'z') g.box('deck', c0, s.y0, Math.min(a, c), c1, yTop, Math.max(a, c), { skip: { ny: true } });
      else g.box('deck', Math.min(a, c), s.y0, c0, Math.max(a, c), yTop, c1, { skip: { ny: true } });
      g.color(C.yellow, 0.95);
      // pita kuning: 0.012 di atas anak tangga & 0.01 di dalam sisinya (dulu +0.005 & sisi sebidang → z-fighting pita ↔ anak tangga)
      if (s.axis === 'z') g.box('paint', c0 + 0.01, yTop - 0.02, Math.min(a, c) + (along > 0 ? run - 0.12 : 0), c1 - 0.01, yTop + 0.012, Math.min(a, c) + (along > 0 ? run : 0.12), { skip: { ny: true } });
      else g.box('paint', Math.min(a, c) + (along > 0 ? run - 0.12 : 0), yTop - 0.02, c0 + 0.01, Math.min(a, c) + (along > 0 ? run : 0.12), yTop + 0.012, c1 - 0.01, { skip: { ny: true } });
    }
  }
  // pagar miring (collider tipis = rel ini) + tiang ke ramp
  for (const r of AP_SLOPED_RAILS) {
    const [ax, az] = toD2(r.a[0], r.a[2]), [bx, bz] = toD2(r.b[0], r.b[2]);
    const A: V3 = [ax, r.a[1], az], Bv: V3 = [bx, r.b[1], bz];
    const dx = Bv[0] - A[0], dy = Bv[1] - A[1], dz = Bv[2] - A[2], len = Math.hypot(dx, dy, dz);
    const yaw = Math.atan2(-dz, dx), pitch = Math.atan2(dy, Math.hypot(dx, dz));
    g.color(C.yellow);
    g.push(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0, yaw, pitch, 'YZX')).setPosition(A[0], A[1], A[2]));
    const hr = AP_SHAPE.handrail / 2;   // penampang = collider (shared.beamCollider)
    g.box('paint', 0, -hr, -hr, len, hr, hr);
    g.pop();
    const n = Math.max(2, Math.round(len / 2.4));
    for (let i = 0; i <= n; i++) {
      const t = i / n, x = A[0] + dx * t, y = A[1] + dy * t, z = A[2] + dz * t;
      g.box('paint', x - 0.05, y - 1.1, z - 0.05, x + 0.05, y, z + 0.05);
    }
  }
}

// ───────────────────────── lampu sorot dek & bunker
function emitLights(g: Geo) {
  // lampu dalam bunker (langit-langit 8.4)
  for (const sx of [-1, 1]) {
    for (const z of [-18, -8, 0, 8, 18]) ceilingLight(g, sx * 83.5, z, 8.4, 3, false, 0.6);
    for (const z of [-10, 10]) ceilingLight(g, sx * 70, z, 8.4, 3, false, 0.5);
  }
  // lampu sorot di dinding hangar luar (menghadap helipad) & dinding menara inti
  for (const x of [-40, -16, 16, 40]) { g.color(0xfff2d8, 2.0); g.boxC('glow', x, 5.2, -21.9, 1.2, 0.35, 0.12); lamp(x, 3.5, -19, 4, 0.55); }
  for (const x of [-56, -36, 36, 56]) lamp(x, 2.5, 44, 4, 0.45);
  // terowongan: lampu di bawah atap
  for (const sx of [-1, 1]) for (const x of [56, 50]) { g.color(0xfff0d0, 2.0); g.boxC('glow', sx * x, 3.35, -52, 1.2, 0.08, 0.3); lamp(sx * x, 0, -52, 2.5, 0.6); }
}

/** Dispatcher balok D2. Gaya tanpa emiter khusus → balok baja polos. Massa dek & VTOL digambar fungsi khusus. */
function emitBox(g: Geo, b: D2Box, rng: Rng) {
  if (b.style === 'hidden' || b.style === 'x_mass' || b.style === 'x_vtol') return;
  const f = EMIT[b.style];
  if (f) { f(g, b, rng); return; }
  g.color(C.steel); solid(g, 'steel', b);
}

/** Semua geometri statis map dalam D2 (Geo harus sudah di-push putaran D2 → game). LAMPS diisi ulang. */
export function emitApex(g: Geo) {
  LAMPS.length = 0;
  emitDeck(g);
  for (const b of AP_D2) emitBox(g, b, makeRng(hashStr(b.id)));
  emitHangarExtras(g);
  emitReactors(g);
  emitVtol(g);
  emitTowerExtras(g);
  emitStairs(g);
  emitLights(g);
  // decal: marka helipad, huruf zona A (landasan) & B (lantai hangar)
  g.color(0xffffff);
  g.quad('decalPad', [-19, 0.012, 25], [27, 0.012, 25], [27, 0.012, -21], [-19, 0.012, -21], [0, 1, 1, 1, 1, 0, 0, 0], 4, 4, [0, 1, 0]);
  const dec = (k: K, x: number, z: number, y: number, r: number) => g.quad(k, [x - r, y, z + r], [x + r, y, z + r], [x + r, y, z - r], [x - r, y, z - r], [0, 1, 1, 1, 1, 0, 0, 0], 1, 1, [0, 1, 0]);
  dec('decalA', 18, -9, 0.014, 3.6);
  dec('decalB', 7, -47, -4.986, 4.2);
}
