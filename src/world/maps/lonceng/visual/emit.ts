// src/world/maps/lonceng/visual/emit.ts — geometri bangunan & prop Lembah Lonceng (koordinat dunia, bucket per material = 1 draw call).
// Setiap balok denah (LC_BOXES) digambar sesuai gayanya DI DALAM tapak collider-nya (collider = visual; hiasan tipis ≤ 0.1 u menempel
// muka & hiasan di atas kepala dikecualikan): stasiun berplester & menara jam, kereta uap "Ekspres Natal", rumah fachwerk pastel, toko
// berjendela pajang, katedral granit berkaca patri, jembatan batu & jembatan kayu beratap, kios pasar, piramida Natal, rumah roti jahe,
// panggung kereta luncur, nutcracker, pondok kayu. Atap/kerucut/lonceng = hull yang SAMA dengan collider (emitHull). Salju di muka atas
// ditambahkan shader (SNOW_INJ) — geometri tidak perlu lapisan salju terpisah kecuali tumpukan tebal.
import * as THREE from 'three';
import type { Box } from '../../../MapData';
import { stairFrame } from '../../../MapData';
import type { Geo, V3 } from '../../steelyard/visual/geo';
import { hashStr } from '../../steelyard/visual/geo';
import { makeRng, type Rng } from '../../../../core/Rng';
import {
  BELL_PROFILE, CAROUSEL, FOUNTAIN, FOUNTAIN_JET, FOUNTAIN_SEG, LC_BALUS, LC_CATH_IN, LC_FIREPIT, LC_HORSE_PARTS, LC_HULLS, LC_LOCO_WHEELS,
  LC_RIDGE_OUT, LC_STAIRS, RINK, TREE_C, TREE_SEG, TREE_TIERS, lcBalusParts, lcCathLegW, lcCathTrusses, lcSleighProfile, type LcHull,
} from '../layout';
import { SIGN_UV } from './textures';
import { C, faceBox, faceQuad, garland, giftBox, icicles, lantern, stringLights, timberFrame, windowAt, wreath, type K, type Side } from './deco';

type Emit = (g: Geo, b: Box, rng: Rng) => void;
const EMIT: Partial<Record<string, Emit>> = {};
const SIDES: Side[] = ['n', 's', 'e', 'w'];

/** Bidang & rentang muka balok. */
function face(b: Box, side: Side): { plane: number; a0: number; a1: number } {
  const [x0, , z0] = b.min, [x1, , z1] = b.max;
  if (side === 's') return { plane: z0, a0: x0, a1: x1 };
  if (side === 'n') return { plane: z1, a0: x0, a1: x1 };
  if (side === 'w') return { plane: x0, a0: z0, a1: z1 };
  return { plane: x1, a0: z0, a1: z1 };
}
/** Papan atlas (SIGN_UV) di muka. */
function signQuad(g: Geo, side: Side, plane: number, a0: number, a1: number, y0: number, y1: number, r: readonly number[], out = 0.06) {
  const [u0, v0, u1, v1] = r;
  const P = (s: number, y: number): V3 => side === 's' ? [s, y, plane - out] : side === 'n' ? [s, y, plane + out] : side === 'w' ? [plane - out, y, s] : [plane + out, y, s];
  g.color(0xffffff, 1.0);
  // teks dibaca dari depan: muka s & e (menghadap −Z / +X) urutan a menurun
  if (side === 's' || side === 'e') g.quad('sign', P(a1, y0), P(a0, y0), P(a0, y1), P(a1, y1), [u0, v0, u1, v0, u1, v1, u0, v1]);
  else g.quad('sign', P(a0, y0), P(a1, y0), P(a1, y1), P(a0, y1), [u0, v0, u1, v0, u1, v1, u0, v1]);
}
/** Jendela kaca patri di muka: persegi (UV 0..1 penuh tekstur) + puncak lancip gotik; s = tengah, y0 = ambang, w × h (tanpa puncak). */
function stainedWindow(g: Geo, side: Side, plane: number, s: number, y0: number, w: number, h: number, out: number) {
  const P = (a: number, y: number): V3 => side === 's' ? [a, y, plane - out] : side === 'n' ? [a, y, plane + out] : side === 'w' ? [plane - out, y, a] : [plane + out, y, a];
  const a0 = s - w / 2, a1 = s + w / 2, y1 = y0 + h, yt = y1 + w * 0.55, vt = 1 + (w * 0.55) / h * 0.25;
  if (side === 's' || side === 'e') {
    g.quad('stained', P(a1, y0), P(a0, y0), P(a0, y1), P(a1, y1), [0, 0, 1, 0, 1, 1, 0, 1]);
    g.tri('stained', P(a1, y1), P(a0, y1), P(s, yt), [0, 1, 1, 1, 0.5, Math.min(1, vt)]);
  } else {
    g.quad('stained', P(a0, y0), P(a1, y0), P(a1, y1), P(a0, y1), [0, 0, 1, 0, 1, 1, 0, 1]);
    g.tri('stained', P(a0, y1), P(a1, y1), P(s, yt), [0, 1, 1, 1, 0.5, Math.min(1, vt)]);
  }
}
/** Lampu ke daftar bake (diisi emitter, dibaca build.ts). */
export const LAMPS: { x: number; y: number; z: number; r: number; v: number }[] = [];
const lamp = (x: number, y: number, z: number, r = 1.6, v = 0.85) => LAMPS.push({ x, y, z, r, v });

// ───────────────────────── stasiun
EMIT.l_station = (g, b, rng) => {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max;
  g.color(C.graniteDark); g.box('stone', x0, y0, z0, x1, 1.1, z1, { sub: 3 });
  g.color(0xf0e2c4); g.box('plaster', x0, 1.1, z0, x1, y1 - 0.5, z1, { sub: 3, skip: { ny: true } });
  g.color(C.granite); g.box('stone', x0 - 0.05, y1 - 0.5, z0 - 0.05, x1 + 0.05, y1, z1 + 0.05, { skip: { ny: true } });
  // sudut granit (quoin) & jendela melengkung bersinar di muka Utara/Selatan
  for (const side of ['n', 's'] as Side[]) {
    const f = face(b, side);
    for (const s of [x0 + 0.5, x1 - 0.5]) { g.color(C.granite); faceBox(g, 'stone', side, f.plane, s - 0.5, s + 0.5, 1.1, y1 - 0.5, 0.04); }
    const n = Math.max(1, Math.floor((x1 - x0) / 4));
    for (let i = 0; i < n; i++) {
      const s = x0 + ((i + 0.5) * (x1 - x0)) / n;
      if (Math.abs(s) < 4.5 && b.id === 'ST_C') continue;
      windowAt(g, side, f.plane, s, 2.6, 1.5, 3.2, rng, { shutter: null, frame: 0x2f3a2c, lit: 0.9 });
      if (side === 's') lamp(s, 3.5, f.plane - 1.4, 1.2, 0.5);
    }
  }
  // papan nama di muka Selatan (alun-alun) & Utara (peron) bangunan tengah
  if (b.id === 'ST_C') {
    signQuad(g, 's', z0, -6.5, 6.5, 5.6, 7.6, SIGN_UV.station);
    signQuad(g, 'n', z1, -6.5, 6.5, 5.6, 7.6, SIGN_UV.station);
    g.color(C.timber); faceBox(g, 'timber', 'n', z1, -7, 7, 5.4, 5.6, 0.12); faceBox(g, 'timber', 's', z0, -7, 7, 5.4, 5.6, 0.12);
    for (const side of ['n', 's'] as Side[]) { const f = face(b, side); wreath(g, side, f.plane, -5.2, 3.2, 0.9, rng); wreath(g, side, f.plane, 5.2, 3.2, 0.9, rng); }
  }
  // muka dalam lorong tiket: loket bersinar + poster
  for (const side of ['e', 'w'] as Side[]) {
    const f = face(b, side);
    const inPassage = (side === 'e' && (b.id === 'ST_W' || b.id === 'ST_C')) || (side === 'w' && (b.id === 'ST_C' || b.id === 'ST_E'));
    if (!inPassage) continue;
    g.color(C.timber); faceBox(g, 'timber', side, f.plane, 57, 59.5, 1.1, 1.25, 0.35);
    g.color(C.warm, 1.2); faceQuad(g, 'glow', side, f.plane, 57.2, 59.3, 1.3, 2.6, 0.03);
    g.color(C.timber); faceBox(g, 'timber', side, f.plane, 56.9, 59.6, 2.6, 2.8, 0.1);
    lamp(f.plane + (side === 'e' ? 1.5 : -1.5), 4, 58.2, 1.4, 0.6);
    lantern(g, f.plane + (side === 'e' ? 0.6 : -0.6), 5.5, 56, 0.9);
  }
};
EMIT.l_lintel = (g, b) => {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max, alongX = x1 - x0 >= z1 - z0;
  g.color(C.granite); g.box('stone', x0, y0, z0, x1, y1, z1, { sub: 2 });
  g.color(C.graniteLight);
  if (alongX) { const cx = (x0 + x1) / 2; g.box('stone', cx - 0.45, y0 - 0.25, z0 - 0.06, cx + 0.45, y0 + 0.9, z1 + 0.06); }
  else { const cz = (z0 + z1) / 2; g.box('stone', x0 - 0.06, y0 - 0.25, cz - 0.45, x1 + 0.06, y0 + 0.9, cz + 0.45); }
};
EMIT.l_clock = (g, b, rng) => {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max;
  if (b.id === 'ST_CLOCK_1') {
    g.color(0xf0e2c4); g.box('plaster', x0, y0, z0, x1, y1, z1, { sub: 3, skip: { ny: true } });
    for (const [sx, sz] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1]] as const) { g.color(C.granite); g.boxC('stone', sx, (y0 + y1) / 2, sz, 0.9, y1 - y0, 0.9); }
    g.color(C.granite); g.box('stone', x0 - 0.2, y1 - 0.6, z0 - 0.2, x1 + 0.2, y1, z1 + 0.2);
    for (const side of ['n', 's'] as Side[]) {
      const f = face(b, side);
      g.color(C.gold); faceBox(g, 'brass', side, f.plane, -2.15, 2.15, 12.3, 16.6, 0.06);
      signQuad(g, side, f.plane, -2, 2, 12.45, 16.45, SIGN_UV.clock, 0.08);
      lamp(0, 14.5, f.plane + (side === 'n' ? 1.5 : -1.5), 1.2, 0.5);
    }
    for (const side of ['e', 'w'] as Side[]) { const f = face(b, side); windowAt(g, side, f.plane, 58, 13.2, 1.2, 2.6, rng, { shutter: null }); }
    return;
  }
  // tingkat lonceng: tiang sudut + lengkung terbuka gelap + lonceng di dalam
  g.color(C.granite);
  const w = 0.8;
  for (const [sx, sz] of [[x0, z0], [x1 - w, z0], [x0, z1 - w], [x1 - w, z1 - w]] as const) g.box('stone', sx, y0, sz, sx + w, y1, sz + w);
  g.box('stone', x0, y1 - 0.5, z0, x1, y1, z1);
  g.color(0x10141c); g.box('paint', x0 + 0.8, y0, z0 + 0.8, x1 - 0.8, y1 - 0.5, z1 - 0.8);
  g.color(C.gold); bell(g, (x0 + x1) / 2, (z0 + z1) / 2, y0 + 0.3, 0.75);
  g.color(C.warm, 1.4); g.boxC('glow', (x0 + x1) / 2, y0 + 0.1, (z0 + z1) / 2, 1.2, 0.08, 1.2);
};
EMIT.l_canopy = (g, b, rng) => {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max;
  g.color(0x24452f); g.box('paint', x0, y0, z0, x1, y1, z1);
  g.color(0x2c5a3a); g.box('paint', x0, y0 - 0.5, (b.id === 'RS_CANOPY' ? z1 : z0) - 0.06, x1, y0, (b.id === 'RS_CANOPY' ? z1 : z0) + 0.06);
  if (b.id === 'RS_CANOPY') {
    for (let x = x0 + 4; x < x1; x += 8) {
      g.color(C.iron); g.box('metal', x - 0.08, y0 - 0.9, z0, x + 0.08, y0, z0 + 2.2);      // konsol
      lantern(g, x + 4, y0 - 1.1, z1 - 1.6, 1.0);
      lamp(x + 4, y0 - 2.2, z1 - 1.6, 1.8, 0.75);
    }
    stringLights(g, [x0, y0 - 0.55, z1 + 0.08], [0, y0 - 0.55, z1 + 0.08], 70, 0.25, rng);
    stringLights(g, [0, y0 - 0.55, z1 + 0.08], [x1, y0 - 0.55, z1 + 0.08], 70, 0.25, rng);
  } else {
    lantern(g, 0, y0 - 0.8, (z0 + z1) / 2, 1.1); lamp(0, y0 - 2, (z0 + z1) / 2, 2.2, 0.85);
    stringLights(g, [x0, y0 - 0.1, z0 + 0.1], [x1, y0 - 0.1, z0 + 0.1], 16, 0.4, rng);
    stringLights(g, [x0, y0 - 0.1, z1 - 0.1], [x1, y0 - 0.1, z1 - 0.1], 16, 0.4, rng);
  }
};
/** Papan jadwal / papan advent (penghalang spawn Merah): tiang kayu, panel hijau tua berbingkai emas, garland di atas. */
EMIT.l_board = (g, b, rng) => {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max, alongX = x1 - x0 > z1 - z0;
  g.color(C.woodDark); g.box('wood', x0, y0, z0, x1, y1, z1, { sub: 3 });
  g.color(0x173d2c);
  const L = alongX ? x1 - x0 : z1 - z0, n = Math.max(1, Math.round(L / 6));
  for (let i = 0; i < n; i++) {
    const a = (alongX ? x0 : z0) + (L * i) / n + 0.35, c = (alongX ? x0 : z0) + (L * (i + 1)) / n - 0.35;
    for (const side of (alongX ? ['n', 's'] : ['e', 'w']) as Side[]) {
      const f = face(b, side);
      g.color(0x173d2c); faceQuad(g, 'paint', side, f.plane, a, c, 1.4, y1 - 0.6, 0.02);
      g.color(C.gold); faceBox(g, 'brass', side, f.plane, a, c, y1 - 0.75, y1 - 0.62, 0.04); faceBox(g, 'brass', side, f.plane, a, c, 1.3, 1.42, 0.04);
      if (i % 2 === 0) signQuad(g, side, f.plane, (a + c) / 2 - 2.2, (a + c) / 2 + 2.2, 2.6, 4.8, SIGN_UV.peron, 0.04);
      else wreath(g, side, f.plane, (a + c) / 2, 3.6, 1.0, rng);
    }
  }
  if (alongX) garland(g, [x0, y1 + 0.1, (z0 + z1) / 2], [x1, y1 + 0.1, (z0 + z1) / 2], 0.35, rng);
  else garland(g, [(x0 + x1) / 2, y1 + 0.1, z0], [(x0 + x1) / 2, y1 + 0.1, z1], 0.35, rng);
};
EMIT.l_wall = (g, b) => {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max;
  g.color(C.granite); g.box('stone', x0, y0, z0, x1, y1 - 0.4, z1, { sub: 3 });
  g.color(C.graniteLight); g.box('stone', x0 - 0.08, y1 - 0.4, z0 - 0.08, x1 + 0.08, y1, z1 + 0.08);
};
EMIT.l_gate = (g, b, rng) => {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max;
  // alas gelap 0…0.8 lalu badan 0.8… (dulu badan dari 0 → 4 muka alas sebidang dengan badan = z-fighting di kaki menara); lis & puncak
  // masuk 0.2 = collider (layout.lcColShape l_gate)
  g.color(C.graniteDark); g.box('stone', x0, y0, z0, x1, 0.8, z1, { skip: { py: true } });
  g.color(C.granite); g.box('stone', x0, 0.8, z0, x1, y1 - 0.8, z1, { sub: 3, skip: { ny: true } });
  g.color(C.graniteLight); g.box('stone', x0 - 0.12, y1 - 0.8, z0 - 0.12, x1 + 0.12, y1 - 0.5, z1 + 0.12);
  g.color(C.granite); g.box('stone', x0 + 0.2, y1 - 0.5, z0 + 0.2, x1 - 0.2, y1, z1 - 0.2);
  const outer = b.min[0] < 0 ? x0 : x1, cz = (z0 + z1) / 2;
  lantern(g, outer + (b.min[0] < 0 ? -0.35 : 0.35), 6.2, cz, 1.2);
  lamp(outer + (b.min[0] < 0 ? -1.6 : 1.6), 5, cz, 1.6, 0.8);
  wreath(g, b.min[0] < 0 ? 'w' : 'e', outer, cz, 8.1, 0.7, rng);
};

// ───────────────────────── kereta "Ekspres Natal"
EMIT.l_bogie = (g, b) => {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max;
  g.color(C.black); g.box('metal', x0, y0 + 0.3, z0 + 0.3, x1, y1, z1 - 0.3);
  // roda (silinder sumbu Z) di kedua sisi
  const n = Math.max(2, Math.round((x1 - x0) / 1.6));
  for (let i = 0; i < n; i++) {
    const cx = x0 + ((i + 0.5) * (x1 - x0)) / n;
    for (const z of [z0, z1 - 0.3]) {
      g.push(new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(cx, 0.5, z));
      g.color(0x3a3a40); g.prismY('metal', 0, 0, 0.5, 0, 0.3, 12, { bottom: true });
      g.color(C.red); g.prismY('paint', 0, 0, 0.18, -0.02, 0.32, 8, { bottom: true });
      g.pop();
    }
  }
};
function carBody(g: Geo, b: Box, body: number, rng: Rng) {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max;
  g.color(body); g.box('paint', x0, y0, z0, x1, y1, z1, { sub: 4 });
  g.color(C.black); g.box('metal', x0 - 0.05, y0, z0 - 0.05, x1 + 0.05, y0 + 0.35, z1 + 0.05);
  for (const side of ['s', 'n'] as Side[]) {
    const f = face(b, side);
    g.color(C.gold); faceBox(g, 'brass', side, f.plane, x0 + 0.2, x1 - 0.2, 2.15, 2.28, 0.04); faceBox(g, 'brass', side, f.plane, x0 + 0.2, x1 - 0.2, 4.92, 5.05, 0.04);
    const n = Math.max(2, Math.round((x1 - x0) / 2.4));
    for (let i = 0; i < n; i++) {
      const s = x0 + ((i + 0.5) * (x1 - x0)) / n;
      g.color(C.warm, 1.15 + rng() * 0.3); faceQuad(g, 'glow', side, f.plane, s - 0.75, s + 0.75, 2.6, 4.5, 0.03);
      g.color(C.woodDark); faceBox(g, 'timber', side, f.plane, s - 0.85, s + 0.85, 2.5, 2.6, 0.06); faceBox(g, 'timber', side, f.plane, s - 0.85, s + 0.85, 4.5, 4.6, 0.06);
      if (side === 's') lamp(s, 3.4, z0 - 1.5, 1.3, 0.55);
    }
    // garland sepanjang gerbong + karangan bunga di tengah
    garland(g, faceP2(side, f.plane, x0 + 0.4, 5.6), faceP2(side, f.plane, (x0 + x1) / 2, 5.6), 0.45, rng, side === 's');
    garland(g, faceP2(side, f.plane, (x0 + x1) / 2, 5.6), faceP2(side, f.plane, x1 - 0.4, 5.6), 0.45, rng, side === 's');
    if (x1 - x0 > 12) wreath(g, side, f.plane, (x0 + x1) / 2, 3.6, 0.55, rng);
  }
  g.color(C.black); g.box('metal', x0 - 0.3, 1.2, z0 + 1.3, x0, 1.9, z1 - 1.3); g.box('metal', x1, 1.2, z0 + 1.3, x1 + 0.3, 1.9, z1 - 1.3);
}
function faceP2(side: Side, plane: number, s: number, y: number): V3 { return side === 's' ? [s, y, plane - 0.2] : [s, y, plane + 0.2]; }
EMIT.l_carR = (g, b, rng) => {
  if (b.id === 'TR_CAB_CUP') {
    const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max;
    g.color(0x8c2026); g.box('paint', x0, y0, z0, x1, y1, z1);
    for (const side of ['s', 'n'] as Side[]) { const f = face(b, side); g.color(C.warm, 1.3); faceQuad(g, 'glow', side, f.plane, x0 + 0.5, x1 - 0.5, y0 + 0.25, y1 - 0.3, 0.03); }
    g.color(0x3a3a40); g.box('metal', x0 - 0.2, y1, z0 - 0.2, x1 + 0.2, y1 + 0.15, z1 + 0.2);
    return;
  }
  carBody(g, b, 0x8e2024, rng);
};
EMIT.l_carG = (g, b, rng) => carBody(g, b, 0x1d4f36, rng);
EMIT.l_tender = (g, b) => {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max;
  g.color(C.black); g.box('metal', x0, y0, z0, x1, y1, z1, { sub: 3 });
  // garis merah & pita kuningan menjorok di ujung X juga (dulu ujungnya sebidang badan = z-fighting)
  g.color(C.red); g.box('paint', x0 - 0.04, y0 + 0.4, z0 - 0.04, x1 + 0.04, y0 + 0.6, z1 + 0.04);
  g.color(C.gold); g.box('brass', x0 - 0.05, y1 - 0.25, z0 - 0.05, x1 + 0.05, y1 - 0.12, z1 + 0.05);
  g.color(0x151515);
  const rng = makeRng(311);
  for (let i = 0; i < 26; i++) g.boxC('metal', x0 + 0.6 + rng() * (x1 - x0 - 1.2), y1 + rng() * 0.45, z0 + 0.6 + rng() * (z1 - z0 - 1.2), 0.5 + rng() * 0.6, 0.4, 0.5 + rng() * 0.6);
};
EMIT.l_loco = (g, b, rng) => {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max;
  if (b.id === 'TR_LO_CH') {              // sasis 0.3… + roda + hub + batang = collider (layout.lcColShape l_loco, LC_LOCO_WHEELS)
    const W = LC_LOCO_WHEELS;
    g.color(C.black); g.box('metal', x0, y0 + 0.3, z0, x1, y1, z1);
    for (let i = 0; i < W.n; i++) {          // roda penggerak besar merah
      const cx = W.x0 + i * W.dx;
      for (const z of [z0 - 0.02, z1 - 0.3]) {
        g.push(new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(cx, W.y, z));
        g.color(C.red); g.prismY('paint', 0, 0, W.r, 0, W.w, 16, { bottom: true });
        g.color(C.black); g.prismY('metal', 0, 0, W.hub, -0.02, W.w + 0.02, 8, { bottom: true });
        g.pop();
      }
    }
    g.color(0xb8bcc4); g.box('metal', W.rod[0], W.rod[1], z0 - 0.12, W.rod[2], W.rod[3], z0 - 0.02);       // batang penghubung
    return;
  }
  if (b.id === 'TR_LO_CAB') {
    g.color(C.black); g.box('metal', x0, y0, z0, x1, y1, z1, { sub: 3 });
    g.color(C.red); g.box('paint', x0 - 0.03, y0, z0 - 0.03, x1 + 0.03, y0 + 1.2, z1 + 0.03);   // menjorok di ujung X juga (z-fighting)
    for (const side of ['s', 'n'] as Side[]) {
      const f = face(b, side);
      g.color(C.warmHot, 1.35); faceQuad(g, 'glow', side, f.plane, x0 + 0.8, x1 - 0.8, 3.6, 5.6, 0.03);
      g.color(C.gold); faceBox(g, 'brass', side, f.plane, x0 + 0.6, x1 - 0.6, 3.45, 3.6, 0.04);
      wreath(g, side, f.plane, (x0 + x1) / 2, 2.4, 0.5, rng);
    }
    lamp(33, 4.5, z0 - 1.4, 1.4, 0.7);
    return;
  }
  if (b.id === 'TR_LO_CABR') { g.color(0x2a2a30); g.box('metal', x0, y0, z0, x1, y1, z1); return; }
  if (b.id === 'TR_LO_RUN') {
    g.color(C.black); g.box('metal', x0, y0, z0, x1, y1, z1);
    g.color(C.red); g.box('paint', x0 - 0.03, y0, z0 - 0.03, x1 + 0.03, y0 + 0.25, z1 + 0.03);
    return;
  }
  if (b.id === 'TR_LO_LAMP') {
    g.color(C.black); g.box('metal', x0, y0, z0, x1 - 0.2, y1, z1);
    g.color(0xfff4d0, 2.2); g.box('glow', x1 - 0.2, y0 + 0.15, z0 + 0.15, x1, y1 - 0.15, z1 - 0.15);
    lamp(x1 + 2, 4, (z0 + z1) / 2, 2.5, 0.7);
    return;
  }
  g.color(C.black); g.box('metal', x0, y0, z0, x1, y1, z1);
};
EMIT.l_snowwall = (g, b, rng) => {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max;
  g.color(C.snow); g.box('snow', x0, y0, z0, x1, y1, z1, { sub: 2 });
  g.color(C.graniteDark);
  for (let i = 0; i < 5; i++) g.boxC('rock', x0 + 1 + rng() * (x1 - x0 - 2), 0.4 + rng() * 2, z0 - 0.05, 0.8 + rng(), 0.6 + rng() * 0.8, 0.3);
};

// ───────────────────────── rumah fachwerk & toko
function houseFacade(g: Geo, b: Box, rng: Rng, shop: boolean) {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max;
  const alongZ = z1 - z0 >= x1 - x0, L = alongZ ? z1 - z0 : x1 - x0;
  const nH = Math.max(1, Math.round(L / (shop ? 7 : 6))), seg = L / nH;
  // badan: tiap rumah/toko sepanjang sumbu panjang punya warna plester sendiri
  for (let i = 0; i < nH; i++) {
    const a0 = (alongZ ? z0 : x0) + seg * i, a1 = a0 + seg;
    const col = C.pastel[(hashStr(b.id) + i * 3) % C.pastel.length];
    const box = alongZ ? [x0, a0, x1, a1] : [a0, z0, a1, z1];
    g.color(C.graniteDark); g.box('stone', box[0], y0, box[1], box[2], 1.0, box[3]);
    g.color(col); g.box('plaster', box[0], 1.0, box[1], box[2], y1, box[3], { skip: { ny: true, py: true } });
    g.color(C.timber); g.box('timber', box[0] - 0.02, y1 - 0.2, box[1] - 0.02, box[2] + 0.02, y1, box[3] + 0.02, { skip: { ny: true } });
  }
  // hiasan di SEMUA muka ≥ 5 u (muka panjang ke jalan, muka pendek ke gang/sungai)
  const floorY = shop ? 4.2 : 3.6;
  for (const side of SIDES) {
    const f = face(b, side), FL = f.a1 - f.a0;
    if (FL < 5) continue;
    const n = Math.max(1, Math.round(FL / (shop ? 7 : 6))), sg = FL / n;
    const out = (d: number): [number, number] => side === 'e' ? [f.plane + d, 0] : side === 'w' ? [f.plane - d, 0] : side === 'n' ? [0, f.plane + d] : [0, f.plane - d];
    for (let i = 0; i < n; i++) {
      const a0 = f.a0 + sg * i, a1 = a0 + sg, mid = (a0 + a1) / 2;
      const lx = (d: number) => (side === 'e' || side === 'w') ? out(d)[0] : mid, lz = (d: number) => (side === 'n' || side === 's') ? out(d)[1] : mid;
      timberFrame(g, side, f.plane, a0 + 0.3, a1 - 0.3, floorY, y1 - 0.2, shop ? floorY + 0.01 : floorY + (y1 - floorY) * 0.5);
      if (shop) {
        g.color(C.woodDark); faceBox(g, 'timber', side, f.plane, a0 + 0.6, a1 - 0.6, 0.9, 3.7, 0.08);
        g.color(C.warm, 1.25 + rng() * 0.2); faceQuad(g, 'glow', side, f.plane, a0 + 0.8, mid - 0.9, 1.1, 3.4, 0.1);
        g.color(C.warm, 1.15 + rng() * 0.2); faceQuad(g, 'glow', side, f.plane, mid + 0.9, a1 - 0.8, 1.1, 3.4, 0.1);
        g.color(C.shutter[(i + hashStr(b.id)) % C.shutter.length]); faceBox(g, 'paint', side, f.plane, mid - 0.7, mid + 0.7, 0, 3.0, 0.1);
        g.color(i % 2 ? C.red : C.green); faceBox(g, 'fabric', side, f.plane, a0 + 0.5, a1 - 0.5, 5.25, 5.5, 0.9);
        stringLights(g, faceP3(side, f.plane, a0 + 0.5, 5.2, 0.9), faceP3(side, f.plane, a1 - 0.5, 5.2, 0.9), Math.round(sg * 2.2), 0.08, rng);
        lamp(lx(1.6), 2.4, lz(1.6), 1.6, 0.7);
      } else {
        // pintu 2.55 (2.6 = sebidang puncak lempeng es sungai di muka rumah tepi sungai)
        g.color(C.woodDark); faceBox(g, 'timber', side, f.plane, mid - 0.65, mid + 0.65, 0, 2.55, 0.08);
        windowAt(g, side, f.plane, a0 + sg * 0.22, 1.6, 0.9, 1.3, rng);
        windowAt(g, side, f.plane, a1 - sg * 0.22, 1.6, 0.9, 1.3, rng);
        lantern(g, ...lampSpot(side, f.plane, mid + 1.0, 2.9, 0.3), 0.6);
        lamp(lx(1.4), 2.6, lz(1.4), 1.3, 0.55);
        if (i % 2 === 0) wreath(g, side, f.plane, mid, 3.25, 0.4, rng);
      }
      // jendela atas: jarak antar-jendela >= 2.3 (lebar 1.0 + daun 2 x 0.6 + celah; dulu 0.3·sg = daun jendela tumpang di muka 5 u);
      // puncak <= puncak balok atas rangka kayu (y1 − 0.2) − 0.05 (toko 7.5 u: dulu puncak daun jendela = puncak balok = z-fighting)
      const up = Math.min(sg * 0.3, sg / 2 - 1.15), wy = shop ? 5.9 : 4.6, wh = Math.min(1.4, y1 - 0.25 - wy);
      windowAt(g, side, f.plane, a0 + up, wy, 1.0, wh, rng);
      windowAt(g, side, f.plane, a1 - up, wy, 1.0, wh, rng);
    }
  }
}
function faceP3(side: Side, plane: number, s: number, y: number, out: number): V3 {
  return side === 's' ? [s, y, plane - out] : side === 'n' ? [s, y, plane + out] : side === 'w' ? [plane - out, y, s] : [plane + out, y, s];
}
function lampSpot(side: Side, plane: number, s: number, y: number, out: number): [number, number, number] {
  const p = faceP3(side, plane, s, y, out); return [p[0], p[1], p[2]];
}
/** Segitiga/quad dengan urutan verteks dipilih agar muka depan menghadap `out`. */
function triOut(g: Geo, k: K, A: V3, B: V3, Cc: V3, out: V3) {
  const ux = B[0] - A[0], uy = B[1] - A[1], uz = B[2] - A[2], vx = Cc[0] - A[0], vy = Cc[1] - A[1], vz = Cc[2] - A[2];
  const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  if (nx * out[0] + ny * out[1] + nz * out[2] >= 0) g.tri(k, A, B, Cc); else g.tri(k, A, Cc, B);
}
function quadOut(g: Geo, k: K, A: V3, B: V3, Cc: V3, D: V3, out: V3) {
  const ux = B[0] - A[0], uy = B[1] - A[1], uz = B[2] - A[2], vx = D[0] - A[0], vy = D[1] - A[1], vz = D[2] - A[2];
  const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  if (nx * out[0] + ny * out[1] + nz * out[2] >= 0) g.quad(k, A, B, Cc, D); else g.quad(k, D, Cc, B, A);
}
EMIT.l_house = (g, b, rng) => houseFacade(g, b, rng, false);
EMIT.l_shop = (g, b, rng) => houseFacade(g, b, rng, true);
EMIT.l_hut = (g, b, rng) => {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max;
  g.color(0xb07a4c); g.box('log', x0, y0, z0, x1, y1, z1, { sub: 3, skip: { py: true } });
  for (const side of SIDES) {
    const f = face(b, side);
    if (f.a1 - f.a0 < 3) continue;
    windowAt(g, side, f.plane, (f.a0 + f.a1) / 2, 2.0, 1.2, 1.3, rng, { lit: 0.9 });
  }
  if (b.id === 'W_LIFT') {      // roda lift ski & kabel ke lereng Barat
    g.color(C.iron); g.box('metal', -58.5, 8.4, 33.5, -57.5, 11.5, 34.5);
    g.push(new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(-56, 11.6, 34.2));
    g.color(0xc0c4cc); g.prismY('metal', 0, 0, 2.2, 0, 0.25, 16, { bottom: true });
    g.pop();
    g.color(0x202226); g.box('metal', -64, 13.4, 33.6, -56, 13.5, 33.7); g.box('metal', -64, 13.4, 34.7, -56, 13.5, 34.8);
  }
  lamp((x0 + x1) / 2, 2.5, (z0 + z1) / 2, 2.2, 0.5);
};
EMIT.l_log = (g, b) => {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max;
  const alongX = x1 - x0 >= z1 - z0, r = 0.42, rows = Math.max(1, Math.floor((y1 - y0) / (r * 1.8)));
  g.color(0x8a5a34);
  for (let j = 0; j < rows; j++) {
    const w = alongX ? z1 - z0 : x1 - x0, n = Math.max(1, Math.floor((w - (j % 2) * r) / (r * 2)));
    for (let i = 0; i < n; i++) {
      const c = (alongX ? z0 : x0) + r + (j % 2) * r + i * r * 2, y = y0 + r + j * r * 1.75;
      if (alongX) { g.push(new THREE.Matrix4().makeRotationZ(Math.PI / 2).setPosition(x1, y, c)); g.prismY('log', 0, 0, r, 0, x1 - x0, 8, { bottom: true, uvScale: 0.6 }); }
      else { g.push(new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(c, y, z0)); g.prismY('log', 0, 0, r, 0, z1 - z0, 8, { bottom: true, uvScale: 0.6 }); }
      g.pop();
    }
  }
};
EMIT.l_lamp = (g, b) => {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  g.color(C.iron); g.box('metal', x0, y0, z0, x1, y1 - 0.8, z1); g.box('metal', x0 - 0.12, y0, z0 - 0.12, x1 + 0.12, 0.6, z1 + 0.12);
  lantern(g, cx, y1 - 0.45, cz, 1.1);
  g.color(C.red); g.boxC('fabric', cx, y1 - 1.3, cz, 0.55, 0.35, 0.55);
  lamp(cx, y1 - 1.2, cz, 2.4, 0.95);
};

// ───────────────────────── gelanggang es
EMIT.l_rink = (g, b, rng) => {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max;
  g.color(C.white); g.box('paint', x0, y0, z0, x1, y1 - 0.12, z1, { sub: 2 });
  g.color(C.red); g.box('paint', x0 - 0.01, 0.55, z0 - 0.01, x1 + 0.01, 0.75, z1 + 0.01);
  g.color(C.woodDark); g.box('wood', x0 - 0.05, y1 - 0.12, z0 - 0.05, x1 + 0.05, y1, z1 + 0.05);
  if (b.id === 'RINK_W' || b.id === 'RINK_E') stringLights(g, [(x0 + x1) / 2, y1 + 0.05, z0], [(x0 + x1) / 2, y1 + 0.05, z1], 34, 0.02, rng);
};
EMIT.l_icesc = (g, b) => {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, H = y1 - y0;
  g.color(0xc8e6f6); g.box('ice', x0 + 0.1, y0, z0 + 0.1, x1 - 0.1, y0 + 0.5, z1 - 0.1);
  g.color(0xe2f4ff);
  if (b.id === 'ICE_SWAN') {
    g.prismY('ice', cx, cz, 0.95, 0.5, 1.4, 10, { rTop: 0.7 });
    g.boxC('ice', cx + 0.35, 1.9, cz, 0.3, 1.2, 0.3); g.boxC('ice', cx + 0.6, 2.35, cz, 0.6, 0.22, 0.24);
    g.boxC('ice', cx - 0.4, 1.5, cz, 0.6, 0.4, 1.7);
  } else {
    g.boxC('ice', cx, 2.0, cz, 2.0, 0.9, 0.8);
    for (const dx of [-0.75, 0.75]) for (const dz of [-0.25, 0.25]) g.boxC('ice', cx + dx, 1.05, cz + dz, 0.22, 1.1, 0.22);
    g.boxC('ice', cx + 1.0, 2.75, cz, 0.35, 0.9, 0.35); g.boxC('ice', cx + 1.2, 3.25, cz, 0.6, 0.35, 0.35);
    g.boxC('ice', cx + 1.0, H - 0.25, cz - 0.4, 0.1, 0.5, 0.5); g.boxC('ice', cx + 1.0, H - 0.25, cz + 0.4, 0.1, 0.5, 0.5);
  }
  g.color(0x9fd8ff, 1.6); g.boxC('glow', cx, 0.53, cz, x1 - x0 - 0.4, 0.04, z1 - z0 - 0.4);
  lamp(cx, 1.4, cz, 1.4, 0.4);
};
EMIT.l_kiosk = (g, b, rng) => {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max;
  g.color(C.woodLight); g.box('wood', x0, y0, z0, x1, y1 - 0.15, z1, { sub: 2 });
  g.color(C.woodDark); g.box('wood', x0 - 0.06, y1 - 0.15, z0 - 0.06, x1 + 0.06, y1, z1 + 0.06);
  g.color(C.red); g.box('paint', x0 + 0.3, y1, z0 + 0.3, x0 + 0.9, y1 + 0.5, z0 + 0.9);
  g.color(C.white); g.box('paint', x1 - 0.9, y1, z1 - 0.9, x1 - 0.3, y1 + 0.35, z1 - 0.3);
  stringLights(g, [x0, y1 - 0.05, z0 - 0.02], [x1, y1 - 0.05, z0 - 0.02], 8, 0.06, rng);
  lamp((x0 + x1) / 2, 2.6, (z0 + z1) / 2, 2.0, 0.7);
};

/** Bingkai mendatar menghadap atas di y: [x0 − o, x1 + o] × [z0 − o, z1 + o] dikurangi [x0, x1] × [z0, z1] (tepi atas pita yang
 *  mengelilingi muka atas balok lain tanpa menimpanya). */
function topFrame(g: Geo, k: K, x0: number, z0: number, x1: number, z1: number, o: number, y: number) {
  const q = (xa: number, za: number, xb: number, zb: number) => g.quad(k, [xa, y, zb], [xb, y, zb], [xb, y, za], [xa, y, za], [xa, zb, xb, zb, xb, za, xa, za]);
  q(x0 - o, z0 - o, x1 + o, z0); q(x0 - o, z1, x1 + o, z1 + o); q(x0 - o, z0, x0, z1); q(x1, z0, x1 + o, z1);
}

// ───────────────────────── pasar Natal
EMIT.l_pyramid = (g, b, rng) => {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, lvl = Number(b.id.slice(-1));
  if (lvl === 1) {
    g.color(0x7a2a1e); g.box('wood', x0, y0, z0, x1, y1, z1, { sub: 2 });
    // pita kuningan tanpa muka atas + bingkai 0.05 di luar lantai kayu (dulu muka atas pita sebidang lantai = z-fighting 27–61% piksel)
    g.color(C.gold); g.box('brass', x0 - 0.05, y1 - 0.25, z0 - 0.05, x1 + 0.05, y1, z1 + 0.05, { skip: { py: true } });
    topFrame(g, 'brass', x0, z0, x1, z1, 0.05, y1);
    for (const side of SIDES) { const f = face(b, side); wreath(g, side, f.plane, (f.a0 + f.a1) / 2, 1.3, 0.55, rng); }
    lamp(cx, 3, cz - 4.5, 2.5, 0.9); lamp(cx, 3, cz + 4.5, 2.5, 0.9);
    return;
  }
  // tingkat panggung bergaris: lantai kayu, tiang ramping di sudut, figur di tengah, lilin bersinar di tepi
  const top = y1 - 0.25;
  g.color(lvl % 2 ? C.green : C.red); g.box('wood', x0, top, z0, x1, y1, z1);
  g.color(C.gold); g.box('brass', x0 - 0.04, top - 0.08, z0 - 0.04, x1 + 0.04, top, z1 + 0.04);
  g.color(C.woodLight);
  for (const [sx, sz] of [[x0 + 0.15, z0 + 0.15], [x1 - 0.15, z0 + 0.15], [x0 + 0.15, z1 - 0.15], [x1 - 0.15, z1 - 0.15]] as const) g.boxC('wood', sx, (y0 + top) / 2, sz, 0.18, top - y0, 0.18);
  g.color(0x2a1a10); g.prismY('wood', cx, cz, 0.18, y0, top, 6);
  const w = (x1 - x0) * 0.3;
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + lvl, fx = cx + Math.cos(a) * w, fz = cz + Math.sin(a) * w;
    g.color(C.pastel[(i + lvl) % C.pastel.length]); g.prismY('paint', fx, fz, 0.22, y0, y0 + Math.min(1.4, (top - y0) * 0.55), 6, { rTop: 0.12 });
    g.color(C.skin); g.boxC('paint', fx, y0 + Math.min(1.4, (top - y0) * 0.55) + 0.12, fz, 0.2, 0.22, 0.2);
  }
  g.color(C.warm, 1.8);
  for (const [sx, sz] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1]] as const) g.boxC('glow', sx, y1 + 0.18, sz, 0.12, 0.36, 0.12);
  if (lvl === 4) {      // baling-baling puncak + bintang
    g.color(C.woodLight); g.prismY('wood', cx, cz, 0.12, y1, y1 + 1.6, 6);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      g.push(new THREE.Matrix4().makeRotationY(-a).setPosition(cx, y1 + 1.5, cz));
      g.color(C.gold); g.box('brass', 0.15, -0.03, -0.25, 2.2, 0.03, 0.25);
      g.pop();
    }
    g.color(0xfff0b0, 2.2); g.boxC('glow', cx, y1 + 2.0, cz, 0.35, 0.35, 0.35);
  }
};
EMIT.l_stall = (g, b, rng) => {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max, alongX = x1 - x0 >= z1 - z0;
  g.color(C.wood); g.box('wood', x0, y0, z0, x1, y1 - 1.1, z1, { sub: 2 });
  g.color(C.woodLight); g.box('wood', x0 - 0.06, y1 - 1.1, z0 - 0.06, x1 + 0.06, y1 - 0.95, z1 + 0.06);
  // barang dagangan di meja (kue jahe, lilin, hiasan, kado)
  const n = Math.max(3, Math.round(((alongX ? x1 - x0 : z1 - z0)) / 0.8));
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n, px = alongX ? x0 + t * (x1 - x0) : (x0 + x1) / 2, pz = alongX ? (z0 + z1) / 2 : z0 + t * (z1 - z0);
    const k = rng();
    if (k < 0.35) giftBox(g, px - 0.25, y1 - 0.95, pz - 0.25, px + 0.25, y1 - 0.95 + 0.3 + rng() * 0.4, pz + 0.25, C.bulbs[Math.floor(rng() * 4)], C.gold);
    else if (k < 0.6) { g.color(0xb06a32); g.boxC('paint', px, y1 - 0.85, pz, 0.5, 0.18, 0.5); }
    else if (k < 0.8) { g.color(C.white); g.prismY('paint', px, pz, 0.08, y1 - 0.95, y1 - 0.45, 6); g.color(C.warm, 2); g.boxC('glow', px, y1 - 0.38, pz, 0.07, 0.12, 0.07); }
    else { g.color(C.red, 1.2); g.prismY('paint', px, pz, 0.18, y1 - 0.95, y1 - 0.6, 8); }
  }
  // tiang sudut dari konter sampai pelat atap (dulu mulai di y1 = melayang ±0.95 u di atas konter; = collider layout.lcColShape)
  g.color(C.woodDark);
  for (const [sx, sz] of [[x0 + 0.1, z0 + 0.1], [x1 - 0.1, z0 + 0.1], [x0 + 0.1, z1 - 0.1], [x1 - 0.1, z1 - 0.1]] as const) g.box('wood', sx - 0.1, y1 - 0.95, sz - 0.1, sx + 0.1, 4.6, sz + 0.1);
  lantern(g, (x0 + x1) / 2, 4.15, (z0 + z1) / 2, 0.75);
  lamp((x0 + x1) / 2, 3.4, (z0 + z1) / 2, 2.4, 0.95);
};
EMIT.l_stallroof = (g, b, rng) => {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max;
  g.color(C.woodDark); g.box('wood', x0, y0, z0, x1, y1, z1);
  stringLights(g, [x0, y0 - 0.05, z0 - 0.05], [x1, y0 - 0.05, z0 - 0.05], Math.round((x1 - x0) * 2.2), 0.12, rng);
  stringLights(g, [x0, y0 - 0.05, z1 + 0.05], [x1, y0 - 0.05, z1 + 0.05], Math.round((x1 - x0) * 2.2), 0.12, rng);
};
EMIT.l_ginger = (g, b, rng) => {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max;
  g.color(0x9a5a2a); g.box('paint', x0, y0, z0, x1, y1, z1, { sub: 2, skip: { py: true } });
  g.color(C.white);
  for (const y of [0.2, y1 - 0.25]) g.box('paint', x0 - 0.06, y, z0 - 0.06, x1 + 0.06, y + 0.22, z1 + 0.06);
  for (const side of SIDES) {
    const f = face(b, side);
    for (const s of [f.a0 + 1.5, f.a1 - 1.5]) {
      g.color(C.white); faceBox(g, 'paint', side, f.plane, s - 0.75, s + 0.75, 2.2, 3.8, 0.06);
      g.color(rng() < 0.5 ? 0xff9a5a : 0xffd27a, 1.5); faceQuad(g, 'glow', side, f.plane, s - 0.6, s + 0.6, 2.35, 3.65, 0.08);
    }
    for (let i = 0; i < 6; i++) { g.color(C.bulbs[i % 4], 1.1); faceBox(g, 'paint', side, f.plane, f.a0 + 0.6 + i * ((f.a1 - f.a0 - 1.2) / 5) - 0.12, f.a0 + 0.6 + i * ((f.a1 - f.a0 - 1.2) / 5) + 0.12, 1.2, 1.44, 0.1); }
    if (side === 's' || side === 'n') { g.color(C.white); faceBox(g, 'paint', side, f.plane, -0.1 + (f.a0 + f.a1) / 2 - 0.7, (f.a0 + f.a1) / 2 + 0.62, 0, 1.9, 0.06); g.color(0x6a3a18); faceQuad(g, 'paint', side, f.plane, (f.a0 + f.a1) / 2 - 0.55, (f.a0 + f.a1) / 2 + 0.45, 0, 1.8, 0.08); }
  }
  // tongkat permen di sudut (garis merah-putih)
  for (const [sx, sz] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1]] as const)
    for (let j = 0; j < 9; j++) { g.color(j % 2 ? C.red : C.white); g.boxC('paint', sx, 0.3 + j * 0.6, sz, 0.32, 0.6, 0.32); }
  lamp((x0 + x1) / 2, 2.5, z0 - 1.5, 2.0, 0.8); lamp((x0 + x1) / 2, 2.5, z1 + 1.5, 2.0, 0.8);
};
EMIT.l_crate = (g, b, rng) => {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max;
  const H = y1 - y0, n = H > 3 ? 2 : 1, h = H / n;
  for (let j = 0; j < n; j++) {
    const ins = j * 0.18;
    g.color(rng() < 0.5 ? C.wood : C.woodLight); g.box('wood', x0 + ins, y0 + j * h, z0 + ins, x1 - ins, y0 + (j + 1) * h, z1 - ins);
    g.color(C.woodDark);
    for (const side of SIDES) {
      const f = face(b, side);
      faceBox(g, 'wood', side, f.plane + (side === 'n' || side === 'e' ? -ins : ins), f.a0 + ins, f.a1 - ins, y0 + j * h + h * 0.45, y0 + j * h + h * 0.55, 0.05);
    }
  }
};
EMIT.l_gift = (g, b, rng) => {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max, cols = [C.red, C.green, 0x2a5fd8, C.gold, 0xf2f2f2, 0x9a38c8];
  const H = y1 - y0, rows = Math.max(1, Math.round(H / 1.2)), h = H / rows;
  for (let j = 0; j < rows; j++) {
    const ins = j * 0.12, nx = (x1 - x0) > 2.4 ? 2 : 1, nz = (z1 - z0) > 2.4 ? 2 : 1;
    for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) {
      const ax = x0 + ins + ((x1 - x0 - 2 * ins) * i) / nx, bx = x0 + ins + ((x1 - x0 - 2 * ins) * (i + 1)) / nx;
      const az = z0 + ins + ((z1 - z0 - 2 * ins) * k) / nz, bz = z0 + ins + ((z1 - z0 - 2 * ins) * (k + 1)) / nz;
      const c = cols[Math.floor(rng() * cols.length)];
      giftBox(g, ax + 0.02, y0 + j * h, az + 0.02, bx - 0.02, y0 + (j + 1) * h - (j === rows - 1 ? 0.12 : 0), bz - 0.02, c, c === C.gold ? C.red : C.gold);
    }
  }
};

// ───────────────────────── sungai: langkan, bordes, jembatan, tongkang, es
EMIT.l_balus = (g, b, rng) => {   // bagian = collider (layout.lcBalusParts)
  const [x0, , z0] = b.min, [x1, , z1] = b.max, alongX = x1 - x0 >= z1 - z0, P = lcBalusParts(b), B = LC_BALUS;
  for (const q of P.boxes.filter(q => q.tag !== 'pillar')) {
    g.color(q.tag === 'top' ? C.graniteLight : C.granite);
    g.box('stone', q.min[0], q.min[1], q.min[2], q.max[0], q.max[1], q.max[2]);
  }
  g.color(C.granite);
  for (const p of P.posts) g.prismY('stone', p.x, p.z, B.r0, p.y0, p.y1, B.n, { rTop: B.r1, top: false });
  for (const q of P.boxes.filter(q => q.tag === 'pillar')) {
    g.color(C.granite);
    g.box('stone', q.min[0], q.min[1], q.min[2], q.max[0], q.max[1], q.max[2]);
  }
  // es menjuntai di sisi sungai
  const riverSide = (z0 + z1) / 2 > 10 ? z0 - 0.02 : z1 + 0.02;
  if (alongX) icicles(g, true, x0, x1, riverSide, 0.02, rng, 1.2);
};
EMIT.l_landing = (g, b) => {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max;
  // badan sampai bawah lempeng atas (dulu sampai y1: lempeng atas sebidang badan di atas & 4 sisi = z-fighting)
  g.color(C.granite); g.box('stone', x0, y0, z0, x1, y1 - 0.12, z1, { sub: 2, skip: { py: true } });
  g.color(C.graniteLight); g.box('stone', x0, y1 - 0.12, z0, x1, y1, z1, { skip: { ny: true } });
};
EMIT.l_bridge = (g, b, rng) => {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max;
  // sisi geladak sampai y1 (muka atas = quad batu bulat): dulu berhenti 0.02 di bawahnya → retak 2 cm tembus pandang sepanjang sisi
  g.color(C.granite); g.box('stone', x0, y0, z0, x1, y1, z1, { sub: 3, skip: { py: true } });
  g.color(0xdcdcdc); g.quad('cobble', [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [x0, z1, x1, z1, x1, z0, x0, z0]);
  // lengkung batu di bawah geladak (dua lengkung per sisi pilar, visual di bawah pelat)
  g.color(C.graniteDark);
  for (const [za, zb] of [[z0, 9], [11, z1]] as const) {
    const n = 6;
    for (let i = 0; i < n; i++) {
      const t0 = i / n, t1 = (i + 1) / n, ya = y0 - Math.sin(t0 * Math.PI) * 0.9, yb = y0 - Math.sin(t1 * Math.PI) * 0.9;
      const za0 = za + (zb - za) * t0, zb0 = za + (zb - za) * t1;
      g.quad('stone', [x0 + 0.05, ya, za0], [x1 - 0.05, ya, za0], [x1 - 0.05, yb, zb0], [x0 + 0.05, yb, zb0]);
    }
  }
  if (b.id === 'BR_C_DECK') { lamp(0, 5, 10, 3.0, 0.95); stringLights(g, [-5.7, 4.2, 4], [-5.7, 4.2, 16], 24, 0.02, rng); stringLights(g, [5.7, 4.2, 4], [5.7, 4.2, 16], 24, 0.02, rng); }
  else lamp((x0 + x1) / 2, 4.5, 10, 2.4, 0.7);
};
EMIT.l_parapet = (g, b, rng) => {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max;
  g.color(C.granite); g.box('stone', x0, y0, z0, x1, y1 - 0.15, z1, { sub: 2 });
  g.color(C.graniteLight); g.box('stone', x0 - 0.05, y1 - 0.15, z0 - 0.05, x1 + 0.05, y1, z1 + 0.05);
  // tiang lampu di ujung parapet (di atas kepala, visual)
  const cx = (x0 + x1) / 2;
  for (const z of [z0 + 0.3, z1 - 0.3]) {
    g.color(C.iron); g.box('metal', cx - 0.08, y1, z - 0.08, cx + 0.08, y1 + 3.2, z + 0.08);
    lantern(g, cx, y1 + 3.5, z, 0.9);
    lamp(cx + (x0 < 0 && x0 > -10 ? 1 : x0 < -10 ? 1 : -1) * 1.2, y1 + 1.5, z, 2.0, 0.7);
  }
  if (b.id.startsWith('BR_C')) garland(g, [cx, y1 + 0.2, z0 + 0.3], [cx, y1 + 0.2, z1 - 0.3], 0.3, rng);   // (kendur 0.4: puncak satu ruas 3.999 = langkan)
};
EMIT.l_pier = (g, b) => {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max, cz = (z0 + z1) / 2;
  g.color(C.graniteDark); g.box('stone', x0 + 0.6, y0, z0, x1 - 0.6, y1, z1, { sub: 2 });
  // pemecah arus runcing di kedua ujung (di dalam tapak)
  g.color(C.granite);
  for (const [xe, dir] of [[x0, 1], [x1, -1]] as const) {
    const xi = xe + dir * 0.6;
    quadOut(g, 'stone', [xe, y0, cz], [xi, y0, z0], [xi, y1, z0], [xe, y1, cz], [-dir, 0, -1]);
    quadOut(g, 'stone', [xi, y0, z1], [xe, y0, cz], [xe, y1, cz], [xi, y1, z1], [-dir, 0, 1]);
    triOut(g, 'stone', [xe, y1, cz], [xi, y1, z0], [xi, y1, z1], [0, 1, 0]);   // tutup atas (dulu terbuka; = hull collider)
  }
  g.color(0xd6ecf8); g.box('ice', x0 - 0.3, y0, z0 - 0.3, x1 + 0.3, y0 + 0.25, z1 + 0.3);
};
EMIT.l_arch = (g, b, rng) => {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max;
  g.color(C.iron); g.box('metal', x0, y0, z0, x1, y1, z1);
  g.color(C.gold);
  if (b.id === 'BR_C_ARCH') {
    g.box('brass', x0 + 0.5, y1, (z0 + z1) / 2 - 0.08, x1 - 0.5, y1 + 0.12, (z0 + z1) / 2 + 0.08);
    for (let i = 0; i < 7; i++) { const x = x0 + 1 + i * ((x1 - x0 - 2) / 6); g.prismY('brass', x, (z0 + z1) / 2, 0.08, y1, y1 + 0.5 + Math.sin((i / 6) * Math.PI) * 0.9, 6); }
    g.color(0xfff0b0, 2.2); g.boxC('glow', 0, y1 + 1.7, (z0 + z1) / 2, 0.5, 0.5, 0.18);
    stringLights(g, [x0, y0, (z0 + z1) / 2 - 0.55], [x1, y0, (z0 + z1) / 2 - 0.55], 22, 0.6, rng);
    stringLights(g, [x0, y0, (z0 + z1) / 2 + 0.55], [x1, y0, (z0 + z1) / 2 + 0.55], 22, 0.6, rng);
    garland(g, [x0, y1 - 0.3, (z0 + z1) / 2 - 0.6], [x1, y1 - 0.3, (z0 + z1) / 2 - 0.6], 0.5, rng, false);
  } else if (b.id === 'CC_ARCH') {
    g.box('brass', x0, y0 - 0.15, z0 - 0.05, x1, y0, z1 + 0.05);
    stringLights(g, [x0, y0 - 0.2, z0 - 0.1], [x1, y0 - 0.2, z0 - 0.1], 20, 0.35, rng);
    wreath(g, 's', z0, 0, y0 + 1.25, 0.8, rng);
  } else g.box('brass', x0 - 0.04, y1 - 0.4, z0 - 0.04, x1 + 0.04, y1 - 0.3, z1 + 0.04);
};
EMIT.l_wbridge = (g, b, rng) => {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max;
  if (b.id === 'BR_E_DECK') {
    g.color(C.woodDark); g.box('wood', x0, y0, z0, x1, y1, z1, { grain: 0, skip: { py: true } });   // sisi sampai y1 (lihat l_bridge)
    g.color(C.wood); g.quad('wood', [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [x0, z1, x1, z1, x1, z0, x0, z0]);
    lamp((x0 + x1) / 2, 5, 7, 2.2, 0.8); lamp((x0 + x1) / 2, 5, 13, 2.2, 0.8);
    lantern(g, (x0 + x1) / 2, 7.6, 7, 0.9); lantern(g, (x0 + x1) / 2, 7.6, 13, 0.9);
    return;
  }
  // badan sampai bawah tutup putih (dulu sampai y1: muka atas & ujung sebidang tutup = z-fighting)
  g.color(0x8e2a24); g.box('wood', x0, y0, z0, x1, y1 - 0.15, z1, { grain: 2, sub: 3, skip: { py: true } });
  g.color(C.white); g.box('paint', x0 - 0.03, y1 - 0.15, z0, x1 + 0.03, y1, z1);
  stringLights(g, [(x0 + x1) / 2, y1 + 0.05, z0], [(x0 + x1) / 2, y1 + 0.05, z1], 26, 0.02, rng);
};
EMIT.l_wpost = (g, b) => { const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max; g.color(0x8e2a24); g.box('wood', x0, y0, z0, x1, y1, z1); };
EMIT.l_wroof = (g, b, rng) => {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max;
  g.color(C.woodDark); g.box('wood', x0, y0, z0, x1, y1, z1);
  icicles(g, false, z0, z1, x0 - 0.02, y0, rng); icicles(g, false, z0, z1, x1 + 0.02, y0, rng);
};
EMIT.l_boat = (g, b, rng) => {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max, cz = (z0 + z1) / 2, alongX = x1 - x0 > z1 - z0;
  g.color(0x3a2a1e); g.box('wood', x0, y0, z0, x1, y0 + 2.0, z1, { grain: alongX ? 0 : 2 });
  g.color(C.red); g.box('paint', x0 - 0.02, y0 + 1.6, z0 - 0.02, x1 + 0.02, y0 + 1.85, z1 + 0.02);
  // kabin di atas lambung (sisa tinggi sampai atap)
  // kabin selebar lambung (= collider layout.lcColShape; penghalang garis pandang sepanjang sungai — dulu kabin masuk 0.3 & sisa tapak
  // balok tak terlihat), atap menjorok 0.1
  const cx0 = x0 + 1.2, cx1 = x1 - 1.6;
  g.color(0xd8c8a8); g.box('wood', cx0, y0 + 2.0, z0, cx1, y1 - 0.35, z1);
  g.color(0x5a2a20); g.box('wood', cx0 - 0.2, y1 - 0.35, z0 - 0.1, cx1 + 0.2, y1, z1 + 0.1);
  for (const side of ['n', 's'] as Side[]) {
    const plane = side === 'n' ? z1 : z0;
    for (const s of [cx0 + 1.2, cx1 - 1.2]) { g.color(C.warm, 1.3); faceQuad(g, 'glow', side, plane, s - 0.5, s + 0.5, y0 + 2.7, y0 + 3.7, 0.03); }
  }
  stringLights(g, [x0, y1 + 0.1, cz], [x1, y1 + 0.1, cz], 26, 0.35, rng);
  lantern(g, x1 - 0.8, y0 + 2.6, cz, 0.8);
  lamp((x0 + x1) / 2, y0 + 3, cz + (z0 < 8 ? 2.2 : -2.2), 2.2, 0.7);
};
EMIT.l_ice = (g, b, rng) => {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max;
  // alas mundur 0.02 di ujung sumbu panjang (dulu ujungnya sebidang ujung lempeng inti = z-fighting) — = collider layout.lcColShape l_ice
  const ax = x1 - x0 >= z1 - z0, e = 0.02;
  g.color(0xb8dcf0); g.box('ice', ax ? x0 + e : x0, y0, ax ? z0 : z0 + e, ax ? x1 - e : x1, y0 + 1.6, ax ? z1 : z1 - e);
  // lempeng inti setinggi penuh sepanjang sumbu panjang (= collider layout.lcColShape; penghalang garis pandang sepanjang sungai)
  g.color(0xc6e4f6);
  if (x1 - x0 >= z1 - z0) g.box('ice', x0, y0, (z0 + z1) / 2 - 0.25, x1, y1, (z0 + z1) / 2 + 0.25);
  else g.box('ice', (x0 + x1) / 2 - 0.25, y0, z0, (x0 + x1) / 2 + 0.25, y1, z1);
  // lempeng es tegak bersilang (di dalam tapak)
  for (let i = 0; i < 5; i++) {
    const cx = x0 + 0.5 + rng() * (x1 - x0 - 1), cz = z0 + 0.5 + rng() * (z1 - z0 - 1), w = 0.8 + rng() * 1.2, h = (y1 - y0) * (0.55 + rng() * 0.45);
    g.color(rng() < 0.5 ? 0xd2ecfa : 0xa8d4ee);
    g.push(new THREE.Matrix4().makeRotationY(rng() * Math.PI).premultiply(new THREE.Matrix4().makeTranslation(cx, y0, cz)));
    g.box('ice', -w / 2, 0, -0.25, w / 2, Math.min(h, y1 - y0), 0.25);
    g.pop();
  }
  g.color(0x9fd8ff, 1.3); g.boxC('glow', (x0 + x1) / 2, y0 + 1.62, (z0 + z1) / 2, (x1 - x0) * 0.6, 0.02, (z1 - z0) * 0.6);
};
EMIT.l_icefall = (g, b, rng) => {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max;
  g.color(0xbfe2f4); g.box('ice', x0, y0, z0, x1 - 0.6, y1, z1, { sub: 2 });
  for (let z = z0 + 0.3; z < z1 - 0.2; z += 0.45 + rng() * 0.5) {
    const top = y1 - rng() * 1.5, bot = y0 + rng() * 2.5, r = 0.25 + rng() * 0.3;
    g.color(rng() < 0.5 ? 0xe6f6ff : 0xc4e4f6);
    g.prismY('ice', x1 - 0.6 + r * 0.6, z, r, bot, top, 6, { rTop: r * 0.7 });
    icicles(g, false, z - 0.3, z + 0.3, x1 - 0.2, bot, rng, 3);
  }
  g.color(0x9fd8ff, 1.2); g.box('glow', x1 - 0.05, y0 + 0.05, z0 + 0.5, x1 + 0.01, y0 + 0.6, z1 - 0.5);
};

// ───────────────────────── alun-alun
EMIT.l_planter = (g, b, rng) => {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max;
  g.color(C.graniteDark); g.box('stone', x0, y0, z0, x1, 0.5, z1);
  g.color(C.granite); g.box('stone', x0 + 0.2, 0.5, z0 + 0.2, x1 - 0.2, y1 - 0.25, z1 - 0.2, { sub: 2 });
  g.color(C.graniteLight); g.box('stone', x0, y1 - 0.25, z0, x1, y1, z1);
  // tumpukan kado besar di muka pot (relief tebal ≤ 0.1 u) + lampu sorot hangat ke pohon
  const cols = [C.red, C.green, 0x2a5fd8, C.gold, 0x9a38c8];
  for (const side of SIDES) {
    const f = face(b, side);
    for (let i = 0; i < 4; i++) {
      const s = f.a0 + 1.6 + i * ((f.a1 - f.a0 - 3.2) / 3), w = 0.7 + rng() * 0.4, h = 0.6 + rng() * 0.9;
      g.color(cols[(i + SIDES.indexOf(side)) % cols.length]); faceBox(g, 'gift', side, f.plane, s - w, s + w, 0.5, 0.5 + h, 0.1);
      g.color(C.gold); faceBox(g, 'paint', side, f.plane, s - 0.08, s + 0.08, 0.51, 0.5 + h + 0.01, 0.12);   // (bawah 0.5 = sebidang kado)
    }
  }
  lamp(TREE_C[0], 3, TREE_C[1], 7.5, 1.0);
};
EMIT.l_stable = (g, b) => {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max;
  g.color(0x7a5232); g.box('wood', x0, y0, z0, x1, y1, z1, { grain: 1, sub: 2 });
  g.color(C.woodDark);
  for (const [sx, sz] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1]] as const) g.boxC('wood', sx, (y0 + y1) / 2, sz, 0.3, y1 - y0, 0.3);
  if (b.id === 'SQ_STB_B') {     // bintang Betlehem di atas kandang + cahaya hangat di dalam
    g.color(0xfff0b0, 2.6); g.boxC('glow', -21, 8.6, -12, 0.6, 0.6, 0.18);
    g.boxC('glow', -21, 8.6, -12, 0.18, 1.4, 0.12); g.boxC('glow', -21, 8.6, -12, 1.4, 0.18, 0.12);
    lamp(-21, 2.5, -12, 2.6, 0.9);
    lantern(g, -18, 4.6, -12, 0.8);
  }
};
EMIT.l_manger = (g, b) => {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  g.color(0x6a4428); g.box('wood', x0, y0, z0, x1, y1 - 0.3, z1);
  g.color(0xe8c870); g.box('fabric', x0 + 0.1, y1 - 0.3, z0 + 0.1, x1 - 0.1, y1, z1 - 0.1);
  g.color(0xfff4d8, 1.8); g.boxC('glow', cx, y1 + 0.12, cz, 0.5, 0.2, 0.3);
  // figur keluarga kudus & hewan (sederhana, di dalam kandang di atas kepala 0 — tingginya ≤ 2.2)
  const fig = (x: number, z: number, robe: number, h: number) => {
    g.color(robe); g.prismY('fabric', x, z, 0.38, 0, h, 8, { rTop: 0.24 });
    g.color(C.skin); g.boxC('paint', x, h + 0.2, z, 0.32, 0.36, 0.32);
    g.color(robe, 0.8); g.boxC('fabric', x, h + 0.36, z, 0.4, 0.14, 0.4);
  };
  fig(cx - 0.4, cz + 1.6, 0x3a6ac8, 1.5);
  fig(cx - 0.6, cz - 1.7, 0x8a5a30, 1.75);
  g.color(0x6a5040); g.boxC('paint', cx - 2.2, 0.6, cz + 1.4, 0.6, 0.7, 1.4); g.boxC('paint', cx - 2.2, 1.0, cz + 2.1, 0.4, 0.4, 0.5);
  g.color(0x9a9a9a); g.boxC('paint', cx - 2.2, 0.55, cz - 1.5, 0.5, 0.6, 1.1); g.boxC('paint', cx - 2.2, 1.0, cz - 2.0, 0.3, 0.5, 0.35);
};
EMIT.l_sleigh = (g, b, rng) => {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max, alongX = x1 - x0 >= z1 - z0, H = y1 - y0;
  const L0 = alongX ? x0 : z0, L1 = alongX ? x1 : z1, W0 = alongX ? z0 : x0, W1 = alongX ? z1 : x1;
  const P = (l: number, y: number, w: number): [number, number, number] => alongX ? [l, y, w] : [w, y, l];
  const bx = (l0: number, y0b: number, w0: number, l1: number, y1b: number, w1: number, k: K) => {
    const [a, , c] = P(l0, 0, w0), [d, , e] = P(l1, 0, w1);
    g.box(k, Math.min(a, d), y0b, Math.min(c, e), Math.max(a, d), y1b, Math.max(c, e));
  };
  // lari (runner) emas: bilah bawah + lengkung depan naik (rantai balok kecil mengikuti busur)
  g.color(C.gold);
  for (const w of [W0 + 0.08, W1 - 0.26]) {   // muka luar lari 0.04 di luar badan (dulu sebidang sisi badan = z-fighting) = collider
    bx(L0 + 0.15, y0, w, L1 - 0.9, y0 + 0.14, w + 0.18, 'brass');
    for (let i = 0; i < 7; i++) {
      const a = (i / 6) * Math.PI * 0.95, cl = L1 - 0.9 + Math.sin(a) * 0.62, cy = y0 + 0.62 - Math.cos(a) * 0.62;
      bx(cl - 0.09, cy - 0.07, w, cl + 0.09, cy + 0.07, w + 0.18, 'brass');
    }
    for (const l of [L0 + 0.8, (L0 + L1) / 2, L1 - 1.6]) bx(l - 0.06, y0 + 0.14, w + 0.02, l + 0.06, y0 + 0.45, w + 0.16, 'brass');
  }
  // badan: siluet samping (sandaran tinggi di belakang, dudukan rendah, ujung depan melengkung tinggi) diekstrusi selebar kereta
  const prof = lcSleighProfile(L0, L1, y0, H);   // = collider (layout.lcColShape l_sleigh: 4 potong cembung)
  g.color(C.red);
  if (alongX) g.extrude('paint', prof, 'xy', W0 + 0.12, W1 - 0.12);
  else g.extrude('paint', prof.map(([l, y]) => [l, y] as [number, number]), 'zy', W0 + 0.12, W1 - 0.12);
  g.color(C.gold);
  bx(L0 + 0.22, y0 + H * 0.5 - 0.05, W0 + 0.08, L1 - 0.95, y0 + H * 0.5 + 0.05, W1 - 0.08, 'brass');
  bx(L0 + 0.22, y0 + H * 0.97 - 0.06, W0 + 0.08, L0 + 1.33, y0 + H * 0.97 + 0.04, W1 - 0.08, 'brass');
  g.color(0x2a5a3a); bx(L0 + 1.0, y0 + H * 0.5, W0 + 0.3, L0 + 2.4, y0 + H * 0.62, W1 - 0.3, 'fabric');
  // karung kado
  g.color(0x8a5a30); const mid = (L0 + L1) / 2;
  const [sx, , sz] = P(mid, 0, (W0 + W1) / 2);
  g.prismY('fabric', sx, sz, Math.min(0.9, (W1 - W0) * 0.32), y0 + H * 0.6, y1 - 0.05, 8, { rTop: 0.25 });
  for (let i = 0; i < 3; i++) { const [gx, , gz] = P(mid + 0.9 + i * 0.5, 0, W0 + 0.6 + rng() * (W1 - W0 - 1.2)); giftBox(g, gx - 0.25, y0 + H * 0.6, gz - 0.25, gx + 0.25, y0 + H * 0.6 + 0.4 + rng() * 0.3, gz + 0.25, C.bulbs[i], C.gold); }
  lamp(sx, y0 + 1.5, sz, 2, 0.5);
};

// ───────────────────────── Jalan Katedral & katedral
EMIT.l_ctower = (g, b) => {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  if (b.id === 'CT_1') {
    g.color(C.granite); g.box('stone', x0, y0, z0, x1, y1, z1, { sub: 3 });
    // tiang sudut menjorok 0.03 dari kedua muka & di atas puncak (dulu rata dengan muka menara = z-fighting batu × batu sampai 49 u)
    for (const [sx, sz] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1]] as const) {
      const ax = sx === x0 ? x0 - 0.03 : x1 - 0.7, az = sz === z0 ? z0 - 0.03 : z1 - 0.7;
      g.color(C.graniteDark); g.box('stone', ax, y0, az, ax + 0.73, y1 + 0.03, az + 0.73);
    }
    for (const side of ['n', 'e'] as Side[]) {
      const f = face(b, side);
      g.color(C.white, 1); for (const y of [5, 10.5]) { g.color(0x0d1220); faceQuad(g, 'paint', side, f.plane, (f.a0 + f.a1) / 2 - 0.5, (f.a0 + f.a1) / 2 + 0.5, y, y + 2.2, 0.02); }
      g.color(C.white, 1.0); stainedWindow(g, side, f.plane, (f.a0 + f.a1) / 2, 10.55, 0.9, 2.1, 0.03);
    }
    lamp(cx + 4, 2.5, cz + 3, 2, 0.5);
    return;
  }
  if (b.id === 'CT_2') {                 // ruang lonceng: tiang sudut + lengkung terbuka + lonceng perunggu
    g.color(C.granite);
    const w = 0.9;
    for (const [sx, sz] of [[x0, z0], [x1 - w, z0], [x0, z1 - w], [x1 - w, z1 - w]] as const) g.box('stone', sx, y0, sz, sx + w, y1, sz + w);
    g.box('stone', x0, y1 - 1.2, z0, x1, y1, z1);
    g.color(0x0b0f18); g.box('paint', x0 + w, y0, z0 + w, x1 - w, y1 - 1.2, z1 - w);
    g.color(C.gold); bell(g, cx, cz, y0 + 1.2, 1.25);
    g.color(C.warm, 1.5); g.boxC('glow', cx, y0 + 0.05, cz, 2.6, 0.06, 2.6);
    lamp(cx, y0 + 2.5, cz, 2.2, 0.6);
    return;
  }
  g.color(C.graniteLight); g.box('stone', x0, y0, z0, x1, y1, z1);
  for (const [sx, sz] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1]] as const) { g.color(C.granite); ratnaPin(g, sx, y1, sz); }
};
function ratnaPin(g: Geo, x: number, y: number, z: number) { g.prismY('stone', x, z, 0.3, y, y + 1.6, 4, { phase: Math.PI / 4, rTop: 0.02 }); }
function bell(g: Geo, cx: number, cz: number, yMouth: number, s: number, seg = 14) {
  latheGeo(g, 'brass', cx, cz, BELL_PROFILE.map(([y, r]) => [yMouth + y * s, r * s] as const), seg, true);
  g.color(0x2a1d0e); g.disc('brass', cx, yMouth + 0.004, cz, BELL_PROFILE[0][1] * s, seg, -1);   // rongga gelap (dulu mulut terbuka)
}
/** Permukaan putar (lonceng, patung): profil [y, r] dari bawah ke atas, normal halus; cap = tutup atas. */
export function latheGeo(g: Geo, k: K, cx: number, cz: number, prof: readonly (readonly [number, number])[], seg: number, cap = false, uvU = 1) {
  const n = prof.length;
  g.grid(k, seg, n - 1, (s, t) => {
    const a = s * Math.PI * 2, f = t * (n - 1), i = Math.min(n - 2, Math.floor(f)), u = f - i;
    const y = prof[i][0] + (prof[i + 1][0] - prof[i][0]) * u, r = prof[i][1] + (prof[i + 1][1] - prof[i][1]) * u;
    return [cx + Math.cos(a) * r, y, cz + Math.sin(a) * r];
  }, (s, t) => [s * uvU, t], undefined, true);
  if (cap) g.disc(k, cx, prof[n - 1][0], cz, prof[n - 1][1], seg, 1);
}
/** Dinding katedral: muka luar berpanel (rusuk penopang = bidang collider, panel cekung 0.2 di antaranya), jendela lancip kaca patri
 *  (luar & dalam), muka dalam plester hangat. */
EMIT.l_cath = (g, b) => {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max;
  g.color(C.granite); g.box('stone', x0, y0, z0, x1, y1, z1, { sub: 3 });
  g.color(C.graniteDark); g.box('stone', x0 - 0.04, y0, z0 - 0.04, x1 + 0.04, 1.0, z1 + 0.04);
  g.color(C.graniteLight); g.box('stone', x0 - 0.06, y1 - 0.5, z0 - 0.06, x1 + 0.06, y1, z1 + 0.06);
  const interior = { minX: -58.5, maxX: -39.5, minZ: -58.5, maxZ: -37.5 };
  for (const side of SIDES) {
    const f = face(b, side), inward = (side === 'e' && f.plane === interior.minX) || (side === 'w' && f.plane === interior.maxX)
      || (side === 'n' && f.plane === interior.minZ) || (side === 's' && f.plane === interior.maxZ);
    if (f.a1 - f.a0 < 3.5 || (side === 'w' && f.plane <= -59.9)) continue;
    if (inward) { g.color(0xe8dcc4); faceQuad(g, 'plaster', side, f.plane, f.a0, f.a1, 1.0, y1, 0.012); }
    // jendela lancip kaca patri tiap 5 u (di atas kepala: ambang 3.6)
    const n = Math.max(1, Math.round((f.a1 - f.a0) / 5));
    for (let i = 0; i < n; i++) {
      const s = f.a0 + ((i + 0.5) * (f.a1 - f.a0)) / n;
      g.color(0xffffff, inward ? 1.15 : 0.9); stainedWindow(g, side, f.plane, s, 3.6, 1.4, 5.0, inward ? 0.035 : 0.03);   // (0.02 vs plester 0.012: berkedip)
      g.color(C.graniteLight); faceBox(g, 'stone', side, f.plane, s - 0.9, s + 0.9, 3.4, 3.6, 0.12);
      faceBox(g, 'stone', side, f.plane, s - 0.9, s - 0.7, 3.6, 8.6, 0.08); faceBox(g, 'stone', side, f.plane, s + 0.7, s + 0.9, 3.6, 8.6, 0.08);
      faceBox(g, 'stone', side, f.plane, s - 0.9, s + 0.9, 8.6, 9.6, 0.08);
      if (!inward) LAMPS.push({ x: side === 'e' ? f.plane + 1.2 : side === 'w' ? f.plane - 1.2 : s, y: 5.5, z: side === 'n' ? f.plane + 1.2 : side === 's' ? f.plane - 1.2 : s, r: 1.2, v: 0.35 });
    }
  }
};
EMIT.l_cathL = (g, b) => {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max;
  g.color(C.granite); g.box('stone', x0, y0, z0, x1, y1, z1, { sub: 2 });
  g.color(C.graniteLight);
  const alongX = x1 - x0 > z1 - z0;
  if (alongX) { g.box('stone', x0 - 0.3, y0 - 0.3, z0 - 0.1, x1 + 0.3, y0, z1 + 0.1); }
  else g.box('stone', x0 - 0.1, y0 - 0.3, z0 - 0.3, x1 + 0.1, y0, z1 + 0.3);
  if (b.id === 'CAT_NL') { g.color(C.white, 1.1); stainedWindow(g, 's', z0, -49, 8.4, 2.4, 2.8, 0.05); g.color(C.white, 1.1); stainedWindow(g, 'n', z1, -49, 8.4, 2.4, 2.8, 0.02); }
};
EMIT.l_column = (g, b) => {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, r = (x1 - x0) / 2;
  if (b.id.startsWith('B_COL')) {          // tiang tongkat permen panggung B
    // tiap ruas prisma TERTUTUP (tutup atas & bawah = hull collider per ruas): fase ruas berselang 0.4 rad → siluet tidak berimpit;
    // dulu tabung tanpa tutup → takik segitiga di tiap sambungan tembus ke lantai di belakang padahal collider padat (QA 2026-12-02)
    for (let j = 0, y = y0; y < y1; j++, y += 0.5) { g.color(j % 2 ? C.white : C.red); g.prismY('paint', cx, cz, r * 0.9, y, Math.min(y1, y + 0.5), 8, { bottom: true, phase: j * 0.4 }); }
    g.color(C.gold); g.prismY('brass', cx, cz, r, y1 - 0.25, y1, 8, { bottom: true });   // muka bawah tepi topi (= hull)
    return;
  }
  g.color(C.graniteLight); g.box('stone', x0 - 0.05, y0, z0 - 0.05, x1 + 0.05, 0.5, z1 + 0.05);
  g.color(C.granite); g.prismY('stone', cx, cz, r * 0.92, 0.5, y1 - 0.6, 12, { smooth: true, top: false });
  g.color(C.graniteLight); g.box('stone', x0 - 0.05, y1 - 0.6, z0 - 0.05, x1 + 0.05, y1, z1 + 0.05);
};
EMIT.l_pew = (g, b) => {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max;
  g.color(C.woodDark); g.box('wood', x0, 0.45, z0, x1, 0.6, z1, { grain: 0 });
  g.box('wood', x0, 0.6, z1 - 0.15, x1, y1, z1, { grain: 0 });
  for (const x of [x0, x1 - 0.12]) g.box('wood', x, y0, z0, x + 0.12, y1, z1);
  g.color(C.red); g.box('fabric', x0 + 0.12, 0.6, z0 + 0.05, x1 - 0.12, 0.66, z1 - 0.2);
};
EMIT.l_confess = (g, b) => {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max;
  g.color(C.woodDark); g.box('wood', x0, y0, z0, x1, y1 - 0.2, z1, { grain: 1, skip: { py: true } });   // (dulu sampai y1: sebidang pita)
  g.color(0x6a1a20); g.box('fabric', x1, 0.2, z0 + 0.4, x1 + 0.04, 3.2, z1 - 0.4);
  g.color(C.gold); g.box('brass', x0, y1 - 0.2, z0, x1 + 0.06, y1, z1);
};
EMIT.l_altar = (g, b) => {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max;
  g.color(C.graniteLight); g.box('stone', x0, y0, z0, x1, y1, z1, { sub: 2, skip: { py: true } });
  g.color(0xe8e0d0); g.quad('stone', [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [x0, z1, x1, z1, x1, z0, x0, z0]);
  g.color(0x9a1c24); g.box('fabric', -51, y1, z0, -47, y1 + 0.02, z1);
  // organ pipa kuningan di dinding Selatan di atas altar
  for (let i = 0; i < 15; i++) {
    const x = -53 + i * (8 / 14), h = 4 + Math.sin((i / 14) * Math.PI) * 5;
    g.color(C.gold); g.prismY('brass', x, -58.2, 0.22, 4.2, 4.2 + h, 8, { smooth: true });
  }
  g.color(C.woodDark); g.box('wood', -54, 3.38, -58.5, -44, 4.2, -57.6);   // (bawah 3.4 = sebidang ambang jendela di belakangnya)
  // pohon Natal kecil di kedua sisi altar + lilin
  for (const x of [-53, -45]) { g.color(0x2f6a3c); for (let i = 0; i < 3; i++) g.prismY('pine', x, -56.5, 0.9 - i * 0.25, y1 + i * 0.7, y1 + 1.0 + i * 0.7, 8, { rTop: 0.05 }); g.color(C.warm, 2); g.boxC('glow', x, y1 + 2.45, -56.5, 0.18, 0.18, 0.18); }
  for (let i = 0; i < 9; i++) { const x = -52.5 + i * 0.9; g.color(C.white); g.prismY('paint', x, -55, 0.06, y1, y1 + 0.5 + (i % 3) * 0.2, 6); g.color(C.warm, 2.2); g.boxC('glow', x, y1 + 0.62 + (i % 3) * 0.2, -55, 0.06, 0.12, 0.06); }
  lamp(-49, 3.5, -56, 2.6, 0.85);
};
EMIT.l_altartable = (g, b) => {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  g.color(0xf4f2ec); g.box('fabric', x0, y0, z0, x1, y1, z1);
  g.color(C.gold); g.box('brass', x0 - 0.02, y1 - 0.25, z0 - 0.02, x1 + 0.02, y1 - 0.15, z1 + 0.02);
  g.box('brass', cx - 0.06, y1, cz - 0.06, cx + 0.06, y1 + 1.2, cz + 0.06); g.box('brass', cx - 0.35, y1 + 0.75, cz - 0.05, cx + 0.35, y1 + 0.87, cz + 0.05);
  for (const x of [x0 + 0.3, x1 - 0.3]) { g.color(C.gold); g.prismY('brass', x, cz, 0.08, y1, y1 + 0.6, 6); g.color(C.warm, 2.4); g.boxC('glow', x, y1 + 0.72, cz, 0.07, 0.16, 0.07); }
};
EMIT.l_pulpit = (g, b) => {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  g.color(C.woodDark); g.prismY('wood', cx, cz, (x1 - x0) / 2, y0, y1 - 0.2, 8, { phase: Math.PI / 8 });
  g.color(C.gold); g.prismY('brass', cx, cz, (x1 - x0) / 2 + 0.02, y1 - 0.2, y1, 8, { phase: Math.PI / 8 });
};
EMIT.l_cart = (g, b, rng) => {
  const [x0, , z0] = b.min, [x1, , z1] = b.max, alongX = x1 - x0 >= z1 - z0;
  g.color(C.wood); g.box('wood', x0 + 0.2, 0.7, z0 + 0.1, x1 - 0.2, 1.4, z1 - 0.1);
  for (const [wx, wz] of alongX ? [[x0 + 0.9, z0], [x1 - 0.9, z0], [x0 + 0.9, z1 - 0.15], [x1 - 0.9, z1 - 0.15]] : [[x0, z0 + 0.9], [x0, z1 - 0.9], [x1 - 0.15, z0 + 0.9], [x1 - 0.15, z1 - 0.9]]) {
    g.push(alongX ? new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(wx, 0.65, wz + 0.15) : new THREE.Matrix4().makeRotationZ(Math.PI / 2).setPosition(wx + 0.15, 0.65, wz));
    g.color(C.woodDark); g.prismY('wood', 0, 0, 0.62, -0.15, 0, 10, { bottom: true }); g.pop();
  }
  const n = 4;
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n, px = alongX ? x0 + 0.4 + t * (x1 - x0 - 0.8) : (x0 + x1) / 2, pz = alongX ? (z0 + z1) / 2 : z0 + 0.4 + t * (z1 - z0 - 0.8);
    giftBox(g, px - 0.32, 1.4, pz - 0.32, px + 0.32, 1.4 + 0.45 + rng() * 0.5, pz + 0.32, C.bulbs[i % 4], C.gold);
  }
};
EMIT.l_treelot = (g, b) => {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max;
  g.color(C.woodDark); g.box('wood', x0, y0, z0, x1, 0.3, z1);
  for (let i = 0; i < 5; i++) for (let k = 0; k < 2; k++) {
    const x = x0 + 0.5 + i * ((x1 - x0 - 1) / 4), z = z0 + 0.8 + k * ((z1 - z0) - 1.6);
    g.color(0x2f6a3c); g.prismY('pine', x, z, 0.55, 0.3, y1 - 0.5, 7, { rTop: 0.05 });
    g.color(0xd8d0c0); g.box('fabric', x - 0.5, 1.0, z - 0.04, x + 0.5, 1.1, z + 0.04);
  }
};

// ───────────────────────── tengah selatan, zona B
EMIT.l_stage = (g, b, rng) => {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max;
  g.color(0x8a1c22); g.box('fabric', x0, y0, z0, x1, y1 - 0.15, z1, { sub: 2, skip: { py: true } });
  // papan lantai rata tapak = collider (dulu menjorok 0.05 → muka atasnya sebidang anak tangga teratas di 4 sisi = z-fighting)
  g.color(C.wood); g.box('wood', x0, y1 - 0.15, z0, x1, y1, z1, { grain: 0, skip: { ny: true } });
  stringLights(g, [x0, y1 - 0.3, z0 - 0.08], [x1, y1 - 0.3, z0 - 0.08], 48, 0.0, rng, [C.warm, 0xffffff, C.red]);
  stringLights(g, [x0, y1 - 0.3, z1 + 0.08], [x1, y1 - 0.3, z1 + 0.08], 48, 0.0, rng, [C.warm, 0xffffff, C.red]);
  for (const [x, z] of [[38, -44], [46, -44], [38, -48], [46, -48]] as const) lamp(x, 3.5, z, 2.4, 0.8);
};
EMIT.l_stroof = (g, b, rng) => {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max;
  g.color(C.woodDark); g.box('wood', x0, y0, z0, x1, y1, z1);
  stringLights(g, [x0, y0 - 0.05, z1 + 0.05], [x1, y0 - 0.05, z1 + 0.05], 60, 0.3, rng);
  stringLights(g, [x0, y0 - 0.05, z0 - 0.05], [x1, y0 - 0.05, z0 - 0.05], 60, 0.3, rng);
  icicles(g, true, x0, x1, z0 - 0.02, y0, rng); icicles(g, true, x0, x1, z1 + 0.02, y0, rng);
  signQuad(g, 'n', z1, 36, 48, 8.75, 10.25, SIGN_UV.workshop, 0.08);
  for (let i = 0; i < 4; i++) lantern(g, 36.5 + i * 3.6, y0 - 0.7, (z0 + z1) / 2, 0.8);
};
EMIT.l_reindeer = (g, b) => {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max, cz = (z0 + z1) / 2, H = y1 - y0;
  g.color(0x7a5232);
  g.box('paint', x0 + 0.3, y0 + H * 0.4, z0 + 0.1, x1 - 0.7, y0 + H * 0.68, z1 - 0.1);
  for (const x of [x0 + 0.45, x1 - 0.95]) for (const z of [z0 + 0.15, z1 - 0.35]) g.box('paint', x, y0, z, x + 0.2, y0 + H * 0.42, z + 0.2);
  g.box('paint', x1 - 0.85, y0 + H * 0.62, cz - 0.2, x1 - 0.45, y0 + H * 0.85, cz + 0.2);
  g.box('paint', x1 - 0.65, y0 + H * 0.78, cz - 0.22, x1 - 0.1, y0 + H * 0.92, cz + 0.22);
  g.color(0xc8a070); for (const s of [-1, 1]) { g.box('paint', x1 - 0.6, y0 + H * 0.92, cz + s * 0.15 - 0.04, x1 - 0.5, y1, cz + s * 0.15 + 0.04); g.box('paint', x1 - 0.75, y1 - 0.25, cz + s * 0.15 - 0.04, x1 - 0.35, y1 - 0.15, cz + s * 0.15 + 0.04); }
  g.color(0xff2020, 2.4); g.box('glow', x1 - 0.12, y0 + H * 0.83, cz - 0.08, x1, y0 + H * 0.89, cz + 0.08);
  g.color(C.red); g.box('fabric', x1 - 0.9, y0 + H * 0.6, z0 + 0.05, x1 - 0.8, y0 + H * 0.69, z1 - 0.05);   // (0.68 = sebidang punggung)
};
EMIT.l_workshop = (g, b, rng) => {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max;
  g.color(0x8e2a24); g.box('wood', x0, y0, z0, x1, y1, z1, { grain: 1, sub: 3, skip: { py: true } });
  g.color(C.white);
  // lis sudut di LUAR dinding (dulu masuk 0.03 → muka ujungnya sebidang muka dinding = z-fighting)
  for (const sz of [z0, z1]) g.box('paint', x0 - 0.07, 0, sz === z0 ? z0 : z1 - 0.4, x0, y1, sz === z0 ? z0 + 0.4 : z1);
  // pintu gudang besar (muka Barat) + jendela bersinar
  const f = face(b, 'w');
  g.color(0x6a1e1a); faceBox(g, 'wood', 'w', f.plane, -60, -54, 0, 5.4, 0.08);
  // garis tengah pintu sampai 5.38 (5.4 = puncaknya sebidang puncak daun pintu = z-fighting)
  g.color(C.white); faceBox(g, 'paint', 'w', f.plane, -60, -54, 5.4, 5.6, 0.1); faceBox(g, 'paint', 'w', f.plane, -57.1, -56.9, 0, 5.38, 0.1);
  for (const s of [-62, -52]) windowAt(g, 'w', f.plane, s, 2.0, 1.4, 1.6, rng, { lit: 1, shutter: C.green, frame: C.white });
  for (const s of [-61, -57, -53]) windowAt(g, 'w', f.plane, s, 6.8, 1.2, 1.5, rng, { lit: 1, shutter: null, frame: C.white });
  wreath(g, 'w', f.plane, -57, 6.5, 0.8, rng);
  const fn = face(b, 'n');
  windowAt(g, 'n', fn.plane, 57, 2.4, 1.6, 1.8, rng, { lit: 1, shutter: C.green, frame: C.white });
  signQuad(g, 'n', fn.plane, 54.6, 59.4, 7.0, 8.4, SIGN_UV.workshop, 0.06);
  lamp(f.plane - 1.5, 3, -57, 2.4, 0.8); lamp(57, 3, fn.plane + 1.5, 2.2, 0.8);
};
EMIT.l_chimney = (g, b) => {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max;
  g.color(0xb85a40); g.box('brick', x0, y0, z0, x1, y1 - 0.4, z1, { sub: 2 });
  g.color(C.graniteDark); g.box('stone', x0 - 0.12, y1 - 0.4, z0 - 0.12, x1 + 0.12, y1, z1 + 0.12);
  g.color(0x220e08); g.box('paint', x0 + 0.25, y1 - 0.02, z0 + 0.25, x1 - 0.25, y1 + 0.01, z1 - 0.25);
};
/** Nutcracker raksasa: alas sepatu bot hitam (balok cover), lalu tingkat jaket merah berkancing emas, kepala & topi tinggi. */
EMIT.l_nut = (g, b) => {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  const t = b.id.endsWith('T_1') ? 1 : b.id.endsWith('T_2') ? 2 : b.id.endsWith('T_3') ? 3 : 0;
  if (t === 0) {           // alas + sepatu bot + celana putih
    g.color(0x1a3a6a); g.box('paint', x0, y0, z0, x1, 0.4, z1);
    g.color(C.black); g.box('paint', x0 + 0.15, 0.4, z0 + 0.15, cx - 0.05, 1.1, z1 - 0.15); g.box('paint', cx + 0.05, 0.4, z0 + 0.15, x1 - 0.15, 1.1, z1 - 0.15);
    g.color(C.white); g.box('paint', x0 + 0.2, 1.1, z0 + 0.2, cx - 0.05, y1, z1 - 0.2); g.box('paint', cx + 0.05, 1.1, z0 + 0.2, x1 - 0.2, y1, z1 - 0.2);
    return;
  }
  if (t === 1) {           // jaket merah, sabuk hitam, kancing emas, lengan
    g.color(C.red); g.box('paint', x0, y0, z0, x1, y1, z1);
    g.color(C.black); g.box('paint', x0 - 0.02, y0 + 0.3, z0 - 0.02, x1 + 0.02, y0 + 0.55, z1 + 0.02);
    g.color(C.gold); for (let i = 0; i < 4; i++) { g.boxC('brass', cx, y0 + 0.9 + i * 0.35, z0 - 0.04, 0.16, 0.16, 0.08); g.boxC('brass', cx, y0 + 0.9 + i * 0.35, z1 + 0.04, 0.16, 0.16, 0.08); }
    g.box('brass', x0 - 0.03, y1 - 0.25, z0 - 0.03, x1 + 0.03, y1 - 0.12, z1 + 0.03);
    return;
  }
  if (t === 2) {           // kepala: wajah, mata, janggut putih, mulut
    g.color(C.skin); g.box('paint', x0, y0, z0, x1, y1, z1);
    g.color(C.white); g.box('paint', x0 - 0.04, y0, z0 - 0.04, x1 + 0.04, y0 + 0.35, z1 + 0.04);
    g.color(C.black); for (const s of [-0.25, 0.25]) { g.boxC('paint', cx + s, y0 + 0.65, z0 - 0.03, 0.12, 0.12, 0.05); g.boxC('paint', cx + s, y0 + 0.65, z1 + 0.03, 0.12, 0.12, 0.05); }
    g.color(0xd04040); g.boxC('paint', cx, y0 + 0.5, z0 - 0.04, 0.2, 0.2, 0.08); g.boxC('paint', cx, y0 + 0.5, z1 + 0.04, 0.2, 0.2, 0.08);
    return;
  }
  g.color(C.black); g.box('paint', x0, y0, z0, x1, y1, z1);          // topi tinggi + pita emas + jambul
  g.color(C.gold); g.box('brass', x0 - 0.02, y0 + 0.1, z0 - 0.02, x1 + 0.02, y0 + 0.25, z1 + 0.02);
  g.color(C.red); g.boxC('fabric', cx, y1 + 0.2, cz, 0.18, 0.4, 0.18);
};
EMIT.l_conveyor = (g, b, rng) => {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max;
  g.color(0x5a6068); for (const x of [x0 + 0.2, x1 - 0.4]) g.box('metal', x, y0, z0 + 0.2, x + 0.2, y1 - 0.25, z1 - 0.2);
  g.color(0x1c1c1c); g.box('metal', x0, y1 - 0.25, z0, x1, y1, z1);
  for (let i = 0; i < 3; i++) { const x = x0 + 0.5 + i * 1.2; giftBox(g, x, y1, z0 + 0.4, x + 0.7, y1 + 0.5 + rng() * 0.3, z1 - 0.4, C.bulbs[i], C.gold); }
};

// ───────────────────────── spawn Biru "Pondok Kayu"
EMIT.l_logwall = (g, b, rng) => {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max;
  g.color(0xa06e44); g.box('log', x0, y0, z0, x1, y1 - 0.4, z1, { sub: 3 });
  g.color(C.woodDark); g.box('wood', x0 - 0.06, y1 - 0.4, z0 - 0.06, x1 + 0.06, y1, z1 + 0.06);
  const f = face(b, 'n'), fs = face(b, 's');
  if (x1 - x0 > 8) { wreath(g, 'n', f.plane, (x0 + x1) / 2, 5, 0.9, rng); wreath(g, 's', fs.plane, (x0 + x1) / 2, 5, 0.9, rng); }
  garland(g, [x0, y1 + 0.05, (z0 + z1) / 2], [x1, y1 + 0.05, (z0 + z1) / 2], 0.3, rng);
  for (const x of [x0, x1]) { lantern(g, x, y1 + 0.5, (z0 + z1) / 2, 0.9); lamp(x, y1 - 1.5, (z0 + z1) / 2 + 1.5, 1.8, 0.7); lamp(x, y1 - 1.5, (z0 + z1) / 2 - 1.5, 1.8, 0.7); }
};
EMIT.l_aling = (g, b, rng) => {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max;
  g.color(C.woodLight); g.box('wood', x0, y0, z0, x1, y1, z1, { grain: 1, sub: 3 });
  // tiang tiap ±3 u; tiang ujung menjorok 0.05 dari ujung dinding (dulu dijepit ke ujung → muka ujungnya sebidang dinding = z-fighting)
  const np = Math.max(1, Math.round((x1 - x0) / 3));
  g.color(C.woodDark);
  for (let i = 0; i <= np; i++) {
    const x = x0 + (i * (x1 - x0)) / np, a = i === 0 ? x0 - 0.05 : i === np ? x1 - 0.25 : x - 0.15, c = i === 0 ? x0 + 0.25 : i === np ? x1 + 0.05 : x + 0.15;
    g.box('wood', a, y0, z0 - 0.05, c, y1 + 0.2, z1 + 0.05);
  }
  const f = face(b, 'n'), fs = face(b, 's');
  for (const s of [x0 + (x1 - x0) * 0.3, x0 + (x1 - x0) * 0.7]) { wreath(g, 'n', f.plane, s, 3.8, 0.7, rng); wreath(g, 's', fs.plane, s, 3.8, 0.7, rng); }
  stringLights(g, [x0, y1 + 0.1, z0 - 0.06], [x1, y1 + 0.1, z0 - 0.06], Math.round((x1 - x0) * 2), 0.25, rng);
};
EMIT.l_lodge = (g, b, rng) => {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max;
  g.color(0x9a6a40); g.box('log', x0, y0, z0, x1, y1, z1, { sub: 3, skip: { py: true } });
  const f = face(b, 'n');
  for (const s of [-5.5, 5.5]) windowAt(g, 'n', f.plane, s, 1.6, 1.8, 1.8, rng, { lit: 1, shutter: C.red });
  g.color(0x5a2e18); faceBox(g, 'wood', 'n', f.plane, -1, 1, 0, 2.8, 0.08);
  wreath(g, 'n', f.plane, 0, 2.0, 0.45, rng);
  lantern(g, -1.6, 2.8, f.plane + 0.3, 0.8); lantern(g, 1.6, 2.8, f.plane + 0.3, 0.8);
  stringLights(g, [x0, y1 - 0.1, f.plane + 0.15], [x1, y1 - 0.1, f.plane + 0.15], 36, 0.25, rng);
  lamp(0, 2.5, f.plane + 2, 2.5, 0.9);
};

// ───────────────────────── hull: atap, menara, komidi putar, lokomotif, pohon, air mancur, lonceng, gundukan salju
const ROOF_STYLE: Partial<Record<string, { gable: K; gableCol: number; roof: number }>> = {
  l_house: { gable: 'plaster', gableCol: 0xf1e3c8, roof: 0x5a5e68 }, l_shop: { gable: 'plaster', gableCol: 0xeee0c8, roof: 0x8e4a3c },
  l_station: { gable: 'plaster', gableCol: 0xf0e2c4, roof: 0x4c5360 }, l_cath: { gable: 'stone', gableCol: C.granite, roof: 0x434852 },
  l_stallroof: { gable: 'wood', gableCol: C.woodLight, roof: 0x9a3a32 }, l_ginger: { gable: 'paint', gableCol: 0x9a5a2a, roof: 0xf4f0ea },
  l_hut: { gable: 'log', gableCol: 0xb07a4c, roof: 0x5a5e68 }, l_stable: { gable: 'wood', gableCol: 0x7a5232, roof: 0xc8a860 },
  l_wroof: { gable: 'wood', gableCol: 0x8e2a24, roof: 0x5a4a40 }, l_stroof: { gable: 'wood', gableCol: C.woodLight, roof: 0x7a3a2a },
  l_workshop: { gable: 'wood', gableCol: 0x8e2a24, roof: 0x4a4e58 }, l_lodge: { gable: 'log', gableCol: 0x9a6a40, roof: 0x4a4e58 },
};
/** Bubungan kayu menjorok 0.03 di luar kedua bidang pelana (dulu ujungnya sebidang segitiga pelana = z-fighting di puncak). */
const RIDGE_OUT = LC_RIDGE_OUT;
function gableRoofZ(g: Geo, h: LcHull, rng: Rng, alongX: boolean, inner?: { X0: number; X1: number; Z0: number; Z1: number }) {
  const P = (i: number): V3 => [h.pts[i * 3], h.pts[i * 3 + 1], h.pts[i * 3 + 2]];
  const st = ROOF_STYLE[h.style] ?? { gable: 'plaster' as K, gableCol: C.plaster, roof: C.roof };
  if (!alongX) {
    const [a, b2, c, d, r0, r1] = [P(0), P(1), P(2), P(3), P(4), P(5)];      // a(x0,z0) b(x1,z0) c(x0,z1) d(x1,z1) r0(z0) r1(z1)
    const L = Math.hypot(r0[0] - a[0], r0[1] - a[1]), Z = c[2] - a[2];
    g.color(st.roof); g.quad('roof', a, c, r1, r0, [0, 0, Z, 0, Z, L, 0, L]); g.quad('roof', d, b2, r0, r1, [0, 0, Z, 0, Z, L, 0, L]);
    g.color(st.gableCol); g.tri(st.gable, b2, a, r0); g.tri(st.gable, c, d, r1);
    g.color(C.timber); g.box('timber', r0[0] - 0.2, r0[1] - 0.12, r0[2] - RIDGE_OUT, r0[0] + 0.2, r0[1] + 0.08, r1[2] + RIDGE_OUT);
    soffit(g, a, b2, d, c, inner);
    icicles(g, false, a[2], c[2], a[0] - 0.02, a[1], rng); icicles(g, false, b2[2], d[2], b2[0] + 0.02, b2[1], rng);
  } else {
    const [a, c, b2, d, r0, r1] = [P(0), P(1), P(2), P(3), P(4), P(5)];      // a(x0,z0) c(x0,z1) b(x1,z0) d(x1,z1) r0(x0) r1(x1)
    const L = Math.hypot(r0[2] - a[2], r0[1] - a[1]), X = b2[0] - a[0];
    g.color(st.roof); g.quad('roof', b2, a, r0, r1, [0, 0, X, 0, X, L, 0, L]); g.quad('roof', c, d, r1, r0, [0, 0, X, 0, X, L, 0, L]);
    g.color(st.gableCol); g.tri(st.gable, a, c, r0); g.tri(st.gable, d, b2, r1);
    g.color(C.timber); g.box('timber', r0[0] - RIDGE_OUT, r0[1] - 0.12, r0[2] - 0.2, r1[0] + RIDGE_OUT, r0[1] + 0.08, r0[2] + 0.2);
    soffit(g, a, b2, d, c);
    icicles(g, true, a[0], b2[0], a[2] - 0.02, a[1], rng); icicles(g, true, c[0], d[0], c[2] + 0.02, c[1], rng);
  }
}
/** Muka bawah hull atap (a(x0,z0) b(x1,z0) d(x1,z1) c(x0,z1) setinggi lis, menghadap bawah): dulu atap = selembar quad → lis yang
 *  menjorok tembus ke langit dari bawah, padahal hull atap pejal (sapuan kedalaman 2026-12-01). inner = ruang dalam terbuka (katedral:
 *  langit-langit kayu miring sendiri) → soffit hanya di atas dinding & lis. */
function soffit(g: Geo, a: V3, b: V3, d: V3, c: V3, inner?: { X0: number; X1: number; Z0: number; Z1: number }) {
  const y = a[1], q = (x0: number, x1: number, z0: number, z1: number) => {
    if (x1 - x0 > 1e-4 && z1 - z0 > 1e-4) g.quad('timber', [x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1], [x0, z0, x1, z0, x1, z1, x0, z1]);
  };
  g.color(C.timber);
  const [X0, X1, Z0, Z1] = [a[0], b[0], a[2], c[2]];
  if (!inner) { q(X0, X1, Z0, Z1); return; }
  void d;
  q(X0, X1, Z0, inner.Z0); q(X0, X1, inner.Z1, Z1); q(X0, inner.X0, inner.Z0, inner.Z1); q(inner.X1, X1, inner.Z0, inner.Z1);
}
function pyramidRoof(g: Geo, h: LcHull, color: number) {
  const P = (i: number): V3 => [h.pts[i * 3], h.pts[i * 3 + 1], h.pts[i * 3 + 2]];
  const [a, b2, c, d, t] = [P(0), P(1), P(2), P(3), P(4)];
  g.color(color);
  g.tri('roof', b2, a, t); g.tri('roof', c, d, t); g.tri('roof', a, c, t); g.tri('roof', d, b2, t);
  soffit(g, a, b2, d, c);   // alas hull menghadap bawah (dulu tanpa alas: dari bawah lis atap menara jam tembus ke langit, hull tetap pejal)
  g.color(C.gold); g.prismY('brass', t[0], t[2], 0.12, t[1] - 0.3, t[1] + 1.4, 6); g.color(0xfff0b0, 2.0); g.boxC('glow', t[0], t[1] + 1.65, t[2], 0.4, 0.4, 0.4);
}
function carouselHull(g: Geo, h: LcHull, rng: Rng) {
  const { x, z, r } = CAROUSEL;
  if (h.id === 'CAR_FLOOR') {
    g.color(C.woodLight); g.prismY('wood', x, z, r, 0, 0.4, 16, { phase: 0 });
    g.color(C.gold); g.prismY('brass', x, z, r + 0.02, 0.28, 0.42, 16, { top: false });
    for (let i = 0; i < 32; i++) { const a = (i / 32) * Math.PI * 2, ph = rng(); g.color(i % 2 ? C.warm : 0xffffff, 1.7); g.boxC('twinkle', x + Math.cos(a) * (r + 0.05), 0.2, z + Math.sin(a) * (r + 0.05), 0.12, 0.12, 0.12, { uv: () => [ph, 0] }); }
    lamp(x, 2.5, z, 4.5, 0.85);
    return;
  }
  if (h.id === 'CAR_POLE') {
    g.color(C.gold); g.prismY('brass', x, z, 1.3, 0.4, 7.2, 16, { smooth: true, top: false });
    g.color(0xf4e0c8); for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; g.color(C.warm, 1.4); g.boxC('glow', x + Math.cos(a) * 1.31, 4.6, z + Math.sin(a) * 1.31, 0.3, 1.8, 0.3); }
    return;
  }
  if (h.id === 'CAR_TOP') {
    const R = r + 0.8, n = 16;
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2;
      g.color(i % 2 ? C.red : C.white);
      g.tri('paint', [x + Math.cos(a1) * R, 7.2, z + Math.sin(a1) * R], [x + Math.cos(a0) * R, 7.2, z + Math.sin(a0) * R], [x, 9.6, z]);
      g.tri('paint', [x + Math.cos(a0) * R, 7.2, z + Math.sin(a0) * R], [x + Math.cos(a1) * R, 7.2, z + Math.sin(a1) * R], [x, 7.2, z]);
    }
    g.color(C.gold); g.prismY('brass', x, z, R + 0.03, 6.8, 7.25, 16, { top: false });
    for (let i = 0; i < 40; i++) { const a = (i / 40) * Math.PI * 2, ph = rng(); g.color(C.bulbs[i % 6], 1.8); g.boxC('twinkle', x + Math.cos(a) * (R + 0.06), 7.0, z + Math.sin(a) * (R + 0.06), 0.14, 0.14, 0.14, { uv: () => [ph, 0] }); }
    g.color(C.gold); g.prismY('brass', x, z, 0.12, 9.6, 10.6, 6); g.color(0xfff0b0, 2); g.boxC('glow', x, 10.75, z, 0.4, 0.4, 0.4);
    return;
  }
  // kuda (balok hull terputar): badan, kepala, kaki, tiang emas
  let cx = 0, cz = 0;
  for (let i = 0; i < h.pts.length; i += 3) { cx += h.pts[i]; cz += h.pts[i + 2]; }
  cx /= h.pts.length / 3; cz /= h.pts.length / 3;
  const yaw = Math.atan2(cx - x, cz - z) + Math.PI / 2;
  g.push(new THREE.Matrix4().makeRotationY(yaw).setPosition(cx, 0, cz));
  const LOOK: Record<string, [K, number]> = { body: ['paint', C.white], head: ['paint', C.white], leg: ['paint', C.white], saddle: ['brass', C.gold],
    pole: ['brass', C.gold], blanket: ['fabric', C.red] };
  for (const [tag, mn, mx] of LC_HORSE_PARTS) { const [k, col] = LOOK[tag]; g.color(col); g.box(k, mn[0], mn[1], mn[2], mx[0], mx[1], mx[2]); }   // = collider
  g.pop();
}
function treeHull(g: Geo, h: LcHull, rng: Rng) {
  const i = Number(h.id.slice(-1)) - 1, [y0, y1, r0, r1] = TREE_TIERS[i], [cx, cz] = TREE_C;
  pineSkirt(g, cx, cz, y0, y1, r0, r1, TREE_SEG, rng, 0x47905a, 0);
  // hiasan: bola bersinar (kelap-kelip) di permukaan + garland emas spiral
  const n = Math.round(r0 * 10);
  for (let k = 0; k < n; k++) {
    const t = rng(), y = y0 + (y1 - y0) * (0.1 + t * 0.85), rr = r0 + (r1 - r0) * ((y - y0) / (y1 - y0)), a = rng() * Math.PI * 2, ph = rng();
    g.color(C.bulbs[Math.floor(rng() * C.bulbs.length)], 1.7);
    g.boxC('twinkle', cx + Math.cos(a) * (rr + 0.12), y, cz + Math.sin(a) * (rr + 0.12), 0.3, 0.3, 0.3, { uv: () => [ph, 0] });
  }
  g.color(C.gold);
  for (let k = 0; k < 40; k++) {
    const t = k / 40, y = y0 + (y1 - y0) * t, rr = r0 + (r1 - r0) * t + 0.08, a = t * Math.PI * 3 + i * 1.3;
    g.boxC('brass', cx + Math.cos(a) * rr, y, cz + Math.sin(a) * rr, 0.3, 0.14, 0.3);
  }
  if (i === TREE_TIERS.length - 1) {          // bintang puncak
    g.color(0xfff0b0, 2.8);
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2 + Math.PI / 2;
      g.push(new THREE.Matrix4().makeRotationZ(a).setPosition(cx, y1 + 1.3, cz));
      g.box('glow', -0.18, 0, -0.12, 0.18, 1.1, 0.12);
      g.pop();
    }
    g.boxC('glow', cx, y1 + 1.3, cz, 0.6, 0.6, 0.3);
  }
}
/** Rok daun pinus: kerucut terpancung (permukaan = hull) dari quad per kolom; tepi bawah bergerigi menjuntai; bagian atas tiap rok
 *  tertutup SALJU (batas bergerigi acak per kolom, `snow` = proporsi rata-rata; 0 = tanpa salju — pohon Natal berhias).
 *  Gerigi = garis kerucut DIPERPANJANG ke bawah y0 (t < 0): kedua titik tiap kolom di garis pelukis yang sama dengan hull → quad
 *  sebidang dengan muka hull, di atas y0 visual = collider persis; rumbai di bawah y0 = hiasan tanpa collider (QA 2026-12-02: dulu
 *  titik bawah turun tegak lurus di jari-jari r0 → muka lebih curam, masuk ke DALAM hull ≤ 0.37 u = bekas peluru melayang). */
export function pineSkirt(g: Geo, cx: number, cz: number, y0: number, y1: number, r0: number, r1: number, seg: number, rng: Rng, col: number, snow = 0.42) {
  const H = y1 - y0, P = (a: number, t: number): V3 => {
    const r = r0 + (r1 - r0) * t;
    return [cx + Math.cos(a) * r, y0 + H * t, cz + Math.sin(a) * r];
  };
  const shade = 0.85 + rng() * 0.2;
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
    const d0 = (i % 2 ? 0.16 : 0.02) * r0, d1 = ((i + 1) % 2 ? 0.16 : 0.02) * r0;      // gerigi ujung dahan (kedalaman di bawah y0)
    const ts = snow > 0 ? Math.min(0.92, Math.max(0.15, 1 - snow + (rng() - 0.5) * 0.3)) : 1;
    const L0 = Math.PI * 2 * r0 * (i / seg), L1 = Math.PI * 2 * r0 * ((i + 1) / seg);
    g.color(col, shade);
    // urutan CCW dari luar: (a1 bawah) (a0 bawah) (a0 atas) (a1 atas)
    g.quad('pine', P(a1, -d1 / H), P(a0, -d0 / H), P(a0, ts), P(a1, ts), [L1, -d1, L0, -d0, L0, ts * H, L1, ts * H]);
    if (ts < 1) { g.color(C.snow); g.quad('snow', P(a1, ts), P(a0, ts), P(a0, 1), P(a1, 1), [L1, ts * H, L0, ts * H, L0, H, L1, H]); }
  }
  g.color(0x16301c); g.disc('pine', cx, y0, cz, r0, seg, -1);   // alas = muka bawah hull (segi-seg yang sama; dulu 0.98·r0 → cincin tembus)
}
export function emitHull(g: Geo, h: LcHull, rng: Rng) {
  const st = h.style;
  if (h.id === 'ST_CLOCK_R') { pyramidRoof(g, h, 0x3e4a5a); return; }
  if (h.id === 'CT_SPIRE') { pyramidRoof(g, h, 0x3a4250); return; }
  if (st === 'l_carousel') { carouselHull(g, h, rng); return; }
  if (st === 'l_xtree') { treeHull(g, h, rng); return; }
  if (st === 'l_bell') {   // lonceng gapura Jembatan Lonceng (dulu hull tanpa visual = lonceng tak terlihat menahan peluru di atas geladak)
    const yMouth = h.pts[1];
    g.color(C.gold); bell(g, 0, 10, yMouth, 1, 16);                    // = hull lathe(0, 10, BELL_PROFILE, SEG 16)
    return;
  }
  if (st === 'l_firepit') {   // api unggun Spawn Biru (dulu hull tanpa visual): cincin batu, abu & bara rata di bibir
    const { x, z, r0, r1, h: fh, n } = LC_FIREPIT;
    g.color(C.graniteDark); g.prismY('stone', x, z, r0, 0, fh, n, { rTop: r1, top: false });
    g.color(0x1d1814); g.disc('glow', x, fh, z, r1, n, 1);              // abu gelap tanpa cahaya (bucket batu = ikut shader salju → putih)
    g.color(0xff7a2a, 2.4); g.disc('glow', x, fh + 0.004, z, r1 * 0.55, n, 1);
    lamp(x, 1.4, z, 3, 0.9);
    return;
  }
  if (st === 'l_pine' || st === 'l_snowbank') return;      // nature.ts
  if (st === 'l_fountain') {
    const { x, z, r } = FOUNTAIN;
    if (h.id === 'FTN_BASIN') {
      g.color(C.granite); g.prismY('stone', x, z, r, 0, 1.2, 16, { top: false });
      g.color(C.graniteLight); g.disc('stone', x, 1.2, z, r, 16, 1, 0, 1, r - 0.35);
      g.color(0xcfe8f6); g.disc('ice', x, 1.12, z, r - 0.35, 16, 1);
      lamp(x, 2, z, 2.5, 0.5);
    } else {
      g.color(0xcfe9f8); latheGeo(g, 'ice', x, z, FOUNTAIN_JET, FOUNTAIN_SEG, true);   // = collider (latheHulls per pasang cincin)
      for (let k = 0; k < 14; k++) {                    // sulur air beku menjuntai di sekeliling semburan
        const a = (k / 14) * Math.PI * 2 + rng() * 0.2, y = 2.2 + rng() * 3.4, rr = 0.95 - (y - 1.2) * 0.14;
        g.color(rng() < 0.5 ? 0xe4f6ff : 0xbfe2f6);
        g.prismY('ice', x + Math.cos(a) * rr, z + Math.sin(a) * rr, 0.02, 1.2, y, 5, { rTop: 0.12 + rng() * 0.08, top: false });
      }
      g.color(0x9fd8ff, 1.4); g.boxC('glow', x, 1.24, z, 1.6, 0.03, 1.6);
      g.color(0xfff0b0, 2.2); g.boxC('glow', x, 7.25, z, 0.3, 0.3, 0.3);
    }
    return;
  }
  if (h.id.startsWith('TR_') && h.id.endsWith('_R')) {          // atap gerbong melengkung
    const P: V3[] = [];
    for (let i = 0; i < h.pts.length / 3; i++) P.push([h.pts[i * 3], h.pts[i * 3 + 1], h.pts[i * 3 + 2]]);
    const half = P.length / 2;
    g.color(0x3a3c42);
    for (let i = 0; i < half - 1; i++) g.quad('metal', P[i], P[i + 1], P[half + i + 1], P[half + i]);
    for (const off of [0, half]) for (let i = 1; i < half - 1; i++) {
      if (off === 0) g.tri('metal', P[0], P[i + 1], P[i]); else g.tri('metal', P[off], P[off + i], P[off + i + 1]);
    }
    return;
  }
  if (h.id === 'TR_LO_BOIL') {
    g.push(new THREE.Matrix4().makeRotationZ(-Math.PI / 2).setPosition(36, 4.1, 77.5));
    g.color(C.black); g.prismY('metal', 0, 0, 2.1, 0, 11.4, 16, { smooth: true, bottom: true });
    g.color(C.gold); for (let i = 1; i < 5; i++) g.prismY('brass', 0, 0, 2.13, i * 2.3, i * 2.3 + 0.18, 16, { smooth: true, top: false });
    g.color(0x2a2a2e); g.prismY('metal', 0, 0, 2.18, 11.2, 11.45, 16, { top: false });
    g.pop();
    g.color(C.red); g.boxC('paint', 47.45, 4.1, 77.5, 0.1, 1.6, 1.6);
    g.color(C.gold); g.boxC('brass', 47.5, 4.1, 77.5, 0.12, 0.5, 0.5);
    for (let k = 0; k < 9; k++) { const a = (k / 9) * Math.PI * 2; g.color(0x2f6a3c); g.boxC('pine', 47.5, 4.1 + Math.sin(a) * 1.3, 77.5 + Math.cos(a) * 1.3, 0.3, 0.45, 0.45); }
    return;
  }
  if (h.id === 'TR_LO_STACK') { g.color(C.black); g.prismY('metal', 45, 77.5, 0.7, 6.0, 9.4, 12, { rTop: 1.05, top: false }); g.color(C.gold); g.prismY('brass', 45, 77.5, 1.07, 9.1, 9.4, 12, { top: false }); return; }
  if (h.id === 'TR_LO_DOME') { latheGeo(g, 'brass', 40.5, 77.5, [[6, 0.85], [6.7, 0.8], [7.2, 0.5], [7.35, 0.1]], 12, false); return; }
  if (h.id === 'TR_LO_PLOW') {
    const P = (i: number): V3 => [h.pts[i * 3], h.pts[i * 3 + 1], h.pts[i * 3 + 2]];
    // baji bajak salju: 6 titik [48,0,75.6] [48,0,79.4] [48,1.4,75.6] [48,1.4,79.4] [50,0,77.5] [49.2,1.4,77.5]
    g.color(C.red);
    quadOut(g, 'paint', P(0), P(4), P(5), P(2), [0.3, 0.2, -1]);
    quadOut(g, 'paint', P(4), P(1), P(3), P(5), [0.3, 0.2, 1]);
    triOut(g, 'paint', P(2), P(5), P(3), [0, 1, 0]);
    quadOut(g, 'paint', P(0), P(1), P(3), P(2), [-1, 0, 0]);   // punggung bajak (= hull): kolong sasis 0…0.3 kini terbuka di depannya
    return;
  }
  if (h.id === 'ST_ROOF' || h.id === 'B_ROOF_G' || h.id === 'BS_LODGE_R' || h.id === 'E_HUT_R'
    || (h.id.endsWith('_G') && st === 'l_stallroof')) { gableRoofZ(g, h, rng, true); return; }
  if (h.pts.length === 18) gableRoofZ(g, h, rng, false, h.id === 'CAT_ROOF' ? LC_CATH_IN : undefined);
}

// ───────────────────────── tangga & jembatan
export function emitStairs(g: Geo) {
  for (const s of LC_STAIRS) {
    const f = stairFrame(s), wood = s.id.startsWith('BR_E') || s.id.startsWith('B_STEP'), bridge = s.id.startsWith('BR_');
    if (bridge) {          // ramp jembatan: permukaan miring berbatu/papan + dinding samping
      const [xa, xb] = f.x, zf = f.foot, zt = f.top, y0 = f.y0, y1 = f.y1;
      g.color(wood ? C.wood : 0xdcdcdc);
      if (zt < zf) g.quad(wood ? 'wood' : 'cobble', [xa, y0, zf], [xb, y0, zf], [xb, y1, zt], [xa, y1, zt], [xa, zf, xb, zf, xb, zt, xa, zt]);
      else g.quad(wood ? 'wood' : 'cobble', [xb, y0, zf], [xa, y0, zf], [xa, y1, zt], [xb, y1, zt], [xb, zf, xa, zf, xa, zt, xb, zt]);
      g.color(wood ? 0x8e2a24 : C.granite);
      const k: K = wood ? 'wood' : 'stone';
      for (const x of [xa, xb]) triOut(g, k, [x, y0, zf], [x, y0, zt], [x, y1, zt], [x === xa ? -1 : 1, 0, 0]);
      // pangkal di tepi sungai (= hull; dulu terbuka), UV dunia seperti tebing parit
      if (zt > zf) g.quad(k, [xa, y0, zt], [xb, y0, zt], [xb, y1, zt], [xa, y1, zt], [xa, y0, xb, y0, xb, y1, xa, y1], 4, 2);
      else g.quad(k, [xb, y0, zt], [xa, y0, zt], [xa, y1, zt], [xb, y1, zt], [xb, y0, xa, y0, xa, y1, xb, y1], 4, 2);
      // tiang lampu di kaki ramp
      // (min < max: dulu ±0.1·sign(zt − zf) → ramp Utara (zt < zf) membalik balok = tiang lampu terbalik, muka dekat tak tergambar)
      for (const x of [xa + 0.3, xb - 0.3]) { g.color(C.iron); g.box('metal', x - 0.1, y0, zf - 0.1, x + 0.1, 4.2, zf + 0.1); lantern(g, x, 4.5, zf, 0.9); }
      lamp((xa + xb) / 2, 2.5, zf, 2.6, 0.85);
      continue;
    }
    const rise = f.y1 - f.y0, steps = Math.max(2, Math.round(rise / 0.3)), along = f.top - f.foot, run = along / steps;
    for (let i = 0; i < steps; i++) {
      const a = f.foot + run * i, c = a + run, yTop = f.y0 + rise * (i + 1) / steps;
      g.color(wood ? (i % 2 ? C.wood : C.woodLight) : (i % 2 ? C.granite : C.graniteLight));
      const k: K = wood ? 'wood' : 'stone';
      if (f.axis === 'z') g.box(k, f.x[0], f.y0, Math.min(a, c), f.x[1], yTop, Math.max(a, c), { skip: { ny: true } });
      else g.box(k, Math.min(a, c), f.y0, f.z[0], Math.max(a, c), yTop, f.z[1], { skip: { ny: true } });
    }
  }
}

/** Dalam katedral: langit-langit kayu = muka bawah atap pelana (collider atap = hull CAT_ROOF di atasnya), muka dalam pelana, kuda-kuda
 *  kayu tiap 3.5 u, 3 lampu gantung lilin (sumber bake hangat) + rantai, lampu dinding di antara jendela. Semua di atas kepala. */
function cathedralInterior(g: Geo, rng: Rng) {
  const { X0, X1, Z0, Z1, YE, YR } = LC_CATH_IN, CX = (X0 + X1) / 2;   // = collider (layout.lcCathRoofParts)
  g.color(0x7a5236);
  quadOut(g, 'wood', [X0, YE, Z0], [X0, YE, Z1], [CX, YR, Z1], [CX, YR, Z0], [1, -1.2, 0]);
  quadOut(g, 'wood', [X1, YE, Z1], [X1, YE, Z0], [CX, YR, Z0], [CX, YR, Z1], [-1, -1.2, 0]);
  g.color(0xe2d4bc);
  triOut(g, 'plaster', [X0, YE, Z0 + 0.01], [X1, YE, Z0 + 0.01], [CX, YR, Z0 + 0.01], [0, 0, 1]);
  triOut(g, 'plaster', [X0, YE, Z1 - 0.01], [X1, YE, Z1 - 0.01], [CX, YR, Z1 - 0.01], [0, 0, -1]);
  g.color(0x4a2e1c);
  for (const z of lcCathTrusses()) {
    g.box('timber', X0, YE - 0.35, z - 0.18, X1, YE, z + 0.18);                                 // balok tarik
    g.box('timber', CX - 0.18, YE, z - 0.18, CX + 0.18, YR - 0.4, z + 0.18);                     // tiang raja
    for (const [xa, dir] of [[X0, 1], [X1, -1]] as const) {                                      // kaki kuda-kuda miring
      const len = Math.hypot(CX - xa, YR - YE), ang = Math.atan2(YR - YE, (CX - xa) * dir), hw = lcCathLegW(dir) / 2;
      g.push(new THREE.Matrix4().makeRotationZ(dir > 0 ? ang : -ang).setPosition(xa, YE - 0.2, z));
      g.box('timber', dir > 0 ? 0 : -len, -0.18, -hw, dir > 0 ? len : 0, 0.18, hw);
      g.pop();
    }
  }
  for (const z of [-42, -48, -54]) {
    const y = 9.2;
    g.color(C.iron); g.box('metal', CX - 0.04, y + 0.2, z - 0.04, CX + 0.04, YE - 0.35, z + 0.04);
    for (let k = 0; k < 10; k++) {
      const a = (k / 10) * Math.PI * 2, x = CX + Math.cos(a) * 1.3, zz = z + Math.sin(a) * 1.3;
      g.color(C.iron); g.boxC('metal', x, y, zz, 0.5, 0.08, 0.5);
      g.color(C.white); g.prismY('paint', x, zz, 0.06, y + 0.04, y + 0.34, 6);
      g.color(C.warm, 2.4); g.boxC('glow', x, y + 0.42, zz, 0.07, 0.14, 0.07);
    }
    g.color(C.gold); g.prismY('brass', CX, z, 0.35, y - 0.6, y + 0.2, 8, { rTop: 0.12 });
    lamp(CX, y - 1.2, z, 3.2, 1.0);
  }
  for (const z of [-41, -46, -51, -56]) for (const x of [X0 + 0.25, X1 - 0.25]) {
    lantern(g, x, 5.2, z, 0.7); lamp(x + (x < CX ? 1.2 : -1.2), 4.4, z, 1.6, 0.6);
  }
  void rng;
}

/** Dispatcher balok (gaya tanpa emiter → balok granit polos; tanah/tebing/sungai digambar nature.ts). */
export function emitBox(g: Geo, b: Box, rng: Rng) {
  if (b.style === 'hidden' || b.style === 'l_ground' || b.style === 'l_cliff' || b.style === 'l_embank' || b.style === 'l_river'
    || b.style === 'l_bank') return;
  const f = EMIT[b.style];
  if (f) { f(g, b, rng); return; }
  g.color(C.granite); g.box('stone', b.min[0], b.min[1], b.min[2], b.max[0], b.max[1], b.max[2]);
}

/** Semua bangunan, hull & tangga. LAMPS diisi ulang (sumber bake lampu malam). */
export function emitArchitecture(g: Geo, boxes: readonly Box[]) {
  LAMPS.length = 0;
  for (const b of boxes) emitBox(g, b, makeRng(hashStr(b.id)));
  for (const h of LC_HULLS) emitHull(g, h, makeRng(hashStr(h.id)));
  emitStairs(g);
  cathedralInterior(g, makeRng(777));
  // lantai es gelanggang
  g.color(0xcfe6f4); g.quad('ice', [RINK.x[0], 0.012, RINK.z[1]], [RINK.x[1], 0.012, RINK.z[1]], [RINK.x[1], 0.012, RINK.z[0]], [RINK.x[0], 0.012, RINK.z[0]],
    [RINK.x[0], RINK.z[1], RINK.x[1], RINK.z[1], RINK.x[1], RINK.z[0], RINK.x[0], RINK.z[0]]);
  for (const [x, z] of [[42, 28], [56, 28], [42, 48], [56, 48], [49, 38]] as const) lamp(x, 3, z, 2.5, 0.6);
}
