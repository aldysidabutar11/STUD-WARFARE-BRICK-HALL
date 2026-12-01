// tests/loncengShapes.test.ts — Lembah Lonceng: collider = visual untuk properti berbentuk (layout.lcColShape) & langkan sungai. Sapuan
// kedalaman 2026-12-01 (skrip lokal pw/map_depth.js lonceng): kolom katedral bulat di dalam kotak, kios dengan balok padat ±1 u di atas
// konter, piramida Natal terbuka tapi collider kotak, pilar jembatan runcing, tumpukan kayu, patung es, pot pohon, deretan cemara,
// tongkang, lempeng es, kado, gerobak → peluru tertahan "lapisan bening". Tiap balok diuji SENDIRI di dunia kosong (collider game =
// balok utuh BARRIER + bagian STATIC; sinar garis pandang hanya kena STATIC) melawan mesh visual asli (visual/emit.ts emitBox).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { physics, type RAPIER } from '../src/physics/Physics';
import { QUERY } from '../src/physics/groups';
import {
  LC_BOXES, LC_CATH_IN, LC_FIREPIT, LC_HULLS, LC_ROCK_CORE, LC_STAIRS, lcBalusHull, lcBalusParts, lcColShape, lcHorse, lcRockFaces,
} from '../src/world/maps/lonceng/layout';
import { cliffColliders, loncengColliders, rockCore } from '../src/world/maps/lonceng/colliders';
import { emitCliffs, emitRiver } from '../src/world/maps/lonceng/visual/nature';
import { railColliders, removeColliders } from '../src/world/maps/shared';
import { Geo, hashStr } from '../src/world/maps/steelyard/visual/geo';
import { emitArchitecture, emitBox } from '../src/world/maps/lonceng/visual/emit';
import { makeRng } from '../src/core/Rng';
import { stairFrame, type Box } from '../src/world/MapData';

beforeAll(async () => { await physics.init(); });

const mat = new THREE.MeshBasicMaterial({ side: THREE.FrontSide });
const SKIP = new Set(['glow', 'proxy']);
function visual(b: Box): THREE.Group {
  const g = new Geo();
  emitBox(g, b, makeRng(hashStr(b.id)));
  const grp = new THREE.Group();
  for (const k of g.keys()) if (!SKIP.has(k)) grp.add(new THREE.Mesh(g.geometry(k)!, mat));
  grp.updateMatrixWorld(true);
  return grp;
}
const rc = new THREE.Raycaster(), _n = new THREE.Vector3();
function probe(vis: THREE.Object3D, o: THREE.Vector3, d: THREE.Vector3, max: number) {
  rc.set(o, d); rc.near = 0; rc.far = max;
  const h = rc.intersectObject(vis, true)[0];
  const c = physics.raycastNormal(o, d, max, QUERY.LOS);
  return { vis: h ? h.distance : Infinity, vn: h?.face ? Math.abs(_n.copy(h.face.normal).dot(d)) : 1,
    col: c ? c.timeOfImpact : Infinity, cn: c ? Math.abs(c.normal.x * d.x + c.normal.y * d.y + c.normal.z * d.z) : 1 };
}
const partsOf = (b: Box) => {
  if (b.style === 'l_balus') { const P = lcBalusParts(b); return { boxes: P.boxes, hulls: P.posts.map(lcBalusHull) }; }
  return lcColShape(b);
};
// gaya yang SEMUA bagian terlihatnya ada di collider (cek "terlihat tapi tembus"); kios / piramida / kado / gerobak / tongkang / patung es
// punya hiasan kecil visual saja (barang dagangan, lilin, pita, lentera, kilau)
const SOLID_STYLES = new Set(['l_column', 'l_pier', 'l_log', 'l_planter', 'l_treelot', 'l_ice', 'l_balus', 'l_pew', 'l_pulpit', 'l_reindeer', 'l_nut',
  'l_bogie']);

describe('Lembah Lonceng — collider game = visual (properti berbentuk & langkan)', () => {
  const shaped = LC_BOXES.filter(b => partsOf(b));
  it('semua gaya berbentuk punya bentuk khusus', () => {
    const styles = new Set<string>(shaped.map(b => b.style));
    for (const s of ['l_column', 'l_stall', 'l_pyramid', 'l_pier', 'l_log', 'l_icesc', 'l_planter', 'l_treelot', 'l_boat', 'l_ice', 'l_gift', 'l_cart', 'l_balus',
      'l_icefall', 'l_sleigh', 'l_clock', 'l_ctower', 'l_pew', 'l_pulpit', 'l_crate', 'l_reindeer', 'l_nut', 'l_conveyor', 'l_bogie'])
      expect(styles.has(s), s).toBe(true);
  });
  it('sinar 4 sisi + atas: permukaan terlihat tidak di belakang collider; bagian terlihat padat (gaya tanpa hiasan)', () => {
    const wall: string[] = [], shoot: string[] = [];
    let nW = 0, nS = 0;
    for (const b of shaped) {
      const parts = partsOf(b)!, cols: RAPIER.Collider[] = railColliders(b, parts);
      physics.world.step();
      const vis = visual(b), [x0, y0, z0] = b.min, [x1, y1, z1] = b.max, D = 1.2, N = 9;
      const yTop = y1 + 0.4;
      for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
        const u = (i + 0.37) / N, v = (j + 0.29) / N, y = y0 + v * (y1 - y0), x = x0 + u * (x1 - x0), z = z0 + u * (z1 - z0);
        const rays: [THREE.Vector3, THREE.Vector3, number][] = [
          [new THREE.Vector3(x0 - D, y, z), new THREE.Vector3(1, 0, 0), x1 - x0], [new THREE.Vector3(x1 + D, y, z), new THREE.Vector3(-1, 0, 0), x1 - x0],
          [new THREE.Vector3(x, y, z0 - D), new THREE.Vector3(0, 0, 1), z1 - z0], [new THREE.Vector3(x, y, z1 + D), new THREE.Vector3(0, 0, -1), z1 - z0],
          [new THREE.Vector3(x, yTop + D, z0 + v * (z1 - z0)), new THREE.Vector3(0, -1, 0), yTop - y0],
        ];
        for (const [o, d, span] of rays) {
          const max = D + span + 0.5, r = probe(vis, o, d, max);
          if (r.col < 0.02) continue;
          const s1 = Math.abs(d.y) > 0.5 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0), s2 = new THREE.Vector3().crossVectors(d, s1);
          const nb = [s1, s1.clone().negate(), s2, s2.clone().negate()].map(off => probe(vis, o.clone().addScaledVector(off, 0.03), d, max));
          if (r.col < Infinity && nb.every(q => q.col < Infinity && Math.abs(q.col - r.col) <= 0.25)) {
            nW++;
            if ((r.vis - r.col) * r.cn > 0.12) wall.push(`${b.id} (${b.style}) ${o.toArray().map(q => q.toFixed(2))} → ${d.toArray()}: collider ${r.col.toFixed(2)} visual ${r.vis.toFixed(2)}`);
          }
          if (SOLID_STYLES.has(b.style) && r.vis < Infinity && nb.every(q => q.vis < Infinity && Math.abs(q.vis - r.vis) <= 0.25)) {
            nS++;
            if ((r.col - r.vis) * r.vn > 0.15) shoot.push(`${b.id} (${b.style}) ${o.toArray().map(q => q.toFixed(2))} → ${d.toArray()}: visual ${r.vis.toFixed(2)} collider ${r.col.toFixed(2)}`);
          }
        }
      }
      removeColliders(cols);
    }
    expect(nW).toBeGreaterThan(3000);
    expect(nS).toBeGreaterThan(1000);
    expect(wall.slice(0, 8)).toEqual([]);
    expect(shoot.slice(0, 8)).toEqual([]);
  }, 120000);
  it('kios: di atas konter (1.45 … 2.4) tembus di antara tiang (dulu balok padat sampai 2.4); tiang sudut menyentuh konter', () => {
    for (const b of LC_BOXES.filter(q => q.style === 'l_stall')) {
      const cols = railColliders(b, lcColShape(b)!); physics.world.step();
      const [x0, , z0] = b.min, [x1, y1, z1] = b.max, cz = (z0 + z1) / 2;
      expect(physics.raycast({ x: x0 - 1, y: y1 - 0.5, z: cz }, { x: 1, y: 0, z: 0 }, x1 - x0 + 2, QUERY.LOS), `${b.id}`).toBeLessThan(0);
      const post = lcColShape(b)!.boxes.find(q => q.max[1] === 4.6)!;
      expect(post.min[1], `${b.id} tiang`).toBeCloseTo(y1 - 0.95, 6);
      removeColliders(cols);
    }
  });
  it('sungai tetap tanpa garis pandang di SEMUA pita (rapat 0.1 u): kabin tongkang selebar lambung, lempeng es inti setinggi penuh', () => {
    for (const b of LC_BOXES.filter(q => q.style === 'l_boat')) {
      const cab = lcColShape(b)!.boxes[2];   // lambung, lis, KABIN, atap
      expect([cab.min[2], cab.max[2]], `${b.id} kabin`).toEqual([b.min[2], b.max[2]]);
    }
    const cols: RAPIER.Collider[] = [];
    for (const b of LC_BOXES.filter(q => q.min[1] < -2.5 && q.max[1] > 1.4 && q.max[2] > 4 && q.min[2] < 16)) {
      const P = partsOf(b);
      if (P) railColliders(b, P, cols);
    }
    physics.world.step();
    // sungai Z 4…16 (tebing di luar): garis setinggi mata di atas es (Y −3 + 4.4) di setiap pita 0.1 u terhalang pilar / tongkang / es
    for (let z = 4.05; z < 16; z += 0.1) expect(physics.losBlocked(-56, 1.4, z, 56, 1.4, z), `z ${z.toFixed(2)}`).toBe(true);
    removeColliders(cols);
  });
});

describe('Lembah Lonceng — tebing, atap katedral, lonceng, api unggun, ramp jembatan, ujung sungai: collider = visual (sapuan 2026-12-01)', () => {
  /** Segitiga visual di sekitar kotak `box` saja (raycast cepat tanpa BVH). */
  const near = (g: Geo, box: THREE.Box3, skip: ReadonlySet<string> = SKIP) => {
    const out: number[] = [], tb = new THREE.Box3(), v = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    for (const k of g.keys()) {
      if (skip.has(k)) continue;
      const g0 = g.geometry(k)!, geo = g0.index ? g0.toNonIndexed() : g0, p = geo.attributes.position;
      for (let i = 0; i < p.count; i += 3) {
        for (let j = 0; j < 3; j++) v[j].fromBufferAttribute(p, i + j);
        if (tb.setFromPoints(v).intersectsBox(box)) for (const q of v) out.push(q.x, q.y, q.z);
      }
    }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(out, 3));
    const m = new THREE.Mesh(geo, mat); m.updateMatrixWorld(true);
    return m;
  };
  let ARCH: Geo | null = null, NAT: Geo | null = null;
  const arch = () => ARCH ??= (() => { const g = new Geo(); emitArchitecture(g, LC_BOXES); return g; })();
  const nat = () => NAT ??= (() => { const g = new Geo(); emitCliffs(g, LC_BOXES); emitRiver(g, makeRng(7)); return g; })();
  const ray = (vis: THREE.Object3D, o: THREE.Vector3, d: THREE.Vector3, max: number) => {
    rc.set(o, d); rc.near = 0; rc.far = max;
    const h = rc.intersectObject(vis, false)[0];
    return { vis: h ? h.distance : -1, col: physics.raycast(o, d, max, QUERY.LOS) };
  };

  it('tebing batas: sinar dari area main ke muka batu kena collider TEPAT di batu yang terlihat (dulu balok rata 0.3…1.2 u di depannya)', () => {
    const cols = cliffColliders(); physics.world.step();
    const bad: string[] = [], rocks = LC_BOXES.filter(b => lcRockFaces().some(f => f.id === b.id));
    // muka di balik balok tebing lain (OUT_W/E di belakang BLK_SW/SE, ujung di belakang OUT_S/N) tidak pernah terlihat → dilewati
    const hidden = (p: THREE.Vector3) => Math.abs(p.x) > 60 || Math.abs(p.z) > 80
      || rocks.some(b => p.x > b.min[0] && p.x < b.max[0] && p.z > b.min[2] && p.z < b.max[2]);
    let n = 0, notch = 0;
    for (const f of lcRockFaces()) {
      const a = new THREE.Vector3(f.o[0], 0, f.o[2]), b = a.clone().add(new THREE.Vector3(f.u[0] * f.L, f.H, f.u[2] * f.L));
      const vis = near(nat(), new THREE.Box3().setFromPoints([a, b]).expandByScalar(1.6));
      for (let s = 0.03; s < 1; s += 0.07) for (let t = 0.12; t < 0.99; t += 0.1) {
        const o = new THREE.Vector3(f.o[0] + f.u[0] * s * f.L + f.n[0] * 3, t * f.H, f.o[2] + f.u[2] * s * f.L + f.n[2] * 3);
        if (hidden(o)) continue;
        const d = new THREE.Vector3(-f.n[0], 0, -f.n[2]), r = ray(vis, o, d, 6);
        if (r.vis < 0) { notch++; if (r.col >= 0) bad.push(`${f.id} s ${s.toFixed(2)} t ${t.toFixed(2)}: takik tembus pandang, collider ${r.col.toFixed(2)}`); continue; }
        n++;
        if (Math.abs(r.vis - r.col) > 0.02) bad.push(`${f.id} s ${s.toFixed(2)} t ${t.toFixed(2)}: visual ${r.vis.toFixed(3)} collider ${r.col.toFixed(3)}`);
      }
    }
    removeColliders(cols);
    expect(n).toBeGreaterThan(800);
    expect(bad.slice(0, 8)).toEqual([]);
    void notch;
  });

  it('inti tebing hanya sepanjang muka batunya (OUT_S x −40…40: pojok di atas BLK_SW/SE = langit), puncak di bawah takik bibir', () => {
    const S = rockCore(LC_BOXES.find(b => b.id === 'OUT_S')!);
    expect([S.min[0], S.max[0]]).toEqual([-40, 40]);
    expect(S.max[2]).toBeCloseTo(-80 - LC_ROCK_CORE, 6);
    for (const id of ['BLK_SW', 'BLK_SE', 'OUT_W', 'OUT_E']) {
      const b = LC_BOXES.find(q => q.id === id)!, c = rockCore(b);
      expect(c.max[1], id).toBeCloseTo(b.max[1] - 1.3, 6);
      for (const ax of [0, 2]) expect(c.max[ax] - c.min[ax], `${id} ${ax}`).toBeGreaterThan(2);
    }
  });

  describe('dunia lengkap (loncengColliders)', () => {
    let cols: RAPIER.Collider[] = [];
    beforeAll(() => { cols = loncengColliders(); physics.world.step(); });
    afterAll(() => removeColliders(cols));

    it('katedral: sinar naik di antara kuda-kuda kena langit-langit kayu miring (dulu hull atap berdasar rata Y 12)', () => {
      const { X0, X1, YE, YR } = LC_CATH_IN, CX = (X0 + X1) / 2;
      const vis = near(arch(), new THREE.Box3(new THREE.Vector3(X0 - 1, 4, -60), new THREE.Vector3(X1 + 1, 21, -36)));
      let n = 0;
      for (const z of [-51.5, -44.5]) for (let x = X0 + 0.6; x < X1 - 0.5; x += 0.9) {
        // langit-langit kayu (balok bubungan 0.12 di bawah puncak, ±0.2 dari tengah)
        const plane = YE + (YR - YE) * (1 - Math.abs(x - CX) / (CX - X0)), want = (Math.abs(x - CX) < 0.2 ? Math.min(plane, YR - 0.12) : plane) - 5;
        const r = ray(vis, new THREE.Vector3(x, 5, z), new THREE.Vector3(0, 1, 0), 20);
        expect(r.col, `collider ${x.toFixed(2)},${z}`).toBeCloseTo(want, 2);
        expect(r.vis, `visual ${x.toFixed(2)},${z}`).toBeCloseTo(want, 2);
        expect(r.col).toBeGreaterThan(YE + 0.4 - 5);
        n++;
      }
      expect(n).toBeGreaterThan(30);
    });
    it('lonceng gapura Jembatan Lonceng TERLIHAT (dulu hull tanpa visual = lonceng tak terlihat di atas geladak); mulut tertutup', () => {
      const h = LC_HULLS.find(q => q.id === 'BR_C_BELL')!, yM = h.pts[1];
      const vis = near(arch(), new THREE.Box3(new THREE.Vector3(-2, yM - 1, 8), new THREE.Vector3(2, yM + 2.5, 12)));
      const cases: [number[], number[], number][] = [[[0.3, 5, 10.2], [0, 1, 0], 6], [[-0.5, 4, 9.6], [0, 1, 0], 6],
        [[-4, yM + 0.6, 10.1], [1, 0, 0], 6], [[0.2, yM + 1.2, 6], [0, 0, 1], 6], [[3, yM + 0.15, 13], [-0.6, 0, -0.8], 8]];
      for (const [o, d, max] of cases) {
        const r = ray(vis, new THREE.Vector3(...o), new THREE.Vector3(...d).normalize(), max);
        expect(r.vis, `visual ${o}`).toBeGreaterThan(0);
        expect(Math.abs(r.vis - r.col), `${o}: visual ${r.vis} collider ${r.col}`).toBeLessThan(0.02);
      }
    });
    it('api unggun Spawn Biru TERLIHAT (dulu hull tanpa visual): sinar turun kena abu/bara setinggi bibir', () => {
      // abu & bara = bucket 'glow' (tanpa shader salju) → ikut dihitung sebagai permukaan terlihat
      const { x, z, h } = LC_FIREPIT, vis = near(arch(), new THREE.Box3(new THREE.Vector3(x - 2, -0.1, z - 2), new THREE.Vector3(x + 2, 1, z + 2)), new Set(['proxy']));
      for (const [dx, dz] of [[0.3, 0.2], [0.9, 0], [-0.4, -0.7]]) {
        const r = ray(vis, new THREE.Vector3(x + dx, 3, z + dz), new THREE.Vector3(0, -1, 0), 4);
        expect(r.col, `${dx},${dz}`).toBeCloseTo(3 - h, 3);
        expect(Math.abs(r.vis - r.col), `${dx},${dz}: visual ${r.vis}`).toBeLessThan(0.01);
      }
      const side = ray(vis, new THREE.Vector3(x - 3, 0.25, z), new THREE.Vector3(1, 0, 0), 4);
      expect(Math.abs(side.vis - side.col)).toBeLessThan(0.02);
    });
    it('ramp jembatan: dari sungai, pangkal ramp di tepi sungai tertutup (dulu terbuka: tembus ke bawah ramp, hull ramp pejal)', () => {
      const ramps = LC_STAIRS.filter(s => s.id.startsWith('BR_'));
      expect(ramps.length).toBe(6);
      for (const s of ramps) {
        const f = stairFrame(s), dir = Math.sign(f.top - f.foot), cx = (f.x[0] + f.x[1]) / 2;
        const vis = near(arch(), new THREE.Box3(new THREE.Vector3(f.x[0] - 1, -0.5, Math.min(f.top, f.top + dir * 3)), new THREE.Vector3(f.x[1] + 1, 3.5, Math.max(f.top, f.top + dir * 3))));
        for (const x of [cx - 1.5, cx + 1.7]) for (const y of [0.6, 1.5, 2.3]) {
          const r = ray(vis, new THREE.Vector3(x, y, f.top + dir * 2), new THREE.Vector3(0, 0, -dir), 4);
          expect(r.col, `${s.id} ${x},${y}`).toBeCloseTo(2, 3);
          expect(r.vis, `${s.id} ${x},${y} visual`).toBeCloseTo(2, 3);
        }
      }
    });
    it('lis atap pelana: dari bawah lis yang menjorok kena soffit = dasar hull atap (dulu selembar atap: tembus ke langit)', () => {
      let n = 0;
      for (const h of LC_HULLS.filter(q => q.pts.length === 18 && q.id !== 'CAT_ROOF')) {
        const P = (i: number) => [h.pts[i * 3], h.pts[i * 3 + 1], h.pts[i * 3 + 2]];
        const xs = [P(0)[0], P(1)[0], P(2)[0], P(3)[0]], zs = [P(0)[2], P(1)[2], P(2)[2], P(3)[2]], yE = P(0)[1];
        const [xa, xb, za, zb] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
        const vis = near(arch(), new THREE.Box3(new THREE.Vector3(xa - 0.5, yE - 3, za - 0.5), new THREE.Vector3(xb + 0.5, yE + 0.5, zb + 0.5)));
        // titik di tepi luar tapak atap (lis): 0.1 u ke dalam dari sudut — sinar naik dari 1.5 u di bawah lis
        for (const [x, z] of [[xa + 0.1, (za + zb) / 2 + 0.37], [xb - 0.1, (za + zb) / 2 - 0.41], [(xa + xb) / 2 + 0.33, za + 0.1], [(xa + xb) / 2 - 0.29, zb - 0.1]]) {
          const r = ray(vis, new THREE.Vector3(x, yE - 1.5, z), new THREE.Vector3(0, 1, 0), 3);
          if (r.col < 0 || Math.abs(r.col - 1.5) > 0.01) continue;   // ada benda lain di bawah lis (dinding menempel, lentera)
          n++;
          expect(r.vis, `${h.id} ${x.toFixed(2)},${z.toFixed(2)}`).toBeCloseTo(1.5, 2);
        }
      }
      expect(n).toBeGreaterThan(20);
    });
    it('atap Jembatan Kayu (gableZ) menghadap keluar: dari atas kena lereng atap (dulu digambar sebagai atap sumbu X = terbalik, tak terlihat)', () => {
      const h = LC_HULLS.find(q => q.id === 'BR_E_ROOF_G')!, vis = near(arch(), new THREE.Box3(new THREE.Vector3(43, 8, 3), new THREE.Vector3(53, 12.5, 17)));
      for (const [x, z] of [[45.2, 6.1], [50.7, 12.3], [47.1, 9.4]]) {
        const r = ray(vis, new THREE.Vector3(x, 16, z), new THREE.Vector3(0, -1, 0), 10);
        expect(r.col, `${x},${z}`).toBeGreaterThan(16 - h.pts[13] - 0.05);
        expect(Math.abs(r.vis - r.col), `${x},${z}: visual ${r.vis} collider ${r.col}`).toBeLessThan(0.02);
      }
    });
    it('kuda komidi putar: badan/kepala/kaki = collider (dulu kotak pejal 0.7 × 1.9 × 1.4): sinar dari luar kena bagian yang sama', () => {
      let n = 0;
      for (let i = 0; i < 8; i++) {
        const { x, z } = lcHorse(i), vis = near(arch(), new THREE.Box3(new THREE.Vector3(x - 2, 0.3, z - 2), new THREE.Vector3(x + 2, 3, z + 2)));
        for (const y of [1.3, 1.7, 2.0, 2.3]) for (let k = 0; k < 8; k++) {
          const a = (k / 8) * Math.PI * 2 + 0.13, o = new THREE.Vector3(x + Math.cos(a) * 1.8, y, z + Math.sin(a) * 1.8);
          const d = new THREE.Vector3(x - o.x, 0, z - o.z).normalize(), r = ray(vis, o, d, 2.2);
          if (r.vis < 0 && r.col < 0) continue;
          n++;
          expect(Math.abs(r.vis - r.col), `kuda ${i + 1} y ${y} k ${k}: visual ${r.vis.toFixed(3)} collider ${r.col.toFixed(3)}`).toBeLessThan(0.03);
        }
      }
      expect(n).toBeGreaterThan(100);
    });
    it('ujung Timur sungai: dinding batu menghadap ke sungai (dulu urutan titik terbalik = tembus pandang ke luar map)', () => {
      const vis = near(nat(), new THREE.Box3(new THREE.Vector3(50, -3.5, 3), new THREE.Vector3(61, 0.5, 17)));
      for (const z of [5.5, 14.5]) for (const y of [-2.5, -1.2]) {
        const r = ray(vis, new THREE.Vector3(55, y, z), new THREE.Vector3(1, 0, 0), 8);
        expect(r.col, `${z},${y}`).toBeCloseTo(5, 3);
        expect(r.vis, `${z},${y} visual`).toBeCloseTo(5, 3);
      }
    });
  });
});
