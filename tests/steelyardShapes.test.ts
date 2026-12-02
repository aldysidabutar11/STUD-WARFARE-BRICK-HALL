// tests/steelyardShapes.test.ts — Steel Yard: collider GAME (build.syColliders, bukan balok data) = visual untuk prop bulat / miring
// (mobil, spool kabel, drum, ban) & daun pintu kontainer terbuka. Sapuan konsistensi kedalaman 2026-12-01 (skrip lokal
// pw/map_depth.js steelyard; laporan "lapisan bening" di Candi Arunika): badan mobil balok 0…2.31 (kolong & lengkung roda tertutup,
// "bibir" di atas kap & bagasi), daun pintu 0…7.2 padahal daun visual 0.42…6.58, ujung bintang spool & sudut kotak "0.85 × Ø" drum /
// ban menonjol keluar visual → peluru tertahan di udara.
import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { physics } from '../src/physics/Physics';
import { QUERY } from '../src/physics/groups';
import { SY, SY_BOXES, SY_DIMS, SY_SPAWNS, syPropHulls, type SYProp } from '../src/world/maps/steelyard/layout';
import { syColliders } from '../src/world/maps/steelyard/build';
import { Geo } from '../src/world/maps/steelyard/visual/geo';
import { emitProp } from '../src/world/maps/steelyard/visual/props';
import { emitContainer } from '../src/world/maps/steelyard/visual/containers';
import { NavGraph } from '../src/world/NavGraph';
import { SY_NAV } from '../src/world/maps/steelyard/nav';
import { PlayerController } from '../src/entities/PlayerController';
import { mapTempo, moveFeel } from '../src/entities/moveFeel';
import { walkLine } from './geoCheck';

/** handle collider Rapier → id prop pemiliknya (hull bentuk khusus; urutan = build.syColliders: balok, lalu hull per prop) */
const owner = new Map<number, string>();
beforeAll(async () => {
  await physics.init();
  const cols = syColliders(SY_BOXES, []);
  const shaped = SY.props.filter(p => syPropHulls(p));
  const ids = new Set(shaped.map(p => p.id));
  let i = SY_BOXES.filter(b => !ids.has(b.id.split(':')[0])).length;
  for (const p of shaped) for (let k = 0; k < syPropHulls(p)!.length; k++) owner.set(cols[i++].handle, p.id);
  expect(i).toBe(cols.length);
  physics.world.step();
});

const mat = new THREE.MeshBasicMaterial({ side: THREE.FrontSide });
/** Mesh visual satu objek: semua bucket kecuali proxy bayangan (tak tergambar). Muka depan saja = yang dilihat pemain. */
function visual(emit: (g: Geo) => void): THREE.Group {
  const g = new Geo();
  emit(g);
  const grp = new THREE.Group();
  for (const k of g.keys()) if (k !== 'proxy') grp.add(new THREE.Mesh(g.geometry(k)!, mat));
  grp.updateMatrixWorld(true);
  return grp;
}
const rc = new THREE.Raycaster();
const _n = new THREE.Vector3();
/** Kena pertama visual (jarak, |cos| normal muka) & collider Rapier STATIC (jarak, |cos| normal). */
function probe(vis: THREE.Object3D, o: THREE.Vector3, d: THREE.Vector3, max: number) {
  rc.set(o, d); rc.near = 0; rc.far = max;
  const h = rc.intersectObject(vis, true)[0];
  const c = physics.raycastNormal(o, d, max, QUERY.LOS);
  return {
    vis: h ? h.distance : Infinity, vn: h?.face ? Math.abs(_n.copy(h.face.normal).dot(d)) : 1,
    col: c ? c.timeOfImpact : Infinity, cn: c ? Math.abs(c.normal.x * d.x + c.normal.y * d.y + c.normal.z * d.z) : 1,
    own: c ? owner.get(c.collider.handle) ?? '' : '',
  };
}

describe('Steel Yard — collider game = visual (prop bulat / miring)', () => {
  /** Bingkai lokal prop (konvensi TRY/localBox: x' = x c + z s, z' = −x s + z c; skala seragam). */
  const frame = (p: SYProp) => {
    const S = p.s ?? 1, c = Math.cos(p.rotY), s = Math.sin(p.rotY);
    return {
      pt: (x: number, y: number, z: number) => new THREE.Vector3(p.x + (x * c + z * s) * S, y * S, p.z + (-x * s + z * c) * S),
      dir: (x: number, y: number, z: number) => new THREE.Vector3(x * c + z * s, y, -x * s + z * c).normalize(),
      local: (v: THREE.Vector3): [number, number, number] => {
        const dx = (v.x - p.x) / S, dz = (v.z - p.z) / S;
        return [dx * c - dz * s, v.y / S, dx * s + dz * c];
      },
    };
  };
  /** Batas lokal (setengah panjang X, tinggi, setengah lebar Z) yang memuat visual & collider. */
  const LIM: Record<string, [number, number, number]> = { car: [7.0, 4.4, 2.75], spool: [1.8, 2.75, 1.8], drum: [0.95, 2.6, 0.95], tire: [1.3, 1.0, 1.3] };
  // toleransi (tegak lurus muka): fase / jari-jari / kemiringan / kempes acak visual ditiru persis di syPropHulls; sisa = tutup drum
  // cekung 0.1, bevel ban 0.08, retak poligon ≤ 0.03
  const TOL_WALL: Record<string, number> = { car: 0.12, spool: 0.1, drum: 0.12, tire: 0.1 };
  const TOL_SHOOT = 0.15;

  it('ada bentuk khusus untuk semua mobil, spool, drum & ban (dan hanya itu)', () => {
    for (const p of SY.props) expect(!!syPropHulls(p), p.id).toBe(['car', 'spool', 'drum', 'tire'].includes(p.kind));
    expect(SY.props.filter(p => syPropHulls(p)).length).toBeGreaterThanOrEqual(8);
  });

  it('sinar 4 sisi + atas: permukaan terlihat tidak di belakang collider (tanpa dinding tak terlihat) & bagian terlihat padat', () => {
    const wall: string[] = [], shoot: string[] = [];
    let nW = 0, nS = 0;
    for (const p of SY.props.filter(q => syPropHulls(q))) {
      const F = frame(p), [X, Y, Z] = LIM[p.kind], S = p.s ?? 1, tolW = TOL_WALL[p.kind];
      const vis = visual(g => emitProp(g, p));
      const onT = (o: THREE.Vector3, d: THREE.Vector3, dist: number) => {
        const [lx, ly, lz] = F.local(o.clone().addScaledVector(d, dist + 0.02));
        return Math.abs(lx) <= X && Math.abs(lz) <= Z && ly >= 0.01 && ly <= Y;   // y ≥ 0.01: bukan tanah
      };
      const D = 1.5 * S, N = 10;
      for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
        const u = (i + 0.37) / N, v = (j + 0.29) / N, y = v * Y, x = -X + u * 2 * X, z = -Z + u * 2 * Z;
        const rays: [THREE.Vector3, THREE.Vector3, number][] = [
          [F.pt(-X - 1.5, y, z), F.dir(1, 0, 0), 2 * X * S], [F.pt(X + 1.5, y, z), F.dir(-1, 0, 0), 2 * X * S],
          [F.pt(x, y, -Z - 1.5), F.dir(0, 0, 1), 2 * Z * S], [F.pt(x, y, Z + 1.5), F.dir(0, 0, -1), 2 * Z * S],
          [F.pt(x, Y + 1.5, -Z + v * 2 * Z), F.dir(0, -1, 0), Y * S],
        ];
        for (const [o, d, span] of rays) {
          const max = D + span + 0.1, r = probe(vis, o, d, max);
          if (r.col < 0.02) continue;                                     // titik asal di dalam benda lain
          const s1 = Math.abs(d.y) > 0.5 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0), s2 = new THREE.Vector3().crossVectors(d, s1);
          const nb = [s1, s1.clone().negate(), s2, s2.clone().negate()].map(off => probe(vis, o.clone().addScaledVector(off, 0.03), d, max));
          // (a) collider milik target kena → permukaan terlihat paling jauh tolW di belakangnya (tegak lurus muka collider)
          if (r.own === p.id && nb.every(q => q.own === p.id && Math.abs(q.col - r.col) <= 0.25)) {
            nW++;
            if ((r.vis - r.col) * r.cn > tolW) wall.push(`${p.id} ${o.toArray().map(q => q.toFixed(2))} → ${d.toArray().map(q => q.toFixed(2))}: collider ${r.col.toFixed(2)} visual ${r.vis.toFixed(2)}`);
          }
          // (b) visual target kena → collider paling jauh TOL_SHOOT di belakangnya (bagian terlihat tidak tembus peluru)
          if (r.vis < Infinity && onT(o, d, r.vis) && nb.every(q => q.vis < Infinity && Math.abs(q.vis - r.vis) <= 0.25)) {
            nS++;
            if ((r.col - r.vis) * r.vn > TOL_SHOOT) shoot.push(`${p.id} ${o.toArray().map(q => q.toFixed(2))} → ${d.toArray().map(q => q.toFixed(2))}: visual ${r.vis.toFixed(2)} collider ${r.col.toFixed(2)}`);
          }
        }
      }
    }
    expect(nW).toBeGreaterThan(2000);
    expect(nS).toBeGreaterThan(2000);
    expect(wall.slice(0, 8)).toEqual([]);
    expect(shoot.slice(0, 8)).toEqual([]);
  }, 120000);

  it('mobil: kolong terbuka (sinar setinggi 0.3 di antara roda tembus) & tidak ada "bibir" di atas kap / bagasi', () => {
    for (const p of SY.props.filter(q => q.kind === 'car')) {
      const F = frame(p), vis = visual(g => emitProp(g, p));
      // kolong: menyamping di x = 0 (di antara roda), y 0.3 → tembus seluruh lebar mobil (visual & collider)
      const o = F.pt(0, 0.3, -3.2), d = F.dir(0, 0, 1), r = probe(vis, o, d, 6.4);
      expect(r.vis, `${p.id} visual kolong`).toBe(Infinity);
      expect(r.col, `${p.id} collider kolong`).toBe(Infinity);
      // kap & bagasi: sinar tegak dari atas di x ±5.5 → collider = visual (dulu bidang 2.31 di atas kap 2.0…2.3)
      for (const x of [-5.5, 5.5]) {
        const q = probe(vis, F.pt(x, 6, 0), F.dir(0, -1, 0), 7);
        expect(Math.abs(q.col - q.vis), `${p.id} x ${x}: collider ${q.col.toFixed(2)} visual ${q.vis.toFixed(2)}`).toBeLessThan(0.15);
      }
    }
  });
});

// QA 2026-12-02 (MAP-15): ban mobil tanpa tutup sisi dalam → dari kolong mobil ban tembus pandang (tanah terlihat di balik ban), padahal
// collider roda (syPropHulls) prisma tertutup. (MAP-16): peti atas tumpukan PETI_BL diacak ±0.06 u & ±0.04 rad sedangkan collider = balok
// data 3.0 × 5.6 × 3.0 → sudut collider menonjol ≤ 0.15 u di udara (tepi atas & sambungan). Peti atas kini rata dengan balok (acak dibuang;
// urutan rng dipertahankan → warna/stensil peti atas tetap).
describe('Steel Yard — ban mobil dari kolong & tumpukan peti: collider = visual', () => {
  const frameOf = (p: SYProp) => {
    const S = p.s ?? 1, c = Math.cos(p.rotY), s = Math.sin(p.rotY);
    return {
      pt: (x: number, y: number, z: number) => new THREE.Vector3(p.x + (x * c + z * s) * S, y * S, p.z + (-x * s + z * c) * S),
      dir: (x: number, y: number, z: number) => new THREE.Vector3(x * c + z * s, y, -x * s + z * c).normalize(),
    };
  };
  it('sisi dalam ke-4 ban tiap mobil terlihat dari kolong tepat di muka dalam collider roda', () => {
    const W = SY_DIMS.carWheel;
    let n = 0;
    for (const p of SY.props.filter(q => q.kind === 'car')) {
      const F = frameOf(p), vis = visual(g => emitProp(g, p)), S = p.s ?? 1;
      for (const x of [W.x, -W.x]) for (const sd of [1, -1]) for (const dx of [-0.35, 0, 0.35]) for (const y of [0.3, 0.5]) {
        const o = F.pt(x + dx, y, 0), d = F.dir(0, 0, sd), r = probe(vis, o, d, 3 * S);
        if (r.own !== p.id || Math.abs(r.col - (W.z0 - 0.02) * S) > 0.2 * S) continue;   // kena muka dalam roda (bukan badan/tanah)
        n++;
        expect(Math.abs(r.vis - r.col), `${p.id} roda ${x},${sd} dx ${dx} y ${y}: visual ${r.vis.toFixed(2)} collider ${r.col.toFixed(2)}`).toBeLessThan(0.05);
      }
    }
    expect(n).toBeGreaterThan(30);
  });
  it('tumpukan peti: sisi & puncak — visual tidak > 0.07 u di belakang collider (dulu sudut peti atas acak di luar balok)', () => {
    const stacks = SY.props.filter(q => q.kind === 'crateStack');
    expect(stacks.length).toBeGreaterThanOrEqual(4);
    const bad: string[] = [];
    let n = 0;
    for (const p of stacks) {
      const F = frameOf(p), vis = visual(g => emitProp(g, p)), S = p.s ?? 1, H = 5.6, E = 1.5;
      for (const u of [-1.44, -1.2, -0.6, 0, 0.6, 1.2, 1.44]) for (const y of [0.4, 1.4, 2.75, 2.85, 4.2, 5.5, 5.58]) {
        for (const [o, d] of [[F.pt(-E - 1, y, u), F.dir(1, 0, 0)], [F.pt(E + 1, y, u), F.dir(-1, 0, 0)], [F.pt(u, y, -E - 1), F.dir(0, 0, 1)],
          [F.pt(u, y, E + 1), F.dir(0, 0, -1)], [F.pt(u, H + 1, y / H * 2 * E - E), F.dir(0, -1, 0)]] as [THREE.Vector3, THREE.Vector3][]) {
          const r = probe(vis, o, d, 2 * E + 2);
          if (Math.abs(r.col - S) > 0.02) continue;                         // hanya sinar yang kena muka balok tumpukan ini
          n++;
          if ((r.vis - r.col) * r.cn > 0.07) bad.push(`${p.id} y ${y} u ${u} arah ${d.toArray().map(q => q.toFixed(2))}: collider ${r.col.toFixed(2)} visual ${r.vis.toFixed(2)}`);
        }
      }
    }
    expect(n).toBeGreaterThan(400);
    expect(bad.slice(0, 8)).toEqual([]);
  });
});

describe('Steel Yard — garis pandang spawn dengan collider GAME (kolong mobil & lengkung roda kini terbuka)', () => {
  it('TIDAK ADA garis pandang slot spawn ↔ slot spawn musuh (kaki di kolong 0.3, kaki 1.0, jongkok, mata, kepala)', () => {
    const H = [0.3, 1.0, 3.2, 4.4, 5.0], seen: string[] = [];
    for (const [ax, , az] of SY_SPAWNS.blue.ground) for (const [bx, , bz] of SY_SPAWNS.red.ground) for (const ha of H) for (const hb of H)
      if (!physics.losBlocked(ax, ha, az, bx, hb, bz)) seen.push(`${ax},${az}@${ha} ↔ ${bx},${bz}@${hb}`);
    expect(seen).toEqual([]);
  });
});

describe('Steel Yard — daun pintu kontainer terbuka setinggi daun visual', () => {
  it('collider daun 0.42 … H − 0.62 (= visual): kolong & atas daun tembus, tengah padat', () => {
    const D = SY_DIMS.container;
    let n = 0;
    for (const k of SY.containers.filter(c => c.doorsOpen)) {
      const vis = visual(g => emitContainer(g, k));
      for (const b of SY_BOXES.filter(q => q.id.startsWith(k.id + ':door'))) {
        expect(b.min[1], b.id).toBeCloseTo(D.leaf[0], 6);
        expect(b.max[1], b.id).toBeCloseTo(D.h - D.leaf[1], 6);
        const cx = (b.min[0] + b.max[0]) / 2, cz = (b.min[2] + b.max[2]) / 2, r = b.rotY ?? 0;
        const thinX = b.max[0] - b.min[0] < b.max[2] - b.min[2];
        const nx = thinX ? Math.cos(r) : Math.sin(r), nz = thinX ? -Math.sin(r) : Math.cos(r);   // normal daun (sumbu tipis)
        const d = new THREE.Vector3(-nx, 0, -nz);
        for (const [y, solid] of [[0.2, false], [3.6, true], [D.h - 0.3, false]] as const) {
          const o = new THREE.Vector3(cx + nx * 0.6, y, cz + nz * 0.6), q = probe(vis, o, d, 1.2);
          expect(q.col < 1.2, `${b.id} collider y ${y}`).toBe(solid);
          expect(q.vis < 1.2, `${b.id} visual y ${y}`).toBe(solid);
          n++;
        }
      }
    }
    expect(n).toBeGreaterThanOrEqual(24);
  });
});

// QA 2026-12-02 (MAPGERAK-05): edge Lorong Kontainer → Bangkai Mobil (4 cermin) melintas celah sempit antara sudut palet PALET_HM & hull
// buritan MOBIL → bot terjepit ±1.5 s lalu melompat. Kini palet digeser 1 u ke timur (celah hilang) & jalur lewat node antara
// {H}_AISLES_{X}; test ini juga menjaga semua edge lain (garis lurus node → node = setir bot).
describe('Steel Yard — nav: tiap edge ditempuh lurus tanpa lompat (kapsul pemain asli, collider game)', () => {
  it('semua edge walk/door dua arah, jalan & sprint: sampai ≤ panjang / kecepatan jalan + 1.5 s', () => {
    const nav = new NavGraph(SY_NAV), tempo0 = moveFeel.tempo, bad: string[] = [];
    moveFeel.tempo = mapTempo('steelyard');
    const c = new PlayerController(992, 0, 1, 0);
    c.quiet = true;
    try {
      for (const e of nav.edges) {
        if (e.kind !== 'walk' && e.kind !== 'door') continue;
        for (const [A, B] of [[nav.nodes[e.a], nav.nodes[e.b]], [nav.nodes[e.b], nav.nodes[e.a]]]) for (const sprint of [false, true]) {
          const len = Math.hypot(B.x - A.x, B.z - A.z), t = walkLine(c, A.x, A.y, A.z, B.x, B.z, len / (6 * moveFeel.tempo) + 1.5, sprint);
          if (t < 0) bad.push(`${A.id} → ${B.id}${sprint ? ' (sprint)' : ''} berhenti di (${c.pos.x.toFixed(2)}, ${c.pos.y.toFixed(2)}, ${c.pos.z.toFixed(2)})`);
        }
      }
    } finally { c.dispose(); moveFeel.tempo = tempo0; }
    expect(bad).toEqual([]);
  }, 60000);
});
