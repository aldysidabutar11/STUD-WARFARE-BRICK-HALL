// tests/gfxOpt.test.ts — optimasi grafis tanpa mengubah gambar (2026-12-03/04, rencana O-01…O-11 dari audit Codex + review):
// gambar identik dibuktikan A/B byte per byte di browser (skrip lokal pw/ab_safe.js, ab_ao.js); di sini (1) penjaga ASUMSI tentang
// sumber three.js — bila three di-upgrade dan perilakunya berubah, test gagal lebih dulu daripada gambar berubah diam-diam — dan
// (2) logika murni tiap optimasi: peta bayangan R8 (O-03), clear dobel (O-09), rentang gambar pool efek (O-05), grid bake dilepas (O-02),
// pemanasan shader tanpa pengulangan (O-07), saklar uji prepass + status optimasi di F3 / kotak hitam (O-01).
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { LightField } from '../src/world/LightBake';
import { DrawSpan } from '../src/vfx/drawSpan';
import { ShadowCache } from '../src/core/ShadowCache';
import { objFlags, warmCovered, warmSig } from '../src/core/warmKey';
import { Engine } from '../src/core/Engine';
import ENGINE_SRC from '../src/core/Engine.ts?raw';
import POSTFX_SRC from '../src/core/PostFX.ts?raw';
import GAME_SRC from '../src/game/Game.ts?raw';
import VFX_SRC from '../src/vfx/Vfx.ts?raw';
import DEBUGPANEL_SRC from '../src/debug/DebugPanel.ts?raw';
import STATS_SRC from '../src/debug/StatsOverlay.ts?raw';
import T_RENDERER from '../node_modules/three/src/renderers/WebGLRenderer.js?raw';
import T_SHADOWMAP from '../node_modules/three/src/renderers/webgl/WebGLShadowMap.js?raw';
import T_LIGHTS from '../node_modules/three/src/renderers/webgl/WebGLLights.js?raw';
import T_PROGRAMS from '../node_modules/three/src/renderers/webgl/WebGLPrograms.js?raw';
import T_MATERIALS from '../node_modules/three/src/renderers/webgl/WebGLMaterials.js?raw';
import T_UNIFORMS from '../node_modules/three/src/renderers/webgl/WebGLUniforms.js?raw';
import T_BACKGROUND from '../node_modules/three/src/renderers/webgl/WebGLBackground.js?raw';

const THREE_SRC: Record<string, string> = {
  'WebGLRenderer.js': T_RENDERER, 'webgl/WebGLShadowMap.js': T_SHADOWMAP, 'webgl/WebGLLights.js': T_LIGHTS,
  'webgl/WebGLPrograms.js': T_PROGRAMS, 'webgl/WebGLMaterials.js': T_MATERIALS, 'webgl/WebGLUniforms.js': T_UNIFORMS,
  'webgl/WebGLBackground.js': T_BACKGROUND,
};
const three = (f: string) => { const t = THREE_SRC[f]; if (!t) throw new Error(`sumber three tidak diimpor: ${f}`); return t; };
const SRC: Record<string, string> = { 'src/core/Engine.ts': ENGINE_SRC, 'src/core/PostFX.ts': POSTFX_SRC, 'src/game/Game.ts': GAME_SRC, 'src/vfx/Vfx.ts': VFX_SRC,
  'src/debug/DebugPanel.ts': DEBUGPANEL_SRC, 'src/debug/StatsOverlay.ts': STATS_SRC };
const lf = (t: string) => t.replace(/\r\n/g, '\n');

describe('O-03 — lampiran warna peta bayangan R8 (three asli: RGBA8 yang tidak pernah dibaca)', () => {
  const sm = three('webgl/WebGLShadowMap.js'), lights = three('webgl/WebGLLights.js');
  it('sumber three: peta PCF dibuat hanya bila belum ada (atau tipe berubah), dengan parameter yang ditiru ShadowCache.ensureLive', () => {
    expect(sm).toContain('let _previousType = this.type;');
    expect(sm).toContain('const typeChanged = _previousType !== this.type;');
    expect(sm).toContain('if ( shadow.map === null || typeChanged === true ) {');
    expect(sm).toContain('_shadowMapSize.multiply( shadowFrameExtents );');
    expect(sm).toContain('shadow.map = new WebGLRenderTarget( _shadowMapSize.x, _shadowMapSize.y );');
    expect(sm).toContain('shadow.map.depthTexture = new DepthTexture( _shadowMapSize.x, _shadowMapSize.y, UnsignedIntType );');
    expect(sm).toContain("shadow.map.depthTexture.name = light.name + '.shadowMap';");
    expect(sm).toContain('shadow.map.depthTexture.format = DepthFormat;');
    expect(sm).toContain('shadow.map.depthTexture.compareFunction = reversedDepthBuffer ? GreaterEqualCompare : LessEqualCompare;');
    expect(sm).toContain('shadow.map.depthTexture.minFilter = LinearFilter;');
    expect(sm).toContain('shadow.map.depthTexture.magFilter = LinearFilter;');
    expect(sm).toContain('shadow.camera.updateProjectionMatrix();');
    // ukuran sama → tidak di-resize/dibuat ulang
    expect(sm).toContain('( shadow.map.width !== _shadowMapSize.x || shadow.map.height !== _shadowMapSize.y )');
  });
  it('sumber three: shader membaca KEDALAMAN peta (warna hanya untuk VSM berformat RG) — isi lampiran warna tidak pernah dipakai', () => {
    expect(lights).toContain('if ( light.shadow.map.texture.format === RGFormat ) {');
    expect(lights).toContain('shadowMap = light.shadow.map.depthTexture || light.shadow.map.texture;');
    // tidak ada pembacaan lain tekstur warna peta bayangan di renderer WebGL
    for (const f of ['WebGLRenderer.js', 'webgl/WebGLPrograms.js', 'webgl/WebGLMaterials.js', 'webgl/WebGLUniforms.js']) {
      expect(three(f), f).not.toMatch(/shadow\.map\.texture/);
    }
  });

  /** Renderer tiruan secukupnya untuk ShadowCache (pasang di shadowMap, buat target, cek FBO). */
  function fakeRenderer(o: { complete?: boolean; reversed?: boolean; max?: number; type?: THREE.ShadowMapType } = {}) {
    const inits: THREE.WebGLRenderTarget[] = [];
    const gl = { FRAMEBUFFER: 0x8D40, FRAMEBUFFER_COMPLETE: 0x8CD5, checkFramebufferStatus: () => (o.complete === false ? 0 : 0x8CD5) };
    const r = {
      shadowMap: { enabled: true, autoUpdate: true, needsUpdate: false, type: o.type ?? THREE.PCFShadowMap, render() { /* tiruan */ } },
      capabilities: { maxTextureSize: o.max ?? 16384 },
      state: { buffers: { depth: { getReversed: () => !!o.reversed } }, bindFramebuffer() { /* tiruan */ } },
      properties: { get: () => ({ __webglFramebuffer: {} }) },
      initRenderTarget: (rt: THREE.WebGLRenderTarget) => { inits.push(rt); },
      getContext: () => gl,
    } as unknown as THREE.WebGLRenderer;
    return { r, inits };
  }
  function sun(size = 2048, name = 'sun') {
    const l = new THREE.DirectionalLight(0xffffff, 1);
    l.name = name; l.castShadow = true; l.shadow.mapSize.set(size, size);
    return l;
  }
  type Live = { ensureLive(l: THREE.Light[]): void };

  it('peta hidup R8 dengan kedalaman PERSIS seperti three (ukuran, tipe, format, banding, filter, nama, proyeksi)', () => {
    for (const reversed of [false, true]) {
      const { r } = fakeRenderer({ reversed }), sc = new ShadowCache(r), l = sun(2048);
      let proj = 0;
      const upd = l.shadow.camera.updateProjectionMatrix.bind(l.shadow.camera);
      l.shadow.camera.updateProjectionMatrix = () => { proj++; upd(); };
      (sc as unknown as Live).ensureLive([l]);
      const m = l.shadow.map!, d = m.depthTexture!;
      expect([m.width, m.height]).toEqual([2048, 2048]);
      expect([m.texture.format, m.texture.type]).toEqual([THREE.RedFormat, THREE.UnsignedByteType]);
      expect([d.type, d.format, d.name]).toEqual([THREE.UnsignedIntType, THREE.DepthFormat, 'sun.shadowMap']);
      expect(d.compareFunction).toBe(reversed ? THREE.GreaterEqualCompare : THREE.LessEqualCompare);
      expect([d.minFilter, d.magFilter]).toEqual([THREE.LinearFilter, THREE.LinearFilter]);
      expect(proj).toBe(1);
      // sudah ada → tidak disentuh lagi (three juga tidak membuat ulang)
      (sc as unknown as Live).ensureLive([l]);
      expect(l.shadow.map).toBe(m);
    }
  });
  it('FBO R8 tidak lengkap / tipe bukan PCF / mode uji RGBA8 / melebihi maxTextureSize → peta dibiarkan untuk three (RGBA8 asli)', () => {
    const cases: [ReturnType<typeof fakeRenderer>, (sc: ShadowCache) => void][] = [
      [fakeRenderer({ complete: false }), () => {}],
      [fakeRenderer({ type: THREE.BasicShadowMap }), () => {}],
      [fakeRenderer(), (sc) => sc.testLegacyColor(true, new THREE.Scene())],
      [fakeRenderer({ max: 1024 }), () => {}],
    ];
    for (const [{ r }, prep] of cases) {
      const sc = new ShadowCache(r), l = sun(2048);
      prep(sc);
      (sc as unknown as Live).ensureLive([l]);
      expect(l.shadow.map).toBeNull();
    }
  });
});

describe('O-09 — clear kanvas dobel (latar scene berupa warna)', () => {
  it('sumber three: latar warna = clear paksa dengan mask kedalaman & warna aktif, SESUDAH pass bayangan', () => {
    const bg = three('webgl/WebGLBackground.js'), wr = three('WebGLRenderer.js');
    expect(bg).toContain('} else if ( background && background.isColor ) {');
    expect(bg).toContain('forceClear = true;');
    expect(bg).toContain('if ( renderer.autoClear || forceClear ) {');
    expect(bg).toContain('state.buffers.depth.setTest( true );');
    expect(bg).toContain('state.buffers.depth.setMask( true );');
    expect(bg).toContain('state.buffers.color.setMask( true );');
    expect(bg).toContain('renderer.clear( renderer.autoClearColor, renderer.autoClearDepth, renderer.autoClearStencil );');
    const shadow = wr.indexOf('shadowMap.render( shadowsArray, scene, camera );'), back = wr.indexOf('if ( _renderBackground ) background.render( scene );');
    expect(shadow).toBeGreaterThan(0);
    expect(back).toBeGreaterThan(shadow);
  });
  it('Engine: clear sendiri hanya dilewati untuk latar warna tanpa scissor & tanpa XR (flag clear three tidak diubah di kode game)', () => {
    const eng = SRC['src/core/Engine.ts'];
    expect(eng).toContain('if (this.testDoubleClear || !(S.background as THREE.Color | null)?.isColor || r.getScissorTest() || r.xr.enabled) r.clear();');
    for (const f of ['src/core/Engine.ts', 'src/core/PostFX.ts', 'src/game/Game.ts']) {
      expect(SRC[f], f).not.toMatch(/autoClear(Color|Depth|Stencil)\s*=/);
    }
  });
});

describe('O-05 — rentang gambar pool instans efek (DrawSpan)', () => {
  const pool = (n = 8) => new THREE.InstancedMesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial(), n);
  const drawn = (m: THREE.InstancedMesh) => [m.count, m.visible] as const;
  const rendered = (m: THREE.InstancedMesh) => (m.onAfterRender as () => void)();
  it('baru dibuat / sesudah pemanasan: digambar sekali (1 instans bermatriks nol) agar program siap, lalu pool kosong tidak digambar', () => {
    const m = pool(), s = new DrawSpan(m);
    expect(drawn(m)).toEqual([1, true]);
    rendered(m); s.set(0);
    expect(drawn(m)).toEqual([0, false]);
    s.rewarm();
    expect(drawn(m)).toEqual([1, true]);
    rendered(m); s.apply();
    expect(drawn(m)).toEqual([0, false]);
  });
  it('hidup: hanya [0, hidup tertinggi + 1) yang digambar; mode uji = semua instans seperti dulu', () => {
    const m = pool(16), s = new DrawSpan(m);
    rendered(m);
    s.set(5);
    expect(drawn(m)).toEqual([5, true]);
    s.set(16);
    expect(drawn(m)).toEqual([16, true]);
    try {
      DrawSpan.full = true; s.set(0);
      expect(drawn(m)).toEqual([16, true]);
    } finally { DrawSpan.full = false; s.apply(); }
    expect(drawn(m)).toEqual([0, false]);
  });
  it('slot mati = matriks skala nol (Vfx): tidak menghasilkan fragmen, jadi memotong rentang tidak mengubah gambar', () => {
    const vfx = SRC['src/vfx/Vfx.ts'];
    expect(vfx).toContain('const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);');
    expect(vfx).toMatch(/if \(p\.life <= 0\) \{ this\.mesh\.setMatrixAt\(i, ZERO\); continue; \}/);
  });
});

describe('O-02 — grid okupansi halus bake dilepas sesudah map dibangun', () => {
  it('sample() (probe aktor) sama persis sesudah finish(); bakeGeometry sesudahnya = galat jelas', () => {
    const f = new LightField();
    const pts: [number, number, number][] = [[-12, 4, -25], [-26.3, 4, -25], [0, 1, 0], [5, 11, 30], [-30, 18, 0], [100, 5, 100]];
    const before = pts.map(p => ({ ...f.sample(...p, { sky: 0, bounce: 0 }) }));
    f.finish();
    expect(pts.map(p => ({ ...f.sample(...p, { sky: 0, bounce: 0 }) }))).toEqual(before);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0], 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0], 3));
    expect(() => f.bakeGeometry(g)).toThrow(/finish/);
    expect((f as unknown as { fine: unknown }).fine).toBeNull();
  });
  it('Game.loadMap memanggil finish() tepat sesudah def.build (semua bakeGeometry terjadi di dalam build)', () => {
    const game = SRC['src/game/Game.ts'];
    const build = game.indexOf('ctx.map = def.build('), fin = game.indexOf('ctx.map.light.finish();');
    expect(build).toBeGreaterThan(0);
    expect(fin).toBeGreaterThan(build);
    expect(game.slice(build, fin).split('\n').length).toBeLessThanOrEqual(3);
  });
});

describe('O-07 — pemanasan shader dilewati bila sudah tercakup (core/warmKey)', () => {
  const fakeRenderer = () => ({
    shadowMap: { enabled: true, type: THREE.PCFShadowMap }, toneMapping: THREE.ACESFilmicToneMapping,
    outputColorSpace: THREE.SRGBColorSpace, localClippingEnabled: false,
  }) as unknown as THREE.WebGLRenderer;
  const world = () => {
    const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera();
    const sun = new THREE.DirectionalLight(0xffffff, 1); sun.castShadow = true; scene.add(sun);
    const box = new THREE.BoxGeometry(), mat = new THREE.MeshStandardMaterial();
    const a = new THREE.Mesh(box, mat), b = new THREE.Mesh(box, mat);
    scene.add(a, b);
    return { scene, cam, mat, box, a, b, sun };
  };
  const vmScene = new THREE.Scene(), vmCam = new THREE.PerspectiveCamera();
  const sig = (w: ReturnType<typeof world>, ctxGen = 0, extra: THREE.Material[] = []) =>
    warmSig(fakeRenderer(), ctxGen, true, [w.scene, w.cam, extra], [vmScene, vmCam, []]);

  it('keadaan sama → tercakup; objek dibuang (subset) → tetap tercakup', () => {
    const w = world(), done = sig(w);
    expect(warmCovered(sig(w), done)).toBe(true);
    w.scene.remove(w.b);
    expect(warmCovered(sig(w), done)).toBe(true);
    expect(warmCovered(sig(w), null)).toBe(false);                     // belum pernah dipanaskan
  });
  it('material baru / versi material naik / material tambahan baru → harus dipanaskan', () => {
    let w = world(); const done = sig(w);
    w.scene.add(new THREE.Mesh(w.box, new THREE.MeshStandardMaterial()));
    expect(warmCovered(sig(w), done)).toBe(false);
    w = world(); const d2 = sig(w);
    w.mat.needsUpdate = true;                                            // mis. setVariant mengganti peta tekstur karakter
    expect(warmCovered(sig(w), d2)).toBe(false);
    w = world(); const d3 = sig(w);
    expect(warmCovered(sig(w, 0, [new THREE.MeshLambertMaterial()]), d3)).toBe(false);
  });
  it('bendera objek yang menentukan program (skinning, instancing + warna, points, atribut warna 4 kanal, tangen) → harus dipanaskan', () => {
    const w = world(), done = sig(w);
    const variants: THREE.Object3D[] = [];
    const sk = new THREE.SkinnedMesh(w.box, w.mat); variants.push(sk);
    const im = new THREE.InstancedMesh(w.box, w.mat, 2); variants.push(im);
    const imc = new THREE.InstancedMesh(w.box, w.mat, 2); imc.setColorAt(0, new THREE.Color()); variants.push(imc);
    variants.push(new THREE.Points(w.box, w.mat));
    const g4 = w.box.clone(); g4.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(g4.attributes.position.count * 4), 4));
    variants.push(new THREE.Mesh(g4, w.mat));
    const gt = w.box.clone(); gt.setAttribute('tangent', new THREE.Float32BufferAttribute(new Float32Array(gt.attributes.position.count * 4), 4));
    variants.push(new THREE.Mesh(gt, w.mat));
    for (const v of variants) {
      w.scene.add(v);
      expect(warmCovered(sig(w), done), v.type).toBe(false);
      w.scene.remove(v);
    }
    // geometri lain dengan atribut sama (mis. senjata ganti model / magazen dilepas saat reload) → program sama → tercakup
    const same = new THREE.Mesh(new THREE.BoxGeometry(2, 3, 4), w.mat); w.scene.add(same);
    expect(warmCovered(sig(w), done)).toBe(true);
    expect(objFlags(same)).toBe(objFlags(w.a));
  });
  it('keadaan global: konteks pulih, kabut, lingkungan, lampu (tambah / bayangan / tersembunyi) → harus dipanaskan', () => {
    const w = world(), done = sig(w);
    expect(warmCovered(sig(w, 1), done)).toBe(false);
    w.scene.fog = new THREE.FogExp2(0xffffff, 0.01); expect(warmCovered(sig(w), done)).toBe(false); w.scene.fog = null;
    const env = new THREE.Texture(); w.scene.environment = env; expect(warmCovered(sig(w), done)).toBe(false); w.scene.environment = null;
    w.sun.castShadow = false; expect(warmCovered(sig(w), done)).toBe(false); w.sun.castShadow = true;
    w.sun.visible = false; expect(warmCovered(sig(w), done)).toBe(false); w.sun.visible = true;
    const pl = new THREE.PointLight(); w.scene.add(pl); expect(warmCovered(sig(w), done)).toBe(false); w.scene.remove(pl);
    expect(warmCovered(sig(w), done)).toBe(true);
  });
  it('sumber three: renderer.compile menelusuri SEMUA objek Mesh/Points/Line/Sprite; parameter program dari objek = yang dicatat objFlags', () => {
    expect(T_RENDERER).toContain('if ( ! ( object.isMesh || object.isPoints || object.isLine || object.isSprite ) ) {');
    const fields = new Set((T_PROGRAMS.match(/object\.[A-Za-z_]+|geometry\.(?:attributes|morphAttributes)\.[A-Za-z]+/g) ?? []));
    expect([...fields].sort()).toEqual([
      'geometry.attributes.color', 'geometry.attributes.normal', 'geometry.attributes.position', 'geometry.attributes.tangent',
      'geometry.attributes.uv', 'geometry.morphAttributes.color', 'geometry.morphAttributes.normal', 'geometry.morphAttributes.position',
      'object._colorsTexture', 'object.geometry', 'object.instanceColor', 'object.isBatchedMesh', 'object.isInstancedMesh',
      'object.isPoints', 'object.isSkinnedMesh', 'object.morphTexture',
    ]);
  });
  it('Game: pemanasan lewat microtask (digabung), dilewati bila tercakup, sidik disimpan SESUDAH warmup; Engine.ctxGen naik saat pulih', () => {
    const game = SRC['src/game/Game.ts'], eng = SRC['src/core/Engine.ts'];
    expect(game).toContain('queueMicrotask(');
    expect(game).toMatch(/if \(!this\.testWarmAlways && warmCovered\(this\.engine\.warmSignature\(extra, vmExtra\), this\.warmed\)\)/);
    const wu = game.indexOf('ok = this.engine.warmup(extra, vmExtra);'), save = game.indexOf('this.warmed = this.engine.warmSignature(extra, vmExtra);');
    expect(wu).toBeGreaterThan(0);
    expect(save).toBeGreaterThan(wu);
    // applyVisual tidak lagi memanggil warmup langsung
    const av = game.slice(game.indexOf('  private applyVisual() {'), game.indexOf('  private warmed: WarmSig | null'));
    expect(av).not.toContain('engine.warmup(');
    expect(av).toContain('this.requestWarm();');
    expect(eng).toMatch(/this\.contextLost = false;\s*\n\s*this\.ctxGen\+\+;/);
  });
});

describe('O-01 — saklar uji depth prepass (DEBUG) & status optimasi di F3 / kotak hitam', () => {
  type OptThis = { prepass: { count: number; enabled: boolean }; shadowCache: { slim: boolean };
    post: { merged: boolean; chain: { aoSlim: boolean; vmRect: boolean; bloomMerge: boolean } } | null;
    chunkCull: { count: number; enabled: boolean; multi: boolean } };
  const opt = (o: OptThis) => (Engine.prototype.optState as (this: OptThis) => string).call(o);
  const st = (o: Partial<OptThis> = {}): OptThis => ({ prepass: { count: 120, enabled: true }, shadowCache: { slim: true },
    post: { merged: true, chain: { aoSlim: true, vmRect: true, bloomMerge: true } }, chunkCull: { count: 0, enabled: true, multi: true }, ...o });
  it('Engine.optState: jalur yang lolos uji mandiri saja, prepass dimatikan untuk uji terlihat, LOW (tanpa proksi & pasca-proses) kosong', () => {
    expect(opt(st())).toBe('prepass, bayangan R8, ekor gabungan, AO R16F, viewmodel kotak, bloom di Output');
    expect(opt(st({ prepass: { count: 120, enabled: false } })))
      .toBe('prepass MATI, bayangan R8, ekor gabungan, AO R16F, viewmodel kotak, bloom di Output');
    expect(opt(st({ post: { merged: true, chain: { aoSlim: true, vmRect: false, bloomMerge: false } } }))).toBe('prepass, bayangan R8, ekor gabungan, AO R16F');
    expect(opt(st({ post: { merged: false, chain: { aoSlim: false, vmRect: false, bloomMerge: true } } }))).toBe('prepass, bayangan R8, bloom di Output');
    expect(opt(st({ shadowCache: { slim: false }, post: { merged: false, chain: { aoSlim: false, vmRect: false, bloomMerge: false } } }))).toBe('prepass');
    expect(opt(st({ prepass: { count: 0, enabled: true }, shadowCache: { slim: false }, post: null }))).toBe('');
    // O-10: culling potongan (multi-draw / tanpa ekstensi = awal-akhir / dimatikan untuk uji); tanpa geometri terdaftar = tidak disebut
    const cc = (enabled: boolean, multi: boolean, count = 14) => opt(st({ prepass: { count: 0, enabled: true }, shadowCache: { slim: false }, post: null, chunkCull: { count, enabled, multi } }));
    expect(cc(true, true)).toBe('culling potongan');
    expect(cc(true, false)).toBe('culling awal/akhir');
    expect(cc(false, true)).toBe('culling potongan MATI');
    expect(cc(true, true, 0)).toBe('');
    expect(opt(st({ chunkCull: { count: 9, enabled: true, multi: true } })))
      .toBe('prepass, bayangan R8, ekor gabungan, AO R16F, viewmodel kotak, bloom di Output, culling potongan');
  });
  it('Game: bawaan prepass HIDUP; ?prepass=0 hanya lewat DEBUG; disinkronkan tiap frame sebelum engine.render (panel debug bisa mengubahnya)', () => {
    const game = lf(SRC['src/game/Game.ts']);
    expect(game).toMatch(/prepass: !\(DEBUG && new URLSearchParams\(location\.search\)\.get\('prepass'\) === '0'\),\n\s*cull: !\(DEBUG && new URLSearchParams\(location\.search\)\.get\('cull'\) === '0'\) \};/);
    expect(game.match(/get\('prepass'\)/g)).toHaveLength(1);
    const sync = game.indexOf('if (this.engine.prepass.enabled !== ctx.debug.prepass) this.engine.prepass.setEnabled(ctx.debug.prepass);');
    expect(sync).toBeGreaterThan(0);
    expect(game.indexOf('this.engine.render();', sync)).toBeGreaterThan(sync);
    expect(game.indexOf('this.engine.render();', sync) - sync).toBeLessThan(400);
    expect(game).toContain('opt: e.optState(),');
    expect(game).toContain('opt: () => engine.optState(),');
  });
  it('panel debug punya saklar prepass; F3 menulis baris optimasi bila tidak kosong', () => {
    expect(SRC['src/debug/DebugPanel.ts']).toContain("chk('prepass', 'Depth prepass (uji performa)')");
    expect(SRC['src/debug/StatsOverlay.ts']).toContain("opt = this.src.opt?.() ?? ''");
    expect(SRC['src/debug/StatsOverlay.ts']).toContain("${opt ? `  optimasi ${opt}` : ''}");
  });
});

