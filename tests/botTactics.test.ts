// tests/botTactics.test.ts — posisi taktis bot (src/entities/botTactics.ts) di collider Rapier map ASLI (Steel Yard & Brick Hall):
// cover dari ancaman, posisi baku tembak dari balik cover (sembunyi + titik intip), titik kabur dari granat. Skenario = pasangan
// node nav acak (deterministik) yang saling melihat; setiap hasil diuji ulang dengan raycast (invarian), plus porsi minimal ditemukan.
import { beforeAll, describe, expect, it } from 'vitest';
import { physics } from '../src/physics/Physics';
import { QUERY } from '../src/physics/groups';
import { CFG } from '../src/config/gameConfig';
import { XCFG } from '../src/config/extraConfig';
import { addBoxColliders, removeColliders } from '../src/world/maps/shared';
import { NavGraph } from '../src/world/NavGraph';
import type { NavTemplate } from '../src/world/maps/types';
import type { Box } from '../src/world/MapData';
import { BOXES } from '../src/world/MapData';
import { BRICKHALL_NAV } from '../src/world/maps/brickhall';
import { SY_BOXES } from '../src/world/maps/steelyard/layout';
import { SY_NAV } from '../src/world/maps/steelyard/nav';
import { costTo, coverFrom, fightSpot, fleeNode, pickStartNode, type FightSpot, type P3 } from '../src/entities/botTactics';

const EYE = CFG.player.eyeStand, EYE_C = CFG.player.eyeCrouch, H = XCFG.bots.human;
const blocked = (ax: number, ay: number, az: number, bx: number, by: number, bz: number) => physics.losBlocked(ax, ay, az, bx, by, bz);
const ground = (x: number, y: number, z: number) => {
  const d = physics.raycast({ x, y: y + 2, z }, { x: 0, y: -1, z: 0 }, 4, QUERY.LOS);
  return d < 0 ? null : y + 2 - d;
};
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Scene { name: string; boxes: Box[]; nav: NavTemplate }
const SCENES: Scene[] = [
  { name: 'Steel Yard', boxes: SY_BOXES, nav: SY_NAV },
  { name: 'Brick Hall', boxes: BOXES, nav: BRICKHALL_NAV },
];

/** Pasangan (bot, ancaman) dari node acak: jarak 12–45 u, lantai sama, saling melihat (mata ancaman → dada bot). */
function engagements(nav: NavGraph, n: number, seed: number) {
  const r = rng(seed), out: { f: P3; te: P3; tc: P3 }[] = [];
  for (let guard = 0; out.length < n && guard < n * 200; guard++) {
    const a = nav.nodes[Math.floor(r() * nav.nodes.length)], b = nav.nodes[Math.floor(r() * nav.nodes.length)];
    const d = Math.hypot(a.x - b.x, a.z - b.z);
    if (d < 12 || d > 45 || Math.abs(a.y - b.y) > 0.5) continue;
    if (blocked(b.x, b.y + EYE, b.z, a.x, a.y + 2.5, a.z)) continue;
    out.push({ f: { x: a.x, y: a.y, z: a.z }, te: { x: b.x, y: b.y + EYE, z: b.z }, tc: { x: b.x, y: b.y + 2.6, z: b.z } });
  }
  return out;
}

let physicsReady = false;
beforeAll(async () => { await physics.init(); physicsReady = true; });

describe.each(SCENES)('botTactics — $name', (sc) => {
  let nav: NavGraph;
  beforeAll(() => {
    expect(physicsReady).toBe(true);
    nav = new NavGraph(sc.nav);
  });
  /** Collider map ini saja selama satu test (map lain dilepas). */
  const withMap = (fn: () => void) => {
    const cols = addBoxColliders(sc.boxes);
    physics.world.step();
    try { fn(); } finally { removeColliders(cols); physics.world.step(); }
  };

  it('cover dari ancaman: mata jongkok tersembunyi, biaya jalur ≤ maks (GDD §11.9)', () => withMap(() => {
    const buf: number[] = [];
    let found = 0;
    const list = engagements(nav, 60, 11);
    for (const { f, te } of list) {
      const node = coverFrom(nav, blocked, f, te, XCFG.bots.coverMaxCost, EYE_C, buf);
      if (node < 0) continue;
      found++;
      const n = nav.nodes[node];
      expect(n.cover).toBe(true);
      expect(blocked(n.x, n.y + EYE_C, n.z, te.x, te.y, te.z)).toBe(true);
      expect(costTo(nav, f, node, buf)).toBeLessThanOrEqual(XCFG.bots.coverMaxCost + 1e-6);
    }
    expect(found / list.length).toBeGreaterThan(0.5);
  }));

  it('posisi baku tembak: node cover menyembunyikan, titik intip bisa menembak dada ancaman, geser bebas & berlantai', () => withMap(() => {
    const buf: number[] = [], spot: FightSpot = { node: -1, px: 0, pz: 0, stand: false, hideCrouch: false };
    const opts = { maxDist: H.fight.maxDist, offsets: H.fight.offsets, eyes: { stand: EYE, crouch: EYE_C } };
    let found = 0, stand = 0;
    const list = engagements(nav, 80, 23);
    for (const { f, te, tc } of list) {
      if (!fightSpot(nav, blocked, ground, f, te, tc, opts, spot, buf)) continue;
      found++;
      const n = nav.nodes[spot.node];
      expect(n.cover).toBe(true);
      expect(Math.hypot(n.x - f.x, n.z - f.z)).toBeLessThanOrEqual(H.fight.maxDist + 1e-6);
      expect(blocked(n.x, n.y + EYE_C, n.z, te.x, te.y, te.z)).toBe(true);                    // sembunyi (jongkok)
      expect(spot.hideCrouch).toBe(!blocked(n.x, n.y + EYE, n.z, te.x, te.y, te.z));
      if (spot.stand) {
        stand++;
        expect(blocked(n.x, n.y + EYE, n.z, tc.x, tc.y, tc.z)).toBe(false);                    // berdiri = bisa menembak
      } else {
        const off = Math.hypot(spot.px - n.x, spot.pz - n.z);
        expect(H.fight.offsets.some(o => Math.abs(o - off) < 1e-6)).toBe(true);
        expect(blocked(n.x, n.y + 1, n.z, spot.px, n.y + 1, spot.pz)).toBe(false);               // geser bebas
        const gy = ground(spot.px, n.y, spot.pz);
        expect(gy).not.toBeNull();
        expect(Math.abs(gy! - n.y)).toBeLessThanOrEqual(0.6);
        expect(blocked(spot.px, gy! + EYE, spot.pz, tc.x, tc.y, tc.z)).toBe(false);             // intip = bisa menembak
      }
      expect(costTo(nav, f, spot.node, buf)).toBeLessThanOrEqual(Math.hypot(n.x - f.x, n.z - f.z) * 1.6 + 2 + 1e-6);
    }
    console.log(`[botTactics] ${sc.name}: posisi tempur ditemukan ${found}/${list.length} (berdiri ${stand})`);
    expect(found / list.length).toBeGreaterThan(0.15);
  }));

  it('kabur dari granat: node terhalang dari titik ledak / di luar jarak aman, tidak lewat granat, jalur pendek', () => withMap(() => {
    const r = rng(5), buf: number[] = [];
    const o = { radius: H.grenade.flee, safe: H.grenade.safe, chestY: 2.5 };
    let tried = 0, found = 0, safe = 0;
    for (let i = 0; i < 200 && tried < 60; i++) {
      const a = nav.nodes[Math.floor(r() * nav.nodes.length)];
      const ang = r() * Math.PI * 2, gd = 1 + r() * 4;
      const g = { x: a.x + Math.cos(ang) * gd, y: a.y + 0.25, z: a.z + Math.sin(ang) * gd };
      const gy = ground(g.x, a.y, g.z);
      if (gy === null || Math.abs(gy - a.y) > 0.3 || blocked(a.x, a.y + 1, a.z, g.x, g.y + 0.5, g.z)) continue;  // granat di lantai yang sama, terlihat
      tried++;
      const f = { x: a.x, y: a.y, z: a.z };
      const node = fleeNode(nav, blocked, f, g, o, buf);
      if (node < 0) continue;
      found++;
      const n = nav.nodes[node];
      const dn = Math.hypot(n.x - f.x, n.z - f.z), dg = Math.hypot(n.x - g.x, n.y - g.y, n.z - g.z);
      expect(dn).toBeLessThanOrEqual(o.radius + 1e-6);
      const ok = blocked(g.x, g.y + 0.3, g.z, n.x, n.y + 2.5, n.z) || dg >= o.safe * 0.8;
      if (ok) safe++;
      else expect(dg).toBeGreaterThanOrEqual(Math.hypot(f.x - g.x, f.y - g.y, f.z - g.z) + 2 - 1e-6);   // terpojok: tetap menjauh
      expect(costTo(nav, f, node, buf)).toBeLessThanOrEqual(o.radius * 1.8 + 1e-6);
    }
    expect(tried).toBeGreaterThan(30);
    expect(found / tried).toBeGreaterThan(0.85);
    expect(safe / found).toBeGreaterThan(0.8);                                                     // umumnya benar-benar aman
  }));
});

// QA 2026-12-02 (MAPGERAK-04): cek "bisa lurus" bot dulu sinar LOS STATIC setinggi tetap (+1.0 / +2.5 / +4.2 & dua sinar lutut ±0.8)
// → buta terhadap pagar & langkan BARRIER, pegangan tangga miring (batang tipis +1.2 di atas ramp) & tepi bordes/parit → bot menabrak
// pegangan / melompatinya / jatuh ke es. physics.walkLine = sapuan silinder selebar kapsul (STATIC + BARRIER) + tanah sepanjang garis.
describe('walkLine — jalur lurus bot bisa dijalani kapsul', async () => {
  const { RAPIER } = await import('../src/physics/Physics');
  const { GROUPS } = await import('../src/physics/groups');
  const cols: import('@dimforge/rapier3d-compat').Collider[] = [];
  const add = (min: number[], max: number[], groups: number = GROUPS.STATIC) => {
    const hx = (max[0] - min[0]) / 2, hy = (max[1] - min[1]) / 2, hz = (max[2] - min[2]) / 2;
    cols.push(physics.world.createCollider(RAPIER.ColliderDesc.cuboid(hx, hy, hz).setTranslation(min[0] + hx, min[1] + hy, min[2] + hz)
      .setCollisionGroups(groups)));
  };
  const old = (a: number[], b: number[]) => {      // cek lama (TacticalBot.direct): LOS +2.5 & dua sinar lutut ±0.8 @ +1
    const dx = b[0] - a[0], dz = b[2] - a[2], l = Math.hypot(dx, dz) || 1, ox = -dz / l * 0.8, oz = dx / l * 0.8;
    return !blocked(a[0], a[1] + 2.5, a[2], b[0], b[1] + 2.5, b[2])
      && !blocked(a[0] + ox, a[1] + 1, a[2] + oz, b[0] + ox, b[1] + 1, b[2] + oz) && !blocked(a[0] - ox, a[1] + 1, a[2] - oz, b[0] - ox, b[1] + 1, b[2] - oz);
  };
  beforeAll(() => {
    // lantai dengan parit x 540…545 di pita z 26…34 (dasar = es 3 u di bawah)
    add([500, -1, -50], [560, 0, 26]); add([500, -1, 34], [560, 0, 50]); add([500, -1, 26], [540, 0, 34]); add([545, -1, 26], [560, 0, 34]);
    add([500, -4, 26], [560, -3, 34]);
    add([520, 0, -10], [520.3, 1.2, 10], GROUPS.BARRIER);    // pagar BARRIER setinggi 1.2 (peluru & LOS tembus)
    add([530, 1.15, 18], [532, 1.3, 22]);                    // pegangan tipis +1.15…1.3 (di antara sinar lutut +1 & dada +2.5)
    add([550, 0, -2], [552, 0.4, 2]);                        // undakan 0.4 (autostep) — tetap lurus
    physics.world.step();
  });
  it('pagar BARRIER, pegangan tipis & parit memotong garis (dulu dianggap lurus); lantai datar & undakan 0.4 tetap lurus', () => {
    const cases: [string, number[], number[], boolean][] = [
      ['pagar BARRIER 1.2', [510, 0, 0], [528, 0, 0], false],
      ['pegangan tipis +1.2', [526, 0, 20], [536, 0, 20], false],
      ['parit 5 u', [535, 0, 30], [550, 0, 30], false],
      ['lantai datar', [505, 0, -20], [535, 0, -25], true],
      ['undakan 0.4', [545, 0, 0], [556, 0, 0], true],
    ];
    for (const [name, a, b, want] of cases) {
      expect(physics.walkLine(a[0], a[1], a[2], b[0], b[1], b[2]), name).toBe(want);
      if (!want) expect(old(a, b), `${name}: cek lama memang tertipu`).toBe(true);
    }
    for (const c of cols) physics.world.removeCollider(c, false);
    physics.world.step();
  });
});

// QA 2026-12-02 (SEN-09): bot yang membunuh dengan peluru terakhir / keluar dari granat masuk INVESTIGATE dengan magasin kosong dan
// tidak reload sampai kembali PATROL (1.6–2.3 s); bot Bomb Mission dengan tujuan tim tidak pernah reload di PATROL.
describe('TacticalBot: reload di luar baku tembak', async () => {
  const THREE = await import('three');
  const { ctx } = await import('../src/game/ctx');
  const { TacticalBot } = await import('../src/entities/TacticalBot');
  const director = { deliver() {}, report() {}, callout() {}, reportNear: () => false, assign: () => '' };
  const mk = (ammo: number) => {
    let reloads = 0;
    const e = {
      id: 3, team: 'blue', alive: true, yaw: 0, pitch: 0, pos: new THREE.Vector3(0, 0, 0), blindX: 0, blindAt: 0, bombUse: false,
      grenades: 0, flashes: 0, grenadeState: 'NONE', intent: {}, ctrl: { vel: new THREE.Vector3(), velY: 0, speedH: 0, grounded: true },
      eye: (o: import('three').Vector3) => o.set(0, EYE, 0), partCenter: (_k: string, o: import('three').Vector3) => o.set(0, 2.5, 0),
      weapon: { ammo, reserve: 90, def: { magSize: 30 }, reloading: false, startReload: () => { reloads++; } },
    };
    const c = ctx as unknown as Record<string, unknown>;
    c.time = 10; c.entities = [e]; c.byId = new Map([[3, e]]); c.grenades = { count: 0, forEachLive() {} };
    c.directors = { blue: director, red: director }; c.nav = new NavGraph(BRICKHALL_NAV); c.match = { locked: false };
    const bot = new TacticalBot(e as never, 'normal', 0);
    return { bot, reloads: () => reloads };
  };
  it('INVESTIGATE dengan magasin kosong / < 35% → reload di think pertama', () => {
    for (const ammo of [0, 9]) {
      const { bot, reloads } = mk(ammo);
      bot.state = 'INVESTIGATE';
      bot.think();
      expect(reloads(), `isi ${ammo}`).toBe(1);
      bot.dispose();
    }
    const { bot, reloads } = mk(20);                       // masih ≥ 35%: tidak reload
    bot.state = 'INVESTIGATE'; bot.think();
    expect(reloads()).toBe(0);
    bot.dispose();
  });
  it('PATROL dengan tujuan Bomb Mission & magasin kosong → tetap reload', () => {
    const { bot, reloads } = mk(0);
    bot.state = 'PATROL';
    bot.objective = { key: 'x', node: 0, point: null, use: false, look: null };
    bot.think();
    expect(reloads()).toBe(1);
    bot.dispose();
  });
});

// Node awal jalur bot (smoke 2026-12-02): bot di TENGAH tangga Brick Hall gagal cek ketat (walkLine) untuk semua kandidat — garis
// lurus ke node mana pun keluar dari tepi tangga — lalu dulu langsung memilih node terdekat di balik pegangan tangga (nyangkut).
describe('pickStartNode — node awal jalur bot bertingkat', () => {
  const cands: [number, number][] = [[3.2, 10], [5.8, 11], [8.2, 12], [8.5, 13]];
  const none = () => false;
  it('kandidat pertama yang lolos cek ketat (walkLine) menang', () => {
    expect(pickStartNode(cands, (i) => i === 11 || i === 12, () => true, 10, -1)).toBe(11);
  });
  it('tanpa yang lolos cek ketat → cek longgar (sinar LOS lama), BUKAN node terdekat di balik pegangan', () => {
    expect(pickStartNode(cands, none, (i) => i === 12, 10, -1)).toBe(12);
  });
  it('tanpa yang lolos keduanya → node terdekat graf', () => {
    expect(pickStartNode(cands, none, none, 10, -1)).toBe(10);
  });
  it('node terdekat graf sedang dihindari (bot macet menuju ke sana) → kandidat terdekat lain', () => {
    expect(pickStartNode(cands.slice(1), none, none, 10, 10)).toBe(11);
    expect(pickStartNode([], none, none, 10, 10)).toBe(10);   // tidak ada kandidat lain: tetap node terdekat
  });
});
