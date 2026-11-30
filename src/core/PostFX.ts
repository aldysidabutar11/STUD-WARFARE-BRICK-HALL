// src/core/PostFX.ts — pasca-proses HIGH/ULTRA (permintaan pengguna "grafik lebih real"):
//   dunia → (ULTRA: GTAO / SSAO) → viewmodel (depth dibersihkan) → bloom (UnrealBloom, mip setengah resolusi) →
//   OutputPass (tone mapping ACES + sRGB) → grading (vignette, saturasi, kontras, sedikit hangat).
// Target HDR HalfFloat ber-MSAA (samples) sehingga antialias kanvas tidak dipakai. MEDIUM/LOW merender langsung (tone mapping saja).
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
import type { Pass } from 'three/examples/jsm/postprocessing/Pass.js';
import { FXAAShader } from 'three/examples/jsm/shaders/FXAAShader.js';
import { OutputShader } from 'three/examples/jsm/shaders/OutputShader.js';
import { XCFG } from '../config/extraConfig';
import type { DepthPrepass } from './DepthPrepass';

const GR = XCFG.gfx.grade, BL = XCFG.gfx.bloom;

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

/** Sumber OutputShader + grading (ULTRA) dalam GLSL ES 3.00: OutputShader = RawShaderMaterial GLSL ES 1.00 (tanpa
 *  packHalf2x16) → kata kunci GLSL 1 diganti padanan GLSL 3, ekspresi sama; grading ditambahkan di akhir main(). */
export function outputGradeShaders(): { vertexShader: string; fragmentShader: string } {
  const vs = must(must(must(OutputShader.vertexShader, 'attribute vec3 position;', 'in vec3 position;'),
    'attribute vec2 uv;', 'in vec2 uv;'), 'varying vec2 vUv;', 'out vec2 vUv;');
  let fs = must(OutputShader.fragmentShader, 'varying vec2 vUv;',
    'in vec2 vUv;\nlayout(location = 0) out highp vec4 pc_fragColor;\n#define gl_FragColor pc_fragColor');
  fs = must(fs, /texture2D\(/g, 'texture(');
  const at = fs.lastIndexOf('void main()'), end = fs.lastIndexOf('}');
  if (at < 0 || end < at) throw new Error('[PostFX] struktur OutputShader berubah');
  fs = fs.slice(0, at) + F16_GLSL + GRADE_GLSL + fs.slice(at, end) + '\tgl_FragColor = swGrade( swF16( gl_FragColor ).rgb );\n}\n';
  return { vertexShader: vs, fragmentShader: fs };
}

/** OutputPass + grading dalam satu pass (ULTRA, tanpa FXAA). Logika define tone mapping/ruang warna tetap milik OutputPass. */
class OutputGradePass extends OutputPass {
  constructor(grade: ShaderPass) {
    super();
    const sh = outputGradeShaders();
    this.material.vertexShader = sh.vertexShader;
    this.material.fragmentShader = sh.fragmentShader;
    this.material.glslVersion = THREE.GLSL3;
    const g = grade.uniforms;
    Object.assign(this.uniforms, { uVignette: g.uVignette, uSat: g.uSat, uContrast: g.uContrast, uWarm: g.uWarm, uAspect: g.uAspect });
  }
}

/** samples: MSAA target HDR (mahal di iGPU → hanya ULTRA); fxaa: antialias murah pengganti MSAA (HIGH). */
export interface PostOpts { samples: number; bloom: boolean; ssao: boolean; fxaa: boolean; prepass?: DepthPrepass }

export class PostFX {
  readonly composer: EffectComposer;
  private vm: RenderPass;
  private bloom: UnrealBloomPass | null = null;
  private ao: GTAOPass | null = null;
  private grade: ShaderPass;
  private fxaa: ShaderPass | null = null;
  private output: OutputPass;
  /** Ekor gabungan (HIGH: FXAA+grading, ULTRA: Output+grading) — aktif hanya setelah selfTest lolos. */
  private tail: Pass;
  private mergedOn = false;
  /** Hasil selfTest: null = belum diuji, true = identik (gabungan dipakai), false = beda (jalur terpisah). */
  mergedOk: boolean | null = null;
  private size = new THREE.Vector2();

  constructor(private renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, vmScene: THREE.Scene,
    vmCamera: THREE.Camera, opts: PostOpts) {
    renderer.getDrawingBufferSize(this.size);
    const w = Math.max(1, this.size.x), h = Math.max(1, this.size.y);
    const rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: opts.samples });
    this.composer = new EffectComposer(renderer, rt);
    this.composer.setPixelRatio(1);
    this.composer.addPass(new RenderPass(scene, camera));
    if (opts.ssao) {
      this.ao = new GTAOPass(scene, camera, w, h);
      this.ao.blendIntensity = 0.85;
      // proksi depth prepass tidak ikut pass normal/kedalaman GTAO (material override: hanya kerja tambahan, hasil sama)
      const pp = opts.prepass;
      if (pp) {
        const aoRender = this.ao.render.bind(this.ao);
        this.ao.render = (...a: Parameters<GTAOPass['render']>) => { pp.setVisible(false); try { aoRender(...a); } finally { pp.setVisible(true); } };
      }
      this.composer.addPass(this.ao);
    }
    this.vm = new RenderPass(vmScene, vmCamera);
    this.vm.clear = false; this.vm.clearDepth = true;
    this.composer.addPass(this.vm);
    if (opts.bloom) {
      this.bloom = new UnrealBloomPass(new THREE.Vector2(w, h), BL.strength, BL.radius, BL.threshold);
      // mip bloom mulai dari ¼ resolusi (bawaan ½) — pendar tetap lembut, biaya ±4× lebih kecil
      const bs = this.bloom.setSize.bind(this.bloom);
      this.bloom.setSize = (bw: number, bh: number) => bs(Math.max(1, Math.round(bw / 2)), Math.max(1, Math.round(bh / 2)));
      this.composer.addPass(this.bloom);
    }
    this.output = new OutputPass();
    this.composer.addPass(this.output);
    if (opts.fxaa) { this.fxaa = new ShaderPass(FXAAShader); this.composer.addPass(this.fxaa); }
    this.grade = new ShaderPass(GradeShader);
    this.composer.addPass(this.grade);
    let tail: Pass | null = null;
    try { tail = this.fxaa ? new ShaderPass(fxaaGradeMaterial(this.fxaa, this.grade)) : new OutputGradePass(this.grade); }
    catch (err) { console.info('[PostFX] ekor gabungan tidak tersedia', err); this.mergedOk = false; }
    this.tail = tail ?? new ShaderPass(GradeShader);
    this.tail.enabled = false;
    if (tail) this.composer.addPass(this.tail);
    this.composer.setSize(w, h);
    this.fxaa?.uniforms.resolution.value.set(1 / w, 1 / h);
  }

  /** Pakai ekor gabungan (true) atau pass terpisah asli (false). Gabungan hanya bila selfTest sudah lolos di perangkat ini. */
  get merged() { return this.mergedOn; }
  set merged(on: boolean) {
    const m = on && this.mergedOk === true;
    this.mergedOn = m;
    if (this.fxaa) this.fxaa.enabled = !m; else this.output.enabled = !m;
    this.grade.enabled = !m;
    this.tail.enabled = m;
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
    const saved = comp.passes.map(p => p.enabled), rts = comp.renderToScreen;
    let ok = false;
    try {
      for (const p of [first, this.grade, tail]) p.enabled = false;
      this.vm.enabled = showViewmodel;
      comp.renderToScreen = false;
      comp.render();                                  // pass sebelum ekor → comp.readBuffer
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
    }
    this.mergedOk = ok;
    this.merged = ok;
    return ok;
  }

  setBloom(on: boolean) { if (this.bloom) this.bloom.enabled = on; }
  /** Ambang luminans & kekuatan bloom (per map — lihat Atmosphere.bloom). */
  setBloomTuning(threshold: number, strength: number) { if (this.bloom) { this.bloom.threshold = threshold; this.bloom.strength = strength; } }
  setSsao(on: boolean) { if (this.ao) this.ao.enabled = on; }

  /** Render satu frame; ukuran target mengikuti drawing buffer (resolusi dinamis mengubah pixel ratio). */
  render(showViewmodel: boolean) {
    const s = this.renderer.getDrawingBufferSize(this.size);
    const target = this.composer.renderTarget1;
    if (s.x !== target.width || s.y !== target.height) {
      this.composer.setSize(s.x, s.y);
      this.grade.uniforms.uAspect.value = s.x / Math.max(1, s.y);
      this.fxaa?.uniforms.resolution.value.set(1 / s.x, 1 / s.y);
    }
    this.vm.enabled = showViewmodel;
    this.composer.render();
  }
}
