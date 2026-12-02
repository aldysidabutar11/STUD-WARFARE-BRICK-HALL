// tests/loncengShapes.test.ts — Lembah Lonceng: collider = visual untuk properti berbentuk (layout.lcColShape) & langkan sungai. Sapuan
// kedalaman 2026-12-01 (skrip lokal pw/map_depth.js lonceng): kolom katedral bulat di dalam kotak, kios dengan balok padat ±1 u di atas
// konter, piramida Natal terbuka tapi collider kotak, pilar jembatan runcing, tumpukan kayu, patung es, pot pohon, deretan cemara,
// tongkang, lempeng es, kado, gerobak → peluru tertahan "lapisan bening". Tiap balok diuji SENDIRI di dunia kosong (collider game =
// balok utuh BARRIER + bagian STATIC; sinar garis pandang hanya kena STATIC) melawan mesh visual asli (visual/emit.ts emitBox).
// QA 2026-12-02: rok daun pinus & pohon raksasa, semburan air mancur, sambungan tongkat permen, sisi geladak jembatan, kolong lokomotif,
// puncak menara gerbang, alas atap limas, sudut tebing selatan; seluruh geometri map tanpa muka terbalik & tanpa z-fighting yang terlihat.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { physics, type RAPIER } from '../src/physics/Physics';
import { QUERY } from '../src/physics/groups';
import {
  FOUNTAIN, FOUNTAIN_JET, FOUNTAIN_SEG, LC_BOXES, LC_CATH_IN, LC_FIREPIT, LC_HULLS, LC_PINES, LC_ROCK_CORE, LC_STAIRS, TREE_C, TREE_TIERS, lcBalusHull,
  lcBalusParts, lcColShape, lcHorse, lcRockFaces, pineTiers,
} from '../src/world/maps/lonceng/layout';
import { cliffColliders, loncengColliders, rockCore } from '../src/world/maps/lonceng/colliders';
import * as NAT from '../src/world/maps/lonceng/visual/nature';
import { NavGraph } from '../src/world/NavGraph';
import { LC_NAV } from '../src/world/maps/lonceng/nav';
import { railColliders, removeColliders } from '../src/world/maps/shared';
import { Geo, hashStr } from '../src/world/maps/steelyard/visual/geo';
import { emitArchitecture, emitBox, latheGeo } from '../src/world/maps/lonceng/visual/emit';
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
  'l_bogie', 'l_loco']);

/** Semua segitiga geometri map persis seperti build.ts buildLonceng (urutan emitter & benih sama): bucket, titik, normal urutan titik,
 *  bidang, luas, warna & UV per titik, kesesuaian urutan titik dengan normal verteks (wind < 0 = muka terbalik), titik berat. */
interface Tri { k: string; p: number[]; n: number[]; d: number; area: number; col: number[]; uv: number[]; wind: number; c: number[]; zeroN: boolean }
let TRIS: { list: Tri[]; keys: string[] } | null = null;
function mapTris() {
  if (TRIS) return TRIS;
  const g = new Geo(), rng = makeRng(1224);
  NAT.emitGround(g, LC_BOXES); NAT.emitRiver(g, rng); emitArchitecture(g, LC_BOXES); NAT.emitCliffs(g, LC_BOXES); NAT.emitPines(g);
  NAT.emitSnowbanks(g); NAT.emitSnowmen(g); NAT.emitTracks(g); NAT.emitChimneys(g, LC_BOXES); NAT.emitSigns(g, rng); NAT.emitDecals(g); NAT.emitBackdrop(g);
  const list: Tri[] = [], keys = g.keys();
  for (const k of keys) {
    const geo = g.geometry(k)!, pos = geo.attributes.position, nor = geo.attributes.normal, col = geo.attributes.color, uv = geo.attributes.uv, idx = geo.index!;
    for (let t = 0; t < idx.count; t += 3) {
      const v = [idx.getX(t), idx.getX(t + 1), idx.getX(t + 2)], p = v.flatMap(i => [pos.getX(i), pos.getY(i), pos.getZ(i)]);
      const ux = p[3] - p[0], uy = p[4] - p[1], uz = p[5] - p[2], vx = p[6] - p[0], vy = p[7] - p[1], vz = p[8] - p[2];
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const l = Math.hypot(nx, ny, nz);
      if (l < 2e-6) continue;
      nx /= l; ny /= l; nz /= l;
      const sn = [0, 1, 2].map(a => v.reduce((sum, i) => sum + nor.getComponent(i, a), 0)), sl = Math.hypot(sn[0], sn[1], sn[2]) || 1;
      const zeroN = v.some(i => !(Math.hypot(nor.getX(i), nor.getY(i), nor.getZ(i)) > 0.5));   // normal nol/NaN → normalize() = NaN di shader
      list.push({ k, p, n: [nx, ny, nz], d: nx * p[0] + ny * p[1] + nz * p[2], area: l / 2, col: v.flatMap(i => [col.getX(i), col.getY(i), col.getZ(i)]),
        uv: v.flatMap(i => [uv.getX(i), uv.getY(i)]), wind: (nx * sn[0] + ny * sn[1] + nz * sn[2]) / sl, c: [0, 1, 2].map(a => (p[a] + p[3 + a] + p[6 + a]) / 3), zeroN });
    }
  }
  return TRIS = { list, keys };
}

describe('Lembah Lonceng — collider game = visual (properti berbentuk & langkan)', () => {
  const shaped = LC_BOXES.filter(b => partsOf(b));
  it('semua gaya berbentuk punya bentuk khusus', () => {
    const styles = new Set<string>(shaped.map(b => b.style));
    for (const s of ['l_column', 'l_stall', 'l_pyramid', 'l_pier', 'l_log', 'l_icesc', 'l_planter', 'l_treelot', 'l_boat', 'l_ice', 'l_gift', 'l_cart', 'l_balus',
      'l_icefall', 'l_sleigh', 'l_clock', 'l_ctower', 'l_pew', 'l_pulpit', 'l_crate', 'l_reindeer', 'l_nut', 'l_conveyor', 'l_bogie', 'l_gate', 'l_loco'])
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
  const near = (gs: Geo | Geo[], box: THREE.Box3, skip: ReadonlySet<string> = SKIP) => {
    const out: number[] = [], tb = new THREE.Box3(), v = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    for (const g of Array.isArray(gs) ? gs : [gs]) for (const k of g.keys()) {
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
  let ARCH: Geo | null = null, NATG: Geo | null = null, PIN: Geo | null = null, GRD: Geo | null = null;
  const arch = () => ARCH ??= (() => { const g = new Geo(); emitArchitecture(g, LC_BOXES); return g; })();
  const nat = () => NATG ??= (() => { const g = new Geo(); NAT.emitCliffs(g, LC_BOXES); NAT.emitRiver(g, makeRng(7)); return g; })();
  const pin = () => PIN ??= (() => { const g = new Geo(); NAT.emitPines(g); return g; })();
  const grd = () => GRD ??= (() => { const g = new Geo(); NAT.emitGround(g, LC_BOXES); NAT.emitTracks(g); return g; })();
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
    // ───────── QA 2026-12-02 (sapuan kubus & kedip): collider = visual, lubang, muka terbalik
    it('pinus & pohon Natal raksasa: rok daun = hull kerucut dari 8 arah (dulu gerigi turun tegak → muka ≤ 0.37 u di DALAM hull)', () => {
      const trees = [
        ...LC_PINES.map(([id, x, z, h]) => ({ id, x, z, tiers: pineTiers(h), geo: pin, skip: SKIP })),
        { id: 'SQ_TREE', x: TREE_C[0], z: TREE_C[1], tiers: TREE_TIERS, geo: arch, skip: new Set([...SKIP, 'twinkle', 'brass']) },
      ];
      let n = 0;
      const bad: string[] = [];
      for (const t of trees) {
        const R = Math.max(...t.tiers.map(q => q[2])) + 1.5, top = t.tiers[t.tiers.length - 1][1];
        const vis = near(t.geo(), new THREE.Box3(new THREE.Vector3(t.x - R, 0.5, t.z - R), new THREE.Vector3(t.x + R, top + 1, t.z + R)), t.skip);
        t.tiers.forEach(([y0, y1, r0, r1], i) => {
          const nx = t.tiers[i + 1], yMax = nx ? nx[0] - 0.16 * nx[2] - 0.05 : y1 - 0.05;   // di bawah rumbai tingkat berikutnya
          for (let k = 0; k < 4; k++) {
            const y = y0 + 0.03 + ((yMax - y0 - 0.03) * k) / 4, rc0 = r0 + ((r1 - r0) * (y - y0)) / (y1 - y0);
            for (let a = 0; a < 8; a++) {
              const ang = (a / 8) * Math.PI * 2 + 0.17 + i * 0.05, o = new THREE.Vector3(t.x + Math.cos(ang) * R, y, t.z + Math.sin(ang) * R);
              const r = ray(vis, o, new THREE.Vector3(-Math.cos(ang), 0, -Math.sin(ang)), R);
              if (r.col < 0 || R - r.col > rc0 + 0.4) continue;                 // benda lain lebih dulu (tebing, rumah, pinus tetangga)
              n++;
              if (Math.abs(r.vis - r.col) > 0.05) bad.push(`${t.id} T${i + 1} y ${y.toFixed(2)} sudut ${ang.toFixed(2)}: collider ${r.col.toFixed(3)} visual ${r.vis.toFixed(3)}`);
            }
          }
        });
      }
      expect(n).toBeGreaterThan(250);
      expect(bad.slice(0, 8)).toEqual([]);
      // kasus laporan QA: tembakan dari utara pohon raksasa ke rok tingkat 1 (dulu collider 3.994 vs visual 4.297)
      const o = new THREE.Vector3(0, 4.4, -6.5), d = new THREE.Vector3(Math.sin(0.475) * Math.cos(-0.335), Math.sin(-0.335), -Math.cos(0.475) * Math.cos(-0.335)).normalize();
      const r = ray(near(arch(), new THREE.Box3(new THREE.Vector3(-8, 0, -24), new THREE.Vector3(8, 12, -6)), new Set([...SKIP, 'twinkle', 'brass'])), o, d, 12);
      expect(r.col).toBeGreaterThan(0);
      expect(Math.abs(r.vis - r.col), `visual ${r.vis} collider ${r.col}`).toBeLessThan(0.05);
    });
    it('air mancur beku: collider = es semburan di semua tinggi & sudut (hull per pasang cincin; dulu satu hull menjembatani lekukan ≤ 0.085 u)', () => {
      const g = new Geo();
      latheGeo(g, 'ice', FOUNTAIN.x, FOUNTAIN.z, FOUNTAIN_JET, FOUNTAIN_SEG, true);   // = emitHull FTN_STATUE (sulur es menjuntai = hiasan)
      const vis = near(g, new THREE.Box3(new THREE.Vector3(FOUNTAIN.x - 2, 0, FOUNTAIN.z - 2), new THREE.Vector3(FOUNTAIN.x + 2, 8, FOUNTAIN.z + 2)));
      let n = 0;
      for (let y = 1.3; y < 6.95; y += 0.23) for (let a = 0; a < 16; a++) {
        const ang = (a / 16) * Math.PI * 2 + 0.11, o = new THREE.Vector3(FOUNTAIN.x + Math.cos(ang) * 2, y, FOUNTAIN.z + Math.sin(ang) * 2);
        const r = ray(vis, o, new THREE.Vector3(-Math.cos(ang), 0, -Math.sin(ang)), 2);
        expect(r.col, `y ${y.toFixed(2)} sudut ${ang.toFixed(2)}`).toBeGreaterThan(0);
        expect(Math.abs(r.vis - r.col), `y ${y.toFixed(2)} sudut ${ang.toFixed(2)}: visual ${r.vis.toFixed(3)} collider ${r.col.toFixed(3)}`).toBeLessThan(0.03);
        n++;
      }
      expect(n).toBeGreaterThan(300);
    });
    it('tiang tongkat permen panggung B: tepian di tiap sambungan ruas tertutup — sinar curam ke tepian kena visual = collider (dulu takik tembus)', () => {
      // ruas segi-8 bergantian fase 0.4 rad → di tiap sambungan sebagian tepi ruas bawah menjorok keluar ruas atas (tepian atas) & sebaliknya
      // (tepian bawah); dulu ruas tanpa tutup → sinar ke tepian masuk ke tabung kosong & tembus ke lantai, collider (prisma per ruas) padat
      const R = 0.45, oct = (a: number, ph: number) => { const u = (((a - ph) % (Math.PI / 4)) + Math.PI / 4) % (Math.PI / 4); return (R * Math.cos(Math.PI / 8)) / Math.cos(u - Math.PI / 8); };
      let n = 0;
      const bad: string[] = [];
      for (const b of LC_BOXES.filter(q => q.id.startsWith('B_COL'))) {
        const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
        expect((x1 - x0) / 2 * 0.9).toBeCloseTo(R, 6);
        const vis = near(arch(), new THREE.Box3(new THREE.Vector3(x0 - 2, y0, z0 - 2), new THREE.Vector3(x1 + 2, y1 + 0.5, z1 + 2)));
        for (let j = 1; y0 + j * 0.5 < y1 - 0.4; j++) {
          const y = y0 + j * 0.5;
          for (let k = 0; k < 96; k++) {
            const a = (k / 96) * Math.PI * 2 + 0.013, rA = oct(a, (j - 1) * 0.4), rB = oct(a, j * 0.4);   // ruas bawah A, ruas atas B
            if (Math.abs(rA - rB) < 0.012) continue;
            const up = rA > rB ? 1 : -1, rho = (rA + rB) / 2;                       // tepian atas (dilihat dari atas) / bawah (dari bawah)
            const H = up > 0 ? Math.min(1.2, y1 - 0.1 - y) : Math.min(1.2, y - y0 - 0.1);   // titik pandang di antara lantai panggung & atap
            if (H < 0.4) continue;
            const t = new THREE.Vector3(cx + Math.cos(a) * rho, y, cz + Math.sin(a) * rho);
            const o = t.clone().add(new THREE.Vector3(Math.cos(a) * 0.25 * H, H * up, Math.sin(a) * 0.25 * H)), d = t.clone().sub(o), L = d.length();
            const r = ray(vis, o, d.normalize(), L + 1);
            n++;
            if (Math.abs(r.col - L) > 0.01 || Math.abs(r.vis - r.col) > 0.02) bad.push(`${b.id} y ${y} sudut ${a.toFixed(3)} ${up > 0 ? 'atas' : 'bawah'}: collider ${r.col.toFixed(3)} (target ${L.toFixed(3)}) visual ${r.vis.toFixed(3)}`);
          }
        }
      }
      expect(n).toBeGreaterThan(500);
      expect(bad.slice(0, 8)).toEqual([]);
    });
    it('geladak ketiga jembatan: sisi geladak tertutup sampai tepi atas (dulu retak 2 cm tembus pandang di bawah bibir)', () => {
      for (const id of ['BR_W_DECK', 'BR_C_DECK', 'BR_E_DECK']) {
        const b = LC_BOXES.find(q => q.id === id)!;
        const vis = near(arch(), new THREE.Box3(new THREE.Vector3(b.min[0] - 3, 2, 3), new THREE.Vector3(b.max[0] + 3, 3.5, 17)));
        for (const side of [-1, 1]) for (const z of [5.3, 7.7, 12.4, 14.9]) for (const y of [2.6, 2.9, 2.99]) {
          const x = side < 0 ? b.min[0] : b.max[0], r = ray(vis, new THREE.Vector3(x + side * 2, y, z), new THREE.Vector3(-side, 0, 0), 4);
          expect(r.col, `${id} ${side} ${z} ${y}`).toBeCloseTo(2, 3);
          expect(r.vis, `${id} ${side} ${z} ${y} visual`).toBeCloseTo(2, 3);
        }
      }
      // kasus laporan QA: dari atas sungai ke sisi geladak Jembatan Kayu (dulu collider 4.037, visual berikutnya batu tebing 20.8)
      const r = ray(near(arch(), new THREE.Box3(new THREE.Vector3(39, 0, 8), new THREE.Vector3(53, 4, 13))), new THREE.Vector3(40, 3.2, 10), new THREE.Vector3(4, -0.21, 0.5).normalize(), 6);
      expect(r.col).toBeCloseTo(4.037, 2);
      expect(Math.abs(r.vis - r.col)).toBeLessThan(0.02);
    });
    it('lokomotif: kolong sasis terbuka 0…0.3 di antara roda (dulu balok collider dari tanah); menara gerbang Spawn Merah: puncak masuk 0.2 = collider', () => {
      // sepanjang kolong di antara rel: dulu collider kena muka belakang sasis (x 30), kini sampai punggung bajak salju (x 48) = visual
      const v1 = near([arch(), grd()], new THREE.Box3(new THREE.Vector3(28, -0.1, 74), new THREE.Vector3(51, 2, 81)));
      const k = ray(v1, new THREE.Vector3(29, 0.2, 77.5), new THREE.Vector3(1, 0, 0), 25);
      expect(k.col).toBeCloseTo(19, 2);
      expect(k.vis).toBeCloseTo(19, 2);
      // kasus laporan QA (sasis dari samping, Y ≈ 0.2; dulu collider 13.1 = balok sasis di udara, visual 14.737): kini sinar lewat kolong;
      // permukaan terlihat pertama = bantalan rel (hiasan 0.12 u tanpa collider) → collider tidak lagi DI DEPAN permukaan terlihat
      const c = ray(v1, new THREE.Vector3(18, 1.2, 73), new THREE.Vector3(12.8, -1, 2.6).normalize(), 30);
      expect(c.vis).toBeGreaterThan(14);
      expect(c.col, `visual ${c.vis} collider ${c.col}`).toBeGreaterThan(c.vis - 0.05);
      for (const id of ['RS_GT_W1', 'RS_GT_W2', 'RS_GT_E1', 'RS_GT_E2']) {
        const b = LC_BOXES.find(q => q.id === id)!, [x0, , z0] = b.min, [x1, y1, z1] = b.max, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
        const v = near(arch(), new THREE.Box3(new THREE.Vector3(x0 - 2, y1 - 2, z0 - 2), new THREE.Vector3(x1 + 2, y1 + 3, z1 + 2)));
        // muka samping puncak (Y 9.5…10 masuk 0.2; dari sisi bebas: luar X & ujung Z yang tidak menempel ambang RS_GL) & muka atas lis
        // (Y 9.5) dari atas
        const zs = id.endsWith('1') ? -1 : 1, zf = zs < 0 ? z0 : z1, xs = x0 < 0 ? -1 : 1, xf = xs < 0 ? x0 : x1;
        for (const [o, d] of [[[cx - 1.1, y1 - 0.2, zf + zs], [0, 0, -zs]], [[cx + 0.9, y1 - 0.3, zf + zs], [0, 0, -zs]], [[xf + xs, y1 - 0.25, cz + 0.3], [-xs, 0, 0]],
          [[x0 + 0.1, y1 + 2, cz + 0.3], [0, -1, 0]], [[x1 - 0.1, y1 + 2, cz - 0.4], [0, -1, 0]], [[cx, y1 + 2, zf - zs * 0.1], [0, -1, 0]]] as [number[], number[]][]) {
          const r = ray(v, new THREE.Vector3(...o), new THREE.Vector3(...d), 4);
          expect(r.col, `${id} ${o}`).toBeGreaterThan(0);
          expect(Math.abs(r.vis - r.col), `${id} ${o}: visual ${r.vis.toFixed(3)} collider ${r.col.toFixed(3)}`).toBeLessThan(0.02);
        }
      }
      // kasus laporan QA (puncak menara gerbang Timur dari peron)
      const gt = ray(near(arch(), new THREE.Box3(new THREE.Vector3(38, 6, 62), new THREE.Vector3(50, 12, 74))), new THREE.Vector3(30, 4.4, 73), new THREE.Vector3(10, 5.469, -7.031).normalize(), 20);
      expect(Math.abs(gt.vis - gt.col), `visual ${gt.vis} collider ${gt.col}`).toBeLessThan(0.05);
    });
    it('atap limas menara jam stasiun & menara katedral punya alas: dari bawah lis atap kena alas = hull (dulu tembus ke langit)', () => {
      const vis = near(arch(), new THREE.Box3(new THREE.Vector3(-6, 19, 53), new THREE.Vector3(6, 23, 63)));
      // kasus laporan QA (dari peron dekat stasiun) + 4 sisi lis yang menjorok 0.2 dari puncak menara jam
      const cases: [number[], number[]][] = [[[-12, 4.4, 48], [12.191, 16.6, 7.522]]];
      for (const [px, pz, dx, dz] of [[3.5, 58, 1, 0], [-3.5, 57.3, -1, 0], [0.7, 55.5, 0, -1], [-1.3, 60.5, 0, 1]]) {
        const d = new THREE.Vector3(dx, -2, dz).normalize();
        cases.push([[px + d.x * 4, 21 + d.y * 4, pz + d.z * 4], [-d.x, -d.y, -d.z]]);
      }
      for (const [o, d] of cases) {
        const r = ray(vis, new THREE.Vector3(...o), new THREE.Vector3(...d).normalize(), 30);
        expect(r.col, `${o}`).toBeGreaterThan(0);
        expect(Math.abs(r.vis - r.col), `${o}: visual ${r.vis.toFixed(3)} collider ${r.col.toFixed(3)}`).toBeLessThan(0.02);
      }
    });
    it('sudut tebing selatan (OUT_S × BLK_SW/SE): sinar dari spawn Biru ke sudut kena batu = collider di dalam batas (dulu baji sudut terbuka → tembus keluar map)', () => {
      let n = 0;
      const bad: string[] = [];
      for (const sx of [-1, 1]) {
        const cx = 40 * sx, vis = near(nat(), new THREE.Box3(new THREE.Vector3(cx - 4, -0.5, -85), new THREE.Vector3(cx + 4, 15, -75)));
        for (const [ox, oz] of [[cx - 4 * sx, -76], [cx - 10 * sx, -74], [cx - 2 * sx, -73], [cx - 20 * sx, -78]]) for (const oy of [1.5, 4.4, 7.4])
          for (const [tx, tz] of [[0.6, -80.6], [0.3, -80.15], [0.15, -80.5], [1.0, -80.05], [0.05, -81], [0.5, -80.3]]) for (const ty of [1, 4, 7, 10, 11.5]) {
            const o = new THREE.Vector3(ox, oy, oz), t = new THREE.Vector3(cx + tx * sx, ty, tz), d = t.clone().sub(o), L = d.length() + 3;
            const r = ray(vis, o, d.normalize(), L);
            n++;
            if (r.col < 0) { bad.push(`${o.toArray()} → ${t.toArray()}: lolos (visual ${r.vis.toFixed(2)})`); continue; }
            const h = o.clone().addScaledVector(d, r.col);
            if (Math.abs(h.x) > 41.25 || h.z < -81.25) bad.push(`${o.toArray()} → ${t.toArray()}: kena di luar batas ${h.toArray().map(q => q.toFixed(2))}`);
            if (Math.abs(r.vis - r.col) > 0.02) bad.push(`${o.toArray()} → ${t.toArray()}: visual ${r.vis.toFixed(3)} collider ${r.col.toFixed(3)}`);
          }
      }
      // kasus laporan QA southCliffE
      const v = near(nat(), new THREE.Box3(new THREE.Vector3(36, -0.5, -85), new THREE.Vector3(44, 15, -75)));
      const r = ray(v, new THREE.Vector3(21, 4.4, -40), new THREE.Vector3(0.4349, 0.0701, -0.8978).normalize(), 60);
      expect(r.col).toBeGreaterThan(0);
      expect(Math.abs(r.vis - r.col), `southCliffE visual ${r.vis} collider ${r.col}`).toBeLessThan(0.02);
      expect(n).toBeGreaterThan(600);
      expect(bad.slice(0, 8)).toEqual([]);
    });
    it('tiang lampu kaki ramp jembatan Utara tidak terbalik: dari depan kena muka dekat tiang (dulu muka dekat ter-cull, tampak sisi dalam muka jauh)', () => {
      const r = ray(near(arch(), new THREE.Box3(new THREE.Vector3(-55, -0.5, 23), new THREE.Vector3(-47, 6, 28))), new THREE.Vector3(-50, 2.4, 27),
        new THREE.Vector3(-3.6, -1, -1.97).normalize(), 20);
      expect(r.col).toBeGreaterThan(0);
      // tiang (tanpa collider; hiasan tipis) tepat di depan ramp: permukaan terlihat pertama = muka DEKAT tiang (≤ 4.25 u)
      expect(r.vis).toBeGreaterThan(0);
      expect(r.vis).toBeLessThan(4.25);
    });

    it('seluruh geometri map: tidak ada segitiga yang urutan titiknya berlawanan dengan normalnya (muka terbalik = tembus pandang dari depan), tanpa normal nol', () => {
      const bad: string[] = [], zero: string[] = [];
      for (const t of mapTris().list) {
        if (t.wind < -0.2) bad.push(`${t.k} @${t.c.map(v => v.toFixed(2))}`);
        if (t.zeroN || t.p.some(v => !Number.isFinite(v))) zero.push(`${t.k} @${t.c.map(v => v.toFixed(2))}`);   // aturan NaN (CLAUDE.md)
      }
      expect(bad.slice(0, 8)).toEqual([]);
      expect(zero.slice(0, 8)).toEqual([]);
    });
    it('tanpa z-fighting: tidak ada pasangan segitiga sebidang (≤ 0.004 u) & searah beda tampilan yang saling tumpang dan terlihat dari mata node nav', () => {
      // QA 2026-12-02 (geo_audit/verify_cand: 42 kandidat berkedip > 1% piksel — piramida Natal, menara katedral, aling-aling spawn Biru,
      // kaki menara gerbang, bordes tangga sungai, tutup dinding Jembatan Kayu, pita kereta, bubungan atap, daun jendela rumah, ...).
      // Dikecualikan: lampu kelap-kelip ('twinkle': bola acak 0.12–0.3 u yang memang berkedip), papan & decal (polygonOffset), latar.
      const { list, keys } = mapTris(), EXC = new Set(['sign', 'decalA', 'decalB', 'bgSnow', 'bgPine', 'twinkle']);
      const TEX = new Set(['snow', 'cobble', 'stone', 'rock', 'plaster', 'timber', 'wood', 'roof', 'brick', 'log', 'ice', 'pine', 'gift', 'fabric', 'stained']);
      const groups = new Map<string, number[]>();
      list.forEach((t, i) => {
        if (t.area < 1e-5 || EXC.has(t.k)) return;
        const key = `${Math.round(t.n[0] * 100)},${Math.round(t.n[1] * 100)},${Math.round(t.n[2] * 100)}|${Math.floor(t.d / 0.01)}`;
        let a = groups.get(key); if (!a) groups.set(key, a = []); a.push(i);
      });
      const clip = (subj: number[], cp: number[]) => {
        let out = subj;
        for (let i = 0; i < cp.length && out.length; i += 2) {
          const ax = cp[i], ay = cp[i + 1], bx = cp[(i + 2) % cp.length], by = cp[(i + 3) % cp.length], inp = out; out = [];
          const side = (x: number, y: number) => (bx - ax) * (y - ay) - (by - ay) * (x - ax);
          for (let j = 0; j < inp.length; j += 2) {
            const px = inp[j], py = inp[j + 1], qx = inp[(j + 2) % inp.length], qy = inp[(j + 3) % inp.length], sp = side(px, py), sq = side(qx, qy);
            if (sp >= 0) out.push(px, py);
            if ((sp >= 0) !== (sq >= 0)) { const u = sp / (sp - sq); out.push(px + (qx - px) * u, py + (qy - py) * u); }
          }
        }
        return out;
      };
      const areaOf = (p: number[]) => { let a = 0; for (let i = 0; i < p.length; i += 2) { const j = (i + 2) % p.length; a += p[i] * p[j + 1] - p[j] * p[i + 1]; } return a / 2; };
      const nav = new NavGraph(LC_NAV), eyes: number[][] = [];
      for (const n of nav.nodes) for (const h of [3.1, 4.4]) eyes.push([n.x, n.level + h, n.z]);
      const seen = new Set<number>(), bad = new Map<string, number>();
      for (const [gk, own] of groups) {
        const [nk, qd] = gk.split('|'), all = own.concat(groups.get(`${nk}|${Number(qd) + 1}`) ?? []);
        if (all.length < 2) continue;
        const N = new THREE.Vector3(...nk.split(',').map(Number)).normalize();
        const U = (Math.abs(N.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0)).cross(N).normalize(), V = new THREE.Vector3().crossVectors(N, U);
        const proj = new Map<number, number[]>(), cells = new Map<number, number[]>();
        for (const i of all) {
          if (proj.has(i)) continue;
          const t = list[i], p: number[] = [];
          for (let q = 0; q < 3; q++) p.push(t.p[q * 3] * U.x + t.p[q * 3 + 1] * U.y + t.p[q * 3 + 2] * U.z, t.p[q * 3] * V.x + t.p[q * 3 + 1] * V.y + t.p[q * 3 + 2] * V.z);
          proj.set(i, p);
          const x0 = Math.floor(Math.min(p[0], p[2], p[4]) / 2), x1 = Math.floor(Math.max(p[0], p[2], p[4]) / 2), y0 = Math.floor(Math.min(p[1], p[3], p[5]) / 2), y1 = Math.floor(Math.max(p[1], p[3], p[5]) / 2);
          if ((x1 - x0 + 1) * (y1 - y0 + 1) > 4000) continue;
          for (let a = x0; a <= x1; a++) for (let b = y0; b <= y1; b++) { const ck = a * 100003 + b; let c = cells.get(ck); if (!c) cells.set(ck, c = []); c.push(i); }
        }
        // warna & UV pada titik (u, v) di bidang: barisentrik di proyeksi asli (urutan titik tetap)
        const at = (i: number, u: number, v: number) => {
          const [x0, y0, x1, y1, x2, y2] = proj.get(i)!, det = (y1 - y2) * (x0 - x2) + (x2 - x1) * (y0 - y2);
          const l0 = ((y1 - y2) * (u - x2) + (x2 - x1) * (v - y2)) / det, l1 = ((y2 - y0) * (u - x2) + (x0 - x2) * (v - y2)) / det, w = [l0, l1, 1 - l0 - l1], t = list[i];
          const c = [0, 1, 2].map(k => w[0] * t.col[k] + w[1] * t.col[3 + k] + w[2] * t.col[6 + k]);
          return { c, uv: [0, 1].map(k => w[0] * t.uv[k] + w[1] * t.uv[2 + k] + w[2] * t.uv[4 + k]) };
        };
        for (const c of cells.values()) {
          if (c.length > 4000) continue;
          for (let a = 0; a < c.length; a++) for (let b = a + 1; b < c.length; b++) {
            const ia = c[a], ib = c[b], pk = ia < ib ? ia * 1e6 + ib : ib * 1e6 + ia;
            if (seen.has(pk)) continue;
            seen.add(pk);
            const A = list[ia], B = list[ib];
            if (A.n[0] * B.n[0] + A.n[1] * B.n[1] + A.n[2] * B.n[2] < 0.9995 || Math.abs(A.d - B.d) > 0.004) continue;
            const pa = proj.get(ia)!, pb = proj.get(ib)!;
            const ccw = (p: number[]) => (areaOf(p) < 0 ? [p[0], p[1], p[4], p[5], p[2], p[3]] : p);
            const poly = clip(ccw(pa), ccw(pb));
            if (poly.length < 6 || Math.abs(areaOf(poly)) < 5e-4) continue;
            let u = 0, v = 0; for (let i = 0; i < poly.length; i += 2) { u += poly[i]; v += poly[i + 1]; } u /= poly.length / 2; v /= poly.length / 2;
            const sa = at(ia, u, v), sb = at(ib, u, v);
            const dc = Math.max(...[0, 1, 2].map(k => Math.abs(sa.c[k] - sb.c[k]))), duv = Math.hypot(sa.uv[0] - sb.uv[0], sa.uv[1] - sb.uv[1]);
            if (A.k === B.k && dc < 0.02 && !(TEX.has(A.k) && duv > 0.02)) continue;   // tampilan identik → tak berkedip
            const w = U.clone().multiplyScalar(u).addScaledVector(V, v).addScaledVector(N, A.d), f = w.clone().addScaledVector(N, 0.03);
            const pr = physics.world.projectPoint(f, true, undefined, QUERY.LOS);
            if (pr && pr.isInside) continue;                                          // muka depan terkubur di benda padat
            const seenBy = eyes.some(e => (e[0] - w.x) * N.x + (e[1] - w.y) * N.y + (e[2] - w.z) * N.z > 0.05 && Math.hypot(e[0] - f.x, e[1] - f.y, e[2] - f.z) < 90
              && !physics.losBlocked(e[0], e[1], e[2], f.x, f.y, f.z));
            if (!seenBy) continue;
            const key = `${A.k}×${B.k} @${Math.round(w.x)},${Math.round(w.y)},${Math.round(w.z)} n${N.toArray().map(q => q.toFixed(2))}`;
            bad.set(key, (bad.get(key) ?? 0) + 1);
          }
        }
      }
      void keys;
      expect([...bad.keys()].slice(0, 10)).toEqual([]);
    }, 60000);
  });
});
