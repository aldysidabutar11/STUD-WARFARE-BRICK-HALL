// tests/postfx.test.ts — rantai pasca-proses ULTRA dirapikan (2026-12-01, disetujui pengguna: "MSAA cukup sekali di scene, GTAO
// setengah resolusi"; skala GTAO lalu dinaikkan ke 0.75 — keputusan pengguna 2026-12-01 "ikuti saran": ½ membuat AO lebih gelap).
// Renderer tiruan mencatat tiap render (target, isi, tekstur yang dibaca) → urutan & target tiap pass diperiksa tanpa WebGL: hanya
// scene & viewmodel yang menulis ke target MSAA, viewmodel di atas hasil AO, bloom/output di buffer non-MSAA, GTAO di resolusi
// XCFG.gfx.ssao.scale, rantai lama (uji A/B) tetap bisa dibangun, HIGH tidak berubah.
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import type { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import type { Pass } from 'three/examples/jsm/postprocessing/Pass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { AO_RGB_GLSL, aoSlimSources, blendEmuGlsl, BLOOM_TAMPER, BLOOM_VARIANTS, bloomAddLine, bloomTestData, chainPlan, FILL_FRAG,
  FILL_ORDER, OutputGradePass, outputShaders, PostFX, scaledSize, vmScreenRect, type PixRect, type PostOpts } from '../src/core/PostFX';
import { GTAOBlendShader, GTAOShader } from 'three/examples/jsm/shaders/GTAOShader.js';
import { PoissonDenoiseShader } from 'three/examples/jsm/shaders/PoissonDenoiseShader.js';
import GTAO_PASS_SRC from '../node_modules/three/examples/jsm/postprocessing/GTAOPass.js?raw';
import PASS_SRC from '../node_modules/three/examples/jsm/postprocessing/Pass.js?raw';
import T_RENDERER from '../node_modules/three/src/renderers/WebGLRenderer.js?raw';
import T_TEXTURES from '../node_modules/three/src/renderers/webgl/WebGLTextures.js?raw';
import BLOOM_PASS_SRC from '../node_modules/three/examples/jsm/postprocessing/UnrealBloomPass.js?raw';
import OUTPUT_PASS_SRC from '../node_modules/three/examples/jsm/postprocessing/OutputPass.js?raw';
import COPY_SHADER_SRC from '../node_modules/three/examples/jsm/shaders/CopyShader.js?raw';
import T_STATE from '../node_modules/three/src/renderers/webgl/WebGLState.js?raw';
import SKIN_SRC from '../src/combat/skinMaterial.ts?raw';
import ENGINE_SRC from '../src/core/Engine.ts?raw';
import { DepthPrepass } from '../src/core/DepthPrepass';
import { XCFG } from '../src/config/extraConfig';
import { gfxOf, presetOf } from '../src/config/presets';
import type { PresetName } from '../src/config/gameConfig';

/** Opsi PostFX per preset — rumus yang sama dengan Engine (constructor). */
function optsOf(name: PresetName): Omit<PostOpts, 'prepass'> {
  const g = gfxOf(name), p = presetOf(name);
  return { samples: g.ssao && p.antialias ? 4 : 0, fxaa: !g.ssao, bloom: g.bloom, ssao: g.ssao };
}

type Mat = THREE.ShaderMaterial;
interface Internals {
  ms: THREE.WebGLRenderTarget | null; main: EffectComposer; legacy: EffectComposer | null;
  gtao: { gtaoMaterial: Mat; pdMaterial: Mat; copyMaterial: Mat; blendMaterial: Mat; normalRenderTarget: THREE.WebGLRenderTarget;
    gtaoRenderTarget: THREE.WebGLRenderTarget; pdRenderTarget: THREE.WebGLRenderTarget; blendIntensity: number } | null;
  bloom: { materialHighPassFilter: Mat; separableBlurMaterials: Mat[]; compositeMaterial: Mat; blendMaterial: Mat;
    renderTargetBright: THREE.WebGLRenderTarget; renderTargetsHorizontal: THREE.WebGLRenderTarget[];
    copyUniforms: Record<string, THREE.IUniform>; enabled: boolean } | null;
  output: { material: Mat }; grade: { material: Mat }; tail: { material: Mat }; fxaa: { material: Mat } | null;
  vm: Pass & { fill?: THREE.Mesh; backMat?: Mat }; resolveCopy: { mat: Mat } | null;
  /** komposit bloom di Output (O-11) */
  outputBloom: (Pass & { material: Mat; variant: number; bloomOverride: THREE.Texture | null }) | null;
  tailBloom: (Pass & { material: Mat; variant: number; bloomOverride: THREE.Texture | null }) | null;
}

interface Call { target: THREE.WebGLRenderTarget | null; what: string; tex: THREE.Texture | null; extra?: unknown;
  /** format tekstur yang dibaca & define AO_R16 material SAAT render (O-04) */
  fmt?: number; ao?: number;
  /** kotak scissor target SAAT panggilan ([x, y, w, h]) atau null (O-06) */
  sc?: number[] | null;
  /** O-11: tekstur bloom yang dibaca (uniform tBloom), material & tone mapping renderer SAAT render */
  bt?: THREE.Texture | null; mat?: THREE.Material; tm?: THREE.ToneMapping }

/** Renderer tiruan: cukup untuk EffectComposer + pass three (RenderPass, GTAOPass, UnrealBloomPass, OutputPass, ShaderPass). */
function setup(opts: Omit<PostOpts, 'prepass'>, withPrepass = false, gl: object = {}) {
  let w = 400, h = 240, target: THREE.WebGLRenderTarget | null = null, ca = 1;
  const calls: Call[] = [], cc = new THREE.Color();
  const scene = new THREE.Scene(), vmScene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(75, w / h, 0.1, 300), vmCamera = new THREE.PerspectiveCamera(60, w / h, 0.01, 10);
  let pp: DepthPrepass | undefined;
  if (withPrepass) {
    const map = new THREE.Group();
    map.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial()));
    scene.add(map);
    pp = new DepthPrepass();
    pp.setup(map);
  }
  let label: (o: THREE.Object3D) => Call = () => ({ target, what: '?', tex: null });
  const scOf = (t: THREE.WebGLRenderTarget | null) => (t && t.scissorTest ? [t.scissor.x, t.scissor.y, t.scissor.z, t.scissor.w] : null);
  const r = {
    autoClear: false, autoClearColor: true, autoClearDepth: true, autoClearStencil: true,
    toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 1.4, outputColorSpace: THREE.SRGBColorSpace,
    state: { buffers: { stencil: { setTest() { /* tiruan */ }, setFunc() { /* tiruan */ } } }, bindFramebuffer() { /* tiruan */ } },
    properties: { get: () => ({ __webglFramebuffer: {} }) },
    initRenderTarget: () => { /* tiruan */ },
    getPixelRatio: () => 1,
    getSize: (v: THREE.Vector2) => v.set(w, h),
    getDrawingBufferSize: (v: THREE.Vector2) => v.set(w, h),
    getRenderTarget: () => target,
    setRenderTarget: (t: THREE.WebGLRenderTarget | null) => { target = t; },
    getClearColor: (c: THREE.Color) => c.copy(cc),
    setClearColor: (c: THREE.ColorRepresentation, a?: number) => { cc.set(c); if (a !== undefined) ca = a; },
    getClearAlpha: () => ca,
    setClearAlpha: (a: number) => { ca = a; },
    clear: () => { calls.push({ target, what: 'clear', tex: null, sc: scOf(target), extra: cc.getHex() }); },
    clearDepth: () => { calls.push({ target, what: 'clearDepth', tex: null, sc: scOf(target) }); },
    render: (o: THREE.Object3D) => { const c = label(o); c.sc = scOf(target); calls.push(c); },
    getContext: () => gl,
  } as unknown as THREE.WebGLRenderer;
  const post = new PostFX(r, scene, camera, vmScene, vmCamera, { ...opts, prepass: pp });
  const P = post as unknown as Internals;
  const mats = new Map<THREE.Material, string>();
  const reg = (m: THREE.Material | undefined, n: string) => { if (m) mats.set(m, n); };
  if (P.gtao) { reg(P.gtao.gtaoMaterial, 'gtao'); reg(P.gtao.pdMaterial, 'denoise'); reg(P.gtao.copyMaterial, 'aocopy'); reg(P.gtao.blendMaterial, 'aoblend'); }
  if (P.bloom) {
    reg(P.bloom.materialHighPassFilter, 'bright'); P.bloom.separableBlurMaterials.forEach(m => reg(m, 'blur'));
    reg(P.bloom.compositeMaterial, 'bloommix'); reg(P.bloom.blendMaterial, 'bloomadd');
  }
  reg(P.output.material, 'output'); reg(P.grade.material, 'grade'); reg(P.tail.material, 'tail'); reg(P.fxaa?.material, 'fxaa');
  reg(P.resolveCopy?.mat, 'resolve'); reg(P.vm.backMat, 'rectcopy');
  reg(P.outputBloom?.material, 'outputBloom'); reg(P.tailBloom?.material, 'tailBloom');
  label = (o) => {
    if (o === scene) {
      const px = scene.getObjectByProperty('renderOrder', -100000);
      return { target, what: scene.overrideMaterial ? 'gbuffer' : 'scene', tex: null, extra: px ? px.visible : undefined };
    }
    if (o === vmScene) {
      const f = P.vm.fill, on = !!f && f.visible;
      return { target, what: on ? 'vm+fill' : 'vm', tex: on ? (f!.material as Mat).uniforms.tDiffuse.value : null };
    }
    if ((o as THREE.Scene).isScene) return { target, what: 'scene:' + ((o.children[0] as THREE.Mesh | undefined)?.material as Mat | undefined)?.name, tex: null };
    const m = (o as THREE.Mesh).material as Mat;
    const tex = (m.uniforms?.tDiffuse?.value as THREE.Texture | undefined) ?? null;
    const c: Call = { target, what: mats.get(m) ?? '?' + m.name, tex, fmt: tex?.format, ao: m.defines?.AO_R16 as number | undefined,
      mat: m, tm: r.toneMapping };
    if (m.uniforms?.tBloom) c.bt = (m.uniforms.tBloom.value as THREE.Texture | null) ?? null;
    return c;
  };
  const frame = (showVm = true) => { calls.length = 0; post.render(showVm); return calls.filter(c => c.what !== 'clear'); };
  return { post, P, frame, calls, scene, vmScene, resize: (nw: number, nh: number) => { w = nw; h = nh; }, size: () => [w, h] as const,
    target: () => target, renderer: r, cc: () => [cc.getHex(), ca] as const };
}

const ULTRA = optsOf('ULTRA'), HIGH = optsOf('HIGH');
const draws = (cs: Call[]) => cs.filter(c => c.what !== 'clearDepth');
const one = (cs: Call[], what: string) => { const f = cs.filter(c => c.what === what); expect(f.length, what).toBe(1); return f[0]; };
const msaaWrites = (cs: Call[]) => draws(cs).filter(c => (c.target?.samples ?? 0) > 0).map(c => c.what);

describe('PostFX — susunan rantai per preset (murni)', () => {
  it('opsi Engine: HIGH tanpa MSAA + FXAA, ULTRA MSAA 4× + GTAO', () => {
    expect(HIGH).toEqual({ samples: 0, fxaa: true, bloom: true, ssao: false });
    expect(ULTRA).toEqual({ samples: 4, fxaa: false, bloom: true, ssao: true });
  });
  it('HIGH tidak berubah: buffer composer tanpa MSAA ber-kedalaman, viewmodel langsung ke buffer (+ Output+bloom O-11, mati bawaan)', () => {
    expect(chainPlan(HIGH)).toEqual({ msaa: 0, bufferSamples: 0, bufferDepth: true,
      passes: ['scene', 'vm', 'bloom', 'output', 'outputBloom', 'fxaa', 'grade', 'tail'] });
  });
  it('ULTRA: satu target MSAA (scene + viewmodel), buffer composer tanpa MSAA & tanpa kedalaman, salin resolve sebelum bloom', () => {
    expect(chainPlan(ULTRA)).toEqual({ msaa: 4, bufferSamples: 0, bufferDepth: false,
      passes: ['scene', 'ao', 'vm', 'resolve', 'bloom', 'output', 'outputBloom', 'grade', 'tail', 'tailBloom'] });
    expect(chainPlan({ ...ULTRA, bloom: false }).passes).not.toContain('resolve');
  });
  it('rantai lama ULTRA (uji A/B): buffer composer MSAA ping-pong, tanpa target terpisah', () => {
    expect(chainPlan(ULTRA, true)).toEqual({ msaa: 0, bufferSamples: 4, bufferDepth: true,
      passes: ['scene', 'ao', 'vm', 'bloom', 'output', 'grade', 'tail'] });
    const { passes, ...rest } = chainPlan(HIGH);
    expect(chainPlan(HIGH, true)).toEqual({ ...rest, passes: passes.filter(p => p !== 'outputBloom') });
  });
  it('O-11: pass Output+bloom hanya bila bloom hidup & bukan rantai lama; ekor Output+bloom+grading hanya tanpa FXAA (ULTRA)', () => {
    for (const o of [HIGH, ULTRA]) {
      expect(chainPlan({ ...o, bloom: false }).passes.filter(p => p === 'outputBloom' || p === 'tailBloom')).toEqual([]);
      expect(chainPlan(o, true).passes.filter(p => p === 'outputBloom' || p === 'tailBloom')).toEqual([]);
      const ps = chainPlan(o).passes;
      expect(ps.indexOf('outputBloom')).toBe(ps.indexOf('output') + 1);               // tepat menggantikan Output (aktif bergantian)
      expect(ps.includes('tailBloom')).toBe(!o.fxaa);
      if (!o.fxaa) expect(ps.indexOf('tailBloom')).toBe(ps.indexOf('tail') + 1);
    }
  });
  it('ukuran kerja: dibulatkan, minimal 1 piksel; bloom ½ (mip ¼) sama dengan rumus lama', () => {
    expect(scaledSize(1717, 965, 0.5)).toEqual([859, 483]);
    expect(scaledSize(1, 1, 0.5)).toEqual([1, 1]);
    for (const v of [1, 2, 3, 857, 1717, 2561]) expect(scaledSize(v, v, 0.5)[0]).toBe(Math.max(1, Math.round(v / 2)));
  });
  it('GTAO 0.75 (keputusan pengguna 2026-12-01): ukuran kerja dibulatkan ke piksel terdekat (.5 ke atas), minimal 1', () => {
    expect(XCFG.gfx.ssao.scale).toBe(0.75);
    const S = XCFG.gfx.ssao.scale;
    for (const [w, h, sw, sh] of [[1717, 965, 1288, 724], [1920, 1080, 1440, 810], [1366, 768, 1025, 576], [2560, 1600, 1920, 1200],
      [400, 240, 300, 180], [500, 300, 375, 225], [857, 3, 643, 2], [2, 1, 2, 1], [1, 1, 1, 1]])
      expect(scaledSize(w, h, S), `${w}×${h}`).toEqual([sw, sh]);
    // selalu di antara ½ dan penuh, tidak pernah 0 → GTAO tidak lebih kasar dari skala lama 0.5 di ukuran mana pun
    for (let v = 1; v <= 4000; v += 7) {
      const [a] = scaledSize(v, v, S);
      expect(a).toBeGreaterThanOrEqual(scaledSize(v, v, 0.5)[0]);
      expect(a).toBeLessThanOrEqual(v);
      expect(Math.abs(a - v * S)).toBeLessThanOrEqual(0.5);
    }
  });
});

describe('PostFX ULTRA — MSAA hanya untuk geometri, GTAO di resolusi XCFG.gfx.ssao.scale (0.75)', () => {
  it('frame lengkap: scene → ms, AO non-MSAA, viewmodel + pengisi → ms, salinan resolve → bloom/output non-MSAA', () => {
    const { P, frame } = setup(ULTRA);
    const cs = frame(true), ms = P.ms!;
    expect(ms.samples).toBe(4);
    expect(ms.resolveDepthBuffer).toBe(false);
    expect(P.main.renderTarget1.samples).toBe(0);
    expect(P.main.renderTarget1.depthBuffer).toBe(false);
    // hanya 2 render ke target MSAA per frame: scene & viewmodel (dulu 5–6: + salin & campur GTAO, komposit bloom, OutputPass)
    expect(msaaWrites(cs)).toEqual(['scene', 'vm+fill']);
    const d = draws(cs), at = (w: string) => d.findIndex(c => c.what === w);
    expect(d[0]).toMatchObject({ what: 'scene', target: ms });
    const copy = one(cs, 'aocopy'), blend = one(cs, 'aoblend'), vm = one(cs, 'vm+fill');
    expect(copy.tex).toBe(ms.texture);                      // GTAO menyalin tekstur resolve scene…
    expect(copy.target!.samples).toBe(0);                   // …ke buffer non-MSAA
    expect(blend.target).toBe(copy.target);
    // viewmodel SESUDAH AO: pengisi menyalin hasil AO ke semua sampel ms, kedalaman ms dibersihkan dulu
    expect(at('vm+fill')).toBeGreaterThan(at('aoblend'));
    expect(vm.target).toBe(ms);
    expect(vm.tex).toBe(blend.target!.texture);
    expect(cs[cs.indexOf(vm) - 1]).toMatchObject({ what: 'clearDepth', target: ms });
    // resolve disalin 1:1 ke buffer non-MSAA yang bebas; bloom membaca & menambah di sana
    const res = one(cs, 'resolve'), bright = one(cs, 'bright'), add = one(cs, 'bloomadd'), out = one(cs, 'output');
    expect(res.tex).toBe(ms.texture);
    expect(res.target!.samples).toBe(0);
    expect(at('resolve')).toBeGreaterThan(at('vm+fill'));
    expect(bright.tex).toBe(res.target!.texture);
    expect(add.target).toBe(res.target);
    expect(out.tex).toBe(res.target!.texture);
    expect(out.target!.samples).toBe(0);
    expect(d[d.length - 1]).toMatchObject({ what: 'grade', target: null });
    expect(d[d.length - 1].tex).toBe(out.target!.texture);
  });

  it('GTAO bekerja di resolusi XCFG.gfx.ssao.scale (G-buffer, AO, denoise); campuran tetap resolusi penuh', () => {
    const { P, frame, size } = setup(ULTRA);
    const cs = frame(true), [w, h] = size(), [hw, hh] = scaledSize(w, h, XCFG.gfx.ssao.scale);
    const g = P.gtao!;
    expect(one(cs, 'gbuffer').target).toBe(g.normalRenderTarget);
    for (const t of [g.normalRenderTarget, g.gtaoRenderTarget, g.pdRenderTarget]) expect([t.width, t.height]).toEqual([hw, hh]);
    expect(one(cs, 'gtao').target).toBe(g.gtaoRenderTarget);
    expect(one(cs, 'denoise').target).toBe(g.pdRenderTarget);
    const blend = one(cs, 'aoblend');
    expect([blend.target!.width, blend.target!.height]).toEqual([w, h]);
    expect(blend.tex).toBe(g.pdRenderTarget.texture);
    expect(g.blendIntensity).toBe(XCFG.gfx.ssao.blend);
  });

  it('ekor gabungan: Output+grading membaca gambar bloom langsung ke layar', () => {
    const { post, frame } = setup(ULTRA);
    post.mergedOk = true; post.merged = true;
    const cs = draws(frame(true)), last = cs[cs.length - 1];
    expect(last).toMatchObject({ what: 'tail', target: null });
    expect(last.tex).toBe(one(cs, 'bloomadd').target!.texture);
    expect(cs.some(c => c.what === 'output' || c.what === 'grade')).toBe(false);
  });

  it('viewmodel tersembunyi: tidak ada render ke ms setelah scene, bloom langsung di buffer AO (tanpa salinan)', () => {
    const { frame } = setup(ULTRA);
    const cs = frame(false);
    expect(msaaWrites(cs)).toEqual(['scene']);
    expect(cs.some(c => c.what === 'resolve' || c.what.startsWith('vm'))).toBe(false);
    const blend = one(cs, 'aoblend');
    expect(one(cs, 'bright').tex).toBe(blend.target!.texture);
    expect(one(cs, 'bloomadd').target).toBe(blend.target);
  });

  it('SSAO dimatikan: viewmodel langsung di atas scene di ms (tanpa pengisi), lalu salinan resolve', () => {
    const { post, P, frame } = setup(ULTRA);
    post.setSsao(false);
    const cs = frame(true), ms = P.ms!;
    expect(cs.some(c => ['gbuffer', 'gtao', 'aocopy', 'aoblend', 'vm+fill'].includes(c.what))).toBe(false);
    expect(msaaWrites(cs)).toEqual(['scene', 'vm']);
    expect(one(cs, 'resolve').tex).toBe(ms.texture);
    // tanpa viewmodel juga: gambar scene di ms tetap disalin sebelum bloom
    expect(one(frame(false), 'resolve').tex).toBe(ms.texture);
  });

  it('bloom dimatikan: tanpa salinan resolve, output membaca tekstur resolve ms langsung', () => {
    const { post, P, frame } = setup(ULTRA);
    post.setBloom(false);
    const cs = frame(true);
    expect(cs.some(c => c.what === 'resolve' || c.what === 'bright' || c.what === 'bloomadd')).toBe(false);
    expect(one(cs, 'output').tex).toBe(P.ms!.texture);
  });

  it('kuad pengisi: di scene viewmodel, tersembunyi di luar pass viewmodel, digambar paling awal tanpa kedalaman, salin texelFetch', () => {
    const { P, frame, vmScene } = setup(ULTRA);
    const f = P.vm.fill!;
    expect(f.parent).toBe(vmScene);
    expect(f.visible).toBe(false);
    frame(true);
    expect(f.visible).toBe(false);
    expect(f.frustumCulled).toBe(false);
    expect(f.renderOrder).toBe(FILL_ORDER);
    expect(FILL_ORDER).toBeLessThan(-100000);
    const m = f.material as Mat;
    expect([m.depthTest, m.depthWrite, m.blending, m.transparent]).toEqual([false, false, THREE.NoBlending, false]);
    expect(FILL_FRAG).toContain('texelFetch( tDiffuse, ivec2( gl_FragCoord.xy ), 0 )');
    // pengisi (scene viewmodel, dikompilasi warmup) & salinan resolve (kuad tanpa scene) = sumber & jenis sama → SATU program
    // (RawShaderMaterial: kunci program tanpa jumlah lampu) → tidak ada kompilasi shader baru saat match mulai
    const rc = P.resolveCopy!.mat;
    for (const x of [m, rc]) {
      expect((x as unknown as THREE.RawShaderMaterial).isRawShaderMaterial).toBe(true);
      expect(x.glslVersion).toBe(THREE.GLSL3);
    }
    expect([rc.vertexShader, rc.fragmentShader, rc.blending, rc.depthTest]).toEqual([m.vertexShader, m.fragmentShader, m.blending, m.depthTest]);
  });

  it('proksi depth prepass disembunyikan selama pass normal GTAO lalu tampil lagi', () => {
    const { frame, scene } = setup(ULTRA, true);
    const cs = frame(true);
    expect(one(cs, 'scene').extra).toBe(true);
    expect(one(cs, 'gbuffer').extra).toBe(false);
    expect(scene.getObjectByProperty('renderOrder', -100000)!.visible).toBe(true);
  });

  it('resize: ms, buffer composer, GTAO (0.75) & bloom (mip ¼) ikut ukuran baru', () => {
    const { P, frame, resize } = setup(ULTRA);
    frame(true);
    expect([P.gtao!.normalRenderTarget.width, P.gtao!.normalRenderTarget.height]).toEqual([300, 180]);   // 400×240 × 0.75
    resize(500, 300);
    frame(true);
    expect([P.ms!.width, P.ms!.height]).toEqual([500, 300]);
    expect([P.main.renderTarget1.width, P.main.renderTarget2.height]).toEqual([500, 300]);
    for (const t of [P.gtao!.normalRenderTarget, P.gtao!.gtaoRenderTarget, P.gtao!.pdRenderTarget]) expect([t.width, t.height]).toEqual([375, 225]);
    expect([P.bloom!.renderTargetBright.width, P.bloom!.renderTargetBright.height]).toEqual([125, 75]);
  });
});

describe('PostFX ULTRA — saklar uji A/B', () => {
  it('testAoFull: GTAO resolusi penuh lalu kembali ke XCFG.gfx.ssao.scale', () => {
    const { post, P, frame, size } = setup(ULTRA);
    const [w, h] = size();
    post.testAoFull(true);
    expect(one(frame(true), 'gbuffer').target!.width).toBe(w);
    expect(P.gtao!.pdRenderTarget.height).toBe(h);
    expect(post.chain.aoScale).toBe(1);
    post.testAoFull(false);
    expect(one(frame(true), 'gbuffer').target!.width).toBe(scaledSize(w, h, XCFG.gfx.ssao.scale)[0]);
  });

  it('testExactBloom: bloom dikomposit ke ms per sampel (seperti rantai lama), tanpa salinan resolve', () => {
    const { post, P, frame } = setup(ULTRA);
    post.testExactBloom(true);
    const cs = frame(true), ms = P.ms!;
    expect(cs.some(c => c.what === 'resolve')).toBe(false);
    expect(one(cs, 'bright').tex).toBe(ms.texture);
    expect(one(cs, 'bloomadd').target).toBe(ms);
    expect(one(cs, 'output').tex).toBe(ms.texture);
    expect(msaaWrites(cs)).toEqual(['scene', 'vm+fill', 'bloomadd']);
    post.testExactBloom(false);
    expect(frame(true).some(c => c.what === 'resolve')).toBe(true);
  });

  it('testLegacyChain: rantai lama (buffer MSAA ping-pong, semua pass layar penuh ke MSAA) lalu kembali', () => {
    const { post, P, frame } = setup(ULTRA);
    const before = msaaWrites(frame(true));
    post.testLegacyChain(true);
    expect(post.composer).toBe(P.legacy);
    expect(P.legacy!.renderTarget1.samples).toBe(4);
    const cs = frame(true);
    expect(cs.some(c => c.what === 'resolve' || c.what === 'vm+fill')).toBe(false);
    // rantai lama: scene, salin & campur GTAO, viewmodel, komposit bloom (+ OutputPass bila ekor terpisah) — semua ke buffer MSAA
    expect(msaaWrites(cs)).toEqual(['scene', 'aocopy', 'aoblend', 'vm', 'bloomadd', 'output']);
    const blend = one(cs, 'aoblend'), vm = one(cs, 'vm');
    expect(vm.target).toBe(blend.target);
    expect(one(cs, 'aocopy').tex).toBe(one(cs, 'scene').target!.texture);
    expect(post.chain.legacy).toBe(true);
    post.testLegacyChain(false);
    expect(post.composer).toBe(P.main);
    expect(msaaWrites(frame(true))).toEqual(before);
  });

  it('pass dipakai bersama: setSsao / setBloom / ekor gabungan berlaku di kedua rantai', () => {
    const { post, frame } = setup(ULTRA);
    post.testLegacyChain(true);
    post.setSsao(false); post.setBloom(false);
    post.mergedOk = true; post.merged = true;
    const cs = draws(frame(true));
    expect(cs.some(c => ['gbuffer', 'aoblend', 'bright'].includes(c.what))).toBe(false);
    expect(cs[cs.length - 1]).toMatchObject({ what: 'tail', target: null });
    post.testLegacyChain(false);
    const cs2 = draws(frame(true));
    expect(cs2.some(c => ['gbuffer', 'aoblend', 'bright', 'resolve'].includes(c.what))).toBe(false);
    expect(cs2[cs2.length - 1]).toMatchObject({ what: 'tail', target: null });
  });
});

describe('PostFX HIGH — tidak berubah', () => {
  it('pass & buffer sama dengan sebelum perubahan; tanpa kuad pengisi; saklar uji tidak berpengaruh', () => {
    const { post, P, frame, vmScene } = setup(HIGH);
    expect(P.ms).toBeNull();
    expect(P.main.renderTarget1.samples).toBe(0);
    expect(P.main.renderTarget1.depthBuffer).toBe(true);
    const ps = P.main.passes;
    expect(ps.map(p => p.constructor)).toEqual([RenderPass, RenderPass, UnrealBloomPass, OutputPass, OutputGradePass, ShaderPass, ShaderPass,
      ShaderPass]);
    expect(ps[4].enabled).toBe(false);                      // Output+bloom (O-11) mati sampai uji mandiri lolos
    expect([ps[1].clear, (ps[1] as RenderPass).clearDepth]).toEqual([false, true]);
    expect(vmScene.children.length).toBe(0);
    post.testLegacyChain(true);
    expect(post.composer).toBe(P.main);
    const cs = frame(true), buf = one(cs, 'scene').target!;
    expect(buf.samples).toBe(0);
    expect(one(cs, 'vm').target).toBe(buf);
    expect(one(cs, 'bloomadd').target).toBe(buf);
    expect(draws(cs).map(c => c.what).filter(w => !['blur', 'bloommix'].includes(w)))
      .toEqual(['scene', 'vm', 'bright', 'bloomadd', 'output', 'fxaa', 'grade']);
  });
});

// ── O-04 (2026-12-03): target AO & denoise GTAO R16F (satu kanal) — dipakai HANYA bila uji mandiri per perangkat identik ────────
const GL_FB = 0x8D40, GL_COMPLETE = 0x8CD5;
/** GL tiruan untuk aoSelfTest: isi target = tanda tangan render terakhir ke target itu (dari log renderer tiruan). `diff` = format AO
 *  ikut menentukan isi (perangkat yang hasil R16F-nya beda); `complete` = framebuffer R16F lengkap. */
function aoGl(o: { diff: boolean; complete: boolean }) {
  const st = { calls: [] as Call[], target: (): THREE.WebGLRenderTarget | null => null, reads: 0 };
  const sig = (t: THREE.WebGLRenderTarget | null) => {
    const c = [...st.calls].reverse().find(x => x.target === t && x.what !== 'clear' && x.what !== 'clearDepth');
    return c ? c.what + (o.diff ? `|${c.fmt}|${c.ao}` : '') : 'kosong';
  };
  const gl = {
    FRAMEBUFFER: GL_FB, FRAMEBUFFER_COMPLETE: GL_COMPLETE, RGBA: 0x1908, FLOAT: 0x1406,
    checkFramebufferStatus: () => (o.complete ? GL_COMPLETE : 0),
    readPixels: (_x: number, _y: number, w: number, n: number, _f: number, _t: number, buf: Float32Array) => {
      st.reads++;
      let hsh = 7;
      for (const ch of sig(st.target())) hsh = (hsh * 31 + ch.charCodeAt(0)) % 65521;
      buf.fill(hsh, 0, w * n * 4);
    },
  };
  return { gl, st };
}
function aoSetup(o: { diff: boolean; complete: boolean }) {
  const { gl, st } = aoGl(o);
  const S = setup(ULTRA, false, gl);
  st.calls = S.calls; st.target = S.target;
  return { ...S, st };
}

describe('PostFX ULTRA — target AO satu kanal (O-04)', () => {
  const pdSrc = PoissonDenoiseShader.fragmentShader, blendSrc = GTAOBlendShader.fragmentShader;
  it('sumber three: GTAO & denoise menulis r = g = b (vec3 dari satu nilai), campur membaca .rgb & .a dari target denoise', () => {
    expect(GTAOShader.fragmentShader).toContain('#define FRAGMENT_OUTPUT vec4(vec3(ao), 1.)');
    expect(pdSrc).toContain('#define FRAGMENT_OUTPUT vec4(denoised, 1.)');
    expect(pdSrc).toContain('vec3 denoised = texel.rgb;');
    expect(blendSrc).toContain('gl_FragColor = vec4(mix(vec3(1.), texel.rgb, intensity), texel.a);');
    const pass = GTAO_PASS_SRC;
    expect(pass).toContain('this.gtaoRenderTarget = new WebGLRenderTarget( this.width, this.height, { type: HalfFloatType, depthBuffer: false } );');
    expect(pass).toContain('this.pdRenderTarget = this.gtaoRenderTarget.clone();');
    expect(pass).toContain('this.pdMaterial.uniforms.tDiffuse.value = this.gtaoRenderTarget.texture;');
    expect(pass).toContain('this.blendMaterial.uniforms.tDiffuse.value = this.pdRenderTarget.texture;');
    // clear target AO & denoise = putih, alpha 1 (R16F: r = 1, alpha baca = 1 → sama)
    expect(pass).toContain('this._renderPass( renderer, this.gtaoMaterial, this.gtaoRenderTarget, 0xffffff, 1.0 );');
    expect(pass).toContain('this._renderPass( renderer, this.pdMaterial, this.pdRenderTarget, 0xffffff, 1.0 );');
    // ukuran berubah → target yang SAMA di-resize (format R16F ikut bertahan)
    expect(pass).toContain('this.gtaoRenderTarget.setSize( width, height );');
    expect(pass).toContain('this.pdRenderTarget.setSize( width, height );');
  });
  it('aoSlimSources: jalur RGBA16F = shader three apa adanya (AO_RGB(t) → t.rgb); jalur R16F membaca .rrr; sumber berubah → galat', () => {
    const src = aoSlimSources(pdSrc, blendSrc);
    for (const f of [src.pd, src.blend]) expect(f.startsWith(AO_RGB_GLSL)).toBe(true);
    const expand = (f: string, sw: string) => f.slice(AO_RGB_GLSL.length).replace(/AO_RGB\((\w+)\)/g, `$1.${sw}`);
    expect(expand(src.pd, 'rgb')).toBe(pdSrc);
    expect(expand(src.blend, 'rgb')).toBe(blendSrc);
    const body = (f: string) => f.slice(AO_RGB_GLSL.length);   // tanpa dua #define di kepala
    expect(body(src.pd).match(/AO_RGB\(/g)!.length).toBe(3);
    expect(body(src.blend).match(/AO_RGB\(/g)!.length).toBe(1);
    expect(expand(src.pd, 'rrr')).not.toMatch(/texel\.rgb/);
    expect(() => aoSlimSources(pdSrc.replace('vec3 center = texel.rgb;', 'vec3 center = texel.xyz;'), blendSrc)).toThrow();
    expect(() => aoSlimSources(pdSrc, blendSrc.replace('texel.rgb', 'texel.xyz'))).toThrow();
    expect(() => aoSlimSources(pdSrc + '\nvec3 q = texel.rgb;', blendSrc)).toThrow();   // pembacaan AO baru yang tidak dikenal
  });
  it('awal: shader terpasang dengan AO_R16 = 0, target RGBA16F, belum diuji', () => {
    const { post, P } = setup(ULTRA);
    const g = P.gtao!;
    expect(post.aoSlimOk).toBeNull();
    expect(post.chain.aoSlim).toBe(false);
    expect(g.pdMaterial.defines.AO_R16).toBe(0);
    expect(g.blendMaterial.defines.AO_R16).toBe(0);
    expect(g.pdMaterial.fragmentShader.startsWith(AO_RGB_GLSL)).toBe(true);
    expect([g.gtaoRenderTarget.texture.format, g.pdRenderTarget.texture.format]).toEqual([THREE.RGBAFormat, THREE.RGBAFormat]);
  });
  it('uji mandiri identik → R16F dipakai: format, define, target dibuat ulang; frame berikut membaca AO R16F dengan .rrr', () => {
    const { post, P, frame, st } = aoSetup({ diff: false, complete: true });
    const g = P.gtao!, disposed: string[] = [];
    g.gtaoRenderTarget.addEventListener('dispose', () => disposed.push('gtao'));
    g.pdRenderTarget.addEventListener('dispose', () => disposed.push('pd'));
    const v0 = g.pdMaterial.version;
    expect(post.aoSelfTest()).toBe(true);
    expect(st.reads).toBeGreaterThan(0);
    expect(post.aoSlimOk).toBe(true);
    expect(post.chain.aoSlim).toBe(true);
    expect([g.gtaoRenderTarget.texture.format, g.pdRenderTarget.texture.format]).toEqual([THREE.RedFormat, THREE.RedFormat]);
    expect([g.pdMaterial.defines.AO_R16, g.blendMaterial.defines.AO_R16]).toEqual([1, 1]);
    expect(g.pdMaterial.version).toBeGreaterThan(v0);
    expect(disposed).toEqual(['gtao', 'pd']);
    const cs = frame(true), dn = one(cs, 'denoise'), bl = one(cs, 'aoblend');
    expect([dn.fmt, dn.ao, bl.fmt, bl.ao]).toEqual([THREE.RedFormat, 1, THREE.RedFormat, 1]);
    expect(post.aoSelfTest()).toBe(true);                   // sekali saja: hasil disimpan
    // saklar uji A/B: RGBA16F asli & kembali
    post.testAoLegacy(true);
    expect([g.gtaoRenderTarget.texture.format, g.pdMaterial.defines.AO_R16, post.chain.aoSlim]).toEqual([THREE.RGBAFormat, 0, false]);
    const cs2 = frame(true);
    expect([one(cs2, 'aoblend').fmt, one(cs2, 'aoblend').ao]).toEqual([THREE.RGBAFormat, 0]);
    post.testAoLegacy(false);
    expect([g.pdRenderTarget.texture.format, g.blendMaterial.defines.AO_R16, post.chain.aoSlim]).toEqual([THREE.RedFormat, 1, true]);
  });
  it('uji mandiri: kedua jalur dirender dari masukan yang sama ke DUA buffer berbeda (RGBA16F dulu, lalu R16F)', () => {
    const { post, P, st } = aoSetup({ diff: false, complete: true });
    st.calls.length = 0;
    post.aoSelfTest();
    const bl = st.calls.filter(c => c.what === 'aoblend'), cp = st.calls.filter(c => c.what === 'aocopy');
    expect(bl.map(c => [c.fmt, c.ao])).toEqual([[THREE.RGBAFormat, 0], [THREE.RedFormat, 1]]);
    expect(bl[0].target).toBe(P.main.renderTarget1);
    expect(bl[1].target).toBe(P.main.renderTarget2);
    expect(cp[0].tex).toBe(cp[1].tex);                      // masukan yang sama (putih 1×1)
    const img = cp[0].tex!.image as { width: number; height: number };
    expect([img.width, img.height]).toEqual([1, 1]);
  });
  it('uji mandiri beda / framebuffer R16F tidak lengkap → tetap RGBA16F (shader & target asli)', () => {
    for (const o of [{ diff: true, complete: true }, { diff: false, complete: false }]) {
      const { post, P, frame } = aoSetup(o);
      const g = P.gtao!;
      expect(post.aoSelfTest(), JSON.stringify(o)).toBe(false);
      expect(post.aoSlimOk).toBe(false);
      expect(post.chain.aoSlim).toBe(false);
      expect([g.gtaoRenderTarget.texture.format, g.pdRenderTarget.texture.format]).toEqual([THREE.RGBAFormat, THREE.RGBAFormat]);
      expect([g.pdMaterial.defines.AO_R16, g.blendMaterial.defines.AO_R16]).toEqual([0, 0]);
      post.testAoLegacy(false);                              // saklar uji tidak bisa memaksa R16F yang gagal
      expect(post.chain.aoSlim).toBe(false);
      const bl = one(frame(true), 'aoblend');
      expect([bl.fmt, bl.ao]).toEqual([THREE.RGBAFormat, 0]);
    }
  });
  it('HIGH (tanpa GTAO): uji mandiri AO tidak berbuat apa-apa', () => {
    const { post } = setup(HIGH);
    expect(post.aoSelfTest()).toBe(false);
    expect(post.aoSlimOk).toBeNull();
    expect(post.chain.aoSlim).toBe(false);
  });
});

// ── O-06 (2026-12-04): viewmodel ULTRA berkotak — isi pengisi, gambar viewmodel & resolve MSAA hanya di kotak layar viewmodel ──────
// Gambar identik dibuktikan di browser (skrip lokal pw/ab_vm.js: 3 map × 11 skenario × AO hidup/mati = 0 byte beda, kontrol negatif
// margin −80 & uji mandiri tamper 1/2 terdeteksi). Di sini: kotak PASTI memuat semua fragmen (sampel acak dalam volume mesh, termasuk
// yang memotong bidang dekat), semua yang tidak bisa dibatasi → layar penuh, urutan render & scissor tiap jalur, uji mandiri, sumber three.
const VW = 400, VH = 240;
function vmCam(w = VW, h = VH) { const c = new THREE.PerspectiveCamera(60, w / h, 0.01, 10); c.updateMatrixWorld(); return c; }
const _p4 = new THREE.Vector4(), _pv4 = new THREE.Matrix4();
/** Piksel fragmen titik dunia p (rumus viewport GPU), null = di luar frustum (GPU tidak menggambarnya). */
function pixelOf(cam: THREE.Camera, p: THREE.Vector3, w = VW, h = VH): [number, number] | null {
  _pv4.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
  _p4.set(p.x, p.y, p.z, 1).applyMatrix4(_pv4);
  const W4 = _p4.w;
  if (!(W4 > 0) || _p4.z < -W4 || _p4.z > W4 || _p4.x < -W4 || _p4.x > W4 || _p4.y < -W4 || _p4.y > W4) return null;
  return [(_p4.x / W4 * 0.5 + 0.5) * w, (_p4.y / W4 * 0.5 + 0.5) * h];
}
const inRect = (R: PixRect, [x, y]: [number, number]) => x >= R.x && x <= R.x + R.w && y >= R.y && y <= R.y + R.h;
function lcg(seed: number) { let s = seed >>> 0; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296); }
const rectOf = (scene: THREE.Scene, cam: THREE.Camera, skip: THREE.Object3D | null = null, margin = 2) =>
  vmScreenRect(scene, cam, VW, VH, skip, { x: 0, y: 0, w: 0, h: 0 }, margin);
const plainMat = new THREE.MeshLambertMaterial();
function boxMesh(sx: number, sy: number, sz: number, x: number, y: number, z: number, mat: THREE.Material | THREE.Material[] = plainMat) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), mat);
  m.position.set(x, y, z);
  return m;
}

describe('O-06 — vmScreenRect: kotak layar viewmodel (murni)', () => {
  it('memuat SEMUA titik yang tergambar: 300 scene acak (mesh berputar, bersarang, memotong bidang dekat, di belakang kamera)', () => {
    const rnd = lcg(0x51f0e6), cam = vmCam(), p = new THREE.Vector3(), pv = new THREE.Vector3();
    let seen = 0, crossing = 0, empty = 0, partial = 0;
    for (let s = 0; s < 300; s++) {
      const scene = new THREE.Scene(), meshes: THREE.Mesh[] = [];
      const n = 1 + Math.floor(rnd() * 4);
      for (let i = 0; i < n; i++) {
        const m = boxMesh(0.03 + rnd() * 0.5, 0.03 + rnd() * 0.5, 0.05 + rnd() * 1.2, rnd() * 1.4 - 0.7, rnd() * 1.0 - 0.6, rnd() * 1.6 - 1.3);
        m.rotation.set(rnd() * 6.3, rnd() * 6.3, rnd() * 6.3);
        if (rnd() < 0.4) {
          const g = new THREE.Group();
          g.position.set(rnd() * 0.2 - 0.1, rnd() * 0.2 - 0.1, rnd() * 0.2 - 0.1); g.rotation.set(rnd(), rnd(), rnd()); g.scale.setScalar(0.6 + rnd() * 0.8);
          g.add(m); scene.add(g);
        } else scene.add(m);
        meshes.push(m);
      }
      const R = rectOf(scene, cam);
      expect(R, `scene ${s}`).not.toBeNull();
      expect(R!.x).toBeGreaterThanOrEqual(0); expect(R!.y).toBeGreaterThanOrEqual(0);
      expect(R!.x + R!.w).toBeLessThanOrEqual(VW); expect(R!.y + R!.h).toBeLessThanOrEqual(VH);
      if (R!.w === 0) empty++;
      else if (R!.w < VW || R!.h < VH) partial++;
      for (const m of meshes) {
        const bb = new THREE.Box3().setFromBufferAttribute(m.geometry.getAttribute('position') as THREE.BufferAttribute);
        let front = 0, back = 0;
        for (let k = 0; k < 400; k++) {
          // sudut & rusuk lebih sering (tepi kotak = tempat kotak layar paling ketat)
          const t = () => { const u = rnd(); return u < 0.15 ? 0 : u > 0.85 ? 1 : rnd(); };
          p.set(bb.min.x + (bb.max.x - bb.min.x) * t(), bb.min.y + (bb.max.y - bb.min.y) * t(), bb.min.z + (bb.max.z - bb.min.z) * t())
            .applyMatrix4(m.matrixWorld);
          if (pv.copy(p).applyMatrix4(cam.matrixWorldInverse).z < -cam.near) front++; else back++;
          const px = pixelOf(cam, p);
          if (!px) continue;
          seen++;
          if (!(R!.w > 0 && inRect(R!, px))) expect.fail(`scene ${s}: titik ${px} di luar kotak ${JSON.stringify(R)}`);
        }
        if (front && back) crossing++;
      }
    }
    // uji tidak hampa: banyak titik tergambar, banyak mesh memotong bidang dekat, ada kotak kosong & kotak sebagian
    expect(seen).toBeGreaterThan(50000);
    expect(crossing).toBeGreaterThan(40);
    expect(empty).toBeGreaterThan(0);
    expect(partial).toBeGreaterThan(50);
  });

  it('ketat: mesh utuh di depan kamera → kotak = proyeksi 8 sudut, dibulatkan keluar + margin', () => {
    const cam = vmCam(), scene = new THREE.Scene(), m = boxMesh(0.12, 0.08, 0.3, 0.1, -0.08, -0.6);
    m.rotation.set(0.3, -0.5, 0.2);
    scene.add(m);
    const R = { ...rectOf(scene, cam)! };
    const xs: number[] = [], ys: number[] = [];
    const bb = new THREE.Box3().setFromBufferAttribute(m.geometry.getAttribute('position') as THREE.BufferAttribute);
    for (let k = 0; k < 8; k++) {
      const c = new THREE.Vector3(k & 1 ? bb.max.x : bb.min.x, k & 2 ? bb.max.y : bb.min.y, k & 4 ? bb.max.z : bb.min.z).applyMatrix4(m.matrixWorld);
      const px = pixelOf(cam, c)!;
      xs.push(px[0]); ys.push(px[1]);
    }
    const x0 = Math.floor(Math.min(...xs)) - 2, y0 = Math.floor(Math.min(...ys)) - 2;
    expect(R).toEqual({ x: x0, y: y0, w: Math.ceil(Math.max(...xs)) + 2 - x0, h: Math.ceil(Math.max(...ys)) + 2 - y0 });
    expect(R.w).toBeLessThan(VW / 2);
    // margin = pelebaran tepat (selama tidak terjepit tepi layar)
    const R5 = rectOf(scene, cam, null, 5)!;
    expect([R5.x, R5.y, R5.w, R5.h]).toEqual([R.x - 3, R.y - 3, R.w + 6, R.h + 6]);
  });

  it('lengan yang menembus bidang dekat (pisau/granat): kotak terbatas di pojok kanan bawah, bukan null / layar penuh', () => {
    const cam = vmCam(), scene = new THREE.Scene();
    scene.add(boxMesh(0.15, 0.15, 1.2, 0.25, -0.3, -0.05));   // z −0.65 … +0.55: sebagian di belakang kamera
    const R = rectOf(scene, cam)!;
    expect(R.w).toBeGreaterThan(0);
    expect(R.x).toBeGreaterThan(VW * 0.55);
    expect(R.x + R.w).toBe(VW);                                // terjepit tepi kanan (titik dekat bidang dekat keluar layar)
    expect(R.y).toBe(0);
    expect(R.y + R.h).toBeLessThan(VH * 0.35);
  });

  it('kosong: semua di belakang kamera / di luar layar → w = h = 0 (bukan null)', () => {
    const cam = vmCam();
    for (const m of [boxMesh(0.3, 0.3, 0.3, 0, 0, 0.5), boxMesh(0.1, 0.1, 0.1, -50, 0, -1), boxMesh(0.1, 0.1, 0.1, 0, 40, -1)]) {
      const scene = new THREE.Scene(); scene.add(m);
      expect(rectOf(scene, cam)).toEqual({ x: 0, y: 0, w: 0, h: 0 });
    }
    expect(rectOf(new THREE.Scene(), cam)).toEqual({ x: 0, y: 0, w: 0, h: 0 });
    // geometri tanpa verteks tidak menyumbang apa pun
    const s2 = new THREE.Scene(), g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([], 3));
    s2.add(new THREE.Mesh(g, plainMat));
    expect(rectOf(s2, cam)).toEqual({ x: 0, y: 0, w: 0, h: 0 });
  });

  it('tidak bisa dibatasi dengan aman → null (layar penuh)', () => {
    const cam = vmCam(), geo = () => new THREE.BoxGeometry(0.1, 0.1, 0.1);
    const ok = () => boxMesh(0.1, 0.1, 0.1, 0, 0, -0.5);
    function sceneOf(o: THREE.Object3D) { const s = new THREE.Scene(); s.add(ok(), o); return s; }
    const morph = ok(); morph.geometry.morphAttributes.position = [morph.geometry.getAttribute('position').clone() as THREE.BufferAttribute];
    const obr = ok(); obr.onBeforeRender = () => { /* menggeser diri saat digambar */ };
    const lod = new THREE.LOD(); lod.addLevel(ok(), 0);
    const matObr = new THREE.MeshLambertMaterial(); matObr.onBeforeRender = () => { /* tiruan */ };
    const matObc = new THREE.MeshLambertMaterial(); matObc.onBeforeCompile = () => { /* suntikan verteks tak dikenal */ };
    const disp = new THREE.MeshStandardMaterial({ displacementMap: new THREE.Texture() });
    const nan = ok(); (nan.geometry.getAttribute('position') as THREE.BufferAttribute).setX(3, NaN);
    const flat = new THREE.BufferGeometry(); flat.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1], 2));
    const cases: [string, () => THREE.Scene][] = [
      ['SkinnedMesh', () => sceneOf(new THREE.SkinnedMesh(geo(), plainMat))],
      ['InstancedMesh', () => sceneOf(new THREE.InstancedMesh(geo(), plainMat, 2))],
      ['Points', () => sceneOf(new THREE.Points(geo(), new THREE.PointsMaterial()))],
      ['Line', () => sceneOf(new THREE.Line(geo(), new THREE.LineBasicMaterial()))],
      ['Sprite', () => sceneOf(new THREE.Sprite(new THREE.SpriteMaterial()))],
      ['LOD', () => sceneOf(lod)],
      ['morph', () => sceneOf(morph)],
      ['onBeforeRender objek', () => sceneOf(obr)],
      ['onBeforeRender material', () => sceneOf(new THREE.Mesh(geo(), matObr))],
      ['onBeforeCompile tak dikenal', () => sceneOf(new THREE.Mesh(geo(), matObc))],
      ['ShaderMaterial', () => sceneOf(new THREE.Mesh(geo(), new THREE.ShaderMaterial()))],
      ['RawShaderMaterial', () => sceneOf(new THREE.Mesh(geo(), new THREE.RawShaderMaterial()))],
      ['displacementMap', () => sceneOf(new THREE.Mesh(geo(), disp))],
      ['array material', () => sceneOf(new THREE.Mesh(geo(), [plainMat, new THREE.ShaderMaterial()]))],
      ['posisi NaN', () => sceneOf(nan)],
      ['posisi 2 komponen', () => sceneOf(new THREE.Mesh(flat, plainMat))],
      ['latar scene', () => { const s = sceneOf(ok()); s.background = new THREE.Color(0); return s; }],
      ['override material', () => { const s = sceneOf(ok()); s.overrideMaterial = new THREE.MeshBasicMaterial(); return s; }],
      ['onBeforeRender scene', () => { const s = sceneOf(ok()); s.onBeforeRender = () => { /* tiruan */ }; return s; }],
    ];
    for (const [name, mk] of cases) expect(rectOf(mk(), cam), name).toBeNull();
  });

  it('yang aman tetap dibatasi: suntikan skin (kunci wskin1), array material biasa, subpohon tersembunyi, objek yang dilewati', () => {
    const cam = vmCam(), base = new THREE.Scene(), a = boxMesh(0.1, 0.1, 0.1, 0.05, 0, -0.5);
    base.add(a);
    const R0 = { ...rectOf(base, cam)! };
    const skin = new THREE.MeshStandardMaterial();
    skin.onBeforeCompile = () => { /* varying saja */ }; skin.customProgramCacheKey = () => 'wskin1';
    const s1 = new THREE.Scene(); s1.add(boxMesh(0.1, 0.1, 0.1, 0.05, 0, -0.5, skin));
    expect(rectOf(s1, cam)).toEqual(R0);
    const s2 = new THREE.Scene(); s2.add(boxMesh(0.1, 0.1, 0.1, 0.05, 0, -0.5, [plainMat, new THREE.MeshBasicMaterial()]));
    expect(rectOf(s2, cam)).toEqual(R0);
    // tersembunyi: isinya (bahkan yang tak didukung & jauh) tidak dihitung — three juga tidak menggambarnya
    const hid = new THREE.Group(); hid.visible = false;
    hid.add(new THREE.SkinnedMesh(new THREE.BoxGeometry(5, 5, 5), plainMat), boxMesh(1, 1, 1, -0.5, 0.5, -1));
    base.add(hid);
    expect(rectOf(base, cam)).toEqual(R0);
    const inv = boxMesh(0.1, 0.1, 0.1, -0.3, 0, -0.5); inv.visible = false; base.add(inv);
    expect(rectOf(base, cam)).toEqual(R0);
    // objek yang dilewati (kuad pengisi layar penuh)
    const fill = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial()); base.add(fill);
    expect(rectOf(base, cam)).toBeNull();
    expect(rectOf(base, cam, fill)).toEqual(R0);
    // objek di layer yang tidak dilihat kamera tetap dihitung (lebih lebar = aman)
    const lay = boxMesh(0.1, 0.1, 0.1, -0.2, 0, -0.5); lay.layers.set(3); base.add(lay);
    expect(rectOf(base, cam, fill)!.x).toBeLessThan(R0.x);
  });

  it('cache kotak geometri = isi GPU: berubah hanya bila versi atribut naik / atribut diganti (juga interleaved)', () => {
    const cam = vmCam(), scene = new THREE.Scene(), g = new THREE.BufferGeometry();
    const attr = new THREE.Float32BufferAttribute([0, 0, -0.5, 0.05, 0, -0.5, 0, 0.05, -0.5], 3);
    g.setAttribute('position', attr);
    scene.add(new THREE.Mesh(g, plainMat));
    const R1 = { ...rectOf(scene, cam)! };
    attr.array.set([-0.1, 0, -0.5], 0);                       // tanpa needsUpdate: GPU masih menggambar posisi lama
    expect(rectOf(scene, cam)).toEqual(R1);
    attr.needsUpdate = true;                                  // versi naik → GPU & kotak memakai posisi baru
    const R2 = { ...rectOf(scene, cam)! };
    expect(R2.x).toBeLessThan(R1.x);
    g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, -0.5, 0.05, 0, -0.5, 0, 0.05, -0.5], 3));
    expect(rectOf(scene, cam)).toEqual(R1);
    const ib = new THREE.InterleavedBuffer(new Float32Array([0, 0, -0.5, 9, 0.05, 0, -0.5, 9, 0, 0.05, -0.5, 9]), 4);
    g.setAttribute('position', new THREE.InterleavedBufferAttribute(ib, 3, 0));
    expect(rectOf(scene, cam)).toEqual(R1);
    ib.array[0] = -0.1; ib.needsUpdate = true;
    expect(rectOf(scene, cam)).toEqual(R2);
  });

  it('matriks: seperti awal renderer.render — scene.updateMatrixWorld bila otomatis, matriks apa adanya bila Engine sudah menghitung', () => {
    const cam = vmCam(), scene = new THREE.Scene(), m = boxMesh(0.1, 0.1, 0.1, 0, 0, -0.5);
    scene.add(m);
    const R1 = { ...rectOf(scene, cam)! };
    m.position.x += 0.1;                                      // tanpa updateMatrixWorld
    const R2 = { ...rectOf(scene, cam)! };
    expect(R2.x).toBeGreaterThan(R1.x);
    scene.matrixWorldAutoUpdate = false;                      // Engine.render: dihitung sendiri lebih dulu, three tidak menghitung ulang
    m.position.x += 0.1;
    expect(rectOf(scene, cam)).toEqual(R2);
    // kamera tanpa induk: diperbarui seperti di renderer.render
    cam.position.x = 0.1;
    expect(rectOf(scene, cam)!.x).toBeLessThan(R2.x);
  });
});

/** Mesh viewmodel tiruan di depan kamera viewmodel harness (60°, 400×240): kotak kecil di kanan bawah. */
function addVmBox(vmScene: THREE.Scene) { const m = boxMesh(0.06, 0.06, 0.2, 0.12, -0.1, -0.5); vmScene.add(m); return m; }
function rectOn(S: ReturnType<typeof setup>) { S.post.vmRectOk = true; S.post.testVmFull(false); return S; }

describe('O-06 — jalur viewmodel berkotak di rantai ULTRA (renderer tiruan)', () => {
  it('AO hidup: kedalaman, pengisi + viewmodel & resolve hanya di kotak; kotak disalin balik ke buffer AO; tanpa salinan resolve penuh', () => {
    const S = rectOn(setup(ULTRA)), { post, P, frame, vmScene } = S;
    addVmBox(vmScene);
    expect(post.chain.vmRect).toBe(true);
    const cs = frame(true), ms = P.ms!, blend = one(cs, 'aoblend'), vm = one(cs, 'vm+fill');
    const R = post.vmStats!.last;
    expect(R.w).toBeGreaterThan(0);
    expect(R.w * R.h).toBeLessThan(400 * 240 * 0.2);
    const box = [R.x, R.y, R.w, R.h];
    expect(vm).toMatchObject({ target: ms, sc: box });
    expect(vm.tex).toBe(blend.target!.texture);
    expect(cs[cs.indexOf(vm) - 1]).toMatchObject({ what: 'clearDepth', target: ms, sc: box });
    const back = one(cs, 'rectcopy');
    expect(back).toMatchObject({ target: blend.target, sc: box });
    expect(back.tex).toBe(ms.texture);
    expect(cs.indexOf(back)).toBe(cs.indexOf(vm) + 1);
    expect(cs.some(c => c.what === 'resolve')).toBe(false);
    expect(one(cs, 'bright').tex).toBe(blend.target!.texture);
    expect(one(cs, 'bloomadd').target).toBe(blend.target);
    expect(msaaWrites(cs)).toEqual(['scene', 'vm+fill']);
    // scissor dipulihkan; pass lain tanpa scissor
    expect([ms.scissorTest, blend.target!.scissorTest]).toEqual([false, false]);
    expect(cs.filter(c => c.sc).map(c => c.what)).toEqual(['clearDepth', 'vm+fill', 'rectcopy']);
    expect(post.vmStats!.frames).toEqual({ rect: 1, full: 0, empty: 0 });
    expect(P.vm.fill!.visible).toBe(false);
  });

  it('AO mati: viewmodel ber-scissor langsung di atas scene di ms, lalu salinan resolve penuh seperti biasa', () => {
    const S = rectOn(setup(ULTRA)), { post, P, frame, vmScene } = S;
    post.setSsao(false);
    addVmBox(vmScene);
    const cs = frame(true), ms = P.ms!, R = post.vmStats!.last, box = [R.x, R.y, R.w, R.h];
    expect(one(cs, 'vm')).toMatchObject({ target: ms, sc: box });
    expect(cs.some(c => c.what === 'rectcopy')).toBe(false);
    const res = one(cs, 'resolve');
    expect(res.tex).toBe(ms.texture);
    expect(res.sc).toBeNull();
    expect(msaaWrites(cs)).toEqual(['scene', 'vm']);
    expect(ms.scissorTest).toBe(false);
  });

  it('viewmodel tanpa fragmen (kosong / di belakang kamera): tidak ada render viewmodel sama sekali, gambar tetap di tempatnya', () => {
    const S = rectOn(setup(ULTRA)), { post, P, frame, vmScene } = S;
    const m = addVmBox(vmScene); m.position.z = 0.5;
    const cs = frame(true), blend = one(cs, 'aoblend');
    expect(cs.some(c => c.what.startsWith('vm') || c.what === 'rectcopy' || c.what === 'resolve')).toBe(false);
    expect(one(cs, 'bright').tex).toBe(blend.target!.texture);
    expect(post.vmStats!.frames.empty).toBe(1);
    // AO mati: gambar scene di ms → salinan resolve tetap jalan
    post.setSsao(false);
    const cs2 = frame(true);
    expect(cs2.some(c => c.what.startsWith('vm'))).toBe(false);
    expect(one(cs2, 'resolve').tex).toBe(P.ms!.texture);
  });

  it('objek yang tidak bisa dibatasi, kedalaman terbalik / logaritmik, XR → layar penuh (jalur lama)', () => {
    const fullPath = (S: ReturnType<typeof setup>) => {
      const cs = S.frame(true);
      expect(one(cs, 'vm+fill').sc).toBeNull();
      expect(one(cs, 'resolve').sc).toBeNull();
      expect(cs.some(c => c.what === 'rectcopy')).toBe(false);
    };
    const A = rectOn(setup(ULTRA)); addVmBox(A.vmScene);
    A.vmScene.add(new THREE.Points(new THREE.BoxGeometry(0.1, 0.1, 0.1), new THREE.PointsMaterial()));
    fullPath(A);
    expect(A.post.vmStats!.frames).toEqual({ rect: 0, full: 1, empty: 0 });
    for (const extra of [{ capabilities: { reversedDepthBuffer: true } }, { capabilities: { logarithmicDepthBuffer: true } },
      { xr: { isPresenting: true } }]) {
      const B = rectOn(setup(ULTRA)); addVmBox(B.vmScene);
      Object.assign(B.renderer, extra);
      fullPath(B);
    }
  });

  it('saklar uji: testVmFull & testExactBloom → layar penuh (chain.vmRect false); testVmMargin melebarkan kotak', () => {
    const S = rectOn(setup(ULTRA)), { post, frame, vmScene } = S;
    addVmBox(vmScene);
    frame(true);
    const R = { ...post.vmStats!.last };
    post.testVmFull(true);
    expect(post.chain.vmRect).toBe(false);
    expect(one(frame(true), 'vm+fill').sc).toBeNull();
    post.testVmFull(false);
    post.testExactBloom(true);
    expect(post.chain.vmRect).toBe(false);
    expect(one(frame(true), 'vm+fill').sc).toBeNull();
    post.testExactBloom(false);
    expect(post.chain.vmRect).toBe(true);
    post.testVmMargin(10);
    expect(one(frame(true), 'vm+fill').sc).toEqual([R.x - 8, R.y - 8, R.w + 16, R.h + 16]);
  });

  it('bawaan: belum diuji = layar penuh; HIGH tidak punya jalur berkotak', () => {
    const S = setup(ULTRA); addVmBox(S.vmScene);
    expect(S.post.vmRectOk).toBeNull();
    expect(S.post.chain.vmRect).toBe(false);
    expect(one(S.frame(true), 'vm+fill').sc).toBeNull();
    const H = setup(HIGH);
    expect(H.post.vmRectOk).toBe(false);
    expect(H.post.vmSelfTest()).toBe(false);
    expect(H.post.chain.vmRect).toBe(false);
    expect(H.post.vmStats).toBeNull();
  });
});

/** GL tiruan untuk vmSelfTest: same = semua target terbaca sama (uji lolos), false = isi tiap target berbeda (uji gagal). */
function vmGl(o: { complete: boolean; same: boolean }) {
  const ids = new WeakMap<object, number>();
  let next = 1, cur: () => THREE.WebGLRenderTarget | null = () => null;
  const gl = {
    FRAMEBUFFER: GL_FB, FRAMEBUFFER_COMPLETE: GL_COMPLETE, RGBA: 0x1908, FLOAT: 0x1406,
    checkFramebufferStatus: () => (o.complete ? GL_COMPLETE : 0),
    readPixels: (_x: number, _y: number, w: number, n: number, _f: number, _t: number, buf: Float32Array) => {
      const t = cur();
      if (t && !ids.has(t)) ids.set(t, next++);
      buf.fill(o.same ? 1 : (t ? ids.get(t)! : 0), 0, w * n * 4);
    },
  };
  return { gl, bind: (f: () => THREE.WebGLRenderTarget | null) => { cur = f; } };
}

describe('O-06 — uji mandiri vmSelfTest (renderer tiruan; identik bit per bit dibuktikan di browser)', () => {
  function selfSetup(o: { complete: boolean; same: boolean }) {
    const { gl, bind } = vmGl(o), S = setup(ULTRA, false, gl);
    bind(S.target);
    return S;
  }
  it('lolos → jalur berkotak dipakai; urutan: pola → MSAA → resolve dibanding salinan langsung, lalu 4 render ber-scissor', () => {
    const S = selfSetup({ complete: true, same: true }), { post, P, calls, renderer } = S;
    const pre = P.main.renderTarget2;
    renderer.setRenderTarget(pre); renderer.setClearColor(0x123456, 0.5); renderer.autoClear = true;
    calls.length = 0;
    expect(post.vmSelfTest()).toBe(true);
    expect(post.vmRectOk).toBe(true);
    expect(post.chain.vmRect).toBe(true);
    const cs = calls.filter(c => c.what !== 'clear' && c.what !== 'clearDepth');
    const copies = cs.filter(c => c.what === '?PostFXSelfCopy'), tris = cs.filter(c => c.what === 'scene:PostFXSelfTris');
    // (1) salinan pola ke Q, pola ke T (MSAA, sampel = ms), resolve T ke X
    const T = copies[1].target!;
    expect(T.samples).toBe(P.ms!.samples);
    expect(T.resolveDepthBuffer).toBe(false);
    expect(copies[0].target!.samples).toBe(0);
    expect(copies[0].tex).toBe(copies[1].tex);                // pola yang sama di kedua jalur (tanpa tamper)
    expect(copies[2].tex).toBe(T.texture);
    // (2) satu render penuh lalu 4 render ber-scissor ke T, tiap kali disalin & dibandingkan
    expect(tris.map(c => [c.target === T, c.sc])).toEqual([[true, null], [true, [13, 7, 61, 93]], [true, [64, 50, 64, 78]],
      [true, [0, 0, 128, 1]], [true, [101, 0, 1, 128]]]);
    const scClears = calls.filter(c => c.what === 'clear' && c.target === T && c.sc);
    expect(scClears.map(c => c.sc)).toEqual(tris.slice(1).map(c => c.sc));
    // keadaan renderer dipulihkan
    expect([S.target(), renderer.autoClear, ...S.cc()]).toEqual([pre, true, 0x123456, 0.5]);
    expect(T.scissorTest).toBe(false);
    // sekali saja
    calls.length = 0;
    expect(post.vmSelfTest()).toBe(true);
    expect(calls.length).toBe(0);
  });

  it('isi beda / framebuffer tidak lengkap → layar penuh; tamper (kontrol negatif) tidak mengubah hasil tersimpan', () => {
    for (const o of [{ complete: true, same: false }, { complete: false, same: true }]) {
      const { post } = selfSetup(o);
      expect(post.vmSelfTest(), JSON.stringify(o)).toBe(false);
      expect(post.vmRectOk).toBe(false);
      post.testVmFull(false);
      expect(post.chain.vmRect).toBe(false);
    }
    const { post, calls } = selfSetup({ complete: true, same: true });
    calls.length = 0;
    post.vmSelfTest(1);
    expect(post.vmRectOk).toBeNull();
    const cp = calls.filter(c => c.what === '?PostFXSelfCopy');
    expect(cp[0].tex).not.toBe(cp[1].tex);                    // tamper 1: jalur MSAA menerima pola yang diubah satu texel
    post.vmSelfTest(2);
    expect(post.vmRectOk).toBeNull();
    expect(post.vmSelfTest()).toBe(true);
  });

  it('target sementara uji dilepas', () => {
    const { post } = selfSetup({ complete: true, same: true });
    const proto = THREE.WebGLRenderTarget.prototype, orig = proto.dispose;
    let n = 0;
    proto.dispose = function (this: THREE.WebGLRenderTarget) { n++; return orig.call(this); };
    try { post.vmSelfTest(); } finally { proto.dispose = orig; }
    expect(n).toBe(4);
  });
});

describe('O-06 — asumsi sumber three.js & penyambungan', () => {
  it('resolve MSAA di akhir renderer.render = blit seukuran target tanpa menyentuh scissor (scissor GL membatasi blit)', () => {
    const r = T_RENDERER, t = T_TEXTURES;
    expect(r).toContain('if ( _currentRenderTarget !== null && _currentActiveMipmapLevel === 0 ) {');
    expect(r).toContain('textures.updateMultisampleRenderTarget( _currentRenderTarget );');
    const fn = t.slice(t.indexOf('function updateMultisampleRenderTarget( renderTarget ) {'), t.indexOf('function getRenderTargetSamples('));
    expect(fn.length).toBeGreaterThan(500);
    expect(fn).toContain('_gl.blitFramebuffer( 0, 0, width, height, 0, 0, width, height, mask, _gl.NEAREST );');
    expect(fn).not.toMatch(/scissor/i);
    expect(fn).toContain('if ( supportsInvalidateFramebuffer === true ) {');
    expect(t).toContain("const supportsInvalidateFramebuffer = typeof navigator === 'undefined' ? false : /OculusBrowser/g.test( navigator.userAgent );");
  });
  it('setRenderTarget memasang scissor target; clear tidak mematikan scissor; FullScreenQuad = satu renderer.render', () => {
    const r = T_RENDERER;
    expect(r).toContain('_currentScissor.copy( renderTarget.scissor );');
    expect(r).toContain('_currentScissorTest = renderTarget.scissorTest;');
    expect(r).toContain('state.scissor( _currentScissor );\n\t\t\tstate.setScissorTest( _currentScissorTest );');
    const clr = r.slice(r.indexOf('this.clear = function'), r.indexOf('this.clearColor = function'));
    expect(clr).toContain('_gl.clear( bits );');
    expect(clr).not.toMatch(/scissor/i);
    expect(r).toContain('if ( scene.matrixWorldAutoUpdate === true ) scene.updateMatrixWorld();');
    expect(r).toContain('if ( camera.parent === null && camera.matrixWorldAutoUpdate === true ) camera.updateMatrixWorld();');
    expect(r).toContain('if ( scene.isScene === true ) scene.onBeforeRender( _this, scene, camera, _currentRenderTarget );');
    expect(PASS_SRC).toContain('render( renderer ) {\n\n\t\trenderer.render( this._mesh, _camera );');
  });
  it('suntikan skin senjata (kunci wskin1) hanya meneruskan varying — tidak menggeser verteks', () => {
    const src = SKIN_SRC.replace(/\r\n/g, '\n');
    expect(src).toContain("m.customProgramCacheKey = () => 'wskin1';");
    const main = src.slice(src.indexOf('const VERT_MAIN = /* glsl */`') + 'const VERT_MAIN = /* glsl */`'.length);
    const body = main.slice(0, main.indexOf('`'));
    expect(body.trim()).toMatch(/^(vSk\w+ = \w+;\s*)+$/);
    expect(src).toContain(".replace('#include <begin_vertex>', `#include <begin_vertex>\\n${VERT_MAIN}`)");
    expect(src.match(/sh\.vertexShader =/g)).toHaveLength(1);
  });
  it('Engine: uji mandiri saat memuat map & status "viewmodel kotak" di F3 / kotak hitam', () => {
    const e = ENGINE_SRC.replace(/\r\n/g, '\n');
    expect(e).toContain('if (this.post.vmRectOk === null) this.post.vmSelfTest();');
    expect(e).toContain("if (p?.chain.vmRect) o.push('viewmodel kotak');");
  });
});

// ── O-11 (2026-12-04): komposit bloom di pass Output — blend aditif UnrealBloomPass (dan salinan resolve ULTRA) dilewati, Output
// menjumlah bloom sendiri dengan rumus yang lolos uji mandiri per perangkat. Gambar identik dibuktikan di browser (skrip lokal
// pw/ab_bloom.js: HIGH 7 map + ULTRA 4 map × 24 arah + menembak + ADS = 0 byte beda; kontrol negatif rumus 2/3/5/6 & uji mandiri tamper
// 1–4 terdeteksi; Iris Xe memilih rumus 4). Di sini: urutan & sumber tiap pass, saklar kembali ke jalur asli, logika uji mandiri (GL
// tiruan simbolik), sumber shader, emulasi blend (port JS = model eksak BigInt), data uji, sumber three yang diandalkan.
const bloomTex = (P: Internals) => P.bloom!.renderTargetsHorizontal[0].texture;
/** Renderer tiruan tidak menjalankan shader → hasil uji mandiri bloom ditandai lolos langsung, lalu pass ekor disinkronkan. */
function mergeBloom(post: PostFX) { post.bloomMergeOk = true; post.testBloomBlend(false); }
const noBloomMerge = (cs: Call[]) => cs.some(c => c.what === 'outputBloom' || c.what === 'tailBloom');

describe('O-11 — komposit bloom di Output: urutan & sumber pass', () => {
  it('awal (belum diuji): blend aditif asli, Output+bloom mati, chain.bloomMerge false', () => {
    for (const o of [HIGH, ULTRA]) {
      const { post, P, frame } = setup(o);
      expect(post.bloomMergeOk).toBeNull();
      expect(post.chain.bloomMerge).toBe(false);
      expect(P.outputBloom!.enabled).toBe(false);
      expect(!!P.tailBloom).toBe(!o.fxaa);
      const cs = frame(true);
      one(cs, 'bloomadd'); one(cs, 'output');
      expect(noBloomMerge(cs)).toBe(false);
    }
  });

  it('HIGH lolos: blend dilewati; Output+bloom membaca gambar (yang dulu menerima blend) + komposit mip bloom, lalu FXAA & grading', () => {
    const { post, P, frame } = setup(HIGH);
    mergeBloom(post);
    expect(post.chain.bloomMerge).toBe(true);
    const cs = draws(frame(true)), buf = one(cs, 'scene').target!;
    expect(cs.map(c => c.what).filter(w => !['blur', 'bloommix'].includes(w))).toEqual(['scene', 'vm', 'bright', 'outputBloom', 'fxaa', 'grade']);
    const ob = one(cs, 'outputBloom');
    expect(one(cs, 'bright').tex).toBe(buf.texture);
    expect(one(cs, 'bloommix').target).toBe(P.bloom!.renderTargetsHorizontal[0]);   // sumber blend asli = komposit mip terakhir
    expect(ob.tex).toBe(buf.texture);
    expect(ob.bt).toBe(bloomTex(P));
    expect(ob.target!.samples).toBe(0);
    expect(one(cs, 'fxaa').tex).toBe(ob.target!.texture);
    expect(cs[cs.length - 1]).toMatchObject({ what: 'grade', target: null });
  });

  it('HIGH ekor gabungan (FXAA+grading) + Output+bloom: Output+bloom lalu ekor', () => {
    const { post, frame } = setup(HIGH);
    post.mergedOk = true; post.merged = true; mergeBloom(post);
    expect(draws(frame(true)).map(c => c.what).filter(w => !['blur', 'bloommix'].includes(w)))
      .toEqual(['scene', 'vm', 'bright', 'outputBloom', 'tail']);
  });

  it('ULTRA lolos: salinan resolve & blend dilewati — bloom & Output+bloom membaca tekstur resolve ms langsung; ms tetap 2 render', () => {
    const { post, P, frame } = setup(ULTRA);
    mergeBloom(post);
    const cs = frame(true), ms = P.ms!;
    expect(msaaWrites(cs)).toEqual(['scene', 'vm+fill']);
    expect(cs.some(c => ['resolve', 'bloomadd', 'output'].includes(c.what))).toBe(false);
    expect(one(cs, 'bright').tex).toBe(ms.texture);
    const ob = one(cs, 'outputBloom'), d = draws(cs);
    expect(ob.tex).toBe(ms.texture);
    expect(ob.bt).toBe(bloomTex(P));
    expect(ob.target!.samples).toBe(0);
    expect(d[d.length - 1]).toMatchObject({ what: 'grade', target: null });
    expect(d[d.length - 1].tex).toBe(ob.target!.texture);
  });

  it('ULTRA ekor gabungan lolos: SATU pass Output+bloom+grading dari tekstur resolve ms langsung ke layar', () => {
    const { post, P, frame } = setup(ULTRA);
    post.mergedOk = true; post.merged = true; mergeBloom(post);
    const cs = draws(frame(true)), last = cs[cs.length - 1];
    expect(last).toMatchObject({ what: 'tailBloom', target: null });
    expect(last.tex).toBe(P.ms!.texture);
    expect(last.bt).toBe(bloomTex(P));
    expect(cs.some(c => ['resolve', 'bloomadd', 'output', 'outputBloom', 'grade', 'tail'].includes(c.what))).toBe(false);
    // viewmodel tersembunyi: bloom & ekor membaca buffer AO langsung
    const cs2 = draws(frame(false)), blend = one(cs2, 'aoblend');
    expect(one(cs2, 'bright').tex).toBe(blend.target!.texture);
    expect(cs2[cs2.length - 1]).toMatchObject({ what: 'tailBloom', target: null });
    expect(cs2[cs2.length - 1].tex).toBe(blend.target!.texture);
  });

  it('saklar kembali ke jalur asli: testBloomBlend, bloom dimatikan, uji gagal, rantai lama, bloom exact, ekor gabungan', () => {
    const asli = (cs: Call[], what = 'output') => { one(cs, 'bloomadd'); one(cs, what); expect(noBloomMerge(cs)).toBe(false); };
    {
      const { post, frame } = setup(HIGH);
      mergeBloom(post);
      post.testBloomBlend(true);
      asli(frame(true));
      expect(post.chain.bloomMerge).toBe(false);
      post.testBloomBlend(false);
      one(frame(true), 'outputBloom');
      post.setBloom(false);                                   // tanpa bloom: Output biasa
      const cs = frame(true);
      one(cs, 'output');
      expect(cs.some(c => ['bright', 'bloomadd', 'outputBloom'].includes(c.what))).toBe(false);
      expect(post.chain.bloomMerge).toBe(false);
      post.setBloom(true);
      one(frame(true), 'outputBloom');
    }
    {
      const { post, frame } = setup(HIGH);
      post.bloomMergeOk = false; post.testBloomBlend(false);   // uji gagal di perangkat ini
      asli(frame(true));
    }
    {
      const { post, P, frame } = setup(ULTRA);
      mergeBloom(post);
      post.testBloomBlend(true);
      const cs = frame(true);
      asli(cs);
      expect(one(cs, 'resolve').tex).toBe(P.ms!.texture);    // salinan resolve kembali (blend menulis ke salinan, bukan ke ms)
      post.testBloomBlend(false);
      expect(frame(true).some(c => c.what === 'resolve')).toBe(false);
      post.testLegacyChain(true);                              // rantai lama: blend asli ke buffer MSAA
      const lg = frame(true);
      asli(lg);
      expect(one(lg, 'bloomadd').target!.samples).toBe(4);
      post.testLegacyChain(false);
      one(frame(true), 'outputBloom');
      post.testExactBloom(true);                               // bloom exact: blend asli ke ms per sampel
      const ex = frame(true);
      asli(ex);
      expect(one(ex, 'bloomadd').target).toBe(P.ms);
      post.testExactBloom(false);
      one(frame(true), 'outputBloom');
      post.mergedOk = true; post.merged = true; post.testBloomBlend(true);
      asli(frame(true), 'tail');
      post.testBloomBlend(false);
      one(frame(true), 'tailBloom');
    }
  });

  it('preset tanpa bloom: tidak ada pass Output+bloom; uji mandiri langsung false tanpa render', () => {
    const { post, P, calls } = setup({ ...HIGH, bloom: false });
    expect(P.outputBloom).toBeNull();
    expect(P.tailBloom).toBeNull();
    calls.length = 0;
    expect(post.bloomSelfTest(false)).toBe(false);
    expect([post.bloomMergeOk, calls.length, post.chain.bloomMerge]).toEqual([false, 0, false]);
  });

  it('OutputGradePass: tBloom dari sumber tiap render (bloomOverride menang), rumus bisa diganti, nama material per jenis', () => {
    const { P, renderer, calls } = setup(HIGH);
    const t1 = new THREE.Texture(), t2 = new THREE.Texture(), rt = new THREE.WebGLRenderTarget(4, 4), rd = new THREE.WebGLRenderTarget(4, 4);
    let src = t1;
    const p = new OutputGradePass(null, () => src);
    expect([p.material.name, p.material.glslVersion, p.variant]).toEqual(['OutputBloomShader', THREE.GLSL3, 0]);
    calls.length = 0;
    p.render(renderer, rt, rd, 0, false);
    src = t2; p.render(renderer, rt, rd, 0, false);
    p.bloomOverride = t1; p.render(renderer, rt, rd, 0, false);
    const ds = calls.filter(c => c.what !== 'clear');
    expect(ds.map(c => (c.bt === t1 ? 1 : c.bt === t2 ? 2 : 0))).toEqual([1, 2, 1]);
    expect(ds.every(c => c.tex === rd.texture && c.target === rt)).toBe(true);
    const v0 = p.material.version;
    p.variant = 4;
    expect(p.variant).toBe(4);
    expect(p.material.fragmentShader).toBe(outputShaders({ bloom: true, variant: 4 }).fragmentShader);
    expect(p.material.version).toBeGreaterThan(v0);
    const grade = P.grade as unknown as ShaderPass;
    const g = new OutputGradePass(grade, () => t1, 1);
    expect(g.material.name).toBe('OutputGradeBloomShader');
    expect(g.material.fragmentShader).toBe(outputShaders({ grade: true, bloom: true, variant: 1 }).fragmentShader);
    expect(g.uniforms.uSat).toBe(grade.uniforms.uSat);       // uniform grading dipakai bersama (setelan berubah = ikut)
    const plain = new OutputGradePass(grade), fs = plain.material.fragmentShader;
    plain.variant = 4;                                        // tanpa bloom: rumus tidak berlaku
    expect([plain.variant, plain.material.fragmentShader, plain.uniforms.tBloom]).toEqual([0, fs, undefined]);
  });
});

/** GL tiruan SIMBOLIK untuk bloomSelfTest: isi tiap target = rumus yang dihitung ulang dari log renderer tiruan (salin = isi sumber,
 *  blend aditif = add(isi tujuan, isi sumber), Output = out<tm>(…), Output+bloom rumus v = out<tm>(add(gambar, bloom)) bila v ada di
 *  `good` (perangkat tempat rumus itu identik) atau out<tm>(badV(…)) bila tidak, grading/FXAA membungkus). readPixels mengisi penyangga
 *  dengan hash isi target yang sedang terikat → dua jalur "identik" ⇔ rumusnya sama. */
function bloomGl(o: { good: readonly number[]; complete?: boolean; fxaa: boolean }) {
  const st = { calls: [] as Call[], target: (): THREE.WebGLRenderTarget | null => null, reads: [] as string[] };
  const ids = new WeakMap<object, string>(), shaders = new Map<string, number>();
  let nid = 0;
  for (const grade of [false, true]) for (let v = 0; v <= 6; v++) shaders.set(outputShaders({ grade, bloom: true, variant: v }).fragmentShader, v);
  const content = () => {
    const cont = new Map<unknown, string>();
    const of = (t: THREE.Texture | null | undefined): string => {
      if (!t) return '∅';
      const c = cont.get(t);
      if (c !== undefined) return c;
      let id = ids.get(t);
      if (!id) ids.set(t, id = 'T' + ++nid);
      return id;
    };
    for (const c of st.calls) {
      if (c.what === 'clearDepth') continue;
      const k = c.target ? c.target.texture : 'kanvas', x = of(c.tex), tm = String(c.tm), m = c.mat as Mat | undefined;
      let v: string;
      if (c.what === 'clear') v = 'clear:' + String(c.extra);
      else if (c.what === '?PostFXSelfCopy') v = x;
      else if (c.what === 'bloomadd') v = `add(${cont.get(k) ?? '?'},${x})`;
      else if (c.what === 'output' || c.what === '?OutputShader') v = `out${tm}(${x})`;
      else if (c.what === 'tail') v = o.fxaa ? `grade(fxaa(${x}))` : `grade(out${tm}(${x}))`;
      else if (c.what === 'grade' || c.what === 'fxaa') v = `${c.what}(${x})`;
      else if (m?.uniforms?.tBloom) {
        const variant = shaders.get(m.fragmentShader) ?? -1;
        const sum = o.good.includes(variant) ? `add(${x},${of(c.bt)})` : `bad${variant}(${x},${of(c.bt)})`;
        v = m.name === 'OutputGradeBloomShader' ? `grade(out${tm}(${sum}))` : `out${tm}(${sum})`;
      } else v = `${c.what}<${x}>`;
      cont.set(k, v);
    }
    return cont;
  };
  const gl = {
    FRAMEBUFFER: GL_FB, FRAMEBUFFER_COMPLETE: GL_COMPLETE, RGBA: 0x1908, FLOAT: 0x1406, UNSIGNED_BYTE: 0x1401,
    checkFramebufferStatus: () => (o.complete === false ? 0 : GL_COMPLETE),
    readPixels: (_x: number, _y: number, w: number, n: number, _f: number, _t: number, buf: Float32Array | Uint8Array) => {
      const t = st.target(), s = content().get(t ? t.texture : 'kanvas') ?? 'kosong';
      st.reads.push(s);
      let h = 0x811c9dc5;
      for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
      if (buf instanceof Uint8Array) for (let i = 0; i < w * n * 4; i++) buf[i] = (h >>> ((i & 3) << 3)) & 255;
      else buf.fill(h >>> 8, 0, w * n * 4);
    },
  };
  return { gl, st };
}
function bloomSetup(o: Omit<PostOpts, 'prepass'>, dev: { good: readonly number[]; complete?: boolean }) {
  const { gl, st } = bloomGl({ ...dev, fxaa: o.fxaa });
  const S = setup(o, false, gl);
  st.calls = S.calls; st.target = S.target;
  return { ...S, st };
}

describe('O-11 — uji mandiri komposit bloom (GL tiruan simbolik)', () => {
  it('rumus pertama yang identik di perangkat dipakai (urut 0 → 1 → 4), disimpan; Output & ekor memakai rumus itu', () => {
    for (const o of [HIGH, ULTRA]) {
      for (const [good, want] of [[[0, 1, 4], 0], [[1, 4], 1], [[4], 4], [[4, 1], 1]] as const) {
        const { post, P, frame } = bloomSetup(o, { good });
        expect(post.bloomSelfTest(false), `${o.fxaa ? 'HIGH' : 'ULTRA'} ${good.join()}`).toBe(true);
        expect([post.bloomMergeOk, post.bloomVariant, P.outputBloom!.variant]).toEqual([true, want, want]);
        if (P.tailBloom) expect(P.tailBloom.variant).toBe(want);
        expect(post.chain).toMatchObject({ bloomMerge: true, bloomVariant: want });
        one(frame(true), 'outputBloom');
      }
    }
  });

  it('membandingkan sesuatu yang berarti: 4 pasangan data buatan × tanpa & dengan tone mapping, lalu gambar sungguhan yang memuat bloom', () => {
    for (const o of [HIGH, ULTRA]) {
      const { post, st } = bloomSetup(o, { good: [4] });
      expect(post.bloomSelfTest(false)).toBe(true);
      const sums = (tm: number) => new Set(st.reads.filter(s => s.startsWith(`out${tm}(add(`)).map(s => s.slice(0, s.indexOf(')'))));
      expect(sums(THREE.NoToneMapping).size).toBe(4);           // gambar normal + kecil × bloom seukuran + diperbesar
      expect(sums(THREE.ACESFilmicToneMapping).size).toBe(4);
      expect(st.reads.some(s => s.startsWith('grade(') && s.includes('bloommix<'))).toBe(true);   // kanvas: rantai sungguhan
      // data buatan (128×128): tanpa tone mapping lewat pass sementara, dengan tone mapping game lewat pass Output & Output+bloom
      // MILIK RANTAI (keadaan define/program yang benar-benar dipakai)
      const ran = (what: string, tm: THREE.ToneMapping) => st.calls.some(c => c.what === what && c.tm === tm && c.target?.width === 128);
      expect(ran('?OutputShader', THREE.NoToneMapping)).toBe(true);
      expect(ran('?OutputBloomShader', THREE.NoToneMapping)).toBe(true);
      expect(ran('output', THREE.ACESFilmicToneMapping)).toBe(true);
      expect(ran('outputBloom', THREE.ACESFilmicToneMapping)).toBe(true);
      // rumus yang gagal di perangkat dicoba lebih dulu & tertolak (0 dan 1 sebelum 4)
      expect(st.reads.some(s => s.includes('bad0('))).toBe(true);
      expect(st.reads.some(s => s.includes('bad1('))).toBe(true);
    }
  });

  it('ULTRA ekor gabungan: data buatan juga lewat ekor (RGBA8), gambar sungguhan lewat Output+bloom+grading ke kanvas', () => {
    const { post, st } = bloomSetup(ULTRA, { good: [4] });
    post.mergedOk = true; post.merged = true;
    st.calls.length = 0;
    expect(post.bloomSelfTest(false)).toBe(true);
    expect(st.calls.some(c => c.what === 'tailBloom' && c.target === null)).toBe(true);
    expect(st.calls.some(c => c.what === 'tailBloom' && c.target?.texture.type === THREE.UnsignedByteType)).toBe(true);
    expect(st.calls.some(c => c.what === 'tail' && c.target?.texture.type === THREE.UnsignedByteType)).toBe(true);
    expect(post.chain.bloomMerge).toBe(true);
  });

  it('tidak ada rumus yang identik / framebuffer uji tidak lengkap → blend asli, hasil false disimpan, saklar uji tidak bisa memaksa', () => {
    for (const o of [HIGH, ULTRA]) {
      for (const dev of [{ good: [] }, { good: [2, 3, 5, 6] }, { good: [0, 1, 4], complete: false }]) {
        const { post, P, frame } = bloomSetup(o, dev);
        expect(post.bloomSelfTest(false), JSON.stringify(dev)).toBe(false);
        expect([post.bloomMergeOk, post.bloomVariant, P.outputBloom!.variant, post.chain.bloomMerge]).toEqual([false, 0, 0, false]);
        if (P.tailBloom) expect(P.tailBloom.variant).toBe(0);
        const cs = frame(true);
        one(cs, 'bloomadd');
        expect(noBloomMerge(cs)).toBe(false);
        post.testBloomBlend(false);
        expect(post.chain.bloomMerge).toBe(false);
      }
    }
  });

  it('sekali saja (hasil tersimpan, tanpa render); tamper k memakai rumus kontrol negatif BLOOM_TAMPER[k] & tidak menyimpan apa pun', () => {
    const { post, st } = bloomSetup(HIGH, { good: [0, 1, 4] });
    expect(post.bloomSelfTest(false)).toBe(true);
    st.calls.length = 0;
    expect(post.bloomSelfTest(false)).toBe(true);
    expect(st.calls.length).toBe(0);
    for (const k of [1, 2, 3, 4]) {
      for (const [good, want] of [[[0, 1, 4], false], [[BLOOM_TAMPER[k]], true]] as const) {
        const { post: p, P, st: s } = bloomSetup(HIGH, { good });
        s.calls.length = 0;
        expect(p.bloomSelfTest(false, k), `tamper ${k} di perangkat ${good.join()}`).toBe(want);
        expect([p.bloomMergeOk, p.bloomVariant, P.outputBloom!.variant, p.chain.bloomMerge]).toEqual([null, 0, 0, false]);
        expect(s.calls.some(c => c.what === 'outputBloom')).toBe(false);   // pass sementara, bukan pass rantai
      }
    }
  });

  it('keadaan renderer, pass, bloom & uniform dipulihkan; semua target & material sementara dilepas, milik rantai tidak', () => {
    for (const good of [[4], []]) {
      const S = bloomSetup(ULTRA, { good });
      const { post, P, renderer, calls } = S;
      S.frame(true);
      const ownT = new Set(calls.map(c => c.target)), ownM = new Set(calls.map(c => c.mat));
      [P.outputBloom!.material, P.tailBloom!.material, P.output.material, P.tail.material].forEach(m => ownM.add(m));
      const pre = new THREE.WebGLRenderTarget(4, 4);
      renderer.setRenderTarget(pre); renderer.setClearColor(0x123456, 0.5); renderer.autoClear = true;
      post.setBloom(false);                                    // bloom dimatikan saat uji: tetap mati sesudahnya
      const en = P.main.passes.map(p => p.enabled), cu = P.bloom!.copyUniforms.tDiffuse.value;
      const goneT = new Set<unknown>(), goneM = new Set<unknown>();
      const pt = THREE.WebGLRenderTarget.prototype, pm = THREE.Material.prototype, ot = pt.dispose, om = pm.dispose;
      pt.dispose = function (this: THREE.WebGLRenderTarget) { goneT.add(this); return ot.call(this); };
      pm.dispose = function (this: THREE.Material) { goneM.add(this); return om.call(this); };
      calls.length = 0;
      try { post.bloomSelfTest(false); } finally { pt.dispose = ot; pm.dispose = om; }
      expect([S.target(), renderer.autoClear, ...S.cc(), renderer.toneMapping, renderer.outputColorSpace])
        .toEqual([pre, true, 0x123456, 0.5, THREE.ACESFilmicToneMapping, THREE.SRGBColorSpace]);
      expect(P.bloom!.enabled).toBe(false);
      expect(P.bloom!.copyUniforms.tDiffuse.value).toBe(cu);
      expect([P.outputBloom!.bloomOverride, P.tailBloom!.bloomOverride]).toEqual([null, null]);
      expect(P.main.passes.map(p => p.enabled)).toEqual(en);
      const tempT = [...new Set(calls.map(c => c.target))].filter(t => t && !ownT.has(t));
      const tempM = [...new Set(calls.map(c => c.mat))].filter(m => m && !ownM.has(m));
      // 9 target data; bila rumus lolos data buatan: + 2 RGBA8 (ekor) + penyangga & salinan gambar sungguhan
      expect(tempT.length).toBeGreaterThanOrEqual(good.length ? 13 : 9);
      expect(tempT.filter(t => !goneT.has(t))).toEqual([]);
      expect(tempM.length).toBeGreaterThanOrEqual(3);          // salin + Output pembanding + Output+bloom pembanding
      expect(tempM.filter(m => !goneM.has(m))).toEqual([]);
      expect([...ownT].filter(t => goneT.has(t))).toEqual([]);
      expect([...ownM].filter(m => goneM.has(m))).toEqual([]);
      post.setBloom(true);
      expect(post.chain.bloomMerge).toBe(good.length > 0);
    }
  });
});

// Port JS baris per baris dari swBlendAdd (blendEmuGlsl): aritmetika fp32 lewat Math.fround & pola bit. Penjaga di bawah memastikan
// GLSL masih berisi baris-baris yang di-port. (Port ini juga dicocokkan dengan hasil blend perangkat keras Iris Xe — skrip lokal
// pw/port_check.js & port_check3.js: 6 × 64 ribu nilai uji mandiri + 262 ribu nilai sumber fp32 2^-35…2^-23 bertanda campur = 0 beda.)
const _bf = new Float32Array(1), _bu = new Uint32Array(_bf.buffer);
const bitsOf = (x: number) => { _bf[0] = x; return _bu[0]; };
const fromBits = (u: number) => { _bu[0] = u >>> 0; return _bf[0]; };
function swBlendAdd(d: number, b: number): number {
  const ub = bitsOf(b), ud = bitsOf(d);
  if ((ub & 0x7f800000) === 0x7f800000 || (ud & 0x7f800000) === 0x7f800000) return Math.fround(d + b);
  const eb = (ub >>> 23) & 255;
  const ut = eb > 98 ? (ub & (0xffffffff << Math.min(23, Math.max(9, 122 - eb)))) >>> 0 : (ub & 0x80000000) >>> 0;
  const t = fromBits(ut);
  const ex = Math.max((ud >>> 23) & 255, (ut >>> 23) & 255);
  if (ex > 142) return Math.fround(d + t);
  const E = Math.max(ex - 127, -14);
  const sc = fromBits((143 - E) << 23), g = fromBits((E + 111) << 23);
  const fd = Math.fround(Math.abs(d) * sc), ft = Math.fround(Math.abs(t) * sc);
  const id = Math.trunc(fd), it = Math.trunc(ft);
  const sd = ud >>> 31 !== 0, st = ut >>> 31 !== 0;
  let R: number, s: boolean;
  if (sd === st) { R = id + it; s = sd; }
  else if (fd >= ft) { R = id - it - (ft !== it ? 1 : 0); s = sd; }
  else { R = it - id - (fd !== id ? 1 : 0); s = st; }
  if (R === 0) return Math.fround(d + t);
  const k = Math.max(E - 143 + (bitsOf(R) >>> 23), -14) - E + 6;
  if (k > 0) {
    const low = R & ((1 << k) - 1);
    R -= low;
    if (k >= 5 && low >>> (k - 5) === 31) R += 1 << k;
  }
  const r = Math.min(Math.fround(R * g), 65504);
  return s ? -r : r;
}
function swBlendAdd4(d: number[], b: number[]): number[] {
  return b.every(x => x === 0) ? d.map((x, i) => Math.fround(x + b[i])) : d.map((x, i) => swBlendAdd(x, b[i]));
}
/** Model unit blend terukur (Iris Xe / ANGLE D3D11, 2026-12-04) — BigInt eksak, ditulis langsung dari uraian model (bukan dari GLSL):
 *  sumber fp32 dipotong ke 15 bit signifikan di grid ≥ 2^-28, jumlah eksak dibulatkan ke terdekat (seri → genap) pada 1/16 ulp fp16
 *  hasil (eksponen dijepit −14), lalu RTZ ke fp16, luap → ±65504; jumlah tepat nol / Inf / NaN = penjumlahan IEEE. */
function blendModel(d: number, b: number): number {
  if (!Number.isFinite(d) || !Number.isFinite(b)) return Math.fround(d + b);
  const big = (x: number) => {
    const u = bitsOf(x), e = (u >>> 23) & 255, m = u & 0x7fffff;
    return { neg: u >>> 31 === 1, v: BigInt(e ? m | 0x800000 : m) << BigInt(e ? e - 1 : 0) };   // |x| · 2^149
  };
  const lg = (v: bigint) => v.toString(2).length - 1 - 149;    // floor(log2) nilai v / 2^149 (v > 0)
  const D = big(d), B = big(b);
  let t = B.v;
  if (t > 0n) { const q = 1n << BigInt(Math.max(lg(t) - 14, -28) + 149); t = (t / q) * q; }
  const S = (D.neg ? -D.v : D.v) + (B.neg ? -t : t);
  if (S === 0n) return Math.fround(d + (B.neg ? -1 : 1) * Number(t) * 2 ** -149);
  const mag = S < 0n ? -S : S, e = Math.max(lg(mag), -14);
  const ulp = 1n << BigInt(e - 10 + 149), sub = ulp >> 4n, half = sub >> 1n;
  let q = mag / sub;
  const rem = mag - q * sub;
  if (rem > half || (rem === half && (q & 1n) === 1n)) q += 1n;
  const r = Math.min(Number((q / 16n) * ulp) * 2 ** -149, 65504);
  return S < 0n ? -r : r;
}
const halfVal = (h: number) => {
  const s = h & 0x8000 ? -1 : 1, e = (h >> 10) & 31, m = h & 1023;
  if (e === 31) return m ? NaN : s * Infinity;
  return s * (e ? (1 + m / 1024) * 2 ** (e - 15) : m * 2 ** -24);
};

describe('O-11 — rumus komposit & emulasi blend (murni)', () => {
  it('rumus: 0/1/4 dicoba urut, 2/3/5/6 = kontrol negatif (tamper 1–4); baris komposit per rumus', () => {
    expect(BLOOM_VARIANTS).toEqual([0, 1, 4]);
    expect(Object.entries(BLOOM_TAMPER)).toEqual([['1', 2], ['2', 3], ['3', 5], ['4', 6]]);
    for (const v of Object.values(BLOOM_TAMPER)) expect(BLOOM_VARIANTS).not.toContain(v);
    expect(bloomAddLine(0)).toBe('gl_FragColor = swF16( texture( tDiffuse, vUv ) + texture( tBloom, vUv ) );');
    expect(bloomAddLine(1)).toBe('gl_FragColor = swF16( texture( tDiffuse, vUv ) + swF16( texture( tBloom, vUv ) ) );');
    expect(bloomAddLine(2)).toBe('gl_FragColor = texture( tDiffuse, vUv ) + texture( tBloom, vUv );');
    expect(bloomAddLine(3)).toBe('gl_FragColor = swF16( texture( tDiffuse, vUv ) + texture( tBloom, vUv + 0.25 / vec2( textureSize( tBloom, 0 ) ) ) );');
    for (const v of [4, 5, 6]) expect(bloomAddLine(v)).toBe('gl_FragColor = swBlendAdd4( texture( tDiffuse, vUv ), texture( tBloom, vUv ) );');
  });

  it('outputShaders: komposit menggantikan baris baca gambar OutputShader; tBloom & emulasi sebelum main(); tanpa findMSB (GLSL ES 3.00)', () => {
    const base = outputShaders().fragmentShader;
    expect(base).toContain('gl_FragColor = texture( tDiffuse, vUv );');
    expect(base).not.toContain('tBloom');
    for (const grade of [false, true]) {
      for (let v = 0; v <= 6; v++) {
        const fs = outputShaders({ bloom: true, grade, variant: v }).fragmentShader, main = fs.lastIndexOf('void main()'), emu = v >= 4;
        expect(fs).not.toContain('gl_FragColor = texture( tDiffuse, vUv );');
        expect(fs.indexOf(bloomAddLine(v))).toBeGreaterThan(main);
        expect(fs.match(/uniform highp sampler2D tBloom;/g)).toHaveLength(1);
        expect(fs.indexOf('uniform highp sampler2D tBloom;')).toBeLessThan(main);
        expect(fs).not.toMatch(/findMSB/);
        expect(fs.includes('precision highp int;')).toBe(emu);
        expect(fs.includes('vec4 swBlendAdd4(')).toBe(emu);
        if (emu) {
          expect(fs).toContain(blendEmuGlsl(v !== 6, v !== 5));
          expect(fs.indexOf('vec4 swBlendAdd4(')).toBeLessThan(main);
        }
        expect(fs.includes('swGrade(')).toBe(grade);
      }
      // komposit hanya MENYISIPKAN: selebihnya sumber yang sama dengan Output / ekor gabungan sebelum O-11
      const b0 = outputShaders({ grade, bloom: true, variant: 0 }).fragmentShader;
      expect(b0.replace('uniform highp sampler2D tBloom;\n', '').replace(bloomAddLine(0), 'gl_FragColor = texture( tDiffuse, vUv );'))
        .toBe(outputShaders({ grade }).fragmentShader);
    }
    // kontrol negatif 5 = tanpa aturan naik 31/32, 6 = tanpa pemotongan sumber
    expect(blendEmuGlsl(true, false)).not.toContain('R += 1u << uint( k );');
    expect(blendEmuGlsl(false, true)).toContain('uint ut = ub;');
  });

  it('penjaga: GLSL emulasi berisi baris-baris yang di-port ke JS', () => {
    const g = blendEmuGlsl();
    for (const line of [
      'if ( ( ub & 0x7f800000u ) == 0x7f800000u || ( ud & 0x7f800000u ) == 0x7f800000u ) return d + b;',
      'uint eb = ( ub >> 23u ) & 255u;',
      'uint ut = eb > 98u ? ub & ( 0xffffffffu << uint( clamp( 122 - int( eb ), 9, 23 ) ) ) : ub & 0x80000000u;',
      'uint ex = max( ( ud >> 23u ) & 255u, ( ut >> 23u ) & 255u );',
      'if ( ex > 142u ) return d + t;',
      'int E = max( int( ex ) - 127, -14 );',
      'float sc = uintBitsToFloat( uint( 143 - E ) << 23u ), g = uintBitsToFloat( uint( E + 111 ) << 23u );',
      'float fd = abs( d ) * sc, ft = abs( t ) * sc;',
      'uint id = uint( fd ), it = uint( ft ), R;',
      'if ( sd == st ) { R = id + it; s = sd; }',
      'else if ( fd >= ft ) { R = id - it - uint( ft != float( it ) ); s = sd; }',
      'else { R = it - id - uint( fd != float( id ) ); s = st; }',
      'if ( R == 0u ) return d + t;',
      'int k = max( E - 143 + int( floatBitsToUint( float( R ) ) >> 23u ), -14 ) - E + 6;',
      'uint low = R & ( ( 1u << uint( k ) ) - 1u );',
      'if ( k >= 5 && ( low >> uint( k - 5 ) ) == 31u ) R += 1u << uint( k );',
      'float r = min( float( R ) * g, 65504.0 );',
      'if ( all( equal( b, vec4( 0.0 ) ) ) ) return d + b;',
      'return vec4( swBlendAdd( d.x, b.x ), swBlendAdd( d.y, b.y ), swBlendAdd( d.z, b.z ), swBlendAdd( d.w, b.w ) );',
    ]) expect(g).toContain(line);
  });

  it('emulasi = model unit blend eksak: fp16 × fp32 acak, pembatalan, batas 31/32, sumber sangat kecil, luap, nol & tak hingga', () => {
    let seed = 0xb10e;
    const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
    const ri = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
    const f16 = (eMax = 30) => halfVal((rnd() < 0.5 ? 0x8000 : 0) | (ri(0, eMax) << 10) | ri(0, 1023));
    const f32 = (ebLo: number, ebHi: number) => fromBits(((rnd() < 0.5 ? 1 : 0) << 31 | ri(ebLo, ebHi) << 23 | ri(0, 0x7fffff)) >>> 0);
    const pairs: [number, number][] = [];
    for (let i = 0; i < 60000; i++) pairs.push([f16(), f32(90, 142)]);                 // umum (|b| < 65536)
    for (let i = 0; i < 30000; i++) {                                                  // pembatalan & bilinear: b ≈ −d ± sedikit
      const d = f16(), w = ri(1, 63) / 64;
      pairs.push([d, Math.fround(-d * w - (1 - w) * f16())], [d, Math.fround(-d + d * ri(-64, 64) * 2 ** -14)]);
    }
    for (let i = 0; i < 30000; i++) {                                                  // jumlah tepat di sekitar 31/32 ulp
      const d = f16(29), e = Math.max(Math.floor(Math.log2(Math.abs(d) || 2 ** -24)), -14), u = 2 ** (e - 10);
      pairs.push([d, Math.fround(Math.sign(d || 1) * u * (31 / 32 + ri(-3, 3) * 2 ** -12))]);
    }
    for (let i = 0; i < 30000; i++) pairs.push([f16(3), f32(92, 104)]);                // sumber sangat kecil (2^-35 … 2^-23)
    for (let i = 0; i < 5000; i++) pairs.push([halfVal(0x7800 | ri(0, 0x3ff)), Math.fround(ri(1, 4096) * 2 ** ri(0, 4))]);   // luap
    for (const d of [0, -0, 2 ** -24, -(2 ** -24), 1, -1, 65504, -65504, Infinity, -Infinity])
      for (const b of [0, -0, 2 ** -28, -(2 ** -28), 2 ** -29, 1, -1, 65504, Infinity, -Infinity]) pairs.push([d, b]);
    let bad = 0;
    const ex: unknown[] = [];
    for (const [d, b] of pairs) {
      const p = swBlendAdd(d, b), m = blendModel(d, b);
      if (!Object.is(p, m)) { bad++; if (ex.length < 5) ex.push({ d, b, port: p, model: m }); }
    }
    expect(bad, JSON.stringify(ex)).toBe(0);
    expect(pairs.length).toBeGreaterThan(180000);
  });

  it('jalur cepat tanpa bloom (b = ±0 di keempat kanal) = jumlah IEEE = model; satu kanal bukan nol → emulasi per kanal', () => {
    let bad = 0;
    for (let h = 0; h < 0x10000; h++) {
      const d = halfVal(h);
      if (Number.isNaN(d)) continue;
      for (const z of [0, -0]) if (!Object.is(Math.fround(d + z), blendModel(d, z))) bad++;
    }
    expect(bad).toBe(0);
    const d = [0.5, -0, 3, 2 ** -24];
    expect(swBlendAdd4(d, [0, -0, 0, -0])).toEqual([0.5, -0, 3, 2 ** -24]);
    expect(swBlendAdd4(d, [0, 0, 0, 2 ** -28]).map((x, i) => Object.is(x, blendModel(d[i], [0, 0, 0, 2 ** -28][i])))).toEqual([true, true, true, true]);
  });

  it('bloomTestData: tetap (sama di semua perangkat), ukuran, scene = semua pola fp16 kecuali NaN, set kecil di eksponen kecil', () => {
    const a = bloomTestData(), b = bloomTestData();
    for (const k of ['scene', 'near', 'wide', 'tscene', 'tnear', 'twide'] as const) expect(a[k]).toEqual(b[k]);
    for (const k of ['scene', 'near', 'tscene', 'tnear'] as const) expect(a[k].length).toBe(128 * 128 * 4);
    expect([a.wide.length, a.twide.length]).toEqual([32 * 32 * 4, 32 * 32 * 4]);
    const nan16 = (h: number) => (h & 0x7c00) === 0x7c00 && (h & 0x3ff) !== 0, exp = (h: number) => (h >> 10) & 31;
    const seen = new Set(a.scene);
    let miss = 0;
    for (let h = 0; h < 0x10000; h++) if (seen.has(h) === nan16(h)) miss++;
    expect(miss).toBe(0);
    for (const k of ['near', 'wide', 'tscene', 'tnear', 'twide'] as const) expect(a[k].some(nan16), k).toBe(false);
    expect(Math.min(...a.wide.map(exp))).toBe(1);
    expect(Math.max(...a.wide.map(exp))).toBe(29);
    for (const [k, eMax] of [['tscene', 4], ['tnear', 3], ['twide', 3]] as const) {
      const xs = Array.from(a[k]);
      expect(Math.max(...xs.map(exp)), k).toBe(eMax);
      expect(xs.some(h => exp(h) === 0 && (h & 0x3ff) !== 0), k).toBe(true);        // subnormal
      expect(xs.some(h => h & 0x8000) && xs.some(h => !(h & 0x8000)), k).toBe(true);  // tanda campur
    }
  });
});

describe('O-11 — asumsi sumber three.js & penyambungan', () => {
  it('UnrealBloomPass: blend aditif = render TERAKHIR (CopyShader dari renderTargetsHorizontal[0] ke readBuffer), tanpa swap', () => {
    const s = BLOOM_PASS_SRC;
    const at = s.indexOf('this.blendMaterial = new ShaderMaterial( {'), def = s.slice(at, s.indexOf('} );', at));
    for (const x of ['uniforms: this.copyUniforms,', 'fragmentShader: CopyShader.fragmentShader,', 'premultipliedAlpha: true,',
      'blending: AdditiveBlending,', 'depthTest: false,', 'depthWrite: false,']) expect(def).toContain(x);
    expect(s).toContain('this.needsSwap = false;');
    expect(s).toContain('renderer.setRenderTarget( this.renderTargetsHorizontal[ 0 ] );\n\t\trenderer.clear();\n\t\tthis._fsQuad.render( renderer );');
    expect(s).toContain('gl_FragColor = vec4( bloom, bloomAlpha );');
    expect(s).toContain('const renderTargetHorizontal = new WebGLRenderTarget( resx, resy, { type: HalfFloatType, depthBuffer: false } );');
    const blend = s.slice(s.indexOf('// Blend it additively over the input texture'), s.indexOf('// Restore renderer settings'));
    expect(blend).toContain("this._fsQuad.material = this.blendMaterial;\n\t\tthis.copyUniforms[ 'tDiffuse' ].value = this.renderTargetsHorizontal[ 0 ].texture;");
    expect(blend).toContain('renderer.setRenderTarget( readBuffer );\n\t\t\tthis._fsQuad.render( renderer );');
    const rest = s.slice(s.indexOf('// Restore renderer settings'), s.indexOf('_getSeparableBlurMaterial( kernelRadius ) {'));
    expect(rest).not.toContain('render(');                 // sesudah blend tidak ada render lagi → aman dilewati
  });
  it('CopyShader = opacity × texel (opacity 1); premultiplied + AdditiveBlending = blendFunc(ONE, ONE), FUNC_ADD → tujuan = gambar + bloom', () => {
    expect(COPY_SHADER_SRC).toContain("'opacity': { value: 1.0 }");
    expect(COPY_SHADER_SRC).toContain('gl_FragColor = opacity * texel;');
    const pm = T_STATE.slice(T_STATE.indexOf('if ( premultipliedAlpha ) {'));
    expect(pm.slice(0, pm.indexOf('case SubtractiveBlending:'))).toMatch(/case AdditiveBlending:\s*gl\.blendFunc\( gl\.ONE, gl\.ONE \);/);
    expect(T_STATE).toContain('gl.blendEquation( gl.FUNC_ADD );');
  });
  it('OutputPass: tDiffuse = readBuffer.texture tiap render; define tone mapping dibangun ulang saat tone mapping / ruang warna berubah', () => {
    expect(OUTPUT_PASS_SRC).toContain("this.uniforms[ 'tDiffuse' ].value = readBuffer.texture;");
    expect(OUTPUT_PASS_SRC).toContain('if ( this._outputColorSpace !== renderer.outputColorSpace || this._toneMapping !== renderer.toneMapping ) {');
    expect(OUTPUT_PASS_SRC).toContain('this.material.defines = {};');
  });
  it('Engine: uji mandiri bloom sesudah uji ekor gabungan saat memuat map; status "bloom di Output" di F3 / kotak hitam', () => {
    const e = ENGINE_SRC.replace(/\r\n/g, '\n');
    expect(e).toContain('if (this.post.bloomMergeOk === null) this.post.bloomSelfTest(false);');
    expect(e.indexOf('this.post.selfTest(false);')).toBeLessThan(e.indexOf('this.post.bloomSelfTest(false);'));
    expect(e).toContain("if (p?.chain.bloomMerge) o.push('bloom di Output');");
  });
});
