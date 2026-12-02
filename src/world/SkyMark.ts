// src/world/SkyMark.ts — watermark langit "SIDABUTAR™" (permintaan pengguna 2026-12-02; gaya B dari 3 mockup = emas berpendar, SATU arah,
// hanya di langit). 1 draw call, 100% prosedural: tekstur kanvas 2048 × 512 dilukis sekali (font display game, pendar = shadowBlur).
//  • Di tak hingga (bawaan): trik skybox (hanya rotasi view, kedalaman = far → p.xyww) → semua benda menutupinya, tidak ikut bergerak
//    saat pemain berjalan (seperti bulan); di map dalam ruang hanya terlihat lewat skylight.
//  • MapDef.skyMark.dist: jarak nyata dari kamera dengan kedalaman sungguhan (Boston: langit = lukisan di silinder panorama kota R 200 yang
//    menulis kedalaman → tanda di tak hingga akan tertutup silinder).
//  • Transparan, digambar PALING AWAL di antara benda transparan (kaca skylight, salju, debu, asap tergambar di depannya), tanpa kabut,
//    tanpa bayangan, tidak bisa di-raycast, tidak ikut peta lingkungan (Game.captureEnvironment menyembunyikannya).
//  • Material override (pass normal GTAO ULTRA, Engine.warmDraw): shader sendiri tidak memakai matriks dunia → matriks objek berskala 0 →
//    segitiga degenerate, tidak menggambar apa pun di G-buffer AO (tanpa bayangan AO palsu di langit).
//  • Berpendar: pendar emas DILUKIS di tekstur (sama di semua preset; inti huruf di bawah ambang bloom) + kilau menyapu huruf tiap
//    XCFG.skyMark.shimmer.period detik + pendar "bernapas" pelan.
// ATURAN shader: tanpa pow() berbasis negatif (NaN → bloom & peta lingkungan hitam; lihat catatan Candi Arunika / Lembah Lonceng).
import * as THREE from 'three';
import { XCFG } from '../config/extraConfig';
import { canvasFont } from '../ui/fonts';
import type { MapDef } from './maps/types';

const C = XCFG.skyMark;
const D2R = Math.PI / 180;
/** Radius bidang di mode tak hingga (sembarang: hanya arah yang dipakai shader). */
const INF_R = 100;
/** Urutan gambar: paling awal di antara benda transparan (lebih kecil dari semua renderOrder transparan lain). */
export const SKY_MARK_ORDER = -1000;

/** Penempatan efektif di satu map (sudut dalam derajat; dist null = tak hingga). */
export interface SkyMarkPlace { az: number; el: number; width: number; dist: number | null }

/** Nilai map menimpa bawaan XCFG.skyMark. */
export function skyMarkPlace(m?: MapDef['skyMark']): SkyMarkPlace {
  return { az: m?.az ?? C.az, el: m?.el ?? C.el, width: m?.width ?? C.width, dist: m?.dist ?? null };
}

export type V3 = [number, number, number];
/** Basis satuan: d = arah ke pusat tulisan, r = kanan tulisan (selalu mendatar → tulisan tidak miring saat dilihat lurus), u = atas
 *  tulisan (= r × d). Pemain yang menghadap az lalu menengadah membaca dari kiri ke kanan, juga di zenit (el 90: atas = arah balik az). */
export function skyMarkBasis(azDeg: number, elDeg: number): { d: V3; r: V3; u: V3 } {
  const az = azDeg * D2R, el = elDeg * D2R, ce = Math.cos(el);
  const d: V3 = [Math.sin(az) * ce, Math.sin(el), Math.cos(az) * ce];
  const r: V3 = [-Math.cos(az), 0, Math.sin(az)];
  const u: V3 = [r[1] * d[2] - r[2] * d[1], r[2] * d[0] - r[0] * d[2], r[0] * d[1] - r[1] * d[0]];
  return { d, r, u };
}

/** 4 sudut bidang (kiri-bawah, kanan-bawah, kiri-atas, kanan-atas; xyz relatif kamera) pada jarak R. Lebar sudut TULISAN = width
 *  (tulisan mengisi XCFG.skyMark.tex.fill lebar tekstur); aspect = tinggi/lebar tekstur (piksel tekstur persegi di bidang). */
export function skyMarkCorners(p: SkyMarkPlace, aspect: number, R: number): number[] {
  const { d, r, u } = skyMarkBasis(p.az, p.el);
  const hw = R * Math.tan(p.width * D2R / 2) / C.tex.fill, hh = hw * aspect;
  const out: number[] = [];
  for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    for (let k = 0; k < 3; k++) out.push(d[k] * R + r[k] * hw * sx + u[k] * hh * sy);
  }
  return out;
}

/**
 * Material bawaan three (Basic/Lambert/Standard) yang digambar di KEDALAMAN FAR seperti kubah langit: "langit" berupa bidang emisif di map
 * dalam ruang (kaca skylight Meridian) → watermark langit (juga di far) tergambar di atasnya, benda di depannya tetap menutupi. Pakai
 * bersama renderOrder besar (opaque terakhir: hanya mengisi piksel kosong) & depthWrite false. key = kunci program sendiri.
 */
export function farDepth<M extends THREE.Material>(mat: M, key: string): M {
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n  gl_Position.z = gl_Position.w;');
  };
  mat.customProgramCacheKey = () => key;
  return mat;
}

const VERT = /* glsl */ `
uniform float uInf;
varying vec2 vUv;
void main() {
  vUv = uv;
  // posisi = relatif kamera: hanya rotasi view (matriks dunia objek tidak dipakai)
  vec4 p = projectionMatrix * vec4( mat3( viewMatrix ) * position, 1.0 );
  gl_Position = uInf > 0.5 ? p.xyww : p;
}`;

const FRAG = /* glsl */ `
uniform sampler2D uMap;
uniform float uTime, uGain, uOpacity, uShPeriod, uShWidth, uShGain, uBreath, uBreathHz;
varying vec2 vUv;
void main() {
  vec4 t = texture2D( uMap, vUv );
  float core = smoothstep( 0.72, 0.97, t.a );                       // inti huruf (pendar < 0.72)
  float ph = fract( uTime / uShPeriod ) * 4.0 - 0.6;                // pita kilau: melintas di ±35% awal periode, sisanya di luar tulisan
  float dx = ( vUv.x + ( vUv.y - 0.5 ) * 0.25 - ph ) / uShWidth;    // miring
  float band = exp( - dx * dx );
  float breath = 1.0 + uBreath * sin( uTime * 6.2831853 * uBreathHz );
  vec3 c = t.rgb * uGain * ( 1.0 + uShGain * band * core );
  float a = t.a * mix( breath, 1.0, core );
  gl_FragColor = vec4( c, clamp( a * uOpacity, 0.0, 1.0 ) );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const rgba = (c: number, a = 1) => `rgba(${(c >> 16) & 255},${(c >> 8) & 255},${c & 255},${a})`;

/** Ukuran & posisi huruf pada ukuran px (diukur ulang di ukuran akhir: kerning & hinting tidak linear). */
function measure(g: CanvasRenderingContext2D, px: number) {
  const T = C.tex, main = canvasFont(px, T.weight), small = canvasFont(px * T.tmScale, T.weight);
  g.font = main;
  const chars = [...C.text], ws = chars.map(ch => g.measureText(ch).width), sp = px * T.spacing;
  const capH = g.measureText(C.text).actualBoundingBoxAscent;
  g.font = small;
  const tmM = g.measureText(C.tm), tmGap = sp * 0.35;
  const width = ws.reduce((a, b) => a + b, 0) + sp * (chars.length - 1) + tmGap + tmM.width;
  return { main, small, chars, ws, sp, capH, tmW: tmM.width, tmAsc: tmM.actualBoundingBoxAscent, tmGap, width };
}

/** Lukis "SIDABUTAR™" emas berpendar ke kanvas baru (latar transparan). */
export function paintSkyMark(): HTMLCanvasElement {
  const T = C.tex, K = C.colors;
  const cv = document.createElement('canvas');
  cv.width = T.w; cv.height = T.h;
  const g = cv.getContext('2d');
  if (!g) return cv;
  const probe = measure(g, 100), m = measure(g, 100 * (T.w * T.fill) / Math.max(1, probe.width));
  const capH = m.capH > 0 ? m.capH : m.ws[0] * 1.2;        // actualBoundingBoxAscent belum didukung → perkiraan
  const x0 = (T.w - m.width) / 2, y = (T.h + capH) / 2, yTm = y - capH + (m.tmAsc > 0 ? m.tmAsc : capH * T.tmScale);
  const draw = (stroke: boolean) => {
    let x = x0;
    g.font = m.main;
    for (let i = 0; i < m.chars.length; i++) {
      if (stroke) g.strokeText(m.chars[i], x, y); else g.fillText(m.chars[i], x, y);
      x += m.ws[i] + m.sp;
    }
    g.font = m.small;
    x += m.tmGap - m.sp;
    if (stroke) g.strokeText(C.tm, x, yTm); else g.fillText(C.tm, x, yTm);
  };
  g.textBaseline = 'alphabetic';
  // pendar luar (lebar, jingga keemasan) lalu dalam (kuning terang) — bayangan kanvas tanpa geser = halo gaussian di sekitar huruf
  g.shadowOffsetX = 0; g.shadowOffsetY = 0;
  g.fillStyle = rgba(K.outer);
  g.shadowColor = rgba(K.outer, K.outerAlpha); g.shadowBlur = capH * T.glowOuter;
  draw(false);
  g.fillStyle = rgba(K.inner);
  g.shadowColor = rgba(K.inner, K.innerAlpha); g.shadowBlur = capH * T.glowInner;
  draw(false);
  g.shadowColor = 'rgba(0,0,0,0)'; g.shadowBlur = 0;
  // garis tepi tipis gelap (separuh dalamnya tertutup inti) → terbaca juga di langit siang yang terang
  g.lineJoin = 'round'; g.lineWidth = capH * T.outline * 2;
  g.strokeStyle = rgba(K.outline, K.outlineAlpha);
  draw(true);
  // inti emas: gradien atas terang → bawah tembaga
  const grad = g.createLinearGradient(0, y - capH, 0, y);
  grad.addColorStop(0, rgba(K.top)); grad.addColorStop(0.45, rgba(K.mid)); grad.addColorStop(1, rgba(K.bottom));
  g.fillStyle = grad;
  draw(false);
  // tepi kanvas memudar → ekor pendar tidak terpotong lurus
  g.globalCompositeOperation = 'destination-in';
  const f = T.edgeFade;
  const gx = g.createLinearGradient(0, 0, T.w, 0);
  gx.addColorStop(0, 'rgba(0,0,0,0)'); gx.addColorStop(f / T.w, 'rgba(0,0,0,1)');
  gx.addColorStop(1 - f / T.w, 'rgba(0,0,0,1)'); gx.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gx; g.fillRect(0, 0, T.w, T.h);
  const gy = g.createLinearGradient(0, 0, 0, T.h);
  gy.addColorStop(0, 'rgba(0,0,0,0)'); gy.addColorStop(f / T.h, 'rgba(0,0,0,1)');
  gy.addColorStop(1 - f / T.h, 'rgba(0,0,0,1)'); gy.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gy; g.fillRect(0, 0, T.w, T.h);
  g.globalCompositeOperation = 'source-over';
  return cv;
}

/** Watermark langit: dibuat sekali (Game), ditempatkan ulang tiap ganti map (place). */
export class SkyMark {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly tex: THREE.CanvasTexture;
  private readonly pos: THREE.BufferAttribute;
  private readonly uniforms: {
    uMap: { value: THREE.Texture }; uInf: { value: number }; uTime: { value: number }; uGain: { value: number }; uOpacity: { value: number };
    uShPeriod: { value: number }; uShWidth: { value: number }; uShGain: { value: number }; uBreath: { value: number }; uBreathHz: { value: number };
  };

  constructor(anisotropy = 1) {
    const tex = this.tex = new THREE.CanvasTexture(paintSkyMark());
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = anisotropy;
    tex.name = 'SkyMark';
    const geo = new THREE.BufferGeometry();
    this.pos = new THREE.BufferAttribute(new Float32Array(12), 3);
    geo.setAttribute('position', this.pos);
    geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), 2));
    geo.setIndex([0, 1, 2, 2, 1, 3]);          // muka depan menghadap kamera (normal r × u = −d)
    const U = this.uniforms = {
      uMap: { value: tex }, uInf: { value: 1 }, uTime: { value: 0 }, uGain: { value: C.gain }, uOpacity: { value: C.opacity },
      uShPeriod: { value: C.shimmer.period }, uShWidth: { value: C.shimmer.width }, uShGain: { value: C.shimmer.gain },
      uBreath: { value: C.breath.amp }, uBreathHz: { value: C.breath.hz },
    };
    const mat = new THREE.ShaderMaterial({ uniforms: U, vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false,
      depthTest: true, fog: false });
    const mesh = this.mesh = new THREE.Mesh(geo, mat);
    mesh.name = 'SkyMark';
    mesh.frustumCulled = false;
    mesh.renderOrder = SKY_MARK_ORDER;
    mesh.castShadow = false; mesh.receiveShadow = false;
    // matriks dunia tidak dipakai shader sendiri; skala 0 → render dengan material override = segitiga degenerate (lihat kepala file)
    mesh.matrixAutoUpdate = false;
    mesh.matrix.makeScale(0, 0, 0);
    mesh.matrixWorld.copy(mesh.matrix);
    mesh.raycast = () => {};
    const t0 = performance.now();
    mesh.onBeforeRender = () => { U.uTime.value = (performance.now() - t0) * 0.001; };
    this.place();
  }

  /** Tempatkan untuk map (MapDef.skyMark; tanpa argumen = bawaan). */
  place(m?: MapDef['skyMark']) {
    const p = skyMarkPlace(m);
    (this.pos.array as Float32Array).set(skyMarkCorners(p, C.tex.h / C.tex.w, p.dist ?? INF_R));
    this.pos.needsUpdate = true;
    this.uniforms.uInf.value = p.dist === null ? 1 : 0;
  }

  dispose() {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.tex.dispose();
  }
}
