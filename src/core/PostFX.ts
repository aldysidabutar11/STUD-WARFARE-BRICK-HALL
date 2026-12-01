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

/** samples: MSAA geometri scene + viewmodel (mahal di iGPU → hanya ULTRA); fxaa: antialias murah pengganti MSAA (HIGH). */
export interface PostOpts { samples: number; bloom: boolean; ssao: boolean; fxaa: boolean; prepass?: DepthPrepass }

/** Pass rantai, urut. resolve = salinan 1:1 tekstur resolve target MSAA → buffer non-MSAA (sebelum komposit bloom). */
export type PassId = 'scene' | 'ao' | 'vm' | 'resolve' | 'bloom' | 'output' | 'fxaa' | 'grade' | 'tail';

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
  if (o.fxaa) passes.push('fxaa');
  passes.push('grade', 'tail');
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

/** Viewmodel ULTRA → target MSAA `ms`. AO aktif: gambar ada di buffer non-MSAA → kuad pengisi menyalinnya ke semua sampel `ms`
 *  lebih dulu, DI DALAM render scene viewmodel yang sama (renderOrder paling awal, tanpa uji/tulis kedalaman) → satu resolve saja.
 *  AO mati: gambar scene sudah di `ms` → viewmodel langsung digambar di atasnya (seperti RenderPass viewmodel rantai lama). */
class VmPass extends Pass {
  readonly fill: THREE.Mesh;
  private readonly fillMat = fillMaterial('PostFXMsaaFill');

  constructor(private readonly vmScene: THREE.Scene, private readonly vmCamera: THREE.Camera,
    private readonly ms: THREE.WebGLRenderTarget, private readonly route: Route) {
    super();
    this.needsSwap = false;
    const f = this.fill = new THREE.Mesh(fullTriangle(), this.fillMat);
    f.name = 'postfx-msaa-fill'; f.frustumCulled = false; f.renderOrder = FILL_ORDER; f.visible = false; f.matrixAutoUpdate = false;
    vmScene.add(f);   // ikut warmup (Engine.compile scene viewmodel) → program siap sebelum match
  }

  render(r: THREE.WebGLRenderer, _writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget) {
    const copy = readBuffer !== this.ms;
    if (copy) this.fillMat.uniforms.tDiffuse.value = readBuffer.texture;
    this.fill.visible = copy;
    const ac = r.autoClear;
    r.autoClear = false;
    r.setRenderTarget(this.ms);
    r.clearDepth();
    r.render(this.vmScene, this.vmCamera);
    r.autoClear = ac;
    this.fill.visible = false;
    this.route(this.ms);
  }
}

/** ULTRA: gambar setelah viewmodel ada di tekstur resolve `ms` (menulis ke `ms` selalu lewat sampel MSAA) → disalin 1:1 ke buffer
 *  non-MSAA agar komposit bloom aditif tidak menulis 4 sampel lalu me-resolve lagi. exact (uji A/B) = dilewati: bloom dikomposit ke
 *  `ms` per sampel lalu di-resolve, persis rantai lama. */
class ResolveCopyPass extends Pass {
  exact = false;
  private readonly mat = fillMaterial('PostFXResolveCopy');
  private readonly quad = new FullScreenQuad(this.mat);

  constructor(private readonly ms: THREE.WebGLRenderTarget, private readonly route: Route) { super(); this.needsSwap = false; }

  render(r: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget) {
    if (this.exact || readBuffer !== this.ms) return;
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
  /** Hasil selfTest: null = belum diuji, true = identik (gabungan dipakai), false = beda (jalur terpisah). */
  mergedOk: boolean | null = null;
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
      case 'fxaa': return this.fxaa;
      case 'grade': return this.grade;
      case 'tail': return this.tailAdded ? this.tail : null;
      default: return null;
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
    }
    this.mergedOk = ok;
    this.merged = ok;
    return ok;
  }

  setBloom(on: boolean) {
    if (this.bloom) this.bloom.enabled = on;
    if (this.resolveCopy) this.resolveCopy.enabled = on;   // tanpa bloom, output membaca tekstur resolve `ms` langsung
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
  }

  /** true = GTAO di resolusi penuh (seperti rantai lama); false = skala XCFG.gfx.ssao.scale (bawaan). Berlaku untuk kedua rantai. */
  testAoFull(on: boolean) {
    this.aoScale = on ? 1 : AO.scale;
    this.gtao?.setSize(this.aoW, this.aoH);
  }

  /** true = bloom dikomposit ke target MSAA per sampel lalu di-resolve (persis rantai lama) alih-alih ke salinan non-MSAA. */
  testExactBloom(on: boolean) { if (this.resolveCopy) this.resolveCopy.exact = on; }

  /** Keadaan rantai (uji / diagnosa). */
  get chain() {
    return { legacy: this.legacyOn, msaa: this.ms ? this.ms.samples : 0, aoScale: this.gtao ? this.aoScale : 0,
      exactBloom: this.resolveCopy ? this.resolveCopy.exact : false };
  }
}
