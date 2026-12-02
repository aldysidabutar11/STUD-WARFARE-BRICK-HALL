// tests/rails.test.ts — pagar berjeruji / berbaluster di SEMUA map (permintaan pengguna 2026-12-01: "kalau bisa peluru menembus celah tiang,
// berlaku juga untuk semua map yang memiliki celah tiang atau pembatas"): balok utuh = pembatas BARRIER (menahan karakter, granat & benda
// lepas seperti dulu), bagian yang terlihat (tiang, baluster, pegangan, ambang, jeruji) = STATIC → peluru & garis pandang lewat celahnya.
// Dulu (sapuan kedalaman pw/map_depth.js) pagar = balok STATIC penuh → dinding tak terlihat di celah. + bentuk furnitur Boston (sofa, meja,
// rak TV, H-beam, dinding kaca, pot) = visual.
import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { physics, type RAPIER } from '../src/physics/Physics';
import { GROUPS, QUERY } from '../src/physics/groups';
import { BOXES, STAIRS, type Box } from '../src/world/MapData';
import { BH_HANDRAIL, railParts, stairHandrail, stairHandrailCollider, stairHandrailGeometry } from '../src/world/BrickHallBuilder';
import { MV_BOXES, mvRailParts } from '../src/world/maps/meridian/layout';
import { LC_BOXES, lcBalusHull, lcBalusParts } from '../src/world/maps/lonceng/layout';
import { AP_D2, AP_SHAPE, AP_SLOPED_RAILS, D2_ROT_Y, apRailParts } from '../src/world/maps/apex/layout';
import { BOS_BOXES, BOS_GLASSWALL, BOS_HANDRAIL, BOS_PLANTER, BOS_SLOPED_RAILS, bosColShape, bosFrame } from '../src/world/maps/boston/layout';
import { emitBoston } from '../src/world/maps/boston/visual/emit';
import { emitApex } from '../src/world/maps/apex/visual/emit';
import { Geo } from '../src/world/maps/steelyard/visual/geo';
import { beamCollider, cuboidCollider, railColliders, removeColliders, type RailParts } from '../src/world/maps/shared';

beforeAll(async () => { await physics.init(); });

interface Rail { id: string; whole: { min: number[]; max: number[] }; parts: RailParts }
const g2 = (x: [number, number], y: [number, number], z: [number, number]) => ({ min: [z[0], y[0], -x[1]], max: [z[1], y[1], -x[0]] });   // Apex D2 → game
const MAPS: Record<string, { rails: Rail[]; minGap: number; y: (w: Rail['whole']) => number }> = {
  brickhall: {
    rails: BOXES.filter(b => b.cat === 'rail').map(b => ({ id: b.id, whole: b, parts: { boxes: railParts(b), hulls: [] } })),
    minGap: 0.75, y: w => (w.min[1] + w.max[1]) / 2,
  },
  meridian: {
    rails: MV_BOXES.filter(b => b.style === 'm_rail').map(b => ({ id: b.id, whole: b, parts: { boxes: mvRailParts(b), hulls: [] } })),
    minGap: 0.65, y: w => (w.min[1] + w.max[1]) / 2,
  },
  lonceng: {
    rails: LC_BOXES.filter(b => b.style === 'l_balus').map(b => { const P = lcBalusParts(b); return { id: b.id, whole: b, parts: { boxes: P.boxes, hulls: P.posts.map(lcBalusHull) } }; }),
    minGap: 0.3, y: w => (w.min[1] + w.max[1]) / 2,
  },
  apex: {
    rails: AP_D2.filter(b => b.style === 'x_rail').map(b => ({ id: b.id, whole: g2(b.x, b.y, b.z), parts: { boxes: apRailParts(b).map(p => g2(p.x, p.y, p.z)), hulls: [] } })),
    minGap: 0.9, y: w => w.min[1] + 0.35,   // di bawah rel tengah (0.55–0.63)
  },
  boston: {
    rails: BOS_BOXES.filter(b => b.style === 'o_rail' && bosColShape(b)).map(b => ({ id: b.id, whole: b, parts: { boxes: bosColShape(b)!.parts, hulls: [] } })),
    minGap: 0.7, y: w => (w.min[1] + w.max[1]) / 2,
  },
};

describe('pagar berjeruji / berbaluster: peluru & garis pandang lewat celah, gerak tetap ditahan (semua map)', () => {
  for (const [map, M] of Object.entries(MAPS)) {
    it(`${map}: ${M.rails.length} pagar — sinar tegak lurus di sepanjang pagar: celah tembus (≥ ${M.minGap * 100}%), tiang kena; balok utuh BARRIER`, () => {
      expect(M.rails.length).toBeGreaterThan(0);
      for (const r of M.rails) {
        const cols: RAPIER.Collider[] = railColliders(r.whole, r.parts);
        physics.world.step();
        // balok utuh = pembatas BARRIER setepat tapak (menahan karakter / granat; bukan grup peluru & garis pandang)
        const bar = cols[0], { min, max } = r.whole;
        expect(bar.collisionGroups(), r.id).toBe(GROUPS.BARRIER);
        const t = bar.translation();
        expect([t.x, t.y, t.z].map(v => +v.toFixed(4)), r.id).toEqual([0, 1, 2].map(a => +((min[a] + max[a]) / 2).toFixed(4)));
        // sinar garis pandang tegak lurus pagar di sepanjang bentangnya
        const alongX = max[0] - min[0] >= max[2] - min[2], L0 = alongX ? min[0] : min[2], L1 = alongX ? max[0] : max[2];
        const tm = alongX ? (min[2] + max[2]) / 2 : (min[0] + max[0]) / 2, y = M.y(r.whole);
        let pass = 0, n = 0;
        for (let l = L0 + 0.013; l < L1; l += 0.05) {
          const o = alongX ? { x: l, y, z: tm - 1 } : { x: tm - 1, y, z: l }, d = alongX ? { x: 0, y: 0, z: 1 } : { x: 1, y: 0, z: 0 };
          const hit = physics.raycast(o, d, 2, QUERY.LOS);
          n++;
          if (hit < 0) pass++;
        }
        expect(pass / n, `${r.id}: ${pass}/${n} sinar lewat`).toBeGreaterThanOrEqual(M.minGap);
        expect(pass, `${r.id}: tiang / baluster tetap kena`).toBeLessThan(n);
        removeColliders(cols);
      }
    });
  }
});

describe('Boston — furnitur & dinding kaca: collider = bagian visual (layout.bosColShape)', () => {
  /** Pasang bentuk satu balok (seperti boston/colliders.ts), jalankan f, lepas. */
  const withShape = (b: Box, f: () => void) => {
    const s = bosColShape(b)!, cols: RAPIER.Collider[] = [];
    if (s.barrier) railColliders(b, { boxes: s.parts, hulls: [] }, cols); else for (const p of s.parts) cols.push(cuboidCollider(p.min, p.max));
    physics.world.step();
    try { f(); } finally { removeColliders(cols); }
  };
  const ray = (o: [number, number, number], d: [number, number, number], max: number) => physics.raycast({ x: o[0], y: o[1], z: o[2] }, { x: d[0], y: d[1], z: d[2] }, max, QUERY.LOS);
  it('set sofa: di atas dudukan & meja tembus (dulu balok 2.4 penuh), sandaran tetap padat', () => {
    const sofas = BOS_BOXES.filter(b => b.style.startsWith('o_sofa'));
    expect(sofas.length).toBeGreaterThanOrEqual(3);
    for (const b of sofas) withShape(b, () => {
      const F = bosFrame(b), y0 = b.min[1], tm = (F.T0 + F.T1) / 2, P = (l: number, y: number, t: number): [number, number, number] => F.alongX ? [l, y, t] : [t, y, l];
      const dir: [number, number, number] = F.alongX ? [0, 0, 1] : [1, 0, 0], span = F.T1 - F.T0 + 2;
      for (const l of [F.L0 + 1.3, F.L1 - 1.3, (F.L0 + F.L1) / 2]) expect(ray(P(l, y0 + 1.6, F.T0 - 1), dir, span), `${b.id} di atas dudukan/meja`).toBeLessThan(0);
      expect(ray(P(F.L0 + 0.35, y0 + 2.0, F.T0 - 1), dir, span), `${b.id} sandaran`).toBeGreaterThan(0);
      expect(ray(P((F.L0 + F.L1) / 2, y0 + 3, tm), [0, -1, 0], 3), `${b.id} daun meja`).toBeCloseTo(3 - 1.05, 3);
    });
  });
  it('meja marmer: kaki panel masuk 0.3 (di bawah daun, dekat tepi, tembus); daun padat', () => {
    for (const b of BOS_BOXES.filter(q => q.style === 'o_marble')) withShape(b, () => {
      const [x0, y0, z0] = b.min, [x1, y1] = [b.max[0], b.max[1]], zc = (z0 + b.max[2]) / 2;
      expect(ray([x0 + 0.15, y0 + 0.5, zc - 5], [0, 0, 1], 10), `${b.id} kolong tepi`).toBeLessThan(0);
      expect(ray([(x0 + x1) / 2, y1 + 1, zc], [0, -1, 0], 2), `${b.id} daun`).toBeCloseTo(1, 3);
    });
  });
  it('dinding kaca: peluru kena di bidang kaca (dulu 0.16 u di depannya); rangka setebal balok', () => {
    let n = 0;
    for (const b of BOS_BOXES.filter(q => q.style === 'o_glass')) withShape(b, () => {
      const F = bosFrame(b), tm = (F.T0 + F.T1) / 2, f = BOS_GLASSWALL.f, mid = (F.L0 + F.L1) / 2, n2 = Math.max(1, Math.round((F.L1 - F.L0) / 2.6));
      const l = F.L0 + (F.L1 - F.L0) * 0.5 / n2;   // di tengah panel pertama (bukan tiang)
      const P = (y: number): [number, number, number] => F.alongX ? [l, y, F.T0 - 1] : [F.T0 - 1, y, l], dir: [number, number, number] = F.alongX ? [0, 0, 1] : [1, 0, 0];
      const hit = ray(P(b.min[1] + 2), dir, 3);
      expect(hit, `${b.id} kaca`).toBeGreaterThan(0);
      expect(Math.abs(hit - (tm - 0.04 - (F.T0 - 1))), `${b.id} bidang kaca`).toBeLessThan(0.01);
      expect(Math.abs(ray(P(b.min[1] + f / 2), dir, 3) - 1), `${b.id} rangka bawah`).toBeLessThan(0.01);
      void mid; n++;
    });
    expect(n).toBeGreaterThan(5);
  });
  it('H-beam: sisi terbuka di antara sayap tembus sampai badan; rak TV: di samping badan TV tembus; pot: sinar turun kena tanah', () => {
    for (const b of BOS_BOXES.filter(q => q.style === 'o_hbeam')) withShape(b, () => {
      const [x0, y0, z0] = b.min, [x1] = [b.max[0]], cz = (z0 + b.max[2]) / 2;
      expect(ray([(x0 + x1) / 2, y0 + 2, z0 - 1], [0, 0, 1], 3), `${b.id} badan`).toBeCloseTo(1 + (cz - 0.06 - z0), 3);
    });
    for (const b of BOS_BOXES.filter(q => q.style === 'o_tv')) withShape(b, () => {
      const F = bosFrame(b), y = b.min[1] + 2, dir: [number, number, number] = F.alongX ? [0, 0, 1] : [1, 0, 0];
      const o: [number, number, number] = F.alongX ? [(F.L0 + F.L1) / 2, y, F.T0 - 1] : [F.T0 - 1, y, (F.L0 + F.L1) / 2];
      expect(ray(o, dir, 3), `${b.id} TV`).toBeCloseTo(1.25, 3);
    });
    for (const b of BOS_BOXES.filter(q => q.style === 'o_planter')) withShape(b, () => {
      const [x0, , z0] = b.min, [x1, y1, z1] = b.max;
      expect(ray([(x0 + x1) / 2, y1 + 1, (z0 + z1) / 2], [0, -1, 0], 3), `${b.id} tanah`).toBeCloseTo(1 + BOS_PLANTER.soil, 3);
    });
  });
});

describe('pegangan tangga miring (Boston, Apex): collider = balok visual — dulu ±0.1 TEGAK (2× visual di lereng 34°) → tepi menahan peluru', () => {
  /** Segitiga visual di sekitar kotak `box` saja (raycast cepat tanpa BVH). */
  const near = (g: Geo, box: THREE.Box3) => {
    const out: number[] = [], tb = new THREE.Box3(), v = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    for (const k of g.keys()) {
      const g0 = g.geometry(k)!, geo = g0.index ? g0.toNonIndexed() : g0, p = geo.attributes.position;
      for (let i = 0; i < p.count; i += 3) {
        for (let j = 0; j < 3; j++) v[j].fromBufferAttribute(p, i + j);
        if (tb.setFromPoints(v).intersectsBox(box)) for (const q of v) out.push(q.x, q.y, q.z);
      }
    }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(out, 3));
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ side: THREE.FrontSide })); m.updateMatrixWorld(true);
    return m;
  };
  const CASES = [
    { map: 'boston', rails: BOS_SLOPED_RAILS.map(r => ({ id: r.id, a: r.a, b: r.b })), w: BOS_HANDRAIL.w, h: BOS_HANDRAIL.h, seg: (a: number[], b: number[]) => Math.max(2, Math.round(Math.hypot(b[0] - a[0], b[2] - a[2]) / 2)),
      geo: () => { const g = new Geo(); emitBoston(g, BOS_BOXES); return g; } },
    { map: 'apex', rails: AP_SLOPED_RAILS.map((r, i) => ({ id: `AP_RAIL_${i}`, a: r.a, b: r.b })), w: AP_SHAPE.handrail, h: AP_SHAPE.handrail, seg: (a: number[], b: number[]) => Math.max(2, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) / 2.4)),
      geo: () => { const g = new Geo(); g.pushAt(0, 0, 0, D2_ROT_Y); emitApex(g); g.pop(); return g; } },
  ];
  /** Sinar menyamping (tegak lurus pegangan, mendatar) di tengah tiap ruas: di dalam penampang harus kena visual & collider tepat di
   *  muka balok (±0.01), di luar tepinya (±0.015, tegak lurus lereng) harus tembus keduanya. */
  const check = (rails: { id: string; a: number[]; b: number[] }[], w: number, h: number, seg: (a: number[], b: number[]) => number,
    visNear: (box: THREE.Box3) => THREE.Mesh, collider: (r: { id: string; a: number[]; b: number[] }) => RAPIER.Collider) => {
    const rc = new THREE.Raycaster(), bad: string[] = [];
    let nIn = 0, nOut = 0;
    for (const r of rails) {
      const { a, b } = r;
      const col = collider(r);
      physics.world.step();
      const vis = visNear(new THREE.Box3().setFromPoints([new THREE.Vector3(a[0], a[1], a[2]), new THREE.Vector3(b[0], b[1], b[2])]).expandByScalar(0.7));
      const A = new THREE.Vector3(a[0], a[1], a[2]), d = new THREE.Vector3(b[0], b[1], b[2]).sub(A), L = d.length(); d.normalize();
      const side = new THREE.Vector3().crossVectors(d, new THREE.Vector3(0, 1, 0)).normalize(), up2 = new THREE.Vector3().crossVectors(side, d).normalize();
      const n = seg(a, b);
      for (let i = 0; i < n; i++) {                              // tengah ruas di antara tiang (tiang visual tanpa collider)
        const c = A.clone().addScaledVector(d, L * (i + 0.5) / n);
        for (const k of [-h / 2 + 0.012, 0, h / 2 - 0.012, -h / 2 - 0.015, h / 2 + 0.015]) for (const sg of [1, -1]) {
          const o = c.clone().addScaledVector(up2, k).addScaledVector(side, 0.5 * sg), dir = side.clone().multiplyScalar(-sg);
          rc.set(o, dir); rc.near = 0; rc.far = 1;
          const hv = rc.intersectObject(vis, false)[0], hc = physics.raycast(o, dir, 1, QUERY.LOS);
          const v = hv ? hv.distance : -1, inside = Math.abs(k) < h / 2, at = 0.5 - w / 2;
          if (inside) { nIn++; if (Math.abs(v - at) > 0.01 || Math.abs(hc - at) > 0.01) bad.push(`${r.id} k ${k.toFixed(3)}: visual ${v.toFixed(3)} collider ${hc.toFixed(3)} (harus ${at})`); }
          else { nOut++; if ((v >= 0 && v < at + 0.1) || (hc >= 0 && hc < at + 0.1)) bad.push(`${r.id} k ${k.toFixed(3)} (luar): visual ${v.toFixed(3)} collider ${hc.toFixed(3)}`); }
        }
      }
      physics.world.removeCollider(col, false);
    }
    return { bad, nIn, nOut };
  };
  for (const C of CASES) {
    it(`${C.map}: ${C.rails.length} pegangan — sinar menyamping di dalam penampang kena keduanya, di luar tepi (±0.015) tembus keduanya`, () => {
      const g = C.geo();
      const r = check(C.rails, C.w, C.h, C.seg, (box) => near(g, box), (q) => beamCollider(q.a, q.b, C.w, C.h));
      expect(r.nIn).toBeGreaterThan(30);
      expect(r.nOut).toBeGreaterThan(20);
      expect(r.bad.slice(0, 8)).toEqual([]);
    });
  }
  // QA 2026-12-02 (MAP-17): pegangan tangga samping Brick Hall dulu convexHull 8 titik ±0.1 TEGAK (balok visual 0.183 tegak di lereng 35°)
  // + toleransi GJK ±0.02 → selubung tak terlihat menahan peluru di bawah/atas pegangan. Kini collider ASLI builder = kotak berputar.
  it('brickhall: 4 pegangan tangga samping — collider builder (stairHandrailCollider) = balok visual (stairHandrailGeometry)', () => {
    const mat = new THREE.MeshBasicMaterial({ side: THREE.FrontSide });
    const rails = STAIRS.map(s => ({ id: s.id, ...stairHandrail(s) }));
    const r = check(rails, BH_HANDRAIL.w, BH_HANDRAIL.h, () => 6, (box) => {
      const s = STAIRS.find(q => box.containsPoint(new THREE.Vector3(...stairHandrail(q).a)))!;
      const m = new THREE.Mesh(stairHandrailGeometry(s), mat); m.updateMatrixWorld(true);
      return m;
    }, (q) => stairHandrailCollider(STAIRS.find(s => s.id === q.id)!));
    expect(r.nIn).toBeGreaterThan(30);
    expect(r.nOut).toBeGreaterThan(20);
    expect(r.bad.slice(0, 8)).toEqual([]);
  });
});
