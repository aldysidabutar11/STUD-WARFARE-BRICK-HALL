// tests/clickInput.test.ts — klik kiri / kanan "nyangkut" (laporan pemain 2026-12-01). Terukur di browser sebelum perbaikan (teman =
// klien online, skrip lokal pw/click_pred.js): klik cepat 0 peluru (diam & sprint), klik kanan sambil Shift ADS 0/90 frame, tiap klik
// kanan / lepas sambil jalan = 1 koreksi prediksi posisi (10 dari 10). Sebab:
// 1) tembakan hanya keluar bila tombol MASIH ditahan saat senjata boleh menembak → tekan-lepas di antara dua frame, klik sebelum jeda
//    tembak habis, klik saat angkat senjata, klik saat sprint (GDD §3.4: "menekan tembak saat sprint menghentikan sprint; peluru keluar
//    0.12 s kemudian") dimakan;
// 2) ADS tidak bisa aktif selama sprint, sprint hanya kalah oleh ADS yang SUDAH aktif → selama Shift ditahan klik kanan tidak pernah menang
//    (GDD §3.4 syarat sprint "tidak ADS");
// 3) online: host memproses tombol senjata pemain remote SESUDAH geraknya, klien sebelumnya (NetMatch.take; diukur di browser).
import { beforeAll, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import '../src/world/maps/registry';
import { physics } from '../src/physics/Physics';
import { cuboidCollider } from '../src/world/maps/shared';
import { PlayerController, type MoveIntent } from '../src/entities/PlayerController';
import { FIRE_PEND_TICKS, WeaponSystem, type TriggerInput } from '../src/combat/WeaponSystem';
import { XCFG } from '../src/config/extraConfig';
import { CFG } from '../src/config/gameConfig';
import type { WeaponId } from '../src/config/weaponsData';
import { ctx, type Ctx } from '../src/game/ctx';
import { bus, type MeleeKind } from '../src/core/EventBus';
import { driveWeapons, emptyFrame, frameFromCommand, type ActionFrame } from '../src/game/PlayerActions';
import type { GrenadeInput } from '../src/combat/GrenadeK400';
import type { Entity } from '../src/entities/Entity';
import { H, I, type Command } from '../src/net/protocol';

const DT = 1 / 60, XW = XCFG.weapons, STF = CFG.player.sprintToFire;
const trig = (o: Partial<TriggerInput> = {}): TriggerInput =>
  ({ pressed: false, held: false, reload: false, modeSwitch: false, ads: false, sprinting: false, ...o });
const mk = (primary: WeaponId = 'm416', pistol: WeaponId = 'deagle') => {
  const w = new WeaponSystem(1);
  w.setLoadout(primary, 'iron'); w.setPistol(pistol, 'iron'); w.refill();
  return w;
};
/** `n` frame 1/60 s; masukan per frame dari f(i); kembalikan waktu tiap tembakan. */
function frames(w: WeaponSystem, t0: number, n: number, f: (i: number) => Partial<TriggerInput>) {
  let t = t0;
  const shots: number[] = [];
  for (let i = 0; i < n; i++) { t += DT; w.update(DT, t, trig(f(i)), () => shots.push(t)); }
  return { t, shots };
}

describe('klik kiri: klik cepat tidak dimakan (penyangga klik)', () => {
  it('tekan & lepas di antara dua frame = tepat SATU tembakan, juga AUTO (tanpa tembakan "mengejar")', () => {
    const w = mk('m416');
    expect(w.gun.mode).toBe('AUTO');
    expect(frames(w, 0, 40, (i) => ({ pressed: i === 0 })).shots.length).toBe(1);
    // tembakan terakhir sudah lama: klik cepat tetap satu tembakan (dulu: tanpa tombol ditahan = 0)
    expect(frames(w, 5, 40, (i) => ({ pressed: i === 3 })).shots.length).toBe(1);
  });
  it('tahan lalu lepas tetap seperti dulu: AUTO menembak selama ditahan, berhenti saat dilepas', () => {
    const w = mk('m416');
    const r = frames(w, 0, 60, (i) => ({ pressed: i === 0, held: i < 30 }));
    const per = 60 / 700;
    expect(r.shots.length).toBeGreaterThanOrEqual(Math.floor(29 * DT / per));
    expect(r.shots.length).toBeLessThanOrEqual(Math.ceil(30 * DT / per) + 1);
    expect(Math.max(...r.shots)).toBeLessThanOrEqual(30 * DT + 1e-9);
  });
  it('klik sebelum jeda tembak habis keluar begitu boleh (≤ penyangga); lebih awal dari penyangga tidak', () => {
    const w = mk('deagle');   // SINGLE 240 rpm → jeda 0.25 s
    let r = frames(w, 0, 1, () => ({ pressed: true }));
    expect(r.shots.length).toBe(1);
    const next = r.shots[0] + 0.25;
    // klik 0.1 s sebelum boleh → tembakan tepat saat boleh
    r = frames(w, r.t, Math.round((next - 0.1 - r.t) / DT), () => ({}));
    const r2 = frames(w, r.t, 30, (i) => ({ pressed: i === 0 }));
    expect(r2.shots.length).toBe(1);
    expect(r2.shots[0]).toBeGreaterThanOrEqual(next - 1e-9);
    expect(r2.shots[0]).toBeLessThan(next + 2 * DT);
    // klik ±0.23 s sebelum boleh (> penyangga 0.2 s) → tidak keluar
    const w2 = mk('deagle');
    const q = frames(w2, 0, 1, () => ({ pressed: true }));
    expect(frames(w2, q.t, 40, (i) => ({ pressed: i === 0 })).shots.length).toBe(0);
  });
  it('klik saat angkat senjata ditembakkan begitu siap bila ≤ penyangga; klik di awal angkat panjang tidak', () => {
    const w = mk('m416');
    w.switchTo('pistol', 0.3);
    const r = frames(w, 0, 40, (i) => ({ pressed: i === 10 }));   // 0.13 s sebelum siap
    expect(r.shots.length).toBe(1);
    expect(r.shots[0]).toBeGreaterThanOrEqual(0.3 - 1e-9);
    expect(r.shots[0]).toBeLessThan(0.3 + 2 * DT);
    const w2 = mk('m416');
    w2.switchTo('pistol', 0.55);
    expect(frames(w2, 0, 60, (i) => ({ pressed: i === 1 })).shots.length).toBe(0);
    // SINGLE ditahan menembus angkat senjata → tembak saat siap (dulu: tarikan lama masih "terpakai" → 0)
    const w3 = mk('mini14');
    frames(w3, 0, 1, () => ({ pressed: true, held: true }));
    w3.switchTo('pistol', 0.3); frames(w3, 1, 30, () => ({}));
    w3.switchTo('ar', 0.55);
    const r3 = frames(w3, 2, 50, (i) => ({ pressed: i === 5, held: true }));
    expect(r3.shots.length).toBe(1);
  });
  it('klik cepat saat sprint: peluru keluar sprint-ke-tembak (0.12 s) sesudah sprint berhenti, walau tombol sudah dilepas (GDD §3.4)', () => {
    for (const lag of [1, 3, 6]) {   // sprint berhenti 1–6 frame sesudah klik (6 frame 60 Hz = 2 frame di 20 FPS)
      const w = mk('m416');
      frames(w, 0, 5, () => ({ sprinting: true }));
      const r = frames(w, 5 * DT, 40, (i) => ({ pressed: i === 0, sprinting: i < lag }));
      const sprintEnd = 5 * DT + (lag + 1) * DT;
      expect(r.shots.length, `lag ${lag}`).toBe(1);
      expect(r.shots[0]).toBeGreaterThanOrEqual(sprintEnd + STF - 1e-9);
      expect(r.shots[0]).toBeLessThan(sprintEnd + STF + 2 * DT);
    }
    // MP5: sprint-ke-tembak 0.08 s
    const w = mk('mp5');
    frames(w, 0, 5, () => ({ sprinting: true }));
    const r = frames(w, 5 * DT, 40, (i) => ({ pressed: i === 0, sprinting: i < 1 }));
    expect(r.shots.length).toBe(1);
    expect(r.shots[0]).toBeLessThan(5 * DT + 2 * DT + 0.08 + 2 * DT);
  });
  it('ditahan menembus angkat senjata: tembakan pertama saat siap, sesudahnya per jeda RPM (tanpa "mengejar" beberapa peluru sekaligus)', () => {
    const w = mk('m416');
    frames(w, 0, 1, () => ({ pressed: true, held: true }));   // tembak; berikutnya boleh 0.086 s kemudian
    w.switchTo('pistol', 0);
    w.switchTo('ar', 0.2);
    const r = frames(w, DT, 30, (i) => ({ pressed: i === 0, held: true }));
    expect(r.shots[0]).toBeGreaterThanOrEqual(DT + 0.2 - 1e-9);
    for (let i = 1; i < r.shots.length; i++) expect(r.shots[i] - r.shots[i - 1]).toBeGreaterThan(DT / 2);
  });
  it('sprint tidak pernah berhenti → klik tidak menembak (penyangga habis), sprint berhenti jauh kemudian tidak memicu tembakan basi', () => {
    const w = mk('m416');
    const r = frames(w, 0, 60, (i) => ({ pressed: i === 2, sprinting: i < 40 }));
    expect(r.shots.length).toBe(0);
  });
  it('ganti senjata membuang klik yang belum ditembakkan', () => {
    const pend = (swap: boolean) => {
      const w = mk('deagle');
      let r = frames(w, 0, 1, () => ({ pressed: true }));       // tembak; berikutnya boleh 0.25 s kemudian
      r = frames(w, r.t, 6, (i) => ({ pressed: i === 5 }));     // klik 0.15 s sebelum boleh (dalam penyangga)
      if (swap) { w.switchTo('pistol', 0); w.switchTo('ar', 0); }
      return frames(w, r.t, 30, () => ({})).shots.length;
    };
    expect(pend(false)).toBe(1);
    expect(pend(true)).toBe(0);
  });
  it('FIRE_PEND_TICKS (sprint tertahan sesudah klik) menutup penyangga + sprint-ke-tembak, dibulatkan ke atas per tick', () => {
    const step = CFG.world.fixedStep;
    expect(FIRE_PEND_TICKS * step).toBeGreaterThanOrEqual(XW.pressBuffer + STF - 1e-9);
    expect((FIRE_PEND_TICKS - 1) * step).toBeLessThan(XW.pressBuffer + STF);
  });
});

describe('klik kanan: niat ADS mengalahkan sprint', () => {
  it('klik kanan saat sprint = niat ADS (adsWant); ADS aktif begitu sprint berhenti', () => {
    const w = mk('m416');
    frames(w, 0, 1, () => ({ ads: true, sprinting: true }));
    expect([w.adsWant, w.adsActive]).toEqual([true, false]);
    frames(w, DT, 1, () => ({ ads: true, sprinting: false }));
    expect([w.adsWant, w.adsActive]).toEqual([true, true]);
  });
  it('saat reload bukan niat ADS (GDD: ADS tidak bisa selama reload; reload tetap jalan saat sprint) & tanpa senjata api bukan', () => {
    const w = mk('m416');
    w.primary.ammo = 3;
    frames(w, 0, 1, () => ({ reload: true }));
    expect(w.reloading).toBe(true);
    frames(w, DT, 1, () => ({ ads: true, sprinting: true }));
    expect([w.adsWant, w.adsActive]).toEqual([false, false]);
    const k = mk('m416');
    k.switchTo('knife', 0.3);
    frames(k, 0, 1, () => ({ ads: true }));
    expect(k.adsWant).toBe(false);
  });

  const intent = (o: Partial<MoveIntent> = {}): MoveIntent => ({ ix: 0, iz: 1, yaw: 0, jump: false, sprint: true, crouch: false, ads: false,
    cooking: false, wantFire: false, speedMult: 1, ...o });
  beforeAll(async () => {
    await physics.init();
    cuboidCollider([-60, -1, -60], [60, 0, 60]);
    physics.world.step();
  });
  /** Lari `n` tick dengan (adsActive, aimWant, wantFire) per tick. */
  function run(c: PlayerController, n: number, ads: boolean, aim: boolean, fire = false) {
    for (let i = 0; i < n; i++) { c.fixedUpdate(CFG.world.fixedStep, intent({ wantFire: fire }), ads, aim); physics.world.step(); }
  }
  it('PlayerController: niat ADS menghentikan sprint (dulu deadlock), lepas → sprint lagi; bot (aimWant false) tetap aturan lama', () => {
    const c = new PlayerController(901, 0, 0, 40);
    c.teleport(0, 0, 40);
    run(c, 20, false, false);
    expect(c.sprinting).toBe(true);
    run(c, 1, false, true);              // klik kanan: ADS belum aktif (masih sprint), niatnya sudah menghentikan sprint
    expect(c.sprinting).toBe(false);
    run(c, 20, true, true);
    expect(c.sprinting).toBe(false);
    run(c, 1, false, false);
    expect(c.sprinting).toBe(true);
    run(c, 1, false, false, true);       // tembak (ditahan / FIRE_PEND_TICKS sesudah klik) tetap menghentikan sprint
    expect(c.sprinting).toBe(false);
    c.dispose(); physics.world.step();
  });
});

// Pisau / jarak dekat "nyangkut" (QA 2026-12-02, SEN-05): pisau dulu hanya membaca tombol DITAHAN → klik cepat (tekan-lepas di antara
// dua frame, tap touchpad) tidak pernah menyerang; klik selama ayunan sebelumnya diabaikan (tidak disangga seperti senjata api).
// driveWeapons asli (aturan sama untuk pemain lokal & pemain remote di host) dengan WeaponSystem asli & entitas tiruan.
describe('pisau & F: klik cepat / klik selama ayunan disangga', () => {
  const SL = XCFG.knife.slash.duration, ST = XCFG.knife.stab.duration, PB = XW.pressBuffer;
  const opts = { active: true, adsMode: 'hold' as const, practice: false };
  const gIn: GrenadeInput = { equip: null, toSlot: null, lPress: false, lHeld: false, lRelease: false, rPress: false, rHeld: false, rRelease: false };
  const swings: { kind: MeleeKind; t: number }[] = [];
  beforeAll(async () => {
    if (!physics.world) await physics.init();
    ctx.match = { locked: false, state: 'PLAYING', mode: 'tdm' } as unknown as Ctx['match'];
    ctx.grenades = { handle: vi.fn() } as unknown as Ctx['grenades'];
    ctx.net.role = 'offline';
    bus.on('melee', (m) => { if (m.entityId === 77 && m.phase === 'swing') swings.push({ kind: m.kind, t: ctx.time }); });
  });
  /** Entitas tiruan memegang pisau (siap), jauh dari collider apa pun (serangan tidak mengenai apa-apa). */
  function knifeEnt(slot: 'knife' | 'ar' = 'knife'): Entity {
    const w = new WeaponSystem(77);
    w.setLoadout('m416', 'iron'); w.setPistol('deagle', 'iron'); w.refill();
    if (slot === 'knife') w.switchTo('knife', 0);
    const e = {
      id: 77, team: 'blue', alive: true, weapon: w, grenades: 1, flashes: 1, grenadeState: 'NONE', meleeT: -1, meleeCd: 0, meleeHit: false,
      meleeKind: 'butt', slashAlt: true, lastSlashT: -99, meleeQ: null, meleeQAt: -1e9, meleeQSlot: 'ar', adsWanted: false, protectT: 0,
      yaw: 0, pitch: 0, pos: new THREE.Vector3(0, 5000, 0), ctrl: { sprinting: false },
      eye(out: THREE.Vector3) { return out.set(this.pos.x, this.pos.y + 4.4, this.pos.z); },
    };
    ctx.entities = [e as unknown as Entity]; ctx.byId = new Map([[77, e as unknown as Entity]]);
    return e as unknown as Entity;
  }
  const trg = () => trig();
  /** `n` frame 1/60 s; frame tiap langkah dari f(i) (field ActionFrame). Waktu game ctx.time maju per frame. */
  function run(e: Entity, n: number, f: (i: number) => Partial<ActionFrame>) {
    const t = trg();
    for (let i = 0; i < n; i++) {
      ctx.time += DT;
      driveWeapons(e, { ...emptyFrame(), ...f(i) }, DT, opts, t, gIn);
    }
  }
  const tap = { lP: true, lH: false, lR: true }, rtap = { rP: true, rH: false, rR: true };

  it('klik kiri / kanan cepat (tekan-lepas di antara dua frame) = tepat SATU tebas / tusuk (dulu 0)', () => {
    ctx.time = 100; swings.length = 0;
    const e = knifeEnt();
    run(e, 60, (i) => (i === 0 ? tap : {}));
    expect(swings.map(s => s.kind)).toEqual(['slash']);
    swings.length = 0;
    run(e, 90, (i) => (i === 0 ? rtap : {}));
    expect(swings.map(s => s.kind)).toEqual(['stab']);
  });

  it('klik selama ayunan sebelumnya keluar begitu ayunan selesai (≤ penyangga); lebih awal dari penyangga tidak', () => {
    ctx.time = 200; swings.length = 0;
    const e = knifeEnt();
    // klik kedua 0.3 s setelah tebasan 0.45 s (0.15 s sebelum boleh) → tebasan kedua tepat saat yang pertama selesai
    const k2 = Math.round(0.3 / DT);
    run(e, 60, (i) => (i === 0 || i === k2 ? tap : {}));
    expect(swings.length).toBe(2);
    expect(swings[1].t - swings[0].t).toBeGreaterThanOrEqual(SL - 1e-9);
    expect(swings[1].t - swings[0].t).toBeLessThan(SL + 3 * DT);
    // klik 0.25 s sebelum boleh (> penyangga 0.2 s) → hanya satu tebasan
    swings.length = 0;
    run(e, 60, (i) => (i === 0 || i === Math.round((SL - PB - 0.05) / DT) ? tap : {}));
    expect(swings.length).toBe(1);
    // tusuk (1.0 s) lalu klik kanan 0.1 s sebelum selesai → tusukan kedua
    swings.length = 0;
    run(e, 150, (i) => (i === 0 || i === Math.round((ST - 0.1) / DT) ? rtap : {}));
    expect(swings.map(s => s.kind)).toEqual(['stab', 'stab']);
  });

  it('tahan = berulang seperti dulu (tanpa serangan ganda dari klik + tahan)', () => {
    ctx.time = 300; swings.length = 0;
    const e = knifeEnt();
    const n = Math.round(1.0 / DT);
    run(e, n, (i) => ({ lP: i === 0, lH: true }));
    run(e, 60, () => ({}));
    expect(swings.length).toBe(3);                                  // 0, 0.45+, 0.9+ s
    for (let i = 1; i < swings.length; i++) expect(swings[i].t - swings[i - 1].t).toBeGreaterThanOrEqual(SL - 1e-9);
  });

  it('klik saat pisau masih diangkat ditembakkan begitu siap; ganti slot membuang klik yang belum jadi serangan', () => {
    ctx.time = 400; swings.length = 0;
    const e = knifeEnt('ar');
    e.weapon.switchTo('knife', XCFG.knife.equipTime);               // angkat 0.30 s
    run(e, 40, (i) => (i === Math.round((XCFG.knife.equipTime - 0.1) / DT) ? tap : {}));
    expect(swings.length).toBe(1);
    // klik selama ayunan lalu ganti ke pistol (2) sebelum ayunan selesai → tidak ada serangan basi saat kembali ke pisau
    swings.length = 0;
    const e2 = knifeEnt();
    run(e2, 1, () => tap);
    run(e2, Math.round(0.3 / DT), (i) => (i === 5 ? tap : {}));
    e2.meleeT = -1; e2.weapon.switchTo('pistol', 0);                  // ganti senjata (setelah titik kena)
    e2.weapon.switchTo('knife', 0);
    run(e2, 30, () => ({}));
    expect(swings.length).toBe(1);
  });

  it('F (popor) saat senapan masih diangkat disangga: pukulan keluar begitu senapan siap', () => {
    ctx.time = 500; swings.length = 0;
    const e = knifeEnt('ar');
    e.weapon.switchTo('pistol', 0); e.weapon.switchTo('ar', 0.55);
    run(e, 60, (i) => ({ melee: i === Math.round(0.45 / DT) }));
    expect(swings.map(s => s.kind)).toEqual(['butt']);
    expect(swings[0].t - 500).toBeGreaterThanOrEqual(0.55 - 1e-9);
    expect(swings[0].t - 500).toBeLessThan(0.55 + 2 * DT);
  });

  it('remote (perintah jaringan): klik cepat dalam satu perintah = satu tebasan (host memakai aturan yang sama)', () => {
    ctx.time = 600; swings.length = 0;
    const e = knifeEnt();
    const f = emptyFrame(), t = trg();
    const c = (o: Partial<Command>): Command => ({ seq: 1, mx: 0, mz: 0, yaw: 0, pitch: 0, held: 0, imp: 0, viewTick: 0, ...o });
    let prevHeld = 0;
    for (let i = 0; i < 40; i++) {
      ctx.time += DT;
      const cmd = i === 0 ? c({ imp: I.FIRE_P | I.FIRE_R }) : c({});
      frameFromCommand(cmd, prevHeld, f); prevHeld = cmd.held;
      driveWeapons(e, f, DT, opts, t, gIn);
    }
    expect(swings.map(s => s.kind)).toEqual(['slash']);
    expect(H.FIRE).toBeGreaterThan(0);
  });
});
