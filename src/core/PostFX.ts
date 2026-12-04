// src/core/PostFX.ts — pasca-proses HIGH/ULTRA (permintaan pengguna "grafik lebih real"):
//   dunia → (ULTRA: GTAO / SSAO) → viewmodel (depth dibersihkan) → bloom (UnrealBloom, mip ¼ resolusi) →
//   OutputPass (tone mapping ACES + sRGB) → grading (vignette, saturasi, kontras, sedikit hangat).
// Buffer HDR HalfFloat; antialias kanvas tidak dipakai. HIGH: tanpa MSAA (antialias = FXAA). MEDIUM/LOW merender langsung (tone mapping saja).
// ULTRA (MSAA, dirapikan 2026-12-01 — laporan teman pengguna: Radeon 890M ULTRA 43 FPS / GPU 25 ms; disetujui pengguna "MSAA cukup
// sekali di scene, GTAO setengah resolusi"). Dulu KEDUA buffer composer ber-MSAA → tiap pass layar penuh (salin & campur GTAO,
// viewmodel, komposit bloom) menulis 4 sampel per piksel dan tiap pembacaan memicu resolve layar penuh warna + KEDALAMAN (terukur Iris
// Xe 1717×965: gtao 17–18 ms, vm 3.65 ms vs HIGH 0.09, bloom 4.56 ms vs HIGH 0.66). Kini SATU target MSAA (`ms`, kedalaman tidak
// di-resolve) hanya untuk geometri yang dirasterisasi; buffer composer tanpa MSAA:
//   (skala GTAO kini 0.75, bukan ½: ½ membuat AO lebih gelap — keputusan pengguna 2026-12-01, angka di XCFG.gfx.ssao)
//   scene → ms (resolve) → GTAO di resolusi XCFG.gfx.ssao.scale, salin + campur AO ke buffer non-MSAA → viewmodel ke ms: kuad pengisi
//   (texelFetch) menyalin hasil AO ke SEMUA sampel lalu viewmodel digambar di atasnya dalam SATU render (= persis isi buffer MSAA rantai
//   lama sebelum viewmodel: tepi senjata tetap ber-antialias, AO tidak menggelapkan senjata, kaca optik & efek aditif bercampur dengan
//   latar yang sama) → resolve → salin 1:1 ke buffer non-MSAA → bloom / output / grading tanpa MSAA.
// Dibanding rantai lama pada resolusi GTAO yang sama: identik kecuali komposit bloom di piksel TEPI MSAA viewmodel (dulu ditambahkan
// per sampel lalu dirata-rata, kini dirata-rata lalu ditambahkan → beda pembulatan fp16 saja). Uji A/B (konsol: __ctx.engine.post):
// testLegacyChain / testAoFull / testExactBloom — testAoFull(true) + testExactBloom(true) = rantai lama bit per bit.
// Optimasi (gambar identik): grading digabung ke pass sebelumnya (HIGH: FXAA, ULTRA: OutputPass) → satu baca-tulis layar penuh
// lebih sedikit (±0.45 ms di Iris Xe 1717×965). Penyimpanan target HalfFloat di antara kedua pass ditiru di shader (swF16 =
// pembulatan fp16 lewat packHalf2x16) — karena pembulatan itu urusan perangkat keras, selfTest() membandingkan kedua jalur pada
// isi yang sama (hasil pass sebelumnya di buffer) dan jalur gabungan HANYA dipakai bila hasilnya sama persis di perangkat ini.
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { FullScreenQuad, Pass } from 'three/examples/jsm/postprocessing/Pass.js';
import { FXAAShader } from 'three/examples/jsm/shaders/FXAAShader.js';
import { OutputShader } from 'three/examples/jsm/shaders/OutputShader.js';
import { XCFG } from '../config/extraConfig';
import type { DepthPrepass } from './DepthPrepass';
import { rtComplete, sameFloatPixels } from './glCheck';

const GR = XCFG.gfx.grade, BL = XCFG.gfx.bloom, AO = XCFG.gfx.ssao;

const GradeShader = {
  name: 'GradeShader',
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uVignette: { value: GR.vignette as number }, uSat: { value: GR.saturation as number },
    uContrast: { value: GR.contrast as number }, uWarm: { value: GR.warmth as number }, uAspect: { value: 1 },
  },
  vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform float uVignette, uSat, uContrast, uWarm, uAspect; varying vec2 vUv;
    void main() {
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = mix(vec3(l), c, uSat);                                  // saturasi
      c = (c - 0.5) * uContrast + 0.5;                            // kontras (ruang tampilan)
      c += vec3(uWarm, uWarm * 0.35, -uWarm * 0.6) * (1.0 - l);   // bayangan sedikit hangat
      vec2 d = (vUv - 0.5) * vec2(uAspect, 1.0);
      c *= 1.0 - uVignette * smoothstep(0.35, 1.05, length(d) * 1.25);
      gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
    }`,
};

/** Nilai seperti setelah ditulis ke target HalfFloat lalu dibaca lagi (pass gabungan meniru batas antar-pass). */
const F16_GLSL = /* glsl */ `
vec4 swF16( vec4 c ) { return vec4( unpackHalf2x16( packHalf2x16( c.rg ) ), unpackHalf2x16( packHalf2x16( c.ba ) ) ); }
`;
/** Grading sebagai fungsi — operasi & urutan sama persis dengan GradeShader.main (vUv harus sudah dideklarasikan). */
const GRADE_GLSL = /* glsl */ `
uniform float uVignette, uSat, uContrast, uWarm, uAspect;
vec4 swGrade( vec3 c ) {
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(vec3(l), c, uSat);
  c = (c - 0.5) * uContrast + 0.5;
  c += vec3(uWarm, uWarm * 0.35, -uWarm * 0.6) * (1.0 - l);
  vec2 d = (vUv - 0.5) * vec2(uAspect, 1.0);
  c *= 1.0 - uVignette * smoothstep(0.35, 1.05, length(d) * 1.25);
  return vec4(clamp(c, 0.0, 1.0), 1.0);
}
`;

/** Sumber fragment FXAA + grading (HIGH): FXAA three apa adanya, main() diganti → hasil FXAA dibulatkan fp16 lalu digrading. */
export function fxaaGradeFragment(): string {
  const fs = FXAAShader.fragmentShader, at = fs.lastIndexOf('void main()');
  if (at < 0 || !fs.includes('ApplyFXAA(')) throw new Error('[PostFX] struktur FXAAShader berubah');
  return fs.slice(0, at) + F16_GLSL + GRADE_GLSL +
    'void main() {\n\tgl_FragColor = swGrade( swF16( ApplyFXAA( tDiffuse, resolution.xy, vUv ) ).rgb );\n}\n';
}

/** FXAA + grading dalam satu pass (HIGH). */
function fxaaGradeMaterial(fxaa: ShaderPass, grade: ShaderPass): THREE.ShaderMaterial {
  const g = grade.uniforms;
  return new THREE.ShaderMaterial({
    name: 'FXAAGradeShader',
    uniforms: { tDiffuse: { value: null }, resolution: fxaa.uniforms.resolution,
      uVignette: g.uVignette, uSat: g.uSat, uContrast: g.uContrast, uWarm: g.uWarm, uAspect: g.uAspect },
    vertexShader: FXAAShader.vertexShader,
    fragmentShader: fxaaGradeFragment(),
  });
}

/** Ganti teks wajib ada (sumber shader three berubah → error → selfTest gagal → jalur terpisah tetap dipakai). */
function must(s: string, a: string | RegExp, b: string): string {
  const out = s.replace(a, b);
  if (out === s) throw new Error('[PostFX] pola shader tidak ditemukan: ' + String(a));
  return out;
}

/**
 * Komposit bloom di pass Output (O-11, 2026-12-04 — gambar identik): UnrealBloomPass menambahkan bloom ke gambar dengan pass blend
 * aditif terpisah (CopyShader, blendFunc(ONE, ONE) → KEEMPAT kanal: tujuan HalfFloat = fp16(gambar + bloom)), lalu OutputPass
 * membaca hasilnya. Di sini blend dilewati dan Output menjumlah sendiri dengan cuplikan bloom yang sama (tekstur, filter & vUv sama
 * dengan pass blend), lalu meniru penyimpanan fp16 tujuan blend. Cara unit blend membulatkan = urusan perangkat keras → tiga rumus
 * dicoba bloomSelfTest per perangkat, yang lolos (identik bit per bit) yang dipakai:
 *   0: fp16(gambar + bloom)        — blend fp32, dibulatkan sekali saat disimpan
 *   1: fp16(gambar + fp16(bloom))  — sumber blend lebih dulu dibulatkan ke format target (blend fp16)
 *   4: emulasi bilangan bulat unit blend Iris Xe (blendEmuGlsl) — rumus 0/1 beda di sana
 * 2 / 3 / 5 / 6 = UJI kontrol negatif (harus gagal): tanpa pembulatan / bloom dicuplik bergeser ¼ texel / emulasi tanpa aturan
 * pembulatan 15 bit / emulasi tanpa pemotongan sumber.
 */
export function bloomAddLine(variant: number): string {
  if (variant >= 4) return 'gl_FragColor = swBlendAdd4( texture( tDiffuse, vUv ), texture( tBloom, vUv ) );';
  const b = variant === 3 ? 'texture( tBloom, vUv + 0.25 / vec2( textureSize( tBloom, 0 ) ) )' : 'texture( tBloom, vUv )';
  const sum = variant === 1 ? `texture( tDiffuse, vUv ) + swF16( ${b} )` : `texture( tDiffuse, vUv ) + ${b}`;
  return `gl_FragColor = ${variant === 2 ? sum : `swF16( ${sum} )`};`;
}

/**
 * Emulasi blend aditif fp16 (ONE, ONE) seperti unit blend Iris Xe / ANGLE D3D11 (terukur 2026-12-04, 4 × 64 ribu nilai — biasa,
 * pembulatan bilinear, subnormal — 0 beda): sumber fp32 DIPOTONG ke 15 bit signifikan (grid tak lebih halus dari 2^-28), jumlah EKSAK
 * dibulatkan ke terdekat 15 bit (= 1/16 ulp fp16 hasil), lalu disimpan RTZ ke fp16; luap → ±65504; Inf/NaN = penjumlahan biasa.
 * Hitungan bilangan bulat dalam satuan g = 2^(E−16), E = eksponen fp16 operand terbesar (dijepit −14): operand terbesar pasti bulat,
 * yang kecil = lantai + "sticky" (pengurangan: lantai(A − B) = A − lantai(B) − sticky). Pecahan cukup dari bit bulat: hasil naik satu
 * ulp ⇔ 5 bit teratas sisa = 11111 (pecahan ≥ 31/32); pembatalan > 1 binade hanya terjadi bila beda eksponen ≤ 1 (hasil eksak).
 * pre / up = false hanya untuk UJI kontrol negatif (rumus 6 / 5).
 */
export function blendEmuGlsl(pre = true, up = true): string {
  return /* glsl */ `
precision highp int;
float swBlendAdd( float d, float b ) {
  uint ub = floatBitsToUint( b ), ud = floatBitsToUint( d );
  if ( ( ub & 0x7f800000u ) == 0x7f800000u || ( ud & 0x7f800000u ) == 0x7f800000u ) return d + b;
  uint eb = ( ub >> 23u ) & 255u;
  uint ut = ${pre ? 'eb > 98u ? ub & ( 0xffffffffu << uint( clamp( 122 - int( eb ), 9, 23 ) ) ) : ub & 0x80000000u' : 'ub'};
  float t = uintBitsToFloat( ut );
  uint ex = max( ( ud >> 23u ) & 255u, ( ut >> 23u ) & 255u );
  if ( ex > 142u ) return d + t;
  int E = max( int( ex ) - 127, -14 );
  float sc = uintBitsToFloat( uint( 143 - E ) << 23u ), g = uintBitsToFloat( uint( E + 111 ) << 23u );
  float fd = abs( d ) * sc, ft = abs( t ) * sc;
  uint id = uint( fd ), it = uint( ft ), R;
  bool sd = ( ud >> 31u ) != 0u, st = ( ut >> 31u ) != 0u, s;
  if ( sd == st ) { R = id + it; s = sd; }
  else if ( fd >= ft ) { R = id - it - uint( ft != float( it ) ); s = sd; }
  else { R = it - id - uint( fd != float( id ) ); s = st; }
  if ( R == 0u ) return d + t;
  int k = max( E - 143 + int( floatBitsToUint( float( R ) ) >> 23u ), -14 ) - E + 6;   // bit teratas R (R < 2^18 → float eksak)
  if ( k > 0 ) {
    uint low = R & ( ( 1u << uint( k ) ) - 1u );
    R -= low;
    ${up ? 'if ( k >= 5 && ( low >> uint( k - 5 ) ) == 31u ) R += 1u << uint( k );' : ''}
  }
  float r = min( float( R ) * g, 65504.0 );
  return s ? -r : r;
}
vec4 swBlendAdd4( vec4 d, vec4 b ) {
  if ( all( equal( b, vec4( 0.0 ) ) ) ) return d + b;   // tanpa bloom: d + ±0 eksak (tanda nol IEEE, sama dengan unit blend)
  return vec4( swBlendAdd( d.x, b.x ), swBlendAdd( d.y, b.y ), swBlendAdd( d.z, b.z ), swBlendAdd( d.w, b.w ) );
}
`;
}

/** Rumus komposit bloom yang dicoba uji mandiri, urut (murah dulu). */
export const BLOOM_VARIANTS: readonly number[] = [0, 1, 4];
/** tamper uji mandiri → rumus kontrol negatif. */
export const BLOOM_TAMPER: Readonly<Record<number, number>> = { 1: 2, 2: 3, 3: 5, 4: 6 };

/** Fungsi GLSL tambahan untuk rumus komposit bloom (emulasi hanya untuk rumus ≥ 4). */
function bloomGlsl(variant: number): string {
  return variant >= 4 ? blendEmuGlsl(variant !== 6, variant !== 5) : '';
}

/** Sumber OutputShader dalam GLSL ES 3.00: OutputShader = RawShaderMaterial GLSL ES 1.00 (tanpa packHalf2x16) → kata kunci GLSL 1
 *  diganti padanan GLSL 3, ekspresi sama. grade = grading di akhir main() (ekor gabungan ULTRA); bloom = komposit bloom di awal main()
 *  (O-11, rumus `variant` — lihat bloomAddLine). Tanpa bloom = sumber ekor gabungan ULTRA sebelum O-11, persis. */
export function outputShaders(o: { grade?: boolean; bloom?: boolean; variant?: number } = {}): { vertexShader: string; fragmentShader: string } {
  const vs = must(must(must(OutputShader.vertexShader, 'attribute vec3 position;', 'in vec3 position;'),
    'attribute vec2 uv;', 'in vec2 uv;'), 'varying vec2 vUv;', 'out vec2 vUv;');
  let fs = must(OutputShader.fragmentShader, 'varying vec2 vUv;',
    'in vec2 vUv;\nlayout(location = 0) out highp vec4 pc_fragColor;\n#define gl_FragColor pc_fragColor');
  fs = must(fs, /texture2D\(/g, 'texture(');
  if (o.bloom) fs = must(fs, 'gl_FragColor = texture( tDiffuse, vUv );', bloomAddLine(o.variant ?? 0));
  const at = fs.lastIndexOf('void main()'), end = fs.lastIndexOf('}');
  if (at < 0 || end < at) throw new Error('[PostFX] struktur OutputShader berubah');
  fs = fs.slice(0, at) + F16_GLSL + (o.bloom ? 'uniform highp sampler2D tBloom;\n' + bloomGlsl(o.variant ?? 0) : '')
    + (o.grade ? GRADE_GLSL : '') + fs.slice(at, end)
    + (o.grade ? '\tgl_FragColor = swGrade( swF16( gl_FragColor ).rgb );\n' : '') + '}\n';
  return { vertexShader: vs, fragmentShader: fs };
}

/** Output + grading (ekor gabungan ULTRA). */
export function outputGradeShaders(): { vertexShader: string; fragmentShader: string } { return outputShaders({ grade: true }); }

/** OutputPass dalam GLSL ES 3.00 + grading (ekor gabungan ULTRA, tanpa FXAA) dan/atau + komposit bloom (O-11). Logika define tone
 *  mapping/ruang warna tetap milik OutputPass. bloom = sumber tekstur bloom (dibaca tiap render); bloomOverride = UJI mandiri. */
export class OutputGradePass extends OutputPass {
  bloomOverride: THREE.Texture | null = null;
  private variantNow: number;
  constructor(private readonly grade: ShaderPass | null, private readonly bloom: (() => THREE.Texture) | null = null, variant = 0) {
    super();
    this.variantNow = variant;
    const sh = outputShaders({ grade: !!grade, bloom: !!bloom, variant });
    this.material.vertexShader = sh.vertexShader;
    this.material.fragmentShader = sh.fragmentShader;
    this.material.glslVersion = THREE.GLSL3;
    if (bloom) { this.uniforms.tBloom = { value: null }; this.material.name = grade ? 'OutputGradeBloomShader' : 'OutputBloomShader'; }
    if (grade) {
      const g = grade.uniforms;
      Object.assign(this.uniforms, { uVignette: g.uVignette, uSat: g.uSat, uContrast: g.uContrast, uWarm: g.uWarm, uAspect: g.uAspect });
    }
  }

  /** Rumus komposit bloom (bloomAddLine) — diganti hanya oleh uji mandiri (program baru dikompilasi saat render berikut). */
  get variant() { return this.variantNow; }
  set variant(v: number) {
    if (!this.bloom || v === this.variantNow) return;
    this.variantNow = v;
    this.material.fragmentShader = outputShaders({ grade: !!this.grade, bloom: true, variant: v }).fragmentShader;
    this.material.needsUpdate = true;
  }

  render(r: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget, dt: number, mask: boolean) {
    if (this.bloom) this.uniforms.tBloom.value = this.bloomOverride ?? this.bloom();
    super.render(r, writeBuffer, readBuffer, dt, mask);
  }
}

/** Pola bit fp16 untuk 2^p (0 bila di bawah subnormal terkecil 2^-24). */
function pow2Half(p: number): number {
  if (p >= -14) return Math.min(30, p + 15) << 10;
  return p >= -24 ? 1 << (p + 24) : 0;
}

/** Pola bit fp16 terdekat untuk 0 ≤ x < 65504 (data uji; aturan pembulatannya tidak penting, hasilnya selalu nilai fp16 sah). */
function halfOf(x: number): number {
  if (!(x > 0)) return 0;
  if (x < 2 ** -14) return Math.min(0x3ff, Math.round(x * 2 ** 24));
  let e = Math.floor(Math.log2(x));
  if (2 ** e > x) e--; else if (2 ** (e + 1) <= x) e++;
  let m = Math.round((x / 2 ** e - 1) * 1024);
  if (m === 1024) { m = 0; e++; }
  return Math.min(0x7bff, ((e + 15) << 10) | m);
}

/**
 * Data uji komposit bloom (PostFX.bloomSelfTest; murni, diuji). scene = SEMUA pola bit fp16 kecuali NaN (→ ±Inf) di S×S RGBA.
 * near = bloom seukuran scene (dicuplik tepat di texel); per texel nilainya dipilih terhadap nilai scene di texel itu: tepat setengah
 * ulp (jumlah jatuh tepat di tengah dua nilai fp16 → aturan pembulatan seri) searah & berlawanan tanda, setengah ulp ± satu langkah,
 * acak sebesar (±2 eksponen), jauh lebih besar, jauh lebih kecil (terserap / subnormal), ±0, dan — untuk |scene| ≥ 32768 — jumlah di
 * sekitar batas luap 65504…65536. wide = bloom W×W acak (eksponen 1…29, mantisa acak, 15% negatif) yang diperbesar bilinear →
 * nilai di antara dua fp16 (pembulatan ganda). tscene / tnear / twide = pasangan kedua: nilai kecil saja (eksponen 0…4 / 0…3 / 0…3,
 * termasuk subnormal, tanda campur) — sumber bilinear dengan bit di bawah 2^-24 dan hasil di sekitar batas subnormal.
 * Pembangkit LCG tetap → data sama di semua perangkat.
 */
export function bloomTestData(S = 128, W = 32): {
  scene: Uint16Array; near: Uint16Array; wide: Uint16Array; tscene: Uint16Array; tnear: Uint16Array; twide: Uint16Array;
} {
  let seed = 0x5eed11;
  const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  const ri = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
  const n = S * S * 4, scene = new Uint16Array(n), near = new Uint16Array(n), wide = new Uint16Array(W * W * 4);
  const anyHalf = (s: number, e: number) => s | (Math.max(0, Math.min(30, e)) << 10) | ri(0, 1023);
  const sgn = () => (rnd() < 0.5 ? 0 : 0x8000);
  for (let i = 0; i < n; i++) {
    const v = i & 0xffff;
    const d = scene[i] = (v & 0x7c00) === 0x7c00 && (v & 0x3ff) !== 0 ? v & 0xfc00 : v;
    const s = d & 0x8000, o = s ^ 0x8000, mag = d & 0x7fff, e = mag >> 10;
    const half = pow2Half((e === 0 ? -14 : e - 15) - 11);
    let k = i % 9;
    if (e === 31) k = 5;                                        // ±Inf + nilai hingga
    else if (mag >= 0x7800 && (i & 2)) k = 9;                   // separuh texel besar: probe luap
    switch (k) {
      case 0: near[i] = s | half; break;
      case 1: near[i] = o | half; break;
      case 2: near[i] = s | (half + 1); break;
      case 3: near[i] = s | Math.max(0, half - 1); break;
      case 4: near[i] = o | (half + 1); break;
      case 5: near[i] = anyHalf(sgn(), (e === 31 ? 30 : e) + ri(-2, 2)); break;
      case 6: near[i] = anyHalf(sgn(), e + ri(1, 8)); break;
      case 7: near[i] = anyHalf(sgn(), e - ri(11, 25)); break;
      case 8: near[i] = i & 16 ? 0x8000 : 0; break;
      default: near[i] = s | halfOf(Math.max(0, 65520 - halfToNum(mag) + [0, -8, 8, 16, -16, 24][i % 6]));
    }
  }
  for (let i = 0; i < wide.length; i++) wide[i] = (rnd() < 0.15 ? 0x8000 : 0) | (ri(1, 29) << 10) | ri(0, 1023);
  // nilai kecil (subnormal & normal terkecil, tanda campur): grid pemotongan sumber & pembulatan di dekat batas subnormal
  const tiny = (len: number, eMax: number, neg: number) => {
    const t = new Uint16Array(len);
    for (let i = 0; i < len; i++) t[i] = (rnd() < neg ? 0x8000 : 0) | (ri(0, eMax) << 10) | ri(0, 1023);
    return t;
  };
  return { scene, near, wide, tscene: tiny(n, 4, 0.3), tnear: tiny(n, 3, 0.4), twide: tiny(W * W * 4, 3, 0.25) };
}

/** Nilai pola bit fp16 positif (tanpa tanda) — data uji. */
function halfToNum(h: number): number {
  const e = (h >> 10) & 31, m = h & 1023;
  if (e === 0) return m * 2 ** -24;
  if (e === 31) return m ? NaN : Infinity;
  return (1 + m / 1024) * 2 ** (e - 15);
}

/** samples: MSAA geometri scene + viewmodel (mahal di iGPU → hanya ULTRA); fxaa: antialias murah pengganti MSAA (HIGH). */
export interface PostOpts { samples: number; bloom: boolean; ssao: boolean; fxaa: boolean; prepass?: DepthPrepass }

/** Pass rantai, urut. resolve = salinan 1:1 tekstur resolve target MSAA → buffer non-MSAA (sebelum komposit bloom). outputBloom /
 *  tailBloom = Output (+ grading) yang menjumlah bloom sendiri (O-11; aktif bergantian dengan output / tail, lihat PostFX.syncTail). */
export type PassId = 'scene' | 'ao' | 'vm' | 'resolve' | 'bloom' | 'output' | 'outputBloom' | 'fxaa' | 'grade' | 'tail' | 'tailBloom';

export interface ChainPlan {
  /** Sampel target MSAA terpisah untuk scene + viewmodel (0 = scene digambar langsung ke buffer composer). */
  msaa: number;
  /** Sampel buffer composer (hanya rantai lama ULTRA: MSAA ping-pong). */
  bufferSamples: number;
  /** Buffer composer perlu kedalaman (scene & viewmodel digambar ke buffer composer). */
  bufferDepth: boolean;
  passes: PassId[];
}

/** Susunan rantai per opsi preset (murni, diuji). legacy = rantai ULTRA sebelum 2026-12-01 (hanya untuk uji A/B). */
export function chainPlan(o: Pick<PostOpts, 'samples' | 'bloom' | 'ssao' | 'fxaa'>, legacy = false): ChainPlan {
  const samples = Math.max(0, o.samples), msaa = legacy ? 0 : samples;
  const passes: PassId[] = ['scene'];
  if (o.ssao) passes.push('ao');
  passes.push('vm');
  if (msaa > 0 && o.bloom) passes.push('resolve');
  if (o.bloom) passes.push('bloom');
  passes.push('output');
  if (o.bloom && !legacy) passes.push('outputBloom');
  if (o.fxaa) passes.push('fxaa');
  passes.push('grade', 'tail');
  if (o.bloom && !legacy && !o.fxaa) passes.push('tailBloom');
  return { msaa, bufferSamples: msaa > 0 ? 0 : samples, bufferDepth: msaa === 0, passes };
}

/** Ukuran target kerja (bloom, GTAO): ukuran × skala dibulatkan, minimal 1 piksel (hanya saat ukuran berubah, bukan per frame). */
export function scaledSize(w: number, h: number, s: number): [number, number] {
  return [Math.max(1, Math.round(w * s)), Math.max(1, Math.round(h * s))];
}

/** Salin tekstur 1:1 per piksel: texelFetch di gl_FragCoord → nilai persis (tanpa interpolasi uv / filter tekstur). Di target MSAA
 *  semua sampel piksel menerima nilai yang sama (fragment shader sekali per piksel, segitiga layar penuh menutup semua sampel).
 *  RawShaderMaterial (GLSL ES 3.00): kunci program tidak memuat jumlah lampu scene → kuad pengisi (di scene viewmodel, dikompilasi
 *  Engine.warmup) & salinan resolve (kuad layar penuh tanpa scene) memakai SATU program → tidak ada program baru saat match mulai. */
export const FILL_VERT = 'precision highp float;\nin vec3 position;\nvoid main() { gl_Position = vec4( position.xy, 0.0, 1.0 ); }';
export const FILL_FRAG = 'precision highp float;\nprecision highp sampler2D;\nuniform sampler2D tDiffuse;\n' +
  'layout(location = 0) out highp vec4 pc_fragColor;\nvoid main() { pc_fragColor = texelFetch( tDiffuse, ivec2( gl_FragCoord.xy ), 0 ); }';
/** renderOrder kuad pengisi di scene viewmodel: digambar paling awal, sebelum semua objek viewmodel. */
export const FILL_ORDER = -1e9;

function fillMaterial(name: string): THREE.RawShaderMaterial {
  return new THREE.RawShaderMaterial({
    name, glslVersion: THREE.GLSL3, uniforms: { tDiffuse: { value: null } }, vertexShader: FILL_VERT, fragmentShader: FILL_FRAG,
    depthTest: false, depthWrite: false, blending: THREE.NoBlending,
  });
}

/** Segitiga layar penuh dalam koordinat clip (FILL_VERT mengabaikan kamera). */
function fullTriangle(): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 3, 0, -1, -1, 0, 3, -1, 0], 3));
  return g;
}

/** Viewmodel di atas gambar scene di buffer yang sama: kedalaman dibersihkan, warna tidak (HIGH & rantai lama ULTRA). */
function vmRenderPass(vmScene: THREE.Scene, vmCamera: THREE.Camera): RenderPass {
  const p = new RenderPass(vmScene, vmCamera);
  p.clear = false; p.clearDepth = true;
  return p;
}

/** Bagian GTAOPass three yang dipakai di sini (anggota "privat" ber-garis-bawah). */
interface GtaoVisibility { _visibilityCache: THREE.Object3D[]; _overrideVisibility: () => void }

/**
 * Pass normal GTAO tidak menggambar Points/Line (tidak ikut AO): three menyembunyikannya lewat scene.traverse SELURUH scene tiap
 * frame (ULTRA Lembah Lonceng: 492 node, ±0.14 ms CPU). Cukup rantai yang terlihat — Points/Line di subpohon tersembunyi memang
 * tidak dirender — jadi isi pass normal sama persis. Pemulihan tetap _restoreVisibility three (daftar _visibilityCache yang sama).
 * Struktur GTAOPass three berubah → fungsi aslinya tetap dipakai.
 */
export function lightVisibilityOverride(ao: GTAOPass, scene: THREE.Object3D) {
  const p = ao as unknown as GtaoVisibility;
  if (typeof p._overrideVisibility !== 'function' || !Array.isArray(p._visibilityCache)) return;
  const cache = p._visibilityCache;
  const walk = (o: THREE.Object3D) => {
    const ch = o.children;
    for (let i = 0; i < ch.length; i++) {
      const c = ch[i];
      if (c.visible === false) continue;
      if ((c as THREE.Points).isPoints || (c as THREE.Line).isLine || (c as { isLine2?: boolean }).isLine2) { c.visible = false; cache.push(c); }
      else walk(c);
    }
  };
  p._overrideVisibility = () => { if (scene.visible !== false) walk(scene); };
}

/**
 * Target AO & denoise GTAO satu kanal (2026-12-03, optimasi O-04 — gambar identik): GTAOShader menulis vec4(vec3(ao), 1) dan
 * denoise menulis vec4(denoised, 1) dengan r = g = b → R16F (2 B/piksel) menyimpan nilai yang SAMA dengan kanal r RGBA16F bawaan
 * (8 B/piksel): memori ¼ dan tulis/baca AO (denoise 17 sampel/piksel, campur) ¼ lebar pita. Pembaca memakai AO_RGB(t) = t.rrr =
 * vec3 yang sama dengan t.rgb dulu; alpha baca R16F = 1 = alpha yang dulu ditulis (dan nilai clear 1). Pembulatan fp16 & filter
 * bilinear urusan perangkat keras → PostFX.aoSelfTest() membandingkan kedua format pada isi yang sama; R16F hanya dipakai bila
 * identik bit per bit. Mode debug GTAOPass.output selain Default (salin target apa adanya) tidak dipakai game.
 */
export const AO_RGB_GLSL = '#if AO_R16 == 1\n#define AO_RGB(t) (t).rrr\n#else\n#define AO_RGB(t) (t).rgb\n#endif\n';

/** Sumber shader denoise & campur GTAO yang membaca AO lewat AO_RGB (define AO_R16 0 = RGBA16F asli, 1 = R16F). Melempar bila
 *  sumber three berubah (pemanggil lalu tetap memakai shader asli & RGBA16F). */
export function aoSlimSources(pdFrag: string, blendFrag: string): { pd: string; blend: string } {
  let pd = must(pdFrag, 'vec3 neighborColor = sampleTexel.rgb;', 'vec3 neighborColor = AO_RGB(sampleTexel);');
  pd = must(pd, 'vec3 center = texel.rgb;', 'vec3 center = AO_RGB(texel);');
  pd = must(pd, 'vec3 denoised = texel.rgb;', 'vec3 denoised = AO_RGB(texel);');
  const blend = must(blendFrag, 'mix(vec3(1.), texel.rgb, intensity)', 'mix(vec3(1.), AO_RGB(texel), intensity)');
  // pembacaan .rgb lain dari tDiffuse (AO) = pola three berubah → jangan dipakai setengah jadi
  if (/sampleTexel\.rgb|texel\.rgb/.test(pd) || /texel\.rgb/.test(blend)) throw new Error('[PostFX] pembacaan AO lain ditemukan');
  return { pd: AO_RGB_GLSL + pd, blend: AO_RGB_GLSL + blend };
}

/** Pindahkan "gambar saat ini" (buffer baca composer) — pass ULTRA tidak memakai tukar buffer bawaan composer. */
type Route = (image: THREE.WebGLRenderTarget) => void;

/** GTAO (ULTRA): AO dari G-buffer GTAO sendiri (skala XCFG.gfx.ssao.scale); GTAOPass apa adanya menyalin gambar (tekstur resolve
 *  `ms`) ke buffer non-MSAA lalu mengalikannya dengan AO — dulu ke buffer MSAA dengan semua sampel bernilai sama = hasil identik. */
class AoPass extends Pass {
  constructor(readonly gtao: GTAOPass, private readonly route: Route) { super(); this.needsSwap = false; }
  setSize(w: number, h: number) { this.gtao.setSize(w, h); }
  render(r: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget, dt: number, mask: boolean) {
    this.gtao.render(r, writeBuffer, readBuffer, dt, mask);
    this.route(writeBuffer);
  }
}

/** Kotak piksel target (asal kiri-bawah seperti gl.scissor). w = 0 / h = 0 = kosong. */
export interface PixRect { x: number; y: number; w: number; h: number }

type VmRenderable = THREE.Mesh & {
  isSkinnedMesh?: boolean; isInstancedMesh?: boolean; isBatchedMesh?: boolean; isPoints?: boolean; isLine?: boolean; isSprite?: boolean;
};
const OBR_BASE = THREE.Object3D.prototype.onBeforeRender;
const MAT_OBR_BASE = THREE.Material.prototype.onBeforeRender, MAT_OBC_BASE = THREE.Material.prototype.onBeforeCompile;
/** Suntikan onBeforeCompile yang TIDAK menggeser verteks (kunci program) → bentuk = atribut posisi. Skin senjata (combat/
 *  skinMaterial, kunci 'wskin1') hanya meneruskan varying (dijaga tests/postfx.test.ts). Suntikan lain → layar penuh. */
const VERTEX_SAFE_KEYS: ReadonlySet<string> = new Set(['wskin1']);
/** Material yang fragmennya pasti di dalam proyeksi segitiga geometri (tanpa shader verteks sendiri, displacement, hook render). */
function vmMatOk(m: THREE.Material): boolean {
  const x = m as THREE.Material & { isShaderMaterial?: boolean; displacementMap?: THREE.Texture | null };
  return !x.isShaderMaterial && !x.displacementMap && m.onBeforeRender === MAT_OBR_BASE
    && (m.onBeforeCompile === MAT_OBC_BASE || VERTEX_SAFE_KEYS.has(m.customProgramCacheKey()));
}
/** Kotak batas posisi per geometri, dihitung ulang bila atribut posisi diganti / versinya naik (jejak pisau: diperbarui tiap frame). */
const vmBoxes = new WeakMap<THREE.BufferGeometry, { attr: unknown; ver: number; min: THREE.Vector3; max: THREE.Vector3; empty: boolean }>();
const _pv = new THREE.Matrix4(), _mvp = new THREE.Matrix4(), _c = new THREE.Vector4();
/** Koordinat clip 8 sudut kotak (x, y, w) & jaraknya ke bidang dekat d = z + w (d ≥ 0 = di depan bidang dekat, tidak diklip GPU). */
const _cx = new Float64Array(8), _cy = new Float64Array(8), _cw = new Float64Array(8), _cd = new Float64Array(8);
/** 12 rusuk kotak: pasangan indeks sudut yang berbeda satu bit. */
const BOX_EDGES: readonly (readonly [number, number])[] = [0, 1, 2, 3, 4, 5, 6, 7].flatMap(a => [1, 2, 4].filter(b => !(a & b)).map(b => [a, a | b] as const));

function vmBoxOf(g: THREE.BufferGeometry) {
  const a = g.getAttribute('position') as THREE.BufferAttribute | THREE.InterleavedBufferAttribute | undefined;
  if (!a || a.itemSize < 3) return null;   // posisi 2 komponen: getZ membaca verteks berikutnya
  const ver = (a as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute
    ? (a as THREE.InterleavedBufferAttribute).data.version : (a as THREE.BufferAttribute).version;
  let b = vmBoxes.get(g);
  if (b && b.attr === a && b.ver === ver) return b;
  b ??= { attr: a, ver, min: new THREE.Vector3(), max: new THREE.Vector3(), empty: true };
  b.attr = a; b.ver = ver; b.empty = a.count === 0;
  b.min.set(Infinity, Infinity, Infinity); b.max.set(-Infinity, -Infinity, -Infinity);
  for (let i = 0; i < a.count; i++) {
    const x = a.getX(i), y = a.getY(i), z = a.getZ(i);
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return null;   // NaN/Inf: tidak bisa dibatasi
    if (x < b.min.x) b.min.x = x; if (x > b.max.x) b.max.x = x;
    if (y < b.min.y) b.min.y = y; if (y > b.max.y) b.max.y = y;
    if (z < b.min.z) b.min.z = z; if (z > b.max.z) b.max.z = z;
  }
  vmBoxes.set(g, b);
  return b;
}

/**
 * Kotak layar (piksel target W×H) yang memuat SEMUA fragmen scene viewmodel (optimasi O-06, 2026-12-04). Per mesh terlihat: kotak
 * batas geometrinya dipotong bidang dekat kamera di ruang clip (d = z + w ≥ 0 — bidang yang sama yang dipakai GPU untuk mengklip
 * segitiga; d linear sepanjang rusuk) → titik sudut di depan bidang + titik potong rusuk dengan bidang (semuanya w ≥ near > 0) =
 * titik sudut polihedron cembung yang memuat SEMUA bagian mesh yang bisa tergambar; proyeksi perspektifnya = selimut cembung
 * proyeksi titik-titik itu. Dilebarkan `margin` piksel (sampel MSAA & aturan rasterisasi ±0.5 px; selisih float CPU vs GPU jauh di
 * bawahnya). Lengan bawah yang memanjang ke belakang kamera (pisau, granat) tetap terbatasi dengan benar.
 * null = tidak bisa dibatasi dengan aman → jalur layar penuh: posisi bukan angka, objek yang bentuknya tidak dari atribut posisi biasa
 * (skinning, instancing, batching, morph, points/line/sprite, LOD yang memilih anak saat render) atau yang mengubah diri saat digambar
 * (onBeforeRender objek / material / scene), material dengan shader verteks sendiri / displacement / suntikan verteks yang tidak
 * dikenal (vmMatOk), latar / material override scene, proyeksi tak wajar. w = 0 = tidak ada yang tergambar. Subpohon tersembunyi
 * dilewati (three juga tidak menggambarnya); objek di luar layer kamera tetap dihitung (lebih lebar = aman). Matriks dunia: seperti
 * awal renderer.render (scene.updateMatrixWorld bila matrixWorldAutoUpdate; Engine.render mematikannya setelah menghitung sendiri).
 * Tanpa alokasi per frame.
 */
export function vmScreenRect(scene: THREE.Scene, cam: THREE.Camera, W: number, H: number, skip: THREE.Object3D | null,
  out: PixRect, margin = 2): PixRect | null {
  if (scene.background !== null || scene.overrideMaterial !== null || scene.onBeforeRender !== OBR_BASE) return null;
  // matriks seperti awal renderer.render (dihitung ulang di sana dengan rumus yang sama → hasil sama, hanya lebih awal)
  if (scene.matrixWorldAutoUpdate === true) scene.updateMatrixWorld();
  if (cam.parent === null && cam.matrixWorldAutoUpdate === true) cam.updateMatrixWorld();
  _pv.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, ok = true;
  const add = (x: number, y: number, w: number) => {
    if (!(w > 1e-9)) { ok = false; return; }
    const px = (x / w * 0.5 + 0.5) * W, py = (y / w * 0.5 + 0.5) * H;
    if (!Number.isFinite(px) || !Number.isFinite(py)) { ok = false; return; }
    if (px < x0) x0 = px; if (px > x1) x1 = px;
    if (py < y0) y0 = py; if (py > y1) y1 = py;
  };
  const visit = (o: THREE.Object3D) => {
    if (!ok || o.visible === false) return;
    if (o !== skip) {
      const m = o as VmRenderable;
      if ((o as THREE.LOD).isLOD) { ok = false; return; }
      if (m.isMesh || m.isPoints || m.isLine || m.isSprite) {
        const g = m.geometry as THREE.BufferGeometry | undefined, mat = m.material;
        if (!m.isMesh || m.isSkinnedMesh || m.isInstancedMesh || m.isBatchedMesh || m.onBeforeRender !== OBR_BASE || !g
          || Object.keys(g.morphAttributes).length > 0) { ok = false; return; }
        if (Array.isArray(mat)) { for (let i = 0; i < mat.length; i++) if (!vmMatOk(mat[i])) { ok = false; return; } }
        else if (!vmMatOk(mat)) { ok = false; return; }
        const b = vmBoxOf(g);
        if (!b) { ok = false; return; }
        if (!b.empty) {
          _mvp.multiplyMatrices(_pv, m.matrixWorld);
          for (let k = 0; k < 8; k++) {
            _c.set(k & 1 ? b.max.x : b.min.x, k & 2 ? b.max.y : b.min.y, k & 4 ? b.max.z : b.min.z, 1).applyMatrix4(_mvp);
            _cx[k] = _c.x; _cy[k] = _c.y; _cw[k] = _c.w; _cd[k] = _c.z + _c.w;
            if (!Number.isFinite(_cd[k])) { ok = false; return; }
            if (_cd[k] >= 0) add(_c.x, _c.y, _c.w);
          }
          for (const [a, e] of BOX_EDGES) {
            const da = _cd[a], de = _cd[e];
            if ((da >= 0) === (de >= 0)) continue;
            const t = da / (da - de);   // titik potong rusuk dengan bidang dekat (d = 0)
            add(_cx[a] + (_cx[e] - _cx[a]) * t, _cy[a] + (_cy[e] - _cy[a]) * t, _cw[a] + (_cw[e] - _cw[a]) * t);
          }
          if (!ok) return;
        }
      }
    }
    const ch = o.children;
    for (let i = 0; i < ch.length; i++) visit(ch[i]);
  };
  visit(scene);
  if (!ok) return null;
  if (x1 < x0) { out.x = out.y = out.w = out.h = 0; return out; }
  const ax = Math.max(0, Math.floor(x0) - margin), ay = Math.max(0, Math.floor(y0) - margin);
  const bx = Math.min(W, Math.ceil(x1) + margin), by = Math.min(H, Math.ceil(y1) + margin);
  out.x = ax; out.y = ay; out.w = Math.max(0, bx - ax); out.h = Math.max(0, by - ay);
  if (out.w === 0 || out.h === 0) out.x = out.y = out.w = out.h = 0;   // seluruhnya di luar layar
  return out;
}

/** Viewmodel ULTRA → target MSAA `ms`. AO aktif: gambar ada di buffer non-MSAA → kuad pengisi menyalinnya ke semua sampel `ms`
 *  lebih dulu, DI DALAM render scene viewmodel yang sama (renderOrder paling awal, tanpa uji/tulis kedalaman) → satu resolve saja.
 *  AO mati: gambar scene sudah di `ms` → viewmodel langsung digambar di atasnya (seperti RenderPass viewmodel rantai lama).
 *  Berkotak (O-06, setelah PostFX.vmSelfTest lolos): isi pengisi, gambar viewmodel & resolve hanya di dalam kotak layar viewmodel
 *  (vmScreenRect, scissor target), lalu AO aktif: kotak itu disalin balik ke buffer gambar AO (di luar kotak gambar AO tidak disentuh =
 *  hasil resolve rantai lama untuk piksel yang keempat sampelnya sama — dibuktikan uji mandiri) dan ResolveCopyPass lewat. */
class VmPass extends Pass {
  readonly fill: THREE.Mesh;
  private readonly fillMat = fillMaterial('PostFXMsaaFill');
  /** Salin kotak hasil resolve → buffer gambar AO (program sama dengan pengisi). */
  private readonly backMat = fillMaterial('PostFXRectCopy');
  private readonly back = new FullScreenQuad(this.backMat);
  /** Jalur berkotak boleh dipakai (PostFX.vmSelfTest lolos) & tidak dipaksa layar penuh (uji A/B / bloom exact). */
  rectOk = false;
  full = false;
  /** Pelebaran kotak (piksel). UJI kontrol negatif: negatif = kotak memotong viewmodel → gambar harus berubah. */
  margin = 2;
  readonly rect: PixRect = { x: 0, y: 0, w: 0, h: 0 };
  /** Frame per jalur sejak halaman dimuat (diagnosa / uji): kotak, layar penuh, kosong (tidak ada yang tergambar). */
  readonly stats = { rect: 0, full: 0, empty: 0 };

  constructor(private readonly vmScene: THREE.Scene, private readonly vmCamera: THREE.Camera,
    private readonly ms: THREE.WebGLRenderTarget, private readonly route: Route) {
    super();
    this.needsSwap = false;
    const f = this.fill = new THREE.Mesh(fullTriangle(), this.fillMat);
    f.name = 'postfx-msaa-fill'; f.frustumCulled = false; f.renderOrder = FILL_ORDER; f.visible = false; f.matrixAutoUpdate = false;
    vmScene.add(f);   // ikut warmup (Engine.compile scene viewmodel) → program siap sebelum match
  }

  render(r: THREE.WebGLRenderer, _writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget) {
    const ms = this.ms, copy = readBuffer !== ms;
    // vmScreenRect memakai bidang dekat clip z = −w (proyeksi WebGL biasa) & kamera viewmodel apa adanya; kedalaman terbalik /
    // logaritmik / XR (kamera diganti) → layar penuh
    const rx = r as { capabilities?: { reversedDepthBuffer?: boolean; logarithmicDepthBuffer?: boolean }; xr?: { isPresenting?: boolean } };
    const plain = !rx.capabilities?.reversedDepthBuffer && !rx.capabilities?.logarithmicDepthBuffer && !rx.xr?.isPresenting;
    const R = this.rectOk && !this.full && plain
      ? vmScreenRect(this.vmScene, this.vmCamera, ms.width, ms.height, this.fill, this.rect, this.margin) : null;
    if (R && R.w === 0) {           // tidak ada fragmen viewmodel: gambar tetap di tempatnya (AO: buffer non-MSAA, tanpa AO: `ms`)
      this.stats.empty++;
      this.route(readBuffer);
      return;
    }
    if (copy) this.fillMat.uniforms.tDiffuse.value = readBuffer.texture;
    this.fill.visible = copy;
    const ac = r.autoClear;
    r.autoClear = false;
    if (R) { ms.scissor.set(R.x, R.y, R.w, R.h); ms.scissorTest = true; this.stats.rect++; } else this.stats.full++;
    try {
      r.setRenderTarget(ms);
      r.clearDepth();
      r.render(this.vmScene, this.vmCamera);   // resolve di akhir render ikut scissor (di luar kotak tidak dipakai lagi)
      if (R && copy) {
        this.backMat.uniforms.tDiffuse.value = ms.texture;
        readBuffer.scissor.copy(ms.scissor); readBuffer.scissorTest = true;
        r.setRenderTarget(readBuffer);
        this.back.render(r);
      }
    } finally {
      r.autoClear = ac;
      this.fill.visible = false;
      if (R) { ms.scissorTest = false; readBuffer.scissorTest = false; r.setRenderTarget(readBuffer); }   // keadaan scissor GL dipulihkan
    }
    this.route(R && copy ? readBuffer : ms);
  }
}

/** ULTRA: gambar setelah viewmodel ada di tekstur resolve `ms` (menulis ke `ms` selalu lewat sampel MSAA) → disalin 1:1 ke buffer
 *  non-MSAA agar komposit bloom aditif tidak menulis 4 sampel lalu me-resolve lagi. exact (uji A/B) = dilewati: bloom dikomposit ke
 *  `ms` per sampel lalu di-resolve, persis rantai lama. */
class ResolveCopyPass extends Pass {
  exact = false;
  /** Komposit bloom di Output (O-11): tidak ada yang menulis ke gambar sesudah ini → bloom & Output membaca tekstur resolve `ms`
   *  langsung (nilai sama dengan salinannya), salinan layar penuh dilewati. */
  skip = false;
  private readonly mat = fillMaterial('PostFXResolveCopy');
  private readonly quad = new FullScreenQuad(this.mat);

  constructor(private readonly ms: THREE.WebGLRenderTarget, private readonly route: Route) { super(); this.needsSwap = false; }

  render(r: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget) {
    if (this.exact || this.skip || readBuffer !== this.ms) return;
    this.mat.uniforms.tDiffuse.value = readBuffer.texture;
    r.setRenderTarget(writeBuffer);
    this.quad.render(r);
    this.route(writeBuffer);
  }
}

export class PostFX {
  private readonly main: EffectComposer;
  /** Rantai ULTRA lama (uji A/B; dibangun saat pertama diminta). */
  private legacy: EffectComposer | null = null;
  private legacyOn = false;
  /** ULTRA: satu-satunya target MSAA (scene + viewmodel); null = tanpa MSAA (HIGH). */
  private readonly ms: THREE.WebGLRenderTarget | null = null;
  private readonly scenePass: RenderPass;
  private readonly vm: Pass;
  private legacyVm: RenderPass | null = null;
  private readonly resolveCopy: ResolveCopyPass | null = null;
  private readonly bloom: UnrealBloomPass | null = null;
  private readonly gtao: GTAOPass | null = null;
  private readonly aoPass: AoPass | null = null;
  /** Skala resolusi kerja GTAO (XCFG.gfx.ssao.scale; 1 = uji testAoFull) & ukuran penuh terakhir yang diminta composer. */
  private aoScale: number = AO.scale;
  private aoW = 1;
  private aoH = 1;
  private readonly grade: ShaderPass;
  private readonly fxaa: ShaderPass | null = null;
  private readonly output: OutputPass;
  /** Ekor gabungan (HIGH: FXAA+grading, ULTRA: Output+grading) — aktif hanya setelah selfTest lolos. */
  private readonly tail: Pass;
  private readonly tailAdded: boolean;
  private mergedOn = false;
  /** Komposit bloom di Output (O-11): Output + bloom (HIGH, ULTRA tanpa ekor gabungan) & Output + bloom + grading (ULTRA ekor
   *  gabungan). null = tidak tersedia (tanpa bloom / struktur three berubah). */
  private readonly outputBloom: OutputGradePass | null = null;
  private readonly tailBloom: OutputGradePass | null = null;
  /** Hasil bloomSelfTest: null = belum diuji, true = identik (blend aditif dilewati, Output menjumlah), false = blend asli. */
  bloomMergeOk: boolean | null = null;
  /** Rumus komposit yang lolos uji di perangkat ini (bloomAddLine). */
  bloomVariant = 0;
  private bloomOn = false;
  /** Blend aditif UnrealBloomPass sedang dilewati (dibaca bungkus FullScreenQuad internalnya). */
  private blendSkip = false;
  /** Selama selfTest ekor gabungan: rantai bloom asli. */
  private bloomHold = false;
  /** UJI A/B: paksa blend bloom asli walau bloomSelfTest lolos. */
  private bloomBlendTest = false;
  /** Hasil selfTest: null = belum diuji, true = identik (gabungan dipakai), false = beda (jalur terpisah). */
  mergedOk: boolean | null = null;
  /** Hasil aoSelfTest (target AO & denoise GTAO R16F): null = belum diuji, true = identik (R16F dipakai), false = RGBA16F asli. */
  aoSlimOk: boolean | null = null;
  private aoSlimOn = false;
  /** UJI A/B: paksa target AO RGBA16F asli walau aoSelfTest lolos. */
  private aoLegacy = false;
  /** Hasil vmSelfTest (viewmodel ULTRA berkotak, O-06): null = belum diuji, true = identik (dipakai), false = layar penuh / tanpa MSAA. */
  vmRectOk: boolean | null = null;
  /** UJI A/B: paksa viewmodel layar penuh walau vmSelfTest lolos. */
  private vmFullTest = false;
  private size = new THREE.Vector2();

  constructor(private renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, private readonly vmScene: THREE.Scene,
    private readonly vmCamera: THREE.Camera, private readonly opts: PostOpts) {
    renderer.getDrawingBufferSize(this.size);
    const w = Math.max(1, this.size.x), h = Math.max(1, this.size.y);
    const plan = chainPlan(opts), route: Route = (image) => this.route(image);
    if (plan.msaa > 0) {
      // kedalaman MSAA tidak dibaca siapa pun → tidak di-resolve (di ANGLE/D3D11 resolve kedalaman = blit lewat shader, mahal)
      this.ms = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: plan.msaa, resolveDepthBuffer: false });
      this.ms.texture.name = 'PostFX.msaa';
    }
    this.scenePass = new RenderPass(scene, camera);
    if (opts.ssao) {
      const ao = this.gtao = new GTAOPass(scene, camera, w, h);
      ao.blendIntensity = AO.blend;
      lightVisibilityOverride(ao, scene);
      // pembaca AO lewat AO_RGB (define AO_R16 0 = asli) — format R16F baru dipasang bila aoSelfTest lolos di perangkat ini
      try {
        const src = aoSlimSources(ao.pdMaterial.fragmentShader, ao.blendMaterial.fragmentShader);
        ao.pdMaterial.fragmentShader = src.pd; ao.blendMaterial.fragmentShader = src.blend;
        ao.pdMaterial.defines.AO_R16 = 0; ao.blendMaterial.defines.AO_R16 = 0;
      } catch (err) { console.info('[PostFX] target AO satu kanal tidak tersedia', err); this.aoSlimOk = false; }
      // proksi depth prepass tidak ikut pass normal/kedalaman GTAO (material override: hanya kerja tambahan, hasil sama)
      const pp = opts.prepass;
      if (pp) {
        const aoRender = ao.render.bind(ao);
        ao.render = (...a: Parameters<GTAOPass['render']>) => { pp.setVisible(false); try { aoRender(...a); } finally { pp.setVisible(true); } };
      }
      // resolusi kerja GTAO (G-buffer, AO, denoise) = ukuran buffer × aoScale; campuran ke gambar tetap resolusi penuh (bilinear)
      const gs = ao.setSize.bind(ao);
      ao.setSize = (gw: number, gh: number) => { this.aoW = gw; this.aoH = gh; const [sw, sh] = scaledSize(gw, gh, this.aoScale); gs(sw, sh); };
      if (this.ms) this.aoPass = new AoPass(ao, route);
    }
    this.vm = this.ms ? new VmPass(vmScene, vmCamera, this.ms, route) : vmRenderPass(vmScene, vmCamera);
    if (!this.ms) this.vmRectOk = false;
    if (opts.bloom) {
      this.bloom = new UnrealBloomPass(new THREE.Vector2(w, h), BL.strength, BL.radius, BL.threshold);
      // mip bloom mulai dari ¼ resolusi (bawaan ½) — pendar tetap lembut, biaya ±4× lebih kecil
      const bs = this.bloom.setSize.bind(this.bloom);
      this.bloom.setSize = (bw: number, bh: number) => { const [sw, sh] = scaledSize(bw, bh, 0.5); bs(sw, sh); };
      if (this.ms) this.resolveCopy = new ResolveCopyPass(this.ms, route);
    }
    this.output = new OutputPass();
    if (opts.fxaa) this.fxaa = new ShaderPass(FXAAShader);
    this.grade = new ShaderPass(GradeShader);
    let tail: Pass | null = null;
    try { tail = this.fxaa ? new ShaderPass(fxaaGradeMaterial(this.fxaa, this.grade)) : new OutputGradePass(this.grade); }
    catch (err) { console.info('[PostFX] ekor gabungan tidak tersedia', err); this.mergedOk = false; }
    this.tail = tail ?? new ShaderPass(GradeShader);
    this.tail.enabled = false;
    this.tailAdded = tail !== null;
    if (this.bloom) {
      const passes = this.bloomPasses(this.bloom, this.tailAdded);
      if (passes) { this.outputBloom = passes.out; this.tailBloom = passes.tail; } else this.bloomMergeOk = false;
    }
    this.main = this.buildComposer(plan, w, h, false);
    this.fxaa?.uniforms.resolution.value.set(1 / w, 1 / h);
    // vignette bundar di layar sejak frame pertama: dulu uAspect = 1 sampai drawing buffer pertama kali berubah ukuran (resize()) →
    // vignette elips selama skala resolusi tetap & jendela tidak diubah, bulat setelah perubahan skala otomatis pertama
    this.grade.uniforms.uAspect.value = w / h;
  }

  /** Composer rantai aktif (bufernya dipakai Engine.warmup sebagai target kompilasi HDR). */
  get composer(): EffectComposer { return this.legacyOn && this.legacy ? this.legacy : this.main; }

  private buildComposer(plan: ChainPlan, w: number, h: number, legacy: boolean): EffectComposer {
    const rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: plan.bufferSamples, depthBuffer: plan.bufferDepth });
    const c = new EffectComposer(this.renderer, rt);
    c.setPixelRatio(1);
    for (const id of plan.passes) {
      const p = this.passOf(id, legacy);
      if (p) c.addPass(p);
    }
    c.setSize(w, h);
    return c;
  }

  private passOf(id: PassId, legacy: boolean): Pass | null {
    switch (id) {
      case 'scene': return this.scenePass;
      case 'ao': return !legacy && this.aoPass ? this.aoPass : this.gtao;
      case 'vm': return legacy ? (this.legacyVm ??= vmRenderPass(this.vmScene, this.vmCamera)) : this.vm;
      case 'resolve': return legacy ? null : this.resolveCopy;
      case 'bloom': return this.bloom;
      case 'output': return this.output;
      case 'outputBloom': return legacy ? null : this.outputBloom;
      case 'fxaa': return this.fxaa;
      case 'grade': return this.grade;
      case 'tail': return this.tailAdded ? this.tail : null;
      case 'tailBloom': return legacy ? null : this.tailBloom;
      default: return null;
    }
  }

  /** Pass komposit bloom di Output (O-11) + bungkus FullScreenQuad internal UnrealBloomPass agar blend aditifnya (langkah terakhir
   *  render bloom) bisa dilewati tanpa render apa pun (tanpa bind/resolve target). null = struktur three berubah → blend asli. */
  private bloomPasses(b: UnrealBloomPass, tailAdded: boolean): { out: OutputGradePass; tail: OutputGradePass | null } | null {
    const q = (b as unknown as { _fsQuad?: FullScreenQuad })._fsQuad;
    if (!q || typeof q.render !== 'function' || !b.blendMaterial || !b.renderTargetsHorizontal?.[0]) return null;
    try {
      const tex = () => b.renderTargetsHorizontal[0].texture;
      const out = new OutputGradePass(null, tex);
      const tail = !this.fxaa && tailAdded ? new OutputGradePass(this.grade, tex) : null;
      out.enabled = false;
      if (tail) tail.enabled = false;
      const qr = q.render.bind(q);
      q.render = (rr: THREE.WebGLRenderer) => { if (this.blendSkip && q.material === b.blendMaterial) return; qr(rr); };
      return { out, tail };
    } catch (err) {
      console.info('[PostFX] komposit bloom di Output tidak tersedia', err);
      return null;
    }
  }

  /** ULTRA: buffer baca composer = tempat gambar saat ini (`ms` atau buffer non-MSAA); buffer tulis = buffer non-MSAA yang bebas. */
  private route(image: THREE.WebGLRenderTarget) {
    const c = this.main;
    c.readBuffer = image;
    c.writeBuffer = image === c.renderTarget1 ? c.renderTarget2 : c.renderTarget1;
  }

  /** Awal frame rantai ULTRA: pass scene (RenderPass) menggambar ke buffer baca = `ms`. */
  private beginFrame() { if (this.ms && !this.legacyOn) this.route(this.ms); }

  private setViewmodel(on: boolean) {
    this.vm.enabled = on;
    if (this.legacyVm) this.legacyVm.enabled = on;
  }

  /** Pakai ekor gabungan (true) atau pass terpisah asli (false). Gabungan hanya bila selfTest sudah lolos di perangkat ini. */
  get merged() { return this.mergedOn; }
  set merged(on: boolean) {
    this.mergedOn = on && this.mergedOk === true;
    this.syncTail();
  }

  /** Pass ekor yang aktif: ekor gabungan (merged) × komposit bloom di Output (O-11 — hanya bila bloomSelfTest lolos, bloom aktif,
   *  bukan rantai lama / bloom exact / saklar uji). Satu-satunya tempat yang mengatur enabled pass ekor. */
  private syncTail() {
    const m = this.mergedOn, ultraTail = m && !this.fxaa;
    const bp = ultraTail ? this.tailBloom : this.outputBloom, b = this.bloom;
    const bm = !!bp && !!b && b.enabled && this.bloomMergeOk === true && !this.bloomBlendTest && !this.bloomHold && !this.legacyOn
      && !(this.resolveCopy?.exact ?? false);
    this.bloomOn = bm;
    this.blendSkip = bm;
    if (this.resolveCopy) this.resolveCopy.skip = bm;
    this.output.enabled = !ultraTail && !bm;
    if (this.outputBloom) this.outputBloom.enabled = !ultraTail && bm;
    if (this.fxaa) this.fxaa.enabled = !m;
    this.grade.enabled = !m;
    this.tail.enabled = m && !(ultraTail && bm);
    if (this.tailBloom) this.tailBloom.enabled = ultraTail && bm;
  }

  /**
   * Bandingkan ekor terpisah vs gabungan pada isi yang SAMA: semua pass sebelum ekor dirender sekali ke buffer, lalu kedua ekor
   * dijalankan dari buffer itu ke kanvas dan dibaca balik. Identik → gabungan dipakai seterusnya. Sekali (saat memuat map).
   */
  selfTest(showViewmodel: boolean): boolean {
    if (this.mergedOk === false) return false;
    const r = this.renderer, gl = r.getContext(), comp = this.composer;
    const cc = r.getClearColor(new THREE.Color()), ca = r.getClearAlpha();
    // kanvas diisi warna penanda dulu: ekor yang gagal menggambar (mis. shader gagal kompilasi) pasti terdeteksi beda
    const mark = () => { r.setRenderTarget(null); r.setClearColor(0xff00ff, 1); r.clear(true, false, false); };
    const first = (this.fxaa ?? this.output) as Pass, tail = this.tail;
    this.bloomHold = true;                            // rantai bloom asli (blend aditif, Output biasa) selama uji ekor
    this.syncTail();
    const saved = comp.passes.map(p => p.enabled), rts = comp.renderToScreen;
    let ok = false;
    try {
      for (const p of [first, this.grade, tail]) p.enabled = false;
      this.setViewmodel(showViewmodel);
      comp.renderToScreen = false;
      this.beginFrame();
      comp.render();                                  // pass sebelum ekor → comp.readBuffer (selalu buffer tanpa MSAA tujuan tulis)
      const rb = comp.readBuffer, wb = comp.writeBuffer;
      const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight, n = w * h * 4;
      const a = new Uint8Array(n), b = new Uint8Array(n);
      first.renderToScreen = false; first.render(r, wb, rb, 0, false);
      mark();
      this.grade.renderToScreen = true; this.grade.render(r, rb, wb, 0, false);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, a);
      mark();
      tail.renderToScreen = true; tail.render(r, wb, rb, 0, false);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, b);
      let diff = 0;
      for (let i = 0; i < n; i++) if (a[i] !== b[i]) diff++;
      ok = diff === 0 && n > 0;
      if (!ok) console.info(`[PostFX] ekor gabungan beda ${diff} byte di perangkat ini → pass terpisah dipakai`);
    } catch (err) {
      console.info('[PostFX] uji ekor gabungan gagal → pass terpisah dipakai', err);
      ok = false;
    } finally {
      comp.passes.forEach((p, i) => { p.enabled = saved[i]; });
      comp.renderToScreen = rts;
      r.setRenderTarget(null);
      r.setClearColor(cc, ca);
      this.bloomHold = false;
    }
    this.mergedOk = ok;
    this.merged = ok;                                 // → syncTail (bloom di Output kembali bila sudah lolos)
    return ok;
  }

  /** Pasang target AO & denoise GTAO R16F (true) atau RGBA16F asli (false): format tekstur diganti lalu target dilepas → three
   *  membuatnya ulang saat pass AO berikut menggambar ke sana; define AO_R16 = program pembaca yang cocok. */
  private setAoSlim(on: boolean) {
    const g = this.gtao;
    if (!g || this.aoSlimOn === on) return;
    this.aoSlimOn = on;
    for (const t of [g.gtaoRenderTarget, g.pdRenderTarget]) { t.texture.format = on ? THREE.RedFormat : THREE.RGBAFormat; t.dispose(); }
    for (const m of [g.pdMaterial, g.blendMaterial]) { m.defines.AO_R16 = on ? 1 : 0; m.needsUpdate = true; }
  }

  /**
   * Target AO R16F identik dengan RGBA16F di perangkat ini? Pass AO (normal, GTAO, denoise, campur) dijalankan dua kali pada frame
   * yang sama dari masukan putih 1×1 (keluaran = faktor AO murni, paling peka) ke dua buffer composer — RGBA16F asli lalu R16F — dan
   * kedua hasil (fp16 penuh) dibandingkan bit per bit. Identik → R16F dipakai seterusnya. Sekali (saat memuat map, Engine.verifyPost);
   * kompilasi kedua varian program terjadi di sini, bukan di tengah match.
   */
  aoSelfTest(): boolean {
    const g = this.gtao;
    if (!g || this.aoSlimOk !== null) return this.aoSlimOk === true;
    const r = this.renderer, comp = this.main, A = comp.renderTarget1, B = comp.renderTarget2;
    const cc = r.getClearColor(new THREE.Color()), ca = r.getClearAlpha(), prev = r.getRenderTarget();
    const white = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
    let ok = false;
    try {
      r.setRenderTarget(white); r.setClearColor(0xffffff, 1); r.clear(true, false, false);
      this.setAoSlim(false);
      g.render(r, A, white, 0, false);
      this.setAoSlim(true);
      r.initRenderTarget(g.gtaoRenderTarget); r.initRenderTarget(g.pdRenderTarget);
      if (rtComplete(r, g.gtaoRenderTarget) && rtComplete(r, g.pdRenderTarget)) {
        g.render(r, B, white, 0, false);
        ok = sameFloatPixels(r, A, B);
      }
      if (!ok) console.info('[PostFX] target AO R16F beda / tidak didukung di perangkat ini → RGBA16F dipakai');
    } catch (err) {
      console.info('[PostFX] uji target AO gagal → RGBA16F dipakai', err);
      ok = false;
    } finally {
      white.dispose();
      r.setRenderTarget(prev);
      r.setClearColor(cc, ca);
    }
    this.aoSlimOk = ok;
    this.setAoSlim(ok && !this.aoLegacy);
    return ok;
  }

  /** Mode VmPass dari hasil uji mandiri & saklar uji (bloom exact = rantai lama bit per bit → viewmodel layar penuh juga). */
  private syncVm() {
    if (!(this.vm instanceof VmPass)) return;
    this.vm.rectOk = this.vmRectOk === true;
    this.vm.full = this.vmFullTest || (this.resolveCopy?.exact ?? false);
  }

  /**
   * Viewmodel ULTRA berkotak (O-06) identik dengan layar penuh di perangkat ini? Jalur berkotak bergantung pada dua sifat resolve MSAA:
   *  (1) piksel yang SEMUA sampelnya bernilai sama di-resolve ke nilai itu persis — rantai lama me-resolve seluruh layar setelah kuad
   *      pengisi menyalin gambar AO ke semua sampel, jalur berkotak membiarkan gambar AO di luar kotak. Diuji untuk SEMUA pola bit fp16
   *      kecuali NaN (128×128 RGBA = 65 536 nilai): pengisi → target MSAA (format & sampel = `ms`) → resolve → salinan, dibandingkan
   *      dengan salinan langsung pola yang sama (konversi keluaran shader sama dengan yang dialami gambar AO).
   *  (2) resolve ber-scissor = resolve penuh di dalam kotak & isi di luar kotak tidak berubah — 160 segitiga acak berwarna HDR (banyak
   *      piksel tepi dengan sampel berbeda), lalu 4 kotak berbeda: kotak dibersihkan & digambar ulang dengan scissor, di-resolve,
   *      dibandingkan seluruhnya dengan hasil resolve penuh.
   * Lolos → jalur berkotak dipakai seterusnya. Sekali (saat memuat map, Engine.verifyPost). tamper (uji kontrol negatif, harus gagal):
   * 1 = salinan pola diubah satu texel, 2 = segitiga render ber-scissor digeser sedikit.
   */
  vmSelfTest(tamper = 0): boolean {
    const ms = this.ms;
    if (!ms || (this.vmRectOk !== null && tamper === 0)) return this.vmRectOk === true;
    const r = this.renderer, S = 128;
    const cc = r.getClearColor(new THREE.Color()), ca = r.getClearAlpha(), prev = r.getRenderTarget(), ac = r.autoClear;
    const half = (o: THREE.RenderTargetOptions = {}) => new THREE.WebGLRenderTarget(S, S, { type: THREE.HalfFloatType, depthBuffer: false, ...o });
    const T = half({ samples: ms.samples, depthBuffer: true, resolveDepthBuffer: false }), Q = half(), X = half(), Y = half();
    const bits = new Uint16Array(S * S * 4);
    for (let i = 0; i < bits.length; i++) bits[i] = (i & 0x7c00) === 0x7c00 && (i & 0x3ff) !== 0 ? i & 0xfc00 : i;   // NaN → ±Inf
    const texOf = (b: Uint16Array) => {
      const t = new THREE.DataTexture(b, S, S, THREE.RGBAFormat, THREE.HalfFloatType);
      t.minFilter = t.magFilter = THREE.NearestFilter; t.generateMipmaps = false; t.needsUpdate = true;
      return t;
    };
    const pat = texOf(bits);
    // kontrol negatif 1: jalur MSAA menerima pola yang beda satu bit di satu texel (= resolve yang mengubah satu nilai)
    const patMs = tamper === 1 ? texOf(bits.map((v, i) => (i === 4321 ? v ^ 1 : v))) : pat;
    const cmat = fillMaterial('PostFXSelfCopy'), quad = new FullScreenQuad(cmat);
    const copyTo = (src: THREE.Texture, dst: THREE.WebGLRenderTarget) => { cmat.uniforms.tDiffuse.value = src; r.setRenderTarget(dst); quad.render(r); };
    // segitiga acak (LCG tetap): warna HDR per segitiga 0…6 termasuk nilai kecil, tanpa uji kedalaman, tanpa blending (yang terakhir menang)
    let seed = 0x2f6b1d;
    const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
    const N = 160, pos = new Float32Array(N * 9), col = new Float32Array(N * 12);
    for (let t = 0; t < N; t++) {
      const cx = rnd() * 2.4 - 1.2, cy = rnd() * 2.4 - 1.2, s = 0.05 + rnd() * 0.5;
      const c = [rnd() * rnd() * 6, rnd() * 6, rnd() * 0.02, 1];
      for (let v = 0; v < 3; v++) {
        pos.set([cx + (rnd() - 0.5) * s * 2, cy + (rnd() - 0.5) * s * 2, 0], t * 9 + v * 3);
        col.set(c, t * 12 + v * 4);
      }
    }
    const tg = new THREE.BufferGeometry();
    tg.setAttribute('position', new THREE.BufferAttribute(pos, 3)); tg.setAttribute('color', new THREE.BufferAttribute(col, 4));
    const tmat = new THREE.RawShaderMaterial({
      name: 'PostFXSelfTris', glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, blending: THREE.NoBlending,
      uniforms: { uOff: { value: 0 } },
      vertexShader: 'precision highp float;\nin vec3 position;\nin vec4 color;\nuniform float uOff;\nout vec4 vC;\n' +
        'void main() { vC = color; gl_Position = vec4( position.x + uOff, position.y, 0.0, 1.0 ); }',
      fragmentShader: 'precision highp float;\nin vec4 vC;\nlayout(location = 0) out highp vec4 pc_fragColor;\nvoid main() { pc_fragColor = vC; }',
    });
    const tris = new THREE.Mesh(tg, tmat); tris.frustumCulled = false;
    const ts = new THREE.Scene(); ts.add(tris);
    const tcam = new THREE.Camera();
    let ok = false;
    try {
      r.autoClear = false;
      r.setClearColor(0x000000, 0);
      // (1) resolve(semua sampel = v) = v
      copyTo(pat, Q);
      copyTo(patMs, T);                                 // render ke target MSAA → three me-resolve di akhir render
      copyTo(T.texture, X);
      for (const t of [T, Q, X, Y]) r.initRenderTarget(t);
      ok = [T, Q, X, Y].every(t => rtComplete(r, t)) && sameFloatPixels(r, X, Q);
      // (2) resolve ber-scissor = resolve penuh di dalam kotak, luar kotak tidak berubah
      if (ok) {
        r.setRenderTarget(T); r.clear(true, false, false); r.render(ts, tcam);
        copyTo(T.texture, X);
        for (const [x, y, w, h] of [[13, 7, 61, 93], [64, 50, 64, 78], [0, 0, 128, 1], [101, 0, 1, 128]]) {
          T.scissor.set(x, y, w, h); T.scissorTest = true;
          tmat.uniforms.uOff.value = tamper === 2 ? 0.37 / S : 0;
          r.setRenderTarget(T); r.clear(true, false, false); r.render(ts, tcam);
          T.scissorTest = false;
          copyTo(T.texture, Y);
          if (!sameFloatPixels(r, X, Y)) { ok = false; break; }
        }
      }
      if (!ok && tamper === 0) console.info('[PostFX] resolve MSAA berkotak beda / tidak didukung di perangkat ini → viewmodel layar penuh');
    } catch (err) {
      console.info('[PostFX] uji viewmodel berkotak gagal → layar penuh', err);
      ok = false;
    } finally {
      T.scissorTest = false;
      for (const t of [T, Q, X, Y]) t.dispose();
      pat.dispose(); patMs.dispose(); cmat.dispose(); quad.dispose(); tg.dispose(); tmat.dispose();
      r.autoClear = ac;
      r.setRenderTarget(prev);
      r.setClearColor(cc, ca);
    }
    if (tamper === 0) { this.vmRectOk = ok; this.syncVm(); }
    return ok;
  }

  /**
   * Komposit bloom di Output (O-11) identik dengan blend aditif UnrealBloomPass di perangkat ini? Dua bagian, keduanya harus identik:
   *  (1) data buatan (bloomTestData, 128×128 — semua pola bit fp16 + bloom yang membuat seri pembulatan, pembulatan ganda bilinear,
   *      terserap, ±0, luap): jalur asli (salin gambar → blend aditif → Output) vs Output + bloom, (a) tanpa tone mapping (penjumlahan &
   *      pembulatan fp16 langsung terlihat) dan (b) dengan tone mapping game, dibandingkan bit per bit di target HalfFloat; ULTRA ekor
   *      gabungan: (c) + grading ke RGBA8, byte per byte.
   *  (2) gambar sungguhan: rantai sebelum Output dirender sekali seperti jalur baru (blend & salinan resolve dilewati), lalu ekor asli
   *      (salinan → blend → Output → …) dan ekor baru dijalankan ke kanvas (diisi warna penanda dulu) — byte per byte.
   * Rumus dicoba urut BLOOM_VARIANTS (0, 1, lalu emulasi 4 — bloomAddLine); yang lolos dipakai seterusnya. Sekali (saat memuat map,
   * Engine.verifyPost), program pass baru ikut dikompilasi di sini. tamper (UJI kontrol negatif, harus gagal; hasil tidak disimpan):
   * 1 = tanpa pembulatan fp16, 2 = bloom dicuplik bergeser ¼ texel, 3 = emulasi tanpa aturan 15 bit, 4 = emulasi tanpa pemotongan sumber.
   */
  bloomSelfTest(showViewmodel = false, tamper = 0): boolean {
    if (tamper === 0 && this.bloomMergeOk !== null) return this.bloomMergeOk;
    const b = this.bloom, ob = this.outputBloom;
    if (!b || !ob) {
      if (tamper === 0) { this.bloomMergeOk = false; this.syncTail(); }
      return false;
    }
    const r = this.renderer, gl = r.getContext() as WebGL2RenderingContext, S = 128, W = 32;
    const cc = r.getClearColor(new THREE.Color()), ca = r.getClearAlpha(), prev = r.getRenderTarget(), ac = r.autoClear;
    const tm = r.toneMapping, ocs = r.outputColorSpace, bOn = b.enabled, comp = this.main;
    const cu = b.copyUniforms as Record<string, THREE.IUniform>, cuTex = cu.tDiffuse.value;
    const saved = comp.passes.map(p => p.enabled), rts = comp.renderToScreen;
    const trash: { dispose(): void }[] = [];
    const rt = (w: number, h: number, type: THREE.TextureDataType = THREE.HalfFloatType) => {
      const t = new THREE.WebGLRenderTarget(w, h, { type, depthBuffer: false });
      trash.push(t);
      return t;
    };
    const tex = (bits: Uint16Array, w: number) => {
      const t = new THREE.DataTexture(bits, w, w, THREE.RGBAFormat, THREE.HalfFloatType);
      t.minFilter = t.magFilter = THREE.NearestFilter; t.generateMipmaps = false; t.needsUpdate = true;
      trash.push(t);
      return t;
    };
    // pass sementara (uji tanpa tone mapping & kontrol negatif): hanya materialnya yang dilepas — FullScreenQuad three berbagi satu
    // geometri untuk semua pass
    const temp = <P extends OutputPass>(p: P): P => { trash.push(p.material); return p; };
    const cmat = fillMaterial('PostFXSelfCopy'), cquad = new FullScreenQuad(cmat), bquad = new FullScreenQuad(b.blendMaterial);
    trash.push(cmat);
    const copyTo = (src: THREE.Texture, dst: THREE.WebGLRenderTarget) => { cmat.uniforms.tDiffuse.value = src; r.setRenderTarget(dst); cquad.render(r); };
    const blendOnto = (src: THREE.Texture, dst: THREE.WebGLRenderTarget) => { cu.tDiffuse.value = src; r.setRenderTarget(dst); bquad.render(r); };
    const paint = (t: THREE.WebGLRenderTarget | null, hex: number) => { r.setRenderTarget(t); r.setClearColor(hex, 1); r.clear(true, false, false); };
    const runTo = (p: Pass, out: THREE.WebGLRenderTarget, inp: THREE.WebGLRenderTarget) => { p.renderToScreen = false; p.render(r, out, inp, 0, false); };
    const same8 = (x: THREE.WebGLRenderTarget, y: THREE.WebGLRenderTarget) => {
      const n = x.width * x.height * 4, u = new Uint8Array(n).fill(1), v = new Uint8Array(n).fill(2);
      r.setRenderTarget(x); gl.readPixels(0, 0, x.width, x.height, gl.RGBA, gl.UNSIGNED_BYTE, u);
      r.setRenderTarget(y); gl.readPixels(0, 0, y.width, y.height, gl.RGBA, gl.UNSIGNED_BYTE, v);
      for (let i = 0; i < n; i++) if (u[i] !== v[i]) return false;
      return true;
    };
    const bloomTex = () => b.renderTargetsHorizontal[0].texture;
    let ok = false, chosen = 0;
    try {
      r.autoClear = false;
      const data = bloomTestData(S, W);
      const D = rt(S, S), A = rt(S, S), OA = rt(S, S), OB = rt(S, S), BN = rt(S, S), BW = rt(W, W);
      const TD = rt(S, S), TN = rt(S, S), TW = rt(W, W);
      const A8 = this.tailBloom ? rt(S, S, THREE.UnsignedByteType) : null, B8 = this.tailBloom ? rt(S, S, THREE.UnsignedByteType) : null;
      const ready = [D, A, OA, OB, BN, BW, TD, TN, TW, ...(A8 && B8 ? [A8, B8] : [])]
        .every(t => { r.initRenderTarget(t); return rtComplete(r, t); });
      if (ready) {
        copyTo(tex(data.scene, S), D); copyTo(tex(data.near, S), BN); copyTo(tex(data.wide, W), BW);
        copyTo(tex(data.tscene, S), TD); copyTo(tex(data.tnear, S), TN); copyTo(tex(data.twide, W), TW);
      }
      const idOld = temp(new OutputPass());
      // (1) data buatan; out / tail = pass Output + bloom yang diuji (mode tone mapping game)
      const crafted = (v: number, out: OutputGradePass, tail: OutputGradePass | null): boolean => {
        const idNew = temp(new OutputGradePass(null, bloomTex, v));
        for (const [SD, BT] of [[D, BN], [D, BW], [TD, TN], [TD, TW]] as const) {
          copyTo(SD.texture, A); blendOnto(BT.texture, A);                   // jalur asli: gambar → blend aditif
          for (const p of [idNew, out, ...(tail ? [tail] : [])]) p.bloomOverride = BT.texture;
          r.toneMapping = THREE.NoToneMapping; r.outputColorSpace = THREE.LinearSRGBColorSpace;
          paint(OA, 0x203040); paint(OB, 0x405060);
          runTo(idOld, OA, A); runTo(idNew, OB, SD);
          if (!sameFloatPixels(r, OA, OB, 64, true)) return false;
          r.toneMapping = tm; r.outputColorSpace = ocs;
          paint(OA, 0x203040); paint(OB, 0x405060);
          runTo(this.output, OA, A); runTo(out, OB, SD);
          if (!sameFloatPixels(r, OA, OB, 64, true)) return false;
          if (tail && A8 && B8) {
            paint(A8, 0x203040); paint(B8, 0x405060);
            runTo(this.tail, A8, A); runTo(tail, B8, SD);
            if (!same8(A8, B8)) return false;
          }
        }
        return true;
      };
      // (2) gambar sungguhan dengan konfigurasi ekor saat ini
      const real = (out: OutputGradePass, tail: OutputGradePass | null): boolean => {
        const s = r.getDrawingBufferSize(this.size);
        if (s.x !== comp.renderTarget1.width || s.y !== comp.renderTarget1.height) this.resize(s.x, s.y);
        for (const p of [this.output, this.outputBloom, this.fxaa, this.grade, this.tail, this.tailBloom]) if (p) p.enabled = false;
        b.enabled = true;
        this.blendSkip = true;
        if (this.resolveCopy) { this.resolveCopy.enabled = true; this.resolveCopy.skip = true; }
        this.setViewmodel(showViewmodel);
        comp.renderToScreen = false;
        this.beginFrame();
        comp.render();                                  // gambar sebelum Output (tanpa bloom) → comp.readBuffer, bloom di bloomTex()
        const rb = comp.readBuffer, w = rb.width, h = rb.height, n = w * h * 4;
        const T = [rt(w, h), rt(w, h)], C = rt(w, h);
        const run = (list: Pass[], inp: THREE.WebGLRenderTarget) => {
          let read = inp, k = 0;
          list.forEach((p, i) => {
            const last = i === list.length - 1;
            p.renderToScreen = last;
            p.render(r, T[k], read, 0, false);
            if (!last) { read = T[k]; k ^= 1; }
          });
        };
        const m = this.mergedOn, ultra = m && !this.fxaa;
        const rest: Pass[] = this.fxaa ? (m ? [this.tail] : [this.fxaa, this.grade]) : m ? [] : [this.grade];
        if (ultra && !tail) return false;
        out.bloomOverride = null; if (tail) tail.bloomOverride = null;
        const x = new Uint8Array(n).fill(1), y = new Uint8Array(n).fill(2);
        paint(null, 0xff00ff);
        run(ultra && tail ? [tail] : [out, ...rest], rb);
        gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, y);
        copyTo(rb.texture, C); blendOnto(bloomTex(), C);
        paint(null, 0xff00ff);
        run(ultra ? [this.tail] : [this.output, ...rest], C);
        gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, x);
        for (let i = 0; i < n; i++) if (x[i] !== y[i]) return false;
        return true;
      };
      if (ready) {
        for (const v of tamper ? [BLOOM_TAMPER[tamper] ?? 2] : BLOOM_VARIANTS) {
          const out = tamper ? temp(new OutputGradePass(null, bloomTex, v)) : ob;
          const tail = !this.tailBloom ? null : tamper ? temp(new OutputGradePass(this.grade, bloomTex, v)) : this.tailBloom;
          if (!tamper) { out.variant = v; if (tail) tail.variant = v; }
          if (crafted(v, out, tail) && real(out, tail)) { ok = true; chosen = v; break; }
        }
      }
      if (!ok && tamper === 0) console.info('[PostFX] komposit bloom di Output beda / tidak didukung di perangkat ini → blend aditif dipakai');
    } catch (err) {
      console.info('[PostFX] uji komposit bloom gagal → blend aditif dipakai', err);
      ok = false;
    } finally {
      comp.passes.forEach((p, i) => { p.enabled = saved[i]; });
      comp.renderToScreen = rts;
      b.enabled = bOn;
      cu.tDiffuse.value = cuTex;
      ob.bloomOverride = null;
      if (this.tailBloom) this.tailBloom.bloomOverride = null;
      for (const t of trash) t.dispose();
      r.toneMapping = tm; r.outputColorSpace = ocs;
      r.autoClear = ac;
      r.setRenderTarget(prev);
      r.setClearColor(cc, ca);
    }
    if (tamper === 0) {
      this.bloomMergeOk = ok;
      this.bloomVariant = ok ? chosen : 0;
      ob.variant = this.bloomVariant;
      if (this.tailBloom) this.tailBloom.variant = this.bloomVariant;
    }
    this.syncTail();
    return ok;
  }

  setBloom(on: boolean) {
    if (this.bloom) this.bloom.enabled = on;
    if (this.resolveCopy) this.resolveCopy.enabled = on;   // tanpa bloom, output membaca tekstur resolve `ms` langsung
    this.syncTail();
  }
  /** Ambang luminans & kekuatan bloom (per map — lihat Atmosphere.bloom). */
  setBloomTuning(threshold: number, strength: number) { if (this.bloom) { this.bloom.threshold = threshold; this.bloom.strength = strength; } }
  setSsao(on: boolean) {
    if (this.gtao) this.gtao.enabled = on;
    if (this.aoPass) this.aoPass.enabled = on;
  }

  /** Render satu frame; ukuran target mengikuti drawing buffer (resolusi dinamis mengubah pixel ratio). */
  render(showViewmodel: boolean) {
    const s = this.renderer.getDrawingBufferSize(this.size);
    const target = this.main.renderTarget1;
    if (s.x !== target.width || s.y !== target.height) this.resize(s.x, s.y);
    this.setViewmodel(showViewmodel);
    this.beginFrame();
    this.composer.render();
  }

  private resize(x: number, y: number) {
    this.main.setSize(x, y);
    this.ms?.setSize(x, y);
    this.legacy?.setSize(x, y);
    this.grade.uniforms.uAspect.value = x / Math.max(1, y);
    this.fxaa?.uniforms.resolution.value.set(1 / x, 1 / y);
  }

  // ── KHUSUS UJI A/B (konsol: __ctx.engine.post). Bandingkan kanvas byte per byte pada frame & waktu yang sama (pola ab_check.js).

  /** true = rantai ULTRA LAMA: buffer composer ber-MSAA ping-pong, salin/campur GTAO, viewmodel & komposit bloom menulis ke target
   *  MSAA dengan resolve warna + kedalaman tiap pass (seperti sebelum 2026-12-01). Dibangun saat pertama diminta (2 target MSAA tetap
   *  teralokasi sampai halaman dimuat ulang); pass dipakai bersama rantai baru. Tanpa MSAA (HIGH) tidak berpengaruh. */
  testLegacyChain(on: boolean) {
    if (!this.ms) return;
    if (on && !this.legacy) {
      const t = this.main.renderTarget1;
      this.legacy = this.buildComposer(chainPlan(this.opts, true), t.width, t.height, true);
    }
    this.legacyOn = on;
    this.syncTail();                                  // rantai lama memakai pass bloom yang sama → blend aditif asli
  }

  /** true = GTAO di resolusi penuh (seperti rantai lama); false = skala XCFG.gfx.ssao.scale (bawaan). Berlaku untuk kedua rantai. */
  testAoFull(on: boolean) {
    this.aoScale = on ? 1 : AO.scale;
    this.gtao?.setSize(this.aoW, this.aoH);
  }

  /** true = target AO & denoise GTAO RGBA16F asli (three); false = R16F bila aoSelfTest lolos (bawaan). */
  testAoLegacy(on: boolean) { this.aoLegacy = on; this.setAoSlim(!on && this.aoSlimOk === true); }

  /** true = bloom dikomposit ke target MSAA per sampel lalu di-resolve (persis rantai lama) alih-alih ke salinan non-MSAA
   *  (viewmodel ikut layar penuh: jalur berkotak menyalin kotak ke buffer non-MSAA, bukan ke `ms`). */
  testExactBloom(on: boolean) { if (this.resolveCopy) this.resolveCopy.exact = on; this.syncVm(); this.syncTail(); }

  /** true = bloom dikomposit dengan blend aditif UnrealBloomPass asli (seperti sebelum O-11); false = di pass Output bila
   *  bloomSelfTest lolos (bawaan). */
  testBloomBlend(on: boolean) { this.bloomBlendTest = on; this.syncTail(); }

  /** true = viewmodel ULTRA layar penuh (seperti sebelum O-06); false = berkotak bila vmSelfTest lolos (bawaan). */
  testVmFull(on: boolean) { this.vmFullTest = on; this.syncVm(); }

  /** Pelebaran kotak viewmodel (piksel, bawaan 2). UJI kontrol negatif: negatif = kotak memotong viewmodel. */
  testVmMargin(px: number) { if (this.vm instanceof VmPass) this.vm.margin = px; }

  /** Jalur viewmodel per frame (kotak / layar penuh / kosong) & kotak terakhir — diagnosa & uji. */
  get vmStats() { return this.vm instanceof VmPass ? { frames: { ...this.vm.stats }, last: { ...this.vm.rect } } : null; }

  /** Keadaan rantai (uji / diagnosa). */
  get chain() {
    const vm = this.vm instanceof VmPass ? this.vm : null;
    return { legacy: this.legacyOn, msaa: this.ms ? this.ms.samples : 0, aoScale: this.gtao ? this.aoScale : 0,
      exactBloom: this.resolveCopy ? this.resolveCopy.exact : false, aoSlim: this.aoSlimOn, vmRect: !!vm && vm.rectOk && !vm.full,
      bloomMerge: this.bloomOn, bloomVariant: this.bloomVariant };
  }
}
