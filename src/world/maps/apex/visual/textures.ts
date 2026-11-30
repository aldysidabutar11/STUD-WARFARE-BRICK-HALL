// src/world/maps/apex/visual/textures.ts — tekstur prosedural Apex Skyport (kanvas, tanpa file gambar). Dipanggil saat membangun map
// (BUKAN saat impor modul — test Node mengimpor registry) dan di-cache sisi CPU (cachedTex). Warna dasar netral/terang; warna verteks
// memberi nada per benda (baja abu, kontainer biru/oranye, kuning pengaman, ...). Rentang (u) per tekstur dicatat di tiap fungsi.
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
const clampTex = (c: HTMLCanvasElement, aniso = 4) => { const t = toTex(c, aniso, true, false); return t; };

/** Aspal helipad: agregat halus abu-biru (#4A525C dokumen), tambalan aspal lebih gelap, bekas roda samar, butir kerikil. Rentang 6 u. */
export function asphaltTex(aniso: number): MapPair {
  const N = 512, img = new ImageData(N, N), h = new Float32Array(N * N);
  const grain = vnoise(256, 256, 9101), mid = fbm(10, 10, 4, 9103), patch = lowField(32, 32, fbm(3, 3, 3, 9105)), stone = vnoise(96, 96, 9107);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = x / N, v = y / N, o = (y * N + x) * 4;
    const g = grain(u, v), m = mid(u, v), p = patch(u, v), s = stone(u, v);
    const pt = p > 0.62 ? 0.9 : 1, pebble = s > 0.82 ? 0.12 : 0;
    const k = (0.92 + (m - 0.5) * 0.16 + (g - 0.5) * 0.12 + pebble) * pt;
    put(img, o, 205 * k, 214 * k, 226 * k);
    h[y * N + x] = g * 0.35 + s * 0.25 + m * 0.2 + (p > 0.62 ? -0.1 : 0);
  }
  return pair(img, h, N, N, 1.6, aniso);
}

/** Beton cor halus (parit terowongan, barrier, lantai hangar, inti lift): panel bekisting 2 × 1 u bernat tipis, lubang baut kecil teratur
 *  di sudut panel, belang semen lembut & noda rembesan tipis — TANPA pori besar (tekstur beton berpori dulu tampak "bolong-bolong" dari
 *  dekat, laporan pengguna 2026-11-30). Rentang 4 u (2 × 4 panel). */
export function castConcreteTex(aniso: number): MapPair {
  const N = 512, img = new ImageData(N, N), h = new Float32Array(N * N);
  const mottle = lowField(32, 32, fbm(5, 5, 4, 9241)), fine = vnoise(128, 128, 9243), stain = lowField(48, 16, fbm(12, 3, 3, 9245));
  const tone = [0.98, 1.03, 0.97, 1.01, 1.04, 0.99, 1.02, 0.96];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = x / N, v = y / N, o = (y * N + x) * 4;
    const px = x % 256, py = y % 128, panel = ((y / 128) | 0) * 2 + ((x / 256) | 0);
    const seam = px < 2 || py < 2 ? 1 : 0;
    // lubang baut bekisting: 2 per panel, kecil (r ±3 px = 2.3 cm)
    const tie = ((px - 40) ** 2 + (py - 64) ** 2 < 9) || ((px - 216) ** 2 + (py - 64) ** 2 < 9) ? 1 : 0;
    const m = mottle(u, v), f = fine(u, v), st = stain(u, v);
    const k = tone[panel % 8] * (0.93 + (m - 0.5) * 0.12 + (f - 0.5) * 0.035 - Math.max(0, st - 0.6) * 0.18) * (seam ? 0.78 : 1) * (tie ? 0.55 : 1);
    put(img, o, 214 * k, 211 * k, 204 * k);
    h[y * N + x] = -seam * 0.6 - tie * 0.8 + m * 0.08 + f * 0.03;
  }
  return pair(img, h, N, N, 1.4, aniso);
}

/** Pelat dek baja: panel 2 × 2 u (nat & sambungan las), baris baut di tepi panel, pola anti-selip berlian halus, goresan & noda.
 *  Rentang 4 u (2 × 2 panel). */
export function deckTex(aniso: number): MapPair {
  const N = 512, P = 256, img = new ImageData(N, N), h = new Float32Array(N * N);
  const grime = lowField(32, 32, fbm(4, 4, 4, 9111)), scratch = vnoise(64, 256, 9113), tone = [0.96, 1.02, 0.99, 1.04];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const lx = x % P, ly = y % P, u = x / N, v = y / N, o = (y * N + x) * 4;
    const e = Math.min(lx, ly, P - 1 - lx, P - 1 - ly), t = tone[(y < P ? 0 : 2) + (x < P ? 0 : 1)];
    const seam = e < 2 ? 1 : 0, bolt = (e > 8 && e < 16 && ((lx % 32) - 16) ** 2 + ((ly % 32) - 16) ** 2 < 14 && (lx < 20 || lx > P - 20 || ly < 20 || ly > P - 20)) ? 1 : 0;
    // berlian anti-selip (diagonal pendek berselang)
    const dx = (x + y) % 16, dy = (x - y + 1024) % 16, dia = (dx < 2 && (Math.floor((x - y + 1024) / 16) % 2 === 0)) || (dy < 2 && (Math.floor((x + y) / 16) % 2 === 1)) ? 1 : 0;
    const gr = grime(u, v), sc = Math.abs(scratch(u, v) - 0.5) < 0.012 ? 1 : 0;
    const k = t * (0.9 + (gr - 0.5) * 0.25) * (seam ? 0.55 : 1) * (1 + dia * 0.06 + sc * 0.12 + bolt * 0.18);
    put(img, o, 214 * k, 220 * k, 228 * k);
    h[y * N + x] = -seam * 0.8 + dia * 0.35 + bolt * 0.7 + gr * 0.1;
  }
  return pair(img, h, N, N, 2.0, aniso);
}

/** Grating baja (catwalk, lantai menara & skybridge): batang pemikul tiap 0.25 u + batang silang tiap 1 u, celah gelap di antaranya,
 *  pita kuning pengaman tidak di sini (warna verteks). Rentang 2 u. */
export function grateTex(aniso: number): MapPair {
  const N = 256, img = new ImageData(N, N), h = new Float32Array(N * N), grime = fbm(6, 6, 3, 9121);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const o = (y * N + x) * 4, bar = (x % 32) < 7 ? 1 : 0, cross = (y % 128) < 9 ? 1 : 0, solid = bar || cross;
    const k = solid ? 0.95 + (grime(x / N, y / N) - 0.5) * 0.25 : 0.2;
    put(img, o, 200 * k, 206 * k, 214 * k);
    h[y * N + x] = solid ? (cross ? 0.8 : 1) : 0;
  }
  return pair(img, h, N, N, 3.0, aniso);
}

/** Panel dinding industri (hangar, bunker, menara): lembar berusuk tegak tiap 0.5 u, sambungan mendatar tiap 2 u dengan baris baut,
 *  noda rembesan & debu menurun. Rentang 4 u. */
export function panelTex(aniso: number): MapPair {
  const N = 512, img = new ImageData(N, N), h = new Float32Array(N * N);
  const streak = lowField(64, 16, fbm(24, 3, 3, 9131)), grime = lowField(32, 32, fbm(4, 4, 4, 9133));
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = x / N, v = y / N, o = (y * N + x) * 4;
    const rib = Math.cos((x % 64) / 64 * Math.PI * 2), ly = y % 256, seam = ly < 3 ? 1 : 0;
    const bolt = ly > 7 && ly < 13 && (x % 32) > 13 && (x % 32) < 19 ? 1 : 0;
    const st = streak(u, v), gr = grime(u, v);
    const k = (0.9 + rib * 0.05 + (gr - 0.5) * 0.18 - Math.max(0, st - 0.55) * 0.5) * (seam ? 0.6 : 1) * (1 + bolt * 0.2);
    put(img, o, 220 * k, 224 * k, 230 * k);
    h[y * N + x] = rib * 0.5 - seam + bolt * 0.6;
  }
  return pair(img, h, N, N, 2.0, aniso);
}

/** Baja bergelombang kontainer/pod kargo: rusuk trapesium tegak tiap 0.4 u, karat & cat terkelupas di tepi bawah, debu. Rentang 4 u. */
export function corrugTex(aniso: number): MapPair {
  const N = 512, img = new ImageData(N, N), h = new Float32Array(N * N);
  const rust = lowField(48, 48, fbm(6, 6, 4, 9141)), dust = lowField(32, 64, fbm(4, 12, 3, 9143)), grain = vnoise(128, 128, 9145);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = x / N, v = y / N, o = (y * N + x) * 4, p = (x % 51.2) / 51.2;
    const prof = p < 0.3 ? 1 : p < 0.5 ? 1 - (p - 0.3) / 0.2 : p < 0.8 ? 0 : (p - 0.8) / 0.2;
    const r = rust(u, v) * (0.6 + 0.8 * v), d = dust(u, v), g = grain(u, v);
    const rs = Math.max(0, r - 0.62) * 2.4;
    const k = 0.9 + prof * 0.12 + (g - 0.5) * 0.06;
    let R = 238 * k, G = 238 * k, B = 238 * k;
    R = R * (1 - rs) + 150 * rs; G = G * (1 - rs) + 92 * rs; B = B * (1 - rs) + 60 * rs;
    const ds = Math.max(0, d - 0.6) * 0.8;
    R = R * (1 - ds) + 196 * ds; G = G * (1 - ds) + 182 * ds; B = B * (1 - ds) + 160 * ds;
    put(img, o, R, G, B);
    h[y * N + x] = prof * 0.9 + g * 0.05 - rs * 0.2;
  }
  return pair(img, h, N, N, 2.6, aniso);
}

/** Garis hazard diagonal kuning (#E5A823) – hitam, aus di tepi. Rentang 2 u (UV sepanjang garis). */
export function hazardTex(aniso: number): THREE.Texture {
  const N = 256, img = new ImageData(N, N), wear = fbm(8, 8, 3, 9151);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const o = (y * N + x) * 4, s = ((x + y) % 128) < 64, w = wear(x / N, y / N);
    const k = 0.9 + (w - 0.5) * 0.3;
    if (s) put(img, o, 229 * k, 168 * k, 35 * k); else put(img, o, 30 * k, 30 * k, 32 * k);
  }
  const [c, g] = canvas(N, N); g.putImageData(img, 0, 0);
  return toTex(c, aniso, true);
}

/** Marka Helipad "A-01" (decal transparan, 1 tekstur untuk landasan 48 × 48 u): lingkaran kuning tebal, "H" putih besar, garis
 *  segi delapan putih putus-putus, tulisan "A-01" & panah kuning, lampu titik. Kanvas 1024². */
export function padDecalTex(): THREE.Texture {
  const S = 1024, [c, g] = canvas(S, S, true), cx = S / 2, cy = S / 2;
  g.clearRect(0, 0, S, S);
  // segi delapan putih putus-putus (tepi landasan)
  g.strokeStyle = 'rgba(236,238,240,0.9)'; g.lineWidth = 12; g.setLineDash([46, 24]);
  g.beginPath();
  for (let i = 0; i <= 8; i++) { const a = Math.PI / 8 + (i / 8) * Math.PI * 2, r = S * 0.47; const px = cx + Math.cos(a) * r, py = cy + Math.sin(a) * r; if (i) g.lineTo(px, py); else g.moveTo(px, py); }
  g.stroke(); g.setLineDash([]);
  // lingkaran kuning
  g.strokeStyle = 'rgba(230,180,34,0.96)'; g.lineWidth = 30;
  g.beginPath(); g.arc(cx, cy, S * 0.3, 0, Math.PI * 2); g.stroke();
  // H putih
  g.fillStyle = 'rgba(240,242,244,0.96)';
  const hw = S * 0.05, hh = S * 0.34, gap = S * 0.17;
  g.fillRect(cx - gap / 2 - hw - S * 0.02, cy - hh / 2, hw, hh); g.fillRect(cx + gap / 2 + S * 0.02, cy - hh / 2, hw, hh);
  g.fillRect(cx - gap / 2 - S * 0.02, cy - hw / 2, gap + S * 0.04, hw);
  // A-01 & panah
  g.font = canvasFont(96, 800); g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('A-01', cx, cy + S * 0.4);
  g.fillStyle = 'rgba(230,180,34,0.95)';
  for (const sx of [-1, 1]) { g.beginPath(); g.moveTo(cx + sx * S * 0.36, cy - S * 0.38); g.lineTo(cx + sx * S * 0.4, cy - S * 0.33); g.lineTo(cx + sx * S * 0.32, cy - S * 0.33); g.fill(); }
  // aus/kotor: hapus bintik acak
  const rng = makeRng(9161);
  g.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 2600; i++) { g.fillStyle = `rgba(0,0,0,${0.15 + rng() * 0.35})`; g.fillRect(rng() * S, rng() * S, 1 + rng() * 5, 1 + rng() * 3); }
  g.globalCompositeOperation = 'source-over';
  return clampTex(c, 8);
}

/** Layar konsol & monitor (emisif): grid 4 × 2 panel UI gelap biru — radar sapu, grafik, peta, daftar. u 0..1 per layar (dipilih acak
 *  lewat offset UV di emit). Kanvas 1024 × 512. */
export function screenTex(): THREE.Texture {
  const W = 1024, H = 512, [c, g] = canvas(W, H, true), rng = makeRng(9171), cw = W / 4, ch = H / 2;
  for (let j = 0; j < 2; j++) for (let i = 0; i < 4; i++) {
    const x0 = i * cw, y0 = j * ch, k = j * 4 + i;
    g.fillStyle = '#06121c'; g.fillRect(x0, y0, cw, ch);
    g.strokeStyle = 'rgba(80,200,255,0.5)'; g.lineWidth = 3; g.strokeRect(x0 + 8, y0 + 8, cw - 16, ch - 16);
    const col = ['#5fe0ff', '#7dffa8', '#ffcf5a', '#ff7a5a'][k % 4];
    g.strokeStyle = col; g.fillStyle = col;
    if (k % 4 === 0) {        // radar
      const rx = x0 + cw / 2, ry = y0 + ch / 2, R = ch * 0.38;
      g.globalAlpha = 0.6; for (const f of [1, 0.66, 0.33]) { g.beginPath(); g.arc(rx, ry, R * f, 0, Math.PI * 2); g.stroke(); }
      g.globalAlpha = 0.35; g.beginPath(); g.moveTo(rx, ry); g.arc(rx, ry, R, -0.2, 0.6); g.fill();
      g.globalAlpha = 1; for (let n = 0; n < 6; n++) g.fillRect(rx + (rng() - 0.5) * R * 1.4, ry + (rng() - 0.5) * R * 1.4, 5, 5);
    } else if (k % 4 === 1) { // grafik
      g.lineWidth = 3; g.beginPath();
      for (let s = 0; s <= 40; s++) { const px = x0 + 20 + s * (cw - 40) / 40, py = y0 + ch * 0.6 - Math.sin(s * 0.5 + k) * 22 - rng() * 18; if (s) g.lineTo(px, py); else g.moveTo(px, py); }
      g.stroke();
      g.globalAlpha = 0.5; for (let s = 0; s < 8; s++) g.fillRect(x0 + 24 + s * 28, y0 + ch * 0.85 - rng() * 40, 18, 40);
      g.globalAlpha = 1;
    } else if (k % 4 === 2) { // daftar
      g.font = canvasFont(18, 700); g.textAlign = 'left';
      for (let r = 0; r < 7; r++) g.fillText(`${['APX', 'VTL', 'GND', 'TWR', 'RCT', 'FUEL', 'SEC'][r]}-${(rng() * 900 + 100) | 0}  ${rng() < 0.7 ? 'OK' : 'CEK'}`, x0 + 22, y0 + 34 + r * 26);
    } else {                  // peta denah
      g.globalAlpha = 0.7; g.lineWidth = 2;
      for (let r = 0; r < 9; r++) g.strokeRect(x0 + 20 + rng() * (cw - 80), y0 + 20 + rng() * (ch - 70), 20 + rng() * 50, 12 + rng() * 40);
      g.globalAlpha = 1;
    }
  }
  return clampTex(c, 4);
}

/** Inti reaktor (emisif, dipakai material berdenyut): tabung energi tegak bercahaya cyan (#38E8FF) di balik kisi mendatar gelap.
 *  u = keliling (8 sisi × 0.125), v = tinggi. Kanvas 256 × 512, diulang tegak. */
export function reactorTex(): THREE.Texture {
  const W = 256, H = 512, img = new ImageData(W, H), n = fbm(4, 16, 3, 9181);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const o = (y * W + x) * 4, u = x / W, v = y / H;
    const tube = Math.exp(-(((x % 32) - 16) ** 2) / 40), band = (y % 64) < 8 ? 1 : 0, nn = n(u, v);
    const e = Math.min(1, 0.25 + tube * 0.95 + (nn - 0.5) * 0.3) * (band ? 0.12 : 1);
    put(img, o, (40 + 160 * e * e) * (band ? 0.4 : 1), (90 + 160 * e) * (band ? 0.4 : 1), (110 + 145 * e) * (band ? 0.45 : 1));
  }
  const [c, g] = canvas(W, H); g.putImageData(img, 0, 0);
  return toTex(c, 4, true);
}

/** Fasad gedung pencakar langit di bawah dek (dinding tirai kaca + rangka baja; pantulan senja). Rentang 8 u × 8 u. */
export function facadeTex(aniso: number): MapPair {
  const N = 256, img = new ImageData(N, N), h = new Float32Array(N * N), rng = makeRng(9191);
  const panes = Array.from({ length: 16 }, () => 0.75 + rng() * 0.35);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const o = (y * N + x) * 4, mx = x % 64, my = y % 32, frame = mx < 5 || my < 4 ? 1 : 0;
    const p = panes[((y / 32) | 0) % 4 * 4 + ((x / 64) | 0) % 4], grad = 1 - (my / 32) * 0.25;
    if (frame) put(img, o, 92, 98, 108); else put(img, o, 196 * p * grad, 170 * p * grad, 150 * p * grad);
    h[y * N + x] = frame ? 1 : 0;
  }
  return pair(img, h, N, N, 2.0, aniso);
}

/** Atlas papan & stensil (1024²): baris "APEX SKYPORT", "HANGAR REAKTOR B", "MENARA ATC", "KANTOR OPERASI", stensil "A" / "B", huruf
 *  peringatan. Wilayah [u0, v0, u1, v1] lewat SIGN_UV. */
export const SIGN_UV = {
  apex: [0, 0.875, 1, 1], hangar: [0, 0.75, 1, 0.875], atc: [0, 0.625, 1, 0.75], ops: [0, 0.5, 1, 0.625],
  stencilA: [0, 0.25, 0.25, 0.5], stencilB: [0.25, 0.25, 0.5, 0.5], fuel: [0.5, 0.375, 1, 0.5], danger: [0.5, 0.25, 1, 0.375],
  red: [0, 0, 0.5, 0.25], blue: [0.5, 0, 1, 0.25],
} as const;
export function signTex(): THREE.Texture {
  const S = 1024, [c, g] = canvas(S, S, true);
  g.fillStyle = '#000'; g.fillRect(0, 0, S, S);
  const plate = (y0: number, h: number, bg: string, edge: string, txt: string, sub: string, fg: string, px: number) => {
    g.fillStyle = bg; g.fillRect(0, y0, S, h);
    g.strokeStyle = edge; g.lineWidth = 8; g.strokeRect(8, y0 + 8, S - 16, h - 16);
    g.font = canvasFont(px, 900); g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = fg; g.fillText(txt, S / 2, y0 + h * (sub ? 0.42 : 0.52));
    if (sub) { g.font = canvasFont(px * 0.34, 700); g.globalAlpha = 0.85; g.fillText(sub, S / 2, y0 + h * 0.8); g.globalAlpha = 1; }
  };
  plate(0, 128, '#141c26', '#e5a823', 'APEX SKYPORT', 'PANGKALAN UDARA PUNCAK  ·  ELEV. 412 M', '#f2f4f6', 84);
  plate(128, 128, '#2a2f36', '#e5a823', 'HANGAR REAKTOR  B', 'AREA TERBATAS  ·  RADIASI RENDAH', '#e5a823', 76);
  plate(256, 128, '#0f2236', '#5fe0ff', 'MENARA ATC', 'KONTROL LALU LINTAS UDARA', '#cfefff', 84);
  plate(384, 128, '#2b1a10', '#ff9a4a', 'KANTOR OPERASI', 'LOGISTIK  ·  KOMUNIKASI', '#ffe2c8', 76);
  const stencil = (x0: number, y0: number, s: number, ch: string) => {
    g.fillStyle = '#e5a823'; g.fillRect(x0 + 6, y0 + 6, s - 12, s - 12);
    g.fillStyle = '#16181c'; g.font = canvasFont(s * 0.78, 900); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(ch, x0 + s / 2, y0 + s / 2 + 8);
  };
  stencil(0, 512, 256, 'A'); stencil(256, 512, 256, 'B');
  const warn = (y0: number, txt: string, fg: string, bg: string) => {
    g.fillStyle = bg; g.fillRect(512, y0, 512, 128);
    for (let i = -2; i < 12; i++) { g.fillStyle = '#16181c'; g.beginPath(); g.moveTo(512 + i * 48, y0); g.lineTo(536 + i * 48, y0); g.lineTo(512 + i * 48 - 40, y0 + 128); g.lineTo(512 + i * 48 - 64, y0 + 128); g.fill(); }
    g.fillStyle = bg; g.fillRect(540, y0 + 26, 456, 76);
    g.fillStyle = fg; g.font = canvasFont(52, 900); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(txt, 768, y0 + 66);
  };
  warn(512, 'BAHAN BAKAR', '#16181c', '#e5a823'); warn(640, 'TEGANGAN TINGGI', '#16181c', '#e5a823');
  // lambang tim (bunker): segitiga merah / perisai biru
  g.fillStyle = '#3a1012'; g.fillRect(0, 768, 512, 256);
  g.fillStyle = '#ff4a3a'; g.beginPath(); g.moveTo(256, 800); g.lineTo(400, 990); g.lineTo(112, 990); g.closePath(); g.fill();
  g.fillStyle = '#3a1012'; g.font = canvasFont(110, 900); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('K', 256, 930);
  g.fillStyle = '#0e1e3a'; g.fillRect(512, 768, 512, 256);
  g.fillStyle = '#3a8aff'; g.beginPath(); g.moveTo(640, 800); g.lineTo(896, 800); g.lineTo(896, 900); g.quadraticCurveTo(768, 1010, 640, 900); g.closePath(); g.fill();
  g.fillStyle = '#0e1e3a'; g.fillText('L', 768, 880);
  return clampTex(c, 4);
}

/** Permukaan lautan awan (tileable 512²): gumpalan krem-persik dengan bayangan lembut keunguan di lembah, puncak terang. */
export function cloudSeaTex(): THREE.Texture {
  const N = 512, img = new ImageData(N, N), big = fbm(4, 4, 5, 9221), mid = fbm(12, 12, 4, 9223), fine = vnoise(64, 64, 9225);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = x / N, v = y / N, o = (y * N + x) * 4;
    const hgt = big(u, v) * 0.6 + mid(u, v) * 0.32 + fine(u, v) * 0.08;
    const lit = Math.min(1, Math.max(0, (hgt - big(u + 0.012, v + 0.008) * 0.6 - mid(u + 0.012, v + 0.008) * 0.32) * 9 + 0.55));
    const t = Math.min(1, Math.max(0, (hgt - 0.3) * 1.8));
    const k = 0.62 + t * 0.3 + lit * 0.12;
    put(img, o, 255 * k, (226 - (1 - lit) * 22) * k, (206 - (1 - lit) * 6) * k);
  }
  const [c, g] = canvas(N, N); g.putImageData(img, 0, 0);
  return toTex(c, 4, true);
}

/** Jendela gedung jauh (instanced, emisif senja): kisi jendela berkilau jingga di antara rangka gelap. Rentang 1 tekstur per gedung. */
export function skylineTex(): THREE.Texture {
  const W = 128, H = 512, [c, g] = canvas(W, H, true), rng = makeRng(9201);
  g.fillStyle = '#3c4658'; g.fillRect(0, 0, W, H);
  for (let y = 4; y < H; y += 10) for (let x = 4; x < W; x += 9) {
    const lit = rng();
    g.fillStyle = lit < 0.18 ? '#ffcf8a' : lit < 0.55 ? '#8aa2c4' : '#566278';
    g.fillRect(x, y, 6, 6);
  }
  return toTex(c, 4, true);
}
