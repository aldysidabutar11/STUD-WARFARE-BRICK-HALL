// tests/apex.test.ts — denah, elevasi, VTOL, hangar reaktor, nav & garis pandang Apex Skyport (pangkalan helipad di puncak pencakar
// langit, map TDM + Bomb Mission ke-4; adaptasi dokumen pengguna). Collider = AP_BOXES + ramp convexHull + hull (pilar reaktor, nacelle
// & hidung VTOL) + pagar miring + dinding keliling BARRIER persis seperti di game (apexColliders → Rapier).
import { beforeAll, describe, expect, it } from 'vitest';
import { physics } from '../src/physics/Physics';
import { NavGraph } from '../src/world/NavGraph';
import { distToBoxXZ, stairFrame, stairHeightAt, type Box } from '../src/world/MapData';
import {
  AP_BARRIERS, AP_BOMB_SPAWNS, AP_BOUNDS, AP_BOXES, AP_D2, AP_ENV_PROBE, AP_GLASS, AP_HULLS, AP_LEVELS, AP_MENU_CAM, AP_PRACTICE, AP_SITES,
  AP_SLOPED_RAILS, AP_SPAWNS, AP_STAIRS, NACELLES, REACTORS, apColShape, apRailParts, apSurfaceAt, apZoneName, toD2, toGame,
} from '../src/world/maps/apex/layout';
import { AP_LANES, AP_NAV, _mirrorId } from '../src/world/maps/apex/nav';
import { apexColliders } from '../src/world/maps/apex/colliders';
import { removeColliders } from '../src/world/maps/shared';
import { QUERY } from '../src/physics/groups';
import { siteAt } from '../src/game/BombRules';
import * as THREE from 'three';
import { Geo } from '../src/world/maps/steelyard/visual/geo';
import { emitApex } from '../src/world/maps/apex/visual/emit';
import { D2_ROT_Y } from '../src/world/maps/apex/layout';
import { CFG } from '../src/config/gameConfig';
import { XCFG } from '../src/config/extraConfig';
import { PlayerController, type MoveIntent } from '../src/entities/PlayerController';
import { zFights, zfText } from './geoCheck';

const LEVELS = [...AP_LEVELS];
/** Penghalang badan karakter di lantai `lvl` (pita 0.6–4.9 di atas lantai), tanpa lantai/pelat di bawahnya. */
const bodyAt = (lvl: number) => AP_BOXES.filter(b => b.min[1] < lvl + 4.9 && b.max[1] > lvl + 0.6 && !(b.max[1] <= lvl + 0.05));
const BODY: Record<number, Box[]> = Object.fromEntries(LEVELS.map(l => [l, bodyAt(l)]));
const nearestLvl = (y: number) => LEVELS.reduce((p, l) => (Math.abs(l - y) < Math.abs(p - y) ? l : p), 0);
/** Bentuk cembung tegak (pilar reaktor, nacelle) sebagai lingkaran game + rentang tinggi. */
const ROUND = [...REACTORS, ...NACELLES].map(r => { const [x, z] = toGame(r.x, r.z); return { id: r.id, x, z, r: r.r, y0: r.y0, y1: r.y1 }; });
const clearance = (x: number, z: number, lvl: number) => {
  let m = Infinity, who = '';
  const L = nearestLvl(lvl);
  for (const b of BODY[L]) { const d = distToBoxXZ(b, x, z); if (d < m) { m = d; who = b.id; } }
  for (const c of ROUND) if (c.y0 < L + 4.9 && c.y1 > L + 0.6) { const d = Math.hypot(x - c.x, z - c.z) - c.r; if (d < m) { m = d; who = c.id; } }
  return { m, who };
};
function segBoxDist(ax: number, az: number, bx: number, bz: number, b: Box): number {
  let best = Infinity;
  for (let i = 0; i <= 64; i++) { const t = i / 64; best = Math.min(best, distToBoxXZ(b, ax + (bx - ax) * t, az + (bz - az) * t)); }
  return best;
}
const r2 = (v: number) => Math.round(v * 100) / 100;
const down = (x: number, y: number, z: number, max: number): number | null => {
  const d = physics.raycast({ x, y, z }, { x: 0, y: -1, z: 0 }, max);
  return d < 0 ? null : d;
};
const up = (x: number, y: number, z: number, max: number): number | null => {
  const d = physics.raycast({ x, y, z }, { x: 0, y: 1, z: 0 }, max);
  return d < 0 ? null : d;
};
/** Lantai di (x, z) setinggi `lvl` (raycast dari lvl + 2.5). */
const floorAt = (x: number, z: number, lvl: number) => { const d = down(x, lvl + 2.5, z, 3.5); return d !== null && Math.abs(2.5 - d) < 0.06; };
const RED = AP_SPAWNS.red.ground, BLUE = AP_SPAWNS.blue.ground, BOMB_BLUE = AP_BOMB_SPAWNS.blue!.ground;
const SPAWN_ZONE = { blue: 'Gudang Logistik', red: 'Bunker Komando' } as const;
const floorBelow = (y: number) => LEVELS.filter(l => l <= y + 1e-6).pop() ?? -5;
const G = (x: number, y: number, z: number): [number, number, number] => { const [gx, gz] = toGame(x, z); return [gx, y, gz]; };

let cols: ReturnType<typeof apexColliders>;
beforeAll(async () => {
  await physics.init();
  cols = apexColliders();
  physics.world.step();
});

describe('Apex Skyport — balok & tinggi cover', () => {
  it('putaran D2 → game: Merah Z+, Biru Z−, menara +X, hangar −X; toD2 ∘ toGame = identitas', () => {
    expect(toGame(-80, 0)).toEqual([0, 80]);
    expect(toGame(0, 44)[0]).toBe(44);
    expect(toD2(...toGame(12.5, -7))).toEqual([12.5, -7]);
  });
  it('balok valid: min < max, id unik, di dalam batas (±60 × ±88)', () => {
    const ids = new Set<string>();
    for (const b of AP_BOXES) {
      for (let i = 0; i < 3; i++) expect(b.min[i], b.id).toBeLessThan(b.max[i]);
      expect(ids.has(b.id), b.id).toBe(false); ids.add(b.id);
      expect(b.min[0]).toBeGreaterThanOrEqual(-60); expect(b.max[0]).toBeLessThanOrEqual(60);
      expect(b.min[2]).toBeGreaterThanOrEqual(-88); expect(b.max[2]).toBeLessThanOrEqual(88);
    }
  });
  it('tidak ada dua balok yang tumpang-tindih (volume > 0.01 u³) — tidak ada z-fighting', () => {
    const bad: string[] = [];
    for (let i = 0; i < AP_BOXES.length; i++) for (let k = i + 1; k < AP_BOXES.length; k++) {
      const a = AP_BOXES[i], b = AP_BOXES[k];
      const o = [0, 1, 2].map(j => Math.min(a.max[j], b.max[j]) - Math.max(a.min[j], b.min[j]));
      if (o.every(v => v > 0.01)) bad.push(`${a.id} ∩ ${b.id}`);
    }
    expect(bad).toEqual([]);
  });
  it('tinggi pelindung relatif lantainya (hangar −5, dek 0, kabin 0.3, menara 6) menghindari pita GDD §4.4 (2.95–3.75 & 4.25–5.05)', () => {
    const bad: string[] = [];
    const band = (h: number) => (h > 2.95 && h < 3.75) || (h > 4.25 && h < 5.05);
    for (const b of AP_BOXES.filter(q => q.cat === 'cover' || q.cat === 'rail')) {
      const h = b.max[1] - floorBelow(b.min[1]);
      if (band(h)) bad.push(`${b.id} ${r2(h)}`);
    }
    // dinding VTOL 5.2 di atas kabin / 5.5 di atas dek, pilar reaktor setinggi atap
    expect(bad).toEqual([]);
  });
  it('ukuran = 2× dokumen (88 × 60 → 176 × 120 u, ±63 × 43 m) — sekelas Candi Arunika / Lembah Lonceng', () => {
    expect(AP_BOUNDS.x[1] - AP_BOUNDS.x[0]).toBe(120);
    expect(AP_BOUNDS.z[1] - AP_BOUNDS.z[0]).toBe(176);
  });
});

describe('Apex Skyport — elevasi, tangga, VTOL, hangar', () => {
  it('10 ramp: tangga hangar 17.4°, terowongan 14°, ramp menara & skybridge 18.4° (dokumen 26.6–33.7° sebelum ×2), ramp VTOL landai, baji pintu samping 14°', () => {
    const deg = (id: string) => {
      const f = stairFrame(AP_STAIRS.find(s => s.id === id)!);
      return Math.atan2(f.y1 - f.y0, Math.abs(f.top - f.foot)) * 180 / Math.PI;
    };
    expect(AP_STAIRS.length).toBe(10);
    expect(deg('R_BW')).toBeCloseTo(17.4, 1);
    expect(deg('R_TW')).toBeCloseTo(14.0, 1);
    expect(deg('R_VD')).toBeCloseTo(14.0, 1);
    expect(deg('R_NW')).toBeCloseTo(18.4, 1);
    expect(deg('R_SKE')).toBeCloseTo(18.4, 1);
    for (const s of AP_STAIRS) expect(deg(s.id), s.id).toBeLessThanOrEqual(18.5);
  });
  it('raycast turun di tengah tiap ramp mengenai permukaan miring', () => {
    for (const s of AP_STAIRS) {
      const f = stairFrame(s), x = (f.x[0] + f.x[1]) / 2, z = (f.z[0] + f.z[1]) / 2, want = stairHeightAt(f, x, z);
      const hit = down(x, want + 2, z, 4);
      expect(hit, s.id).not.toBeNull();
      expect(Math.abs(want + 2 - hit! - want), s.id).toBeLessThan(0.05);
    }
  });
  it('3 tier: lantai hangar −5, dek 0, menara/skybridge 6; ruang bawah menara & skybridge 5.4 (dokumen) — karakter 5.0 lewat', () => {
    expect(floorAt(...pick(G(0, 0, -47)), -5)).toBe(true);        // zona B
    expect(floorAt(...pick(G(-30, 0, 10)), 0)).toBe(true);       // helipad
    for (const [x, z] of [[-36, 43], [0, 49], [36, 43]] as const) {
      const [gx, , gz] = G(x, 0, z);
      expect(floorAt(gx, gz, 6), `${x},${z} lantai 6`).toBe(true);
      expect(floorAt(gx, gz, 0), `${x},${z} dek di bawah`).toBe(true);
      expect(r2(up(gx, 0.05, gz, 10)! + 0.05), `${x},${z} ruang kepala`).toBe(5.4);
    }
  });
  it('drop catwalk → lantai hangar 5 u ≤ batas aman jatuh GDD 7.5 (lompat: 5 + 1.383 < 7.5); celah pagar drop X −10…10 (D2)', () => {
    const [gx, , gz] = G(0, 0, -29);
    expect(floorAt(gx, gz, 0)).toBe(true);
    const [px, , pz] = G(0, 0, -31);
    expect(floorAt(px, pz, -5)).toBe(true);
    expect(0 - AP_LEVELS[0]).toBe(5);
    expect(5 + 1.383).toBeLessThan(CFG.player.fallSafeHeight);
    // pagar catwalk 1.2 menutup tepi kecuali celah drop
    const rails = AP_BOXES.filter(b => b.id.startsWith('CAT_R'));
    expect(rails.length).toBe(4);
    expect(physics.losBlocked(...G(0, 0.6, -28), ...G(0, 0.6, -32))).toBe(false);
    expect(physics.losBlocked(...G(-20, 0.6, -28), ...G(-20, 0.6, -32))).toBe(true);
  });
  it('kabin VTOL: lantai 0.3, ruang dalam 5.2 (> 5.0, dokumen), pintu samping Utara & ramp kargo Timur tembus, sayap di atas 6.0', () => {
    const [cx, , cz] = G(4, 0, 2);
    expect(floorAt(cx, cz, 0.3)).toBe(true);
    expect(r2(up(cx, 0.35, cz, 8)! + 0.35)).toBe(5.5);
    expect(r2(5.5 - 0.3)).toBe(5.2);
    expect(physics.losBlocked(...G(1, 2.5, 4), ...G(1, 2.5, 12))).toBe(false);          // pintu samping
    expect(physics.losBlocked(...G(10, 2.5, 2), ...G(28, 2.5, 2))).toBe(false);         // ramp kargo
    expect(physics.losBlocked(...G(4, 2.5, 2), ...G(4, 2.5, -8))).toBe(true);           // dinding Selatan
    expect(r2(up(...G(4, 0.05, -10), 10)! + 0.05)).toBe(6);                    // bawah sayap
  });
  // QA 2026-12-02 (MAPGERAK-02): ambang pintu samping kabin 0.3 di bawah atap 5.5 → autostep Rapier tak punya ruang kepala (kapsul 5.0
  // + langkah 0.6 > 5.5) dan tepi 0.3 terlalu curam sebagai lereng (normal ±50° > 45°) → pemain & bot tertahan di luar pintu (D2 z 8.2).
  // Kini baji ambang R_VD (D2 z 8.8 → 7.6, Y 0 → 0.3, ±14°) seperti ramp kargo.
  it('pintu samping Utara kabin VTOL: kapsul pemain asli (KCC) jalan & sprint lurus dari dek ke dalam kabin TANPA lompat', () => {
    for (const x of [-0.8, 1, 2.8]) for (const sprint of [false, true]) {
      const r = walkD2([x, 0, 12], [x, 3], sprint);
      expect(r.arrived, `D2 x${x} sprint ${sprint} → berhenti di (${r2(r.x)}, ${r2(r.y)}, ${r2(r.z)})`).toBeGreaterThan(0);
      expect(r.y, `D2 x${x}`).toBeCloseTo(0.3, 1);
    }
  });
  it('bot: edge VT_DOOR_OUT ↔ VT_IN_C ditempuh lurus tanpa lompat ≤ 2 s (dulu macet ±1–5 s di luar pintu)', () => {
    const nav = new NavGraph(AP_NAV), A = nav.nodes[nav.id('VT_DOOR_OUT')], B = nav.nodes[nav.id('VT_IN_C')];
    const [ax, az] = toD2(A.x, A.z), [bx, bz] = toD2(B.x, B.z);
    for (const sprint of [false, true]) {
      const r = walkD2([ax, A.level, az], [bx, bz], sprint);
      expect(r.arrived, `masuk sprint ${sprint} → (${r2(r.x)}, ${r2(r.y)}, ${r2(r.z)})`).toBeGreaterThan(0);
      expect(r.arrived).toBeLessThanOrEqual(2);
      const back = walkD2([bx, B.level, bz], [ax, az], sprint);
      expect(back.arrived, `keluar sprint ${sprint}`).toBeGreaterThan(0);
      expect(back.arrived).toBeLessThanOrEqual(2);
    }
  });
  it('hangar B tertutup: dinding Utara 3 pintu, atap dengan 2 skylight di atas pilar reaktor; pilar reaktor 7.2 lebar menembus skylight', () => {
    for (const x of [-30, 0, 30]) expect(physics.losBlocked(...G(x, 2.5, -19), ...G(x, 2.5, -27)), `pintu ${x}`).toBe(false);
    for (const x of [-17, 17]) expect(physics.losBlocked(...G(x, 2.5, -19), ...G(x, 2.5, -27)), `dinding ${x}`).toBe(true);
    for (const r of REACTORS) {
      const [gx, gz] = toGame(r.x, r.z);
      expect(up(gx + 4.5, -4.9, gz, 20), r.id).toBeNull();                      // skylight terbuka di samping pilar
      expect(down(gx, 20, gz, 30)).toBeCloseTo(20 - r.y1, 1);
    }
    expect(r2(up(...G(0, -4.95, -47), 20)! - 4.95)).toBe(7.6);        // atap hangar di atas zona B
  });
  it('kaca panoramik: 8 panel 80 HP (4 ATC + 4 Kantor Operasi) di atas konsol 2.4 sampai atap; konsol tak bisa dilompati', () => {
    expect(AP_GLASS.length).toBe(8);
    for (const g of AP_GLASS) { expect(g.hp).toBe(80); expect(g.min[1]).toBe(8.4); expect(g.max[1]).toBe(12); }
    const con = AP_BOXES.filter(b => b.style === 'x_console');
    expect(con.length).toBe(2);
    for (const c of con) expect(r2(c.max[1] - 6)).toBe(2.4);
    expect(2.4).toBeGreaterThan(1.383 + CFG.kcc.autostepHeight);
  });
  it('pembatas keliling grup BARRIER (peluru & garis pandang tembus) + pagar 1.2', () => {
    expect(AP_BARRIERS.length).toBe(4);
    expect(physics.losBlocked(0, 10, 80, 0, 10, 95)).toBe(false);
    expect(AP_BOXES.filter(b => b.id.startsWith('PR_')).length).toBe(7);
  });
});

/** (x, y, z) → (x, z) untuk helper berargumen (x, z). */
function pick(p: [number, number, number]): [number, number] { return [p[0], p[2]]; }

/** Kapsul pemain ASLI (PlayerController + KCC Rapier) berjalan/sprint lurus dari titik D2 `from` [x, y, z] menuju D2 `to` [x, z] tanpa
 *  lompat (arah diperbarui tiap tick seperti setir bot). arrived = detik sampai ≤ 0.4 u dari tujuan (−1 = tidak sampai dalam `secs`). */
function walkD2(from: [number, number, number], to: [number, number], sprint: boolean, secs = 3) {
  const [gx, gy, gz] = G(...from), [tx, tz] = toGame(to[0], to[1]);
  const c = new PlayerController(990, gx, gy, gz);
  c.quiet = true;
  c.teleport(gx, gy + 0.05, gz);
  const it: MoveIntent = { ix: 0, iz: 0, yaw: 0, jump: false, sprint, crouch: false, ads: false, cooking: false, wantFire: false, speedMult: 1 };
  for (let i = 0; i < 20; i++) { c.fixedUpdate(1 / 60, it, false); c.syncCollider(); }     // mendarat dulu
  let arrived = -1;
  for (let i = 1; i <= secs * 60; i++) {
    const dx = tx - c.pos.x, dz = tz - c.pos.z;
    if (Math.hypot(dx, dz) < 0.4) { arrived = i / 60; break; }
    it.yaw = Math.atan2(-dx, -dz); it.iz = 1;
    c.fixedUpdate(1 / 60, it, false); c.syncCollider();
  }
  const [x, z] = toD2(c.pos.x, c.pos.z), y = c.pos.y;
  c.dispose();
  return { x, y, z, arrived };
}

describe('Apex Skyport — spawn & zona bom', () => {
  it('TDM: 5 slot per tim di dalam bunker, ≥ 1.2 u dari penghalang, spasi ≥ 4, simetris', () => {
    for (const [slots, zone] of [[RED, 'Bunker Komando'], [BLUE, 'Gudang Logistik']] as const) {
      expect(slots.length).toBe(5);
      for (const [x, y, z] of slots) {
        expect(apZoneName(x, y, z)).toBe(zone);
        expect(clearance(x, z, 0).m, `${x},${z} ← ${clearance(x, z, 0).who}`).toBeGreaterThanOrEqual(1.2);
        expect(floorAt(x, z, 0)).toBe(true);
      }
      for (let i = 0; i < slots.length; i++) for (let k = i + 1; k < slots.length; k++)
        expect(Math.hypot(slots[i][0] - slots[k][0], slots[i][2] - slots[k][2])).toBeGreaterThanOrEqual(4);
    }
    for (let i = 0; i < 5; i++) { expect(RED[i][0]).toBe(BLUE[i][0]); expect(RED[i][2]).toBe(-BLUE[i][2]); }
  });
  it('Bomb Mission: 5 slot bertahan di dek Timur (Z−), bebas penghalang, tidak terlihat slot penyerang', () => {
    expect(BOMB_BLUE.length).toBe(5);
    for (const [x, y, z] of BOMB_BLUE) {
      expect(z).toBeLessThan(0);
      expect(clearance(x, z, 0).m, `${x},${z} ← ${clearance(x, z, 0).who}`).toBeGreaterThanOrEqual(1.2);
      expect(floorAt(x, z, 0)).toBe(true);
      for (const [rx, ry, rz] of RED) expect(physics.losBlocked(rx, ry + 4.4, rz, x, y + 3.2, z)).toBe(true);
    }
  });
  it('zona A (kabin VTOL + landasan) & B (lantai hangar) — test vector dokumen §8.2: tanam di kabin & lantai reaktor sah', () => {
    expect(AP_SITES.map(s => s.id)).toEqual(['A', 'B']);
    expect(siteAt(...G(2, 0.3, 1), AP_SITES)).toBe('A');                 // dokumen (2, 0.3, 1) × 2 tetap di kabin
    expect(siteAt(...G(4, 0.3, 2), AP_SITES)).toBe('A');
    expect(siteAt(...G(0, -5, -47), AP_SITES)).toBe('B');                // dokumen (0, −5, −23.5) × 2
    expect(siteAt(...G(7, -5, -47), AP_SITES)).toBe('B');
    expect(siteAt(...G(-60, 0, 0), AP_SITES)).toBeNull();
    for (const s of AP_SITES) {
      const [x, y, z] = s.botPlant;
      expect(x).toBeGreaterThan(s.min[0]); expect(x).toBeLessThan(s.max[0]);
      expect(z).toBeGreaterThan(s.min[2]); expect(z).toBeLessThan(s.max[2]);
      expect(clearance(x, z, y).m, s.id).toBeGreaterThanOrEqual(1.2);
      expect(floorAt(x, z, y), s.id).toBe(true);
    }
  });
  it('jarak tempuh Bomb Mission: bertahan (slot maju) jauh lebih dekat ke kedua zona daripada penyerang (bunker Barat)', () => {
    const nav = new NavGraph(AP_NAV), path: number[] = [];
    const len = (from: [number, number, number], to: string) => {
      const a = nav.nearest(from[0], from[1], from[2]);
      expect(nav.findPath(a, nav.id(to), false, path)).toBe(true);
      let L = Math.hypot(nav.nodes[a].x - from[0], nav.nodes[a].z - from[2]);
      for (let i = 1; i < path.length; i++) L += Math.hypot(nav.nodes[path[i]].x - nav.nodes[path[i - 1]].x, nav.nodes[path[i]].z - nav.nodes[path[i - 1]].z);
      return L;
    };
    const avg = (slots: [number, number, number][], to: string) => slots.reduce((s, p) => s + len(p, to), 0) / slots.length;
    const plant = (id: 'A' | 'B') => { const p = AP_SITES.find(s => s.id === id)!.botPlant; return nav.nodes[nav.nearest(p[0], p[1], p[2])].id; };
    const attA = avg(RED, plant('A')), attB = avg(RED, plant('B')), defA = avg(BOMB_BLUE, plant('A')), defB = avg(BOMB_BLUE, plant('B'));
    const tdmA = avg(BLUE, plant('A'));
    console.log(`[apex] jarak (u): penyerang A ${attA.toFixed(0)} B ${attB.toFixed(0)} · bertahan A ${defA.toFixed(0)} B ${defB.toFixed(0)} · TDM Biru A ${tdmA.toFixed(0)}`);
    // bertahan tiba ±4.5 s lebih dulu di kedua zona (sprint 11.48 u/s); dokumen asli: 0.5–0.7 s
    expect(attA / defA).toBeGreaterThan(1.6);
    expect(attB / defB).toBeGreaterThan(1.4);
    expect((attA - defA) / 11.48).toBeGreaterThan(4);
    expect((attB - defB) / 11.48).toBeGreaterThan(4);
    expect(Math.abs(tdmA - attA)).toBeLessThan(15);                     // TDM ±simetris (kabin VTOL: pintu samping Merah vs ramp Biru)
  });
});

describe('Apex Skyport — navigasi', () => {
  const nav = new NavGraph(AP_NAV);
  it('semua node di ruang bebas (≥ 0.9 u dari penghalang lantainya) & di dalam batas; lantai node = pijakan sebenarnya', () => {
    const bad: string[] = [];
    for (const n of nav.nodes) {
      const c = clearance(n.x, n.z, n.level);
      if (c.m < 0.9) bad.push(`${n.id} ${r2(c.m)} ← ${c.who}`);
      if (!floorAt(n.x, n.z, n.level)) bad.push(`${n.id} pijakan ${r2(n.level + 2.5 - (down(n.x, n.level + 2.5, n.z, 3.5) ?? 99))}`);
      expect(n.x).toBeGreaterThan(AP_BOUNDS.x[0]); expect(n.x).toBeLessThan(AP_BOUNDS.x[1]);
      expect(n.z).toBeGreaterThan(AP_BOUNDS.z[0]); expect(n.z).toBeLessThan(AP_BOUNDS.z[1]);
    }
    expect(bad).toEqual([]);
  });
  it('edge datar bebas selebar kapsul (sapuan 2D ≥ 0.85 u, pintu ≥ 0.7) & raycast Rapier lutut/dada/kepala bebas', () => {
    const bad: string[] = [];
    for (const e of nav.edges) {
      const A = nav.nodes[e.a], B = nav.nodes[e.b];
      if (e.kind === 'stair' || e.kind === 'drop') continue;
      for (const b of BODY[nearestLvl(A.level)]) {
        const d = segBoxDist(A.x, A.z, B.x, B.z, b);
        if (d < (e.kind === 'door' ? 0.7 : 0.85)) bad.push(`${A.id}↔${B.id} ${r2(d)} ← ${b.id}`);
      }
      for (const h of [1.0, 2.5, 4.4]) if (physics.losBlocked(A.x, A.y + h, A.z, B.x, B.y + h, B.z)) bad.push(`${A.id}↔${B.id} ray ${h}`);
      // selebar kapsul: dua sinar sejajar ±0.8 setinggi lutut (pilar oktagon tidak ikut sapuan balok)
      const dx = B.x - A.x, dz = B.z - A.z, l = Math.hypot(dx, dz) || 1, ox = -dz / l * 0.8, oz = dx / l * 0.8;
      for (const s of [-1, 1]) if (physics.losBlocked(A.x + ox * s, A.y + 1, A.z + oz * s, B.x + ox * s, B.y + 1, B.z + oz * s)) bad.push(`${A.id}↔${B.id} lebar ${s}`);
    }
    expect(bad).toEqual([]);
  });
  it('NavGraph.validate tanpa peringatan; graf terhubung dua arah tanpa drop; 1 drop catwalk → hangar', () => {
    expect(nav.validate((ax, ay, az, bx, by, bz) => physics.losBlocked(ax, ay, az, bx, by, bz))).toEqual([]);
    const path: number[] = [];
    for (let i = 0; i < nav.nodes.length; i++) {
      expect(nav.findPath(0, i, false, path), nav.nodes[i].id).toBe(true);
      expect(nav.findPath(i, 0, false, path), nav.nodes[i].id).toBe(true);
    }
    expect(nav.dropCount).toBe(1);
    expect([...nav.dropInfo.values()]).toEqual(['B_DROP_MAT']);
  });
  it('nearest memilih node di lantai yang sama (hangar −5, dek 0 di bawah menara, menara 6, kabin 0.3)', () => {
    const lv = (x: number, y: number, z: number) => { const [gx, gz] = toGame(x, z); return nav.nodes[nav.nearest(gx, y, gz)].level; };
    expect(lv(0, -5, -47)).toBe(-5);
    expect(lv(-36, 0, 44)).toBe(0);
    expect(lv(-36, 6, 44)).toBe(6);
    expect(lv(0, 6, 46)).toBe(6);
    expect([0, 0.3]).toContain(lv(4, 0.3, 2));
  });
  it('jalur bot: 3 lane berbobot dokumen (helipad .40 / utara .30 / hangar .30), rute tersambung, berakhir di setengah lawan', () => {
    expect(AP_LANES.map(l => l.id).sort()).toEqual(['hangar', 'north', 'pad']);
    expect(AP_LANES.reduce((s, l) => s + l.weight, 0)).toBeCloseTo(1, 6);
    expect(XCFG.bots.lanesApex).toEqual({ pad: 0.40, north: 0.30, hangar: 0.30 });
    const path: number[] = [];
    for (const l of AP_LANES) for (const own of ['S', 'N'] as const) for (let k = 0; k < 8; k++) {
      const r = l.route(own);
      for (const id of r) expect(nav.byId.has(id), `${l.id} ${own} ${id}`).toBe(true);
      for (let i = 1; i < r.length; i++) expect(nav.findPath(nav.id(r[i - 1]), nav.id(r[i]), false, path), `${l.id} ${r[i - 1]}→${r[i]}`).toBe(true);
      const last = nav.nodes[nav.id(r[r.length - 1])];
      expect(last.side, `${l.id} ${own}`).not.toBe(own);
      expect(last.side, `${l.id} ${own}`).not.toBe('C');
    }
    expect(_mirrorId('AT_IN_W')).toBe('OF_IN_E');
    expect(_mirrorId('RS_VNE')).toBe('BS_VNE');
    expect(_mirrorId('SK_SE_TOP')).toBe('SK_SW_TOP');
    expect(_mirrorId('VT_IN_E')).toBe('VT_IN_E');
  });
});

describe('Apex Skyport — garis pandang', () => {
  const nav = new NavGraph(AP_NAV);
  it('TIDAK ADA node nav di luar bunker yang melihat slot spawn TDM (mata berdiri → dada & kepala)', () => {
    const bad: string[] = [];
    for (const [slots, zone] of [[BLUE, SPAWN_ZONE.blue], [RED, SPAWN_ZONE.red]] as const) {
      for (const [x, y, z] of slots) for (const n of nav.nodes) {
        if (apZoneName(n.x, n.y, n.z) === zone) continue;
        for (const h of [2.5, 4.4]) if (!physics.losBlocked(n.x, n.y + 4.4, n.z, x, y + h, z)) { bad.push(`${zone} ${x},${z} ← ${n.id}`); break; }
      }
    }
    expect(bad).toEqual([]);
  });
  it('grid pijakan 2 u di SEMUA tier (hangar, dek termasuk bawah menara, kabin VTOL, menara & skybridge) tidak melihat slot TDM mana pun', () => {
    const bad: string[] = [];
    for (let x = AP_BOUNDS.x[0] + 1; x < AP_BOUNDS.x[1]; x += 2) for (let z = AP_BOUNDS.z[0] + 1; z < AP_BOUNDS.z[1]; z += 2) {
      for (const y of LEVELS) {
        if (!floorAt(x, z, y) || clearance(x, z, y).m < 0.8) continue;
        for (const [slots, team] of [[BLUE, 'blue'], [RED, 'red']] as const) {
          if (apZoneName(x, y, z) === SPAWN_ZONE[team]) continue;
          for (const [sx, sy, sz] of slots) for (const h of [2.5, 4.4])
            if (!physics.losBlocked(x, y + 4.4, z, sx, sy + h, sz)) bad.push(`${team} ${sx},${sz} ← ${x},${y},${z}`);
        }
      }
    }
    expect(bad.slice(0, 20)).toEqual([]);
  });
});

// laporan pengguna 2026-11-30: ambang pintu terowongan hangar bolong, ramp terowongan Timur & ramp VTOL tak terlihat (muka terbalik)
describe('Apex Skyport — tanpa lubang', () => {
  it('ambang 2 pintu terowongan hangar (D2 X ±46…±48) berlantai −5; jalan dari lantai hangar ke parit tanpa turun', () => {
    for (const sx of [-1, 1]) for (const z of [-55, -52, -49]) {
      const [gx, gz] = toGame(sx * 47, z);
      expect(floorAt(gx, gz, -5), `ambang ${sx < 0 ? 'Barat' : 'Timur'} ${z}`).toBe(true);
      const [ax, az] = toGame(sx * 44, z), [bx, bz] = toGame(sx * 49, z);
      expect(physics.losBlocked(ax, -4.6, az, bx, -4.6, bz), `lutut ${z}`).toBe(false);
    }
  });
  it('grid 0.5 u semua tier: 0 void, 0 celah antar-lantai, lantai collider = lantai visual, 0 muka visual terbalik', () => {
    const g = new Geo();
    g.pushAt(0, 0, 0, D2_ROT_Y); emitApex(g); g.pop();
    const SKIP = new Set(['glass', 'glow', 'screen', 'sign', 'decalPad', 'decalA', 'decalB', 'reactor']);
    const CELL = 0.5, [x0, x1] = AP_BOUNDS.x, [z0, z1] = AP_BOUNDS.z, NX = Math.round((x1 - x0) / CELL), NZ = Math.round((z1 - z0) / CELL);
    const vis: number[][] = Array.from({ length: NX * NZ }, () => []);
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
    let inverted = 0;
    for (const k of g.keys()) {
      if (SKIP.has(k)) continue;
      const geo = g.geometry(k)!, pos = geo.attributes.position, nrm = geo.attributes.normal, idx = geo.index!;
      for (let t = 0; t < idx.count; t += 3) {
        a.fromBufferAttribute(pos, idx.getX(t)); b.fromBufferAttribute(pos, idx.getX(t + 1)); c.fromBufferAttribute(pos, idx.getX(t + 2));
        n.crossVectors(e1.subVectors(b, a), e2.subVectors(c, a));
        const len = n.length(); if (len < 1e-9) continue; n.divideScalar(len);
        if (n.dot(e1.fromBufferAttribute(nrm, idx.getX(t))) < -0.5) inverted++;
        if (n.y < 0.94) continue;                                     // lantai datar & ramp landai
        const d = (b.z - c.z) * (a.x - c.x) + (c.x - b.x) * (a.z - c.z);
        if (Math.abs(d) < 1e-12) continue;
        for (let i = Math.max(0, Math.floor((Math.min(a.x, b.x, c.x) - x0) / CELL)); i <= Math.min(NX - 1, Math.floor((Math.max(a.x, b.x, c.x) - x0) / CELL)); i++)
          for (let j = Math.max(0, Math.floor((Math.min(a.z, b.z, c.z) - z0) / CELL)); j <= Math.min(NZ - 1, Math.floor((Math.max(a.z, b.z, c.z) - z0) / CELL)); j++) {
            const px = x0 + (i + 0.5) * CELL, pz = z0 + (j + 0.5) * CELL;
            const w1 = ((b.z - c.z) * (px - c.x) + (c.x - b.x) * (pz - c.z)) / d, w2 = ((c.z - a.z) * (px - c.x) + (a.x - c.x) * (pz - c.z)) / d, w3 = 1 - w1 - w2;
            if (w1 >= -1e-6 && w2 >= -1e-6 && w3 >= -1e-6) vis[i * NZ + j].push(w1 * a.y + w2 * b.y + w3 * c.y);
          }
      }
    }
    const bad: string[] = [];
    for (let i = 0; i < NX; i++) for (let j = 0; j < NZ; j++) {
      const x = x0 + (i + 0.5) * CELL, z = z0 + (j + 0.5) * CELL;
      if (down(x, 30, z, 60) === null) { bad.push(`void ${x},${z}`); continue; }
      for (const L of LEVELS) {
        const d = down(x, L + 2.5, z, 3.5), col = d !== null && Math.abs(d - 2.5) < 0.06, inside = d === 0;
        const below = d === null || L + 2.5 - d < L - 0.6, visF = vis[i * NZ + j].some(y => Math.abs(y - L) < 0.12);
        const tag = `${L} D2 ${toD2(x, z).map(v => v.toFixed(1)).join(',')}`;
        if (col && !visF) bad.push(`lantai tak terlihat ${tag}`);
        if (visF && below && !inside) bad.push(`lantai visual tanpa collider ${tag}`);
        if (below && !inside && ((floorAt(x - 1.25, z, L) && floorAt(x + 1.25, z, L)) || (floorAt(x, z - 1.25, L) && floorAt(x, z + 1.25, L))))
          bad.push(`celah ${tag}`);
      }
    }
    expect(inverted).toBe(0);
    expect(bad.slice(0, 12)).toEqual([]);
  }, 60000);
});

describe('Apex Skyport — visual = collider (sinar muka depan vs Rapier)', () => {
  // permukaan TERLIHAT = muka depan mesh visual (muka belakang di-cull seperti di layar); collider = Rapier STATIC
  let VIS: THREE.Mesh[] | null = null;
  const vis = () => {
    if (VIS) return VIS;
    const g = new Geo();
    g.pushAt(0, 0, 0, D2_ROT_Y); emitApex(g); g.pop();
    const SKIP = new Set(['glass', 'glow', 'screen', 'sign', 'decalPad', 'decalA', 'decalB', 'reactor']);
    const mat = new THREE.MeshBasicMaterial({ side: THREE.FrontSide });
    VIS = g.keys().filter(k => !SKIP.has(k)).map(k => { const m = new THREE.Mesh(g.geometry(k)!, mat); m.updateMatrixWorld(true); return m; });
    return VIS;
  };
  const rc = new THREE.Raycaster();
  /** Sinar D2 (titik & arah dokumen×2) → jarak permukaan visual terlihat & collider (Infinity bila tidak kena dalam `max`). */
  const pair = (o: [number, number, number], d: [number, number, number], max = 40) => {
    const [ox, oy, oz] = G(o[0], o[1], o[2]), len = Math.hypot(d[0], d[1], d[2]);
    const dir = new THREE.Vector3(d[2] / len, d[1] / len, -d[0] / len);
    rc.set(new THREE.Vector3(ox, oy, oz), dir); rc.near = 0; rc.far = max;
    const h = rc.intersectObjects(vis(), false)[0];
    const c = physics.raycastNormal({ x: ox, y: oy, z: oz }, dir, max, QUERY.LOS);
    // cos = |sinar · normal collider|: (vis − col)·cos = jarak tegak lurus permukaan visual di belakang muka collider
    return { vis: h ? h.distance : Infinity, col: c ? c.timeOfImpact : Infinity, cos: c ? Math.abs(c.normal.x * dir.x + c.normal.y * dir.y + c.normal.z * dir.z) : 1 };
  };
  const D2B = (id: string) => AP_D2.find(b => b.id === id)!;

  it('sekat kokpit menutup kabin VTOL dari dalam (dulu muka terbalik: tembus ke helipad, hull kokpit = dinding tak terlihat)', () => {
    for (const y of [1, 2.5, 4, 5.2]) for (const z of [-2.4, 0, 2, 4, 6.4]) for (const dz of [-0.3, 0, 0.3]) {
      const r = pair([-3, y, z], [-1, 0, dz]);
      expect(r.col, `collider ${y},${z}`).toBeLessThan(5);
      expect(r.vis - r.col, `visual ${y},${z},${dz}`).toBeLessThan(0.1);
    }
  });
  it('kabin VTOL: kipas sinar dari dalam — tiap dinding/atap/lantai yang menahan juga terlihat', () => {
    let n = 0;
    for (const o of [[4, 2.6, 2], [-4, 2.6, 0], [12, 2.6, 3]] as [number, number, number][])
      for (let a = 0; a < 24; a++) for (const dy of [-0.6, -0.2, 0.2, 0.6]) {
        const d: [number, number, number] = [Math.cos((a / 24) * Math.PI * 2), dy, Math.sin((a / 24) * Math.PI * 2)];
        const r = pair(o, d, 25);
        if (r.col === Infinity) continue;                    // lewat pintu/ramp
        n++;
        // inset kosmetik ≤ 0.1 u diterima (peti tingkat atas 0.08); muka hilang/terbalik = permukaan jauh di belakang
        expect((r.vis - r.col) * r.cos, `dari ${o} arah ${d.map(v => v.toFixed(2))}`).toBeLessThan(0.12);
      }
    expect(n).toBeGreaterThan(200);
  });
  it('barrier jersey: collider hull = profil visual (dulu kotak penuh: ≤ 0.38 u udara padat di atas lereng)', () => {
    const bars = AP_D2.filter(b => b.style === 'x_barrier');
    expect(bars.length).toBe(6);
    for (const b of bars) {
      const alongZ = b.z[1] - b.z[0] > b.x[1] - b.x[0], [y0, y1] = b.y;
      for (const t of [0.2, 0.5, 0.8]) for (const h of [0.1, 0.8, 1.4, 2.0, 2.3]) for (const s of [-1, 1]) {
        const y = y0 + h;
        const o: [number, number, number] = alongZ ? [s < 0 ? b.x[0] - 2 : b.x[1] + 2, y, b.z[0] + t * (b.z[1] - b.z[0])]
          : [b.x[0] + t * (b.x[1] - b.x[0]), y, s < 0 ? b.z[0] - 2 : b.z[1] + 2];
        const r = pair(o, alongZ ? [-s, 0, 0] : [0, 0, -s], 4);
        expect(Math.abs(r.vis - r.col), `${b.id} t${t} h${h} s${s}`).toBeLessThan(0.03);
      }
      for (const u of [0.05, 0.25, 0.5, 0.75, 0.95]) {           // dari atas melintang (puncak & lereng)
        const o: [number, number, number] = alongZ ? [b.x[0] + u * (b.x[1] - b.x[0]), y1 + 1, (b.z[0] + b.z[1]) / 2]
          : [(b.x[0] + b.x[1]) / 2, y1 + 1, b.z[0] + u * (b.z[1] - b.z[0])];
        const r = pair(o, [0, -1, 0], 4);
        expect(Math.abs(r.vis - r.col), `${b.id} atas u${u}`).toBeLessThan(0.03);
      }
    }
  });
  it('truk tangki: segitiga bevel di kedua ujung tertutup (dulu lubang segitiga tembus ke langit)', () => {
    const trucks = AP_D2.filter(b => b.style === 'x_truck');
    expect(trucks.length).toBe(3);
    for (const b of trucks) {
      // titik bidik DI DALAM segitiga ujung bevel (bevel 0.6: 0.3 dari sisi panjang, 0.45 di bawah puncak — di bawah sisi miringnya)
      const alongZ = b.z[1] - b.z[0] > b.x[1] - b.x[0], y = b.y[1] - 0.45;
      for (const end of [-1, 1]) for (const side of [-1, 1]) {
        let o: [number, number, number], d: [number, number, number];
        if (alongZ) {
          const x = side < 0 ? b.x[0] + 0.3 : b.x[1] - 0.3;
          o = [x, y, end < 0 ? b.z[0] - 2 : b.z[1] + 2]; d = [0, 0, -end];
        } else {
          const z = side < 0 ? b.z[0] + 0.3 : b.z[1] - 0.3;
          o = [end < 0 ? b.x[0] - 2 : b.x[1] + 2, y, z]; d = [-end, 0, 0];
        }
        const r = pair(o, d, 4);
        expect(r.col, `${b.id} collider`).toBeCloseTo(2, 1);
        expect(Math.abs(r.vis - r.col), `${b.id} ujung ${end} sisi ${side}`).toBeLessThan(0.05);
      }
    }
  });
  it('truk tangki, konsol miring & meja: collider = visual (dulu kotak penuh: udara padat di bevel/baji/bawah daun meja)', () => {
    const check = (b: (typeof AP_D2)[number], label: string) => {
      const [x0, x1] = b.x, [y0, y1] = b.y, [z0, z1] = b.z;
      let n = 0;
      for (let i = 1; i < 10; i++) for (let j = 1; j < 10; j++) {
        // sinar dari keempat sisi (tegak lurus) di grid tinggi × panjang, dan dari atas
        const u = i / 10, v = j / 10, y = y0 + v * (y1 - y0);
        const xs = x0 + u * (x1 - x0), zs = z0 + u * (z1 - z0);
        for (const [o, d] of [
          [[x0 - 1.5, y, zs], [1, 0, 0]], [[x1 + 1.5, y, zs], [-1, 0, 0]], [[xs, y, z0 - 1.5], [0, 0, 1]], [[xs, y, z1 + 1.5], [0, 0, -1]],
          [[xs, y1 + 1, z0 + v * (z1 - z0)], [0, -1, 0]],
        ] as [[number, number, number], [number, number, number]][]) {
          const r = pair(o, d, 3);
          if ((r.col === Infinity && r.vis === Infinity) || r.col < 0.02) continue;   // titik asal di dalam balok tetangga (kabin truk)
          n++;
          // visual tidak di BELAKANG collider (lubang/udara padat); hiasan di depannya boleh: pegangan di atap truk ≤ 0.1 u,
          // 2 monitor di atas meja (0.7 u, tanpa collider — terlalu kecil untuk jadi pelindung)
          expect(r.vis - r.col, `${label} dari ${o.map(q => q.toFixed(2))} arah ${d}`).toBeLessThan(0.03);
          expect(r.col - r.vis, `${label} hiasan dari ${o.map(q => q.toFixed(2))} arah ${d}`).toBeLessThan(b.style === 'x_desk' ? 0.75 : 0.1);
        }
      }
      expect(n, label).toBeGreaterThan(200);
    };
    for (const b of AP_D2.filter(q => q.style === 'x_truck' || q.style === 'x_console' || q.style === 'x_desk')) check(b, b.id);
  }, 60000);   // raycast three tanpa BVH ke seluruh mesh visual: ±1–7 s (lambat saat suite paralel)
  it('ramp kargo VTOL: sisi baji tertutup (dulu celah 0…0.3 u di bawah tepi ramp)', () => {
    for (const x of [17, 19, 21]) for (const s of [-1, 1]) {
      const r = pair([x, 0.08, s < 0 ? -4.4 : 8.4], [0, 0, -s], 3);
      expect(r.col, `collider x${x} s${s}`).toBeCloseTo(2, 1);
      expect(Math.abs(r.vis - r.col), `ramp x${x} sisi ${s}`).toBeLessThan(0.03);
    }
  });
  it('pintu samping kabin: baji ambang tertutup (collider = visual) & lubang pintu bersih (dulu panel gelap 0.3…1.7 + garis panel melayang)', () => {
    for (const z of [7.9, 8.3, 8.6]) for (const s of [-1, 1]) {
      const r = pair([s < 0 ? -4 : 6, 0.03, z], [-s, 0, 0], 3);
      expect(r.col, `baji collider z${z} s${s}`).toBeCloseTo(2, 1);
      expect(Math.abs(r.vis - r.col), `baji z${z} sisi ${s}`).toBeLessThan(0.03);
    }
    for (const x of [-1.5, 0, 1, 2, 3, 3.6]) for (const y of [0.6, 1.2, 1.6, 3.5, 5]) {
      const r = pair([x, y, 12], [0, 0, -1], 20);
      expect(r.col, `collider x${x} y${y}`).toBeGreaterThan(10);            // menembus pintu sampai dinding Selatan kabin
      expect(Math.abs(r.vis - r.col), `lubang pintu x${x} y${y}`).toBeLessThan(0.05);
    }
  });
  it('barikade bunker: sambungan antar-peti tidak tembus pandang (dulu celah 0.04 ke ruang slot spawn)', () => {
    for (const id of ['RB_BAR', 'BB_BAR']) {
      const b = D2B(id);
      for (let k = 1; k < 8; k++) for (const y of [0.5, 3, 6]) for (const s of [-1, 1]) {
        const z = b.z[0] + k * 2.5, o: [number, number, number] = [s < 0 ? b.x[0] - 1 : b.x[1] + 1, y, z];
        const r = pair(o, [-s, 0, 0], 4);
        expect(r.col, `${id} collider`).toBeCloseTo(1, 2);
        expect(r.vis - r.col, `${id} z${z} y${y} sisi ${s}`).toBeLessThan(0.15);
      }
    }
  });
});

// QA 2026-12-02 (MAP-03, render GPU dari posisi pemain): z-fighting di ujung barikade bunker (inti gelap sebidang dengan muka ujung peti,
// terlihat tiap spawn), muka bawah sayap VTOL (tepi depan sebidang) & tutup parapet terowongan. Pindaian Node seluruh map (tests/geoCheck)
// menemukan pola yang sama di pelat lampu plafon, pita kuning anak tangga, roda truk & pendarat, garis panel VTOL & ujung kaca skybridge.
describe('Apex Skyport — tanpa z-fighting (muka sebidang beda permukaan yang terlihat)', () => {
  it('seluruh geometri statis: 0 pasangan muka sebidang (jarak < 0.008 u, searah) dari bucket/warna berbeda di ruang terbuka', () => {
    const g = new Geo();
    g.pushAt(0, 0, 0, D2_ROT_Y); emitApex(g); g.pop();
    const pr = physics.newPointProj();
    // terlihat = titik 0.03 u di depan muka bebas (tidak di dalam collider) & di dalam batas peta (muka luar dinding batas tak terlihat)
    const free = (x: number, y: number, z: number) => x >= AP_BOUNDS.x[0] && x <= AP_BOUNDS.x[1] && z >= AP_BOUNDS.z[0] && z <= AP_BOUNDS.z[1]
      && !(physics.projectPointInto({ x, y, z }, QUERY.LOS, undefined, pr) && pr.isInside);
    // papan & decal ber-polygonOffset, kaca transparan: urutan gambar tetap (bukan z-fighting)
    const zf = zFights(g, { free, skip: new Set(['sign', 'decalPad', 'decalA', 'decalB', 'glass']) });
    expect(zfText(zf)).toEqual([]);
  }, 60000);
});

describe('Apex Skyport — area, permukaan, latihan', () => {
  it('nama area & permukaan contoh', () => {
    const Z = (x: number, y: number, z: number) => apZoneName(...G(x, y, z));
    const S = (x: number, y: number, z: number) => apSurfaceAt(...G(x, y, z));
    expect(Z(-84, 0, 0)).toBe('Bunker Komando');
    expect(Z(84, 0, 0)).toBe('Gudang Logistik');
    expect(Z(-30, 0, 10)).toBe('Helipad A-01');
    expect(Z(4, 0.3, 2)).toBe('Kabin VTOL (A)');
    expect(Z(-36, 6, 44)).toBe('Menara ATC');
    expect(Z(36, 6, 44)).toBe('Kantor Operasi');
    expect(Z(0, 6, 46)).toBe('Skybridge Kaca');
    expect(Z(-36, 0, 44)).toBe('Bawah Menara');
    expect(Z(0, 0, 50)).toBe('Lorong Utara');
    expect(Z(0, -5, -47)).toBe('Hangar Reaktor (B)');
    expect(Z(0, 0, -27)).toBe('Catwalk Hangar');
    expect(Z(-60, -2.5, -52)).toBe('Terowongan Barat Daya');
    expect(Z(60, -2.5, -52)).toBe('Terowongan Tenggara');
    expect(Z(-50, 0, 0)).toBe('Dek Barat');
    expect(Z(-75, 0, 40)).toBe('Dek Barat Laut');
    expect(Z(75, 0, -40)).toBe('Dek Tenggara');
    expect(S(-30, 0, 10)).toBe('tile');           // aspal helipad
    expect(S(-50, 0, 0)).toBe('metal');           // pelat dek
    expect(S(0, -5, -47)).toBe('tile');           // beton hangar
    expect(S(-36, 6, 44)).toBe('metal');          // grating menara
    expect(S(-30.5, 4, 16.5)).toBe('wood');       // puncak peti pasokan
    expect(S(4, 1, -3.2)).toBe('metal');          // dinding VTOL
  });
  it('12 dummy latihan di titik bebas (pijakan benar); kamera menu & probe di udara', () => {
    expect(AP_PRACTICE.length).toBe(12);
    for (const [x, y, z, moving] of AP_PRACTICE) {
      if (y !== -2.5) {
        expect(clearance(x, z, y).m, `${x},${y},${z}`).toBeGreaterThanOrEqual(0.9);
        expect(floorAt(x, z, y), `${x},${y},${z}`).toBe(true);
      }
      if (moving) for (const dx of [-XCFG.practice.moverRange, XCFG.practice.moverRange])
        expect(clearance(x + dx, z, y).m, `gerak ${x + dx},${z}`).toBeGreaterThanOrEqual(0.9);
    }
    for (const p of [AP_ENV_PROBE, AP_MENU_CAM.look]) expect(physics.losBlocked(p[0], p[1], p[2], p[0] + 0.1, p[1] + 0.1, p[2] + 0.1)).toBe(false);
  });
  it('pagar miring tangga: 10, setinggi pegangan 1.1 di atas ramp', () => {
    expect(AP_SLOPED_RAILS.length).toBe(10);
    for (const r of AP_SLOPED_RAILS) expect(r.b[1] - r.a[1]).toBeGreaterThan(4.9);
  });
  it('collider dilepas tuntas', () => {
    const n = physics.world.colliders.len();
    const extra = apexColliders();
    expect(physics.world.colliders.len()).toBe(n + extra.length);
    removeColliders(extra);
    expect(physics.world.colliders.len()).toBe(n);
    // bentuk khusus (apColShape) mengganti 1 balok dengan hull/balok sebanyak bentuknya
    const shapeExtra = AP_D2.reduce((n, b) => { const sh = apColShape(b); return n + (sh ? sh.hulls.length + sh.boxes.length - 1 : 0); }, 0);
    // pagar kuning: balok utuh BARRIER (menggantikan kotak STATIC-nya) + tiang / rel STATIC (apRailParts)
    const railParts = AP_D2.filter(b => b.style === 'x_rail').reduce((n, b) => n + apRailParts(b).length, 0);
    expect(cols.length).toBe(AP_BOXES.length + shapeExtra + AP_STAIRS.length + AP_HULLS.length + AP_SLOPED_RAILS.length + AP_BARRIERS.length + railParts);
  });
});
