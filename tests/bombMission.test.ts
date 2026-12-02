// tests/bombMission.test.ts — aturan murni Bomb Mission (dokumen pengguna §8.3 + keputusan pengguna 2026-11-27).
import { describe, expect, it } from 'vitest';
import type { Collider, RigidBody } from '@dimforge/rapier3d-compat';
import { BOMB_CFG } from '../src/config/bombConfig';
import {
  attackersOf, beepInterval, bombRoundResult, bombZoneName, c4Damage, canDefuseFrom, pickCarrier, roleOf, siteAt,
} from '../src/game/BombRules';
import { MV_SITES, MV_SPAWNS, mvZoneName } from '../src/world/maps/meridian/layout';

const R = (o: Partial<Parameters<typeof bombRoundResult>[0]>) =>
  bombRoundResult({ attAlive: 3, defAlive: 3, planted: false, detonated: false, defused: false, timeUp: false, ...o });

describe('Bomb Mission — test vector dokumen §8.3', () => {
  it('c4Damage(0, 1) / (24.8, 1) / (32, 1) = 250 / 100 / 0; okklusi fraksional (12, 1/3) = 72', () => {
    expect(c4Damage(0, 1)).toBe(250);
    expect(c4Damage(24.8, 1)).toBe(100);
    expect(c4Damage(32, 1)).toBe(0);
    expect(c4Damage(12, 1 / 3)).toBe(72);
    expect(c4Damage(40, 1)).toBe(0);
    expect(c4Damage(10, 0)).toBe(0);
  });
  it('beepInterval(25) / (15) / (6) / (2) = 1.0 / 0.5 / 0.25 / 0.12', () => {
    expect(beepInterval(25)).toBe(1.0);
    expect(beepInterval(15)).toBe(0.5);
    expect(beepInterval(6)).toBe(0.25);
    expect(beepInterval(2)).toBe(0.12);
    expect(beepInterval(0)).toBe(0.12);
  });
  it('penyerang habis sebelum tanam → bertahan menang; sesudah tanam → lanjut (wajib dijinakkan)', () => {
    expect(R({ attAlive: 0 })).toEqual({ winner: 'def', reason: 'elim' });
    expect(R({ attAlive: 0, planted: true })).toBeNull();
  });
  it('waktu 120 s habis sebelum tanam → bertahan menang (sedang menanam saat 0:00 tetap kalah)', () => {
    expect(R({ timeUp: true })).toEqual({ winner: 'def', reason: 'time' });
    expect(R({ timeUp: true, planted: true })).toBeNull();     // setelah tanam timer ronde diganti sumbu C4
  });
  it('isInBombSite(−15, 0, −20) = A, (+23, 1.5, +10) = B (koordinat dokumen; denah x2 → (−30, 0, −40) / (46, 1.5, 20)); di luar → null', () => {
    expect(siteAt(-30, 0, -40, MV_SITES)).toBe('A');
    expect(siteAt(46, 1.5, 20, MV_SITES)).toBe('B');
    expect(siteAt(0, 0, 0, MV_SITES)).toBeNull();
    expect(siteAt(46, 0, 20, MV_SITES)).toBeNull();            // lantai dasar di bawah panggung B (Y < 1.5)
  });
  it('Merah SELALU menyerang & membawa C4 di semua ronde (keputusan pengguna 2026-12-01: tanpa tukar sisi)', () => {
    expect(BOMB_CFG.attackers).toBe('red');
    for (let r = 1; r <= 9; r++) {
      expect(attackersOf(r)).toBe('red');
      expect(roleOf('red', r)).toBe('att'); expect(roleOf('blue', r)).toBe('def');
    }
  });
  it('basis dinamai menurut PERAN (Meridian "Spawn Merah/Biru" → Penyerang/Bertahan; laporan pemain 2026-12-01)', () => {
    // Meridian: slot kelompok 'red' (basis penyerang) di area "Spawn Merah", 'blue' di "Spawn Biru" → di Bomb Mission dinamai peran
    for (const [g, want] of [['red', 'Spawn Penyerang'], ['blue', 'Spawn Bertahan']] as const) {
      for (const s of [...MV_SPAWNS[g].upper, ...MV_SPAWNS[g].ground]) expect(bombZoneName(mvZoneName(s[0], s[1], s[2]))).toBe(want);
    }
    expect(bombZoneName('Atrium B')).toBe('Atrium B');
  });
});

describe('Bomb Mission — matriks menang lengkap', () => {
  it('meledak → penyerang; dijinakkan → bertahan', () => {
    expect(R({ planted: true, detonated: true })).toEqual({ winner: 'att', reason: 'detonated' });
    expect(R({ planted: true, defused: true })).toEqual({ winner: 'def', reason: 'defused' });
  });
  it('bertahan habis → penyerang menang instan (belum / sudah tanam)', () => {
    expect(R({ defAlive: 0 })).toEqual({ winner: 'att', reason: 'elim' });
    expect(R({ defAlive: 0, planted: true })).toEqual({ winner: 'att', reason: 'elim' });
  });
  it('kedua tim habis bersamaan: sebelum tanam → bertahan; sesudah tanam → penyerang', () => {
    expect(R({ attAlive: 0, defAlive: 0 })).toEqual({ winner: 'def', reason: 'elim' });
    expect(R({ attAlive: 0, defAlive: 0, planted: true })).toEqual({ winner: 'att', reason: 'elim' });
  });
  it('ronde berjalan: semua masih hidup → null', () => {
    expect(R({})).toBeNull();
    expect(R({ planted: true })).toBeNull();
  });
  it('first to 5 → maks 9 ronde, tidak mungkin seri; tanpa jeda / banner tukar sisi', () => {
    expect(BOMB_CFG.match.winRounds * 2 - 1).toBe(9);
    expect('halfTimeRound' in BOMB_CFG.match).toBe(false);
    expect('halftimeDelay' in BOMB_CFG.match).toBe(false);
  });
});

describe('Bomb Mission — pembawa C4 & syarat menjinakkan', () => {
  it('pembawa bergilir adil: yang paling jarang membawa dipilih; seri → acak di antara mereka', () => {
    const carried = new Map([[1, 2], [2, 1], [3, 1], [4, 3]]);
    expect([2, 3]).toContain(pickCarrier([1, 2, 3, 4], carried, () => 0.99));
    expect(pickCarrier([1, 2, 3, 4], carried, () => 0)).toBe(2);
    expect(pickCarrier([5, 1], carried, () => 0.5)).toBe(5);        // belum pernah membawa
    expect(pickCarrier([], carried, () => 0)).toBe(-1);
    // 10 ronde bergilir: setiap penyerang membawa 2 kali
    const c = new Map<number, number>();
    let s = 1;
    for (let r = 0; r < 10; r++) { const id = pickCarrier([1, 2, 3, 4, 5], c, () => { s = (s * 48271) % 2147483647; return s / 2147483647; }); c.set(id, (c.get(id) ?? 0) + 1); }
    expect([...c.values()].sort()).toEqual([2, 2, 2, 2, 2]);
  });
  it('menjinakkan: ≤ 3 u & menghadap ≤ 60°; di atas C4 selalu boleh', () => {
    // yaw 0 menghadap −Z: C4 tepat di depan 2 u → boleh; di belakang → tidak; 59° → boleh, 61° → tidak; 3.1 u → tidak
    expect(canDefuseFrom(0, 0, 0, 0, -2)).toBe(true);
    expect(canDefuseFrom(0, 0, 0, 0, 2)).toBe(false);
    const at = (deg: number, r = 2) => { const a = deg * Math.PI / 180; return canDefuseFrom(0, 0, 0, -Math.sin(a) * r, -Math.cos(a) * r); };
    expect(at(59)).toBe(true);
    expect(at(61)).toBe(false);
    expect(at(0, 3.1)).toBe(false);
    expect(canDefuseFrom(0, 0, 0, 0.2, 0.2)).toBe(true);
  });
});

describe('Bomb Mission — data jaringan, cadangan, setelan', async () => {
  const { parseBombNet } = await import('../src/combat/C4Bomb');
  const { parseSave, SAVE_V } = await import('../src/net/Migration');
  const { parseStart } = await import('../src/net/start');
  const { Lobby } = await import('../src/game/Lobby');
  const { validate } = await import('../src/ui/Settings');
  const { DEFAULT_BINDS, validateBinds } = await import('../src/core/Bindings');
  const { MAPS } = await import('../src/world/maps/registry');
  const { BOMB_MAP_IDS, MAP_IDS, isBombMap } = await import('../src/world/maps/types');
  const { pickMap } = await import('../src/game/Lobby');
  const { makeRng } = await import('../src/core/Rng');
  const net = { s: 'planted', c: -1, x: -14.5, y: 0, z: -20.5, site: 'A', f: 31.5, p: -1, pt: 0, d: 7, dt: 2.5, a: 'red' };
  it('parseBombNet: keadaan sah lolos; rusak → null; nilai dijepit', () => {
    expect(parseBombNet(net)).toEqual(net);
    expect(parseBombNet({ ...net, s: 'boom' })).toBeNull();
    expect(parseBombNet({ ...net, site: 'C' })).toBeNull();
    expect(parseBombNet({ ...net, a: 'green' })).toBeNull();
    expect(parseBombNet({ ...net, f: Number.NaN })).toBeNull();
    expect(parseBombNet(null)).toBeNull();
    expect(parseBombNet({ ...net, f: 999, dt: 99, x: 1e9 })).toMatchObject({ f: BOMB_CFG.c4.fuseTime, dt: BOMB_CFG.c4.defuseTime, x: 500 });
  });
  it('cadangan pindah host: statistik 12 angka (tanam/jinak) & keadaan C4 + giliran pembawa; cadangan lama 10 angka tetap sah', () => {
    const ent = { id: 6, alive: true, hp: 80, respawnT: 0, protectT: 0, x: 1, y: 0, z: 2, yaw: 0, pitch: 0, weapon: 'akm', scope: 'holo',
      ammo: 20, reserve: 90, modeIdx: 0, grenades: 1, stats: [2, 1, 0, 400, 30, 12, 3, 1, 300, 2, 1, 0], streak: 1, variant: 'm', flashes: 1,
      pistol: 'deagle', pscope: 'iron', ammo2: 7, reserve2: 21, mode2: 0, melee: 'knife' };
    const s = { v: SAVE_V, state: 'PLAYING', round: 6, timeLeft: 30, countdown: 0, sb: 2, sr: 3, winner: 'draw', roundWinner: null,
      ents: [ent], bomb: net, carried: [[6, 2], [7, 1]] };
    const p = parseSave(JSON.parse(JSON.stringify(s)))!;
    expect(p.bomb).toEqual(net);
    expect(p.carried).toEqual([[6, 2], [7, 1]]);
    expect(p.ents[0].stats.length).toBe(12);
    expect(parseSave({ ...s, ents: [{ ...ent, stats: ent.stats.slice(0, 10) }] })).not.toBeNull();
    expect(parseSave({ ...s, ents: [{ ...ent, stats: ent.stats.slice(0, 11) }] })).toBeNull();
    expect('bomb' in parseSave({ ...s, bomb: { s: 'x' } })!).toBe(false);
  });
  it('mode bomb: pesan mulai, setelan room (host), setelan lokal', () => {
    const base = { seed: 3, opts: { mode: 'bomb', scoreLimit: 50, timeLimit: 600, roundsToWin: 5 }, ents: [{ id: 1, team: 'blue', name: 'A', pid: null, bot: true }],
      map: 'meridian' };
    expect(parseStart(base)!.opts.mode).toBe('bomb');
    expect(parseStart({ ...base, opts: { ...base.opts, mode: 'zzz' } })!.opts.mode).toBe('tdm');
    const L = new Lobby('K7RB2X', { mode: 'tdm', scoreLimit: 50, timeLimit: 10, roundsToWin: 5, difficulty: 'normal', fillBots: true, map: 'brickhall', allTalk: true });
    const host = L.join('Host');
    expect(L.setSettings(host!.id, { mode: 'bomb', map: 'meridian' })).toBe(true);
    expect(L.settings.mode).toBe('bomb');
    expect(validate({ mode: 'bomb' }).mode).toBe('bomb');
    expect(validate({ mode: 'x' as never }).mode).toBe('tdm');
  });
  it('tombol 6 = pegang C4 (bawaan; setelan lama tanpa aksi bomb diisi otomatis)', () => {
    expect(DEFAULT_BINDS.bomb).toBe('Digit6');
    const old = { ...DEFAULT_BINDS } as Record<string, string>;
    delete old.bomb;
    expect(validateBinds(old).bomb).toBe('Digit6');
  });
  it('zona bom hanya di Meridian Vault, Candi Arunika, Lembah Lonceng & Apex Skyport (= BOMB_MAP_IDS); arah hadap kelompok slot (Biru +Z, Merah −Z)', () => {
    for (const id of ['meridian', 'arunika', 'lonceng', 'apex'] as const) {
      expect(MAPS[id].bombSites?.map(s => s.id)).toEqual(['A', 'B']);
      expect(MAPS[id].spawnYaw).toEqual({ blue: Math.PI, red: 0 });
    }
    for (const id of ['brickhall', 'steelyard', 'boston'] as const) expect(MAPS[id].bombSites).toBeUndefined();
    expect(MAP_IDS.filter(id => MAPS[id].bombSites)).toEqual([...BOMB_MAP_IDS]);
    expect([isBombMap('arunika'), isBombMap('meridian'), isBombMap('lonceng'), isBombMap('apex'), isBombMap('boston'), isBombMap('random')])
      .toEqual([true, true, true, true, false, false]);
  });
  it('"Acak" di mode Bomb Mission hanya mengundi map berzona bom; mode lain dari semua map', () => {
    const rng = makeRng(23), seen = new Set<string>();
    for (let i = 0; i < 200; i++) seen.add(pickMap('random', rng, 'bomb'));
    expect([...seen].sort()).toEqual([...BOMB_MAP_IDS].sort());
    expect(pickMap('arunika', rng, 'bomb')).toBe('arunika');
    expect(pickMap('lonceng', rng, 'bomb')).toBe('lonceng');
    expect(pickMap('apex', rng, 'bomb')).toBe('apex');
    const all = new Set<string>();
    for (let i = 0; i < 300; i++) all.add(pickMap('random', rng, 'tdm'));
    expect(all.size).toBe(MAP_IDS.length);
  });
});

// QA 2026-12-02 (MODE-02): C4 jatuh di atas balok mayat (DEBRIS, ±1.8 u) dianggap tak terjangkau → teleport ke node "selantai" jauh
// (panggung B Candi Arunika / Lembah Lonceng ±47–52 u, platform Mid Meridian ±15 u); lantai sah di bawah −3 (hangar Apex −5 = zona B,
// es Lonceng) dianggap keluar map → body C4 dibuat ulang & dilempar TIAP tick. BombSystem asli + collider map asli (Rapier).
describe('Bomb Mission — C4 jatuh (Rapier, collider map asli)', async () => {
  const THREE = await import('three');
  const { physics, RAPIER } = await import('../src/physics/Physics');
  const { GROUPS } = await import('../src/physics/groups');
  const { setCurrentMap } = await import('../src/world/maps/registry');
  const { removeColliders } = await import('../src/world/maps/shared');
  const { NavGraph } = await import('../src/world/NavGraph');
  const { ctx } = await import('../src/game/ctx');
  const { BombSystem } = await import('../src/combat/C4Bomb');
  const { nearestNode3D, c4OutY } = await import('../src/game/BombRules');
  const builders = {
    arunika: (await import('../src/world/maps/arunika/colliders')).arunikaColliders,
    lonceng: (await import('../src/world/maps/lonceng/colliders')).loncengColliders,
    meridian: (await import('../src/world/maps/meridian/colliders')).meridianColliders,
    apex: (await import('../src/world/maps/apex/colliders')).apexColliders,
  };
  type MapKey = keyof typeof builders;
  await physics.init();
  const scene = new THREE.Scene();

  /** Pembawa (Merah) mati di (x, y, z) dengan balok "mayat" DEBRIS opsional di bawahnya; jalankan `secs` detik. */
  function dropAt(map: MapKey, x: number, y: number, z: number, corpse: boolean, secs = 4, extra?: () => Collider[]) {
    const def = setCurrentMap(map);
    const cols = builders[map]();
    const more = extra ? extra() : [];
    const corpses: Collider[] = [];
    if (corpse) for (const [dx, dz] of [[0, 0], [0.5, 0.4], [-0.4, -0.5]]) {   // tumpukan balok tubuh ±1.8 u
      corpses.push(physics.world.createCollider(RAPIER.ColliderDesc.cuboid(0.6, 0.9, 0.5).setTranslation(x + dx, y + 0.9, z + dz)
        .setCollisionGroups(GROUPS.DEBRIS)));
    }
    physics.world.step();
    const c = ctx as unknown as Record<string, unknown>;
    c.match = { mode: 'bomb', state: 'PLAYING' };
    c.nav = new NavGraph(def.nav); c.entities = []; c.byId = new Map();
    ctx.net.role = 'offline';
    const carrier = { id: 7, alive: false, team: 'red', yaw: 0.4, c4Held: true, pos: new THREE.Vector3(x, y, z) };
    (ctx.byId as Map<number, unknown>).set(7, carrier);
    const bs = new BombSystem(scene);
    bs.attackers = 'red'; bs.state = 'carried'; bs.carrier = 7;
    const priv = bs as unknown as { body: RigidBody | null; relocs: number };
    const handles = new Set<number>(); let dirtyN = 0;
    for (let i = 0; i < secs * 60; i++) {
      bs.dirty = false;
      bs.fixedUpdate(1 / 60);
      physics.world.step();
      bs.postStep();
      if (priv.body) handles.add(priv.body.handle);
      if (bs.dirty) dirtyN++;
    }
    const out = { state: bs.state, pos: bs.pos.clone(), relocs: priv.relocs, bodies: handles.size, dirtyN, nav: ctx.nav };
    bs.reset();
    removeColliders(cols); removeColliders(more);
    for (const k of corpses) physics.world.removeCollider(k, false);
    physics.world.step();
    return out;
  }
  const near = (map: MapKey, x: number, z: number) => {
    const def = setCurrentMap(map), nav = new NavGraph(def.nav);
    const n = nav.nodes[nearestNode3D(nav.nodes, x, 0, z, 0.5)];
    return n;
  };

  it.each(['arunika', 'lonceng', 'meridian'] as const)('%s: pembawa mati di lantai dekat tengah di atas mayat → C4 menembus mayat, diam ≤ 3 u dari titik jatuh, tanpa relokasi', (map) => {
    const n = near(map, 0, 0);
    const r = dropAt(map, n.x, n.y, n.z, true);
    expect(r.state).toBe('dropped');
    expect(Math.hypot(r.pos.x - n.x, r.pos.z - n.z)).toBeLessThan(3);
    expect(r.pos.y).toBeLessThan(n.y + 0.6);                       // di lantai, bukan di atas mayat (±1.8)
    expect(r.relocs).toBe(0);
    expect(r.bodies).toBe(1);
  });

  it.each([
    ['apex', 'botPlant zona B hangar (Y −5)', -47, -5, -7],
    ['lonceng', 'es sungai (Y −3)', 0, -3, 6.5],
  ] as const)('%s %s: lantai sah di bawah −3 → C4 diam, tanpa body baru / relokasi / siaran tiap tick', (map, _name, x, y, z) => {
    const r = dropAt(map, x, y, z, false, 3);
    expect(r.state).toBe('dropped');
    expect(r.pos.y).toBeGreaterThan(c4OutY(r.nav.nodes));
    expect(r.bodies).toBe(1);                                       // dulu body baru tiap tick (±180 dalam 3 s)
    expect(r.dirtyN).toBeLessThanOrEqual(2);                       // jatuh (+ tanpa relokasi) — dulu ±60× per detik
    expect(Math.hypot(r.pos.x - x, r.pos.z - z)).toBeLessThan(3);
    expect(r.relocs).toBe(0);
  });

  it('keluar map (pembawa jatuh ke bawah map): dipindah SEKALI ke node nav terdekat, lalu diam', () => {
    const def = setCurrentMap('meridian'), nav = new NavGraph(def.nav), outY = c4OutY(nav.nodes);
    const r = dropAt('meridian', 10, outY - 6, 4, false, 4);
    expect(r.relocs).toBe(1);
    expect(r.pos.y).toBeGreaterThan(outY);
    const n = nav.nodes[nearestNode3D(nav.nodes, r.pos.x, r.pos.y, r.pos.z)];
    expect(Math.hypot(n.x - r.pos.x, n.y - r.pos.y, n.z - r.pos.z)).toBeLessThan(1.2);
  });

  it('diam di puncak menara 6 u (tak terjangkau): dipindah ke node di bawahnya; di puncak peti 2.4 kecil (terjangkau dari lantai): tetap', () => {
    const n = near('arunika', 0, 0);
    const tower = () => [physics.world.createCollider(RAPIER.ColliderDesc.cuboid(2, 3, 2).setTranslation(n.x + 3, n.y + 3, n.z).setCollisionGroups(GROUPS.STATIC))];
    const hi = dropAt('arunika', n.x + 3, n.y + 6, n.z, false, 4, tower);
    expect(hi.relocs).toBe(1);
    expect(hi.pos.y).toBeLessThan(n.y + 1);                         // turun ke node lantai di samping menara
    expect(Math.hypot(hi.pos.x - n.x, hi.pos.z - n.z)).toBeLessThan(1.5);
    const crate = () => [physics.world.createCollider(RAPIER.ColliderDesc.cuboid(0.6, 1.2, 0.6).setTranslation(n.x, n.y + 1.2, n.z).setCollisionGroups(GROUPS.STATIC))];
    const lo = dropAt('arunika', n.x, n.y + 2.4, n.z, false, 4, crate);
    expect(lo.relocs).toBe(0);
  });
});
