// src/world/maps/lonceng/visual/deco.ts — perkakas hiasan Natal & detail fasad Lembah Lonceng (koordinat dunia, ditulis ke bucket Geo):
// muka balok (quad menempel muka), jendela bersinar + daun jendela, rangka kayu rumah, untaian lampu kelap-kelip melengkung, garland
// daun pinus, karangan bunga (wreath) berpita, lentera, kado berpita, es menjuntai. Semua visual saja (di dalam tapak collider atau di
// atas kepala) — tanpa collider.
import type { Geo, V3 } from '../../steelyard/visual/geo';
import type { Rng } from '../../../../core/Rng';
import type { LcMat } from './materials';

export type K = LcMat;
export type Side = 'n' | 's' | 'e' | 'w';

/** Palet (sRGB). */
export const C = {
  snow: 0xf2f6fb, granite: 0xb9b4ac, graniteDark: 0x8d8a85, graniteLight: 0xd2cec6, plaster: 0xf1e8d6,
  timber: 0x5b3b25, wood: 0xa0724a, woodDark: 0x5e3e28, woodLight: 0xc49a6a, roof: 0x5a5e68, roofRed: 0x9a4a3c,
  red: 0xc0262c, green: 0x1f6a3a, gold: 0xe2b24c, white: 0xf4f1ea, black: 0x1c1c20, iron: 0x2a2c30,
  warm: 0xffcf86, warmHot: 0xffb35a, ice: 0xd6ecf8, skin: 0xe8b894, brown: 0x7a4a2a,
  pastel: [0xf1e3b4, 0xd8e6cc, 0xf1cbb8, 0xcadaee, 0xefe6d6, 0xe8cfe0, 0xf3d6a6] as readonly number[],
  shutter: [0x2f6a46, 0x8e2a2a, 0x2c4f7a, 0x5a3b28, 0x3d7a78] as readonly number[],
  bulbs: [0xff4a3a, 0x3aff7a, 0x4a8aff, 0xffd34a, 0xffffff, 0xff7ad8] as readonly number[],
} as const;

/** Titik di muka balok: s = sepanjang muka, y = tinggi, out = jarak keluar dari bidang muka. */
export function faceP(side: Side, plane: number, s: number, y: number, out = 0): V3 {
  switch (side) {
    case 's': return [s, y, plane - out];
    case 'n': return [s, y, plane + out];
    case 'w': return [plane - out, y, s];
    default: return [plane + out, y, s];
  }
}
/** Quad tegak di muka (a0 < a1 sepanjang muka), menghadap keluar. UV dunia (u = sepanjang, v = y) × uvs. */
export function faceQuad(g: Geo, k: K, side: Side, plane: number, a0: number, a1: number, y0: number, y1: number, out = 0.015, uvs = 1) {
  const P = (s: number, y: number) => faceP(side, plane, s, y, out);
  const uv = (s: number, y: number) => [s * uvs, y * uvs];
  if (side === 's' || side === 'e')
    g.quad(k, P(a1, y0), P(a0, y0), P(a0, y1), P(a1, y1), [...uv(a1, y0), ...uv(a0, y0), ...uv(a0, y1), ...uv(a1, y1)]);
  else g.quad(k, P(a0, y0), P(a1, y0), P(a1, y1), P(a0, y1), [...uv(a0, y0), ...uv(a1, y0), ...uv(a1, y1), ...uv(a0, y1)]);
}
/** Balok kecil menempel muka (tonjolan `depth` keluar, sepanjang a0..a1, tinggi y0..y1). */
export function faceBox(g: Geo, k: K, side: Side, plane: number, a0: number, a1: number, y0: number, y1: number, depth: number, out0 = 0) {
  const [p, q] = [faceP(side, plane, a0, y0, out0), faceP(side, plane, a1, y1, out0 + depth)];
  const skip = side === 's' ? { pz: true } : side === 'n' ? { nz: true } : side === 'w' ? { px: true } : { nx: true };   // muka menempel dinding
  g.box(k, Math.min(p[0], q[0]), y0, Math.min(p[2], q[2]), Math.max(p[0], q[0]), y1, Math.max(p[2], q[2]), { skip });
}

/** Quad dengan urutan verteks dipilih agar muka depan menghadap `out`. */
export function quadOut(g: Geo, k: K, A: V3, B: V3, Cc: V3, D: V3, out: V3) {
  const ux = B[0] - A[0], uy = B[1] - A[1], uz = B[2] - A[2], vx = D[0] - A[0], vy = D[1] - A[1], vz = D[2] - A[2];
  const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  if (nx * out[0] + ny * out[1] + nz * out[2] >= 0) g.quad(k, A, B, Cc, D); else g.quad(k, D, Cc, B, A);
}
/** Jendela bersinar di muka: bingkai kayu, kaca (glow hangat / gelap), palang silang, ambang (salju menempel otomatis), daun jendela. */
export function windowAt(g: Geo, side: Side, plane: number, s: number, y: number, w: number, h: number, rng: Rng,
  o: { lit?: number; shutter?: number | null; frame?: number; arch?: boolean } = {}) {
  const a0 = s - w / 2, a1 = s + w / 2, lit = o.lit ?? 0.82;
  g.color(o.frame ?? C.timber); faceBox(g, 'timber', side, plane, a0 - 0.12, a1 + 0.12, y - 0.12, y + h + 0.12, 0.05);
  if (rng() < lit) g.color(rng() < 0.2 ? C.warmHot : C.warm, 1.05 + rng() * 0.35); else g.color(0x1a2333);
  faceQuad(g, 'glow', side, plane, a0, a1, y, y + h, 0.07);
  g.color(o.frame ?? C.timber);
  faceBox(g, 'timber', side, plane, s - 0.04, s + 0.04, y, y + h, 0.04, 0.07);
  faceBox(g, 'timber', side, plane, a0, a1, y + h * 0.55, y + h * 0.55 + 0.07, 0.04, 0.07);
  g.color(C.graniteLight); faceBox(g, 'stone', side, plane, a0 - 0.2, a1 + 0.2, y - 0.2, y - 0.08, 0.16);
  if (o.shutter !== null) {
    g.color(o.shutter ?? C.shutter[Math.floor(rng() * C.shutter.length)]);
    faceBox(g, 'paint', side, plane, a0 - 0.12 - w * 0.48, a0 - 0.14, y, y + h, 0.04, 0.02);
    faceBox(g, 'paint', side, plane, a1 + 0.14, a1 + 0.12 + w * 0.48, y, y + h, 0.04, 0.02);
  }
}

/** Rangka kayu rumah (fachwerk) di muka: balok tepi, lantai, tiang tiap ±2 u, silang miring di panel ujung. */
export function timberFrame(g: Geo, side: Side, plane: number, a0: number, a1: number, y0: number, y1: number, floorY: number) {
  g.color(C.timber);
  const t = 0.16, d = 0.04;
  faceBox(g, 'timber', side, plane, a0, a1, y0, y0 + t, d);
  faceBox(g, 'timber', side, plane, a0, a1, floorY - t / 2, floorY + t / 2, d);
  faceBox(g, 'timber', side, plane, a0, a1, y1 - t, y1, d);
  const n = Math.max(2, Math.round((a1 - a0) / 2));
  for (let i = 0; i <= n; i++) { const s = a0 + ((a1 - a0) * i) / n; faceBox(g, 'timber', side, plane, s - t / 2, s + t / 2, y0, y1, d); }
  // silang miring di panel lantai atas paling ujung (quad tipis diagonal)
  const brace = (sA: number, sB: number, ya: number, yb: number) => {
    const P = (s: number, y: number, oo: number) => faceP(side, plane, s, y, oo);
    const nx = sB - sA, ny = yb - ya, L = Math.hypot(nx, ny), px = (-ny / L) * t * 0.5, py = (nx / L) * t * 0.5;
    const o = d + 0.016;
    const A = P(sA + px, ya + py, o), B = P(sB + px, yb + py, o), Cc = P(sB - px, yb - py, o), D = P(sA - px, ya - py, o);
    if (side === 's' || side === 'e') g.quad('timber', B, A, D, Cc); else g.quad('timber', A, B, Cc, D);
  };
  const w = (a1 - a0) / n;
  brace(a0 + t, a0 + w - t, floorY + t, y1 - t); brace(a1 - t, a1 - w + t, floorY + t, y1 - t);
}

/** Untaian lampu kelap-kelip melengkung dari p0 ke p1 (kendur `sag`), n bola warna-warni (fase acak lewat uv.x). */
export function stringLights(g: Geo, p0: V3, p1: V3, n0: number, sag: number, rng: Rng, colors: readonly number[] = C.bulbs, size = 0.13) {
  const n = Math.max(2, Math.round(n0 * 0.55));
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n, x = p0[0] + (p1[0] - p0[0]) * t, z = p0[2] + (p1[2] - p0[2]) * t;
    const y = p0[1] + (p1[1] - p0[1]) * t - Math.sin(t * Math.PI) * sag;
    const ph = rng();
    g.color(colors[Math.floor(rng() * colors.length)], 1.6);
    g.boxC('twinkle', x, y, z, size * 1.2, size * 1.5, size * 1.2, { uv: () => [ph, 0], skip: { py: true, ny: true } });
  }
}
/** Garland daun pinus (untai prisma hijau) dari p0 ke p1 dengan kendur + bola lampu & pita merah di ujung. */
export function garland(g: Geo, p0: V3, p1: V3, sag: number, rng: Rng, lights = true) {
  const n = Math.max(3, Math.round(Math.hypot(p1[0] - p0[0], p1[2] - p0[2]) / 0.7));
  const pt = (t: number): V3 => [p0[0] + (p1[0] - p0[0]) * t, p0[1] + (p1[1] - p0[1]) * t - Math.sin(t * Math.PI) * sag, p0[2] + (p1[2] - p0[2]) * t];
  g.color(0x3d6e44);
  for (let i = 0; i < n; i++) {
    const a = pt(i / n), b = pt((i + 1) / n), m: V3 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
    g.boxC('pine', m[0], m[1], m[2], Math.abs(b[0] - a[0]) + 0.28, 0.3, Math.abs(b[2] - a[2]) + 0.28);
  }
  if (lights) stringLights(g, [p0[0], p0[1] - 0.12, p0[2]], [p1[0], p1[1] - 0.12, p1[2]], Math.max(3, n), sag, rng, [C.warm, C.warmHot, 0xfff2c8]);
  g.color(C.red);
  for (const p of [p0, p1]) g.boxC('fabric', p[0], p[1] - 0.15, p[2], 0.36, 0.36, 0.36);
}
/** Karangan bunga Natal di muka (cincin segi-12 daun + bola merah + pita). */
export function wreath(g: Geo, side: Side, plane: number, s: number, y: number, r: number, rng: Rng) {
  const n = 10, ri = r * 0.62, ro = r * 1.25, d = r * 0.28;
  const P = (a: number, rr: number, o: number) => faceP(side, plane, s + Math.cos(a) * rr, y + Math.sin(a) * rr, o);
  const N: V3 = side === 'n' ? [0, 0, 1] : side === 's' ? [0, 0, -1] : side === 'w' ? [-1, 0, 0] : [1, 0, 0];
  g.color(0x2f6a3c, 0.85 + rng() * 0.3);
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2, am = (a0 + a1) / 2;
    const R: V3 = side === 'n' || side === 's' ? [Math.cos(am), Math.sin(am), 0] : [0, Math.sin(am), Math.cos(am)];
    quadOut(g, 'pine', P(a0, ri, d), P(a1, ri, d), P(a1, ro, d), P(a0, ro, d), N);              // muka depan cincin
    quadOut(g, 'pine', P(a0, ro, d), P(a1, ro, d), P(a1, ro, 0.02), P(a0, ro, 0.02), R);        // tepi luar
  }
  g.color(C.red, 1.1);
  for (const a of [0.6, 2.3, 4.1]) { const cs = s + Math.cos(a) * r * 0.95, cy = y + Math.sin(a) * r * 0.95; faceBox(g, 'paint', side, plane, cs - 0.08, cs + 0.08, cy - 0.08, cy + 0.08, 0.08, d); }
  g.color(C.red);
  faceBox(g, 'fabric', side, plane, s - r * 0.45, s + r * 0.45, y - ro - 0.12, y - ro + 0.2, 0.08, d - 0.02);
}
/** Lentera besi bersinar (kotak kaca glow + atap limas besi). */
export function lantern(g: Geo, x: number, y: number, z: number, s = 1) {
  g.color(C.iron); g.boxC('metal', x, y - 0.32 * s, z, 0.42 * s, 0.08 * s, 0.42 * s);
  g.color(C.warm, 1.6); g.boxC('glow', x, y, z, 0.32 * s, 0.5 * s, 0.32 * s);
  g.color(C.iron);
  g.prismY('metal', x, z, 0.3 * s, y + 0.25 * s, y + 0.55 * s, 4, { phase: Math.PI / 4, rTop: 0.03 });
}
/** Kado berpita dalam balok (x0..x1 × y0..y1 × z0..z1). */
export function giftBox(g: Geo, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, color: number, ribbon: number) {
  g.color(color); g.box('gift', x0, y0, z0, x1, y1, z1);
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, w = Math.min(x1 - x0, z1 - z0) * 0.14;
  g.color(ribbon);
  g.box('paint', cx - w / 2, y0 + 0.01, z0 - 0.015, cx + w / 2, y1 + 0.015, z1 + 0.015);
  g.box('paint', x0 - 0.015, y0 + 0.01, cz - w / 2, x1 + 0.015, y1 + 0.015, cz + w / 2);
  const b = w * 1.6;
  g.box('paint', cx - b, y1, cz - w * 0.4, cx + b, y1 + w * 1.2, cz + w * 0.4);
  g.box('paint', cx - w * 0.4, y1, cz - b, cx + w * 0.4, y1 + w * 1.2, cz + b);
}
/** Es menjuntai di bawah lis (a0..a1 sepanjang sumbu X bila alongX, selain itu Z) pada tinggi y, sisi luar `c`. */
export function icicles(g: Geo, alongX: boolean, a0: number, a1: number, c: number, y: number, rng: Rng, density = 0.8) {
  g.color(C.ice);
  for (let s = a0 + rng() * 0.4; s < a1; s += (0.25 + rng() * 0.6) / density) {
    const L = 0.25 + rng() * rng() * 1.2, r = 0.06 + rng() * 0.07, x = alongX ? s : c, z = alongX ? c : s;
    g.prismY('ice', x, z, 0.01, y - L, y, 3, { rTop: r, top: false, phase: rng() * 2 });
  }
}
