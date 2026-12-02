// tests/lonceng.test.ts — denah, tangga, sungai beku & jembatan, nav & garis pandang Lembah Lonceng (desa bersalju malam Natal, map
// Bomb Mission ke-3). Collider = LC_BOXES + ramp convexHull + hull (atap, pohon, komidi putar, ...) + bola manusia salju + pembatas di
// atas kereta & tebing batas persis seperti di game (loncengColliders → Rapier); garis pandang & edge memakai raycast Rapier; gerak
// pemain di batas map memakai PlayerController + KCC asli.
import { beforeAll, describe, expect, it } from 'vitest';
import { setCurrentMap } from '../src/world/maps/registry';
import { physics } from '../src/physics/Physics';
import { QUERY, moveQuery } from '../src/physics/groups';
import { PlayerController, type MoveIntent } from '../src/entities/PlayerController';
import { moveFeel, mapTempo } from '../src/entities/moveFeel';
import { CFG } from '../src/config/gameConfig';
import { NavGraph } from '../src/world/NavGraph';
import { distToBoxXZ, stairFrame, stairHeightAt, type Box } from '../src/world/MapData';
import {
  FOUNTAIN_SEG, LC_BARRIERS, LC_BOUNDS, LC_BOXES, LC_ENV_PROBE, LC_HULLS, LC_LEVELS, LC_MENU_CAM, LC_PRACTICE, LC_SITES, LC_SNOWMEN, LC_SPAWNS, LC_STAIRS,
  SNOWMAN_BALLS, LC_HORSE_PARTS, lcBalusParts, lcCathRoofParts, lcColShape, lcRockFaces, lcSurfaceAt, lcZoneName,
} from '../src/world/maps/lonceng/layout';
import { LC_LANES, LC_NAV } from '../src/world/maps/lonceng/nav';
import { latheHulls, loncengColliders } from '../src/world/maps/lonceng/colliders';
import { removeColliders } from '../src/world/maps/shared';
import { XCFG } from '../src/config/extraConfig';

const LEVELS = [...LC_LEVELS];
/** Penghalang badan karakter di lantai `lvl` (pita 0.6–4.9 di atas lantai), tanpa lantai/pelat di bawahnya. */
const bodyAt = (lvl: number) => LC_BOXES.filter(b => b.min[1] < lvl + 4.9 && b.max[1] > lvl + 0.6 && !(b.max[1] <= lvl + 0.05));
const BODY: Record<number, Box[]> = Object.fromEntries(LEVELS.map(l => [l, bodyAt(l)]));
const nearestLvl = (y: number) => LEVELS.reduce((p, l) => (Math.abs(l - y) < Math.abs(p - y) ? l : p), 0);
const clearance = (x: number, z: number, lvl: number) => {
  let m = Infinity, who = '';
  for (const b of BODY[nearestLvl(lvl)]) { const d = distToBoxXZ(b, x, z); if (d < m) { m = d; who = b.id; } }
  return { m, who };
};
function segBoxDist(ax: number, az: number, bx: number, bz: number, b: Box): number {
  let best = Infinity;
  for (let i = 0; i <= 64; i++) { const t = i / 64; best = Math.min(best, distToBoxXZ(b, ax + (bx - ax) * t, az + (bz - az) * t)); }
  return best;
}
const r2 = (v: number) => Math.round(v * 100) / 100;
/** Jarak raycast tegak ke bawah dari (x, y, z) (null bila tidak kena dalam `max`). */
const down = (x: number, y: number, z: number, max: number): number | null => {
  const d = physics.raycast({ x, y, z }, { x: 0, y: -1, z: 0 }, max);
  return d < 0 ? null : d;
};
const topAt = (x: number, z: number, from = 20) => { const d = down(x, from, z, from + 6); return d === null ? -99 : r2(from - d); };
const BLUE = LC_SPAWNS.blue.ground, RED = LC_SPAWNS.red.ground;
const SPAWN_ZONE = { blue: 'Pondok Kayu', red: 'Stasiun' } as const;
const floorBelow = (y: number) => LEVELS.filter(l => l <= y + 1e-6).pop() ?? -3;

let cols: ReturnType<typeof loncengColliders>;
beforeAll(async () => {
  await physics.init();
  setCurrentMap('lonceng');
  moveFeel.tempo = mapTempo('lonceng');
  cols = loncengColliders();
  physics.world.step();
});

describe('Lembah Lonceng — balok & tinggi cover', () => {
  it('balok valid: min < max, id unik, di dalam batas tebing (±64 × ±84)', () => {
    const ids = new Set<string>();
    for (const b of LC_BOXES) {
      for (let i = 0; i < 3; i++) expect(b.min[i], b.id).toBeLessThan(b.max[i]);
      expect(ids.has(b.id), b.id).toBe(false); ids.add(b.id);
      expect(b.min[0]).toBeGreaterThanOrEqual(-64); expect(b.max[0]).toBeLessThanOrEqual(64);
      expect(b.min[2]).toBeGreaterThanOrEqual(-84); expect(b.max[2]).toBeLessThanOrEqual(84);
    }
  });
  it('tidak ada dua balok yang tumpang-tindih (volume > 0.01 u³) — tidak ada z-fighting', () => {
    const bad: string[] = [];
    for (let i = 0; i < LC_BOXES.length; i++) for (let k = i + 1; k < LC_BOXES.length; k++) {
      const a = LC_BOXES[i], b = LC_BOXES[k];
      const o = [0, 1, 2].map(j => Math.min(a.max[j], b.max[j]) - Math.max(a.min[j], b.min[j]));
      if (o.every(v => v > 0.01)) bad.push(`${a.id} ∩ ${b.id}`);
    }
    expect(bad).toEqual([]);
  });
  it('tinggi pelindung relatif lantainya (sungai −3, tanah 0, panggung 1.5, geladak 3) menghindari pita GDD §4.4 (2.95–3.75 & 4.25–5.05)', () => {
    const bad: string[] = [];
    const band = (h: number) => (h > 2.95 && h < 3.75) || (h > 4.25 && h < 5.05);
    for (const b of LC_BOXES.filter(q => q.cat === 'cover' || q.cat === 'rail')) {
      const h = b.max[1] - floorBelow(b.min[1]);
      if (band(h)) bad.push(`${b.id} ${r2(h)}`);
    }
    for (const hl of LC_HULLS.filter(q => q.cover)) {        // gundukan salju, kuda komidi putar, kolam air mancur
      let y0 = Infinity, y1 = -Infinity;
      for (let i = 1; i < hl.pts.length; i += 3) { y0 = Math.min(y0, hl.pts[i]); y1 = Math.max(y1, hl.pts[i]); }
      const h = y1 - floorBelow(y0 + 0.01);
      if (band(h)) bad.push(`${hl.id} ${r2(h)}`);
    }
    // manusia salju: 3 bola, puncak ≥ 5.6
    for (const [id] of LC_SNOWMEN) { const [y, r] = SNOWMAN_BALLS[2]; expect(y + r, id).toBeGreaterThanOrEqual(5.6); }
    expect(bad).toEqual([]);
  });
  it('tepi parit sungai + langkan = 4.0 di atas es (di luar kedua pita); isi sungai 5.6 di atas es', () => {
    const bal = LC_BOXES.filter(b => b.style === 'l_balus');
    expect(bal.length).toBeGreaterThan(8);
    for (const b of bal) { expect(b.min[1], b.id).toBe(0); expect(b.max[1] - LC_LEVELS[0], b.id).toBe(4); }
    for (const b of LC_BOXES.filter(q => q.min[1] === -3 && q.cat === 'cover')) expect(r2(b.max[1] + 3), b.id).toBe(5.6);
  });
  it('ukuran = Candi Arunika: area main 120 × 160 u (±43 × 58 m)', () => {
    expect(LC_BOUNDS.x[1] - LC_BOUNDS.x[0]).toBe(120);
    expect(LC_BOUNDS.z[1] - LC_BOUNDS.z[0]).toBe(160);
  });
});

describe('Lembah Lonceng — sungai beku, jembatan & tangga', () => {
  it('15 ramp: jembatan 0 → 3 dalam 9 u (18.4°), tangga sungai −3 → 0 (18.4°), altar & panggung 1.5 (≤ 26.6°)', () => {
    const deg = (id: string) => {
      const f = stairFrame(LC_STAIRS.find(s => s.id === id)!);
      return Math.atan2(f.y1 - f.y0, Math.abs(f.top - f.foot)) * 180 / Math.PI;
    };
    expect(LC_STAIRS.length).toBe(15);
    expect(deg('BR_C_RN')).toBeCloseTo(18.4, 1);
    expect(deg('RS_NW')).toBeCloseTo(18.4, 1);
    expect(deg('CAT_STEP')).toBeCloseTo(26.6, 1);
    for (const s of LC_STAIRS) expect(deg(s.id), s.id).toBeLessThanOrEqual(26.6);
  });
  it('raycast turun di tengah tiap tangga mengenai ramp setinggi permukaan', () => {
    for (const s of LC_STAIRS) {
      const f = stairFrame(s), x = (f.x[0] + f.x[1]) / 2, z = (f.z[0] + f.z[1]) / 2, want = stairHeightAt(f, x, z);
      const hit = down(x, want + 3, z, 6);
      expect(hit, s.id).not.toBeNull();
      expect(Math.abs(want + 3 - hit! - want), s.id).toBeLessThan(0.05);
    }
  });
  it('es sungai di Y −3, tanah di Y 0, geladak jembatan Y 3 dengan kolong ≥ 5.5 di atas es (jalur sungai menerus)', () => {
    expect(topAt(-24, 10, 2)).toBe(-3);                     // es sungai (di bawah geladak tidak)
    expect(topAt(-9, 27)).toBe(0);                          // pasar
    for (const x of [-50, 0, 48]) {
      expect(topAt(x, 7, 8), `geladak ${x}`).toBe(3);
      const under = down(x, 2.4, 6.5, 6);                   // tepat di bawah geladak ke es
      expect(under === null ? -99 : r2(2.4 - under), `kolong ${x}`).toBe(-3);
      expect(physics.losBlocked(x, -3 + 0.5, 6.5, x, -3 + 5.4, 6.5), `kolong bebas ${x}`).toBe(false);
    }
  });
  it('sungai hanya dimasuki lewat tangga berbordes / lompat turun: tebing parit 3 u > puncak lompat 1.383 + langkah 0.6', () => {
    expect(r2(0 - LC_LEVELS[0])).toBe(3);
    expect(3).toBeGreaterThan(1.383 + 0.6);
    for (const id of ['LND_NW', 'LND_SE', 'LND_SW', 'LND_NE']) { const b = LC_BOXES.find(q => q.id === id)!; expect(b.max[1]).toBe(0); expect(b.min[1]).toBe(-3); }
  });
  it('pembatas di atas kereta & di atas SEMUA tebing batas: grup BARRIER (peluru & garis pandang tembus, granat tertahan)', () => {
    expect(LC_BARRIERS.length).toBe(6);
    expect(physics.losBlocked(0, 12, 70, 0, 12, 83)).toBe(false);
    // peluru & garis pandang melewati pembatas di atas tebing Barat/Timur/Selatan & blok sudut (langit tetap terlihat, tembakan ke luar)
    for (const [ax, ay, az, bx, by, bz] of [[-50, 20, 0, -70, 25, 0], [50, 20, 10, 70, 26, 10], [0, 20, -70, 0, 26, -92], [-30, 18, -60, -52, 30, -78],
      [45, 16, -60, 52, 30, -78]]) {
      expect(physics.losBlocked(ax, ay, az, bx, by, bz), `${ax},${az}`).toBe(false);
      expect(physics.raycast({ x: ax, y: ay, z: az }, { x: bx - ax, y: by - ay, z: bz - az }, 1, QUERY.BULLET_STATIC), `peluru ${ax},${az}`).toBeLessThan(0);
    }
  });
  it('batas map tertutup sampai Y 40 untuk gerak: sinar kapsul (moveQuery) dari dalam map ke luar tertahan di semua sisi & ketinggian', () => {
    // QA 2026-12-02: puncak tebing batas (OUT_W/E/S 14, BLK_SW/SE 12) tanpa pembatas → pemain yang terpanjat (bug status menapak) berjalan
    // di atas balok tebing lalu jatuh ke luar map. Kini dinding tak terlihat menerus dari tanah sampai Y 40 di keempat sisi.
    const Q = moveQuery('blue'), bad: string[] = [];
    const probe = (x: number, y: number, z: number, dx: number, dz: number, what: string) => {
      const t = physics.raycast({ x, y, z }, { x: dx, y: 0, z: dz }, 4, Q);
      if (t < 0) bad.push(`${what} ${x},${y},${z}`);
    };
    for (let y = 0.5; y < 40; y += 1.5) {
      for (let z = -63; z < 80; z += 3) { probe(-58.5, y, z, -1, 0, 'Barat'); probe(58.5, y, z, 1, 0, 'Timur'); }
      for (let z = -79; z < -64; z += 3) {                                      // blok sudut (muka ke area main) & di atasnya tebing W/E
        probe(-38.5, y, z, -1, 0, 'BLK_SW'); probe(38.5, y, z, 1, 0, 'BLK_SE');
        if (y > 12.2) { probe(-58.5, y, z, -1, 0, 'Barat/BLK_SW'); probe(58.5, y, z, 1, 0, 'Timur/BLK_SE'); }
      }
      for (let x = -39; x < 40; x += 3) probe(x, y, -78.5, 0, -1, 'Selatan');
      for (let x = -59; x < -40; x += 3) {
        probe(x, y, -62.5, 0, -1, 'BLK_SW'); probe(-x, y, -62.5, 0, -1, 'BLK_SE');
        if (y > 12.2) { probe(x, y, -78.5, 0, -1, 'Selatan/BLK_SW'); probe(-x, y, -78.5, 0, -1, 'Selatan/BLK_SE'); }
      }
      if (y > 9.7) for (let x = -59; x < 60; x += 3) probe(x, y, 73.5, 0, 1, 'Utara');   // di bawah 9.6: kereta & tanggul (STATIC)
    }
    expect(bad.slice(0, 10)).toEqual([]);
  });
  it('pemain (PlayerController + KCC asli) di atas puncak tebing — lari, lompat, terus menekan ke luar 4 s — tetap di dalam map', () => {
    const DT = CFG.world.fixedStep, bad: string[] = [];
    // [x, y, z, yaw] — yaw 0 = −Z, π/2 = −X, −π/2 = +X, π = +Z (forward = (−sin yaw, −cos yaw))
    const cases: [number, number, number, number][] = [
      [-58.5, 15, 0, Math.PI / 2], [-58.5, 15, 40, Math.PI / 2], [58.5, 15, -20, -Math.PI / 2], [58.5, 15, 30, -Math.PI / 2],
      [0, 15, -78.5, 0], [30, 15, -78.5, 0], [-50, 12.6, -62.5, 0], [50, 12.6, -62.5, 0], [-38.5, 12.6, -72, Math.PI / 2],
      [38.5, 12.6, -72, -Math.PI / 2], [-30, 11, 74, Math.PI], [20, 11, 74, Math.PI],
      // sudah berdiri di puncak balok tebing (keadaan yang dicapai lewat bug) → tidak boleh menuju ke luar batas balok
      [-52, 12.3, -72, 0], [50, 12.3, -76, -Math.PI / 2],
    ];
    const mi: MoveIntent = { ix: 0, iz: 1, yaw: 0, jump: false, sprint: true, crouch: false, ads: false, cooking: false, wantFire: false, speedMult: 1 };
    for (const [x, y, z, yaw] of cases) {
      const c = new PlayerController(997, x, y, z);
      c.teleport(x, y, z);
      mi.yaw = yaw;
      for (let i = 0; i < 240; i++) {
        mi.jump = i % 20 === 0;
        c.fixedUpdate(DT, mi, false);
        physics.world.step();
        const p = c.pos;
        // batas + pahatan tebing (≤ 1.2 u ke dalam balok) − jari-jari kapsul
        if (p.x < -61.5 || p.x > 61.5 || p.z < -81.5 || p.z > 80.2 || p.y < -5) {
          bad.push(`${x},${y},${z} → ${p.x.toFixed(2)},${p.y.toFixed(2)},${p.z.toFixed(2)}`);
          break;
        }
      }
      c.dispose();
      physics.world.step();
    }
    expect(bad).toEqual([]);
  }, 30000);   // berat (simulasi ribuan tick); di bawah beban CPU lain > 5 s bawaan vitest
});

describe('Lembah Lonceng — spawn & zona bom', () => {
  it('5 slot per kelompok: Merah di peron stasiun Utara, Biru di Pondok Kayu Selatan, ≥ 1.2 u dari penghalang, spasi ≥ 4', () => {
    for (const [slots, zone] of [[RED, 'Stasiun'], [BLUE, 'Pondok Kayu']] as const) {
      expect(slots.length).toBe(5);
      for (const [x, y, z] of slots) {
        expect(lcZoneName(x, y, z)).toBe(zone);
        expect(clearance(x, z, 0).m, `${x},${z} ← ${clearance(x, z, 0).who}`).toBeGreaterThanOrEqual(1.2);
        expect(topAt(x, z, 6)).toBe(0);
      }
      for (let i = 0; i < slots.length; i++) for (let k = i + 1; k < slots.length; k++)
        expect(Math.hypot(slots[i][0] - slots[k][0], slots[i][2] - slots[k][2])).toBeGreaterThanOrEqual(4);
    }
  });
  it('zona A (katedral, dalam ruang) & B (panggung bengkel 1.5) di pijakan, titik tanam bot bebas penghalang & di dalam zona', () => {
    expect(LC_SITES.map(s => s.id)).toEqual(['A', 'B']);
    for (const s of LC_SITES) {
      const [x, y, z] = s.botPlant;
      expect(x).toBeGreaterThan(s.min[0]); expect(x).toBeLessThan(s.max[0]);
      expect(z).toBeGreaterThan(s.min[2]); expect(z).toBeLessThan(s.max[2]);
      expect(y).toBeGreaterThanOrEqual(s.min[1]);
      expect(clearance(x, z, y).m, s.id).toBeGreaterThanOrEqual(1.2);
      const d = down(x, y + 3, z, 6);
      expect(r2(y + 3 - d!), s.id).toBe(y);
    }
    expect(topAt(-49, -49.5, 30)).toBeGreaterThan(14);      // zona A beratap (atap katedral)
  });
  it('jarak tempuh: penyerang (Utara) jauh lebih lama ke zona daripada bertahan (Selatan) — sekelas Candi Arunika', () => {
    const nav = new NavGraph(LC_NAV), path: number[] = [];
    const len = (a: string, b: string) => {
      expect(nav.findPath(nav.id(a), nav.id(b), false, path)).toBe(true);
      let L = 0;
      for (let i = 1; i < path.length; i++) L += Math.hypot(nav.nodes[path[i]].x - nav.nodes[path[i - 1]].x, nav.nodes[path[i]].z - nav.nodes[path[i - 1]].z);
      return L;
    };
    const attA = len('RS_C', 'CA_SITE'), attB = len('RS_C', 'B_W_TOP'), defA = len('BS_C', 'CA_SITE'), defB = len('BS_C', 'B_W_TOP');
    for (const v of [attA, attB]) { expect(v).toBeGreaterThan(150); expect(v).toBeLessThan(215); }
    for (const v of [defA, defB]) { expect(v).toBeGreaterThan(50); expect(v).toBeLessThan(100); }
    for (const [a, d] of [[attA, defA], [attB, defB]]) expect(a / d).toBeGreaterThan(2);
  });
});

describe('Lembah Lonceng — navigasi', () => {
  const nav = new NavGraph(LC_NAV);
  it('semua node di ruang bebas (≥ 0.9 u dari penghalang lantainya) & di dalam batas; lantai node = pijakan sebenarnya', () => {
    const bad: string[] = [];
    for (const n of nav.nodes) {
      const c = clearance(n.x, n.z, n.level);
      if (c.m < 0.9) bad.push(`${n.id} ${r2(c.m)} ← ${c.who}`);
      const d = down(n.x, n.level + 3, n.z, 6);
      if (d === null || Math.abs(n.level + 3 - d - n.level) > 0.05) bad.push(`${n.id} pijakan ${d === null ? '—' : r2(n.level + 3 - d)}`);
      expect(n.x).toBeGreaterThan(LC_BOUNDS.x[0]); expect(n.x).toBeLessThan(LC_BOUNDS.x[1]);
      expect(n.z).toBeGreaterThan(LC_BOUNDS.z[0]); expect(n.z).toBeLessThan(LC_BOUNDS.z[1]);
    }
    expect(bad).toEqual([]);
  });
  it('edge datar bebas selebar kapsul (sapuan 2D ≥ 0.85 u, pintu ≥ 0.7) & raycast Rapier lutut/dada/kepala bebas', () => {
    const bad: string[] = [];
    for (const e of nav.edges) {
      const A = nav.nodes[e.a], B = nav.nodes[e.b];
      if (e.kind === 'stair') continue;            // ramp: dicek NavGraph.validate (dada 2.5) & uji jalur
      for (const b of BODY[nearestLvl(A.level)]) {
        const d = segBoxDist(A.x, A.z, B.x, B.z, b);
        if (d < (e.kind === 'door' ? 0.7 : 0.85)) bad.push(`${A.id}↔${B.id} ${r2(d)} ← ${b.id}`);
      }
      for (const h of [1.0, 2.5, 4.4]) if (physics.losBlocked(A.x, A.y + h, A.z, B.x, B.y + h, B.z)) bad.push(`${A.id}↔${B.id} ray ${h}`);
    }
    expect(bad).toEqual([]);
  });
  it('NavGraph.validate tanpa peringatan; graf terhubung dua arah', () => {
    expect(nav.validate((ax, ay, az, bx, by, bz) => physics.losBlocked(ax, ay, az, bx, by, bz))).toEqual([]);
    const path: number[] = [];
    for (let i = 0; i < nav.nodes.length; i++) {
      expect(nav.findPath(0, i, false, path), nav.nodes[i].id).toBe(true);
      expect(nav.findPath(i, 0, false, path), nav.nodes[i].id).toBe(true);
    }
  });
  it('nearest memilih node di lantai yang sama (es −3 di bawah geladak 3, panggung 1.5, tanah)', () => {
    expect(nav.nodes[nav.nearest(0, -3, 7)].level).toBe(-3);
    expect(nav.nodes[nav.nearest(0, 3, 10)].level).toBe(3);
    expect(nav.nodes[nav.nearest(42, 1.5, -46)].level).toBe(1.5);
    expect(nav.nodes[nav.nearest(-49, 1.5, -55)].level).toBe(1.5);
    expect(nav.nodes[nav.nearest(0, 0, -16)].level).toBe(0);
  });
  it('jalur bot: 4 lane berbobot, rute = node yang ada & tersambung, berakhir di setengah lawan', () => {
    expect(LC_LANES.map(l => l.id).sort()).toEqual(['east', 'mid', 'river', 'west']);
    expect(LC_LANES.reduce((s, l) => s + l.weight, 0)).toBeCloseTo(1, 6);
    expect(Object.keys(XCFG.bots.lanesLonceng).sort()).toEqual(['east', 'mid', 'river', 'west']);
    const path: number[] = [];
    for (const l of LC_LANES) for (const own of ['S', 'N'] as const) for (let k = 0; k < 6; k++) {
      const r = l.route(own);
      for (let i = 1; i < r.length; i++) expect(nav.findPath(nav.id(r[i - 1]), nav.id(r[i]), false, path), `${l.id} ${r[i - 1]}→${r[i]}`).toBe(true);
      const last = nav.nodes[nav.id(r[r.length - 1])];
      expect(last.side, `${l.id} ${own}`).not.toBe(own);
      expect(last.side, `${l.id} ${own}`).not.toBe('C');
    }
  });
});

describe('Lembah Lonceng — garis pandang', () => {
  const nav = new NavGraph(LC_NAV);
  it('TIDAK ADA node nav di luar ruang spawn yang melihat slot spawn (mata berdiri → dada & kepala)', () => {
    const bad: string[] = [];
    for (const [slots, zone] of [[BLUE, 'Pondok Kayu'], [RED, 'Stasiun']] as const) {
      for (const [x, y, z] of slots) for (const n of nav.nodes) {
        if (lcZoneName(n.x, n.y, n.z) === zone) continue;
        for (const h of [2.5, 4.4]) if (!physics.losBlocked(n.x, n.y + 4.4, n.z, x, y + h, z)) { bad.push(`${zone} ${x},${z} ← ${n.id}`); break; }
      }
    }
    expect(bad).toEqual([]);
  });
  it('grid pijakan 2 u di luar ruang spawn (termasuk sungai, geladak jembatan, panggung) tidak melihat slot mana pun', () => {
    const bad: string[] = [];
    for (let x = LC_BOUNDS.x[0] + 1; x < LC_BOUNDS.x[1]; x += 2) for (let z = LC_BOUNDS.z[0] + 1; z < LC_BOUNDS.z[1]; z += 2) {
      const y = topAt(x, z, 20);
      if (y > 3.05 || y < -3.1) continue;                     // atap / menara / pohon (tak terjangkau)
      if (clearance(x, z, y).m < 0.8) continue;
      for (const [slots, team] of [[BLUE, 'blue'], [RED, 'red']] as const) {
        if (lcZoneName(x, y, z) === SPAWN_ZONE[team]) continue;
        for (const [sx, sy, sz] of slots) for (const h of [2.5, 4.4])
          if (!physics.losBlocked(x, y + 4.4, z, sx, sy + h, sz)) bad.push(`${team} ${sx},${sz} ← ${x},${r2(y)},${z}`);
      }
    }
    expect(bad).toEqual([]);
  });
  it('pohon Natal raksasa memotong garis pandang Jembatan Lonceng ↔ mulut Jalan Lilin', () => {
    for (const x of [-4, 0, 4]) expect(physics.losBlocked(x, 7.4, 8, x, 4.4, -34)).toBe(true);
  });
  it('sungai: tiap pita Z punya penghalang setinggi mata (pilar jembatan / tongkang / lempeng es) → tidak ada garis sepanjang sungai', () => {
    for (let z = 4.6; z < 15.6; z += 0.5) expect(physics.losBlocked(-56, -3 + 4.4, z, 56, -3 + 4.4, z), `z ${z}`).toBe(true);
  });
});

describe('Lembah Lonceng — area, permukaan, latihan', () => {
  it('nama area & permukaan contoh', () => {
    expect(lcZoneName(-50, 0, 40)).toBe('Hutan Pinus');
    expect(lcZoneName(48, 0, 36)).toBe('Gelanggang Es');
    expect(lcZoneName(0, 0, 30)).toBe('Pasar Natal');
    expect(lcZoneName(0, 0, 50)).toBe('Alun-alun Stasiun');
    expect(lcZoneName(0, -3, 10)).toBe('Sungai Beku');
    expect(lcZoneName(0, 3, 10)).toBe('Jembatan Lonceng');
    expect(lcZoneName(-50, 3, 10)).toBe('Jembatan Batu');
    expect(lcZoneName(48, 3, 10)).toBe('Jembatan Kayu');
    expect(lcZoneName(0, 0, -16)).toBe('Alun-alun Natal');
    expect(lcZoneName(-49, 0, -49)).toBe('Katedral (A)');
    expect(lcZoneName(42, 1.5, -46)).toBe('Bengkel Sinterklas (B)');
    expect(lcZoneName(0, 0, -40)).toBe('Jalan Lilin');
    expect(lcZoneName(-12, 0, -47)).toBe('Gang Roti Jahe');
    expect(lcZoneName(-26, 0, -40)).toBe('A-Pendek');
    expect(lcSurfaceAt(-12, 0, 30)).toBe('snow');             // jalan batu bersalju pasar
    expect(lcSurfaceAt(0, 0, 64)).toBe('tile');               // peron di bawah kanopi
    expect(lcSurfaceAt(-50, 0, 40)).toBe('snow');              // salju hutan pinus
    expect(lcSurfaceAt(-24, -3, 10)).toBe('glass');            // es sungai
    expect(lcSurfaceAt(49, 0, 38)).toBe('glass');              // es gelanggang
    expect(lcSurfaceAt(-49, 0, -49)).toBe('carpet');           // karpet lorong tengah katedral
    expect(lcSurfaceAt(-55, 0, -45)).toBe('tile');             // lantai batu katedral
    expect(lcSurfaceAt(48, 3, 10)).toBe('wood');               // geladak jembatan kayu
    expect(lcSurfaceAt(0, 3, 12)).toBe('snow');                // geladak batu bersalju
    expect(lcSurfaceAt(42, 1.5, -46)).toBe('wood');            // panggung bengkel
    expect(lcSurfaceAt(0, 2, 75)).toBe('metal');               // badan kereta
  });
  it('12 dummy latihan di titik bebas (pijakan benar); kamera menu & probe di udara', () => {
    expect(LC_PRACTICE.length).toBe(12);
    for (const [x, y, z, moving] of LC_PRACTICE) {
      expect(clearance(x, z, y).m, `${x},${y},${z}`).toBeGreaterThanOrEqual(0.9);
      if (moving) for (const dx of [-XCFG.practice.moverRange, XCFG.practice.moverRange])
        expect(clearance(x + dx, z, y).m, `gerak ${x + dx},${z}`).toBeGreaterThanOrEqual(0.9);
      const d = down(x, y + 3, z, 6);
      expect(r2(y + 3 - d!), `${x},${y},${z}`).toBe(y);
    }
    for (const p of [LC_ENV_PROBE, LC_MENU_CAM.look]) expect(physics.losBlocked(p[0], p[1], p[2], p[0] + 0.1, p[1] + 0.1, p[2] + 0.1)).toBe(false);
  });
  it('collider dilepas tuntas', () => {
    const n = physics.world.colliders.len();
    const extra = loncengColliders();
    expect(physics.world.colliders.len()).toBe(n + extra.length);
    removeColliders(extra);
    expect(physics.world.colliders.len()).toBe(n);
    // langkan sungai: balok utuh BARRIER (menggantikan kotak STATIC-nya) + alas / pegangan / tiang + hull baluster (lcBalusParts)
    const balus = LC_BOXES.reduce((n, b) => {
      if (b.style === 'l_balus') { const P = lcBalusParts(b); return n + P.boxes.length + P.posts.length; }
      const s = lcColShape(b);   // properti berbentuk: balok utuh BARRIER + bagian
      return n + (s ? s.boxes.length + s.hulls.length : 0);
    }, 0);
    // tebing batas: balok utuh BARRIER + inti STATIC (+1 per balok) + muka batu trimesh; atap katedral: hull CAT_ROOF → baji, pelana, kuda-kuda
    const rocks = new Set(lcRockFaces().map(f => f.id)).size + lcRockFaces().length;
    const cath = lcCathRoofParts(), cathN = cath.hulls.length + cath.boxes.length + cath.beams.length - 1;
    // profil putar tidak cembung (lonceng, semburan air mancur): satu hull per pasang cincin
    const bells = LC_HULLS.filter(h => h.style === 'l_bell' || h.id === 'FTN_STATUE')
      .reduce((n, h) => n + latheHulls(h.pts, h.style === 'l_bell' ? 16 : FOUNTAIN_SEG).length - 1, 0);
    const horses = LC_HULLS.filter(h => h.id.startsWith('CAR_HORSE_')).length * LC_HORSE_PARTS.length;
    expect(cols.length).toBe(LC_BOXES.length + LC_STAIRS.length + LC_HULLS.length + LC_SNOWMEN.length * SNOWMAN_BALLS.length + LC_BARRIERS.length + balus
      + rocks + cathN + bells + horses);
  });
});
