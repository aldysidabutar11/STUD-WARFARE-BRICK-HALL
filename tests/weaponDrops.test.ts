// tests/weaponDrops.test.ts — buang / ambil senjata (QA 2026-12-02): ambil/tukar senjata TERTUA saat 6 senjata tergeletak sambil
// memegang senjata utama dulu membekukan game (SEN-02: drop() menambah item ke-7 → yang tertua (= senjata yang sedang diambil)
// dibuang → remove(indexOf(d) = −1) → TypeError di loop game). Tukar senjata juga dulu mewarisi jeda tembak & bunyi kokang senjata
// lama (SEN-07: AWM → M416 baru bisa menembak 1.58 s kemudian + bunyi pompa). Rapier asli, entitas tiruan (tanpa kanvas/WebGL).
import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import '../src/world/maps/registry';
import { physics } from '../src/physics/Physics';
import { cuboidCollider } from '../src/world/maps/shared';
import { WeaponDrops } from '../src/combat/WeaponDrops';
import { WeaponSystem, type TriggerInput } from '../src/combat/WeaponSystem';
import { DEFAULT_LOADOUT, type Loadout } from '../src/combat/Loadout';
import { XCFG } from '../src/config/extraConfig';
import { bus } from '../src/core/EventBus';
import { FIXED_WSKIN, botWeaponSkin, skinsFor, type WeaponSkinId } from '../src/combat/weaponSkins';
import { skinMat } from '../src/combat/skinMaterial';
import type { WeaponId } from '../src/config/weaponsData';
import type { Entity } from '../src/entities/Entity';
import type { Team } from '../src/entities/BlockyCharacter';

const DT = 1 / 60;
const trig = (o: Partial<TriggerInput> = {}): TriggerInput =>
  ({ pressed: false, held: false, reload: false, modeSwitch: false, ads: false, sprinting: false, ...o });

/** Seed match tiruan (skin acak bot). */
const SEED = 777;
/** Entitas tiruan secukupnya untuk WeaponDrops (applyLoadout = Entity.applyLoadout tanpa model dunia, termasuk aturan skin). */
function fakeEnt(id: number, team: Team, weapon: WeaponId = 'm416', skinBot = false): Entity {
  const w = new WeaponSystem(id);
  const e = {
    id, team, yaw: 0, pitch: 0, pos: new THREE.Vector3(0, 0, 0), weapon: w,
    loadout: { ...DEFAULT_LOADOUT, weapon } as Loadout, pendingLoadout: null as Loadout | null, meleeT: -1, meleeCd: 0,
    ctrl: { vel: new THREE.Vector3(), eyeHeight: 4.4 },
    skinBot, pickupSkin: null as { weapon: WeaponId; skin: WeaponSkinId } | null, skins: skinsFor(DEFAULT_LOADOUT, skinBot, SEED, id),
    eye(out: THREE.Vector3) { return out.set(this.pos.x, this.pos.y + 4.4, this.pos.z); },
    applyLoadout(l: Loadout) {
      this.loadout = { ...l };
      if (this.pickupSkin && this.pickupSkin.weapon !== l.weapon) this.pickupSkin = null;
      this.skins = skinsFor(l, this.skinBot, SEED, id, this.pickupSkin);
      w.setLoadout(l.weapon, l.scope); w.setPistol(l.pistol, l.pscope); w.melee = l.melee;
    },
  };
  e.applyLoadout(e.loadout);
  w.refill();
  return e as unknown as Entity;
}
/** Respawn: loadout pilihan (pendingLoadout bila ada → skin pungutan dilepas, = SpawnSystem) + amunisi penuh, senjata utama di tangan. */
function respawn(e: Entity, weapon?: WeaponId) {
  const l = e.pendingLoadout ?? e.loadout;
  if (e.pendingLoadout) e.pickupSkin = null;
  e.pendingLoadout = null;
  e.applyLoadout({ ...l, ...(weapon ? { weapon } : {}) });
  e.weapon.refill();
}

beforeAll(async () => {
  await physics.init();
  cuboidCollider([-200, 999, -200], [200, 1000, 200]);   // lantai uji jauh dari apa pun
  physics.world.step();
});

describe('ambil / tukar senjata yang dibuang', () => {
  it('6 senjata tergeletak + ambil yang TERTUA sambil memegang senjata utama: tanpa exception, daftar ≤ 6, senjata = yang diambil', () => {
    const drops = new WeaponDrops(new THREE.Scene(), false);
    const p = fakeEnt(1, 'blue');
    const bodies0 = physics.world.bodies.len();
    const guns: WeaponId[] = ['akm', 'mp5', 'awm', 'm249', 'scarl', 'm870'];
    for (let k = 0; k < XCFG.drop.max; k++) {
      p.pos.set(-12 + 4 * k, 1000, 0);
      respawn(p, guns[k]);
      expect(drops.drop(p)).toBe(true);
    }
    expect(drops.list.length).toBe(XCFG.drop.max);
    respawn(p, 'm416');
    p.pos.set(-12, 1000, 0.8);
    const oldest = drops.list[0];
    expect(oldest.weapon).toBe('akm');
    expect(() => drops.pickup(p, oldest)).not.toThrow();
    expect(drops.list.length).toBeLessThanOrEqual(XCFG.drop.max);
    expect(drops.list.includes(oldest)).toBe(false);
    expect(p.weapon.primary.def.id).toBe('akm');
    expect(p.weapon.hasPrimary).toBe(true);
    // senjata lama (M416) kini tergeletak; lima lainnya tetap
    expect(drops.list.map(d => d.weapon).sort()).toEqual(['awm', 'm249', 'm416', 'm870', 'mp5', 'scarl'].sort());
    // body fisika = isi daftar (body senjata yang diambil dilepas, tidak ada body yatim)
    expect(physics.world.bodies.len()).toBe(bodies0 + drops.list.length);
    for (let i = 0; i < 30; i++) { physics.world.step(); drops.postStep(); drops.update(DT, 1); }   // loop tetap jalan
    drops.clear();
    expect(drops.list.length).toBe(0);
    expect(physics.world.bodies.len()).toBe(bodies0);
  });

  it('isi magazen, cadangan, mode tembak & optik ikut senjata; senjata yang diambil lalu dibuang lagi tetap konsisten', () => {
    const drops = new WeaponDrops(new THREE.Scene(), false);
    const a = fakeEnt(2, 'blue'), b = fakeEnt(3, 'blue');
    a.pos.set(0, 1000, 0); b.pos.set(0, 1000, 1);
    respawn(a, 'akm');
    a.weapon.primary.ammo = 7; a.weapon.primary.reserve = 33; a.weapon.primary.modeIdx = 1;
    drops.drop(a);
    const d = drops.list[0];
    expect([d.weapon, d.ammo, d.reserve, d.modeIdx]).toEqual(['akm', 7, 33, 1]);
    expect(drops.pickup(b, d)).toBe(true);
    const g = b.weapon.primary;
    expect([g.def.id, g.ammo, g.reserve, g.modeIdx]).toEqual(['akm', 7, 33, 1]);
    expect(drops.list.length).toBe(1);                    // M416 milik b sekarang tergeletak
    expect(drops.list[0].weapon).toBe('m416');
    // musuh tidak bisa mengambil; senjata yang sudah tidak di daftar tidak bisa diambil lagi
    const r = fakeEnt(7, 'red');
    expect(drops.pickup(r, drops.list[0])).toBe(false);
    expect(drops.pickup(b, d)).toBe(false);
    drops.clear();
  });

  it('skin ikut senjata: dibuang membawa skin pemiliknya, dipungut rekan → skin itu, respawn → skin tetap sendiri lagi', () => {
    const drops = new WeaponDrops(new THREE.Scene(), false);
    const bot = fakeEnt(21, 'blue', 'm416', true), p = fakeEnt(22, 'blue', 'm416');
    bot.applyLoadout(bot.loadout);
    // id bot dipilih agar skin acaknya beda dari skin tetap M416 (deterministik: seed + id + benda)
    expect(bot.skins.primary).toBe(botWeaponSkin(SEED, 21, 'm416'));
    expect(bot.skins.primary).not.toBe(FIXED_WSKIN.m416);
    bot.pos.set(30, 1000, 0); p.pos.set(30, 1000, 1);
    drops.drop(bot);
    const d = drops.list[0];
    expect(d.skin).toBe(bot.skins.primary);
    expect(d.mesh.material).toBe(skinMat(d.skin));
    respawn(p, 'm416');
    expect(p.skins.primary).toBe(FIXED_WSKIN.m416);
    expect(drops.pickup(p, d)).toBe(true);                // M416 sendiri (skin tetap) tergeletak, M416 bot di tangan
    expect(p.skins.primary).toBe(d.skin);
    expect(drops.list[0].skin).toBe(FIXED_WSKIN.m416);
    // pistol / pisau / benda lempar tetap skin pemain
    expect([p.skins.pistol, p.skins.melee, p.skins.frag, p.skins.flash])
      .toEqual([FIXED_WSKIN[p.loadout.pistol], FIXED_WSKIN[p.loadout.melee], FIXED_WSKIN.frag, FIXED_WSKIN.flash]);
    respawn(p);                                            // loadout pilihan kembali (jenis senjata sama!) → skin tetap sendiri
    expect(p.skins.primary).toBe(FIXED_WSKIN.m416);
    expect(p.pickupSkin).toBe(null);
    drops.clear();
  });

  it('tukar senjata tidak mewarisi jeda tembak & kokang senjata lama (AWM / M870 → M416, juga AWM → AWM)', () => {
    for (const [from, to] of [['awm', 'm416'], ['m870', 'm416'], ['awm', 'awm']] as [WeaponId, WeaponId][]) {
      const drops = new WeaponDrops(new THREE.Scene(), false);
      const holder = fakeEnt(4, 'blue'), p = fakeEnt(5, 'blue');
      holder.pos.set(10, 1000, 0); p.pos.set(10, 1000, 1);
      respawn(holder, to);
      drops.drop(holder);                                  // `to` tergeletak
      respawn(p, from);
      const w = p.weapon;
      let t = 10;
      w.update(DT, t, trig({ pressed: true, held: true }), () => {});   // tembak sekali → jeda kokang / RPM
      expect(w.primary.cycleAt === Infinity && from !== 'awm' && from !== 'm870').toBe(false);
      const cycles: string[] = [];
      const off = bus.on('cycle', (c) => { if (c.entityId === p.id) cycles.push(c.kind); });
      t += DT;
      expect(drops.pickup(p, drops.list[0])).toBe(true);
      expect(w.primary.def.id).toBe(to);
      const ready = t + w.equipT;                          // senjata baru siap = waktu angkat
      let first = -1;
      for (let i = 0; i < 180 && first < 0; i++) {
        t += DT;
        w.update(DT, t, trig({ held: true, pressed: i === 0 }), () => { first = t; });
      }
      off();
      expect(first, `${from} → ${to}`).toBeGreaterThanOrEqual(ready - 1e-9);
      expect(first, `${from} → ${to}`).toBeLessThan(ready + 2 * DT);
      expect(cycles, `${from} → ${to}: bunyi kokang senjata lama`).toEqual([]);
      drops.clear();
    }
  });

  it('respawn / loadout biasa tidak berubah: jenis sama → jadwal tetap; refill → senjata segar', () => {
    const w = new WeaponSystem(9);
    w.setLoadout('awm', 'x6'); w.setPistol('deagle', 'iron'); w.refill();
    w.update(DT, 5, trig({ pressed: true, held: true }), () => {});
    const next = w.primary.nextShot, cyc = w.primary.cycleAt;
    expect(next).toBeGreaterThan(5);
    w.setLoadout('awm', 'reddot');                        // optik lain, jenis sama: jadwal tidak direset
    expect([w.primary.nextShot, w.primary.cycleAt]).toEqual([next, cyc]);
    w.setLoadout('m416', 'reddot');                       // jenis lain: senjata segar
    expect([w.primary.nextShot, w.primary.lastShot, w.primary.cycleAt]).toEqual([0, -99, Infinity]);
    w.setLoadout('awm', 'x6'); w.update(DT, 6, trig({ pressed: true, held: true }), () => {});
    w.refill();
    expect([w.primary.nextShot, w.primary.lastShot, w.primary.cycleAt]).toEqual([0, -99, Infinity]);
  });
});
