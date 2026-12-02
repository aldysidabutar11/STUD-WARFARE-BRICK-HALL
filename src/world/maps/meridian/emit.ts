// src/world/maps/meridian/emit.ts — geometri visual Meridian Vault (koordinat DUNIA, ke bucket Geo per material). Rupa dari gaya
// balok denah (MV_BOXES 'm_*') + tangga + dekorasi tanpa collider (skylight, jendela melengkung, lampu, plafon kaset Site A, panel
// kotak deposit, strip lampu merah brankas, monitor CCTV, decal A/B, papan nama). Rupa mengikuti tapak collider. Dipanggil saat
// membangun map (alokasi bebas).
import { stairFrame, type Box } from '../../MapData';
import { Geo, type BoxOpts } from '../steelyard/visual/geo';
import { MV_BOUNDS, MV_CEIL, MV_LAMPS, MV_SHAPE, MV_SKYLIGHTS, MV_SITES, MV_STAIRS, MV_WINDOWS, mvCeilCuts, mvColShape, mvInSky, mvRailParts, mvSkylightParts, mvVaultDisc } from './layout';
import type { MvMat } from './visual';

const C = {
  navy: 0x24324f, navyDark: 0x1b263d, cream: 0xe8dfcf, white: 0xf3efe8, ceil: 0xf1ece2, gold: 0xf0cf72, goldDark: 0xc9a04a,
  steel: 0x8e959d, steelDark: 0x4a5058, marble: 0xffffff, marbleGrey: 0xc9c6c0, carpet: 0x2f4f99, carpetDark: 0x24396f,
  crateG: 0xa6b3ad, crateR: 0x7d2620, crateBlack: 0x26282b, crateB: 0x2f5f9e, woodBarr: 0x9b6b43, woodDark: 0x6a4a30,
  sky: 0xd6ecff, skyEdge: 0xf6fbff, lamp: 0xfff1d2, redStrip: 0xff3b30, screen: 0x6fa8e0, screen2: 0x9fd0ff,
  windowSky: 0xe4f1ff, deskTop: 0xece6da,
} as const;

type K = MvMat;
const SUB: BoxOpts = { sub: 2 };

function bx(g: Geo, key: K, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, col: number, o: BoxOpts = {}, mul = 1) {
  if (x1 - x0 < 1e-4 || y1 - y0 < 1e-4 || z1 - z0 < 1e-4) return;
  g.color(col, mul);
  g.box(key, x0, y0, z0, x1, y1, z1, o);
}

/** Bidang mendatar dipecah petak 2 u; skip(cx, cz) = lewati petak (tertutup massa / lubang skylight). */
/** Petak 2 × 2 lantai / plafon; skip(a, b, c, d) = petak [a, b] × [c, d] tertutup PENUH (dulu: titik tengahnya di dalam balok → sisa petak
 *  di luar balok yang tidak sejajar grid ikut hilang = celah tembus pandang di kaki peti / barikade / meja & plafon di tepi dinding). */
function flat(g: Geo, key: K, col: number, x0: number, x1: number, z0: number, z1: number, y: number, up: boolean,
  skip: (a: number, b: number, c: number, d: number) => boolean, cuts?: { x: number[]; z: number[] }) {
  g.color(col);
  const grid = (p: number, q: number) => { const v: number[] = []; for (let t = p; t < q - 1e-6; t += 2) v.push(t); v.push(q); return v; };
  const xs = cuts?.x ?? grid(x0, x1), zs = cuts?.z ?? grid(z0, z1);   // cuts: garis potong tambahan (tepi skylight)
  for (let i = 0; i + 1 < xs.length; i++) for (let j = 0; j + 1 < zs.length; j++) {
    const a = xs[i], b = xs[i + 1], c = zs[j], d = zs[j + 1];
    if (skip(a, b, c, d)) continue;
    if (up) g.quad(key, [a, y, d], [b, y, d], [b, y, c], [a, y, c], [a, d, b, d, b, c, a, c], 1, 1, [0, 1, 0]);
    else g.quad(key, [a, y, c], [b, y, c], [b, y, d], [a, y, d], [a, c, b, c, b, d, a, d], 1, 1, [0, -1, 0]);
  }
}

/** Petak [a, b] × [c, d] seluruhnya di dalam satu balok (setinggi y). */
const covers = (list: readonly Box[], a: number, b: number, c: number, d: number, y: number) =>
  list.some(q => q.min[0] <= a + 1e-6 && q.max[0] >= b - 1e-6 && q.min[2] <= c + 1e-6 && q.max[2] >= d - 1e-6 && y > q.min[1] && y < q.max[1]);

/** Dinding/massa: wainscot navy 0…3.2 di atas lantai, lis emas, plester krem di atasnya; lantai atas (dek/balkon 6.5) juga
 *  mendapat wainscot bila dinding berbatasan dengan ruang tinggi Mid/Atrium. */
function wall(g: Geo, b: Box) {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max;
  const bands: [number, number, number, K][] = [];   // [ya, yb, warna, bucket]
  const levels = [0];
  if (y0 <= 6.5 && y1 >= 9.8 && x1 > -14 && z1 > 4) levels.push(6.5);
  let y = y0;
  for (const L of levels) {
    if (y1 <= L || y0 >= L + 3.35) continue;
    if (y < L) { bands.push([y, L, C.cream, 'plaster']); y = L; }
    const top = Math.min(y1, L + 3.2);
    if (top > y) { bands.push([y, top, C.navy, 'plaster']); y = top; }
    const gt = Math.min(y1, L + 3.35);
    if (gt > y) { bands.push([y, gt, C.gold, 'gold']); y = gt; }
  }
  if (y < y1) bands.push([y, y1, C.cream, 'plaster']);
  for (const [a, c, col, key] of bands) bx(g, key, x0, a, z0, x1, c, z1, col, key === 'plaster' ? SUB : {});
}

/** Pilar marmer persegi (map x2: aula West Long & penyangga balkon Atrium B): umpak marmer + lis emas, batang marmer dengan lis
 *  emas setinggi wainscot, kepala pilar emas. Rupa di dalam tapak collider (umpak & kepala = tapak penuh, batang menjorok 0.15). */
function column(g: Geo, b: Box) {   // bagian = collider (layout.mvColShape m_col)
  const LOOK: Record<string, [K, number, BoxOpts?]> = { base: ['marble', C.marbleGrey], band: ['gold', C.goldDark], shaft: ['marble', C.marble, SUB],
    ring: ['gold', C.gold], cap: ['gold', C.gold], head: ['marble', C.white] };
  for (const p of mvColShape(b)!.boxes) { const [k, c, o] = LOOK[p.tag]; bx(g, k, p.min[0], p.min[1], p.min[2], p.max[0], p.max[1], p.max[2], c, o ?? {}); }
}

/** Ambang pintu (lintel): plester krem + lis emas di tepi bawah. */
function lintel(g: Geo, b: Box) {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max;
  bx(g, 'gold', x0, y0, z0, x1, Math.min(y1, y0 + 0.18), z1, C.gold);
  bx(g, 'plaster', x0, Math.min(y1, y0 + 0.18), z0, x1, y1, z1, C.cream, SUB);
}

/** Platform/dek/panggung: sisi marmer + lis emas, atas karpet biru dengan pinggiran marmer. */
function platform(g: Geo, b: Box, carpetCol: number) {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max;
  bx(g, 'marble', x0, y0, z0, x1, y1 - 0.12, z1, C.marbleGrey, SUB);
  bx(g, 'gold', x0, y1 - 0.12, z0, x1, y1 - 0.02, z1, C.goldDark, { skip: { py: true, ny: true } });
  bx(g, 'marble', x0, y1 - 0.02, z0, x1, y1, z1, C.marble, { skip: { py: true, ny: true } });
  g.color(C.marble);
  g.quad('marble', [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [x0, z1, x1, z1, x1, z0, x0, z0], 1, 1, [0, 1, 0]);
  const e = 0.35;
  if (x1 - x0 > 2 * e && z1 - z0 > 2 * e) {
    g.color(carpetCol);
    const yy = y1 + 0.02;                                            // dulu +0.006: z-fighting karpet ↔ marmer dari ±25 u (QA 2026-12-02)
    for (let x = x0 + e; x < x1 - e - 1e-6; x += 2) for (let z = z0 + e; z < z1 - e - 1e-6; z += 2) {
      const a = x, bb = Math.min(x1 - e, x + 2), c = z, d = Math.min(z1 - e, z + 2);
      g.quad('carpet', [a, yy, d], [bb, yy, d], [bb, yy, c], [a, yy, c], [a, d, bb, d, bb, c, a, c], 1, 1, [0, 1, 0]);
    }
  }
}

/** Pelat balkon: bawah plester putih (plafon galeri), tepi marmer + lis emas, atas karpet. */
function slab(g: Geo, b: Box) {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max;
  bx(g, 'plaster', x0, y0, z0, x1, y1 - 0.12, z1, C.ceil, SUB);
  bx(g, 'gold', x0, y1 - 0.12, z0, x1, y1 - 0.04, z1, C.gold, { skip: { py: true, ny: true } });
  bx(g, 'marble', x0, y1 - 0.04, z0, x1, y1, z1, C.marble, { skip: { ny: true, py: true } });
  g.color(C.carpet);
  for (let x = x0; x < x1 - 1e-6; x += 2) for (let z = z0; z < z1 - 1e-6; z += 2) {
    const a = x, bb = Math.min(x1, x + 2), c = z, d = Math.min(z1, z + 2);
    g.quad('carpet', [a, y1, d], [bb, y1, d], [bb, y1, c], [a, y1, c], [a, d, bb, d, bb, c, a, c], 1, 1, [0, 1, 0]);
  }
}

/** Pagar balkon: dasar marmer, baluster marmer tiap 0.6 u, pegangan emas. */
function rail(g: Geo, b: Box) {   // bagian = collider (layout.mvRailParts)
  const KEY: K[] = ['marble', 'gold', 'marble', 'marble'], COL = [C.marbleGrey, C.gold, C.marble, C.marble];
  for (const p of mvRailParts(b)) bx(g, KEY[p.tag], p.min[0], p.min[1], p.min[2], p.max[0], p.max[1], p.max[2], COL[p.tag]);
}

/** Barikade papan kayu (Spawn Merah): tiang + papan mendatar berselang, sedikit miring tidak rata. */
function planks(g: Geo, b: Box) {   // bagian = collider (layout.mvColShape m_barr): inti masuk 0.15, tiang, papan selang-seling
  for (const p of mvColShape(b)!.boxes) {
    const [x0, y0, z0] = p.min, [x1, y1, z1] = p.max;
    if (p.tag === 'plank') bx(g, 'wood', x0, y0, z0, x1, y1, z1, C.woodBarr, {}, 0.85 + ((p.k! * 37) % 7) / 20);
    else bx(g, 'wood', x0, y0, z0, x1, y1, z1, C.woodDark, {}, p.tag === 'core' ? 0.6 : 1);
  }
}

/** Barikade baja Spawn Biru: rangka baja + panel bergaris biru. */
function steelBarrier(g: Geo, b: Box) {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max;
  bx(g, 'steel', x0, y0, z0, x1, y1, z1, C.steelDark, SUB);
  for (let y = y0 + 0.8; y < y1 - 0.3; y += 1.6) {
    // pita biru melingkar (juga menjorok 0.03 di kedua ujung; dulu ujungnya sebidang dengan ujung rangka → z-fighting baja ↔ pita)
    bx(g, 'steel', x0 - 0.03, y, z0 - 0.03, x1 + 0.03, y + 0.35, z1 + 0.03, C.crateB);
  }
}

/** Peti: G = lapis baja berbantalan hijau-abu (tumpukan), R = merah-hitam, B = biru. Sudut berbingkai gelap. */
function crate(g: Geo, b: Box, kind: 'G' | 'R' | 'B') {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max, f = 0.09;
  if (kind === 'G') {
    const levels = Math.max(1, Math.round((y1 - y0) / 2));
    for (let i = 0; i < levels; i++) {
      const ya = y0 + (y1 - y0) * i / levels, yb = y0 + (y1 - y0) * (i + 1) / levels;
      bx(g, 'padded', x0, ya, z0, x1, yb - 0.02, z1, C.crateG);
      bx(g, 'steel', x0 - 0.02, yb - 0.08, z0 - 0.02, x1 + 0.02, yb, z1 + 0.02, C.steelDark);
    }
    return;
  }
  const body = kind === 'R' ? C.crateR : C.crateB;
  bx(g, 'wood', x0 + f, y0, z0 + f, x1 - f, y1 - f, z1 - f, body, SUB);
  for (const [xa, xb] of [[x0, x0 + f * 2], [x1 - f * 2, x1]] as const) for (const [za, zb] of [[z0, z0 + f * 2], [z1 - f * 2, z1]] as const)
    bx(g, 'steel', xa, y0, za, xb, y1, zb, C.crateBlack);
  bx(g, 'steel', x0, y1 - f, z0, x1, y1, z1, C.crateBlack);
  for (let y = y0 + 1; y < y1 - 0.5; y += 1.4) bx(g, 'steel', x0 - 0.02, y, z0 - 0.02, x1 + 0.02, y + 0.12, z1 + 0.02, C.crateBlack);
}

/** Meja keamanan / briefing: badan navy berlis emas, puncak marmer. */
function desk(g: Geo, b: Box) {   // bagian = collider (layout.mvColShape m_desk)
  const LOOK: Record<string, [K, number]> = { body: ['plaster', C.navy], band: ['gold', C.gold], foot: ['gold', C.goldDark], top: ['marble', C.deskTop] };
  for (const p of mvColShape(b)!.boxes) { const [k, c] = LOOK[p.tag]; bx(g, k, p.min[0], p.min[1], p.min[2], p.max[0], p.max[1], p.max[2], c); }
}

/** Kios / konter marmer: badan marmer, kaki gelap, lis emas. */
function kiosk(g: Geo, b: Box) {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max;
  bx(g, 'marble', x0, y0, z0, x1, y0 + 0.18, z1, C.marbleGrey, {}, 0.6);
  bx(g, 'marble', x0 + 0.05, y0 + 0.18, z0 + 0.05, x1 - 0.05, y1 - 0.16, z1 - 0.05, C.marble);
  bx(g, 'gold', x0 + 0.03, y1 - 0.26, z0 + 0.03, x1 - 0.03, y1 - 0.16, z1 - 0.03, C.gold);
  bx(g, 'marble', x0, y1 - 0.16, z0, x1, y1, z1, C.marble);
}

/** Etalase: dasar marmer, kotak kaca berbingkai emas, tutup marmer. */
function displayCase(g: Geo, b: Box) {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max, mid = y0 + (y1 - y0) * 0.5, f = 0.07;
  bx(g, 'marble', x0, y0, z0, x1, mid, z1, C.marble);
  bx(g, 'gold', x0, mid, z0, x1, mid + 0.06, z1, C.gold);
  bx(g, 'glass', x0 + f, mid + 0.06, z0 + f, x1 - f, y1 - 0.1, z1 - f, 0xffffff);
  // tiang sudut berhenti di bawah tutup marmer (dulu sampai y1: puncaknya sebidang dengan tutup → z-fighting emas ↔ marmer)
  for (const [xa, xb] of [[x0, x0 + f], [x1 - f, x1]] as const) for (const [za, zb] of [[z0, z0 + f], [z1 - f, z1]] as const)
    bx(g, 'gold', xa, mid, za, xb, y1 - 0.1, zb, C.gold);
  bx(g, 'marble', x0, y1 - 0.1, z0, x1, y1, z1, C.marble);
  // barang pajangan (batangan emas) di dalam kaca
  for (let i = 0; i < 3; i++) {
    const cx = x0 + (x1 - x0) * (0.25 + i * 0.25), cz = (z0 + z1) / 2;
    bx(g, 'gold', cx - 0.25, mid + 0.06, cz - 0.15, cx + 0.25, mid + 0.26, cz + 0.15, C.gold);
  }
}

/** Kabinet / sekat kotak deposit (Site A): muka loker baja di sisi tegak, lis emas, puncak baja. */
function deposit(g: Geo, b: Box) {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max;
  bx(g, 'deposit', x0, y0 + 0.2, z0, x1, y1 - 0.25, z1, C.steel, { skip: { py: true, ny: true } });
  bx(g, 'steel', x0, y0, z0, x1, y0 + 0.2, z1, C.steelDark);
  bx(g, 'gold', x0 - 0.02, y1 - 0.25, z0 - 0.02, x1 + 0.02, y1 - 0.15, z1 + 0.02, C.gold);
  bx(g, 'steel', x0, y1 - 0.15, z0, x1, y1, z1, C.steelDark);
}

/** Pintu brankas bundar terbuka (daun tebal 1.6 u, radius 2.4) — cakram segi-24 sejajar sumbu X + hub, 12 baut pengunci,
 *  roda pemutar; engsel atas/bawah mengisi sudut tapak collider. */
function vaultDoor(g: Geo, b: Box) {   // cakram, cincin & hub = collider (layout.mvColShape m_vdoor)
  const [x0] = b.min, [x1] = b.max, { cy, cz, r } = mvVaultDisc(b), N = MV_SHAPE.vaultSides;
  g.pushAt(x0, cy, cz, 0, 0, -Math.PI / 2);                  // sumbu Y lokal → +X dunia
  g.color(C.steel);
  g.prismY('steel', 0, 0, r, 0.2, x1 - x0, N, { bottom: true, smooth: true });
  g.color(C.steelDark);
  g.prismY('steel', 0, 0, r * 0.82, x1 - x0, x1 - x0 + 0.08, N, {});
  g.color(C.steel);
  g.prismY('steel', 0, 0, r * 0.3, x1 - x0, x1 - x0 + 0.35, 12, {});
  g.color(C.gold);
  g.prismY('gold', 0, 0, r * 0.12, x1 - x0 + 0.35, x1 - x0 + 0.55, 10, {});
  for (let i = 0; i < 12; i++) {                              // baut pengunci di tepi
    const a = (i / 12) * Math.PI * 2;
    g.color(C.steelDark);
    g.prismY('steel', Math.cos(a) * r * 0.9, Math.sin(a) * r * 0.9, 0.16, x1 - x0, x1 - x0 + 0.22, 8, {});
  }
  g.pop();
  // roda pemutar (palang silang) & engsel bawah / atas = collider (layout.mvColShape m_vdoor)
  for (const p of mvColShape(b)!.boxes) bx(g, p.tag === 'handle' ? 'gold' : 'steel', p.min[0], p.min[1], p.min[2], p.max[0], p.max[1], p.max[2],
    p.tag === 'handle' ? C.gold : C.steelDark);
}

/** Rangka baja pintu brankas (kusen tebal berpaku keling). */
function vaultFrame(g: Geo, b: Box) {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max;
  bx(g, 'steel', x0, y0, z0, x1, y1, z1, C.steel, SUB);
  const alongZ = z1 - z0 > y1 - y0;
  for (let i = 0; i < 6; i++) {
    const t = (i + 0.5) / 6;
    if (alongZ) { const z = z0 + (z1 - z0) * t; for (const x of [x0 - 0.05, x1]) bx(g, 'steel', x, y0 + 0.2, z - 0.08, x + 0.05, y0 + 0.36, z + 0.08, C.steelDark); }
    else { const y = y0 + (y1 - y0) * t; for (const x of [x0 - 0.05, x1]) bx(g, 'steel', x, y - 0.08, (z0 + z1) / 2 - 0.08, x + 0.05, y + 0.08, (z0 + z1) / 2 + 0.08, C.steelDark); }
  }
}

/** Dinding monitor CCTV (Spawn Biru): dinding + 2 baris monitor di kedua sisi (layar emisif). */
function cctvWall(g: Geo, b: Box) {
  wall(g, b);
  const [x0, , z0] = b.min, [x1, , z1] = b.max;
  for (const [face, dz] of [[z0, -1], [z1, 1]] as const) {
    for (let x = x0 + 0.8; x + 1.6 < x1 - 0.4; x += 2.1) for (const y of [1.6, 3.15]) {
      const zf = face + dz * 0.06;
      bx(g, 'steel', x, y, Math.min(face, zf), x + 1.9, y + 1.3, Math.max(face, zf), C.steelDark);
      g.color(((x * 7 + y * 3) | 0) % 3 === 0 ? C.screen2 : C.screen);
      const zs = face + dz * 0.075;                                  // layar 0.015 di depan muka monitor (dulu 0.005 → z-fighting)
      if (dz < 0) g.quad('glow', [x + 1.8, y + 0.1, zs], [x + 0.1, y + 0.1, zs], [x + 0.1, y + 1.2, zs], [x + 1.8, y + 1.2, zs], undefined, 1, 1, [0, 0, -1]);
      else g.quad('glow', [x + 0.1, y + 0.1, zs], [x + 1.8, y + 0.1, zs], [x + 1.8, y + 1.2, zs], [x + 0.1, y + 1.2, zs], undefined, 1, 1, [0, 0, 1]);
    }
  }
}

// ───────────────────────── tangga (anak tangga visual; collider = ramp convexHull)
function stairs(g: Geo) {
  for (const s of MV_STAIRS) {
    const f = stairFrame(s), rise = f.y1 - f.y0, run = Math.abs(f.top - f.foot), n = Math.max(2, Math.round(rise / 0.3));
    const marbleSteps = s.id === 'RAMP_RED_NORTH' || s.id === 'RAMP_BLUE_B_UP';
    const dir = Math.sign(f.top - f.foot);
    for (let i = 0; i < n; i++) {
      const a = f.foot + dir * run * (i / n), b = f.foot + dir * run * ((i + 1) / n), y = f.y0 + rise * ((i + 1) / n);
      const lo = Math.min(a, b), hi = Math.max(a, b);
      if (f.axis === 'z') {
        if (marbleSteps) bx(g, 'marble', f.x[0], f.y0, lo, f.x[1], y, hi, i % 2 ? C.marble : C.marbleGrey, {}, i % 2 ? 1 : 0.97);
        else { bx(g, 'marble', f.x[0], f.y0, lo, f.x[1], y - 0.04, hi, C.marbleGrey); bx(g, 'carpet', f.x[0] + 0.25, y - 0.04, lo, f.x[1] - 0.25, y, hi, C.carpet); }
      } else {
        if (marbleSteps) bx(g, 'marble', lo, f.y0, f.z[0], hi, y, f.z[1], i % 2 ? C.marble : C.marbleGrey, {}, i % 2 ? 1 : 0.97);
        else { bx(g, 'marble', lo, f.y0, f.z[0], hi, y - 0.04, f.z[1], C.marbleGrey); bx(g, 'carpet', lo, y - 0.04, f.z[0] + 0.25, hi, y, f.z[1] - 0.25, C.carpet); }
      }
    }
  }
}

// ───────────────────────── dekorasi
function skylights(g: Geo) {   // bagian = collider (layout.mvSkylightParts / mvCeilParts)
  for (const s of MV_SKYLIGHTS) {
    const h = s.size / 2, x0 = s.x - h, x1 = s.x + h, z0 = s.z - h, z1 = s.z + h, y = MV_CEIL.glass;
    g.color(C.sky);                                                         // langit di balik kaca (emisif, kedalaman far)
    g.quad('skyfar', [x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1], undefined, 1, 1, [0, -1, 0]);
    for (const p of mvSkylightParts(s)) {                                   // bingkai emas, kisi kaca, dinding sumur (plafon 16 → kaca)
      if (p.tag === 'glass') continue;
      bx(g, p.tag === 'frame' ? 'gold' : 'plaster', p.min[0], p.min[1], p.min[2], p.max[0], p.max[1], p.max[2], p.tag === 'frame' ? C.gold : C.white);
    }
  }
}

function windows(g: Geo) {
  for (const w of MV_WINDOWS) {
    const W = MV_BOUNDS.x[0], x = W + 0.06, z0 = w.z - w.width / 2, z1 = w.z + w.width / 2, [ya, yb] = w.y, archTop = yb + w.width / 2;
    g.color(C.windowSky);
    g.quad('glow', [x, ya, z1], [x, ya, z0], [x, yb, z0], [x, yb, z1], undefined, 1, 1, [1, 0, 0]);
    const n = 8;                                                            // lengkung (kipas)
    for (let i = 0; i < n; i++) {
      const a0 = Math.PI * i / n, a1 = Math.PI * (i + 1) / n, r = w.width / 2;
      g.quad('glow', [x, yb, w.z], [x, yb, w.z], [x, yb + Math.sin(a0) * r, w.z - Math.cos(a0) * r], [x, yb + Math.sin(a1) * r, w.z - Math.cos(a1) * r], undefined, 1, 1, [1, 0, 0]);
    }
    bx(g, 'marble', W, ya - 0.3, z0 - 0.3, W + 0.4, ya, z1 + 0.3, C.marble);                 // ambang marmer
    for (const zz of [z0, w.z, z1]) bx(g, 'gold', W, ya, zz - 0.07, W + 0.12, yb, zz + 0.07, C.gold);   // kusen tegak
    for (let y = ya + 1.6; y < yb; y += 1.6) bx(g, 'gold', W, y - 0.05, z0, W + 0.12, y + 0.05, z1, C.gold);
    for (let i = 0; i <= 6; i++) {                                          // bingkai lengkung
      const a = Math.PI * i / 6, r = w.width / 2, yy = yb + Math.sin(a) * r, zz = w.z - Math.cos(a) * r;
      bx(g, 'gold', W, yy - 0.08, zz - 0.08, W + 0.14, yy + 0.08, zz + 0.08, C.gold);
    }
    bx(g, 'plaster', W, archTop - 0.1, z0 - 0.35, W + 0.25, archTop + 0.25, z1 + 0.35, C.white);  // kepala jendela
  }
}

function lamps(g: Geo) {
  for (const [x, y, z, w, d] of MV_LAMPS) {
    bx(g, 'gold', x - w / 2 - 0.08, y - 0.05, z - d / 2 - 0.08, x + w / 2 + 0.08, y + 0.1, z + d / 2 + 0.08, C.goldDark);
    g.color(C.lamp);
    g.quad('glow', [x - w / 2, y - 0.06, z - d / 2], [x + w / 2, y - 0.06, z - d / 2], [x + w / 2, y - 0.06, z + d / 2], [x - w / 2, y - 0.06, z + d / 2], undefined, 1, 1, [0, -1, 0]);
  }
}

/** Plafon kaset emas Site A (ruang X −50…−14, Z −64…−24): kisi balok tiap 4 u di bawah plafon Y 10. */
const SA = { x0: -50, x1: -14, z0: -64, z1: -24 } as const;
function siteACoffers(g: Geo) {
  for (let x = SA.x0 + 4; x <= SA.x1 - 3.99; x += 4) bx(g, 'gold', x - 0.12, 9.6, SA.z0, x + 0.12, 10, SA.z1, C.gold);
  for (let z = SA.z0 + 4; z <= SA.z1 - 3.99; z += 4) bx(g, 'gold', SA.x0, 9.6, z - 0.12, SA.x1, 10, z + 0.12, C.gold);
  // strip lampu merah di dinding brankas (gambar referensi)
  g.color(C.redStrip);
  const n = SA.z1 - 0.02, s = SA.z0 + 0.02;
  g.quad('glow', [SA.x1, 9.2, n], [SA.x0, 9.2, n], [SA.x0, 9.35, n], [SA.x1, 9.35, n], undefined, 1, 1, [0, 0, -1]);
  g.quad('glow', [SA.x0, 9.2, s], [SA.x1, 9.2, s], [SA.x1, 9.35, s], [SA.x0, 9.35, s], undefined, 1, 1, [0, 0, 1]);
}

/** Panel kotak deposit menempel di dinding Site A (rupa saja, 0.12 u). */
function depositWalls(g: Geo) {
  const panel = (x0: number, z0: number, x1: number, z1: number) => {
    bx(g, 'deposit', x0, 0.5, z0, x1, 6.4, z1, C.steel, { skip: { py: true, ny: true } });
    bx(g, 'gold', x0 - 0.02, 6.4, z0 - 0.02, x1 + 0.02, 6.55, z1 + 0.02, C.gold);
  };
  panel(-49, -24.12, -26, -24);                        // Utara (sisi barat)
  panel(-24, -64, -16, -63.88);                        // Selatan sudut timur (kecil)
  panel(-49, -64, -35, -63.88);                        // Selatan (sisi barat)
}

/** Decal A & B + papan nama Atrium. */
function decals(g: Geo) {
  for (const s of MV_SITES) {
    const [x, y, z] = s.botPlant, r = 4, yy = y + 0.012;
    g.color(0xffffff);
    g.quad(s.id === 'A' ? 'decalA' : 'decalB', [x - r, yy, z + r], [x + r, yy, z + r], [x + r, yy, z - r], [x - r, yy, z - r], [0, 0, 1, 0, 1, 1, 0, 1], 1, 1, [0, 1, 0]);
  }
  const zf = 55.88;                                    // dinding Utara Atrium (Z 56) di atas balkon Utara
  g.color(0xffffff);
  g.quad('sign', [54, 8.5, zf], [38, 8.5, zf], [38, 12.5, zf], [54, 12.5, zf], [0, 0, 1, 0, 1, 1, 0, 1], 1, 1, [0, 0, -1]);
  bx(g, 'gold', 37.8, 8.3, 55.92, 54.2, 12.7, 56, C.gold);
}

/** Semua geometri Meridian Vault ke Geo. */
export function emitMeridian(g: Geo, boxes: readonly Box[]) {
  const solid = boxes.filter(b => b.style !== 'm_ground' && b.style !== 'm_ceil');
  // lantai hanya dilewati di bawah dinding / massa (rata di kaki): peti, barikade, meja, kios dll. mundur dari tepi tapaknya di lantai →
  // dulu petak di bawahnya hilang = celah tembus pandang ke bawah lantai di kaki peti (sapuan kedalaman 2026-12-01)
  const flushFloor = solid.filter(b => (b.style === 'm_ext' || b.style === 'm_wall' || b.style === 'm_mass') && b.min[1] <= 0.01 && b.max[1] >= 2);
  const reachesCeil = solid.filter(b => b.max[1] >= 15.99 && b.min[1] <= 15);
  // lantai dasar marmer catur & plafon global (petak yang tertutup massa dilewati; plafon berlubang di skylight = collider mvCeilParts)
  const [X0, X1] = MV_BOUNDS.x, [Z0, Z1] = MV_BOUNDS.z;
  flat(g, 'floor', 0xffffff, X0, X1, Z0, Z1, 0, true, (a, b, c, d) => covers(flushFloor, a, b, c, d, 1));
  flat(g, 'plaster', C.ceil, X0, X1, Z0, Z1, MV_CEIL.y0, false,
    (a, b, c, d) => mvInSky((a + b) / 2, (c + d) / 2) || covers(reachesCeil, a, b, c, d, 15.5), mvCeilCuts());
  for (const b of solid) {
    switch (b.style) {
      case 'm_ext': case 'm_wall': case 'm_mass': wall(g, b); break;
      case 'm_lintel': lintel(g, b); break;
      case 'm_sill': platform(g, b, C.carpetDark); break;
      case 'm_plat': platform(g, b, C.carpet); break;
      case 'm_stage': platform(g, b, C.carpet); break;
      case 'm_slab': slab(g, b); break;
      case 'm_rail': rail(g, b); break;
      case 'm_barr': planks(g, b); break;
      case 'm_barrB': steelBarrier(g, b); break;
      case 'm_crateG': crate(g, b, 'G'); break;
      case 'm_crateR': crate(g, b, 'R'); break;
      case 'm_crateB': crate(g, b, 'B'); break;
      case 'm_desk': desk(g, b); break;
      case 'm_kiosk': kiosk(g, b); break;
      case 'm_case': displayCase(g, b); break;
      case 'm_deposit': deposit(g, b); break;
      case 'm_vdoor': vaultDoor(g, b); break;
      case 'm_vault': vaultFrame(g, b); break;
      case 'm_cctv': cctvWall(g, b); break;
      case 'm_col': column(g, b); break;
      default: bx(g, 'plaster', b.min[0], b.min[1], b.min[2], b.max[0], b.max[1], b.max[2], C.cream, SUB);
    }
  }
  stairs(g);
  skylights(g);
  windows(g);
  lamps(g);
  siteACoffers(g);
  depositWalls(g);
  decals(g);
}
