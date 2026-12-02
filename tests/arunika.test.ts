// tests/arunika.test.ts — denah, tangga, nav & garis pandang Candi Arunika (kompleks candi luar ruang, map Bomb Mission ke-2).
// Collider = AR_BOXES + ramp convexHull + pembatas sungai persis seperti di game (arunikaColliders → Rapier); garis pandang & edge
// memakai raycast Rapier.
import { beforeAll, describe, expect, it } from 'vitest';
import { RAPIER, physics } from '../src/physics/Physics';
import { NavGraph } from '../src/world/NavGraph';
import { distToBoxXZ, stairFrame, stairHeightAt, type Box } from '../src/world/MapData';
import {
  AR_BARRIERS, AR_BOUNDS, AR_BOXES, AR_ENV_PROBE, AR_HULLS, AR_MENU_CAM, AR_PRACTICE, AR_SITES, AR_SPAWNS, AR_STAIRS, AR_WATER, arSurfaceAt,
  AR_ROCK_CORE, arColShape, arRockFaces, arZoneName, treeTrunk,
} from '../src/world/maps/arunika/layout';
import { emitArchitecture } from '../src/world/maps/arunika/visual/emit';
import { emitCliffs, emitGround } from '../src/world/maps/arunika/visual/nature';
import * as THREE from 'three';
import { Geo } from '../src/world/maps/steelyard/visual/geo';
import { emitTrees } from '../src/world/maps/arunika/visual/nature';
import { QUERY } from '../src/physics/groups';
import { AR_LANES, AR_NAV } from '../src/world/maps/arunika/nav';
import { arRockCore, arunikaColliders } from '../src/world/maps/arunika/colliders';
import { removeColliders } from '../src/world/maps/shared';
import { XCFG } from '../src/config/extraConfig';
import { PlayerController, type MoveIntent } from '../src/entities/PlayerController';
import { zFights, zfText } from './geoCheck';

const LEVELS = [0, 1.5, 3];
/** Penghalang badan karakter di lantai `lvl` (pita 0.6–4.9 di atas lantai), tanpa lantai/pelat di bawahnya. */
const bodyAt = (lvl: number) => AR_BOXES.filter(b => b.min[1] < lvl + 4.9 && b.max[1] > lvl + 0.6 && !(b.max[1] <= lvl + 0.05));
const BODY: Record<number, Box[]> = Object.fromEntries(LEVELS.map(l => [l, bodyAt(l)]));
const clearance = (x: number, z: number, lvl: number) => {
  let m = Infinity, who = '';
  for (const b of BODY[lvl]) { const d = distToBoxXZ(b, x, z); if (d < m) { m = d; who = b.id; } }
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
const BLUE = AR_SPAWNS.blue.ground, RED = AR_SPAWNS.red.ground;
const SPAWN_ZONE = { blue: 'Wihara', red: 'Dermaga' } as const;

let cols: ReturnType<typeof arunikaColliders>;
beforeAll(async () => {
  await physics.init();
  cols = arunikaColliders();
  physics.world.step();
});

describe('Candi Arunika — balok & tinggi cover', () => {
  it('balok valid: min < max, id unik, di dalam batas tebing (±64 × ±84)', () => {
    const ids = new Set<string>();
    for (const b of AR_BOXES) {
      for (let i = 0; i < 3; i++) expect(b.min[i], b.id).toBeLessThan(b.max[i]);
      expect(ids.has(b.id), b.id).toBe(false); ids.add(b.id);
      expect(b.min[0]).toBeGreaterThanOrEqual(-64); expect(b.max[0]).toBeLessThanOrEqual(64);
      expect(b.min[2]).toBeGreaterThanOrEqual(-84); expect(b.max[2]).toBeLessThanOrEqual(84);
    }
  });
  it('tidak ada dua balok yang tumpang-tindih (volume > 0.01 u³) — tidak ada z-fighting', () => {
    const bad: string[] = [];
    for (let i = 0; i < AR_BOXES.length; i++) for (let k = i + 1; k < AR_BOXES.length; k++) {
      const a = AR_BOXES[i], b = AR_BOXES[k];
      const o = [0, 1, 2].map(j => Math.min(a.max[j], b.max[j]) - Math.max(a.min[j], b.min[j]));
      if (o.every(v => v > 0.01)) bad.push(`${a.id} ∩ ${b.id}`);
    }
    expect(bad).toEqual([]);
  });
  it('tinggi pelindung relatif lantainya menghindari pita head-glitch GDD §4.4 (2.95–3.75 & 4.25–5.05)', () => {
    const bad: string[] = [];
    for (const b of AR_BOXES.filter(q => q.cat === 'cover' || q.cat === 'rail')) {
      const floor = LEVELS.filter(l => l <= b.min[1] + 1e-6).pop() ?? 0, h = b.max[1] - floor;
      if ((h > 2.95 && h < 3.75) || (h > 4.25 && h < 5.05)) bad.push(`${b.id} ${r2(h)}`);
    }
    for (const hl of AR_HULLS.filter(q => q.cover)) {            // genta stupa kecil (hull) = pelindung juga
      let y0 = Infinity, y1 = -Infinity;
      for (let i = 1; i < hl.pts.length; i += 3) { y0 = Math.min(y0, hl.pts[i]); y1 = Math.max(y1, hl.pts[i]); }
      const floor = LEVELS.filter(l => l <= y0 - 0.9).pop() ?? 0, h = y1 - floor;
      if ((h > 2.95 && h < 3.75) || (h > 4.25 && h < 5.05)) bad.push(`${hl.id} ${r2(h)}`);
    }
    expect(bad).toEqual([]);
  });
  it('ukuran sekelas Meridian Vault x2: area main 120 × 160 u (±43 × 58 m)', () => {
    expect(AR_BOUNDS.x[1] - AR_BOUNDS.x[0]).toBe(120);
    expect(AR_BOUNDS.z[1] - AR_BOUNDS.z[0]).toBe(160);
  });
});

describe('Candi Arunika — tangga, kolam & pijakan', () => {
  it('7 ramp: teras A 3 → 20.6–23.2°, panggung pendopo B 1.5 → 20.6° (≤ batas daki KCC 45°)', () => {
    const deg = (id: string) => {
      const f = stairFrame(AR_STAIRS.find(s => s.id === id)!);
      return Math.atan2(f.y1 - f.y0, Math.abs(f.top - f.foot)) * 180 / Math.PI;
    };
    expect(AR_STAIRS.length).toBe(7);
    expect(deg('A_STAIR_N')).toBeCloseTo(20.6, 1);
    expect(deg('A_STAIR_E')).toBeCloseTo(23.2, 1);
    expect(deg('B_STEP_W')).toBeCloseTo(20.6, 1);
    for (const s of AR_STAIRS) expect(deg(s.id), s.id).toBeLessThanOrEqual(23.3);
  });
  it('raycast turun di tengah tiap tangga mengenai ramp setinggi permukaan', () => {
    for (const s of AR_STAIRS) {
      const f = stairFrame(s), x = (f.x[0] + f.x[1]) / 2, z = (f.z[0] + f.z[1]) / 2, want = stairHeightAt(f, x, z);
      const hit = down(x, want + 3, z, 6);
      expect(hit, s.id).not.toBeNull();
      expect(Math.abs(want + 3 - hit! - want), s.id).toBeLessThan(0.05);
    }
  });
  it('teras A setinggi 3 hanya didaki lewat tangga (tidak bisa dilompati: puncak lompat 1.383 + langkah 0.6 < 3)', () => {
    const top = (x: number, z: number, from = 10) => { const d = down(x, from, z, from + 2); return d === null ? -99 : r2(from - d); };
    expect(top(-42, -43.5 + 8)).toBe(3);        // teras di depan stupa induk
    expect(top(-36, -49)).toBe(3);
    expect(top(41, -44, 7.5)).toBe(1.5);        // panggung pendopo (di bawah atap)
    expect(top(-57, -40)).toBe(0);              // tanah di sisi Barat teras
    expect(top(-42, -43, 20)).toBe(15);         // yasti stupa induk
    expect(top(-42, -45.5, 20)).toBeGreaterThan(8.5);   // genta stupa (hull) menutupi lapik
    expect(top(44, -44, 20)).toBeGreaterThan(13);       // puncak atap joglo pendopo
  });
  it('bibir kolam ≤ 0.5 (dilangkahi KCC, langkah 0.6) dan air di dalam bibirnya → kolam bisa diseberangi', () => {
    for (const b of AR_BOXES.filter(q => q.style === 'a_pond')) expect(b.max[1], b.id).toBeLessThanOrEqual(0.5);
    for (const w of AR_WATER) {
      expect(w.y).toBeLessThan(0.45);
      const d = down((w.x[0] + w.x[1]) / 2, 3, (w.z[0] + w.z[1]) / 2, 6);
      expect(r2(3 - d!)).toBe(0);               // dasar kolam = tanah (air hanya visual + permukaan 'water')
    }
  });
  it('pembatas sungai: grup BARRIER (garis pandang & peluru tembus, karakter tertahan)', () => {
    expect(AR_BARRIERS.length).toBe(6);                            // sungai + 5 tebing batas
    expect(physics.losBlocked(0, 4, 74, 0, 4, 90)).toBe(false);   // tembus ke sungai di atas tanggul
    expect(AR_BOXES.find(b => b.id === 'OUT_N_LOW')!.max[1]).toBe(1.2);
  });
  // QA 2026-12-02 (MAPGERAK-01, pertahanan berlapis): puncak tebing batas terbuka → pemain yang memanjat (atap gua → tebing Timur) berdiri
  // di tebing (Y 14), melompat keluar map (x 67.7) & jatuh mati; blok tebing sudut wihara (Y 12) bisa dipakai mengintip ruang spawn Biru.
  it('tebing batas: kapsul pemain ASLI di samping puncak tebing tidak bisa naik ke puncaknya / keluar map; pembatas tak menahan peluru', () => {
    const cliffs = ['OUT_W', 'OUT_E', 'OUT_S', 'BLK_SW', 'BLK_SE'].map(id => AR_BOXES.find(b => b.id === id)!);
    // [titik awal di udara sejajar puncak (di dalam area main), arah dorong (x, z)]
    const CASES: { id: string; at: [number, number, number]; dir: [number, number] }[] = [
      { id: 'OUT_E', at: [58.9, 14.3, 40], dir: [1, 0] }, { id: 'OUT_E', at: [58.9, 14.3, 26.5], dir: [1, 0] },
      { id: 'OUT_W', at: [-58.9, 14.3, 40], dir: [-1, 0] }, { id: 'OUT_W', at: [-58.9, 14.3, -20], dir: [-1, 0] },
      { id: 'OUT_S', at: [20, 14.3, -78.9], dir: [0, -1] }, { id: 'OUT_S', at: [-20, 14.3, -78.9], dir: [0, -1] },
      { id: 'BLK_SW', at: [-38.9, 12.3, -72], dir: [-1, 0] }, { id: 'BLK_SW', at: [-50, 12.3, -62.9], dir: [0, -1] },
      { id: 'BLK_SE', at: [38.9, 12.3, -72], dir: [1, 0] }, { id: 'BLK_SE', at: [50, 12.3, -62.9], dir: [0, -1] },
    ];
    const bad: string[] = [];
    const c = new PlayerController(991, 0, 20, 0);
    c.quiet = true;
    for (const k of CASES) {
      c.teleport(...k.at);
      const it: MoveIntent = { ix: 0, iz: 1, yaw: Math.atan2(-k.dir[0], -k.dir[1]), jump: false, sprint: true, crouch: false, ads: false,
        cooking: false, wantFire: false, speedMult: 1 };
      for (let i = 0; i < 150; i++) {
        it.jump = i % 30 === 0;
        c.fixedUpdate(1 / 60, it, false); c.syncCollider();
        const on = cliffs.find(b => c.pos.x > b.min[0] && c.pos.x < b.max[0] && c.pos.z > b.min[2] && c.pos.z < b.max[2] && c.pos.y > b.max[1] - 0.3);
        const out = c.pos.x < AR_BOUNDS.x[0] - 0.01 || c.pos.x > AR_BOUNDS.x[1] + 0.01 || c.pos.z < AR_BOUNDS.z[0] - 0.01;
        if (on || out) { bad.push(`${k.id} dari ${k.at}: ${on ? `di puncak ${on.id}` : 'keluar batas'} (${r2(c.pos.x)}, ${r2(c.pos.y)}, ${r2(c.pos.z)})`); break; }
      }
    }
    c.dispose();
    expect(bad).toEqual([]);
    // pembatas = grup BARRIER: garis pandang & peluru (QUERY.LOS) tembus di atas puncak tebing
    for (const b of cliffs) {
      const cx = (b.min[0] + b.max[0]) / 2, cz = (b.min[2] + b.max[2]) / 2, y = b.max[1] + 3;
      expect(physics.raycast({ x: cx, y: y + 10, z: cz }, { x: 0, y: -1, z: 0 }, 10.5, QUERY.LOS), b.id).toBe(-1);
      expect(physics.losBlocked(cx, y, cz - 6, cx, y, cz + 6), b.id).toBe(false);
    }
  });
});

describe('Candi Arunika — spawn & zona bom', () => {
  it('5 slot per kelompok: Merah di dermaga Utara, Biru di wihara Selatan, ≥ 1.2 u dari penghalang, spasi ≥ 4', () => {
    for (const [slots, zone] of [[RED, 'Dermaga'], [BLUE, 'Wihara']] as const) {
      expect(slots.length).toBe(5);
      for (const [x, y, z] of slots) {
        expect(arZoneName(x, y, z)).toBe(zone);
        expect(clearance(x, z, 0).m, `${x},${z} ← ${clearance(x, z, 0).who}`).toBeGreaterThanOrEqual(1.2);
      }
      for (let i = 0; i < slots.length; i++) for (let k = i + 1; k < slots.length; k++)
        expect(Math.hypot(slots[i][0] - slots[k][0], slots[i][2] - slots[k][2])).toBeGreaterThanOrEqual(4);
    }
  });
  it('zona A (teras stupa) & B (pendopo) di pijakan, titik tanam bot bebas penghalang & di dalam zona', () => {
    expect(AR_SITES.map(s => s.id)).toEqual(['A', 'B']);
    for (const s of AR_SITES) {
      const [x, y, z] = s.botPlant;
      expect(x).toBeGreaterThan(s.min[0]); expect(x).toBeLessThan(s.max[0]);
      expect(z).toBeGreaterThan(s.min[2]); expect(z).toBeLessThan(s.max[2]);
      expect(y).toBeGreaterThanOrEqual(s.min[1]);
      expect(clearance(x, z, y).m, s.id).toBeGreaterThanOrEqual(1.2);
      const d = down(x, y + 3, z, 6);
      expect(r2(y + 3 - d!), s.id).toBe(y);
    }
  });
  it('jarak tempuh: penyerang (Utara) jauh lebih lama ke zona daripada bertahan (Selatan) — sekelas Meridian Vault', () => {
    const nav = new NavGraph(AR_NAV), path: number[] = [];
    const len = (a: string, b: string) => {
      expect(nav.findPath(nav.id(a), nav.id(b), false, path)).toBe(true);
      let L = 0;
      for (let i = 1; i < path.length; i++) L += Math.hypot(nav.nodes[path[i]].x - nav.nodes[path[i - 1]].x, nav.nodes[path[i]].z - nav.nodes[path[i - 1]].z);
      return L;
    };
    const attA = len('RS_C', 'A_N_TOP'), attB = len('RS_C', 'B_P_N'), defA = len('BS_C', 'A_S_TOP'), defB = len('BS_C', 'B_P_S');
    for (const v of [attA, attB]) { expect(v).toBeGreaterThan(110); expect(v).toBeLessThan(185); }
    for (const v of [defA, defB]) { expect(v).toBeGreaterThan(30); expect(v).toBeLessThan(80); }
  });
});

describe('Candi Arunika — navigasi', () => {
  const nav = new NavGraph(AR_NAV);
  it('semua node di ruang bebas (≥ 0.9 u dari penghalang lantainya) & di dalam batas; lantai node = pijakan sebenarnya', () => {
    const bad: string[] = [];
    for (const n of nav.nodes) {
      const c = clearance(n.x, n.z, n.level);
      if (c.m < 0.9) bad.push(`${n.id} ${r2(c.m)} ← ${c.who}`);
      const d = down(n.x, n.level + 3, n.z, 6);
      if (d === null || Math.abs(n.level + 3 - d - n.level) > 0.05) bad.push(`${n.id} pijakan ${d === null ? '—' : r2(n.level + 3 - d)}`);
      expect(n.x).toBeGreaterThan(AR_BOUNDS.x[0]); expect(n.x).toBeLessThan(AR_BOUNDS.x[1]);
      expect(n.z).toBeGreaterThan(AR_BOUNDS.z[0]); expect(n.z).toBeLessThan(AR_BOUNDS.z[1]);
    }
    expect(bad).toEqual([]);
  });
  it('edge datar bebas selebar kapsul (sapuan 2D ≥ 0.85 u, pintu ≥ 0.7) & raycast Rapier lutut/dada/kepala bebas', () => {
    const bad: string[] = [];
    for (const e of nav.edges) {
      const A = nav.nodes[e.a], B = nav.nodes[e.b];
      if (e.kind === 'stair') continue;            // ramp: dicek NavGraph.validate (dada 2.5) & uji jalur
      for (const b of BODY[A.level]) {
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
  it('nearest memilih node di lantai yang sama (teras 3, panggung 1.5, tanah di kaki teras/panggung)', () => {
    expect(nav.nodes[nav.nearest(-42, 3, -43)].level).toBe(3);
    expect(nav.nodes[nav.nearest(-31, 0, -43)].level).toBe(0);     // tanah di sisi Timur teras
    expect(nav.nodes[nav.nearest(44, 1.5, -42)].level).toBe(1.5);
    expect(nav.nodes[nav.nearest(44, 0, -55)].level).toBe(0);
  });
  it('jalur bot: 4 lane berbobot, rute = node yang ada & tersambung, berakhir di setengah lawan', () => {
    expect(AR_LANES.map(l => l.id).sort()).toEqual(['east', 'mid', 'short', 'west']);
    expect(AR_LANES.reduce((s, l) => s + l.weight, 0)).toBeCloseTo(1, 6);
    expect(Object.keys(XCFG.bots.lanesArunika).sort()).toEqual(['east', 'mid', 'short', 'west']);
    const path: number[] = [];
    for (const l of AR_LANES) for (const own of ['S', 'N'] as const) for (let k = 0; k < 6; k++) {
      const r = l.route(own);
      for (let i = 1; i < r.length; i++) expect(nav.findPath(nav.id(r[i - 1]), nav.id(r[i]), false, path), `${l.id} ${r[i - 1]}→${r[i]}`).toBe(true);
      const last = nav.nodes[nav.id(r[r.length - 1])];
      expect(last.side, `${l.id} ${own}`).not.toBe(own);
      expect(last.side, `${l.id} ${own}`).not.toBe('C');
    }
  });
});

describe('Candi Arunika — garis pandang', () => {
  const nav = new NavGraph(AR_NAV);
  it('TIDAK ADA node nav di luar ruang spawn yang melihat slot spawn (mata berdiri → dada & kepala)', () => {
    const bad: string[] = [];
    for (const [slots, zone] of [[BLUE, 'Wihara'], [RED, 'Dermaga']] as const) {
      for (const [x, y, z] of slots) for (const n of nav.nodes) {
        if (arZoneName(n.x, n.y, n.z) === zone) continue;
        for (const h of [2.5, 4.4]) if (!physics.losBlocked(n.x, n.y + 4.4, n.z, x, y + h, z)) { bad.push(`${zone} ${x},${z} ← ${n.id}`); break; }
      }
    }
    expect(bad).toEqual([]);
  });
  it('grid pijakan 2 u di luar ruang spawn (termasuk teras 3 & panggung 1.5) tidak melihat slot mana pun — aling-aling bekerja', () => {
    const bad: string[] = [];
    const floorAt = (x: number, z: number) => { const d = down(x, 20, z, 25); return d === null ? 0 : 20 - d; };
    for (let x = AR_BOUNDS.x[0] + 1; x < AR_BOUNDS.x[1]; x += 2) for (let z = AR_BOUNDS.z[0] + 1; z < AR_BOUNDS.z[1]; z += 2) {
      const y = floorAt(x, z);
      if (y > 3.05) continue;                                   // di atas atap/menara (tak terjangkau)
      if (clearance(x, z, LEVELS.reduce((p, l) => (Math.abs(l - y) < Math.abs(p - y) ? l : p), 0)).m < 0.8) continue;
      for (const [slots, team] of [[BLUE, 'blue'], [RED, 'red']] as const) {
        if (arZoneName(x, y, z) === SPAWN_ZONE[team]) continue;
        for (const [sx, sy, sz] of slots) for (const h of [2.5, 4.4])
          if (!physics.losBlocked(x, y + 4.4, z, sx, sy + h, sz)) bad.push(`${team} ${sx},${sz} ← ${x},${r2(y)},${z}`);
      }
    }
    expect(bad).toEqual([]);
  });
  it('Candi Induk memotong garis pandang tengah: gapura ↔ mulut Lorong Biksu terhalang', () => {
    for (const x of [-4, 0, 4]) expect(physics.losBlocked(x, 4.4, 24, x, 4.4, -22)).toBe(true);
  });
  it('beringin pasar memotong garis pandang gapura → tembok dermaga', () => {
    for (const x of [-2, 0, 2]) expect(physics.losBlocked(x, 4.4, 34, x, 4.4, 63)).toBe(true);
  });
});

describe('Candi Arunika — area, permukaan, latihan', () => {
  it('nama area & permukaan contoh', () => {
    expect(arZoneName(-48, 0, 30)).toBe('Jalan Beringin');
    expect(arZoneName(48, 0, 10)).toBe('Gua Air Terjun');
    expect(arZoneName(-42, 3, -43)).toBe('Teras Stupa (A)');
    expect(arZoneName(44, 1.5, -44)).toBe('Taman Air (B)');
    expect(arZoneName(0, 0, -42)).toBe('Balai Genta');
    expect(arZoneName(0, 0, -30)).toBe('Lorong Biksu');
    expect(arZoneName(0, 0, 50)).toBe('Pasar Desa');
    expect(arZoneName(0, 0, 0)).toBe('Pelataran');
    expect(arZoneName(-24, 0, -28)).toBe('A-Pendek');
    expect(arSurfaceAt(0, 0, 75)).toBe('wood');          // dek dermaga
    expect(arSurfaceAt(-48, 0, 30)).toBe('sand');        // jalan tanah hutan
    expect(arSurfaceAt(0, 0, 0)).toBe('tile');           // paving batu pelataran
    expect(arSurfaceAt(0, 0.1, 12)).toBe('water');       // kolam pantul (air dangkal)
    expect(arSurfaceAt(56, 0.1, 9)).toBe('water');       // kolam air terjun di gua
    expect(arSurfaceAt(44, 1.5, -44)).toBe('wood');      // lantai pendopo
    expect(arSurfaceAt(0, 3, -42)).toBe('metal');        // genta perunggu
  });
  it('12 dummy latihan di titik bebas (pijakan benar); kamera menu & probe di udara pelataran', () => {
    expect(AR_PRACTICE.length).toBe(12);
    for (const [x, y, z, moving] of AR_PRACTICE) {
      expect(clearance(x, z, y).m, `${x},${y},${z}`).toBeGreaterThanOrEqual(moving ? 0.9 + XCFG.practice.moverRange * 0 : 0.9);
      if (moving) for (const dx of [-XCFG.practice.moverRange, XCFG.practice.moverRange])
        expect(clearance(x + dx, z, y).m, `gerak ${x + dx},${z}`).toBeGreaterThanOrEqual(0.9);
      const d = down(x, y + 3, z, 6);
      expect(r2(y + 3 - d!), `${x},${y},${z}`).toBe(y);
    }
    for (const p of [AR_ENV_PROBE, AR_MENU_CAM.look]) expect(physics.losBlocked(p[0], p[1], p[2], p[0] + 0.1, p[1] + 0.1, p[2] + 0.1)).toBe(false);
  });
  it('collider dilepas tuntas', () => {
    const n = physics.world.colliders.len();
    const extra = arunikaColliders();
    expect(physics.world.colliders.len()).toBe(n + extra.length);
    removeColliders(extra);
    expect(physics.world.colliders.len()).toBe(n);
    // bentuk khusus (arColShape) mengganti 1 balok dengan balok/hull sebanyak bagiannya
    const shapeExtra = AR_BOXES.reduce((n, b) => { const sh = arColShape(b); return n + (sh ? sh.boxes.length + sh.hulls.length - 1 : 0); }, 0);
    // tebing batas: balok utuh BARRIER + inti STATIC (2 collider, dulu 1 balok) + satu trimesh per muka batu
    const rockExtra = new Set(arRockFaces().map(f => f.id)).size + arRockFaces().length;
    expect(cols.length).toBe(AR_BOXES.length + shapeExtra + AR_STAIRS.length + AR_HULLS.length + AR_BARRIERS.length + rockExtra);
  });
});

// QA 2026-12-02 (MAP-05, render GPU dari posisi pemain): z-fighting di puncak pot tanaman (tanah sebidang dengan bibir batu), pintu semu
// candi (ceruk gelap 0.002 u di depan bingkai → berkedip dari 30–65 u) & tumpukan peti pasar (tiang sudut sebidang dengan bingkai).
describe('Candi Arunika — tanpa z-fighting di pot, candi/cetiya & tumpukan peti', () => {
  it('muka sebidang (jarak < 0.008 u, searah) beda bucket/warna/UV yang terlihat: 0 di semua balok pot, candi, cetiya & peti', () => {
    const g = new Geo();
    emitArchitecture(g, AR_BOXES);
    const pr = physics.newPointProj();
    const free = (x: number, y: number, z: number) => !(physics.projectPointInto({ x, y, z }, QUERY.LOS, undefined, pr) && pr.isInside);
    const boxes = AR_BOXES.filter(b => ['a_planter', 'a_temple', 'a_shrine', 'a_crate'].includes(b.style));
    expect(boxes.length).toBeGreaterThan(20);
    const zf = zFights(g, { boxes, free, pad: 0.3 });
    expect(zfText(zf)).toEqual([]);
  }, 60000);
});

describe('Candi Arunika — pohon: collider = batang visual', () => {
  // laporan pengguna 2026-12-01 (Pasar Desa): menembak di samping batang beringin tertahan "lapisan bening" — dulu collider = kotak penuh
  // tapak (beringin 3–6 u, kamboja 1.2 × 8) padahal batang visual jauh lebih ramping
  const TREES = AR_BOXES.filter(b => b.style === 'a_trunk');
  let BARK: THREE.Mesh | null = null;
  const bark = () => {
    if (BARK) return BARK;
    const g = new Geo();
    emitTrees(g, AR_BOXES);
    BARK = new THREE.Mesh(g.geometry('bark')!, new THREE.MeshBasicMaterial({ side: THREE.FrontSide }));
    BARK.updateMatrixWorld(true);
    return BARK;
  };
  const rc = new THREE.Raycaster();
  /** Jarak permukaan kulit kayu TERLIHAT (muka depan) & collider Rapier sepanjang sinar. */
  const pair = (o: THREE.Vector3, d: THREE.Vector3, max: number) => {
    rc.set(o, d); rc.near = 0; rc.far = max;
    const h = rc.intersectObject(bark(), false)[0];
    const c = physics.raycastNormal(o, d, max, QUERY.LOS);
    return { vis: h ? h.distance : Infinity, col: c ? c.timeOfImpact : Infinity };
  };
  it('8 pohon jalur: 6 beringin + 2 kamboja, batang di dalam tapak balok data', () => {
    expect(TREES.length).toBe(8);
    expect(TREES.filter(b => treeTrunk(b).banyan).length).toBe(6);
    for (const b of TREES) {
      const t = treeTrunk(b);
      expect(t.r0, b.id).toBeLessThanOrEqual(Math.min(b.max[0] - b.min[0], b.max[2] - b.min[2]) / 2);
      expect(t.y1, b.id).toBeLessThanOrEqual(b.max[1]);
    }
  });
  it('dari 12 arah × 4 tinggi: permukaan visual = collider (akar/banir boleh menonjol ≤ 0.55 u, tidak pernah di belakang collider)', () => {
    let n = 0;
    for (const b of TREES) {
      const t = treeTrunk(b);
      for (let k = 0; k < 12; k++) for (const h of [0.8, 2, 3, 4.4]) {
        if (h > t.y1 - 0.1) continue;
        const a = (k / 12) * Math.PI * 2 + 0.13, dir = new THREE.Vector3(-Math.cos(a), 0, -Math.sin(a));
        const o = new THREE.Vector3(t.cx + Math.cos(a) * (t.r0 + 3), t.y0 + h, t.cz + Math.sin(a) * (t.r0 + 3));
        const r = pair(o, dir, 8);
        if (r.col < 3 - 0.05 || r.col > 3 + t.r0) continue;            // benda lain menghalangi lebih dulu
        n++;
        expect(r.vis - r.col, `${b.id} arah ${k} tinggi ${h}: visual di belakang collider`).toBeLessThan(0.05);
        expect(r.col - r.vis, `${b.id} arah ${k} tinggi ${h}: hiasan terlalu menonjol`).toBeLessThan(0.55);
      }
    }
    expect(n).toBeGreaterThan(250);
  });
  it('sudut kotak tapak beringin & kolom di atas batang kamboja kini lowong (dulu "lapisan bening")', () => {
    for (const b of TREES) {
      const t = treeTrunk(b), hw = Math.min(b.max[0] - b.min[0], b.max[2] - b.min[2]) / 2;
      if (t.banyan) {
        // sinar menyilang sudut kotak tapak: lewat di luar batang (1.2 × setengah lebar dari sumbu), di dalam kotak lama (sudut √2)
        for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) for (const h of [1.5, 3.5]) {
          const ux = sx / Math.SQRT2, uz = sz / Math.SQRT2, px = -uz, pz = ux, R = 1.2 * hw;
          const o = new THREE.Vector3(t.cx + ux * R + px * 3, t.y0 + h, t.cz + uz * R + pz * 3);
          const c = physics.raycast(o, { x: -px, y: 0, z: -pz }, 6, QUERY.LOS);
          expect(c, `${b.id} sudut ${sx},${sz} tinggi ${h}`).toBe(-1);
        }
      } else {
        // di atas batang kamboja (Y 5…8): dahan & daun saja, tanpa collider
        for (const h of [5.6, 6.6, 7.6]) {
          const o = new THREE.Vector3(t.cx - 3, h, t.cz);
          const c = physics.raycast(o, { x: 1, y: 0, z: 0 }, 6, QUERY.LOS);
          expect(c, `${b.id} tinggi ${h}`).toBe(-1);
        }
      }
    }
  });
});

describe('Candi Arunika — properti: collider = visual (sinar muka depan vs Rapier)', () => {
  // sapuan konsistensi kedalaman 2026-12-01: dulu SEMUA properti = kotak penuh tapak padahal visualnya bulat / berlubang / menyempit
  const STYLES = ['a_trunk', 'a_rock', 'a_column', 'a_lantern', 'a_well', 'a_cart', 'a_statue', 'a_bell', 'a_urn', 'a_altar', 'a_pillar',
    'a_bentar', 'a_ruin', 'a_stupaS', 'a_stupa', 'a_stall', 'a_wall', 'a_balus', 'a_temple', 'a_shrine'];
  const SKIP = new Set(['leafB', 'leafK', 'leafP', 'grass', 'water', 'lattice']);
  // segitiga visual (muka depan, urutan titik asli) → mesh LOKAL per balok (±0.6 u) agar raycast cepat
  let TRI: Float32Array | null = null;
  const tris = () => {
    if (TRI) return TRI;
    const g = new Geo(), out: number[] = [];
    emitGround(g, AR_BOXES); emitArchitecture(g, AR_BOXES); emitTrees(g, AR_BOXES);
    for (const k of g.keys()) {
      if (SKIP.has(k)) continue;
      const geo = g.geometry(k)!, pos = geo.attributes.position, idx = geo.index!;
      for (let t = 0; t < idx.count; t++) { const i = idx.getX(t); out.push(pos.getX(i), pos.getY(i), pos.getZ(i)); }
    }
    return (TRI = new Float32Array(out));
  };
  const mat = new THREE.MeshBasicMaterial({ side: THREE.FrontSide });
  const localMesh = (b: { min: number[]; max: number[] }, m = 0.6) => {
    const T = tris(), out: number[] = [];
    for (let t = 0; t < T.length; t += 9) {
      let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
      for (let v = 0; v < 3; v++) for (let a = 0; a < 3; a++) { const c = T[t + v * 3 + a]; lo[a] = Math.min(lo[a], c); hi[a] = Math.max(hi[a], c); }
      if (hi[0] < b.min[0] - m || lo[0] > b.max[0] + m || hi[1] < b.min[1] - m || lo[1] > b.max[1] + m || hi[2] < b.min[2] - m || lo[2] > b.max[2] + m) continue;
      for (let q = 0; q < 9; q++) out.push(T[t + q]);
    }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(out, 3));
    const mesh = new THREE.Mesh(geo, mat); mesh.updateMatrixWorld(true);
    return mesh;
  };
  let LOCAL: THREE.Mesh | null = null;
  const rc = new THREE.Raycaster();
  const pair = (o: THREE.Vector3, d: THREE.Vector3, max: number) => {
    rc.set(o, d); rc.near = 0; rc.far = max;
    const h = rc.intersectObject(LOCAL!, false)[0];
    const c = physics.raycastNormal(o, d, max, QUERY.LOS);
    return { vis: h ? h.distance : Infinity, col: c ? c.timeOfImpact : Infinity, cos: c ? Math.abs(c.normal.x * d.x + c.normal.y * d.y + c.normal.z * d.z) : 1 };
  };
  it('tiap balok properti: sinar dari 4 sisi + atas — permukaan terlihat tidak pernah > 0.12 u di belakang collider', () => {
    // SEMUA balok bergaya properti (bukan hanya yang punya bentuk khusus): kotak penuh yang dikembalikan pun ikut diperiksa
    const boxes = AR_BOXES.filter(b => STYLES.includes(b.style));
    expect(boxes.length).toBeGreaterThan(60);
    const bad: string[] = [];
    let n = 0;
    for (const b of boxes) {
      LOCAL = localMesh(b);
      const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max, D = 1.5;
      // pecahan digeser dari kelipatan sederhana: sinar tepat di tepi/puncak bentuk = artefak sampel, bukan lubang
      for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) {
        const u = (i + 0.37) / 8, v = (j + 0.29) / 8, y = y0 + v * (y1 - y0), x = x0 + u * (x1 - x0), z = z0 + u * (z1 - z0);
        const rays: [THREE.Vector3, THREE.Vector3][] = [
          [new THREE.Vector3(x0 - D, y, z), new THREE.Vector3(1, 0, 0)], [new THREE.Vector3(x1 + D, y, z), new THREE.Vector3(-1, 0, 0)],
          [new THREE.Vector3(x, y, z0 - D), new THREE.Vector3(0, 0, 1)], [new THREE.Vector3(x, y, z1 + D), new THREE.Vector3(0, 0, -1)],
          [new THREE.Vector3(x, y1 + D, z0 + v * (z1 - z0)), new THREE.Vector3(0, -1, 0)],
        ];
        for (const [o, d] of rays) {
          const span = Math.abs(d.x) * (x1 - x0) + Math.abs(d.y) * (y1 - y0) + Math.abs(d.z) * (z1 - z0);
          const r = pair(o, d, D + span + 0.05);
          if (r.col < 0.02) continue;                                   // titik asal di dalam benda lain
          if (r.col === Infinity) continue;                              // lewat celah / di samping bentuk = lowong (benar)
          // hanya collider MILIK target: titik sedikit di balik titik kena harus di dalam balok target (bukan tebing/benda di baliknya)
          const inT = (dist: number) => { const q = o.clone().addScaledVector(d, dist + 0.02); return q.x > x0 && q.x < x1 && q.y > y0 && q.y < y1 && q.z > z0 && q.z < z1; };
          if (!inT(r.col)) continue;
          // sinar menyerempet tepi/siluet bentuk = artefak sampel: 4 sinar tetangga ±0.03 u harus sepakat kena target
          const s1 = Math.abs(d.y) > 0.5 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0), s2 = new THREE.Vector3().crossVectors(d, s1);
          let edge = false;
          for (const off of [s1, s1.clone().negate(), s2, s2.clone().negate()]) {
            const c2 = physics.raycast(o.clone().addScaledVector(off, 0.03), d, D + span + 0.05, QUERY.LOS);
            if (c2 < 0 || !inT(c2) || Math.abs(c2 - r.col) > 0.25) { edge = true; break; }
          }
          if (edge) continue;
          n++;
          // permukaan terlihat di belakang muka collider (tegak lurus) = udara padat / muka hilang
          if ((r.vis - r.col) * r.cos > 0.12) bad.push(`${b.id} (${b.style}) dari ${o.toArray().map(q => q.toFixed(2))} arah ${d.toArray()}: collider ${r.col.toFixed(2)} visual ${r.vis.toFixed(2)}`);
        }
      }
    }
    expect(n).toBeGreaterThan(5000);
    expect(bad.slice(0, 10)).toEqual([]);
  }, 120000);
  // QA 2026-12-02 (MAP-13): muka tebing OUT_S berakhir & muka blok BLK_SW/SE mulai di sudut; keduanya dipahat MASUK 0.9–1.1 u tanpa
  // menyempit di ujung → baji sudut tanpa visual (dari spawn Biru langit terlihat lewat sudut). Pahatan kini → 0 di ujung muka.
  it('sudut tebing (OUT_S × BLK_SW/SE & sudut luar blok): tidak bolong — permukaan terlihat ≤ dalamnya pahatan (1.1 u) di belakang collider', () => {
    const g = new Geo(), out: number[] = [];
    emitCliffs(g, AR_BOXES);
    for (const k of g.keys()) {
      if (k !== 'rock' && k !== 'ground') continue;
      const geo = g.geometry(k)!, pos = geo.attributes.position, idx = geo.index!;
      for (let t = 0; t < idx.count; t++) { const i = idx.getX(t); out.push(pos.getX(i), pos.getY(i), pos.getZ(i)); }
    }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(out, 3));
    LOCAL = new THREE.Mesh(geo, mat); LOCAL.updateMatrixWorld(true);
    // [sudut (x, z), arah muka A sepanjang dari sudut, arah muka B] — sinar dari area main menuju titik di muka A / B dekat sudut
    const CORNERS: { at: [number, number]; ua: [number, number]; ub: [number, number] }[] = [
      { at: [-40, -80], ua: [1, 0], ub: [0, 1] }, { at: [40, -80], ua: [-1, 0], ub: [0, 1] },     // cekung OUT_S × BLK_SW / BLK_SE
      { at: [-40, -64], ua: [0, -1], ub: [-1, 0] }, { at: [40, -64], ua: [0, -1], ub: [1, 0] },   // cembung blok SW / SE
    ];
    const bad: string[] = [];
    let n = 0;
    for (const c of CORNERS) for (const y of [1.5, 3, 5, 7, 9, 10.5]) for (const [u, w] of [[c.ua, c.ub], [c.ub, c.ua]]) for (const s of [0.1, 0.3, 0.6, 0.9]) {
      // titik T di bidang muka A (s u dari sudut sepanjang u); normal muka A: cekung = arah muka lain (w), cembung = −w. Sinar 45° dari
      // area main menyerempet sudut lalu kena T: cekung d = −n − u (menuju sudut), cembung d = −n + u (lewat di luar rusuk sudut)
      const convex = c.at[1] === -64, nA = convex ? [-w[0], -w[1]] : [w[0], w[1]], k = convex ? 1 : -1;
      const tx = c.at[0] + u[0] * s, tz = c.at[1] + u[1] * s;
      const d = new THREE.Vector3(-nA[0] + k * u[0], 0, -nA[1] + k * u[1]).normalize();
      const o = new THREE.Vector3(tx - d.x * 4, y, tz - d.z * 4);
      const r = pair(o, d, 12);
      if (r.col < 4 - 0.05) continue;                                   // benda lain di depan (tembok spawn di sudut luar blok)
      n++;
      // sejak 2026-12-02 collider tebing = muka batu trimesh (dulu bidang balok 4 u, batu ≤ 1.25 u di belakangnya): sinar kena batu yang
      // terlihat TEPAT di collider — sudut tidak bolong & tanpa lapisan bening
      if (!Number.isFinite(r.vis) || Math.abs(r.vis - r.col) > 0.03) bad.push(`sudut ${c.at} y${y} s${s}: collider ${r.col.toFixed(2)} visual ${r.vis.toFixed(2)}`);
    }
    expect(n).toBeGreaterThan(100);
    expect(bad.slice(0, 10)).toEqual([]);
  }, 60000);
  // Keputusan pengguna 2026-12-02 (QA #2 MAP-14, pola Lembah Lonceng): collider tebing batas dulu balok penuh → peluru berhenti & bekas
  // peluru melayang 0.6–1.1 u di DEPAN batu yang terlihat. Kini muka batu = trimesh dari grid visual yang sama (layout.arRockGrid).
  it('tebing batas: sinar dari area main ke muka batu kena collider TEPAT di batu yang terlihat (dulu balok rata 0.6–1.1 u di depannya)', () => {
    const g = new Geo(), out: number[] = [];
    emitCliffs(g, AR_BOXES);
    const geo0 = g.geometry('rock')!, pos = geo0.attributes.position, idx = geo0.index!;
    for (let t = 0; t < idx.count; t++) { const i = idx.getX(t); out.push(pos.getX(i), pos.getY(i), pos.getZ(i)); }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(out, 3));
    LOCAL = new THREE.Mesh(geo, mat); LOCAL.updateMatrixWorld(true);
    const rocks = AR_BOXES.filter(b => arRockFaces().some(f => f.id === b.id));
    // titik awal di dalam balok tebing lain (OUT_W/E di belakang BLK_SW/SE & OUT_S) / di luar batas = muka tak pernah terlihat → dilewati
    const hidden = (q: THREE.Vector3) => Math.abs(q.x) > 60 || Math.abs(q.z) > 80
      || rocks.some(b => q.x > b.min[0] && q.x < b.max[0] && q.z > b.min[2] && q.z < b.max[2]);
    const bad: string[] = [];
    let n = 0, front = 0;
    for (const f of arRockFaces()) for (let s = 0.02; s < 1; s += 0.04) for (let t = 0.1; t < 0.97; t += 0.08) {
      const o = new THREE.Vector3(f.o[0] + f.u[0] * s * f.L + f.n[0] * 1.5, t * f.H, f.o[2] + f.u[2] * s * f.L + f.n[2] * 1.5);
      if (hidden(o)) continue;
      const r = pair(o, new THREE.Vector3(-f.n[0], 0, -f.n[2]), 6);
      if (r.col < 1.5 - 0.02) { front++; continue; }                     // properti yang menempel tebing di depannya (batu, pohon)
      n++;
      if (!Number.isFinite(r.vis) || Math.abs(r.vis - r.col) > 0.03) bad.push(`${f.id} s ${s.toFixed(2)} t ${t.toFixed(2)}: visual ${r.vis.toFixed(3)} collider ${r.col.toFixed(3)}`);
    }
    expect(n).toBeGreaterThan(800);
    expect(front).toBeLessThan(n * 0.1);                               // candi perwara, reruntuhan, atap gua, tembok spawn Biru (±5%)
    expect(bad.slice(0, 8)).toEqual([]);
  }, 60000);
  it('inti tebing hanya sepanjang muka batunya (OUT_S x −40…40), di belakang pahatan terdalam & di bawah takik bibir; gerak tetap BARRIER utuh', () => {
    const S = arRockCore(AR_BOXES.find(b => b.id === 'OUT_S')!);
    expect([S.min[0], S.max[0]]).toEqual([-40, 40]);
    expect(S.max[2]).toBeCloseTo(-80 - AR_ROCK_CORE, 6);
    for (const id of ['BLK_SW', 'BLK_SE', 'OUT_W', 'OUT_E']) {
      const b = AR_BOXES.find(q => q.id === id)!, c = arRockCore(b);
      expect(c.max[1], id).toBeCloseTo(b.max[1] - 1.3, 6);
      for (const ax of [0, 2]) expect(c.max[ax] - c.min[ax], `${id} ${ax}`).toBeGreaterThan(2);
    }
    // kapsul pemain masih tertahan di bidang balok (BARRIER utuh): sapuan dari area main menuju tebing berhenti ±0.8 u sebelum bidang
    const cap = new RAPIER.Capsule(1.7, 0.8), rot = { x: 0, y: 0, z: 0, w: 1 };
    for (const f of arRockFaces().filter(q => q.id === 'OUT_W' || q.id === 'OUT_E' || q.id === 'OUT_S')) {
      const o = { x: f.o[0] + f.u[0] * f.L * 0.5 + f.n[0] * 4, y: 2.6, z: f.o[2] + f.u[2] * f.L * 0.5 + f.n[2] * 4 };
      const hit = physics.world.castShape(o, rot, { x: -f.n[0], y: 0, z: -f.n[2] }, cap, 0, 10, true, undefined, QUERY.WALK);
      expect(hit, f.id).not.toBeNull();
      expect(hit!.time_of_impact, f.id).toBeLessThanOrEqual(4 - 0.8 + 0.05);   // berhenti paling lambat di bidang balok
    }
  });
  it('tanah tergambar di sudut tapak pohon & batu (dulu petak di bawah balok besar dilewati → lubang ke bawah tanah)', () => {
    for (const b of AR_BOXES.filter(q => (q.style === 'a_trunk' || q.style === 'a_rock') && q.min[1] < 0.01)) {
      LOCAL = localMesh(b, 3);
      for (const [x, z] of [[b.min[0] + 0.08, b.min[2] + 0.08], [b.max[0] - 0.08, b.min[2] + 0.08], [b.min[0] + 0.08, b.max[2] - 0.08], [b.max[0] - 0.08, b.max[2] - 0.08]]) {
        const r = pair(new THREE.Vector3(x, 30, z), new THREE.Vector3(0, -1, 0), 40);
        expect(r.vis, `${b.id} sudut ${x},${z}`).toBeLessThan(30.01);
      }
    }
  });
  it('atap pelana rumah desa: lis yang menjorok tertutup dari bawah (soffit = muka bawah hull)', () => {
    let n = 0;
    for (const h of AR_HULLS.filter(q => q.style === 'a_house')) {
      const xs = h.pts.filter((_, i) => i % 3 === 0), ys = h.pts.filter((_, i) => i % 3 === 1), zs = h.pts.filter((_, i) => i % 3 === 2);
      const x0 = Math.min(...xs), x1 = Math.max(...xs), yE = Math.min(...ys), z0 = Math.min(...zs), z1 = Math.max(...zs);
      LOCAL = localMesh({ min: [x0, yE - 1, z0], max: [x1, yE + 1, z1] });
      // celah di antara balok lis kayu (0.25 u) & tembok rumah (lis menjorok 0.5 u): dulu langit terlihat dari gang
      for (const x of [x0 + 0.38, x1 - 0.38]) for (const t of [0.3, 0.5, 0.7]) {
        const o = new THREE.Vector3(x, yE - 2, z0 + t * (z1 - z0)), r = pair(o, new THREE.Vector3(0, 1, 0), 4);
        if (r.col < 0.02) continue;                                     // sisi yang menempel tembok kompleks (tak terlihat dari bawah)
        n++;
        expect(r.col, `${h.id} collider`).toBeCloseTo(2, 1);
        expect(Math.abs(r.vis - r.col), `${h.id} soffit ${x}`).toBeLessThan(0.05);
      }
    }
    expect(n).toBeGreaterThanOrEqual(12);
  });
  it('lis genteng puncak tembok (roofCap) & atap rumah: tidak tembus dari bawah/samping', () => {
    for (const b of AR_BOXES.filter(q => q.style === 'a_wall' && arColShape(q))) {
      LOCAL = localMesh(b);
      const [x0, , z0] = b.min, [x1, y1, z1] = b.max, alongZ = z1 - z0 >= x1 - x0;
      // sinar mendatar tepat di bawah bubungan, sejajar sumbu pendek (melintasi lereng lis): kena lereng (visual & collider sama)
      const y = y1 - 0.12, mid = alongZ ? (z0 + z1) / 2 : (x0 + x1) / 2;
      const o = alongZ ? new THREE.Vector3(x0 - 2, y, mid) : new THREE.Vector3(mid, y, z0 - 2), d = alongZ ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1);
      const L = 2 + (alongZ ? x1 - x0 : z1 - z0), r = pair(o, d, L);
      if (r.col < 0.02) continue;                                       // titik asal di dalam balok tetangga (ambang gerbang)
      expect(r.col, `${b.id} collider`).toBeLessThan(L);
      expect(Math.abs(r.vis - r.col), `${b.id} lis`).toBeLessThan(0.05);
    }
  });
});
