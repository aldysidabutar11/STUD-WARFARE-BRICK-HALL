// tests/renderOpt.test.ts — optimasi render tanpa mengubah gambar (permintaan pengguna 2026-11-30: "lebih efisien tanpa mengurangi
// grafik sedikit pun"). Bukti identik piksel ada di uji browser (A/B kanvas byte per byte); di sini logika murni yang menjaganya:
// kotak kotor peta bayangan, uji keterlihatan bayangan (harus konservatif), kelayakan & kunci program depth prepass, pola shader
// ekor pasca-proses gabungan.
import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { ShadowCache } from '../src/core/ShadowCache';
import { DepthPrepass } from '../src/core/DepthPrepass';
import { fxaaGradeFragment, outputGradeShaders } from '../src/core/PostFX';

/** Renderer tiruan secukupnya untuk ShadowCache.install (tanpa WebGL). */
function fakeRenderer() {
  return { shadowMap: { enabled: true, autoUpdate: true, needsUpdate: false, type: THREE.PCFShadowMap, render() { /* asli */ } } } as unknown as THREE.WebGLRenderer;
}

type Internals = {
  lights: THREE.DirectionalLight[]; slots: Map<THREE.Light, { dirty: number[]; grid: Uint8Array; gw: number }>;
  floorY: number; toRects(l: THREE.DirectionalLight, s: unknown): void; cullSetup(c: THREE.Camera): void; shadowVisible(): boolean;
};

/** Lampu directional + kamera bayangan ortografis seperti fitShadow (peta 2048², bentang 200 u). */
function sun(dirX: number, dirY: number, dirZ: number) {
  const l = new THREE.DirectionalLight(0xffffff, 1);
  l.position.set(-dirX * 150, -dirY * 150, -dirZ * 150);
  l.target.position.set(0, 0, 0);
  l.updateMatrixWorld(); l.target.updateMatrixWorld();
  const cam = l.shadow.camera as THREE.OrthographicCamera;
  cam.left = -100; cam.right = 100; cam.bottom = -100; cam.top = 100; cam.near = 1; cam.far = 400; cam.updateProjectionMatrix();
  l.shadow.mapSize.set(2048, 2048);
  l.shadow.radius = 3; l.shadow.normalBias = 0.035;
  (l.shadow as unknown as { map: { width: number; height: number } }).map = { width: 2048, height: 2048 };
  l.shadow.updateMatrices(l);
  return l;
}

describe('ShadowCache — kotak kotor', () => {
  it('petak bertanda → kotak menutup TEPAT petak itu (lari per baris, digabung ke bawah bila rentang sama)', () => {
    const sc = new ShadowCache(fakeRenderer()) as unknown as Internals;
    const l = sun(0.5, -0.7, 0.2);
    const gw = 64, grid = new Uint8Array(gw * gw);
    const rnd = (() => { let s = 7; return () => (s = (s * 16807) % 2147483647) / 2147483647; })();
    for (let k = 0; k < 40; k++) {                        // 40 "karakter" acak 2–4 petak
      const x = Math.floor(rnd() * 60), y = Math.floor(rnd() * 60), w = 1 + Math.floor(rnd() * 3), h = 1 + Math.floor(rnd() * 3);
      for (let ty = y; ty < y + h; ty++) grid.fill(1, ty * gw + x, ty * gw + x + w);
    }
    const slot = { dirty: [] as number[], grid, gw };
    sc.toRects(l, slot);
    const cover = new Uint8Array(gw * gw);
    for (let i = 0; i < slot.dirty.length; i += 4) {
      const [x, y, w, h] = slot.dirty.slice(i, i + 4);
      expect(x % 32).toBe(0); expect(y % 32).toBe(0);
      for (let ty = y / 32; ty < (y + h) / 32; ty++) for (let tx = x / 32; tx < (x + w) / 32; tx++) cover[ty * gw + tx]++;
    }
    for (let i = 0; i < grid.length; i++) expect(cover[i]).toBe(grid[i]);   // tiap petak bertanda tepat sekali, tak bertanda 0
    expect(slot.dirty.length / 4).toBeLessThan(grid.reduce((a, b) => a + b, 0));
  });
});

describe('ShadowCache — pelempar yang bayangannya tak terlihat dilewati (konservatif)', () => {
  const sc = new ShadowCache(fakeRenderer()) as unknown as Internals;
  const camera = new THREE.PerspectiveCamera(75, 16 / 9, 0.1, 300);
  camera.position.set(0, 4.4, 0); camera.lookAt(0, 3, -30); camera.updateMatrixWorld(); camera.updateProjectionMatrix();
  const frustum = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  const setup = (l: THREE.DirectionalLight) => {
    sc.lights = [l]; sc.slots.set(l, { dirty: [], grid: new Uint8Array(64 * 64), gw: 64 }); sc.floorY = -2; sc.cullSetup(camera);
  };
  /** Kebenaran kasar: titik-titik volume bayangan (bola disapu searah cahaya sampai y = floorY) di dalam frustum? */
  const truth = (c: THREE.Vector3, r: number, L: THREE.Vector3) => {
    for (let t = 0; t < 400; t += 0.25) {
      const p = c.clone().addScaledVector(L, t);
      if (p.y + r < -2) break;
      for (const o of [[0, 0, 0], [r, 0, 0], [-r, 0, 0], [0, r, 0], [0, -r, 0], [0, 0, r], [0, 0, -r]]) {
        if (frustum.containsPoint(p.clone().add(new THREE.Vector3(o[0], o[1], o[2])))) return true;
      }
    }
    return false;
  };

  it('tidak pernah melewati pelempar yang bayangannya masuk layar (1500 posisi acak, 3 arah cahaya)', () => {
    const rnd = (() => { let s = 11; return () => (s = (s * 16807) % 2147483647) / 2147483647; })();
    let culled = 0, wrong = 0;
    for (const d of [[0.6, -0.64, 0], [-0.3, -0.8, 0.5], [0.1, -0.5, -0.86]]) {
      const l = sun(d[0], d[1], d[2]); setup(l);
      const L = new THREE.Vector3(d[0], d[1], d[2]).normalize();
      for (let i = 0; i < 500; i++) {
        const c = new THREE.Vector3((rnd() - 0.5) * 120, rnd() * 12, (rnd() - 0.5) * 120), r = 0.5 + rnd() * 2.5;
        const vis = visibleVia(sc, c, r);
        if (!vis) { culled++; if (truth(c, r, L)) wrong++; }
      }
    }
    expect(wrong).toBe(0);
    expect(culled).toBeGreaterThan(200);                 // benar-benar ada yang dilewati (uji tidak kosong)
  });

  it('pelempar di depan kamera tidak pernah dilewati', () => {
    const l = sun(0.6, -0.64, 0); setup(l);
    expect(visibleVia(sc, new THREE.Vector3(0, 2, -10), 1)).toBe(true);
  });
  it('pelempar jauh di belakang kamera, cahaya dari depan (bayangan menjauhi layar) → dilewati', () => {
    const l = sun(0, -0.6, 0.8); setup(l);                // cahaya menuju +Z (ke belakang kamera)
    expect(visibleVia(sc, new THREE.Vector3(0, 2, 25), 1.5)).toBe(false);
  });
  it('pelempar di luar layar ke arah cahaya dari titik tanah terlihat → TIDAK dilewati (bayangannya masuk layar)', () => {
    const l = sun(0, -0.6, -0.8); setup(l);               // cahaya dari belakang kamera menuju −Z (ke depan)
    const G = new THREE.Vector3(0, 0, -12), L = new THREE.Vector3(0, -0.6, -0.8).normalize();
    const c = G.clone().addScaledVector(L, -20);          // 20 u ke arah lampu: di atas & di belakang kamera
    expect(frustum.intersectsSphere(new THREE.Sphere(c, 1.5))).toBe(false);
    expect(visibleVia(sc, c, 1.5)).toBe(true);
  });
});

/** Panggil shadowVisible untuk bola (c, r) — bola modul diisi lewat markObject pada mesh uji (jalur produksi). */
function visibleVia(sc: Internals, c: THREE.Vector3, r: number): boolean {
  const g = new THREE.SphereGeometry(1, 4, 3); g.computeBoundingSphere(); g.boundingSphere!.set(new THREE.Vector3(), r);
  const m = new THREE.Mesh(g); m.position.copy(c); m.updateMatrixWorld();
  const culledBefore = (sc as unknown as { culled: THREE.Object3D[] }).culled.length;
  (sc as unknown as { markObject(m: THREE.Mesh): void }).markObject(m);
  const culled = (sc as unknown as { culled: THREE.Object3D[] }).culled;
  const was = culled.length > culledBefore;
  culled.length = culledBefore;
  return !was;
}

// QA 2026-12-02 (STB-08): konteks WebGL pulih → install() men-dispose slot render target milik konteks LAMA → peringatan
// INVALID_OPERATION "delete: object does not belong to this context" tiap pemulihan (27 per 6 pemulihan MEDIUM, 140 ULTRA).
describe('ShadowCache — konteks WebGL pulih', () => {
  type Slots = { slots: Map<unknown, { rt: { dispose(): void } }>; stale: boolean };
  it('reinstall: dipasang di WebGLShadowMap BARU, slot lama dilupakan TANPA dispose, cache dibangun ulang', () => {
    const r = fakeRenderer(), sc = new ShadowCache(r), s = sc as unknown as Slots;
    const disposed = vi.fn();
    s.slots.set({}, { rt: { dispose: disposed } });
    (s as unknown as { stale: boolean }).stale = false;
    const fresh = vi.fn();   // three membuat WebGLShadowMap baru saat konteks pulih
    (r as unknown as { shadowMap: unknown }).shadowMap = { enabled: true, autoUpdate: true, needsUpdate: false, type: THREE.PCFShadowMap, render: fresh };
    sc.reinstall();
    expect(disposed).not.toHaveBeenCalled();
    expect(s.slots.size).toBe(0);
    expect(s.stale).toBe(true);
    r.shadowMap.render([], new THREE.Scene(), new THREE.PerspectiveCamera());   // tanpa lampu → jalur asli (render peta baru)
    expect(fresh).toHaveBeenCalledTimes(1);
  });
  it('install / setStatic biasa (konteks yang sama) tetap melepas render target slot', () => {
    const sc = new ShadowCache(fakeRenderer()), s = sc as unknown as Slots;
    const disposed = vi.fn();
    s.slots.set({}, { rt: { dispose: disposed } });
    sc.setStatic(null);
    expect(disposed).toHaveBeenCalledTimes(1);
    expect(s.slots.size).toBe(0);
  });
});

describe('DepthPrepass — proksi kedalaman', () => {
  const std = () => new THREE.MeshStandardMaterial({ color: 0x888888 });
  function scene() {
    const root = new THREE.Group();
    const g = new THREE.BoxGeometry(1, 1, 1);
    const ok = new THREE.Mesh(g, std()); ok.name = 'ok';
    const transparent = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ transparent: true, opacity: 0.5 }));
    const cut = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ alphaTest: 0.5 }));
    const decal = new THREE.Mesh(g, std()); decal.renderOrder = 2;
    const anim = new THREE.Mesh(g, std()); anim.onBeforeRender = () => {};
    const sky = new THREE.Mesh(g, new THREE.ShaderMaterial({}));
    const noDepth = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ depthWrite: false }));
    const shared = std(); const s1 = new THREE.Mesh(g, shared), s2 = new THREE.Mesh(g, shared);
    root.add(ok, transparent, cut, decal, anim, sky, noDepth, s1, s2);
    return { root, ok, shared };
  }

  it('hanya mesh opaque standar yang aman mendapat proksi; klon = program sama, colorWrite mati, digambar paling awal', () => {
    const { root, ok, shared } = scene();
    const pp = new DepthPrepass();
    pp.setup(root);
    expect(pp.count).toBe(3);                              // ok + 2 mesh material bersama
    const prox = root.children.filter(o => o.name.endsWith('_zpre')) as THREE.Mesh[];
    expect(prox.length).toBe(3);
    const px = prox.find(p => p.geometry === ok.geometry && p.name === 'ok_zpre')!;
    const m = ok.material as THREE.Material, c = px.material as THREE.Material;
    expect(c).not.toBe(m);
    expect(c.colorWrite).toBe(false);
    expect(c.userData.zpre).toBe(true);
    expect(c.onBeforeCompile).toBe(m.onBeforeCompile);
    expect(c.customProgramCacheKey()).toBe(m.customProgramCacheKey());
    expect(px.renderOrder).toBe(-100000);
    expect(px.castShadow).toBe(false);
    // dua mesh satu material → satu klon dipakai bersama
    const sharedProx = prox.filter(p => p.material !== c);
    expect(new Set(sharedProx.map(p => p.material)).size).toBe(1);
    expect((sharedProx[0].material as THREE.Material).customProgramCacheKey()).toBe(shared.customProgramCacheKey());
    pp.clear();
    expect(root.children.filter(o => o.name.endsWith('_zpre')).length).toBe(0);
  });

  it('suntikan shader: asli uZPre=false, klon uZPre=true, keluar dini sekali saja walau setup diulang (material dipakai ulang)', () => {
    const { root, ok } = scene();
    const pp = new DepthPrepass();
    pp.setup(root); pp.setup(root);                        // map yang sama dimuat ulang → material tidak dibungkus dua kali
    const m = ok.material as THREE.Material;
    const prox = root.children.find(o => o.name === 'ok_zpre') as THREE.Mesh;
    const run = (mat: THREE.Material) => {
      const sh = { uniforms: {} as Record<string, { value: unknown }>, vertexShader: 'void main() {}', fragmentShader: 'void main() {\n  gl_FragColor = vec4(1.0);\n}' };
      mat.onBeforeCompile(sh as unknown as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer);
      return sh;
    };
    const a = run(m), b = run(prox.material as THREE.Material);
    expect(a.uniforms.uZPre.value).toBe(false);
    expect(b.uniforms.uZPre.value).toBe(true);
    expect(a.fragmentShader.match(/uniform bool uZPre/g)!.length).toBe(1);
    expect(a.fragmentShader).toContain('if ( uZPre ) { gl_FragColor = vec4( 0.0 ); return; }');
    expect(m.customProgramCacheKey().match(/\|zpre1/g)!.length).toBe(1);
  });

  it('visibilitas proksi mengikuti mesh asli; setEnabled(false) menyembunyikan semua', () => {
    const { root, ok } = scene();
    const pp = new DepthPrepass();
    pp.setup(root);
    const px = root.children.find(o => o.name === 'ok_zpre')!;
    ok.visible = false; pp.sync(); expect(px.visible).toBe(false);
    ok.visible = true; pp.sync(); expect(px.visible).toBe(true);
    pp.setEnabled(false); expect(px.visible).toBe(false);
    pp.setEnabled(true); expect(px.visible).toBe(true);
  });
});

describe('PostFX — ekor gabungan (pola shader three versi terpasang)', () => {
  it('FXAA + grading: satu main(), hasil FXAA dibulatkan fp16 lalu digrading', () => {
    const fs = fxaaGradeFragment();
    expect(fs.match(/void main\(\)/g)!.length).toBe(1);
    expect(fs).toContain('swGrade( swF16( ApplyFXAA( tDiffuse, resolution.xy, vUv ) ).rgb )');
    expect(fs).toContain('packHalf2x16');
  });
  it('Output + grading: GLSL ES 3.00 tanpa kata kunci GLSL 1, grading di akhir main()', () => {
    const { vertexShader: vs, fragmentShader: fs } = outputGradeShaders();
    expect(vs).not.toMatch(/\battribute\b|\bvarying\b/);
    expect(fs).not.toMatch(/\bvarying\b|texture2D\(/);
    expect(fs).toContain('out highp vec4 pc_fragColor');
    expect(fs.match(/void main\(\)/g)!.length).toBe(1);
    expect(fs.trimEnd().endsWith('gl_FragColor = swGrade( swF16( gl_FragColor ).rgb );\n}'.trimEnd())).toBe(true);
    expect(fs).toContain('ACESFilmicToneMapping');           // tone mapping OutputShader tetap ada
  });
});
