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
import { chainPlan, FILL_FRAG, FILL_ORDER, PostFX, scaledSize, type PostOpts } from '../src/core/PostFX';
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
    renderTargetBright: THREE.WebGLRenderTarget } | null;
  output: { material: Mat }; grade: { material: Mat }; tail: { material: Mat }; fxaa: { material: Mat } | null;
  vm: Pass & { fill?: THREE.Mesh }; resolveCopy: { mat: Mat } | null;
}

interface Call { target: THREE.WebGLRenderTarget | null; what: string; tex: THREE.Texture | null; extra?: unknown }

/** Renderer tiruan: cukup untuk EffectComposer + pass three (RenderPass, GTAOPass, UnrealBloomPass, OutputPass, ShaderPass). */
function setup(opts: Omit<PostOpts, 'prepass'>, withPrepass = false) {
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
  const r = {
    autoClear: false, autoClearColor: true, autoClearDepth: true, autoClearStencil: true,
    toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 1.4, outputColorSpace: THREE.SRGBColorSpace,
    state: { buffers: { stencil: { setTest() { /* tiruan */ }, setFunc() { /* tiruan */ } } } },
    getPixelRatio: () => 1,
    getSize: (v: THREE.Vector2) => v.set(w, h),
    getDrawingBufferSize: (v: THREE.Vector2) => v.set(w, h),
    getRenderTarget: () => target,
    setRenderTarget: (t: THREE.WebGLRenderTarget | null) => { target = t; },
    getClearColor: (c: THREE.Color) => c.copy(cc),
    setClearColor: (c: THREE.ColorRepresentation, a?: number) => { cc.set(c); if (a !== undefined) ca = a; },
    getClearAlpha: () => ca,
    setClearAlpha: (a: number) => { ca = a; },
    clear: () => { calls.push({ target, what: 'clear', tex: null }); },
    clearDepth: () => { calls.push({ target, what: 'clearDepth', tex: null }); },
    render: (o: THREE.Object3D) => { calls.push(label(o)); },
    getContext: () => ({}),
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
  reg(P.resolveCopy?.mat, 'resolve');
  label = (o) => {
    if (o === scene) {
      const px = scene.getObjectByProperty('renderOrder', -100000);
      return { target, what: scene.overrideMaterial ? 'gbuffer' : 'scene', tex: null, extra: px ? px.visible : undefined };
    }
    if (o === vmScene) {
      const f = P.vm.fill, on = !!f && f.visible;
      return { target, what: on ? 'vm+fill' : 'vm', tex: on ? (f!.material as Mat).uniforms.tDiffuse.value : null };
    }
    const m = (o as THREE.Mesh).material as Mat;
    return { target, what: mats.get(m) ?? '?' + m.name, tex: (m.uniforms?.tDiffuse?.value as THREE.Texture | undefined) ?? null };
  };
  const frame = (showVm = true) => { calls.length = 0; post.render(showVm); return calls.filter(c => c.what !== 'clear'); };
  return { post, P, frame, scene, vmScene, resize: (nw: number, nh: number) => { w = nw; h = nh; }, size: () => [w, h] as const };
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
  it('HIGH tidak berubah: buffer composer tanpa MSAA ber-kedalaman, viewmodel langsung ke buffer', () => {
    expect(chainPlan(HIGH)).toEqual({ msaa: 0, bufferSamples: 0, bufferDepth: true,
      passes: ['scene', 'vm', 'bloom', 'output', 'fxaa', 'grade', 'tail'] });
  });
  it('ULTRA: satu target MSAA (scene + viewmodel), buffer composer tanpa MSAA & tanpa kedalaman, salin resolve sebelum bloom', () => {
    expect(chainPlan(ULTRA)).toEqual({ msaa: 4, bufferSamples: 0, bufferDepth: false,
      passes: ['scene', 'ao', 'vm', 'resolve', 'bloom', 'output', 'grade', 'tail'] });
    expect(chainPlan({ ...ULTRA, bloom: false }).passes).not.toContain('resolve');
  });
  it('rantai lama ULTRA (uji A/B): buffer composer MSAA ping-pong, tanpa target terpisah', () => {
    expect(chainPlan(ULTRA, true)).toEqual({ msaa: 0, bufferSamples: 4, bufferDepth: true,
      passes: ['scene', 'ao', 'vm', 'bloom', 'output', 'grade', 'tail'] });
    expect(chainPlan(HIGH, true)).toEqual(chainPlan(HIGH));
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
    expect(ps.map(p => p.constructor)).toEqual([RenderPass, RenderPass, UnrealBloomPass, OutputPass, ShaderPass, ShaderPass, ShaderPass]);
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
