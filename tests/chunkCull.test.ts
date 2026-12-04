// tests/chunkCull.test.ts — O-10 (2026-12-04): culling per POTONGAN segitiga mesh statis map lewat pembungkus renderBufferDirect.
// Gambar identik dibuktikan di browser (skrip lokal pw/o10_ab.js: kanvas mati vs nyala di ribuan sudut 7 map × 4 preset, peta bayangan
// dibangun ulang & peta lingkungan ditangkap ulang per texel, normal/kedalaman GTAO, kontrol negatif marjin negatif). Di sini bukti
// intinya tanpa GPU: setiap segitiga yang TIDAK dikirim semua titiknya di luar bidang yang sama dari volume klip WebGL, dihitung dengan
// emulasi float32 seperti shader (modelView & proyeksi float32) → GPU membuangnya tanpa fragmen; sisanya dikirim berurutan.
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { buildChunks, CHUNK_TRIS, ChunkCull, classifyBox, computeRuns, frustumPlanes, MARGIN_ABS, MAX_RUNS, MAX_RUNS_CAP, MIN_CHUNKS,
  SUPER, vertexSafe, VERTEX_SAFE_PARTS, type ChunkEntry } from '../src/core/ChunkCull';
import { DepthPrepass } from '../src/core/DepthPrepass';
import { bakedMaterial } from '../src/world/LightBake';
import { farDepth } from '../src/world/SkyMark';
import { SNOW_INJ } from '../src/world/maps/lonceng/visual/materials';
import { chainInject } from '../src/world/maps/steelyard/visual/materials';
import T_RENDERER from '../node_modules/three/src/renderers/WebGLRenderer.js?raw';
import T_IDX from '../node_modules/three/src/renderers/webgl/WebGLIndexedBufferRenderer.js?raw';
import T_SHADOW from '../node_modules/three/src/renderers/webgl/WebGLShadowMap.js?raw';
import T_ATTR from '../node_modules/three/src/renderers/webgl/WebGLAttributes.js?raw';
import T_INFO from '../node_modules/three/src/renderers/webgl/WebGLInfo.js?raw';
import T_EXT from '../node_modules/three/src/renderers/webgl/WebGLExtensions.js?raw';
import ENGINE_SRC from '../src/core/Engine.ts?raw';
import GAME_SRC from '../src/game/Game.ts?raw';
import PANEL_SRC from '../src/debug/DebugPanel.ts?raw';
import CC_SRC from '../src/core/ChunkCull.ts?raw';
import BAKE_SRC from '../src/world/LightBake.ts?raw';
import LC_MAT_SRC from '../src/world/maps/lonceng/visual/materials.ts?raw';
import SY_MAT_SRC from '../src/world/maps/steelyard/visual/materials.ts?raw';
import AP_MAT_SRC from '../src/world/maps/apex/visual/materials.ts?raw';
import PREPASS_SRC from '../src/core/DepthPrepass.ts?raw';
import SKIN_SRC from '../src/combat/skinMaterial.ts?raw';

const nl = (s: string) => s.replace(/\r\n/g, '\n');
const CI = CHUNK_TRIS * 3;

/** PRNG deterministik. */
function rng(seed: number) { let s = seed >>> 0; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296); }

/** Geometri berindeks: `chunks` kelompok segitiga; tiap kelompok berkerumun (±spread) di pusat acak dalam kotak ±R (sebagian besar),
 *  sebagian kelompok segitiga raksasa / tersebar → kotaknya besar. */
function cloudGeometry(r: () => number, chunks: number, R = 120, opts: { u16?: boolean; ragged?: number } = {}) {
  const pos: number[] = [], idx: number[] = [];
  const tris = chunks * CHUNK_TRIS - (opts.ragged ?? 0);
  let cx = 0, cy = 0, cz = 0, spread = 3;
  for (let t = 0; t < tris; t++) {
    if (t % CHUNK_TRIS === 0 || r() < 0.01) {
      cx = (r() * 2 - 1) * R; cy = (r() * 2 - 1) * R * 0.3; cz = (r() * 2 - 1) * R;
      const k = r(); spread = k < 0.08 ? 60 : k < 0.2 ? 12 : 3;
    }
    const b = pos.length / 3;
    for (let v = 0; v < 3; v++) pos.push(cx + (r() * 2 - 1) * spread, cy + (r() * 2 - 1) * spread, cz + (r() * 2 - 1) * spread);
    idx.push(b, b + 1, b + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(opts.u16 ? new THREE.Uint16BufferAttribute(idx, 1) : new THREE.Uint32BufferAttribute(idx, 1));
  return g;
}

/** Kamera acak: posisi di dalam/dekat awan, arah acak (termasuk menengadah/menunduk tajam), FOV & aspek beragam. */
function randomCamera(r: () => number, R = 120) {
  const cam = new THREE.PerspectiveCamera(40 + r() * 75, 0.5 + r() * 2.2, r() < 0.5 ? 0.1 : 0.05 + r() * 0.5, r() < 0.5 ? 300 : 2000);
  cam.position.set((r() * 2 - 1) * R, (r() * 2 - 1) * R * 0.3, (r() * 2 - 1) * R);
  cam.rotation.order = 'YXZ';
  cam.rotation.set((r() * 2 - 1) * 1.5, r() * Math.PI * 2, r() < 0.2 ? (r() * 2 - 1) * 0.4 : 0);
  cam.updateMatrixWorld(true);
  cam.updateProjectionMatrix();
  return cam;
}

/** Objek acak: identitas / rigid / skala seragam. */
function randomObject(r: () => number, g: THREE.BufferGeometry, mat: THREE.Material) {
  const m = new THREE.Mesh(g, mat);
  const k = r();
  if (k > 0.4) {
    m.position.set((r() * 2 - 1) * 20, (r() * 2 - 1) * 5, (r() * 2 - 1) * 20);
    m.rotation.set((r() * 2 - 1) * 0.3, r() * Math.PI * 2, 0);
    if (k > 0.8) m.scale.setScalar(0.5 + r() * 1.5);
  }
  m.updateMatrixWorld(true);
  return m;
}

const f = Math.fround;
/** Koordinat klip seperti shader: gl_Position = projectionMatrix * (modelViewMatrix * vec4(position, 1)) dengan uniform float32 &
 *  tiap operasi dibulatkan float32. */
function clipF32(P: ArrayLike<number>, MV: ArrayLike<number>, x: number, y: number, z: number, out: Float64Array) {
  const v = [0, 0, 0, 0];
  for (let i = 0; i < 4; i++) v[i] = f(f(f(f(f(MV[i]) * f(x)) + f(f(MV[4 + i]) * f(y))) + f(f(MV[8 + i]) * f(z))) + f(MV[12 + i]));
  for (let i = 0; i < 4; i++) out[i] = f(f(f(f(f(P[i]) * v[0]) + f(f(P[4 + i]) * v[1])) + f(f(P[8 + i]) * v[2])) + f(f(P[12 + i]) * v[3]));
  return out;
}
/** Bit bidang klip yang DILANGGAR titik (−w ≤ x, y, z ≤ w; titik di bidang = di dalam). */
function outBits(c: Float64Array) {
  const [x, y, z, w] = c;
  return (x > w ? 1 : 0) | (x < -w ? 2 : 0) | (y > w ? 4 : 0) | (y < -w ? 8 : 0) | (z > w ? 16 : 0) | (z < -w ? 32 : 0);
}

/** Renderer tiruan: mencatat draw three (orig, dengan grup) & sub-draw multi-draw (indeks). */
function fakeRenderer(opts: { multi?: boolean; caps?: Record<string, boolean>; xr?: boolean } = {}) {
  const log: { kind: 'orig' | 'multi'; start: number; count: number; group: boolean }[] = [];
  const info: number[] = [];
  const md = {
    multiDrawElementsWEBGL(mode: number, counts: Int32Array, co: number, type: number, offsets: Int32Array, oo: number, n: number) {
      expect(mode).toBe(4);
      const bpe = type === 0x1405 ? 4 : type === 0x1403 ? 2 : NaN;
      for (let i = 0; i < n; i++) { expect(offsets[oo + i] % bpe).toBe(0); log.push({ kind: 'multi', start: offsets[oo + i] / bpe, count: counts[co + i], group: false }); }
    },
  };
  let warned = 0;
  const r = {
    renderBufferDirect(_c: THREE.Camera, _s: THREE.Scene | null, g: THREE.BufferGeometry, _m: THREE.Material, _o: THREE.Object3D, grp: THREE.GeometryGroup | null) {
      const n = g.index ? g.index.count : g.getAttribute('position').count;
      const s = grp ? Math.max(0, grp.start) : 0, e = grp ? Math.min(n, grp.start + grp.count) : n;
      log.push({ kind: 'orig', start: s, count: e - s, group: !!grp });
    },
    extensions: { has: (n: string) => !!opts.multi && n === 'WEBGL_multi_draw', get: (n: string) => { if (!opts.multi || n !== 'WEBGL_multi_draw') warned++; return opts.multi ? md : null; } },
    capabilities: { reversedDepthBuffer: false, logarithmicDepthBuffer: false, ...(opts.caps ?? {}) },
    xr: { isPresenting: !!opts.xr },
    info: { update: (count: number, mode: number, inst: number) => { expect(mode).toBe(4); expect(inst).toBe(1); info.push(count); } },
  };
  return { r: r as unknown as THREE.WebGLRenderer, log, info, warned: () => warned };
}

/** Satu draw lewat pembungkus → rentang indeks yang dikirim (berurutan). `_cc` = pembungkus yang terpasang di fr (penanda di pemanggil). */
function drawRanges(_cc: ChunkCull, fr: ReturnType<typeof fakeRenderer>, cam: THREE.Camera, mesh: THREE.Mesh) {
  fr.log.length = 0;
  fr.r.renderBufferDirect(cam, null as unknown as THREE.Scene, mesh.geometry, mesh.material as THREE.Material, mesh, null as unknown as THREE.GeometryGroup);
  return fr.log.map(l => [l.start, l.count] as [number, number]);
}

describe('O-10 — potongan & kotak batas (buildChunks)', () => {
  it('kotak tiap potongan = min/maks titik segitiganya (urutan indeks asli); super-potongan = gabungan', () => {
    const r = rng(1);
    for (const u16 of [false, true]) for (const ragged of [0, 1, 37]) {
      const g = cloudGeometry(r, 41, 120, { u16, ragged });
      const e = buildChunks(g)!;
      const n = g.index!.count;
      expect(e.n).toBe(n);
      expect(e.k).toBe(Math.ceil(n / CI));
      expect(e.ns).toBe(Math.ceil(e.k / SUPER));
      expect(e.type).toBe(u16 ? 0x1403 : 0x1405);
      expect(e.bpe).toBe(u16 ? 2 : 4);
      const pa = g.getAttribute('position').array, ia = g.index!.array;
      for (let c = 0; c < e.k; c++) {
        const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
        for (let j = c * CI; j < Math.min(n, (c + 1) * CI); j++) for (let a = 0; a < 3; a++) {
          const v = pa[ia[j] * 3 + a]; if (v < mn[a]) mn[a] = v; if (v > mx[a]) mx[a] = v;
        }
        expect([...e.box.subarray(c * 6, c * 6 + 6)]).toEqual([...mn, ...mx].map(Math.fround));
      }
      for (let s = 0; s < e.ns; s++) for (let a = 0; a < 3; a++) {
        let mn = Infinity, mx = -Infinity;
        for (let c = s * SUPER; c < Math.min(e.k, (s + 1) * SUPER); c++) { mn = Math.min(mn, e.box[c * 6 + a]); mx = Math.max(mx, e.box[c * 6 + 3 + a]); }
        expect(e.sbox[s * 6 + a]).toBe(mn); expect(e.sbox[s * 6 + 3 + a]).toBe(mx);
      }
    }
  });
  it('titik NaN/tak hingga atau indeks di luar atribut → potongan itu (dan super-nya) selalu terlihat', () => {
    const r = rng(2);
    const g = cloudGeometry(r, 40);
    const pa = g.getAttribute('position').array as Float32Array, ia = g.index!.array as Uint32Array;
    pa[ia[5 * CI + 7] * 3 + 1] = NaN;
    pa[ia[9 * CI] * 3] = Infinity;
    ia[20 * CI + 4] = 1e7;
    const e = buildChunks(g)!;
    for (const c of [5, 9, 20]) {
      expect([...e.box.subarray(c * 6, c * 6 + 6)]).toEqual([-Infinity, -Infinity, -Infinity, Infinity, Infinity, Infinity]);
      const so = Math.floor(c / SUPER) * 6;
      expect([...e.sbox.subarray(so, so + 6)]).toEqual([-Infinity, -Infinity, -Infinity, Infinity, Infinity, Infinity]);
    }
    // kamera apa pun: potongan itu tidak pernah dibuang
    const me = randomCamera(rng(3)).projectionMatrix.clone().multiply(new THREE.Matrix4().makeTranslation(1e5, 1e5, 1e5)).elements;
    computeRuns(e, me, 8, MARGIN_ABS);
    for (const c of [5, 9, 20]) expect(e.vis[c]).toBe(1);
  });
  it('yang tidak didaftarkan: tanpa indeks, indeks Uint8, posisi berselang-seling / 2 komponen / ternormalisasi / bukan Float32, morph, instanced, terlalu kecil', () => {
    const r = rng(4), base = () => cloudGeometry(r, MIN_CHUNKS + 2);
    expect(buildChunks(base())).not.toBeNull();
    const a = base(); a.setIndex(null); expect(buildChunks(a)).toBeNull();
    const b = base(); b.setIndex(new THREE.BufferAttribute(new Uint8Array(b.index!.count), 1)); expect(buildChunks(b)).toBeNull();
    const c = base(); const ib = new THREE.InterleavedBuffer(new Float32Array(c.getAttribute('position').count * 4), 4);
    c.setAttribute('position', new THREE.InterleavedBufferAttribute(ib, 3, 0)); expect(buildChunks(c)).toBeNull();
    const d = base(); d.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(d.getAttribute('position').count * 2), 2)); expect(buildChunks(d)).toBeNull();
    const e = base(); (e.getAttribute('position') as THREE.BufferAttribute).normalized = true; expect(buildChunks(e)).toBeNull();
    const h = base(); h.setAttribute('position', new THREE.BufferAttribute(new Int16Array(h.getAttribute('position').count * 3), 3)); expect(buildChunks(h)).toBeNull();
    const m = base(); m.morphAttributes.position = [m.getAttribute('position') as THREE.BufferAttribute]; expect(buildChunks(m)).toBeNull();
    const ig = (new THREE.InstancedBufferGeometry() as THREE.BufferGeometry).copy(base()); expect(buildChunks(ig)).toBeNull();
    const s = cloudGeometry(r, MIN_CHUNKS - 1); expect(buildChunks(s)).toBeNull();
  });
});

describe('O-10 — bidang frustum & klasifikasi kotak', () => {
  it('bidang = volume klip WebGL (−w ≤ x, y, z ≤ w) di ruang lokal objek, juga dengan matriks model berputar/berskala', () => {
    const r = rng(5), c4 = new THREE.Vector4(), pl = new Float64Array(24), mg = new Float64Array(6);
    for (let t = 0; t < 200; t++) {
      const cam = randomCamera(r), obj = randomObject(r, new THREE.BufferGeometry(), new THREE.MeshBasicMaterial());
      const pvm = cam.projectionMatrix.clone().multiply(cam.matrixWorldInverse).multiply(obj.matrixWorld);
      expect(frustumPlanes(pvm.elements, 0, pl, mg)).toBe(true);
      for (let i = 0; i < 6; i++) expect(mg[i]).toBeCloseTo(1e-4 * Math.abs(pl[i * 4 + 3]), 12);
      for (let k = 0; k < 50; k++) {
        const p = [(r() * 2 - 1) * 200, (r() * 2 - 1) * 60, (r() * 2 - 1) * 200];
        c4.set(p[0], p[1], p[2], 1).applyMatrix4(pvm);
        const clipIn = [c4.w - c4.x, c4.w + c4.x, c4.w - c4.y, c4.w + c4.y, c4.w - c4.z, c4.w + c4.z];
        for (let i = 0; i < 6; i++) {
          const d = pl[i * 4] * p[0] + pl[i * 4 + 1] * p[1] + pl[i * 4 + 2] * p[2] + pl[i * 4 + 3];
          if (Math.abs(clipIn[i]) > 1e-6) expect(Math.sign(d)).toBe(Math.sign(clipIn[i]));
        }
      }
    }
  });
  it('matriks rusak (NaN / nol) → bidang tidak sah → tidak ada yang dibuang', () => {
    const e = buildChunks(cloudGeometry(rng(6), 20))!;
    const bad = new Array(16).fill(NaN);
    expect(frustumPlanes(bad, MARGIN_ABS)).toBe(false);
    expect(frustumPlanes(new Array(16).fill(0), MARGIN_ABS)).toBe(false);
    computeRuns(e, bad, 4, MARGIN_ABS);
    expect([...e.vis].every(v => v === 1)).toBe(true);
    expect(e.runs).toBe(1); expect(e.rs[0]).toBe(0); expect(e.rc[0]).toBe(e.n);
  });
  it('klasifikasi: 0 hanya bila SEMUA sudut di luar satu bidang lewat marjin; 1 hanya bila semua sudut di dalam semua bidang lewat marjin', () => {
    const r = rng(7), pl = new Float64Array(24), mg = new Float64Array(6), b = new Float32Array(6);
    let outs = 0, ins = 0;
    for (let t = 0; t < 4000; t++) {
      const cam = randomCamera(r);
      frustumPlanes(cam.projectionMatrix.clone().multiply(cam.matrixWorldInverse).elements, MARGIN_ABS, pl, mg);
      const c = [(r() * 2 - 1) * 150, (r() * 2 - 1) * 50, (r() * 2 - 1) * 150], h = [r() * 20, r() * 20, r() * 20];
      for (let a = 0; a < 3; a++) { b[a] = c[a] - h[a]; b[a + 3] = c[a] + h[a]; }
      const k = classifyBox(b, 0, pl, mg);
      const corner = (i: number) => [i & 1 ? b[3] : b[0], i & 2 ? b[4] : b[1], i & 4 ? b[5] : b[2]];
      const dist = (p: number, q: number[]) => pl[p * 4] * q[0] + pl[p * 4 + 1] * q[1] + pl[p * 4 + 2] * q[2] + pl[p * 4 + 3];
      if (k === 0) { outs++; expect([0, 1, 2, 3, 4, 5].some(p => [0, 1, 2, 3, 4, 5, 6, 7].every(i => dist(p, corner(i)) < -mg[p]))).toBe(true); }
      if (k === 1) { ins++; for (let p = 0; p < 6; p++) for (let i = 0; i < 8; i++) expect(dist(p, corner(i))).toBeGreaterThanOrEqual(mg[p]); }
    }
    expect(outs).toBeGreaterThan(500); expect(ins).toBeGreaterThan(30);
  });
});

describe('O-10 — rentang (computeRuns)', () => {
  /** Rujukan: tiap potongan diuji sendiri (tanpa hierarki). */
  function bruteVis(e: ChunkEntry, me: ArrayLike<number>, margin: number) {
    const pl = new Float64Array(24), mg = new Float64Array(6);
    if (!frustumPlanes(me, margin, pl, mg)) return new Uint8Array(e.k).fill(1);
    const v = new Uint8Array(e.k);
    for (let i = 0; i < e.k; i++) v[i] = classifyBox(e.box, i * 6, pl, mg) === 0 ? 0 : 1;
    return v;
  }
  it('hierarki super-potongan = uji per potongan persis; rentang menutup semua potongan terlihat, naik, tidak tumpang tindih, ≤ maxRuns; celah yang dibuang = celah terbesar', () => {
    const r = rng(8);
    let split = 0, partial = 0;
    for (let t = 0; t < 600; t++) {
      const g = cloudGeometry(r, 20 + Math.floor(r() * 150), 120, { ragged: r() < 0.3 ? Math.floor(r() * 60) : 0 });
      const e = buildChunks(g)!, cam = randomCamera(r);
      const me = cam.projectionMatrix.clone().multiply(cam.matrixWorldInverse).elements;
      const K = 1 + Math.floor(r() * MAX_RUNS_CAP);
      computeRuns(e, me, K, MARGIN_ABS);
      const ref = bruteVis(e, me, MARGIN_ABS);
      expect([...e.vis]).toEqual([...ref]);
      const visIdx = [...ref].flatMap((v, i) => v ? [i] : []);
      if (!visIdx.length) { expect(e.runs).toBe(0); expect(e.sent).toBe(0); continue; }
      expect(e.runs).toBeGreaterThanOrEqual(1); expect(e.runs).toBeLessThanOrEqual(K);
      let prevEnd = -1, sent = 0;
      for (let i = 0; i < e.runs; i++) {
        expect(e.rs[i] % CI).toBe(0); expect(e.rs[i]).toBeGreaterThan(prevEnd);
        expect(e.rc[i]).toBeGreaterThan(0);
        prevEnd = e.rs[i] + e.rc[i]; sent += e.rc[i];
        expect(prevEnd).toBeLessThanOrEqual(e.n);
        expect(prevEnd === e.n || prevEnd % CI === 0).toBe(true);
        if (i > 0) { expect(e.mo[i - 1]).toBe(e.rs[i] * e.bpe); expect(e.mc[i - 1]).toBe(e.rc[i]); }
      }
      expect(e.sent).toBe(sent);
      // setiap potongan terlihat ada di sebuah rentang; awal & akhir rentang = potongan terlihat
      const inRun = (c: number) => { for (let i = 0; i < e.runs; i++) if (c * CI >= e.rs[i] && c * CI < e.rs[i] + e.rc[i]) return true; return false; };
      for (const c of visIdx) expect(inRun(c)).toBe(true);
      for (let i = 0; i < e.runs; i++) { expect(ref[e.rs[i] / CI]).toBe(1); expect(ref[Math.ceil((e.rs[i] + e.rc[i]) / CI) - 1]).toBe(1); }
      // celah antar-run asli; yang dibuang (pemisah rentang) = (runs − 1) celah terbesar
      const gaps: number[] = [];
      for (let i = 1; i < visIdx.length; i++) if (visIdx[i] > visIdx[i - 1] + 1) gaps.push(visIdx[i] - visIdx[i - 1] - 1);
      const kept: number[] = [];
      for (let i = 1; i < e.runs; i++) kept.push((e.rs[i] - (e.rs[i - 1] + e.rc[i - 1])) / CI);
      expect(e.runs).toBe(Math.min(K, gaps.length + 1));
      expect(kept.reduce((a, b) => a + b, 0)).toBe([...gaps].sort((a, b) => b - a).slice(0, e.runs - 1).reduce((a, b) => a + b, 0));
      if (K === 1) { expect(e.rs[0]).toBe(visIdx[0] * CI); expect(e.rs[0] + e.rc[0]).toBe(Math.min(e.n, (visIdx[visIdx.length - 1] + 1) * CI)); }
      if (e.runs > 1) split++;
      if (sent < e.n) partial++;
    }
    expect(split).toBeGreaterThan(100); expect(partial).toBeGreaterThan(300);
  });
});

describe('O-10 — material aman verteks', () => {
  it('bawaan & suntikan terdaftar aman; ShaderMaterial, displacementMap, wireframe, hook render, suntikan tak dikenal & farDepth tidak', () => {
    expect(vertexSafe(new THREE.MeshStandardMaterial())).toBe(true);
    expect(vertexSafe(new THREE.MeshLambertMaterial())).toBe(true);
    expect(vertexSafe(new THREE.MeshDepthMaterial())).toBe(true);
    expect(vertexSafe(new THREE.MeshNormalMaterial())).toBe(true);
    const baked = bakedMaterial(new THREE.MeshStandardMaterial());
    expect(vertexSafe(baked)).toBe(true);
    const snow = bakedMaterial(new THREE.MeshStandardMaterial()); chainInject(snow, SNOW_INJ, 'baked-v1');
    expect(snow.customProgramCacheKey()).toBe('baked-v1|lcsnow1');
    expect(vertexSafe(snow)).toBe(true);
    expect(vertexSafe(new THREE.ShaderMaterial())).toBe(false);
    expect(vertexSafe(new THREE.RawShaderMaterial())).toBe(false);
    expect(vertexSafe(new THREE.MeshStandardMaterial({ displacementMap: new THREE.Texture() }))).toBe(false);
    expect(vertexSafe(new THREE.MeshStandardMaterial({ wireframe: true }))).toBe(false);
    const hook = new THREE.MeshStandardMaterial(); hook.onBeforeRender = () => {}; expect(vertexSafe(hook)).toBe(false);
    const unk = new THREE.MeshStandardMaterial(); unk.onBeforeCompile = (sh) => { sh.vertexShader += ''; };
    expect(vertexSafe(unk)).toBe(false);   // kunci bawaan = sumber fungsi suntikan → tidak terdaftar
    const unk2 = new THREE.MeshStandardMaterial(); unk2.onBeforeCompile = () => {}; unk2.customProgramCacheKey = () => 'angin1';
    expect(vertexSafe(unk2)).toBe(false);
    const mixed = bakedMaterial(new THREE.MeshStandardMaterial()); mixed.customProgramCacheKey = () => 'baked-v1|angin1';
    expect(vertexSafe(mixed)).toBe(false);
    expect(vertexSafe(farDepth(new THREE.MeshBasicMaterial(), 'mvSkyFar'))).toBe(false);
  });
  it('material polos & ber-bake yang dibungkus proksi prepass tetap aman (asli & klon: "<kunci>|zpre1")', () => {
    const root = new THREE.Group(), plain = new THREE.MeshStandardMaterial(), baked = bakedMaterial(new THREE.MeshStandardMaterial());
    const geo = cloudGeometry(rng(9), 8);
    root.add(new THREE.Mesh(geo, plain), new THREE.Mesh(geo, baked));
    const pp = new DepthPrepass(); pp.setup(root);
    expect(pp.count).toBe(2);
    const proxies: THREE.Mesh[] = [];
    root.traverse(o => { if ((o as THREE.Mesh).isMesh && ((o as THREE.Mesh).material as THREE.Material).colorWrite === false) proxies.push(o as THREE.Mesh); });
    expect(proxies).toHaveLength(2);
    for (const m of [plain, baked, ...proxies.map(p => p.material as THREE.Material)]) {
      expect(m.customProgramCacheKey()).toMatch(/\|zpre1$/);
      expect(vertexSafe(m)).toBe(true);
    }
    pp.clear();
  });
  /** Isi literal string/template dalam rantai `sh.vertexShader = sh.vertexShader…;` (pemindai sederhana: kutip & kurung). */
  function vertexChains(src: string): string[] {
    const out: string[] = [];
    let at = 0;
    for (;;) {
      const i = src.indexOf('sh.vertexShader = sh.vertexShader', at);
      if (i < 0) return out;
      let j = i, depth = 0, q: string | null = null, lit = '';
      for (; j < src.length; j++) {
        const ch = src[j];
        if (q) { if (ch === '\\') { lit += src[j] + src[j + 1]; j++; continue; } if (ch === q) { out.push(lit); q = null; lit = ''; continue; } lit += ch; continue; }
        if (ch === "'" || ch === '`' || ch === '"') { q = ch; continue; }
        if (ch === '(') depth++; else if (ch === ')') depth--; else if (ch === ';' && depth === 0) break;
      }
      at = j;
    }
  }
  it('sumber tiap suntikan terdaftar hanya menambah deklarasi & menulis varying (v…) — tidak menggeser verteks', () => {
    const files: [string, string, string[]][] = [
      ['baked-v1', nl(BAKE_SRC), ["c.customProgramCacheKey = () => 'baked-v1';"]],
      ['lcsnow1', nl(LC_MAT_SRC), ["key: 'lcsnow1',"]],
      ['lc-twinkle1', nl(LC_MAT_SRC), ["twinkle.customProgramCacheKey = () => 'lc-twinkle1';"]],
      ['sy-uber2', nl(SY_MAT_SRC), ["key: 'sy-uber2', uniforms: U,"]],
      ['ap-reactor1', nl(AP_MAT_SRC), ["reactor.customProgramCacheKey = () => 'ap-reactor1';"]],
      ['zpre1', nl(PREPASS_SRC), ["key = () => baseKey + '|zpre1';"]],
      ['wskin1', nl(SKIN_SRC), ["m.customProgramCacheKey = () => 'wskin1';"]],
    ];
    expect(new Set(files.map(x => x[0]))).toEqual(new Set(VERTEX_SAFE_PARTS));
    const ok = /^(\s*|#include <\w+>|#(ifdef|ifndef|if|else|elif|endif)\b.*|(varying|attribute|uniform|in|out) (highp |mediump |lowp )?\w+ \w+;|(if \( [^)]*\) )?v[A-Z]\w* = [^;]*;)$/;
    for (const [key, src, marks] of files) {
      for (const m of marks) expect(src, key).toContain(m);
      // tidak ada penulisan posisi di berkas mana pun yang membawa suntikan aman
      expect(src, key).not.toMatch(/\b(gl_Position|transformed|mvPosition)\b(\.[xyzw]{1,4})?\s*([+\-*/]?=)(?!=)/);
      expect(src, key).not.toMatch(/#include <project_vertex>'\s*,/);   // tidak mengganti potongan proyeksi
      if (key === 'wskin1') continue;   // isi VERT_MAIN dijaga tests/postfx.test.ts (hanya vSk… = …;)
      const lits = vertexChains(src);
      // pemindai benar-benar menemukan suntikan verteks (cari + ganti per .replace) — kalau tidak, cek baris di bawah kosong
      expect(lits.length, key).toBe({ 'baked-v1': 4, lcsnow1: 8, 'lc-twinkle1': 8, 'sy-uber2': 4, 'ap-reactor1': 0, zpre1: 0 }[key]);
      for (const lit of lits) for (const line of lit.replace(/\\n/g, '\n').replace(/\\t/g, '\t').split('\n')) expect(line.trim(), `${key}: ${line}`).toMatch(ok);
    }
    // reaktor Apex & proksi prepass: suntikan fragmen saja
    const reactor = nl(AP_MAT_SRC).slice(nl(AP_MAT_SRC).indexOf('reactor.onBeforeCompile'), nl(AP_MAT_SRC).indexOf("reactor.customProgramCacheKey"));
    expect(reactor).not.toContain('vertexShader');
    expect(nl(PREPASS_SRC)).not.toContain('vertexShader');
  });
});

describe('O-10 — pembungkus renderBufferDirect (renderer tiruan)', () => {
  const grid = () => {
    // potongan berderet sepanjang X (−300…+300): kamera di tengah menghadap +X / −X / +Z memotong awalan, akhiran, & tengah
    const pos: number[] = [], idx: number[] = [];
    for (let c = 0; c < 60; c++) for (let t = 0; t < CHUNK_TRIS; t++) {
      const x = -300 + c * 10 + (t % 8), z = Math.floor(t / 8) - 4, b = pos.length / 3;
      pos.push(x, 0, z, x + 0.8, 0, z, x, 0.8, z + 0.5); idx.push(b, b + 1, b + 2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
    return g;
  };
  const look = (x: number, y: number, z: number, yaw: number, pitch = 0) => {
    const cam = new THREE.PerspectiveCamera(70, 16 / 9, 0.1, 300);
    cam.position.set(x, y, z); cam.rotation.order = 'YXZ'; cam.rotation.set(pitch, yaw, 0); cam.updateMatrixWorld(true);
    return cam;
  };
  it('rentang pertama lewat three (grup), sisanya satu panggilan multi-draw (offset byte, tipe indeks) + info; tanpa ekstensi = 1 rentang', () => {
    const g = grid(), mat = new THREE.MeshStandardMaterial(), mesh = new THREE.Mesh(g, mat), root = new THREE.Group();
    root.add(mesh); root.updateMatrixWorld(true);
    for (const multi of [true, false]) {
      const fr = fakeRenderer({ multi }), cc = new ChunkCull(fr.r);
      cc.attach(root);
      expect(cc.count).toBe(1); expect(cc.active).toBe(true); expect(cc.multi).toBe(multi);
      // menghadap −Z dari tengah: potongan di kedua sisi X jauh di luar layar, tengah terlihat
      const cam = look(0, 30, 120, 0, -0.25);
      const rr = drawRanges(cc, fr, cam, mesh);
      expect(fr.log[0].kind).toBe('orig'); expect(fr.log[0].group).toBe(true);
      expect(rr[0][0]).toBeGreaterThan(0);
      expect(rr[rr.length - 1][0] + rr[rr.length - 1][1]).toBeLessThan(g.index!.count);
      if (!multi) { expect(rr).toHaveLength(1); expect(fr.info).toHaveLength(0); }
      // menghadap +X dari X = −50: sebagian awalan di belakang kamera
      const cam2 = look(-50, 20, 0, -Math.PI / 2, -0.3);
      const r2 = drawRanges(cc, fr, cam2, mesh);
      expect(r2[0][0]).toBeGreaterThan(0);
      for (let i = 1; i < r2.length; i++) expect(r2[i][0]).toBeGreaterThan(r2[i - 1][0] + r2[i - 1][1] - 1);
      if (multi) {
        // rentang di tengah: kamera atas menengadah sedikit ke bawah pada X = 0 dengan FOV sempit → dua sisi terpotong (≥ 1 rentang)
        const before = fr.info.length;
        const cam3 = new THREE.PerspectiveCamera(20, 1, 0.1, 2000); cam3.position.set(0, 400, 0); cam3.lookAt(0, 0, 0); cam3.updateMatrixWorld(true);
        const r3 = drawRanges(cc, fr, cam3, mesh);
        expect(r3.length).toBeGreaterThanOrEqual(1);
        if (r3.length > 1) { expect(fr.log.slice(1).every(l => l.kind === 'multi')).toBe(true); expect(fr.info.length).toBe(before + 1); expect(fr.info[fr.info.length - 1]).toBe(r3.slice(1).reduce((s, x) => s + x[1], 0)); }
      }
      expect(fr.warned()).toBe(0);   // ekstensi ditanya lewat has() dulu: tanpa peringatan three "extension not supported"
    }
  });
  it('multi-draw pasti terpakai: potongan diletakkan teracak (indeks ≠ urutan ruang) → 7 kelompok terlihat digabung jadi 4 rentang', () => {
    // potongan c di x = −300 + 10·((7c) mod 60): kamera atas ortografis x −45…45 → potongan {4, 13, 21, 22, 30, 38, 39, 47, 56}
    const pos: number[] = [], idx: number[] = [];
    for (let c = 0; c < 60; c++) for (let t = 0; t < CHUNK_TRIS; t++) {
      const x = -300 + ((7 * c) % 60) * 10 + (t % 8) * 0.5, z = Math.floor(t / 8) * 0.5 - 2, b = pos.length / 3;
      pos.push(x, 0, z, x + 0.4, 0, z, x, 0.3, z + 0.4); idx.push(b, b + 1, b + 2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
    const mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial()), root = new THREE.Group(); root.add(mesh); root.updateMatrixWorld(true);
    const cam = new THREE.OrthographicCamera(-45, 45, 20, -20, 0.1, 500);
    cam.position.set(0, 100, 0); cam.lookAt(0, 0, 0); cam.updateMatrixWorld(true);
    const want = [4, 13, 21, 22, 30, 38, 39, 47, 56];
    const pl = new Float64Array(24), mg = new Float64Array(6), e0 = buildChunks(g)!;
    frustumPlanes(new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse).elements, MARGIN_ABS, pl, mg);
    expect([...Array(60).keys()].filter(c => classifyBox(e0.box, c * 6, pl, mg) !== 0)).toEqual(want);
    const fr = fakeRenderer({ multi: true }), cc = new ChunkCull(fr.r); cc.attach(root);
    const rr = drawRanges(cc, fr, cam, mesh);
    expect(fr.log.map(l => l.kind)).toEqual(['orig', 'multi', 'multi', 'multi']);
    expect(fr.log[0].group).toBe(true);
    const C = (a: number, b: number) => [a * CI, (b - a + 1) * CI];
    // celah antar-potongan terlihat: 4→13 (8), 13→21 (7), 22→30 (7), 30→38 (7), 39→47 (7), 47→56 (8)
    // → 3 pemisah = celah terbesar: 8, 8, lalu 7 yang paling awal (13→21); celah lain ikut dikirim
    expect(rr).toEqual([C(4, 4), C(13, 13), C(21, 47), C(56, 56)]);
    expect(fr.info).toEqual([CI + 27 * CI + CI]);   // sub-draw multi = rentang 2..4 dalam SATU info.update
    expect(cc.idxSent).toBe(rr.reduce((s, x) => s + x[1], 0));
    // tanpa ekstensi: satu rentang awal..akhir
    const f1 = fakeRenderer({ multi: false }), c1 = new ChunkCull(f1.r); c1.attach(root);
    expect(drawRanges(c1, f1, cam, mesh)).toEqual([C(4, 56)]);
    expect(f1.info).toEqual([]);
    // maxRuns 8 → ketujuh kelompok terpisah
    cc.maxRuns = 8;
    expect(drawRanges(cc, fr, cam, mesh)).toEqual([C(4, 4), C(13, 13), C(21, 22), C(30, 30), C(38, 39), C(47, 47), C(56, 56)]);
  });
  it('seluruh potongan di luar layar → tidak ada draw sama sekali (seperti objek yang di-cull three)', () => {
    const g = grid(), mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial()), root = new THREE.Group(); root.add(mesh); root.updateMatrixWorld(true);
    const fr = fakeRenderer({ multi: true }), cc = new ChunkCull(fr.r); cc.attach(root);
    expect(drawRanges(cc, fr, look(0, 50, 0, 0, Math.PI / 2 - 0.01), mesh)).toEqual([]);   // menengadah lurus ke atas
    expect(cc.idxSent).toBe(0); expect(cc.idxAsked).toBe(g.index!.count);
  });
  it('jalur biasa (draw utuh tanpa grup): dimatikan, grup three, material tidak aman, drawRange khusus, posisi/indeks berubah, kedalaman terbalik/logaritmik, XR, hook objek, instanced/skinned, tidak terdaftar, sesudah detach', () => {
    const g = grid(), mat = new THREE.MeshStandardMaterial(), mesh = new THREE.Mesh(g, mat), root = new THREE.Group(); root.add(mesh); root.updateMatrixWorld(true);
    const cam = look(-50, 20, 0, -Math.PI / 2, -0.3), n = g.index!.count;
    const full = (fr: ReturnType<typeof fakeRenderer>) => { expect(fr.log).toHaveLength(1); expect(fr.log[0]).toMatchObject({ kind: 'orig', start: 0, count: n, group: false }); };
    const mk = (o: Parameters<typeof fakeRenderer>[0] = { multi: true }) => { const fr = fakeRenderer(o); const cc = new ChunkCull(fr.r); cc.attach(root); return { fr, cc }; };
    { const { fr, cc } = mk(); expect(drawRanges(cc, fr, cam, mesh)[0][0]).toBeGreaterThan(0); }   // kontrol: memang terpangkas
    { const { fr, cc } = mk(); cc.enabled = false; drawRanges(cc, fr, cam, mesh); full(fr); }
    { const { fr, cc } = mk(); fr.log.length = 0; fr.r.renderBufferDirect(cam, null as unknown as THREE.Scene, g, mat, mesh, { start: 0, count: n, materialIndex: 0 });
      expect(fr.log).toEqual([{ kind: 'orig', start: 0, count: n, group: true }]); void cc; }
    { const { fr, cc } = mk(); const m2 = new THREE.Mesh(g, new THREE.ShaderMaterial()); m2.updateMatrixWorld(true); drawRanges(cc, fr, cam, m2); full(fr); }
    { const { fr, cc } = mk(); const m2 = new THREE.Mesh(g, farDepth(new THREE.MeshBasicMaterial(), 'k')); m2.updateMatrixWorld(true); drawRanges(cc, fr, cam, m2); full(fr); }
    { const { fr, cc } = mk(); g.setDrawRange(0, n - 3); fr.log.length = 0; fr.r.renderBufferDirect(cam, null as unknown as THREE.Scene, g, mat, mesh, null as unknown as THREE.GeometryGroup);
      expect(fr.log[0]).toMatchObject({ kind: 'orig', start: 0, count: n, group: false }); g.setDrawRange(0, Infinity); void cc; }
    { const { fr, cc } = mk(); g.index!.needsUpdate = true; drawRanges(cc, fr, cam, mesh); full(fr); }
    { const { fr, cc } = mk(); g.getAttribute('position').needsUpdate = true; drawRanges(cc, fr, cam, mesh); full(fr); }
    { const { fr, cc } = mk({ multi: true, caps: { reversedDepthBuffer: true } }); drawRanges(cc, fr, cam, mesh); full(fr); }
    { const { fr, cc } = mk({ multi: true, caps: { logarithmicDepthBuffer: true } }); drawRanges(cc, fr, cam, mesh); full(fr); }
    { const { fr, cc } = mk({ multi: true, xr: true }); drawRanges(cc, fr, cam, mesh); full(fr); }
    { const { fr, cc } = mk(); const m2 = new THREE.Mesh(g, mat); m2.onBeforeRender = () => {}; m2.updateMatrixWorld(true); drawRanges(cc, fr, cam, m2); full(fr); }
    { const { fr, cc } = mk(); const im = new THREE.InstancedMesh(g, mat, 2); im.updateMatrixWorld(true); drawRanges(cc, fr, cam, im as unknown as THREE.Mesh); full(fr); }
    { const { fr, cc } = mk(); const sk = new THREE.SkinnedMesh(g, mat); sk.updateMatrixWorld(true); drawRanges(cc, fr, cam, sk); full(fr); }
    { const { fr, cc } = mk(); const other = grid(); const m2 = new THREE.Mesh(other, mat); m2.updateMatrixWorld(true); drawRanges(cc, fr, cam, m2);
      expect(fr.log).toEqual([{ kind: 'orig', start: 0, count: other.index!.count, group: false }]); }
    { const { fr, cc } = mk(); cc.detach(); expect(cc.count).toBe(0); expect(cc.active).toBe(false); drawRanges(cc, fr, cam, mesh); full(fr); }
    { const { fr, cc } = mk(); const ln = new THREE.LineSegments(g, new THREE.LineBasicMaterial()); ln.updateMatrixWorld(true); drawRanges(cc, fr, cam, ln as unknown as THREE.Mesh); full(fr); }
  });
  it('cache per kamera: dihitung ulang saat matriks, marjin, atau maxRuns berubah; proksi berbagi geometri memakai hasil yang sama; dua kamera berselang benar', () => {
    const g = grid(), mat = new THREE.MeshStandardMaterial(), mesh = new THREE.Mesh(g, mat), root = new THREE.Group(); root.add(mesh);
    const proxy = new THREE.Mesh(g, mat.clone()); proxy.matrixAutoUpdate = false; root.add(proxy); root.updateMatrixWorld(true);
    const fr = fakeRenderer({ multi: true }), cc = new ChunkCull(fr.r); cc.attach(root);
    expect(cc.count).toBe(1);
    const A = look(-50, 20, 0, -Math.PI / 2, -0.3), B = look(120, 10, 0, Math.PI / 2, -0.2);
    const ra = drawRanges(cc, fr, A, mesh);
    expect(drawRanges(cc, fr, A, proxy)).toEqual(ra);
    const rb = drawRanges(cc, fr, B, mesh);
    expect(rb).not.toEqual(ra);
    expect(drawRanges(cc, fr, A, mesh)).toEqual(ra);
    // regresi: marjin diubah → harus dihitung ulang (dulu hasil lama dipakai karena kunci cache hanya matriks)
    cc.marginAbs = -40; const neg = drawRanges(cc, fr, A, mesh);
    expect(neg.reduce((s, x) => s + x[1], 0)).toBeLessThan(ra.reduce((s, x) => s + x[1], 0));
    cc.marginAbs = MARGIN_ABS; expect(drawRanges(cc, fr, A, mesh)).toEqual(ra);
    cc.maxRuns = 1; const one = drawRanges(cc, fr, A, mesh); expect(one).toHaveLength(1);
    expect(one[0][0]).toBe(ra[0][0]); expect(one[0][0] + one[0][1]).toBe(ra[ra.length - 1][0] + ra[ra.length - 1][1]);
    cc.maxRuns = MAX_RUNS; expect(drawRanges(cc, fr, A, mesh)).toEqual(ra);
    // objek pindah (matrixWorld berubah) → dihitung ulang
    mesh.position.x = 200; mesh.updateMatrixWorld(true);
    expect(drawRanges(cc, fr, A, mesh)).not.toEqual(ra);
  });
  it('BUKTI IDENTIK: setiap segitiga yang tidak dikirim semua titiknya di luar bidang klip yang sama (emulasi float32 shader) — kamera, objek & geometri acak; kontrol negatif (marjin −1) melanggar', () => {
    const r = rng(10);
    let skipped = 0, drawn = 0, negViol = 0;
    const c = new Float64Array(4), P32: number[] = [], MV: number[] = [];
    for (let t = 0; t < 260; t++) {
      const g = cloudGeometry(r, 24 + Math.floor(r() * 60), 120, { u16: r() < 0.3, ragged: r() < 0.3 ? Math.floor(r() * 50) : 0 });
      const mesh = randomObject(r, g, new THREE.MeshStandardMaterial()), root = new THREE.Group(); root.add(mesh);
      const fr = fakeRenderer({ multi: r() < 0.8 }), cc = new ChunkCull(fr.r); cc.attach(root);
      cc.maxRuns = 1 + Math.floor(r() * MAX_RUNS_CAP);
      const cam = randomCamera(r);
      const mvm = new THREE.Matrix4().multiplyMatrices(cam.matrixWorldInverse, mesh.matrixWorld);
      P32.length = 0; P32.push(...cam.projectionMatrix.elements); MV.length = 0; MV.push(...mvm.elements);
      const pa = g.getAttribute('position').array, ia = g.index!.array, n = g.index!.count;
      const check = (margin: number) => {
        cc.marginAbs = margin;
        const rr = drawRanges(cc, fr, cam, mesh);
        const sent = new Uint8Array(n / 3);
        let prev = -1;
        for (const [s, k] of rr) { expect(s).toBeGreaterThan(prev); prev = s + k - 1; for (let i = s; i < s + k; i += 3) sent[i / 3] = 1; }
        let viol = 0;
        for (let tri = 0; tri < n / 3; tri++) {
          if (sent[tri]) { if (margin === MARGIN_ABS) drawn++; continue; }
          let common = 63;
          for (let v = 0; v < 3; v++) { const vi = ia[tri * 3 + v]; common &= outBits(clipF32(P32, MV, pa[vi * 3], pa[vi * 3 + 1], pa[vi * 3 + 2], c)); }
          if (common === 0) viol++;
          else if (margin === MARGIN_ABS) skipped++;
        }
        return viol;
      };
      expect(check(MARGIN_ABS)).toBe(0);
      negViol += check(-1);
    }
    expect(skipped).toBeGreaterThan(200000);   // uji benar-benar memotong banyak segitiga
    expect(drawn).toBeGreaterThan(100000);
    expect(negViol).toBeGreaterThan(0);        // pemeriksa mendeteksi pemotongan segitiga yang masih (sebagian) di layar
  });
});

describe('O-10 — asumsi sumber three & penyambungan', () => {
  it('three r186: renderBufferDirect = properti instance yang dipanggil renderObject & bayangan; grup membatasi rentang; draw terakhir = drawElements', () => {
    const r = nl(T_RENDERER);
    expect(r).toContain('this.renderBufferDirect = function ( camera, scene, geometry, material, object, group ) {');
    expect(r).toContain('_this.renderBufferDirect( camera, scene, geometry, material, object, group );');
    expect(nl(T_SHADOW)).toContain('renderer.renderBufferDirect( shadowCamera, null, geometry, depthMaterial, object, null );');
    expect(nl(T_SHADOW)).toMatch(/function WebGLShadowMap\( renderer, objects, capabilities \) {/);
    expect(r).toContain('drawStart = Math.max( drawStart, group.start * rangeFactor );');
    expect(r).toContain('drawEnd = Math.min( drawEnd, ( group.start + group.count ) * rangeFactor );');
    expect(r).toContain('bindingStates.setup( object, material, program, geometry, index );');
    // jalur biasa diakhiri renderer.render(drawStart, drawCount) lalu fungsi selesai (keadaan draw tetap terpasang untuk multi-draw)
    const body = r.slice(r.indexOf('this.renderBufferDirect = function'), r.indexOf('// Compile'));
    expect(body.replace(/\s+/g, ' ')).toMatch(/} else { renderer\.render\( drawStart, drawCount \); } };\s*$/);
    expect(r).toContain("object.modelViewMatrix.multiplyMatrices( camera.matrixWorldInverse, object.matrixWorld );");
    expect(r).toContain('_this.extensions = extensions;');
    const idx = nl(T_IDX);
    expect(idx).toContain('gl.drawElements( mode, count, type, start * bytesPerElement );');
    expect(idx).toContain('extension.multiDrawElementsWEBGL( mode, counts, 0, type, starts, 0, drawCount );');
    expect(idx).toContain('info.update( elementCount, mode, 1 );');
    const at = nl(T_ATTR);
    expect(at).toMatch(/array instanceof Uint16Array[\s\S]*?type = gl\.UNSIGNED_SHORT;/);
    expect(at).toMatch(/array instanceof Uint32Array \) {\s*type = gl\.UNSIGNED_INT;/);
    expect(nl(T_INFO)).toContain('function update( count, mode, instanceCount ) {');
    expect(nl(T_EXT)).toMatch(/has: function \( name \) {\s*return getExtension\( name \) !== null;/);
  });
  it('Engine memasang ChunkCull & melaporkannya di "optimasi"; Game mendaftarkan grup map setelah dibangun & melepas sebelum dibongkar; saklar uji lewat DEBUG', () => {
    const e = nl(ENGINE_SRC), g = nl(GAME_SRC), cc = nl(CC_SRC);
    expect(e).toContain('this.chunkCull = new ChunkCull(this.renderer);');
    expect(e).toContain("if (cc.count > 0) o.push(!cc.enabled ? 'culling potongan MATI' : cc.multi ? 'culling potongan' : 'culling awal/akhir');");
    const unload = g.indexOf('engine.chunkCull.detach();'), dispose = g.indexOf('ctx.map.dispose();');
    expect(unload).toBeGreaterThan(0); expect(unload).toBeLessThan(dispose);
    const build = g.indexOf('ctx.map = def.build('), attach = g.indexOf('engine.chunkCull.attach(ctx.map.group);'), prepass = g.indexOf('engine.prepass.setup(ctx.map.group);');
    expect(attach).toBeGreaterThan(build); expect(attach).toBeLessThan(prepass);
    expect(g).toContain("cull: !(DEBUG && new URLSearchParams(location.search).get('cull') === '0') };");
    expect(g).toContain('this.engine.chunkCull.enabled = ctx.debug.cull;');
    expect(nl(PANEL_SRC)).toContain("${chk('cull', 'Culling potongan map (uji performa)')}");
    expect(cc).not.toMatch(/localStorage|sessionStorage/);
    expect(MAX_RUNS).toBeLessThanOrEqual(MAX_RUNS_CAP);
  });
});
