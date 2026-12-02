// src/combat/skinArt.ts — pola skin senjata (combat/weaponSkins) dilukis PROSEDURAL di kanvas (tanpa file gambar): tiap skin = 2 lapis
// 256² yang berulang mulus (seamless) — warna (RGB) + topeng menyala (A), dan lapis bantu (R = logam, G = kilap). Shader
// (combat/skinMaterial) memetakannya triplanar di ruang model senjata. 10 desain pengguna ditiru dari gambar acuan IDE SKIN SENJATA/
// (lokal, tidak dimuat game); 14 desain Claude. Angka tampilan per skin (warna cat kedua / logam / tepi / menyala) = SKIN_LOOK.
import { makeRng, type Rng } from '../core/Rng';
import { WSKIN_IDS, type WeaponSkinId } from './weaponSkins';

export const SKIN_TEX = 256;
const S = SKIN_TEX, TAU = Math.PI * 2;

/** Parameter shader per skin. Warna = hex sRGB. */
export interface SkinLook {
  /** Ukuran satu ubin pola (unit model senjata; senapan ±3 unit). */
  tile: number;
  /** Cat kedua (bagian gelap senjata): warna, campuran pola 0..1, boleh menyala (pola) 0/1. */
  sec: number; secMix: number; secGlow: number;
  /** Logam (laras, rel, detail kecil): warna, metalness, roughness. */
  metal: number; metalness: number; metalRough: number;
  /** Garis tepi balok: warna, lebar (unit model), menyala 0/1, berlaku di (1 utama | 2 kedua | 4 logam). */
  edge: number; edgeW: number; edgeGlow: number; edgeOn: number;
  /** Tepi aus (logam terkelupas) 0..1, iridesen (geser warna menurut sudut pandang) 0..1. */
  wear: number; irid: number;
  /** Menyala: kekuatan, denyut (Hz, besar), kilat petir 0..1, kerlip bintang 0..1. */
  glow: number; pulseHz: number; pulse: number; flicker: number; twinkle: number;
  /** Dua warna: cat utama di bawah tinggi ini (y model; laras y 0.28, rangka pistol < 0.14) dicat cat kedua. −99 = tidak. */
  lower: number;
}
const L = (o: Partial<SkinLook>): SkinLook => ({
  tile: 1.2, sec: 0x151515, secMix: 0.3, secGlow: 0, metal: 0x2c2e31, metalness: 0.75, metalRough: 0.45,
  edge: 0x000000, edgeW: 0.015, edgeGlow: 0, edgeOn: 0, wear: 0, irid: 0, glow: 0, pulseHz: 0, pulse: 0, flicker: 0, twinkle: 0, lower: -99,
  ...o,
});
export const SKIN_LOOK: Readonly<Record<WeaponSkinId, SkinLook>> = {
  obsidian: L({ tile: 1.5, sec: 0x0e0e10, secMix: 0.25, metal: 0xe6b956, metalness: 1, metalRough: 0.3, edge: 0xe2b24e, edgeW: 0.01, edgeOn: 1 }),
  prism: L({ tile: 2.6, sec: 0x3a3550, secMix: 0.55, metal: 0x2a2c30, metalness: 0.8, irid: 0.45 }),
  venom: L({ tile: 0.9, sec: 0x111411, secMix: 0.7, secGlow: 1, metal: 0x232723, edge: 0x47ff5a, edgeW: 0.008, edgeGlow: 1, edgeOn: 3,
    glow: 1.9, pulseHz: 0.5, pulse: 0.25 }),
  arctic: L({ tile: 1.1, sec: 0x9fb0bf, secMix: 0.55, metal: 0xb9c3cb, metalness: 0.9, metalRough: 0.32 }),
  ronin: L({ tile: 1.7, sec: 0x141214, secMix: 0, metal: 0x2b2b2d, edge: 0xd9a441, edgeW: 0.012, edgeOn: 1 }),
  cyber: L({ tile: 1.2, sec: 0x111316, secMix: 0, secGlow: 1, metal: 0x2a2d31, edge: 0x3cf0ff, edgeW: 0.01, edgeGlow: 1, edgeOn: 2,
    glow: 2.4, pulseHz: 0.7, pulse: 0.35, lower: 0.165 }),
  tiger: L({ tile: 1.5, sec: 0x4a3322, secMix: 0.3, metal: 0x3a3a38 }),
  hazard: L({ tile: 1.3, sec: 0x3a3d40, secMix: 0.5, metal: 0x6d7176, metalness: 0.8, metalRough: 0.55, wear: 0.7 }),
  molten: L({ tile: 1.1, sec: 0x1a1412, secMix: 0.85, secGlow: 1, metal: 0x2a2421, glow: 3.0, pulseHz: 0.35, pulse: 0.35 }),
  synthwave: L({ tile: 1.6, sec: 0x121216, secMix: 0, secGlow: 1, metal: 0xc9ccd2, metalness: 0.95, metalRough: 0.25, edge: 0x39f2ff,
    edgeW: 0.012, edgeGlow: 1, edgeOn: 3, glow: 2.2, pulseHz: 0.8, pulse: 0.2, lower: 0.14 }),
  parang: L({ tile: 1.0, sec: 0x2b160b, secMix: 0.3, metal: 0x3a2c22, metalness: 0.7 }),
  mendung: L({ tile: 1.3, sec: 0x14214a, secMix: 0.4, metal: 0x2a3550 }),
  digital: L({ tile: 1.2, sec: 0x24282c, secMix: 0.5, metal: 0x3a3e43 }),
  woodland: L({ tile: 1.6, sec: 0x232a18, secMix: 0.4, metal: 0x2e302b }),
  carbon: L({ tile: 0.6, sec: 0x101113, secMix: 0.6, metal: 0x2c2f33, edge: 0xe8222a, edgeW: 0.008, edgeOn: 1 }),
  damascus: L({ tile: 1.2, sec: 0x2a2d31, secMix: 0.5, metal: 0x8d939a, metalness: 0.95, metalRough: 0.3 }),
  galaxy: L({ tile: 1.5, sec: 0x070a16, secMix: 0.5, secGlow: 1, metal: 0x1d2030, glow: 1.8, twinkle: 1 }),
  dragon: L({ tile: 0.9, sec: 0x08281e, secMix: 0.4, metal: 0xc99a3c, metalness: 1, metalRough: 0.3, irid: 0.12 }),
  aurora: L({ tile: 1.8, sec: 0x0a1028, secMix: 0.6, secGlow: 1, metal: 0x1c2236, glow: 1.4, pulseHz: 0.25, pulse: 0.4, twinkle: 0.5 }),
  marble: L({ tile: 1.4, sec: 0x2a2826, secMix: 0.2, metal: 0xcfa64a, metalness: 1, metalRough: 0.25 }),
  storm: L({ tile: 1.4, sec: 0x1d2126, secMix: 0.6, secGlow: 1, metal: 0x3a414a, glow: 3.0, flicker: 1 }),
  sakura: L({ tile: 1.3, sec: 0x3e2720, secMix: 0.1, metal: 0xc9b4ae, metalness: 0.85, metalRough: 0.3 }),
  gold: L({ tile: 1.2, sec: 0x1a1712, secMix: 0, metal: 0xf0c662, metalness: 1, metalRough: 0.22 }),
  rust: L({ tile: 1.3, sec: 0x4a2a16, secMix: 0.6, metal: 0x6f6a63, metalness: 0.6, metalRough: 0.6, wear: 0.5 }),
};

// ───────────────────────── perkakas lukis
/** Satu skin dilukis: warna + topeng menyala (alpha) & lapis bantu (R logam, G kilap). */
export interface SkinLayers { col: Uint8ClampedArray; aux: Uint8ClampedArray }

interface Kit {
  c: CanvasRenderingContext2D;      // warna
  glow: CanvasRenderingContext2D;   // putih = menyala
  met: CanvasRenderingContext2D;    // putih = logam
  r: Rng;
  /** Kilap dasar 0..1 (G lapis bantu); `glossMask` opsional menurunkan kilap di garis (abu-abu = kilap × nilai). */
  gloss: number;
}
const ctx2d = () => {
  const cv = document.createElement('canvas'); cv.width = cv.height = S;
  return cv.getContext('2d', { willReadFrequently: true })!;
};
const mod = (a: number, n: number) => ((a % n) + n) % n;
/** Gambar 9 kali (±S) → bentuk yang memotong tepi ubin muncul di sisi seberang (mulus). */
const wrap = (fn: (ox: number, oy: number) => void) => { for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) fn(ox, oy); };

function h2(x: number, y: number, s: number) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(s | 0, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
/** Kisi hash P×P per (periode, benih) = h2(x, y, s) persis (dihitung sekali) → vnoise tanpa 4 hash + 8 modulo per panggilan
 *  (lukisan semua skin ±2× lebih cepat, hasil identik byte per byte). */
const HGRID = new Map<number, Float64Array>();
/** Cache langsung kecil di depan Map (pemanggil per piksel memakai beberapa (P, s) yang sama berulang-ulang). */
const HG_KEY = new Int32Array(256).fill(-1), HG_TAB: Float64Array[] = [];
function hashGrid(P: number, s: number): Float64Array {
  const key = P * 65536 + s, slot = (s * 7 + P) & 255;
  if (HG_KEY[slot] === key) return HG_TAB[slot];
  let t = HGRID.get(key);
  if (!t) {
    t = new Float64Array(P * P);
    for (let y = 0; y < P; y++) for (let x = 0; x < P; x++) t[y * P + x] = h2(x, y, s);
    HGRID.set(key, t);
  }
  HG_KEY[slot] = key; HG_TAB[slot] = t;
  return t;
}
/** Value noise berulang: (u, v) ∈ [0,1) ubin, periode P sel. */
function vnoise(u: number, v: number, P: number, s: number) {
  const x = u * P, y = v * P, ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy, t = hashGrid(P, s);
  const x0 = ix >= 0 && ix < P ? ix : mod(ix, P), y0 = iy >= 0 && iy < P ? iy : mod(iy, P);
  const x1 = x0 + 1 === P ? 0 : x0 + 1, r0 = y0 * P, r1 = (y0 + 1 === P ? 0 : y0 + 1) * P;
  const a = t[r0 + x0], b = t[r0 + x1], c = t[r1 + x0], d = t[r1 + x1];
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}
/** fBm berulang (oktaf dari periode P). Hasil ±0..1. */
function fbm(u: number, v: number, P: number, oct: number, s: number) {
  let sum = 0, amp = 0.5, tot = 0;
  for (let o = 0; o < oct; o++) { sum += vnoise(u, v, P << o, s + o * 101) * amp; tot += amp; amp *= 0.5; }
  return sum / tot;
}
const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const sstep = (a: number, b: number, x: number) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix3 = (a: [number, number, number], b: [number, number, number], t: number): [number, number, number] =>
  [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
/** Isi kanvas per piksel (u, v di tengah piksel). */
function pixels(c: CanvasRenderingContext2D, fn: (u: number, v: number, x: number, y: number) => [number, number, number]) {
  const im = c.createImageData(S, S), d = im.data;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const p = fn((x + 0.5) / S, (y + 0.5) / S, x, y), i = (y * S + x) * 4;
    d[i] = p[0]; d[i + 1] = p[1]; d[i + 2] = p[2]; d[i + 3] = 255;
  }
  c.putImageData(im, 0, 0);
}
/** Topeng abu-abu per piksel (0..1). */
function maskPixels(c: CanvasRenderingContext2D, fn: (u: number, v: number, x: number, y: number) => number) {
  pixels(c, (u, v, x, y) => { const m = clamp01(fn(u, v, x, y)) * 255; return [m, m, m]; });
}
const hex = (n: number) => '#' + n.toString(16).padStart(6, '0');
function stroke(g: CanvasRenderingContext2D, color: string, w: number, path: () => void) {
  g.strokeStyle = color; g.lineWidth = w; g.lineCap = 'round'; g.lineJoin = 'round'; g.beginPath(); path(); g.stroke();
}
/** Garis/bentuk yang sama di kanvas warna dan topeng (menyala / logam). */
function both(k: Kit, mask: CanvasRenderingContext2D | null, color: string, w: number, path: () => void) {
  stroke(k.c, color, w, path);
  if (mask) stroke(mask, '#ffffff', w, path);
}
/** Kisi titik bergeser berulang n×n (untuk mosaik segitiga "low-poly"). */
function lattice(r: Rng, n: number, jit: number) {
  const pts: [number, number][][] = [];
  for (let i = 0; i < n; i++) { pts.push([]); for (let j = 0; j < n; j++) pts[i].push([(i + 0.5 + (r() - 0.5) * jit) * S / n, (j + 0.5 + (r() - 0.5) * jit) * S / n]); }
  return (i: number, j: number): [number, number] => {
    const p = pts[mod(i, n)][mod(j, n)];
    return [p[0] + Math.floor(i / n) * S, p[1] + Math.floor(j / n) * S];
  };
}
/** Mosaik segitiga berulang: warna per segitiga dari fn(pusat u, v, acak). */
function facets(g: CanvasRenderingContext2D, r: Rng, n: number, fn: (u: number, v: number, rnd: number) => string, line?: string) {
  const P = lattice(r, n, 0.75);
  for (let i = -1; i <= n; i++) for (let j = -1; j <= n; j++) {
    const a = P(i, j), b = P(i + 1, j), c = P(i + 1, j + 1), d = P(i, j + 1), flip = h2(mod(i, n), mod(j, n), 7) > 0.5;
    const tris = flip ? [[a, b, c], [a, c, d]] : [[a, b, d], [b, c, d]];
    for (const t of tris) {
      const cu = (t[0][0] + t[1][0] + t[2][0]) / 3 / S, cv = (t[0][1] + t[1][1] + t[2][1]) / 3 / S;
      const col = fn(mod(cu, 1), mod(cv, 1), h2(Math.floor(cu * 97) + 3, Math.floor(cv * 89) + 5, 11));
      g.fillStyle = col; g.strokeStyle = line ?? col; g.lineWidth = line ? 0.8 : 0.9;
      g.beginPath(); g.moveTo(t[0][0], t[0][1]); g.lineTo(t[1][0], t[1][1]); g.lineTo(t[2][0], t[2][1]); g.closePath(); g.fill(); g.stroke();
    }
  }
}
/** Sapuan runcing (loreng harimau): poligon di sepanjang lengkung, tebal maks `w` di ±40% panjang, ujung lancip. */
function taper(g: CanvasRenderingContext2D, color: string, x: number, y: number, a: number, len: number, w: number, bend: number) {
  const dx = Math.cos(a), dy = Math.sin(a), up: [number, number][] = [], dn: [number, number][] = [];
  for (let i = 0; i <= 14; i++) {
    const t = i / 14, off = bend * len * t * (1 - t), cx = x + dx * len * t - dy * off, cy = y + dy * len * t + dx * off;
    const hw = w * 0.5 * Math.sin(Math.PI * Math.sqrt(t));
    up.push([cx - dy * hw, cy + dx * hw]); dn.push([cx + dy * hw, cy - dx * hw]);
  }
  g.fillStyle = color; g.beginPath();
  up.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])));
  for (let i = dn.length - 1; i >= 0; i--) g.lineTo(dn[i][0], dn[i][1]);
  g.closePath(); g.fill();
}
let wearNoise: Uint8ClampedArray | null = null;
/** Derau berulang (fBm) bersama semua skin → lapis bantu B: bercak cat aus & variasi iridesen. Dihitung sekali. */
function noiseLayer(): Uint8ClampedArray {
  if (wearNoise) return wearNoise;
  const n = wearNoise = new Uint8ClampedArray(S * S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) n[y * S + x] = fbm((x + 0.5) / S, (y + 0.5) / S, 8, 4, 977) * 255;
  return n;
}
/** Gradien bolak-balik (mulus): t ∈ [0,1) → warna di sepanjang palet lalu kembali. */
function pingPong(pal: [number, number, number][], t: number): [number, number, number] {
  const s = (t < 0.5 ? t * 2 : (1 - t) * 2) * (pal.length - 1), i = Math.min(pal.length - 2, Math.floor(s));
  return mix3(pal[i], pal[i + 1], s - i);
}
const css = (c: [number, number, number]) => `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})`;

// ───────────────────────── 24 pelukis
type Painter = (k: Kit) => void;
const PAINT: Record<WeaponSkinId, Painter> = {
  // Obsidian Gold: hitam doff + chevron emas
  obsidian(k) {
    k.gloss = 0.3;
    pixels(k.c, (u, v) => { const l = 18 + 9 * fbm(u, v, 8, 3, 11); return [l, l, l + 2]; });
    for (const off of [0, 24]) {
      const path = () => { k.c.moveTo(56 + off, -10); k.c.lineTo(132 + off, 128); k.c.lineTo(56 + off, 266); };
      stroke(k.c, '#d8a842', 10, path);
      stroke(k.met, '#ffffff', 10, () => { k.met.moveTo(56 + off, -10); k.met.lineTo(132 + off, 128); k.met.lineTo(56 + off, 266); });
    }
    stroke(k.c, '#b88a2c', 2, () => { k.c.moveTo(0, 210); k.c.lineTo(S, 210); });
    stroke(k.met, '#ffffff', 2, () => { k.met.moveTo(0, 210); k.met.lineTo(S, 210); });
  },
  // Titanium Prism: potongan low-poly bergradasi biru → ungu → pink → peach + chevron putih
  prism(k) {
    k.gloss = 0.75;
    const pal: [number, number, number][] = [[61, 107, 224], [138, 92, 230], [228, 140, 200], [242, 195, 160]];
    facets(k.c, k.r, 9, (u, _v, rnd) => css(mix3(pingPong(pal, u), [255, 255, 255], (rnd - 0.4) * 0.22)));
    for (const off of [0, 14]) stroke(k.c, '#f4f5fa', 5, () => { k.c.moveTo(150 + off, 20); k.c.lineTo(190 + off, 70); k.c.lineTo(150 + off, 120); });
    maskPixels(k.met, () => 0.55);
  },
  // Venom Acid: gelap + heksagon hijau + cipratan & garis hijau menyala
  venom(k) {
    k.gloss = 0.35;
    pixels(k.c, (u, v) => { const l = 24 + 8 * fbm(u, v, 8, 3, 21); return [l, l + 3, l]; });
    const r = S / 24, hh = Math.sqrt(3) * r, rows = 14, sy = S / (rows * hh);
    const hexPath = (g: CanvasRenderingContext2D, cx: number, cy: number) => {
      g.beginPath();
      for (let a = 0; a < 6; a++) { const t = a * Math.PI / 3; const x = cx + r * 0.92 * Math.cos(t), y = cy + r * 0.92 * Math.sin(t) * sy; a ? g.lineTo(x, y) : g.moveTo(x, y); }
      g.closePath();
    };
    for (let col = 0; col < 16; col++) for (let row = 0; row < rows; row++) {
      const cx0 = col * 1.5 * r, cy0 = (row + (col % 2) * 0.5) * hh * sy;
      const on = fbm(cx0 / S, cy0 / S, 4, 3, 33) > 0.52, hot = on && h2(col, row, 5) > 0.55;
      wrap((ox, oy) => {
        const cx = cx0 + ox, cy = cy0 + oy;
        if (cx < -2 * r || cx > S + 2 * r || cy < -2 * r || cy > S + 2 * r) return;
        hexPath(k.c, cx, cy);
        if (on) { k.c.fillStyle = hot ? '#1f7a35' : '#0f3a20'; k.c.fill(); }
        k.c.strokeStyle = on ? '#43ff68' : '#1e3f27'; k.c.lineWidth = 1.4; k.c.stroke();
        if (on) { hexPath(k.glow, cx, cy); k.glow.strokeStyle = '#ffffff'; k.glow.lineWidth = 1.4; k.glow.stroke(); if (hot) { k.glow.fillStyle = '#5a5a5a'; k.glow.fill(); } }
      });
    }
    for (let i = 0; i < 7; i++) {                                   // cipratan asam + tetesan
      const x0 = k.r() * S, y0 = k.r() * S, n = 4 + Math.floor(k.r() * 5);
      for (let j = 0; j < n; j++) {
        const x = x0 + (k.r() - 0.5) * 26, y = y0 + (k.r() - 0.5) * 18, rr = 1.5 + k.r() * 4.5;
        wrap((ox, oy) => {
          for (const g of [k.c, k.glow]) { g.fillStyle = g === k.c ? '#5dff3a' : '#ffffff'; g.beginPath(); g.arc(x + ox, y + oy, rr, 0, TAU); g.fill(); }
        });
      }
    }
    for (let i = 0; i < 4; i++) {                                   // garis sirkuit tipis
      let x = Math.round(k.r() * 16) * 16, y = Math.round(k.r() * 16) * 16;
      const pts: [number, number][] = [[x, y]];
      for (let j = 0; j < 5; j++) { const d = Math.floor(k.r() * 3); x += 16 * (1 + Math.floor(k.r() * 2)); y += d === 0 ? 0 : d === 1 ? 16 : -16; pts.push([x, y]); }
      wrap((ox, oy) => both(k, k.glow, '#3dff5c', 1.6, () => { const g = k.c; g.moveTo(pts[0][0] + ox, pts[0][1] + oy); for (const p of pts) g.lineTo(p[0] + ox, p[1] + oy); }));
      wrap((ox, oy) => stroke(k.glow, '#ffffff', 1.6, () => { k.glow.moveTo(pts[0][0] + ox, pts[0][1] + oy); for (const p of pts) k.glow.lineTo(p[0] + ox, p[1] + oy); }));
    }
  },
  // Arctic Glacier: mosaik es low-poly — putih, abu muda, biru muda, abu kebiruan + garis segi tipis
  arctic(k) {
    k.gloss = 0.6;
    const pal = ['#e6ecf0', '#d5dee6', '#c2d0dc', '#aec7dd', '#98b4cd', '#b7c1cb', '#9aa7b3', '#d0d9e1'];
    facets(k.c, k.r, 9, (_u, _v, rnd) => pal[Math.min(pal.length - 1, Math.floor(rnd * pal.length))], 'rgba(118,136,154,0.42)');
    maskPixels(k.met, () => 0.12);
  },
  // Crimson Ronin: pernis merah low-poly + pita emas bergelombang berisi ombak seigaiha (acuan AKM)
  ronin(k) {
    k.gloss = 0.55;
    const reds = ['#8a161b', '#97191f', '#a21f25', '#7e1418', '#ab262b', '#911c21'];
    facets(k.c, k.r, 7, (_u, _v, rnd) => reds[Math.min(reds.length - 1, Math.floor(rnd * reds.length))]);
    const R = 16;                                                   // jari-jari ombak: 2R membagi ubin → mulus kiri-kanan
    for (let b = 0; b < 2; b++) {
      const y0 = 64 + b * 128 + (k.r() - 0.5) * 16, A = 14 + k.r() * 10, ph = k.r() * TAU, T = 38 + k.r() * 8;
      const yAt = (x: number) => y0 + A * Math.sin(TAU * x / S + ph);
      const band = (g: CanvasRenderingContext2D, oy: number) => {
        g.beginPath();
        for (let x = -8; x <= S + 8; x += 4) g.lineTo(x, yAt(x) - T / 2 + oy);
        for (let x = S + 8; x >= -8; x -= 4) g.lineTo(x, yAt(x) + T / 2 + oy);
        g.closePath();
      };
      for (const oy of [-S, 0, S]) {
        for (const g of [k.c, k.met]) {
          g.save(); band(g, oy);
          if (g === k.c) { g.fillStyle = '#5f0f13'; g.fill(); }
          g.clip();
          for (let row = -4; row < 40; row++) for (let col = -1; col <= S / (2 * R); col++) {
            const cx = col * 2 * R + (mod(row, 2) ? R : 0), cy = row * R * 0.5 - 2 * R + oy;
            if (g === k.c) { g.fillStyle = '#7c1519'; g.beginPath(); g.arc(cx, cy, R, Math.PI, TAU); g.fill(); }
            for (const rr of [R - 1.2, R * 0.66, R * 0.33]) {
              g.strokeStyle = g === k.c ? '#e0ad4a' : '#ffffff'; g.lineWidth = 2.3; g.beginPath(); g.arc(cx, cy, rr, Math.PI, TAU); g.stroke();
            }
          }
          g.restore();
        }
        for (const s of [-1, 1]) {                                   // tepi pita: garis emas tebal
          const edge = (g: CanvasRenderingContext2D) => { for (let x = -8; x <= S + 8; x += 4) g.lineTo(x, yAt(x) + s * T / 2 + oy); };
          stroke(k.c, '#3a0b0d', 8, () => edge(k.c));
          stroke(k.c, '#e2b04e', 4.5, () => edge(k.c));
          stroke(k.met, '#ffffff', 4.5, () => edge(k.met));
        }
      }
    }
  },
  // Cyber Pulse: putih berpanel bersudut + sekrup + jalur sirkuit cyan menyala; bagian bawah senjata hitam (`lower`) — sirkuit tetap
  // menyala di atas hitam (acuan Vector)
  cyber(k) {
    k.gloss = 0.62;
    pixels(k.c, (u, v) => { const l = 220 + 10 * fbm(u, v, 8, 2, 51); return [l, l + 3, l + 6]; });
    for (let i = 0; i < 6; i++) {                                    // panel bersudut terpotong (dua nada) + garis potong
      const x = k.r() * S, y = k.r() * S, w = 50 + k.r() * 80, h = 22 + k.r() * 40, c = 8 + k.r() * 12;
      const pts: [number, number][] = [[x + c, y], [x + w, y], [x + w, y + h - c], [x + w - c, y + h], [x, y + h], [x, y + c]];
      wrap((ox, oy) => {
        const g = k.c; g.beginPath(); pts.forEach((p, j) => (j ? g.lineTo(p[0] + ox, p[1] + oy) : g.moveTo(p[0] + ox, p[1] + oy))); g.closePath();
        g.fillStyle = i % 2 ? '#c8cfd5' : '#e8ecef'; g.fill(); g.strokeStyle = '#7d8892'; g.lineWidth = 1.4; g.stroke();
      });
    }
    for (let i = 0; i < 12; i++) {                                   // sekrup
      const x = k.r() * S, y = k.r() * S;
      wrap((ox, oy) => { for (const [rr, c] of [[3, '#56606a'], [1.3, '#b3bbc2']] as const) { k.c.fillStyle = c; k.c.beginPath(); k.c.arc(x + ox, y + oy, rr, 0, TAU); k.c.fill(); } });
    }
    for (let i = 0; i < 14; i++) {
      let x = Math.round(k.r() * 16) * 16, y = Math.round(k.r() * 16) * 16;
      const pts: [number, number][] = [[x, y]];
      for (let j = 0, n = 3 + Math.floor(k.r() * 5); j < n; j++) {
        const d = Math.floor(k.r() * 4);
        if (d < 2) x += 16 * (1 + Math.floor(k.r() * 3)); else if (d === 2) { x += 16; y += 16; } else { x += 16; y -= 16; }
        pts.push([x, y]);
      }
      const line = (g: CanvasRenderingContext2D, ox: number, oy: number) => { g.moveTo(pts[0][0] + ox, pts[0][1] + oy); for (const p of pts) g.lineTo(p[0] + ox, p[1] + oy); };
      wrap((ox, oy) => {
        stroke(k.c, '#38eeff', 3.4, () => line(k.c, ox, oy)); stroke(k.glow, '#ffffff', 3.4, () => line(k.glow, ox, oy));
        for (const p of [pts[0], pts[pts.length - 1]]) for (const g of [k.c, k.glow]) {
          g.fillStyle = g === k.c ? '#38eeff' : '#ffffff'; g.beginPath(); g.arc(p[0] + ox, p[1] + oy, 4.6, 0, TAU); g.fill();
        }
      });
    }
  },
  // Desert Tiger: pasir + sapuan loreng runcing tiga warna (cokelat tua, karat, zaitun) miring (acuan SCAR)
  tiger(k) {
    k.gloss = 0.3;
    pixels(k.c, (u, v) => { const n = fbm(u, v, 5, 4, 61); return [168 + 24 * n, 132 + 20 * n, 88 + 16 * n]; });
    const cols = ['#4e311e', '#8a4b2b', '#6b6a3c', '#5e3b22', '#7a4428'];
    for (let i = 0; i < 26; i++) {
      const x = k.r() * S, y = k.r() * S, len = 50 + k.r() * 70, a = -0.62 + (k.r() - 0.5) * 0.4, w = 9 + k.r() * 10;
      const bend = (k.r() - 0.5) * 0.4, col = cols[Math.floor(k.r() * cols.length)];
      wrap((ox, oy) => taper(k.c, col, x + ox, y + oy, a, len, w, bend));
    }
  },
  // Hazard Industrial: logam abu kusam bergores + pita strip kuning-hitam (terkelupas)
  hazard(k) {
    k.gloss = 0.35;
    pixels(k.c, (u, v, x, y) => {
      const n = fbm(u, v, 6, 4, 71), band = mod(x + y, S), inBand = band > 36 && band < 150;
      if (inBand && fbm(u, v, 16, 3, 73) < 0.68) return mod(x - y, 32) < 16 ? [238, 178, 0] : [27, 27, 27];
      const g = 78 + 30 * n; return [g, g + 3, g + 6];
    });
    maskPixels(k.met, (u, v, x, y) => { const band = mod(x + y, S); return band > 36 && band < 150 && fbm(u, v, 16, 3, 73) < 0.68 ? 0.1 : 0.6; });
    for (let i = 0; i < 46; i++) {                                   // goresan
      const x = k.r() * S, y = k.r() * S, a = k.r() * TAU, l = 6 + k.r() * 22;
      wrap((ox, oy) => stroke(k.c, 'rgba(170,176,182,0.55)', 1, () => { k.c.moveTo(x + ox, y + oy); k.c.lineTo(x + ox + Math.cos(a) * l, y + oy + Math.sin(a) * l); }));
    }
    for (let i = 0; i < 30; i++) { const x = k.r() * S, y = k.r() * S; k.c.fillStyle = 'rgba(122,74,42,0.7)'; k.c.beginPath(); k.c.arc(x, y, 1 + k.r() * 2.5, 0, TAU); k.c.fill(); }
  },
  // Molten Forge: batu arang + retakan lava menyala (Voronoi berulang)
  molten(k) {
    k.gloss = 0.25;
    const pts: [number, number][] = [];
    for (let i = 0; i < 22; i++) pts.push([k.r() * S, k.r() * S]);
    const core: [number, number, number] = [255, 214, 120], hot: [number, number, number] = [255, 106, 26], red: [number, number, number] = [156, 36, 16];
    const glowA = new Float32Array(S * S);
    pixels(k.c, (u, v, x, y) => {
      let d1 = 1e9, d2 = 1e9;
      for (const p of pts) {
        let dx = Math.abs(x - p[0]), dy = Math.abs(y - p[1]); dx = Math.min(dx, S - dx); dy = Math.min(dy, S - dy);
        const d = Math.sqrt(dx * dx + dy * dy);
        if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
      }
      const e = d2 - d1, w = 2.0 + 2.2 * fbm(u, v, 8, 2, 83), n = fbm(u, v, 8, 4, 81);
      const rock: [number, number, number] = [24 + 18 * n, 20 + 14 * n, 18 + 12 * n];
      if (e < w) { const t = e / w; glowA[y * S + x] = 1 - t * 0.55; return t < 0.35 ? mix3(core, hot, t / 0.35) : mix3(hot, red, (t - 0.35) / 0.65); }
      if (e < w + 3.5) return mix3([16, 12, 10], rock, (e - w) / 3.5);
      return rock;
    });
    maskPixels(k.glow, (_u, _v, x, y) => glowA[y * S + x]);
  },
  // Neon Synthwave: gradasi magenta-ungu + garis & chevron cyan menyala
  synthwave(k) {
    k.gloss = 0.7;
    const pal: [number, number, number][] = [[255, 63, 176], [176, 52, 220], [110, 45, 220], [75, 43, 209]];
    pixels(k.c, (u, v) => mix3(pingPong(pal, u), [0, 0, 0], 0.12 * fbm(u, v, 6, 2, 91)));
    const cy = '#39f2ff';
    for (const y of [38, 152]) {
      both(k, k.glow, cy, 2.2, () => { k.c.moveTo(-4, y); k.c.lineTo(110, y); k.c.lineTo(126, y + 16); k.c.lineTo(S + 4, y + 16); });
      stroke(k.glow, '#ffffff', 2.2, () => { k.glow.moveTo(-4, y); k.glow.lineTo(110, y); k.glow.lineTo(126, y + 16); k.glow.lineTo(S + 4, y + 16); });
    }
    for (let i = 0; i < 3; i++) {                                     // >>>
      const x = 40 + i * 20;
      both(k, null, cy, 4, () => { k.c.moveTo(x, 206); k.c.lineTo(x + 12, 220); k.c.lineTo(x, 234); });
      stroke(k.glow, '#ffffff', 4, () => { k.glow.moveTo(x, 206); k.glow.lineTo(x + 12, 220); k.glow.lineTo(x, 234); });
    }
    stroke(k.c, cy, 1.6, () => { k.c.moveTo(180, 70); k.c.lineTo(180, 120); k.c.lineTo(230, 120); });
    stroke(k.glow, '#ffffff', 1.6, () => { k.glow.moveTo(180, 70); k.glow.lineTo(180, 120); k.glow.lineTo(230, 120); });
    maskPixels(k.met, () => 0.3);
  },
  // Batik Parang: sogan cokelat — pita miring berisi lengkung "S" krem + titik mlinjon
  parang(k) {
    k.gloss = 0.35;
    pixels(k.c, (u, v) => { const n = fbm(u, v, 8, 3, 101); return [96 + 16 * n, 58 + 10 * n, 32 + 6 * n]; });
    const P = S / Math.SQRT2 / 4;                                    // periode di bidang miring 45° → mulus di ubin
    const g = k.c;
    g.save(); g.translate(S / 2, S / 2); g.rotate(-Math.PI / 4);
    for (let i = -6; i <= 6; i++) for (let j = -6; j <= 6; j++) {
      const x = j * P, y = i * P;
      stroke(g, '#2b160b', 9, () => { g.moveTo(x - 17, y + 9); g.bezierCurveTo(x - 4, y + 16, x + 4, y - 16, x + 17, y - 9); });
      stroke(g, '#ead6a6', 5, () => { g.moveTo(x - 17, y + 9); g.bezierCurveTo(x - 4, y + 16, x + 4, y - 16, x + 17, y - 9); });
      g.fillStyle = '#ead6a6';
      for (const t of [-0.3, 0, 0.3]) { g.beginPath(); g.arc(x + t * P, y + P / 2, 1.8, 0, TAU); g.fill(); }
      stroke(g, '#3a1f0f', 1.4, () => { g.moveTo(x - P / 2, y + P / 2 - 5); g.lineTo(x + P / 2, y + P / 2 - 5); });
    }
    g.restore();
  },
  // Mega Mendung (Cirebon): awan berlapis biru tua → biru muda → putih
  mendung(k) {
    k.gloss = 0.4;
    pixels(k.c, (u, v) => { const n = fbm(u, v, 6, 2, 111); return [26 + 10 * n, 42 + 12 * n, 86 + 16 * n]; });
    const pal = ['#22386c', '#2b4a8a', '#3d67b0', '#5e8ccc', '#8db4e2', '#c9def2', '#f2f7fc'];
    for (let c = 0; c < 6; c++) {
      const cx = k.r() * S, cy = k.r() * S, blobs: [number, number, number][] = [];
      for (let b = 0, n = 4 + Math.floor(k.r() * 3); b < n; b++) blobs.push([(k.r() - 0.5) * 44, (k.r() - 0.5) * 22, 9 + k.r() * 10]);
      for (let band = 0; band < pal.length; band++) {
        const grow = (pal.length - 1 - band) * 3.1;
        wrap((ox, oy) => { k.c.fillStyle = pal[band]; for (const [bx, by, br] of blobs) { k.c.beginPath(); k.c.arc(cx + bx + ox, cy + by + oy, br + grow, 0, TAU); k.c.fill(); } });
      }
    }
  },
  // Digital Urban: kamuflase piksel abu-abu 4 tingkat
  digital(k) {
    k.gloss = 0.3;
    const g: [number, number, number][] = [[46, 50, 54], [87, 92, 98], [138, 143, 149], [194, 198, 202]];
    pixels(k.c, (_u, _v, x, y) => {
      const cu = Math.floor(x / 8), cv = Math.floor(y / 8);
      const n = fbm((cu + 0.5) / 32, (cv + 0.5) / 32, 4, 3, 121) + (h2(cu, cv, 123) - 0.5) * 0.18;
      return g[n < 0.4 ? 0 : n < 0.5 ? 1 : n < 0.6 ? 2 : 3];
    });
  },
  // Woodland: kamuflase hutan zaitun / cokelat / hijau tua / hitam
  woodland(k) {
    k.gloss = 0.25;
    pixels(k.c, (u, v) => {
      const a = fbm(u, v, 3, 4, 131), b = fbm(u, v, 3, 4, 137), c = fbm(u, v, 4, 4, 139), n = (h2(u * 999, v * 999, 1) - 0.5) * 6;
      const col: [number, number, number] = c > 0.66 ? [27, 27, 22] : b > 0.6 ? [46, 59, 32] : a > 0.56 ? [90, 64, 39] : [90, 99, 59];
      return [col[0] + n, col[1] + n, col[2] + n];
    });
  },
  // Carbon Strike: anyaman serat karbon + garis merah
  carbon(k) {
    k.gloss = 0.85;
    pixels(k.c, (_u, _v, x, y) => {
      if (mod(x + y, 128) < 2.6) return [227, 35, 43];
      const cx = Math.floor(x / 8), cy = Math.floor(y / 8), horiz = mod(cx + cy, 4) < 2;
      const f = horiz ? (y % 8) / 8 : (x % 8) / 8, sh = Math.sin(Math.PI * f), l = 18 + 30 * sh * sh;
      return [l, l + 1, l + 4];
    });
    maskPixels(k.met, () => 0.15);
  },
  // Damascus: lapisan baja bergelombang
  damascus(k) {
    k.gloss = 0.7;
    pixels(k.c, (u, v) => {
      const w = v * S + 14 * Math.sin(TAU * (2 * u + 0.6 * fbm(u, v, 3, 3, 141))) + 9 * fbm(u, v, 6, 3, 143);
      const b = 0.5 + 0.5 * Math.sin(TAU * w / 16), t = b * b * (3 - 2 * b);
      return mix3([70, 75, 81], [188, 194, 200], t);
    });
    maskPixels(k.met, () => 0.9);
  },
  // Galaxy Nebula: kosmos gelap + nebula ungu-magenta-biru + bintang menyala
  galaxy(k) {
    k.gloss = 0.6;
    const neb = new Float32Array(S * S);
    pixels(k.c, (u, v, x, y) => {
      const a = fbm(u, v, 3, 5, 151), b = fbm(u, v, 4, 4, 157), i = sstep(0.42, 0.85, a);
      neb[y * S + x] = i;
      const c = mix3([122, 43, 209], [211, 61, 154], b);
      return mix3(mix3([5, 8, 22], c, i * 0.85), [42, 89, 214], sstep(0.55, 0.9, b) * 0.4);
    });
    maskPixels(k.glow, (_u, _v, x, y) => neb[y * S + x] * 0.25);
    for (let i = 0; i < 170; i++) {
      const x = k.r() * S, y = k.r() * S, big = k.r() > 0.93, rr = big ? 1.8 : 0.7 + k.r() * 0.7, a = 0.5 + k.r() * 0.5;
      for (const g of [k.c, k.glow]) {
        g.fillStyle = g === k.c ? `rgba(255,255,255,${a})` : '#ffffff'; g.beginPath(); g.arc(x, y, rr, 0, TAU); g.fill();
        if (big) { stroke(g, g === k.c ? 'rgba(220,230,255,0.8)' : '#ffffff', 0.8, () => { g.moveTo(x - 6, y); g.lineTo(x + 6, y); g.moveTo(x, y - 6); g.lineTo(x, y + 6); }); }
      }
    }
  },
  // Dragon Scale: sisik zamrud berbingkai emas
  dragon(k) {
    k.gloss = 0.6;
    pixels(k.c, () => [10, 60, 44]);
    const g = k.c;
    for (let row = -2; row < 18; row++) for (let col = -1; col < 9; col++) {
      const cx = col * 32 + (mod(row, 2) ? 16 : 0), cy = row * 16;
      const grd = g.createRadialGradient(cx, cy - 8, 2, cx, cy, 18);
      grd.addColorStop(0, '#2fc48f'); grd.addColorStop(0.6, '#168a62'); grd.addColorStop(1, '#0a4a36');
      g.fillStyle = grd; g.beginPath(); g.arc(cx, cy, 17, 0, Math.PI); g.lineTo(cx - 17, cy - 1); g.arc(cx, cy, 17, Math.PI, TAU); g.fill();
      g.strokeStyle = '#d7a63f'; g.lineWidth = 1.8; g.beginPath(); g.arc(cx, cy, 16.5, 0, Math.PI); g.stroke();
      k.met.strokeStyle = '#ffffff'; k.met.lineWidth = 1.8; k.met.beginPath(); k.met.arc(cx, cy, 16.5, 0, Math.PI); k.met.stroke();
    }
    k.met.globalCompositeOperation = 'lighten'; k.met.fillStyle = 'rgba(70,70,70,1)'; k.met.fillRect(0, 0, S, S); k.met.globalCompositeOperation = 'source-over';
  },
  // Aurora Borealis: malam biru tua + tirai cahaya hijau-toska-ungu
  aurora(k) {
    k.gloss = 0.5;
    const gA = new Float32Array(S * S);
    pixels(k.c, (u, v, x, y) => {
      let col: [number, number, number] = mix3([8, 16, 40], [13, 26, 61], v), sum = 0;
      for (let i = 0; i < 3; i++) {
        const cx = mod(0.2 + i * 0.33 + 0.11 * Math.sin(TAU * (v + i * 0.3)) + 0.05 * Math.sin(TAU * (3 * v + i)), 1);
        let d = Math.abs(u - cx); d = Math.min(d, 1 - d);
        const it = Math.exp(-(d / 0.05) * (d / 0.05)) * (0.45 + 0.55 * fbm(u, v, 6, 3, 161 + i));
        const c = i === 1 ? mix3([43, 224, 216], [139, 92, 255], v) : mix3([61, 255, 158], [43, 224, 216], v);
        col = mix3(col, c, Math.min(1, it)); sum += it;
      }
      gA[y * S + x] = Math.min(1, sum) * 0.75;
      return col;
    });
    maskPixels(k.glow, (_u, _v, x, y) => gA[y * S + x]);
    for (let i = 0; i < 40; i++) { const x = k.r() * S, y = k.r() * S; for (const g of [k.c, k.glow]) { g.fillStyle = '#ffffff'; g.beginPath(); g.arc(x, y, 0.8, 0, TAU); g.fill(); } }
  },
  // Royal Marble: marmer putih berurat abu-abu + urat emas
  marble(k) {
    k.gloss = 0.85;
    const gold = new Float32Array(S * S);
    pixels(k.c, (u, v, x, y) => {
      const t = (u + v) * 3 + 2.2 * fbm(u, v, 4, 5, 171), vein = 1 - sstep(0, 0.14, Math.abs(Math.sin(Math.PI * t)));
      const t2 = (u - v) * 2 + 1.8 * fbm(u, v, 4, 4, 173), gv = 1 - sstep(0, 0.05, Math.abs(Math.sin(Math.PI * t2)));
      gold[y * S + x] = gv;
      const base = mix3([234, 231, 225], [212, 208, 200], fbm(u, v, 6, 3, 175));
      return mix3(mix3(base, [112, 108, 103], vein * 0.85), [212, 175, 90], gv);
    });
    maskPixels(k.met, (_u, _v, x, y) => gold[y * S + x]);
  },
  // Storm Surge: batu tulis berawan + petir bercabang menyala
  storm(k) {
    k.gloss = 0.4;
    pixels(k.c, (u, v) => { const n = fbm(u, v, 4, 5, 181); return mix3([38, 43, 50], [78, 86, 98], sstep(0.4, 0.8, n)); });
    const bolt = (x: number, y: number, a: number, n: number, depth: number) => {
      const pts: [number, number][] = [[x, y]];
      for (let i = 0; i < n; i++) { a += (k.r() - 0.5) * 1.1; x += Math.cos(a) * (8 + k.r() * 10); y += Math.sin(a) * (8 + k.r() * 10); pts.push([x, y]); }
      const line = (g: CanvasRenderingContext2D, ox: number, oy: number) => { g.moveTo(pts[0][0] + ox, pts[0][1] + oy); for (const p of pts) g.lineTo(p[0] + ox, p[1] + oy); };
      wrap((ox, oy) => {
        stroke(k.c, 'rgba(42,168,255,0.35)', 6, () => line(k.c, ox, oy)); stroke(k.c, '#d9f6ff', 1.8, () => line(k.c, ox, oy));
        stroke(k.glow, 'rgba(255,255,255,0.45)', 6, () => line(k.glow, ox, oy)); stroke(k.glow, '#ffffff', 1.8, () => line(k.glow, ox, oy));
      });
      if (depth < 2) for (let b = 0; b < 2; b++) { const p = pts[1 + Math.floor(k.r() * (pts.length - 2))]; bolt(p[0], p[1], a + (k.r() - 0.5) * 1.6, Math.floor(n / 2), depth + 1); }
    };
    for (let i = 0; i < 3; i++) bolt(k.r() * S, k.r() * S, 0.6 + k.r() * 0.6, 9, 0);
  },
  // Sakura Bloom: merah muda pucat + ranting + bunga sakura
  sakura(k) {
    k.gloss = 0.5;
    pixels(k.c, (u, v) => { const n = fbm(u, v, 4, 3, 191); return mix3([228, 164, 184], [242, 194, 209], n); });
    for (let i = 0; i < 3; i++) {
      const x = k.r() * S, y = k.r() * S, ex = x + 120 + k.r() * 60, ey = y + (k.r() - 0.5) * 120;
      wrap((ox, oy) => {
        stroke(k.c, '#4a2c25', 5, () => { k.c.moveTo(x + ox, y + oy); k.c.quadraticCurveTo((x + ex) / 2 + ox, y - 40 + oy, ex + ox, ey + oy); });
        stroke(k.c, '#6b4237', 2, () => { k.c.moveTo(x + ox, y + oy); k.c.quadraticCurveTo((x + ex) / 2 + ox, y - 40 + oy, ex + ox, ey + oy); });
      });
    }
    for (let i = 0; i < 22; i++) {
      const x = k.r() * S, y = k.r() * S, rot = k.r() * TAU, pc = k.r() > 0.45 ? '#fff4f7' : '#ff8fb5', rr = 6 + k.r() * 3;
      wrap((ox, oy) => {
        const g = k.c;
        for (let p = 0; p < 5; p++) {
          const a = rot + p * TAU / 5;
          g.fillStyle = pc; g.beginPath(); g.ellipse(x + ox + Math.cos(a) * rr * 0.6, y + oy + Math.sin(a) * rr * 0.6, rr * 0.62, rr * 0.38, a, 0, TAU); g.fill();
        }
        g.fillStyle = '#b8285c'; g.beginPath(); g.arc(x + ox, y + oy, 2.2, 0, TAU); g.fill();
      });
    }
  },
  // Gold Rush: emas disikat + ukiran sulur
  gold(k) {
    k.gloss = 0.78;
    pixels(k.c, (u, v) => { const n = fbm(u * 0.25, v, 16, 3, 201), l = 0.9 + 0.12 * n; return [240 * l, 196 * l, 96 * l]; });
    maskPixels(k.met, () => 1);
    for (let i = 0; i < 7; i++) {
      const cx = k.r() * S, cy = k.r() * S, dir = k.r() > 0.5 ? 1 : -1;
      wrap((ox, oy) => {
        const g = k.c; g.strokeStyle = '#8a611d'; g.lineWidth = 2; g.beginPath();
        for (let t = 0; t < 4.5 * Math.PI; t += 0.15) { const r = 2 + t * 2.6, x = cx + ox + Math.cos(t * dir) * r, y = cy + oy + Math.sin(t * dir) * r; t ? g.lineTo(x, y) : g.moveTo(x, y); }
        g.stroke();
        for (let l = 0; l < 4; l++) { const a = k.r() * TAU, r = 14 + k.r() * 18; g.fillStyle = '#9c7224'; g.beginPath(); g.ellipse(cx + ox + Math.cos(a) * r, cy + oy + Math.sin(a) * r, 5, 2, a, 0, TAU); g.fill(); }
      });
    }
  },
  // Wasteland Rust: karat + cat toska terkelupas + goresan logam
  rust(k) {
    k.gloss = 0.2;
    const metA = new Float32Array(S * S);
    pixels(k.c, (u, v, x, y) => {
      const a = fbm(u, v, 5, 5, 211), b = fbm(u, v, 4, 5, 213);
      const rust: [number, number, number] = a < 0.45 ? mix3([90, 42, 18], [138, 74, 36], a / 0.45) : mix3([138, 74, 36], [181, 101, 46], (a - 0.45) / 0.55);
      if (b > 0.5) { metA[y * S + x] = 0.05; return mix3([60, 108, 102], [83, 130, 122], fbm(u, v, 8, 2, 215)); }
      if (b > 0.47) return [201, 194, 176];
      metA[y * S + x] = 0.1; return rust;
    });
    for (let i = 0; i < 40; i++) {
      const x = k.r() * S, y = k.r() * S, a = k.r() * TAU, l = 6 + k.r() * 20;
      wrap((ox, oy) => {
        stroke(k.c, '#9aa0a5', 1.1, () => { k.c.moveTo(x + ox, y + oy); k.c.lineTo(x + ox + Math.cos(a) * l, y + oy + Math.sin(a) * l); });
        stroke(k.met, '#cccccc', 1.1, () => { k.met.moveTo(x + ox, y + oy); k.met.lineTo(x + ox + Math.cos(a) * l, y + oy + Math.sin(a) * l); });
      });
    }
    const im = k.met.getImageData(0, 0, S, S);
    for (let i = 0; i < S * S; i++) im.data[i * 4] = Math.max(im.data[i * 4], metA[i] * 255);
    k.met.putImageData(im, 0, 0);
  },
};

/** Lukis satu skin → lapis warna (A = menyala) & lapis bantu (R logam, G kilap, B derau aus). Kanvas = browser saja. */
export function paintSkin(id: WeaponSkinId): SkinLayers {
  const k: Kit = { c: ctx2d(), glow: ctx2d(), met: ctx2d(), r: makeRng(9001 + WSKIN_IDS.indexOf(id) * 7919), gloss: 0.4 };
  for (const g of [k.glow, k.met]) { g.fillStyle = '#000000'; g.fillRect(0, 0, S, S); }
  PAINT[id](k);
  const c = k.c.getImageData(0, 0, S, S).data, gl = k.glow.getImageData(0, 0, S, S).data, mt = k.met.getImageData(0, 0, S, S).data;
  const col = new Uint8ClampedArray(S * S * 4), aux = new Uint8ClampedArray(S * S * 4), gloss = Math.round(k.gloss * 255), ns = noiseLayer();
  for (let i = 0; i < S * S; i++) {
    const o = i * 4;
    col[o] = c[o]; col[o + 1] = c[o + 1]; col[o + 2] = c[o + 2]; col[o + 3] = gl[o];
    aux[o] = mt[o]; aux[o + 1] = gloss; aux[o + 2] = ns[i]; aux[o + 3] = 255;
  }
  return { col, aux };
}

/** Untuk uji / alat: hex warna sRGB → CSS. */
export const cssHex = hex;
