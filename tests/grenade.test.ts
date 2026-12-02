import { beforeAll, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { k400 } from '../src/combat/Damage';
import '../src/world/maps/registry';
import { physics } from '../src/physics/Physics';
import { ctx, type Ctx } from '../src/game/ctx';
import { GrenadeManager, type GrenadeInput } from '../src/combat/GrenadeK400';
import { WeaponSystem } from '../src/combat/WeaponSystem';
import { driveWeapons, emptyFrame, type ActionFrame } from '../src/game/PlayerActions';
import { CFG } from '../src/config/gameConfig';
import type { Slot } from '../src/combat/Slots';
import type { Entity } from '../src/entities/Entity';

describe('K-400 (GDD §8.2, §16.1)', () => {
  it('damage vs distance', () => {
    expect(k400(0)).toBe(135);
    expect(k400(4.2)).toBe(118);
    expect(k400(6)).toBe(101);
    expect(k400(6.15)).toBe(100);
    expect(k400(6.2)).toBe(99);
    expect(k400(12)).toBe(0);
  });
  it('fractional occlusion', () => {
    expect(k400(3, 1 / 3)).toBe(42);
  });
  it('table §8.2 (O = 2/3, 1/3)', () => {
    expect([k400(0, 2 / 3), k400(2, 2 / 3), k400(4, 2 / 3), k400(6, 2 / 3), k400(8, 2 / 3), k400(10, 2 / 3)])
      .toEqual([90, 88, 80, 68, 50, 27]);
    expect([k400(0, 1 / 3), k400(2, 1 / 3), k400(4.2, 1 / 3), k400(6.15, 1 / 3), k400(10, 1 / 3)])
      .toEqual([45, 44, 39, 33, 14]);
  });
});

// Tombol slot di sekitar granat (QA 2026-12-02, SEN-08; skrip lokal qa_senjata/s2_misc.js ux): (a) 4/5 saat reload diabaikan (1/2/3
// justru membatalkan reload, GDD §5.1), (b) 1 saat granat masih diangkat diabaikan → tetap memegang granat, (c) 3 saat THROWN
// diabaikan → kembali ke senapan, (d) pistol → 4 → 5 → lempar kembali ke senapan (prevSlot tertimpa 'grenade'). driveWeapons +
// GrenadeManager asli (aturan sama untuk pemain lokal, pemain remote di host, bot), entitas tiruan, Rapier untuk body lemparan.
describe('tombol slot di sekitar granat', () => {
  const DT = 1 / 60;
  const opts = { active: true, adsMode: 'hold' as const, practice: false };
  const gIn: GrenadeInput = { equip: null, toSlot: null, lPress: false, lHeld: false, lRelease: false, rPress: false, rHeld: false, rRelease: false };
  let gm: GrenadeManager;
  beforeAll(async () => {
    if (!physics.world) await physics.init();
    gm = new GrenadeManager(new THREE.Scene());
    ctx.grenades = gm;
    ctx.match = { locked: false, state: 'PLAYING', mode: 'tdm' } as unknown as Ctx['match'];
    ctx.net.role = 'offline';
    ctx.vfx = { flashBurst: vi.fn() } as unknown as Ctx['vfx'];
  });
  function ent(): Entity {
    const w = new WeaponSystem(31);
    w.setLoadout('m416', 'iron'); w.setPistol('deagle', 'iron'); w.refill();
    const e = {
      id: 31, team: 'blue', isPlayer: false, alive: true, weapon: w, grenades: 1, flashes: 1, nadeKind: 'frag', grenadeState: 'NONE',
      grenadeT: 0, cookT: 0, throwOver: true, throwAnimT: -1, nadeNext: null, protectT: 0,
      meleeT: -1, meleeCd: 0, meleeHit: false, meleeKind: 'butt', slashAlt: true, lastSlashT: -99, meleeQ: null, meleeQAt: -1e9, meleeQSlot: 'ar',
      adsWanted: false, yaw: 0, pitch: 0.3, pos: new THREE.Vector3(0, 3000, 0),
      skins: { primary: 'obsidian', pistol: 'synthwave', melee: 'ronin', frag: 'venom', flash: 'arctic' },
      ctrl: { sprinting: false, eyeHeight: 4.4, vel: new THREE.Vector3(), grounded: true, velY: 0 },
      eye(out: THREE.Vector3) { return out.set(this.pos.x, this.pos.y + 4.4, this.pos.z); },
    };
    ctx.entities = [e as unknown as Entity]; ctx.byId = new Map([[31, e as unknown as Entity]]);
    return e as unknown as Entity;
  }
  const trig = { pressed: false, held: false, reload: false, modeSwitch: false, ads: false, sprinting: false };
  function run(e: Entity, sec: number, f: (i: number) => Partial<ActionFrame> = () => ({})) {
    const n = Math.max(1, Math.round(sec / DT));
    for (let i = 0; i < n; i++) { ctx.time += DT; driveWeapons(e, { ...emptyFrame(), ...f(i) }, DT, opts, trig, gIn); }
  }
  const key = (s: Slot) => (i: number): Partial<ActionFrame> => (i === 0 ? { slot: s } : {});
  /** Lempar jauh (klik kiri: tekan, lalu lepas) dari READY. */
  function throwNade(e: Entity) {
    run(e, DT, () => ({ lP: true, lH: true }));
    expect(e.grenadeState).toBe('COOKING');
    run(e, DT, () => ({ lR: true }));
    expect(e.grenadeState).toBe('THROWN');
  }

  it('(a) 4 saat reload magazen: granat diangkat, reload sebelum komit batal tanpa transfer (seperti 1/2/3, GDD §5.1)', () => {
    ctx.time = 10;
    const e = ent(), w = e.weapon;
    w.primary.ammo = 5;
    run(e, DT, () => ({ reload: true }));
    run(e, 0.3);
    expect(w.reloading).toBe(true);
    run(e, 0.5, key('grenade'));
    expect([w.slot, e.grenadeState === 'NONE', w.reloading, w.primary.ammo]).toEqual(['grenade', false, false, 5]);
    // sesudah titik komit (80%): amunisi sudah masuk, ganti ke flash tetap boleh
    const e2 = ent(), w2 = e2.weapon;
    w2.primary.ammo = 5;
    run(e2, DT, () => ({ reload: true }));
    run(e2, w2.primary.def.reloadTime * (CFG.combat.reloadCommit + 0.05));
    run(e2, 0.1, key('flash'));
    expect([w2.slot, w2.reloading, w2.primary.ammo]).toEqual(['flash', false, w2.primary.def.magSize]);
    gm.clear();
  });

  it('(b) 1 saat granat masih diangkat (EQUIP) membatalkan angkat → senapan', () => {
    ctx.time = 20;
    const e = ent(), w = e.weapon;
    run(e, 0.12, key('grenade'));
    expect(e.grenadeState).toBe('EQUIP');
    run(e, 0.9, key('ar'));
    expect([w.slot, e.grenadeState, e.grenades]).toEqual(['ar', 'NONE', 1]);
    // pisau (3) juga; Q (senjata sebelumnya) saat mengangkat = slot asal
    run(e, 0.1, key('grenade')); run(e, 0.6, key('knife'));
    expect([w.slot, e.grenadeState]).toEqual(['knife', 'NONE']);
    run(e, 0.1, key('flash')); run(e, 0.6, (i) => (i === 0 ? { last: true } : {}));
    expect([w.slot, e.grenadeState]).toEqual(['knife', 'NONE']);
    gm.clear();
  });

  it('(c) 3 saat tangan kosong sesudah lempar (THROWN) → pisau saat kembali; tanpa tombol → slot sebelum granat', () => {
    ctx.time = 30;
    const e = ent(), w = e.weapon;
    run(e, 0.5, key('grenade'));
    expect(e.grenadeState).toBe('READY');
    throwNade(e);
    run(e, 0.8, (i) => (i === 3 ? { slot: 'knife' } : {}));
    expect([w.slot, e.grenadeState, e.grenades]).toEqual(['knife', 'NONE', 0]);
    // tanpa tombol: kembali ke senapan (slot sebelum granat)
    const e2 = ent();
    run(e2, 0.5, key('flash'));
    throwNade(e2);
    run(e2, 0.8);
    expect([e2.weapon.slot, e2.flashes]).toEqual(['ar', 0]);
    // 5 (flash, stok masih ada) saat THROWN K-400 → flash diangkat saat kembali
    const e3 = ent();
    run(e3, 0.5, key('grenade'));
    throwNade(e3);
    run(e3, 0.2, (i) => (i === 1 ? { slot: 'flash' } : {}));
    run(e3, 0.6);
    expect([e3.weapon.slot, e3.grenadeState, e3.nadeKind]).toEqual(['flash', 'READY', 'flash']);
    gm.clear();
  });

  it('(d) pistol → 4 → 5 (saat mengangkat) → lempar: kembali ke PISTOL (slot asal tidak tertimpa)', () => {
    ctx.time = 40;
    const e = ent(), w = e.weapon;
    run(e, 0.6, key('pistol'));
    expect(w.slot).toBe('pistol');
    run(e, 0.1, key('grenade'));
    run(e, 0.5, key('flash'));
    expect([w.slot, e.grenadeState]).toEqual(['flash', 'READY']);
    throwNade(e);
    run(e, 0.8);
    expect(w.slot).toBe('pistol');
    // pisau → 5 → 4 (READY) → 5 → lempar: kembali ke pisau
    const e2 = ent();
    run(e2, 0.5, key('knife'));
    run(e2, 0.5, key('flash')); run(e2, 0.5, key('grenade')); run(e2, 0.5, key('flash'));
    throwNade(e2);
    run(e2, 0.8);
    expect(e2.weapon.slot).toBe('knife');
    gm.clear();
  });

  it('COOKING tetap terkunci (GDD §8): tombol slot saat memasak diabaikan; permintaan basi tidak terbawa ke lemparan berikutnya', () => {
    ctx.time = 50;
    const e = ent(), w = e.weapon;
    run(e, 0.5, key('grenade'));
    run(e, DT, () => ({ lP: true, lH: true }));
    run(e, 0.3, (i) => ({ lH: true, ...(i === 2 ? { slot: 'knife' as Slot } : {}) }));
    expect([e.grenadeState, w.slot]).toEqual(['COOKING', 'grenade']);
    run(e, DT, () => ({ lR: true }));
    expect(e.grenadeState).toBe('THROWN');
    run(e, 0.8);
    expect(w.slot).toBe('ar');
    // nadeNext basi (mis. mati saat THROWN) direset saat melempar berikutnya
    e.nadeNext = 'knife'; e.grenades = 1;
    run(e, 0.5, key('grenade'));
    throwNade(e);
    run(e, 0.8);
    expect(w.slot).toBe('ar');
    gm.clear();
  });
});
