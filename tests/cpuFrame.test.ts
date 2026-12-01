// tests/cpuFrame.test.ts — biaya JS per frame (Track D 2026-12-01: layar 144–165 Hz; di Chrome CPU lalu GPU berurutan per frame).
// Semua optimasi di sini HARUS identik hasilnya dengan jalur lama:
// 1) core/SceneMatrices: matriks dunia sekali per frame, rantai terlihat saja = updateMatrixWorld three bit per bit;
// 2) core/renderSort: urutan opaque = painterSortStable three persis; bagian karakter bermaterial bersama diurutkan seperti dulu;
// 3) BlockyCharacter: satu material bersama per karakter — emisi tiap bagian yang tampil sama dengan material per bagian;
// 4) PostFX (ULTRA): penyembunyian Points/Line pass normal GTAO hanya di rantai terlihat — himpunan yang dirender sama;
// 5) Physics.step: pipeline Rapier tanpa pemetaan ulang O(n collider) — simulasi & peta pembungkus JS sama dengan world.step().
import { beforeAll, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { WebGLRenderList } from 'three/src/renderers/webgl/WebGLRenderLists.js';
import { updateVisibleMatrices } from '../src/core/SceneMatrices';
import { opaqueSort, type SortItem } from '../src/core/renderSort';
import { lightVisibilityOverride } from '../src/core/PostFX';
import { RAPIER, physics, stepWorld } from '../src/physics/Physics';
import { BlockyCharacter, PART_KEYS, type AnimState } from '../src/entities/BlockyCharacter';

// atlas karakter = kanvas 2D (tidak ada di Node) → tiruan: tekstur & geometri kosong, cukup untuk material & mesh
vi.mock('../src/entities/CharacterArt', () => {
  const tex = new THREE.Texture();
  const g = () => new THREE.BoxGeometry(1, 1, 1);
  const parts = { head: g(), upper: g(), lower: g(), armR: g(), armL: g(), legR: g(), legL: g() };
  const chip = { head: 1, upper: 2, lower: 3, armR: 4, armL: 5, legR: 6, legL: 7 };
  const art = { texture: tex, parts, chip, glow: null, debrisMat: new THREE.MeshLambertMaterial() };
  return { characterArt: () => art };
});

/** PRNG tetap (mulberry32). */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// ───────────────────────────────── 1) matriks dunia sekali per frame
/** Pohon acak yang sama untuk benih yang sama: Group/Mesh/kamera, sebagian tersembunyi, matrixAutoUpdate / matrixWorldAutoUpdate mati. */
function tree(seed: number): { root: THREE.Scene; nodes: THREE.Object3D[] } {
  const r = rng(seed), root = new THREE.Scene(), nodes: THREE.Object3D[] = [root];
  const geo = new THREE.BoxGeometry(1, 1, 1), mat = new THREE.MeshBasicMaterial();
  for (let i = 0; i < 260; i++) {
    const parent = nodes[Math.floor(r() * nodes.length)];
    const k = r();
    const o: THREE.Object3D = k < 0.45 ? new THREE.Group() : k < 0.93 ? new THREE.Mesh(geo, mat) : new THREE.PerspectiveCamera(60, 1.5, 0.1, 100);
    o.position.set(r() * 20 - 10, r() * 6, r() * 20 - 10);
    o.rotation.set(r() * 6, r() * 6, r() * 6);
    if (r() < 0.2) o.scale.set(0.5 + r(), 0.5 + r(), 0.5 + r());
    if (r() < 0.12) o.visible = false;
    if (r() < 0.1) { o.matrixAutoUpdate = false; o.updateMatrix(); }
    if (r() < 0.04) { o.matrixWorldAutoUpdate = false; o.matrixWorld.makeTranslation(r(), r(), r()); }
    parent.add(o);
    nodes.push(o);
  }
  return { root, nodes };
}

function inVisibleChain(o: THREE.Object3D): boolean {
  for (let a: THREE.Object3D | null = o; a; a = a.parent) if (a.visible === false) return false;
  return true;
}

/** Di bawah node berkelas penimpa updateMatrixWorld (kamera) yang rantainya terlihat: subpohon dihitung metode kelas itu (seluruhnya). */
function underDelegate(o: THREE.Object3D): boolean {
  for (let a = o.parent; a; a = a.parent) if (a.updateMatrixWorld !== THREE.Object3D.prototype.updateMatrixWorld && inVisibleChain(a)) return true;
  return false;
}

function sameMatrix(a: THREE.Matrix4, b: THREE.Matrix4): boolean {
  for (let i = 0; i < 16; i++) if (!Object.is(a.elements[i], b.elements[i])) return false;
  return true;
}

describe('SceneMatrices — matriks dunia sekali per frame, rantai terlihat saja', () => {
  it('rantai terlihat = updateMatrixWorld three bit per bit (termasuk kamera anak & matrixAutoUpdate mati); tersembunyi tidak disentuh', () => {
    for (const seed of [1, 7, 42]) {
      const A = tree(seed), B = tree(seed);
      const before = B.nodes.map(o => o.matrixWorld.clone());
      A.root.updateMatrixWorld();
      const n = updateVisibleMatrices(B.root);
      let visible = 0, hidden = 0;
      for (let i = 0; i < A.nodes.length; i++) {
        const a = A.nodes[i], b = B.nodes[i];
        if (inVisibleChain(b) || underDelegate(b)) {
          if (inVisibleChain(b)) visible++;
          expect(sameMatrix(a.matrixWorld, b.matrixWorld), `node ${i}`).toBe(true);
          if ((a as THREE.Camera).isCamera) expect(sameMatrix((a as THREE.Camera).matrixWorldInverse, (b as THREE.Camera).matrixWorldInverse)).toBe(true);
        } else {
          hidden++;
          expect(sameMatrix(before[i], b.matrixWorld), `tersembunyi ${i}`).toBe(true);
        }
      }
      expect(hidden).toBeGreaterThan(20);
      // jumlah node yang dihitung = rantai terlihat, subpohon kamera dihitung 1 (metodenya sendiri, termasuk anak tersembunyinya)
      expect(n).toBe(B.nodes.filter(o => inVisibleChain(o) && !underDelegate(o)).length);
      expect(n).toBeLessThan(visible);
    }
  });

  it('frame berikut: objek bergerak, subpohon tersembunyi tampil lagi → matriksnya diperbarui sebelum digambar (= three)', () => {
    const A = tree(3), B = tree(3);
    A.root.updateMatrixWorld(); updateVisibleMatrices(B.root);
    const r = rng(99);
    for (let f = 0; f < 6; f++) {
      for (let i = 1; i < A.nodes.length; i++) {
        const u = r(), v = r(), w = r();
        if (u < 0.3) { A.nodes[i].position.x += v; B.nodes[i].position.x += v; }
        if (u > 0.85) { A.nodes[i].visible = !A.nodes[i].visible; B.nodes[i].visible = !B.nodes[i].visible; }
        if (w < 0.05 && !A.nodes[i].matrixAutoUpdate) {   // matriks lokal manual (seperti proksi depth prepass / rotor Apex)
          A.nodes[i].matrix.makeRotationY(v); B.nodes[i].matrix.makeRotationY(v);
        }
      }
      A.root.updateMatrixWorld(); updateVisibleMatrices(B.root);
      for (let i = 0; i < A.nodes.length; i++) if (inVisibleChain(B.nodes[i])) expect(sameMatrix(A.nodes[i].matrixWorld, B.nodes[i].matrixWorld), `frame ${f} node ${i}`).toBe(true);
    }
  });

  it('SkinnedMesh: tulang & bindMatrixInverse lewat metode kelasnya sendiri (= three)', () => {
    const make = () => {
      const s = new THREE.Scene(), g = new THREE.Group(); g.position.set(1, 2, 3); g.rotation.y = 0.7; s.add(g);
      const b0 = new THREE.Bone(), b1 = new THREE.Bone(); b1.position.y = 1; b1.rotation.z = 0.4; b0.add(b1);
      const geo = new THREE.BoxGeometry(1, 2, 1);
      const n = geo.attributes.position.count;
      geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Array(n * 4).fill(0), 4));
      geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(new Array(n * 4).fill(0).map((_, i) => (i % 4 === 0 ? 1 : 0)), 4));
      const m = new THREE.SkinnedMesh(geo, new THREE.MeshBasicMaterial());
      m.add(b0); m.bind(new THREE.Skeleton([b0, b1])); m.position.x = 2; g.add(m);
      return { s, m, b1 };
    };
    const A = make(), B = make();
    A.s.updateMatrixWorld(); updateVisibleMatrices(B.s);
    expect(sameMatrix(A.m.matrixWorld, B.m.matrixWorld)).toBe(true);
    expect(sameMatrix(A.m.bindMatrixInverse, B.m.bindMatrixInverse)).toBe(true);
    expect(sameMatrix(A.b1.matrixWorld, B.b1.matrixWorld)).toBe(true);
  });
});

// ───────────────────────────────── 2) urutan gambar opaque
interface FakeObj { id: number; renderOrder: number; isInstancedMesh?: boolean; isSkinnedMesh?: boolean; userData: Record<string, unknown> }
interface FakeMat { id: number; transmission: number; transparent: boolean }
const CAM = { reversedDepth: false } as unknown as THREE.Camera;

function sortedIds(items: [FakeObj, FakeMat, number, number][], custom: ((a: SortItem, b: SortItem) => number) | null): number[] {
  const list = new (WebGLRenderList as unknown as new () => {
    init(): void; push(o: unknown, g: unknown, m: unknown, go: number, z: number, gr: unknown, c: unknown): void;
    sort(a: unknown, b: unknown): void; opaque: { object: FakeObj }[];
  })();
  list.init();
  for (const [o, m, go, z] of items) list.push(o, null, m, go, z, null, CAM);
  list.sort(custom, null);
  return list.opaque.map(it => it.object.id);
}

describe('renderSort — urutan opaque', () => {
  it('tanpa sortMatId = painterSortStable three persis (2000 daftar acak dengan nilai kembar)', () => {
    const r = rng(5);
    for (let t = 0; t < 2000; t++) {
      const n = 2 + Math.floor(r() * 40), items: [FakeObj, FakeMat, number, number][] = [];
      const mats: FakeMat[] = Array.from({ length: 1 + Math.floor(r() * 6) }, (_, i) => ({ id: 10 + i * 3, transmission: 0, transparent: false }));
      for (let i = 0; i < n; i++) {
        const o: FakeObj = { id: 100 + i, renderOrder: [0, 0, 0, -100000, 4][Math.floor(r() * 5)], isInstancedMesh: r() < 0.2, isSkinnedMesh: r() < 0.1, userData: {} };
        items.push([o, mats[Math.floor(r() * mats.length)], r() < 0.85 ? 0 : 1, Math.floor(r() * 5) / 4]);
      }
      expect(sortedIds(items, opaqueSort)).toEqual(sortedIds(items, null));
    }
  });

  it('bagian karakter bermaterial bersama + sortMatId = urutan seperti material per bagian (dulu), di antara objek lain', () => {
    const r = rng(11);
    for (let t = 0; t < 500; t++) {
      const old: [FakeObj, FakeMat, number, number][] = [], now: [FakeObj, FakeMat, number, number][] = [];
      let id = 1, mid = 1;
      const other = () => { const m: FakeMat = { id: mid++, transmission: 0, transparent: false }; mid += Math.floor(r() * 3); return m; };
      const pool = [other(), other(), other()];
      for (let c = 0; c < 4; c++) {
        // karakter: material bersama (id S) lalu 7 material bagian (S+1..S+7) — urutan pembuatan di BlockyCharacter
        const shared: FakeMat = { id: mid++, transmission: 0, transparent: false };
        const per = PART_KEYS.map(() => ({ id: mid++, transmission: 0, transparent: false }) as FakeMat);
        for (let k = 0; k < 7; k++) {
          const z = Math.floor(r() * 4) / 4;
          const o1: FakeObj = { id: id, renderOrder: 0, userData: {} }, o2: FakeObj = { id: id++, renderOrder: 0, userData: { sortMatId: per[k].id } };
          const flashing = r() < 0.1;   // bagian yang sedang berkilat memakai materialnya sendiri
          old.push([o1, per[k], 0, z]); now.push([o2, flashing ? per[k] : shared, 0, z]);
        }
        const m = other(); pool.push(m);
      }
      for (let i = 0; i < 20; i++) {
        const m = pool[Math.floor(r() * pool.length)], z = Math.floor(r() * 4) / 4;
        old.push([{ id, renderOrder: 0, userData: {} }, m, 0, z]); now.push([{ id: id++, renderOrder: 0, userData: {} }, m, 0, z]);
      }
      expect(sortedIds(now, opaqueSort)).toEqual(sortedIds(old, null));
    }
  });
});

// ───────────────────────────────── 3) material bersama karakter
const IDLE: AnimState = { speed: 0, sprinting: false, crouchT: 0, airborne: false, pitch: 0, reload: -1, throwPose: NaN, lowReady: false, melee: -1 };
type Shown = THREE.MeshLambertMaterial;

describe('BlockyCharacter — satu material bersama per karakter', () => {
  it('bawaan: 7 bagian = 1 material; sortMatId = id material per bagian (urut PART_KEYS); program sama', () => {
    const c = new BlockyCharacter(1, 'blue', true, 'm');
    const shown = new Set(PART_KEYS.map(k => c.visuals[k].material));
    expect(shown.size).toBe(1);
    const sm = [...shown][0] as Shown;
    for (const k of PART_KEYS) expect(sm).not.toBe(c.mats[k]);
    const ids = PART_KEYS.map(k => c.visuals[k].userData.sortMatId as number);
    expect(ids).toEqual(PART_KEYS.map(k => (c.mats[k] as unknown as { id: number }).id));
    for (let i = 1; i < 7; i++) expect(ids[i]).toBe(ids[i - 1] + 1);
    expect(sm.customProgramCacheKey()).toBe(c.mats.head.customProgramCacheKey());
    expect(sm.map).toBe(c.mats.head.map);
    expect(sm.alphaTest).toBe(c.mats.head.alphaTest);
  });

  it('kilat kena tembak & denyut perlindungan: emisi tiap bagian yang TAMPIL sama dengan material per bagian (dulu)', () => {
    const old = new BlockyCharacter(2, 'red', true, 'm');
    old.setShared(false);
    for (const k of PART_KEYS) expect(old.visuals[k].material).toBe(old.mats[k]);
    const now = new BlockyCharacter(3, 'red', true, 'm');
    // waktu animasi internal acak per karakter → samakan agar denyut 4 Hz sefase
    (old as unknown as { t: number }).t = 0; (now as unknown as { t: number }).t = 0;
    const steps: [string, () => void][] = [];
    const both = (f: (c: BlockyCharacter) => void) => () => { f(old); f(now); };
    steps.push(['diam', both(c => c.update(0.016, IDLE))]);
    steps.push(['kilat upper', both(c => { c.flash('upper'); c.update(0.016, IDLE); })]);
    steps.push(['kilat pindah ke head', both(c => { c.flash('head'); c.update(0.016, IDLE); })]);
    for (let i = 0; i < 8; i++) steps.push([`kilat habis ${i}`, both(c => c.update(0.03, IDLE))]);
    steps.push(['perlindungan', both(c => { c.protectT = 1; c.update(0.05, IDLE); })]);
    steps.push(['perlindungan + kilat legL', both(c => { c.flash('legL'); c.update(0.05, IDLE); })]);
    steps.push(['perlindungan selesai saat kilat', both(c => { c.protectT = 0; c.update(0.02, IDLE); })]);
    for (let i = 0; i < 8; i++) steps.push([`akhir ${i}`, both(c => c.update(0.03, IDLE))]);
    let flashSeen = 0;
    for (const [name, run] of steps) {
      run();
      for (const k of PART_KEYS) {
        const a = old.visuals[k].material as Shown, b = now.visuals[k].material as Shown;
        expect(b.emissive.getHex(), `${name} · ${k}`).toBe(a.emissive.getHex());
        expect(b.emissive.r, `${name} · ${k}`).toBe(a.emissive.r);
        if (b.emissive.getHex() === 0xffffff) { flashSeen++; expect(b).toBe(now.mats[k]); }
      }
      // material bersama dipakai semua bagian yang tidak berkilat
      const nonFlash = PART_KEYS.filter(k => (now.visuals[k].material as Shown) !== now.mats[k]);
      expect(nonFlash.length).toBeGreaterThanOrEqual(6);
    }
    expect(flashSeen).toBeGreaterThan(2);
    // selesai: kembali ke satu material
    expect(new Set(PART_KEYS.map(k => now.visuals[k].material)).size).toBe(1);
    // mode lama tetap material per bagian sepanjang urutan; uji A/B: lama ↔ baru di karakter yang sama
    for (const k of PART_KEYS) expect(old.visuals[k].material).toBe(old.mats[k]);
    now.setShared(false);
    for (const k of PART_KEYS) expect(now.visuals[k].material).toBe(now.mats[k]);
    now.setShared(true);
    expect(new Set(PART_KEYS.map(k => now.visuals[k].material)).size).toBe(1);
  });
});

// ───────────────────────────────── 4) pass normal GTAO: Points/Line disembunyikan di rantai terlihat saja
describe('PostFX — penyembunyian Points/Line pass normal GTAO', () => {
  it('objek yang dirender pass normal sama dengan versi three; visibilitas pulih sama persis', () => {
    const r = rng(21);
    const scene = new THREE.Scene(), all: THREE.Object3D[] = [scene];
    const pg = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 1, 1], 3));
    for (let i = 0; i < 300; i++) {
      const parent = all[Math.floor(r() * all.length)], k = r();
      const o = k < 0.35 ? new THREE.Group() : k < 0.65 ? new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial())
        : k < 0.8 ? new THREE.Points(pg, new THREE.PointsMaterial()) : k < 0.9 ? new THREE.Line(pg, new THREE.LineBasicMaterial())
        : new THREE.LineSegments(pg, new THREE.LineBasicMaterial());
      if (r() < 0.15) o.visible = false;
      parent.add(o); all.push(o);
    }
    const rendered = () => all.filter(inVisibleChain);
    const flags0 = all.map(o => o.visible);
    const ao = new GTAOPass(scene, new THREE.PerspectiveCamera(), 64, 64) as unknown as { _overrideVisibility(): void; _restoreVisibility(): void };
    ao._overrideVisibility(); const ref = rendered(); ao._restoreVisibility();
    expect(all.map(o => o.visible)).toEqual(flags0);
    lightVisibilityOverride(ao as unknown as GTAOPass, scene);
    ao._overrideVisibility(); const got = rendered(); ao._restoreVisibility();
    expect(got).toEqual(ref);
    expect(ref.some(o => (o as THREE.Mesh).isMesh)).toBe(true);
    expect(ref.some(o => (o as THREE.Points).isPoints || (o as THREE.Line).isLine)).toBe(false);
    expect(all.map(o => o.visible)).toEqual(flags0);
  });
});

// ───────────────────────────────── 5) langkah fisika tanpa pemetaan ulang
describe('Physics.step — tanpa pemetaan ulang O(n) Rapier', () => {
  beforeAll(async () => { await physics.init(); });

  function mapsConsistent(w: RAPIER.World): boolean {
    if (w.colliders.len() !== w.colliders.raw.len() || w.bodies.len() !== w.bodies.raw.len()) return false;
    let ok = true;
    w.colliders.raw.forEachColliderHandle((h: number) => { if (!w.colliders.get(h)) ok = false; });
    w.bodies.raw.forEachRigidBodyHandle((h: number) => { if (!w.bodies.get(h)) ok = false; });
    for (const c of w.colliders.getAll()) if (!w.colliders.raw.contains(c.handle)) ok = false;
    return ok;
  }

  it('simulasi identik dengan world.step() (body jatuh/CCD/KCC, buat & hapus di tengah) & peta JS tetap konsisten', () => {
    const run = (fast: boolean) => {
      const w = new RAPIER.World({ x: 0, y: -22, z: 0 });
      w.timestep = 1 / 60;
      w.createCollider(RAPIER.ColliderDesc.cuboid(50, 0.5, 50).setTranslation(0, -0.5, 0));
      for (let i = 0; i < 40; i++) w.createCollider(RAPIER.ColliderDesc.cuboid(0.5, 0.5 + (i % 3), 0.5).setTranslation(i % 8 * 3 - 12, 1, Math.floor(i / 8) * 3 - 6));
      const bodies: RAPIER.RigidBody[] = [];
      const addBody = (x: number, y: number, z: number, ball: boolean) => {
        const b = w.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(x, y, z).setCcdEnabled(true).setAngvel({ x: 1, y: 2, z: 0.5 }));
        w.createCollider(ball ? RAPIER.ColliderDesc.ball(0.3).setRestitution(0.4) : RAPIER.ColliderDesc.cuboid(0.4, 0.2, 0.3), b);
        bodies.push(b); return b;
      };
      for (let i = 0; i < 6; i++) addBody(i * 2 - 5, 4 + i, 1, i % 2 === 0);
      const kcc = w.createCharacterController(0.02);
      const capsule = w.createCollider(RAPIER.ColliderDesc.capsule(0.8, 0.8).setTranslation(0, 1.7, 8));
      let extra: RAPIER.Collider | null = null, full = 0;
      const trace: number[] = [];
      for (let s = 0; s < 240; s++) {
        kcc.computeColliderMovement(capsule, { x: 0.12, y: -0.05, z: -0.08 });
        const m = kcc.computedMovement(), p = capsule.translation();
        capsule.setTranslation({ x: p.x + m.x, y: p.y + m.y, z: p.z + m.z });
        if (s === 40) addBody(0, 9, 0, false);
        if (s === 80) w.removeRigidBody(bodies.splice(1, 1)[0]);
        if (s === 100) extra = w.createCollider(RAPIER.ColliderDesc.cuboid(1, 0.2, 1).setTranslation(3, 0.2, 3));
        if (s === 150 && extra) { w.removeCollider(extra, true); extra = null; }
        if (fast) { if (stepWorld(w, true)) full++; } else w.step();
        for (const b of bodies) { const t = b.translation(), q = b.rotation(); trace.push(t.x, t.y, t.z, q.x, q.y, q.z, q.w); }
        const c = capsule.translation(); trace.push(c.x, c.y, c.z);
        if (!mapsConsistent(w)) throw new Error(`peta tidak konsisten di langkah ${s}`);
      }
      // raycast setelah langkah: pembungkus collider yang dibuat di tengah simulasi tetap ada
      const hit = w.castRay(new RAPIER.Ray({ x: 0, y: 30, z: 0 }, { x: 0, y: -1, z: 0 }), 100, true);
      return { trace, full, hitOk: !!hit && w.colliders.get(hit.collider.handle) === hit.collider };
    };
    const a = run(false), b = run(true);
    expect(b.trace.length).toBe(a.trace.length);
    for (let i = 0; i < a.trace.length; i++) if (!Object.is(a.trace[i], b.trace[i])) throw new Error(`beda di indeks ${i}: ${a.trace[i]} vs ${b.trace[i]}`);
    expect(b.full).toBe(0);           // tanpa soft body: pemetaan penuh tidak pernah perlu
    expect(a.hitOk && b.hitOk).toBe(true);
  });

  it('pengaman: isi set wasm ≠ peta JS → pemetaan penuh Rapier tetap dijalankan; physics.step memakai jalur cepat', () => {
    const w = new RAPIER.World({ x: 0, y: -22, z: 0 });
    w.createCollider(RAPIER.ColliderDesc.cuboid(5, 0.5, 5));
    const spy = vi.spyOn(w, 'mapNewSoftBodies');
    expect(stepWorld(w, true)).toBe(false);
    expect(spy).not.toHaveBeenCalled();
    const len = w.colliders.len.bind(w.colliders);
    w.colliders.len = () => len() + 1;   // tiruan: pembungkus JS tertinggal
    expect(stepWorld(w, true)).toBe(true);
    expect(spy).toHaveBeenCalledTimes(1);
    w.colliders.len = len;
    expect(stepWorld(w, false)).toBe(true);   // jalur asli (uji A/B)
    // singleton game: jalur cepat, tanpa pemetaan ulang
    const s = vi.spyOn(physics.world, 'mapNewSoftBodies');
    physics.step();
    expect(physics.fastStep).toBe(true);
    expect(s).not.toHaveBeenCalled();
    s.mockRestore(); spy.mockRestore();
  });
});
