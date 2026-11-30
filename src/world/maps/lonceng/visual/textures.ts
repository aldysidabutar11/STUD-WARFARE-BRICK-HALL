// src/world/maps/lonceng/visual/textures.ts — tekstur prosedural Lembah Lonceng (kanvas, tanpa file gambar). Warna dasar terang/netral;
// warna verteks memberi nada per benda (granit abu, plester pastel, kayu, genteng, kado merah/hijau/emas, ...). Dipanggil saat membangun
// map (BUKAN saat impor modul — test Node mengimpor registry) dan di-cache sisi CPU (cachedTex).
import * as THREE from 'three';
import { makeRng } from '../../../../core/Rng';
import { canvas, fbm, lowField, normalFromHeight, toTex, vnoise } from '../../steelyard/visual/textures';
import type { MapPair } from '../../boston/visual/textures';
import { canvasFont } from '../../../../ui/fonts';

const put = (img: ImageData, o: number, r: number, g: number, b: number, a = 255) => {
  img.data[o] = r < 0 ? 0 : r > 255 ? 255 : r; img.data[o + 1] = g < 0 ? 0 : g > 255 ? 255 : g;
  img.data[o + 2] = b < 0 ? 0 : b > 255 ? 255 : b; img.data[o + 3] = a;
};
const pair = (img: ImageData, h: Float32Array, W: number, H: number, strength: number, aniso: number): MapPair => {
  const [c, g] = canvas(W, H); g.putImageData(img, 0, 0);
  return { map: toTex(c, aniso, true), normal: normalFromHeight(h, W, H, strength, aniso) };
};
const hash = (n: number) => ((Math.imul(n | 0, 2654435761) >>> 0) / 4294967296);

/** Pasangan blok berulang (lapis courseH px, blok minL…maxL px, sambungan bergeser) → [jarak ke nat px, id blok]. */
function masonry(W: number, H: number, courseH: number, minL: number, maxL: number, seed: number) {
  const rng = makeRng(seed), rows: number[][] = [];
  for (let r = 0; r < Math.round(H / courseH); r++) {
    const edges: number[] = [], x0 = Math.floor(rng() * maxL);
    let x = x0;
    edges.push(x);
    while (x + minL + maxL < x0 + W) { x += minL + Math.floor(rng() * (maxL - minL)); edges.push(x); }
    edges.push(x0 + W);
    rows.push(edges);
  }
  return (x: number, y: number): [number, number] => {
    const r = Math.floor(y / courseH) % rows.length, ly = y % courseH, e = rows[r];
    const xx = ((x - e[0]) % W + W) % W + e[0];
    let i = 0;
    while (i < e.length - 2 && e[i + 1] <= xx) i++;
    return [Math.min(xx - e[i], e[i + 1] - xx, ly, courseH - 1 - ly), r * 97 + i];
  };
}

/** Salju tanah: putih kebiruan lembut, gundukan angin halus, jejak tipis, kilau butir (normal). Rentang 6 u. */
export function snowTex(aniso: number): MapPair {
  const N = 384, img = new ImageData(N, N), h = new Float32Array(N * N);
  const drift = lowField(48, 48, fbm(4, 4, 4, 7701)), grain = vnoise(192, 192, 7703), mid = fbm(12, 12, 3, 7705);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = x / N, v = y / N, o = (y * N + x) * 4;
    const d = drift(u, v), g = grain(u, v), m = mid(u, v);
    const k = 0.93 + (d - 0.5) * 0.08 + (m - 0.5) * 0.05 + (g > 0.93 ? 0.06 : 0);
    put(img, o, 240 * k, 245 * k, 252 * k);
    h[y * N + x] = d * 0.9 + m * 0.25 + g * 0.06;
  }
  return pair(img, h, N, N, 1.1, aniso);
}

/** Batu tebing gunung: abu kebiruan berlapis miring, retakan gelap, butir; tanpa lumut (salju di lis = suntikan shader). Rentang 6 u. */
export function snowRockTex(aniso: number): MapPair {
  const N = 384, img = new ImageData(N, N), h = new Float32Array(N * N);
  const strata = lowField(16, 64, fbm(2, 12, 3, 7791)), grain = vnoise(160, 160, 7793), crack = vnoise(24, 24, 7795), mid = fbm(6, 6, 4, 7797);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = x / N, v = y / N, o = (y * N + x) * 4;
    const st = strata(u + v * 0.15, v), g = grain(u, v), cr = Math.abs(crack(u, v) - 0.5) < 0.018 ? 1 : 0, m = mid(u, v);
    const band = Math.sin((v + st * 0.35) * Math.PI * 18) * 0.5 + 0.5;
    const k = (0.62 + band * 0.12 + (m - 0.5) * 0.22 + (g - 0.5) * 0.14) * (1 - cr * 0.45);
    put(img, o, 168 * k, 172 * k, 182 * k);
    h[y * N + x] = band * 0.5 + m * 0.4 + g * 0.1 - cr * 0.7;
  }
  return pair(img, h, N, N, 2.2, aniso);
}

/** Jalan batu bulat (cobblestone) bersalju: batu bundar abu-cokelat berbaris, salju mengisi nat & menumpuk di sebagian batu. Rentang 4 u. */
export function cobbleTex(aniso: number): MapPair {
  const N = 512, img = new ImageData(N, N), h = new Float32Array(N * N);
  const rng = makeRng(7711), cell = 32;                                   // 0.25 u per batu
  const pts: [number, number][] = [];
  for (let gy = 0; gy < N / cell; gy++) for (let gx = 0; gx < N / cell; gx++)
    pts.push([(gx + 0.5 + (gy % 2) * 0.5 + (rng() - 0.5) * 0.35) * cell, (gy + 0.5 + (rng() - 0.5) * 0.3) * cell]);
  const G = N / cell, grid: number[][] = Array.from({ length: G * G }, () => []);
  pts.forEach(([px, py], i) => grid[(Math.floor(py / cell) % G) * G + (Math.floor(px / cell) % G)].push(i));
  const snowF = lowField(64, 64, fbm(6, 6, 4, 7713)), grain = vnoise(128, 128, 7715);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let d1 = 1e9, d2 = 1e9, id = 0;
    const cx = Math.floor(x / cell), cy = Math.floor(y / cell);
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const gx = ((cx + i) % G + G) % G, gy = ((cy + j) % G + G) % G;
      for (const p of grid[gy * G + gx]) {
        let dx = pts[p][0] - x, dy = pts[p][1] - y;
        dx -= Math.round(dx / N) * N; dy -= Math.round(dy / N) * N;
        const dd = dx * dx + dy * dy;
        if (dd < d1) { d2 = d1; d1 = dd; id = p; } else if (dd < d2) d2 = dd;
      }
    }
    const edge = Math.sqrt(d2) - Math.sqrt(d1), u = x / N, v = y / N, o = (y * N + x) * 4, t = hash(id + 3);
    const dome = Math.min(1, edge / 9);
    const sf = snowF(u, v), g = grain(u, v);
    const joint = edge < 3.5 ? 1 : 0;
    const snow = Math.min(1, joint * (0.75 + sf * 0.4) + Math.max(0, sf - 0.62) * 2.2 * (1 - dome * 0.3));
    const k = (0.62 + t * 0.22 + (g - 0.5) * 0.1) * (0.75 + dome * 0.25);
    let r = 150 * k + t * 20, gg = 142 * k + t * 10, b = 132 * k;
    r = r * (1 - snow) + 236 * snow; gg = gg * (1 - snow) + 241 * snow; b = b * (1 - snow) + 249 * snow;
    put(img, o, r, gg, b);
    h[y * N + x] = dome * 0.9 - joint * 0.3 + snow * 0.35 + g * 0.05;
  }
  return pair(img, h, N, N, 2.0, aniso);
}

/** Granit pasangan blok (jembatan, katedral, tebing sungai, menara): lapis 0.8 u, blok 0.9–2.0 u, nat dalam, butir & noda. Rentang 4 u. */
export function graniteTex(aniso: number): MapPair {
  const N = 480, img = new ImageData(N, N), h = new Float32Array(N * N);
  const blk = masonry(N, N, 96, 108, 240, 7721), grain = vnoise(160, 160, 7723), mid = fbm(8, 8, 3, 7725), stain = lowField(48, 48, fbm(10, 3, 3, 7727));
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const [e, id] = blk(x, y), u = x / N, v = y / N, o = (y * N + x) * 4, t = hash(id), g = grain(u, v);
    let k = 0.86 + (t - 0.5) * 0.16 + (mid(u, v) - 0.5) * 0.14 + (g - 0.5) * 0.16;
    k -= Math.max(0, stain(u, v) - 0.6) * 0.4;
    const joint = e < 3 ? 1 : e < 6 ? (6 - e) / 3 : 0, bevel = e < 10 ? (10 - e) / 10 : 0;
    k *= 1 - joint * 0.5;
    const speck = g > 0.9 ? 0.12 : g < 0.08 ? -0.1 : 0;
    put(img, o, (200 + speck * 255) * k, (198 + speck * 255) * k, (196 + speck * 255) * k);
    h[y * N + x] = g * 0.2 + (1 - bevel) * 0.25 - joint * 0.9;
  }
  return pair(img, h, N, N, 2.4, aniso);
}

/** Genteng sirap kayu/batu tulis (atap): baris sirap membulat, bayangan tumpang, nada acak. Rentang 3 u (u = sepanjang lis, v = naik). */
export function shingleTex(aniso: number): MapPair {
  const N = 384, img = new ImageData(N, N), h = new Float32Array(N * N), rowH = 32, grain = vnoise(96, 96, 7731);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const r = Math.floor(y / rowH), ly = (y % rowH) / rowH, w = 40, off = (r % 2) * w / 2;
    const col = Math.floor((x + off) / w), lx = ((x + off) % w) / w, t = hash(r * 131 + col);
    const round = Math.abs(lx - 0.5) * 2, tip = 1 - ly;                     // ujung bawah membulat
    const edge = ly > 0.82 - round * round * 0.18 ? 1 : 0;
    const gap = lx < 0.04 || lx > 0.96 ? 1 : 0;
    const g = grain(x / N, y / N);
    let k = (0.72 + t * 0.2 + (g - 0.5) * 0.1) * (0.82 + tip * 0.2);
    if (edge) k *= 0.55; if (gap) k *= 0.6;
    put(img, (y * N + x) * 4, 210 * k, 204 * k, 198 * k);
    h[y * N + x] = tip * 0.6 - edge * 0.5 - gap * 0.4 + g * 0.1;
  }
  return pair(img, h, N, N, 2.2, aniso);
}

/** Dinding kayu gelondong (pondok, gudang): gelondong mendatar Ø 0.5 u (bayangan bulat), celah dempul, serat & mata kayu. Rentang 2 u. */
export function logTex(aniso: number): MapPair {
  const N = 256, img = new ImageData(N, N), h = new Float32Array(N * N), d = 64, grain = vnoise(16, 128, 7741), knot = vnoise(12, 12, 7743);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const ly = (y % d) / d, r = Math.floor(y / d), u = x / N, v = y / N;
    const prof = Math.sqrt(Math.max(0, 1 - (ly * 2 - 1) ** 2));
    const chink = ly < 0.06 || ly > 0.94 ? 1 : 0, g = grain(u + r * 0.37, v), kn = knot(u + r * 0.21, v) > 0.86 ? 0.35 : 0;
    const k = (0.5 + prof * 0.45) * (0.88 + (g - 0.5) * 0.25) * (1 - kn);
    if (chink) put(img, (y * N + x) * 4, 196, 190, 176);
    else put(img, (y * N + x) * 4, 196 * k, 150 * k, 108 * k);
    h[y * N + x] = chink ? 0 : prof * 0.9 + g * 0.08 - kn * 0.2;
  }
  return pair(img, h, N, N, 2.6, aniso);
}

/** Es sungai beku: biru pucat, retakan putih bercabang, gelembung, salju tipis tertiup di sebagian. Rentang 8 u. */
export function iceTex(aniso: number): MapPair {
  const N = 512, img = new ImageData(N, N), h = new Float32Array(N * N), rng = makeRng(7751);
  const deep = lowField(64, 64, fbm(5, 5, 4, 7753)), dust = lowField(64, 64, fbm(8, 3, 3, 7755)), bub = vnoise(96, 96, 7757);
  const crack = new Float32Array(N * N);
  for (let c = 0; c < 26; c++) {                                          // retakan: jalan acak bercabang
    let x = rng() * N, y = rng() * N, a = rng() * Math.PI * 2;
    const len = 60 + rng() * 220;
    for (let s = 0; s < len; s++) {
      a += (rng() - 0.5) * 0.5; x += Math.cos(a); y += Math.sin(a);
      const xi = ((Math.round(x) % N) + N) % N, yi = ((Math.round(y) % N) + N) % N;
      crack[yi * N + xi] = 1; crack[yi * N + (xi + 1) % N] = Math.max(crack[yi * N + (xi + 1) % N], 0.5);
      if (rng() < 0.012) { const b = rng() < 0.5 ? 0.9 : -0.9; a += b; }
    }
  }
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = x / N, v = y / N, o = (y * N + x) * 4, dp = deep(u, v), cr = crack[y * N + x], bb = bub(u, v) > 0.9 ? 1 : 0;
    const ds = Math.max(0, dust(u, v) - 0.55) * 2.2;
    let r = 150 + dp * 40, g = 198 + dp * 30, b = 226 + dp * 20;
    r += cr * 80 + bb * 40; g += cr * 50 + bb * 30; b += cr * 25 + bb * 20;
    r = r * (1 - ds) + 238 * ds; g = g * (1 - ds) + 243 * ds; b = b * (1 - ds) + 250 * ds;
    put(img, o, r, g, b);
    h[y * N + x] = -cr * 0.6 + ds * 0.4 + dp * 0.1;
  }
  return pair(img, h, N, N, 1.4, aniso);
}

/** Daun jarum pinus (rok daun): hijau tua, guratan jarum terang miring ke bawah, celah gelap. Rentang 2 u (v = turun di rok). */
export function needleTex(aniso: number): MapPair {
  const N = 256, img = new ImageData(N, N), h = new Float32Array(N * N), rng = makeRng(7761);
  const base = lowField(32, 32, fbm(4, 4, 3, 7763));
  const acc = new Float32Array(N * N);
  for (let i = 0; i < 2600; i++) {                                         // jarum: garis pendek miring
    const x0 = rng() * N, y0 = rng() * N, L = 6 + rng() * 10, dir = rng() < 0.5 ? -1 : 1, br = 0.4 + rng() * 0.6;
    for (let s = 0; s < L; s++) {
      const x = Math.round(x0 + dir * s * 0.45), y = Math.round(y0 + s);
      const xi = ((x % N) + N) % N, yi = ((y % N) + N) % N;
      acc[yi * N + xi] = Math.max(acc[yi * N + xi], br);
    }
  }
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = x / N, v = y / N, o = (y * N + x) * 4, a = acc[y * N + x], b = base(u, v);
    const k = 0.45 + b * 0.25 + a * 0.45;
    put(img, o, 70 * k, 130 * k, 82 * k);
    h[y * N + x] = a * 0.7 + b * 0.3;
  }
  return pair(img, h, N, N, 1.6, aniso);
}

/** Kertas kado: pola garis serong + bintik + bintang kecil putih di atas dasar terang (warna verteks memberi warna kado). Rentang 1.2 u. */
export function giftTex(aniso: number): THREE.Texture {
  const N = 256, [c, g] = canvas(N, N, true);
  g.fillStyle = '#d9d9d9'; g.fillRect(0, 0, N, N);
  g.save(); g.translate(N / 2, N / 2); g.rotate(Math.PI / 4);
  g.fillStyle = '#f6f6f6';
  for (let i = -8; i < 8; i++) g.fillRect(i * 46 - 6, -N, 14, N * 2);
  g.restore();
  const rng = makeRng(7771);
  g.fillStyle = '#ffffff';
  for (let i = 0; i < 22; i++) {
    const x = rng() * N, y = rng() * N, r = 4 + rng() * 5;
    g.beginPath();
    for (let k = 0; k < 10; k++) { const a = (k / 10) * Math.PI * 2 - Math.PI / 2, rr = k % 2 ? r * 0.45 : r; g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
    g.closePath(); g.fill();
  }
  return toTex(c, aniso, true);
}

/** Kaca patri katedral (emisif): sel mosaik warna-warni dengan timah hitam, lingkaran mawar di tengah tiap panel. 1 panel = 1 × 2 u. */
export function stainedTex(): THREE.Texture {
  const W = 128, H = 256, [c, g] = canvas(W, H, true), rng = makeRng(7781);
  const cols = ['#d8263a', '#2a5fd8', '#f0b830', '#2f9a52', '#9a38c8', '#e86a20', '#38b8d0'];
  g.fillStyle = '#111'; g.fillRect(0, 0, W, H);
  for (let y = 0; y < H; y += 16) for (let x = 0; x < W; x += 16) {
    g.fillStyle = cols[Math.floor(rng() * cols.length)];
    g.fillRect(x + 2, y + 2, 12 + (rng() < 0.3 ? 16 : 0), 12);
  }
  g.strokeStyle = '#111'; g.lineWidth = 3;
  g.beginPath(); g.arc(W / 2, H * 0.32, W * 0.34, 0, Math.PI * 2); g.stroke();
  g.fillStyle = '#f6d878'; g.beginPath(); g.arc(W / 2, H * 0.32, W * 0.12, 0, Math.PI * 2); g.fill();
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    g.beginPath(); g.moveTo(W / 2, H * 0.32); g.lineTo(W / 2 + Math.cos(a) * W * 0.34, H * 0.32 + Math.sin(a) * W * 0.34); g.stroke();
  }
  g.lineWidth = 6; g.strokeRect(0, 0, W, H);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

/** Atlas papan nama (1024 × 1024): wilayah [u0, v0, u1, v1] tiap papan — dipetakan ke quad lewat SIGN_UV. */
export const SIGN_UV = {
  station: [0, 0.875, 1, 1], natal: [0, 0.75, 1, 0.875], workshop: [0, 0.625, 1, 0.75], market: [0, 0.5, 1, 0.625],
  clock: [0, 0, 0.5, 0.5], pondok: [0.5, 0.25, 1, 0.5], peron: [0.5, 0, 1, 0.25],
} as const;
export function signTex(): THREE.Texture {
  const S = 1024, [c, g] = canvas(S, S, true);
  g.fillStyle = '#000'; g.fillRect(0, 0, S, S);
  const plate = (y0: number, h: number, bg: string, edge: string, txt: string, sub: string, fg: string, px: number) => {
    g.fillStyle = bg; g.fillRect(0, y0, S, h);
    g.strokeStyle = edge; g.lineWidth = 10; g.strokeRect(10, y0 + 10, S - 20, h - 20);
    g.lineWidth = 3; g.strokeRect(26, y0 + 24, S - 52, h - 48);
    g.font = canvasFont(px, 800); g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = 'rgba(0,0,0,0.45)'; g.fillText(txt, S / 2 + 3, y0 + h * (sub ? 0.42 : 0.5) + 3);
    g.fillStyle = fg; g.fillText(txt, S / 2, y0 + h * (sub ? 0.42 : 0.5));
    if (sub) { g.font = canvasFont(px * 0.36, 700); g.fillText(sub, S / 2, y0 + h * 0.8); }
  };
  // baris atas = v 1 (kanvas y 0)
  plate(0, 128, '#173d2c', '#d9b25a', 'LEMBAH LONCENG', 'STASIUN  ·  1.420 MDPL', '#f3dfa4', 82);
  plate(128, 128, '#8c1c22', '#f0c860', 'SELAMAT NATAL', '& TAHUN BARU', '#fff2d0', 86);
  plate(256, 128, '#5a2a14', '#e8c070', 'BENGKEL SINTERKLAS', 'MAINAN  ·  KADO  ·  KERETA LUNCUR', '#ffe6b0', 70);
  plate(384, 128, '#1d3a5c', '#e0e6f0', 'PASAR NATAL', 'KUE JAHE  ·  COKELAT PANAS  ·  LILIN', '#f4f8ff', 80);
  // jam (bawah kiri): muka putih, angka romawi, jarum
  const cx = S / 4, cy = S * 0.75, R = 236;
  g.fillStyle = '#f6f0dc'; g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2); g.fill();
  g.strokeStyle = '#2a2016'; g.lineWidth = 14; g.stroke();
  g.font = canvasFont(52, 800); g.fillStyle = '#2a2016'; g.textAlign = 'center'; g.textBaseline = 'middle';
  const RN = ['XII', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'];
  RN.forEach((t, i) => { const a = (i / 12) * Math.PI * 2 - Math.PI / 2; g.fillText(t, cx + Math.cos(a) * R * 0.78, cy + Math.sin(a) * R * 0.78); });
  g.lineCap = 'round';
  const hand = (a: number, l: number, w: number) => { g.lineWidth = w; g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(a) * l, cy + Math.sin(a) * l); g.stroke(); };
  hand(-Math.PI / 2 - 0.05, R * 0.5, 16);              // jarum jam ±12
  hand(-Math.PI / 2 - 0.52, R * 0.74, 9);              // jarum menit ±55 → 5 menit menuju tengah malam
  g.fillStyle = '#b8862e'; g.beginPath(); g.arc(cx, cy, 18, 0, Math.PI * 2); g.fill();
  // papan kayu "PONDOK KAYU" & "PERON 1"
  const wood = (x0: number, y0: number, w: number, h: number, txt: string, px: number) => {
    g.fillStyle = '#6a4024'; g.fillRect(x0, y0, w, h);
    for (let i = 0; i < 5; i++) { g.fillStyle = `rgba(0,0,0,${0.12 + 0.06 * (i % 2)})`; g.fillRect(x0, y0 + (h / 5) * i, w, 3); }
    g.strokeStyle = '#3a2210'; g.lineWidth = 8; g.strokeRect(x0 + 6, y0 + 6, w - 12, h - 12);
    g.font = canvasFont(px, 800); g.fillStyle = '#f4e2b8'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(txt, x0 + w / 2, y0 + h / 2);
  };
  wood(S / 2, S * 0.5, S / 2, S * 0.25, 'PONDOK KAYU', 64);
  wood(S / 2, S * 0.75, S / 2, S * 0.25, 'PERON 1  →', 72);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
