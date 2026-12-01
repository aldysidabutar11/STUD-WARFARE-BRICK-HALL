// tests/clickInput.test.ts — klik kiri / kanan "nyangkut" (laporan pemain 2026-12-01). Terukur di browser sebelum perbaikan (teman =
// klien online, skrip lokal pw/click_pred.js): klik cepat 0 peluru (diam & sprint), klik kanan sambil Shift ADS 0/90 frame, tiap klik
// kanan / lepas sambil jalan = 1 koreksi prediksi posisi (10 dari 10). Sebab:
// 1) tembakan hanya keluar bila tombol MASIH ditahan saat senjata boleh menembak → tekan-lepas di antara dua frame, klik sebelum jeda
//    tembak habis, klik saat angkat senjata, klik saat sprint (GDD §3.4: "menekan tembak saat sprint menghentikan sprint; peluru keluar
//    0.12 s kemudian") dimakan;
// 2) ADS tidak bisa aktif selama sprint, sprint hanya kalah oleh ADS yang SUDAH aktif → selama Shift ditahan klik kanan tidak pernah menang
//    (GDD §3.4 syarat sprint "tidak ADS");
// 3) online: host memproses tombol senjata pemain remote SESUDAH geraknya, klien sebelumnya (NetMatch.take; diukur di browser).
import { beforeAll, describe, expect, it } from 'vitest';
import '../src/world/maps/registry';
import { physics } from '../src/physics/Physics';
import { cuboidCollider } from '../src/world/maps/shared';
import { PlayerController, type MoveIntent } from '../src/entities/PlayerController';
import { FIRE_PEND_TICKS, WeaponSystem, type TriggerInput } from '../src/combat/WeaponSystem';
import { XCFG } from '../src/config/extraConfig';
import { CFG } from '../src/config/gameConfig';
import type { WeaponId } from '../src/config/weaponsData';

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
