// tests/smoothness.test.ts — kehalusan frame (laporan pengguna: "FPS 60–80 tapi tidak terasa 60–80"):
// taksiran refresh & % frame tepat waktu, interpolasi benda fisika 60 Hz ke frame render, material viewmodel terpisah.
// + 2026-12-01 (laptop teman: Radeon 890M / RTX 4060, layar 165 Hz G-Sync): taksiran refresh LENGKET tahan GPU-bound (dulu "layar
//   41 Hz"), timer GPU tanpa sampel valid ('stale'), resolusi dinamis turun ke minimum saat GPU-bound & naik lebih jarang, lantai laju.
// + 2026-12-01 (keputusan pengguna "usahakan resolusi jangan turun"): di layar ≥ XCFG.pacing.highRefresh.minHz target RESOLUSI = ½
//   refresh (FramePacing.dynTargetMs) — RTX 4060 ULTRA 100–125 FPS di 165 Hz tidak lagi menurunkan resolusi; statistik tetap jujur.
// + 2026-12-02 (review): basis tersirat (k+1):k tidak lagi membuat "layar 180–360 Hz", target resolusi dari refresh PANEL, lantai laju
//   bertahan untuk beban CPU (p95, pelepasan dari frame tepat waktu) & tidak tercampur frame menu (markLoad).
import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { FramePacing } from '../src/core/FramePacing';
import { GpuTimer } from '../src/core/GpuTimer';
import { XCFG } from '../src/config/extraConfig';
import { BodyLerp } from '../src/core/BodyLerp';
import {
  OPTIC_GLASS_MATERIAL, VM_OPTIC_GLASS_MATERIAL, VM_WEAPON_MATERIAL, WEAPON_MATERIAL, createOpticMesh,
} from '../src/combat/WeaponModels';
import { makeRng } from '../src/core/Rng';
import {
  DynamicResolution, DynResController, dynResFrameMs, dynResGpuMs, fillDynResSample, type DynResSample,
} from '../src/core/DynamicResolution';
import { capSkips } from '../src/core/GameLoop';
import { validate } from '../src/ui/Settings';
import { CFG, type Preset } from '../src/config/gameConfig';

const R90 = 1000 / 90, R60 = 1000 / 60;

describe('FramePacing', () => {
  it('layar 90 Hz stabil → refresh ±11.1 ms, 100% tepat waktu', () => {
    const p = new FramePacing(), rng = makeRng(1);
    for (let i = 0; i < 300; i++) p.push(R90 + (rng() - 0.5) * 0.6, true);
    expect(Math.abs(p.refreshMs - R90)).toBeLessThan(0.08);         // bukan p10 (bias ke bawah oleh jitter)
    expect(p.onTimeFrac()).toBe(1);
  });
  it('judder: 30% frame telat 1 vsync → refresh tetap 11.1 ms, tepat waktu ±70%, FPS rata-rata ±69', () => {
    const p = new FramePacing(), rng = makeRng(2);
    for (let i = 0; i < 300; i++) p.push(rng() < 0.3 ? 2 * R90 : R90, true);
    expect(p.refreshMs).toBeCloseTo(R90, 1);
    expect(p.onTimeFrac()).toBeGreaterThan(0.6);
    expect(p.onTimeFrac()).toBeLessThan(0.8);
    const fps = 1000 / p.avg();
    expect(fps).toBeGreaterThan(62); expect(fps).toBeLessThan(76);   // "FPS 60–80" yang dilaporkan pengguna
  });
  it('layar 60 Hz → refresh 16.7 ms', () => {
    const p = new FramePacing();
    for (let i = 0; i < 120; i++) p.push(R60, true);
    expect(p.refreshMs).toBeCloseTo(R60, 1);
  });
  it('sampel rusak (≤ 0, NaN, > 1 s tab tersembunyi) diabaikan; at() urut terlama → terbaru', () => {
    const p = new FramePacing();
    p.push(0); p.push(-5); p.push(NaN); p.push(5000);
    expect(p.count).toBe(0);
    p.push(10); p.push(20); p.push(30);
    expect([p.at(0), p.at(1), p.at(2)]).toEqual([10, 20, 30]);
    for (let i = 0; i < 300; i++) p.push(i);       // melewati kapasitas ring (240)
    expect(p.at(p.count - 1)).toBe(299);
    expect(p.at(0)).toBe(300 - p.count);
  });
});

describe('BodyLerp (benda fisika 60 Hz di layar > 60 Hz)', () => {
  const body = (x: number, y: number, z: number, q = new THREE.Quaternion()) =>
    ({ translation: () => ({ x, y, z }), rotation: () => ({ x: q.x, y: q.y, z: q.z, w: q.w }) }) as never;

  it('render di antara step sebelumnya dan sekarang (alpha), bukan loncat per step', () => {
    const l = new BodyLerp().snap(body(0, 0, 0));
    const q1 = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2);
    l.step(body(2, 4, -6, q1));
    const o = new THREE.Object3D();
    l.apply(o, 0); expect(o.position.toArray()).toEqual([0, 0, 0]);
    l.apply(o, 0.5); expect(o.position.x).toBeCloseTo(1); expect(o.position.y).toBeCloseTo(2); expect(o.position.z).toBeCloseTo(-3);
    expect(o.quaternion.angleTo(new THREE.Quaternion())).toBeCloseTo(Math.PI / 4, 5);
    l.apply(o, 1); expect(o.position.toArray()).toEqual([2, 4, -6]);
    expect(l.pos.toArray()).toEqual([2, 4, -6]);
  });
  it('3 frame render per 2 step (90 Hz vs 60 Hz): benda bergerak di SETIAP frame', () => {
    // granat 12 u/s: posisi per step 0.2 u; frame render pada t = 0, 1/90, 2/90, ... → harus naik monoton tiap frame
    const STEP = 1 / 60, l = new BodyLerp().snap(body(0, 0, 0)), o = new THREE.Object3D();
    let acc = 0, x = 0, last = -1;
    for (let f = 0; f < 30; f++) {
      acc += 1 / 90;
      while (acc >= STEP) { acc -= STEP; x += 12 * STEP; l.step(body(x, 0, 0)); }
      l.apply(o, acc / STEP);
      if (f > 0) expect(o.position.x).toBeGreaterThan(last + 1e-6);
      last = o.position.x;
    }
  });
  it('snapTo (spawn/teleport/reset) tidak meluncur dari posisi lama', () => {
    const l = new BodyLerp().snap(body(5, 5, 5)), o = new THREE.Object3D();
    l.snapTo(new THREE.Vector3(1, 2, 3), new THREE.Quaternion());
    l.apply(o, 0.3);
    expect(o.position.toArray()).toEqual([1, 2, 3]);
  });
});

describe('Material viewmodel terpisah dari dunia (tanpa ganti program shader tiap frame)', () => {
  it('optik viewmodel memakai salinan; kaca tetap bening, tanpa depthWrite', () => {
    const world = createOpticMesh('reddot')!, vm = createOpticMesh('reddot', true)!;
    expect(world.material).toBe(WEAPON_MATERIAL);
    expect(vm.material).toBe(VM_WEAPON_MATERIAL);
    const g = vm.getObjectByName('opticGlass') as THREE.Mesh;
    expect(g.material).toBe(VM_OPTIC_GLASS_MATERIAL);
    expect(VM_OPTIC_GLASS_MATERIAL).not.toBe(OPTIC_GLASS_MATERIAL);
    expect(VM_OPTIC_GLASS_MATERIAL.transparent).toBe(true);
    expect(VM_OPTIC_GLASS_MATERIAL.opacity).toBe(OPTIC_GLASS_MATERIAL.opacity);
    expect(VM_OPTIC_GLASS_MATERIAL.depthWrite).toBe(false);
  });
  it('salinan senjata = sifat PBR sama', () => {
    expect(VM_WEAPON_MATERIAL).not.toBe(WEAPON_MATERIAL);
    expect(VM_WEAPON_MATERIAL.roughness).toBe(WEAPON_MATERIAL.roughness);
    expect(VM_WEAPON_MATERIAL.metalness).toBe(WEAPON_MATERIAL.metalness);
    expect(VM_WEAPON_MATERIAL.vertexColors).toBe(true);
  });
});

describe('Batas FPS rata (pembagi refresh)', () => {
  it('½ di layar 90 Hz: frame dijalankan tiap 2 vsync (22.2 ms), tahan jitter; vsync yang hilang tidak menggeser jadwal', () => {
    const rng = makeRng(5), iv: number[] = [];
    let last = 0, t = 0;
    for (let k = 1; k <= 400; k++) {
      t = k * R90 + (rng() - 0.5) * 0.8;
      if (k === 201) continue;                                    // satu vsync tanpa callback (browser sibuk)
      if (!capSkips(t - last, R90, 2)) { iv.push(t - last); last = t; }
    }
    const even = iv.filter(x => Math.abs(x - 2 * R90) < 1.5).length;
    expect(even / iv.length).toBeGreaterThan(0.98);
    expect(Math.max(...iv)).toBeLessThan(3.6 * R90);
  });
  it('⅓ → tiap 3 vsync; div 1 → tidak pernah melewati', () => {
    let last = 0, n = 0;
    for (let k = 1; k <= 300; k++) { const t = k * R90; if (!capSkips(t - last, R90, 3)) { n++; last = t; } }
    expect(n).toBe(100);
    expect(capSkips(1, R90, 1)).toBe(false);
  });
  it('FramePacing: refresh dari tick (bukan frame yang dibatasi); tepat waktu relatif ke target', () => {
    const p = new FramePacing();
    p.div = 2;
    for (let i = 0; i < 300; i++) { p.tick(R90); if (i % 2) p.push(2 * R90); }
    expect(p.refreshMs).toBeCloseTo(R90, 1);
    expect(p.targetMs).toBeCloseTo(2 * R90, 1);
    expect(p.onTimeFrac()).toBe(1);
    for (let i = 0; i < 10; i++) p.push(3 * R90);                // 10 frame telat 1 vsync
    expect(p.lateFrac(20)).toBeCloseTo(0.5, 5);
  });
  it('setelan: fpsCap hanya 1/2/3 (selain itu → ikut layar)', () => {
    expect(validate({ fpsCap: 2 } as never).fpsCap).toBe(2);
    expect(validate({ fpsCap: 5 } as never).fpsCap).toBe(1);
    expect(validate(null).fpsCap).toBe(1);
  });
});

describe('Resolusi dinamis sadar refresh (GDD §2.3, disetujui pengguna)', () => {
  const DR = CFG.render.dynRes;
  /** Simulasi: biaya GPU ∝ piksel (c ms di skala 1) + CPU 3 ms berurutan; frame telat bila CPU + GPU > 98% target. */
  function run(opts: { c: number; target: number; timer: boolean; secs: number; start?: number; cpuLate?: number }) {
    const ctrl = new DynResController((s) => 1.125 * s);
    ctrl.scale = opts.start ?? 1;
    const dt = 1 / 90, steps = Math.round(opts.secs / dt), changes: { t: number; s: number }[] = [];
    const timeAt = new Map<number, number>();
    for (let i = 0; i < steps; i++) {
      const gpu = opts.c * ctrl.scale * ctrl.scale;
      const late = opts.cpuLate ?? (3 + gpu > opts.target * 0.98 ? 0.25 : 0);
      const sample: DynResSample = { dt, targetMs: opts.target, lateFrac: late, gpuMs: opts.timer ? gpu : null, cpuMs: 3 };
      if (ctrl.update(sample)) changes.push({ t: i * dt, s: ctrl.scale });
      timeAt.set(ctrl.scale, (timeAt.get(ctrl.scale) ?? 0) + dt);
    }
    return { scale: ctrl.scale, changes, timeAt };
  }

  it('90 Hz + timer GPU: HIGH (16 ms di skala 1) turun ke skala tertinggi yang muat lalu DIAM (tanpa bolak-balik)', () => {
    const r = run({ c: 16, target: R90, timer: true, secs: 120 });
    expect(r.scale).toBe(0.7);                                     // 3 + 16 × 0.49 = 10.8 ms ≤ 11.1
    expect(r.changes.length).toBe(3);                              // 1.0 → 0.9 → 0.8 → 0.7, lalu stabil
    for (let i = 1; i < r.changes.length; i++) expect(r.changes[i].t - r.changes[i - 1].t).toBeGreaterThanOrEqual(DR.cooldown - 1e-6);
  });
  it('tanpa timer GPU: mencoba naik dengan backoff berlipat — jarang di level yang terlalu berat', () => {
    const r = run({ c: 16, target: R90, timer: false, secs: 180 });
    expect(r.scale).toBe(0.7);
    expect(r.changes.length).toBeLessThanOrEqual(11);
    expect((r.timeAt.get(0.8) ?? 0) / 180).toBeLessThan(0.08);     // waktu di level yang judder < 8%
  });
  it('frame telat karena CPU (GPU ringan) → resolusi TIDAK diturunkan', () => {
    const r = run({ c: 4, target: R90, timer: true, secs: 30, cpuLate: 0.2 });
    expect(r.scale).toBe(1);
    expect(r.changes.length).toBe(0);
  });
  it('batas ½ (target 22.2 ms): naik kembali ke skala penuh bila muat', () => {
    const r = run({ c: 16, target: 2 * R90, timer: true, secs: 60, start: 0.7 });
    expect(r.scale).toBe(1);
  });
  it('batas GDD tetap: min 0.6, max 1.0, langkah 0.1', () => {
    const heavy = run({ c: 80, target: R90, timer: true, secs: 60 });
    expect(heavy.scale).toBe(DR.min);
    const light = run({ c: 2, target: R90, timer: true, secs: 60, start: 0.6 });
    expect(light.scale).toBe(DR.max);
    for (const r of [heavy, light]) {
      let prev = r === heavy ? 1 : 0.6;
      for (const c of r.changes) { expect(Math.abs(Math.abs(c.s - prev) - DR.step)).toBeLessThan(1e-9); prev = c.s; }
    }
  });
  it('layar 60 Hz: MEDIUM ringan tetap penuh; berat turun seperti GDD', () => {
    expect(run({ c: 9, target: R60, timer: true, secs: 30 }).scale).toBe(1);
    expect(run({ c: 24, target: R60, timer: true, secs: 60 }).scale).toBeLessThan(1);
  });
  it('tanpa timer, level di atas terlalu berat: percobaan naik makin jarang (10 menit ≤ 13 perubahan, jarak ≥ 30 s)', () => {
    const r = run({ c: 16, target: R90, timer: false, secs: 600 });
    expect(r.scale).toBe(0.7);
    expect(r.changes.length).toBeLessThanOrEqual(13);              // turun 3× lalu ≤ 5 percobaan (naik + turun lagi)
    const probes = r.changes.filter((c, i) => i > 0 && c.s > r.changes[i - 1].s).map(c => c.t);
    for (let i = 1; i < probes.length; i++) expect(probes[i] - probes[i - 1]).toBeGreaterThanOrEqual(XCFG.pacing.backoff.start);
    expect((r.timeAt.get(0.8) ?? 0) / 600).toBeLessThan(0.03);
  });
  it('layar 165 Hz (target resolusi ½ refresh = 12.1 ms) + GPU-bound tanpa timer → turun sampai minimum dalam ±8 s', () => {
    const r = run({ c: 40, target: 2000 / 165, timer: false, secs: 20 });
    expect(r.scale).toBe(DR.min);
    expect(r.changes[r.changes.length - 1].t).toBeLessThan(8.5);
    expect(r.changes.length).toBe(4);
  });
  it('setiap perubahan dicatat: changes + lastChange (dari, ke, sebab, waktu)', () => {
    const ctrl = new DynResController((s) => s), dt = 1 / 60;
    for (let i = 0; i < 60; i++) ctrl.update({ dt, targetMs: R60, lateFrac: 0.5, gpuMs: null, cpuMs: 3 });
    expect(ctrl.changes).toBe(1);
    expect(ctrl.lastChange).toMatchObject({ from: 1, to: 0.9, why: 'late' });
    const ref = ctrl.lastChange;
    for (let i = 0; i < 100; i++) ctrl.update({ dt, targetMs: R60, lateFrac: 0, gpuMs: 30, cpuMs: 3 });   // GPU sendiri > 95% target
    expect(ctrl.changes).toBe(2);
    expect(ctrl.lastChange).toBe(ref);                             // objek dipakai ulang
    expect(ctrl.lastChange).toMatchObject({ from: 0.9, to: 0.8, why: 'gpu' });
    expect(ctrl.lastChange.t).toBeGreaterThan(2);
  });
});

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Laporan teman pengguna 2026-12-01: Radeon 890M ULTRA di layar 165 Hz → overlay "layar 41 Hz", "tepat waktu 98%", res ×1.0;
// RTX 4060 → layar 167 Hz, tepat waktu 30%, GPU "…" (timer tanpa sampel), res ×1.0. Timestamp rAF Chrome = waktu vsync: saat
// GPU-bound interval = k × vsync (k ≥ 2), dulu dibaca sebagai refresh.
const R165 = 1000 / 165, R120 = 1000 / 120;

/** Interval terkuantisasi vsync v untuk beban `ms` (rata-rata = ms): k = ⌊ms/v⌋ atau ⌈ms/v⌉ sesuai pecahan, minimal 1 vsync. */
function quant(ms: number, v: number, rng: () => number, jitter = 0.2) {
  const x = ms / v, k = Math.max(1, Math.floor(x) + (rng() < x - Math.floor(x) ? 1 : 0));
  return k * v + (rng() - 0.5) * jitter;
}

describe('FramePacing: refresh lengket, tahan GPU-bound', () => {
  it('(a) 165 Hz: menu ringan lalu GPU-bound 18/24/30 ms (3–5 vsync) → tetap ±165 Hz, frame 24 ms terbaca telat', () => {
    const p = new FramePacing(), rng = makeRng(11), j = () => (rng() - 0.5) * 0.3;
    for (let i = 0; i < 300; i++) { p.push(R165 + j(), true); p.cpu(2); }
    expect(Math.abs(p.refreshMs - R165)).toBeLessThan(R165 * 0.02);
    let worst = 0;
    for (let i = 0; i < 1500; i++) {
      const r = rng(), k = r < 0.1 ? 3 : r < 0.7 ? 4 : 5;          // 890M ULTRA: sebagian besar 24.2 / 30.3 ms
      p.push(k * R165 + j(), true); p.cpu(4.4);
      worst = Math.max(worst, Math.abs(p.refreshMs - R165));
    }
    expect(worst).toBeLessThan(R165 * 0.03);
    expect(1000 / p.refreshMs).toBeGreaterThan(160);
    expect(p.lateFrac(165)).toBeGreaterThan(0.95);                // dulu: target 24.2 ms → "tepat waktu 98%"
    expect(p.refreshChanges).toBe(1);                              // hanya 60 → 165 di awal
  });
  it('(a) GPU-bound SATU kelipatan saja (semua 24.2 ms): tetap 165 Hz — dengan / tanpa timer GPU yang berat', () => {
    for (const gpu of [NaN, 25]) {
      const p = new FramePacing(), rng = makeRng(12);
      for (let i = 0; i < 300; i++) { p.push(R165 + (rng() - 0.5) * 0.3, true); p.cpu(2); }
      p.gpuHint = gpu;
      for (let i = 0; i < 2000; i++) { p.push(4 * R165 + (rng() - 0.5) * 0.3, true); p.cpu(4.4); }
      expect(Math.abs(p.refreshMs - R165)).toBeLessThan(R165 * 0.02);
    }
  });
  it('(a) awal sesi langsung GPU-bound (tanpa menu ringan): basis vsync dari campuran kelipatan → 165 Hz', () => {
    const p = new FramePacing(), rng = makeRng(13);
    for (let i = 0; i < 240; i++) { const r = rng(); p.push((r < 0.15 ? 3 : r < 0.75 ? 4 : 5) * R165 + (rng() - 0.5) * 0.3, true); }
    expect(Math.abs(p.refreshMs - R165)).toBeLessThan(R165 * 0.02);
  });
  it('(a) awal sesi, semua tick satu nilai 24.2 ms: bukan "41 Hz" (layar < 48 Hz tidak wajar tanpa bukti beban ringan)', () => {
    const p = new FramePacing(), rng = makeRng(14);
    for (let i = 0; i < 600; i++) p.push(4 * R165 + (rng() - 0.5) * 0.3, true);
    expect(1000 / p.refreshMs).toBeGreaterThan(80);
    expect(p.lateFrac(100)).toBe(1);                               // → resolusi dinamis turun, laju membaik, basis terungkap
  });
  it('(b) layar 60 Hz sungguhan: ringan maupun GPU-bound (33 / 50 ms) → 60 Hz', () => {
    const p = new FramePacing(), rng = makeRng(15);
    for (let i = 0; i < 300; i++) p.push(R60 + (rng() - 0.5) * 0.4, true);
    expect(Math.abs(p.refreshMs - R60)).toBeLessThan(R60 * 0.01);
    for (let i = 0; i < 600; i++) p.push((rng() < 0.6 ? 2 : 3) * R60 + (rng() - 0.5) * 0.4, true);
    expect(Math.abs(p.refreshMs - R60)).toBeLessThan(R60 * 0.01);
  });
  it('(c) layar 165 → 60 Hz, beban ringan → 60 Hz dalam beberapa detik (tick bukan kelipatan 6.06 ms)', () => {
    const p = new FramePacing(), rng = makeRng(16);
    for (let i = 0; i < 400; i++) { p.push(R165 + (rng() - 0.5) * 0.3, true); p.cpu(2); }
    let at = -1, t = 0;
    for (let i = 0; i < 600; i++) {
      const ms = R60 + (rng() - 0.5) * 0.3;
      p.push(ms, true); p.cpu(2); t += ms;
      if (at < 0 && Math.abs(p.refreshMs - R60) < R60 * 0.02) at = t;
    }
    expect(at).toBeGreaterThan(1000);                              // tidak tergesa (bukti bertahan)
    expect(at).toBeLessThan(8000);
    expect(Math.abs(p.refreshMs - R60)).toBeLessThan(R60 * 0.02);
  });
  it('(c) layar 165 → 60 Hz dengan beban berat (33 / 50 ms) → 60 Hz (beberapa kelipatan basis baru)', () => {
    const p = new FramePacing(), rng = makeRng(17);
    for (let i = 0; i < 400; i++) p.push(R165 + (rng() - 0.5) * 0.3, true);
    let t = 0, at = -1;
    for (let i = 0; i < 400; i++) {
      const ms = (rng() < 0.55 ? 2 : 3) * R60 + (rng() - 0.5) * 0.3;
      p.push(ms, true); t += ms;
      if (at < 0 && Math.abs(p.refreshMs - R60) < R60 * 0.02) at = t;
    }
    expect(at).toBeGreaterThan(0);
    expect(at).toBeLessThan(8000);
  });
  it('(c) 120 → 60 Hz (rasio bulat = ambigu): pindah hanya dengan bukti beban ringan dari timer GPU yang valid', () => {
    const go = (gpu: number) => {
      const p = new FramePacing(), rng = makeRng(18);
      for (let i = 0; i < 300; i++) { p.push(R120 + (rng() - 0.5) * 0.3, true); p.cpu(2); }
      p.gpuHint = gpu;
      for (let i = 0; i < 300; i++) { p.push(R60 + (rng() - 0.5) * 0.3, true); p.cpu(2); }
      return p.refreshMs;
    };
    expect(Math.abs(go(2) - R60)).toBeLessThan(R60 * 0.02);       // CPU 2 + GPU 2 ≪ 16.7 → layar memang 60 Hz
    expect(Math.abs(go(NaN) - R120)).toBeLessThan(R120 * 0.02);   // tanpa timer = sama dengan GPU-bound 2 vsync → tetap
    expect(Math.abs(go(9) - R120)).toBeLessThan(R120 * 0.02);      // GPU 9 ms: bisa jadi GPU-bound → tetap
  });
  it('(d) layar 60 → 165 Hz → langsung (≤ 60 tick)', () => {
    const p = new FramePacing(), rng = makeRng(19);
    for (let i = 0; i < 300; i++) p.push(R60 + (rng() - 0.5) * 0.3, true);
    let n = 0;
    while (Math.abs(p.refreshMs - R165) > R165 * 0.02 && n < 500) { p.push(R165 + (rng() - 0.5) * 0.3, true); n++; }
    expect(n).toBeLessThanOrEqual(60);
  });
  it('(e) VRR: interval tak terkuantisasi saat GPU-bound (7–14 ms) → tetap ±165 Hz; awal sesi VRR → kadens tercepat, bukan lebih lambat', () => {
    const p = new FramePacing(), rng = makeRng(20);
    for (let i = 0; i < 300; i++) p.push(R165 + rng() * 0.5, true);   // jitter VRR di refresh maks
    expect(Math.abs(p.refreshMs - R165)).toBeLessThan(R165 * 0.05);
    let worst = 0;
    for (let i = 0; i < 2000; i++) { p.push(7 + rng() * 7, true); worst = Math.max(worst, p.refreshMs); }
    expect(worst).toBeLessThan(R165 * 1.05);
    const q = new FramePacing();
    for (let i = 0; i < 1000; i++) q.push(7 + rng() * 7, true);
    expect(q.refreshMs).toBeLessThan(8.5);
  });
  it('(f) layar 90 Hz + batas ½, frame GPU-bound 2–3 vsync: refresh tetap dari tick (termasuk callback yang dilewati)', () => {
    const p = new FramePacing(), rng = makeRng(21);
    p.div = 2;
    for (let i = 0; i < 600; i++) {
      p.tick(R90 + (rng() - 0.5) * 0.3);                              // callback yang dilewati batas FPS
      const f = (rng() < 0.7 ? 2 : 3) * R90; p.tick(f - R90); p.push(f);
    }
    expect(Math.abs(p.refreshMs - R90)).toBeLessThan(R90 * 0.02);
    expect(p.targetMs).toBeCloseTo(2 * R90, 1);
  });
  it('tab tersembunyi / kembali / jendela tertutup (rAF dibatasi): refresh tidak berubah', () => {
    const p = new FramePacing(), rng = makeRng(22);
    for (let i = 0; i < 300; i++) p.push(R165 + (rng() - 0.5) * 0.3, true);
    p.push(400, true); p.push(5000, true);
    for (let i = 0; i < 12; i++) p.push(100 + rng() * 5, true);
    let worst = 0;
    for (let i = 0; i < 300; i++) { p.push(R165 + (rng() - 0.5) * 0.3, true); worst = Math.max(worst, Math.abs(p.refreshMs - R165)); }
    expect(worst).toBeLessThan(R165 * 0.02);
  });
  it('burst panjang tick rAF dibatasi (≥ 16 × ±100 ms / ±300 ms) → taksiran TIDAK pindah ke ½ vsync (330 / 120 Hz) yang tak pulih', () => {
    // dulu: basis F ÷ 2 dinilai hanya pada tick ≤ 24 × (F ÷ 2) → tick lambat yang bukan kelipatan tidak ikut dinilai → "lolos" →
    // 330 Hz; sesudahnya tick 6.06 ms = kelipatan bulat taksiran salah → tidak ada bukti "lebih lambat" → tepat waktu 0% selamanya
    for (const [hz, slow, burst] of [[165, 100, 16], [165, 100, 20], [165, 100, 30], [60, 300, 16], [60, 300, 24]] as const) {
      const R = 1000 / hz, p = new FramePacing(), rng = makeRng(40 + burst);
      for (let i = 0; i < 300; i++) p.push(R + (rng() - 0.5) * 0.3, true);
      for (let i = 0; i < burst; i++) p.push(slow + rng() * slow * 0.05, true);
      let fastest = Infinity;
      for (let i = 0; i < 3000; i++) { p.push(R + (rng() - 0.5) * 0.3, true); fastest = Math.min(fastest, p.refreshMs); }
      expect(fastest).toBeGreaterThan(R * 0.97);
      expect(Math.abs(p.refreshMs - R)).toBeLessThan(R * 0.02);
      expect(p.lateFrac(hz)).toBe(0);
    }
  });
  it('tick lambat acak terus-menerus (±11%, tak terkuantisasi) → taksiran tidak pernah lebih cepat dari layar', () => {
    const p = new FramePacing(), rng = makeRng(31);
    for (let i = 0; i < 300; i++) p.push(R165 + (rng() - 0.5) * 0.3, true);
    let fastest = Infinity;
    for (let i = 0; i < 20000; i++) {
      p.push(rng() < 0.11 ? 20 + rng() * 100 : R165 + (rng() - 0.5) * 0.3, true);
      fastest = Math.min(fastest, p.refreshMs);
    }
    expect(fastest).toBeGreaterThan(R165 * 0.97);
  });
  it('awal: nilai 60 Hz sampai cukup tick, lalu refresh sebenarnya', () => {
    const p = new FramePacing();
    for (let i = 0; i < 59; i++) p.push(R165, true);
    expect(p.refreshMs).toBeCloseTo(R60, 5);
    for (let i = 0; i < 31; i++) p.push(R165, true);
    expect(p.refreshMs).toBeCloseTo(R165, 2);
  });
  it('Hemat Energi 30 Hz di layar 165 Hz + timer GPU ringan → refresh 30 Hz (bukti beban ringan)', () => {
    const p = new FramePacing(), rng = makeRng(23);
    for (let i = 0; i < 300; i++) { p.push(R165 + (rng() - 0.5) * 0.3, true); p.cpu(3); }
    p.gpuHint = 3;
    for (let i = 0; i < 200; i++) { p.push(2 * R60 + (rng() - 0.5) * 0.3, true); p.cpu(3); }
    expect(Math.abs(p.refreshMs - 2 * R60)).toBeLessThan(0.7);
  });
  it('lantai laju: target ≥ lantai; dilepas setelah ±1 s frame tepat waktu tanpa lantai (bukan saat frame masih berselang-seling); reset', () => {
    const p = new FramePacing();
    for (let i = 0; i < 120; i++) p.push(R60, true);
    p.setFloor(R60 * 0.9);                                         // lebih pendek dari target → tidak bermakna
    expect(p.floorMs).toBe(0);
    p.setFloor(2 * R60);
    expect(p.targetMs).toBeCloseTo(2 * R60, 5);
    for (let i = 0; i < 100; i++) p.push(2 * R60, true);
    expect(p.lateFrac(30)).toBe(0);                                // laju lantai = tepat waktu
    expect(p.floorMs).toBeCloseTo(2 * R60, 5);
    // beban CPU: frame berselang-seling 1–2 vsync → sebagian masih telat terhadap target tanpa lantai → lantai TETAP (dulu ≥ 20% tick
    // cepat melepasnya dalam ±0.5 s → resolusi turun lagi ke minimum, review 2026-12-02)
    const rng = makeRng(24);
    for (let i = 0; i < 600; i++) p.push((rng() < 0.6 ? 1 : 2) * R60 + (rng() - 0.5) * 0.2, true);
    expect(p.floorMs).toBeCloseTo(2 * R60, 5);
    expect(p.refreshMs).toBeCloseTo(R60, 1);
    let n = 0;
    while (p.floorMs && n < 300) { p.push(R60, true); n++; }       // throttle / beban berakhir
    const sec = Math.round(XCFG.pacing.floor.clearS * 60);
    expect(n).toBeGreaterThanOrEqual(sec);                         // ±1 s frame tepat waktu …
    expect(n).toBeLessThanOrEqual(sec + XCFG.pacing.refresh.every); // … lalu dilepas pada penilaian berikutnya
    p.setFloor(2 * R60); p.reset();
    expect(p.floorMs).toBe(0);
    expect(p.refreshMs).toBeCloseTo(R60, 5);
  });
});

/** GL tiruan untuk GpuTimer: hasil query tersedia `st.lag` frame kemudian (Infinity = tidak pernah); bendera disjoint direset saat
 *  dibaca (seperti Chrome); deleted = query yang dihapus. */
function fakeGl(lag = 2) {
  const st = { frame: 0, ns: 5e6, lag, disjoint: false, disjointReads: 0, deleted: 0,
    results: new Map<object, { at: number; ns: number }>() };
  let cur: object | null = null;
  const gl = {
    QUERY_RESULT_AVAILABLE: 0x8867, QUERY_RESULT: 0x8866,
    getExtension: () => ({ TIME_ELAPSED_EXT: 0x88bf, GPU_DISJOINT_EXT: 0x8fbb }),
    createQuery: () => ({}),
    deleteQuery: (q: object) => { st.results.delete(q); st.deleted++; },
    beginQuery: (_t: number, q: object) => { cur = q; },
    endQuery: () => { st.results.set(cur!, { at: st.frame + st.lag, ns: st.ns }); cur = null; },
    getQueryParameter: (q: object, p: number) => {
      const r = st.results.get(q)!;
      return p === 0x8867 ? st.frame >= r.at : r.ns;
    },
    getParameter: () => { st.disjointReads++; const d = st.disjoint; st.disjoint = false; return d; },
  };
  return { gl: gl as unknown as WebGL2RenderingContext, st };
}

describe('GpuTimer: timer tanpa sampel valid = stale (RTX 4060 teman: "GPU …" terus)', () => {
  it('selalu disjoint → stale setelah gpuStaleMs; sampel valid → pulih; tidak dipakai → tidak stale', () => {
    const { gl, st } = fakeGl();
    let now = 0;
    const g = new GpuTimer(gl, () => now);
    g.need('dynres', true);
    const frame = (disjoint: boolean) => { st.disjoint = disjoint; g.begin(); g.end(); st.frame++; now += 16.7; };
    for (let i = 0; i < 150; i++) frame(true);                     // 2.5 s
    expect(g.count).toBe(0);
    expect(g.stale).toBe(false);
    for (let i = 0; i < 60; i++) frame(true);                      // > 3 s tanpa sampel valid
    expect(g.stale).toBe(true);
    expect(g.disjointCount).toBeGreaterThan(150);
    for (let i = 0; i < 40; i++) frame(false);
    expect(g.stale).toBe(false);
    expect(g.count).toBeGreaterThan(30);
    expect(g.percentile(0.9)).toBeCloseTo(5, 5);
    g.need('dynres', false);
    now += 10000;
    expect(g.stale).toBe(false);                                   // tidak sedang dipakai
    g.need('stats', true);
    expect(g.stale).toBe(false);                                   // baru aktif lagi: beri waktu
  });
  it('disjoint dibaca SEKALI per putaran dan membuang semua hasil yang tersedia saat itu', () => {
    const { gl, st } = fakeGl(3);
    let now = 0;
    const g = new GpuTimer(gl, () => now);
    g.need('x', true);
    for (let i = 0; i < 10; i++) { g.begin(); g.end(); st.frame++; now += 10; }
    expect(g.count).toBeGreaterThan(0);
    const before = g.count, reads = st.disjointReads;
    st.frame += 5;                                                 // beberapa hasil tersedia sekaligus
    st.disjoint = true;
    g.begin(); g.end();
    expect(st.disjointReads).toBe(reads + 1);
    expect(g.count).toBe(before);
  });
  it('recentCount / recentPercentile hanya sampel dalam jendela waktu', () => {
    const { gl, st } = fakeGl(1);
    let now = 0;
    const g = new GpuTimer(gl, () => now);
    g.need('x', true);
    st.ns = 20e6;
    for (let i = 0; i < 40; i++) { g.begin(); g.end(); st.frame++; now += 10; }   // sampel 20 ms
    now += 5000;
    st.ns = 4e6;
    for (let i = 0; i < 40; i++) { g.begin(); g.end(); st.frame++; now += 10; }   // 5 s kemudian: sampel 4 ms
    expect(g.recentCount(1000)).toBeGreaterThanOrEqual(38);
    expect(g.recentCount(1000)).toBeLessThanOrEqual(40);
    expect(g.recentPercentile(0.9, 1000)).toBeCloseTo(4, 5);
    expect(g.percentile(0.9)).toBeCloseTo(20, 5);                   // jendela lama tetap (API overlay)
  });
  it('lonjakan GPU ≥ 7 frame (antrean penuh, query baru ditolak) → timer pulih begitu hasil tersedia lagi', () => {
    // dulu: hasil hanya dibaca setelah query BARU, sedangkan query baru ditolak selama 7 menunggu → macet sepanjang sesi (overlay
    // "GPU …" terus — kemungkinan sebab laporan RTX 4060 teman)
    const { gl, st } = fakeGl(8);
    let now = 0;
    const g = new GpuTimer(gl, () => now);
    g.need('dynres', true);
    const frame = () => { g.begin(); g.end(); st.frame++; now += 6.06; };
    for (let i = 0; i < 10; i++) frame();                         // satu lonjakan: hasil terlambat 8 frame
    st.lag = 2;                                                    // GPU kembali normal
    for (let i = 0; i < 600; i++) frame();
    expect(g.count).toBeGreaterThan(100);
    expect(g.stale).toBe(false);
    expect(g.recentCount(XCFG.pacing.gpuWindowMs)).toBeGreaterThanOrEqual(XCFG.pacing.gpuMinSamples);
    expect(g.lostCount).toBe(0);                                   // hasil yang terlambat tetap dibaca, tidak dibuang
  });
  it('hasil query yang TIDAK PERNAH tersedia dibuang setelah gpuQueryWait frame → query sesudahnya tetap terbaca', () => {
    const { gl, st } = fakeGl(2);
    let now = 0;
    const g = new GpuTimer(gl, () => now);
    g.need('dynres', true);
    const frame = () => { g.begin(); g.end(); st.frame++; now += 16.7; };
    for (let i = 0; i < 20; i++) frame();
    const before = g.validCount;
    st.lag = Infinity; frame(); st.lag = 2;                        // satu query macet selamanya (driver)
    for (let i = 0; i < XCFG.pacing.gpuQueryWait - 5; i++) frame();
    expect(g.validCount - before).toBeLessThan(10);                // menunggu query tertua (urutan hasil dijaga)
    for (let i = 0; i < 200; i++) frame();
    expect(g.lostCount).toBe(1);
    expect(st.deleted).toBe(1);
    expect(g.validCount - before).toBeGreaterThan(150);
    expect(g.stale).toBe(false);
  });
});

describe('Resolusi dinamis: sampel GPU yang layak (timer ada ≠ timer berguna)', () => {
  const W = XCFG.pacing.gpuWindowMs, MIN = XCFG.pacing.gpuMinSamples;
  const fake = (o: { available?: boolean; stale?: boolean; recent?: number; p90?: number }) => ({
    available: o.available ?? true, stale: o.stale ?? false,
    recentCount: (ms: number) => (ms === W ? o.recent ?? 120 : 0), recentPercentile: () => o.p90 ?? 7,
  });
  it('tanpa ekstensi / stale / sampel baru terlalu sedikit → null (GPU dianggap berat, perilaku tanpa timer)', () => {
    expect(dynResGpuMs(fake({ available: false }))).toBeNull();
    expect(dynResGpuMs(fake({ stale: true }))).toBeNull();
    expect(dynResGpuMs(fake({ recent: MIN - 1 }))).toBeNull();
    expect(dynResGpuMs(fake({ recent: MIN, p90: 7.5 }))).toBe(7.5);
  });
});

describe('Lantai laju: resolusi rendah tidak menolong → resolusi naik lagi', () => {
  it('throttle 30 Hz tanpa timer (Mode Daya Rendah / Hemat Energi): turun ke 0.6, laju tetap 33 ms → lantai → kembali 1.0', () => {
    const ctrl = new DynResController((s) => s), dt = 1 / 30, frame = 2 * R60;
    let floor = 0, minT = -1, floorT = -1, fullT = -1;
    for (let i = 0; i < 150 * 30; i++) {
      const target = Math.max(R60, floor), late = frame >= target + R60 * 0.5 ? 1 : 0;
      ctrl.update({ dt, targetMs: target, lateFrac: late, gpuMs: null, cpuMs: 3, frameMs: frame, refreshMs: R60 });
      if (ctrl.floorSuggest) { floor = ctrl.floorSuggest; ctrl.floorSuggest = 0; floorT = i * dt; }
      if (minT < 0 && ctrl.scale === 0.6) minT = i * dt;
      if (floorT >= 0 && fullT < 0 && ctrl.scale === 1) fullT = i * dt;
    }
    expect(minT).toBeGreaterThan(0);
    expect(floor).toBeCloseTo(2 * R60, 3);
    expect(ctrl.scale).toBe(1);
    expect(fullT - floorT).toBeLessThan(30);                       // naik kembali dengan waktu baik GDD 4 s, bukan percobaan 10 s
    expect(ctrl.changes).toBe(8);                                  // 4 turun + 4 naik, tanpa bolak-balik
  });
  it('lantai yang tidak memperpanjang target tidak diusulkan — dan tidak mempercepat percobaan naik tanpa timer (review 2026-12-02)', () => {
    // dulu: usulan = target (median 2 vsync di 165 Hz) ditolak setFloor, tetapi "recover" tetap aktif → naik buta tiap 4 s, bukan 10 s
    const ctrl = new DynResController((s) => s), dt = 1 / 82.5, T = 2 * R165;
    const S = (late: number): DynResSample => ({ dt, targetMs: T, lateFrac: late, gpuMs: null, cpuMs: 4, frameMs: T, frameHiMs: T, refreshMs: R165 });
    ctrl.scale = 0.7;
    for (let t = 0; t < 8; t += dt) { ctrl.update(S(0.1)); expect(ctrl.floorSuggest).toBe(0); }
    expect(ctrl.scale).toBe(0.6);
    let upAt = -1;
    for (let u = 0; u < 15 && upAt < 0; u += dt) if (ctrl.update(S(0))) upAt = u;
    expect(upAt).toBeGreaterThan(XCFG.pacing.goodTimeBlind - 0.5);     // naik buta ±10 s (dengan "recover" palsu: ±4 s)
  });
  it('GPU-bound yang MEMBAIK saat resolusi turun (890M ULTRA) → tanpa lantai, tetap di skala yang menolong', () => {
    const ctrl = new DynResController((s) => s), rng = makeRng(31);
    let floor = 0, t = 0;
    while (t < 60) {
      const f = quant(1 + 26 * ctrl.scale * ctrl.scale, R165, rng);
      const target = Math.max(R165, floor), late = f >= target + R165 * 0.5 ? 1 : 0;
      ctrl.update({ dt: f / 1000, targetMs: target, lateFrac: late, gpuMs: null, cpuMs: 4.4, frameMs: f, refreshMs: R165 });
      if (ctrl.floorSuggest) { floor = ctrl.floorSuggest; ctrl.floorSuggest = 0; }
      t += f / 1000;
    }
    expect(floor).toBe(0);
    expect(ctrl.scale).toBe(0.6);
  });
});

/** Sistem FramePacing + pengendali resolusi lewat jalur PRODUKSI (fillDynResSample + dynResFrameMs = DynamicResolution.update): menu
 *  ringan lalu match (markLoad seperti Game.startMatch; mark: false = tanpa, kontrol negatif), interval frame dari model beban per
 *  skala/waktu — `frame` (bebas, mis. G-Sync tak terkuantisasi), `fixed`, atau `work` terkuantisasi vsync seperti timestamp rAF Chrome.
 *  legacy = target LAMA (target tampilan refresh × batas FPS untuk semua keputusan, seperti sebelum 2026-12-01) — kontrol negatif.
 *  Mengembalikan log perubahan, lantai laju yang diusulkan & pecahan waktu di bawah skala 1. */
function system(o: { refresh: number; menu?: boolean; work: (scale: number, t: number) => number; gpu?: (scale: number) => number | null;
  cpu: number; secs: number; seed: number; fixed?: (scale: number) => number; frame?: (scale: number, rng: () => number) => number;
  legacy?: boolean; mark?: boolean }) {
  const pc = new FramePacing(), ctrl = new DynResController((s) => s), rng = makeRng(o.seed);
  const S: DynResSample = { dt: 0, targetMs: 0, lateFrac: 0, gpuMs: null, cpuMs: 0, frameMs: 0, frameHiMs: 0, refreshMs: 0 };
  if (o.menu !== false) for (let i = 0; i < 300; i++) { pc.push(o.refresh + (rng() - 0.5) * 0.2, true); pc.cpu(2); }
  if (o.mark !== false) { pc.markLoad(); ctrl.resetDescent(); }
  let t = 0, minAt = -1, below = 0;
  const changes: { t: number; s: number; why: string }[] = [], floors: number[] = [];
  while (t < o.secs) {
    const f = o.frame ? o.frame(ctrl.scale, rng) : o.fixed ? o.fixed(ctrl.scale) : quant(o.work(ctrl.scale, t), o.refresh, rng);
    pc.push(f, true); pc.cpu(o.cpu);
    const g = o.gpu ? o.gpu(ctrl.scale) : null;
    pc.gpuHint = g ?? NaN;
    const fm = dynResFrameMs(pc, 0.5), fh = dynResFrameMs(pc, XCFG.pacing.floor.pct);
    if (o.legacy) {
      const target = pc.targetMs;
      S.dt = f / 1000; S.targetMs = target; S.lateFrac = pc.lateFrac(Math.max(20, Math.round(1000 / target)));
      S.gpuMs = g; S.cpuMs = o.cpu; S.frameMs = fm; S.frameHiMs = fh; S.refreshMs = pc.refreshMs;
    } else fillDynResSample(S, pc, f / 1000, g, o.cpu, fm, fh);
    if (ctrl.update(S)) changes.push({ t, s: ctrl.scale, why: ctrl.lastChange.why });
    if (ctrl.floorSuggest) { floors.push(ctrl.floorSuggest); pc.setFloor(ctrl.floorSuggest); ctrl.floorSuggest = 0; }
    t += f / 1000;
    if (ctrl.scale < 1) below += f / 1000;
    if (minAt < 0 && ctrl.scale === CFG.render.dynRes.min) minAt = t;
  }
  return { pc, ctrl, minAt, changes, floors, belowFrac: below / t };
}

describe('Sistem (FramePacing + resolusi dinamis) — laptop teman pengguna, layar 165 Hz', () => {
  it('Radeon 890M ULTRA (GPU ±25 ms, timer tanpa sampel): refresh tetap 165 Hz, turun ke 0.6 dalam ±8 s', () => {
    const r = system({ refresh: R165, work: (s) => 1 + 24 * s * s, cpu: 4.4, secs: 90, seed: 41 });
    expect(Math.abs(r.pc.refreshMs - R165)).toBeLessThan(R165 * 0.03);
    expect(r.minAt).toBeGreaterThan(0);
    expect(r.minAt).toBeLessThan(9);
    expect(r.ctrl.scale).toBe(0.6);
    expect(r.pc.floorMs).toBe(0);
  });
  it('Radeon 890M ULTRA, menu juga GPU-bound (tidak pernah ada tick 1 vsync): refresh dari kelipatan → 165 Hz, turun ke 0.6', () => {
    const r = system({ refresh: R165, menu: false, work: (s) => 1 + 24 * s * s, cpu: 4.4, secs: 60, seed: 47 });
    expect(Math.abs(r.pc.refreshMs - R165)).toBeLessThan(R165 * 0.03);
    expect(r.minAt).toBeGreaterThan(0);
    expect(r.minAt).toBeLessThan(10);
    expect(r.ctrl.scale).toBe(0.6);
  });
  it('Radeon 890M ULTRA dengan timer GPU yang bekerja: sama, lewat p90 GPU > 95% target', () => {
    const r = system({ refresh: R165, work: (s) => 1 + 24 * s * s, gpu: (s) => 1 + 24 * s * s, cpu: 4.4, secs: 30, seed: 42 });
    expect(r.minAt).toBeGreaterThan(0);
    expect(r.minAt).toBeLessThan(9);
    expect(Math.abs(r.pc.refreshMs - R165)).toBeLessThan(R165 * 0.03);
  });
  it('RTX 4060 ULTRA (GPU ±10 ms → 1–2 vsync, timer tanpa sampel): resolusi TETAP penuh — target resolusi ½ refresh', () => {
    // keputusan pengguna 2026-12-01 "usahakan resolusi jangan turun": frame 6.1 / 12.1 ms tepat waktu terhadap 82.5 FPS
    const r = system({ refresh: R165, work: (s) => 10.3 * s * s, cpu: 3.8, secs: 600, seed: 43 });
    expect(Math.abs(r.pc.refreshMs - R165)).toBeLessThan(R165 * 0.03);
    expect(r.ctrl.scale).toBe(1);
    expect(r.ctrl.changes).toBe(0);
    expect(r.pc.onTimeFrac()).toBeLessThan(0.5);                   // statistik tetap jujur terhadap layar 165 Hz
    // target LAMA (165 FPS): turun ke skala yang muat, percobaan naik jarang (sebelum backoff 17 perubahan, sesudahnya ≤ 13)
    const old = system({ refresh: R165, work: (s) => 10.3 * s * s, cpu: 3.8, secs: 600, seed: 43, legacy: true });
    expect(old.ctrl.scale).toBeLessThanOrEqual(0.8);
    expect(old.ctrl.changes).toBeLessThanOrEqual(13);
  }, 30000);   // berat (simulasi ribuan tick); di bawah beban CPU lain > 5 s bawaan vitest
  it('iPhone Mode Daya Rendah (rAF 30 Hz, tanpa timer, tanpa menu 60 Hz): refresh tetap 60, lantai 33 ms, resolusi kembali 1.0', () => {
    const r = system({ refresh: R60, menu: false, work: () => 0, fixed: () => 2 * R60 + 0.05, cpu: 3, secs: 150, seed: 44 });
    expect(r.pc.refreshMs).toBeCloseTo(R60, 1);
    expect(r.pc.floorMs).toBeCloseTo(2 * R60, 1);
    expect(r.ctrl.scale).toBe(1);
  });
  it('MEDIUM ringan di 165 Hz: tidak pernah turun', () => {
    const r = system({ refresh: R165, work: (s) => 3 * s * s, gpu: (s) => 3 * s * s, cpu: 2.5, secs: 60, seed: 45 });
    expect(r.ctrl.changes).toBe(0);
    expect(r.ctrl.scale).toBe(1);
  });
});

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Keputusan pengguna 2026-12-01 "usahakan resolusi jangan turun" (XCFG.pacing.highRefresh): browser tidak bisa mendeteksi G-Sync / VRR
// → di layar ≥ minHz resolusi otomatis mengejar refresh ÷ div (165 Hz → 82.5 FPS), batas FPS ½ / ⅓ yang lebih panjang tetap dipakai;
// layar < minHz tidak berubah. Statistik "tepat waktu" (F3, kotak hitam) tetap terhadap target tampilan.
describe('Target resolusi otomatis di layar refresh tinggi', () => {
  const HR = XCFG.pacing.highRefresh, DR = CFG.render.dynRes;
  /** FramePacing yang sudah menaksir refresh dari menu ringan di `hz`. */
  const paced = (hz: number, div = 1) => {
    const p = new FramePacing(), rng = makeRng(70 + hz);
    for (let i = 0; i < 300; i++) p.push(1000 / hz + (rng() - 0.5) * 0.2, true);
    p.div = div;
    return p;
  };
  // RTX 4060 ULTRA teman (layar 165 Hz G-Sync): 100–125 FPS = frame 8–10 ms (CPU 3 + GPU 5–7 ms, GPU ∝ piksel)
  const gsync = (s: number, rng: () => number) => 3 + (5 + 2 * rng()) * s * s;   // VRR: interval tak terkuantisasi
  const vsync = (s: number, rng: () => number) => quant(3 + 6 * s * s, R165, rng); // vsync 165: 1 atau 2 vsync, rata-rata 9 ms

  it('konfigurasi: minHz 115, ½ refresh', () => {
    expect(HR).toEqual({ minHz: 115, div: 2 });
  });

  it('(a) 165 Hz, frame 8–10 ms (100–125 FPS): skala TIDAK turun — G-Sync & vsync, dengan & tanpa timer GPU', () => {
    for (const [name, frame] of [['gsync', gsync], ['vsync', vsync]] as const) for (const timer of [false, true]) {
      const o = { refresh: R165, work: () => 0, frame, gpu: timer ? (s: number) => 6 * s * s + 0.6 : undefined, cpu: 3, secs: 120, seed: 50 };
      const r = system(o), tag = `${name} timer=${timer}`;
      expect(Math.abs(r.pc.refreshMs - R165), tag).toBeLessThan(R165 * 0.03);
      expect(r.pc.dynTargetMs, tag).toBeCloseTo(2 * r.pc.refreshMs, 9);
      expect(r.ctrl.changes, tag).toBe(0);
      expect(r.ctrl.scale, tag).toBe(1);
      expect(r.pc.floorMs, tag).toBe(0);
      // kontrol negatif: beban yang SAMA dengan target lama (165 FPS) → resolusi turun (laporan teman: ±0.7) → uji ini membedakan
      const old = system({ ...o, legacy: true });
      expect(old.ctrl.changes, tag).toBeGreaterThan(0);
      expect(old.belowFrac, tag).toBeGreaterThan(0.8);
    }
  });

  it('(b) 165 Hz GPU-bound (frame 24–30 ms): tetap turun ke minimum (G-Sync & vsync, dengan & tanpa timer), tanpa lantai laju', () => {
    // CPU 6 + GPU 18–24 ms × skala²: hanya skala minimum yang muat di 82.5 FPS (0.6 → 12.5–14.6 ms, 0.7 → 14.8–17.8 ms)
    const frames = [['gsync', (s: number, rng: () => number) => 6 + (18 + 6 * rng()) * s * s],
      ['vsync', (s: number, rng: () => number) => quant(6 + 21 * s * s, R165, rng)]] as const;
    for (const [name, frame] of frames) for (const timer of [false, true]) {
      const r = system({ refresh: R165, work: () => 0, frame, gpu: timer ? (s) => 21 * s * s : undefined, cpu: 6, secs: 40, seed: 51 });
      const tag = `${name} timer=${timer}`;
      expect(Math.abs(r.pc.refreshMs - R165), tag).toBeLessThan(R165 * 0.03);
      expect(r.minAt, tag).toBeGreaterThan(0);
      expect(r.minAt, tag).toBeLessThan(12);                       // 4 langkah × jeda 2 s GDD
      expect(r.ctrl.scale, tag).toBe(DR.min);
      expect(r.pc.floorMs, tag).toBe(0);                           // resolusi menolong → bukan lantai laju
      expect(r.changes.slice(0, 4).map(c => c.s), tag).toEqual([0.9, 0.8, 0.7, 0.6]);      // langkah GDD 0.1 sampai minimum
      if (!timer) for (const c of r.changes) expect(['late', 'probe'], tag).toContain(c.why);
    }
  });

  it('(c) layar < minHz (60 / 90 / 100 Hz): target & SEMUA keputusan identik dengan sebelumnya (log perubahan sama persis)', () => {
    for (const hz of [60, 90, 100]) for (const div of [1, 2, 3]) {
      const p = paced(hz, div);
      expect(p.dynDiv).toBe(div);
      expect(p.dynTargetMs).toBe(p.targetMs);
      expect(p.dynTargetDiffers).toBe(false);
    }
    const R100 = 10;
    const loads = [
      { refresh: R90, work: (s: number) => 3 + 16 * s * s, cpu: 3 },                                   // HIGH judder
      { refresh: R90, work: (s: number) => 3 + 16 * s * s, gpu: (s: number) => 16 * s * s, cpu: 3 },   // + timer GPU
      { refresh: R90, work: (s: number) => 4 + 40 * s * s, cpu: 4 },                                   // berat → minimum
      { refresh: R90, work: (s: number) => 2 + 3 * s * s, gpu: (s: number) => 3 * s * s, cpu: 2 },    // ringan
      { refresh: R60, work: (s: number) => 3 + 24 * s * s, cpu: 3 },
      { refresh: R60, menu: false, work: () => 0, fixed: () => 2 * R60 + 0.05, cpu: 3 },               // throttle 30 Hz → lantai laju
      { refresh: R100, work: (s: number) => 3 + 12 * s * s, cpu: 3 },
    ];
    let moved = 0;
    for (const [i, l] of loads.entries()) {
      const a = system({ ...l, secs: 150, seed: 80 + i }), b = system({ ...l, secs: 150, seed: 80 + i, legacy: true });
      expect(a.changes, `beban ${i}`).toEqual(b.changes);
      expect([a.ctrl.scale, a.pc.floorMs, a.pc.refreshMs]).toEqual([b.ctrl.scale, b.pc.floorMs, b.pc.refreshMs]);
      moved += a.changes.length;
    }
    expect(moved).toBeGreaterThan(10);                             // beban-beban di atas memang memicu keputusan
  });

  it('(d) 165 Hz + batas FPS ⅓ (55 FPS): target ⅓ yang lebih panjang dipakai, bukan ½', () => {
    const p = paced(165, 3);
    expect(p.dynDiv).toBe(3);
    expect(p.dynTargetMs).toBe(p.targetMs);
    expect(p.dynTargetMs).toBeCloseTo(3 * p.refreshMs, 9);
    expect(p.dynTargetDiffers).toBe(false);
    p.div = 2;
    expect([p.dynDiv, p.dynTargetDiffers]).toEqual([2, false]);
    p.div = 1;
    expect([p.dynDiv, p.dynTargetDiffers]).toEqual([2, true]);
    // frame tiap 3 vsync (callback rAF yang dilewati batas FPS tetap jadi tick): 18.2 ms tepat waktu terhadap ⅓ — dengan ½ (12.1 ms,
    // batas telat 15.2 ms) frame ini telat semua dan resolusi akan turun
    const run3 = (vsyncs: (s: number) => number) => {
      const pc = paced(165, 3), ctrl = new DynResController((s) => s), rng = makeRng(90);
      const S: DynResSample = { dt: 0, targetMs: 0, lateFrac: 0, gpuMs: null, cpuMs: 0, frameMs: 0, refreshMs: 0 };
      for (let t = 0; t < 60;) {
        const k = vsyncs(ctrl.scale);
        for (let j = 0; j < k; j++) pc.tick(R165 + (rng() - 0.5) * 0.2);
        const f = k * R165 + (rng() - 0.5) * 0.2;
        pc.push(f); pc.cpu(3);
        ctrl.update(fillDynResSample(S, pc, f / 1000, null, 3, pc.recentFrameMs(60)));
        t += f / 1000;
      }
      return { pc, ctrl, S };
    };
    const fits = run3(() => 3);
    expect(Math.abs(fits.pc.refreshMs - R165)).toBeLessThan(R165 * 0.03);
    expect(fits.S.targetMs).toBeCloseTo(3 * fits.pc.refreshMs, 9);
    expect(fits.ctrl.changes).toBe(0);
    const heavy = run3((s) => (s > 0.75 ? 4 : 3));                // 4 vsync (24.2 ms) telat terhadap ⅓ → turun sampai muat
    expect(heavy.ctrl.scale).toBe(0.7);
  });

  it('(e) 120 Hz → target 60 FPS; 144 → 72; 165 → 82.5; 240 → 120; batas minHz', () => {
    for (const [hz, fps] of [[120, 60], [144, 72], [165, 82.5], [240, 120]]) {
      const p = paced(hz);
      expect(1000 / p.refreshMs).toBeCloseTo(hz, 0);
      expect(1000 / p.dynTargetMs, `${hz} Hz`).toBeCloseTo(fps, 0);
      expect(p.targetMs).toBe(p.refreshMs);                         // target tampilan tetap refresh × batas FPS
      expect(p.dynTargetDiffers).toBe(true);
    }
    const p = new FramePacing();
    p.refreshMs = 1000 / (HR.minHz + 1);
    expect(p.dynDiv).toBe(HR.div);
    p.refreshMs = 1000 / (HR.minHz - 1);
    expect(p.dynDiv).toBe(1);
    // 120 Hz: frame 2 vsync (16.7 ms, 60 FPS) → resolusi tetap
    const ok = system({ refresh: R120, work: () => 0, fixed: () => 2 * R120, cpu: 3, secs: 30, seed: 91 });
    expect(Math.abs(ok.pc.refreshMs - R120)).toBeLessThan(R120 * 0.02);
    expect(ok.ctrl.changes).toBe(0);
    expect(ok.pc.onTimeFrac()).toBe(0);                            // jujur: 60 FPS di layar 120 Hz bukan "tepat waktu"
    // GPU-bound 3 vsync (25 ms) → turun HANYA sampai muat di 60 FPS (0.8: 16.4 ms); target lama (120 FPS) → minimum
    const heavy = { refresh: R120, work: (s: number) => 3 + 21 * s * s, cpu: 3, secs: 30, seed: 91 };
    const now = system(heavy), old = system({ ...heavy, legacy: true });
    expect(now.ctrl.scale).toBe(0.8);
    expect(now.belowFrac).toBeGreaterThan(0.9);
    expect(old.ctrl.scale).toBe(DR.min);
  });

  it('(f) statistik tampilan TIDAK berubah: onTimeFrac / lateFrac tetap terhadap refresh × batas FPS', () => {
    const p = paced(165), rng = makeRng(92);
    for (let i = 0; i < 400; i++) p.push(gsync(1, rng), true);
    const lim = p.targetMs + p.refreshMs * 0.5;
    expect(p.targetMs).toBeCloseTo(p.refreshMs, 12);
    let ok = 0;
    for (let k = 0; k < p.count; k++) if (p.at(k) < lim) ok++;
    expect(p.onTimeFrac()).toBe(ok / p.count);                     // definisi lama, dihitung ulang dari sampel
    let late = 0;
    for (let k = p.count - 100; k < p.count; k++) if (p.at(k) >= lim) late++;
    expect(p.lateFrac(100)).toBe(late / 100);
    expect(p.lateFrac(100)).toBe(p.lateFracFor(p.targetMs, 100));
    expect(p.lateFrac(100)).toBeGreaterThan(0.3);                  // 100–125 FPS di layar 165 Hz memang tidak tepat waktu …
    expect(p.lateFracFor(p.dynTargetMs, 100)).toBe(0);             // … tetapi tidak telat terhadap target resolusi
    expect(p.lateFracFor(p.targetMs, 100000)).toBe(p.lateFrac(p.count));
    expect(new FramePacing().lateFracFor(10, 50)).toBe(0);         // tanpa sampel
  });

  it('lantai laju di layar refresh tinggi: hanya lantai > target resolusi yang dipasang; throttle 30 Hz di 120 Hz → kembali 1.0', () => {
    const p = paced(165);
    p.setFloor(2 * p.refreshMs);                                   // = target resolusi: tidak mengubah keputusan → ditolak
    expect(p.floorMs).toBe(0);
    expect(p.targetMs).toBeCloseTo(R165, 1);                       // target tampilan tidak bergeser
    p.setFloor(3 * p.refreshMs);
    expect(p.floorMs).toBeCloseTo(3 * p.refreshMs, 9);
    expect(p.targetMs).toBeCloseTo(3 * p.refreshMs, 9);
    expect(p.dynTargetMs).toBeCloseTo(3 * p.refreshMs, 9);
    expect(p.dynTargetDiffers).toBe(false);
    const q = paced(90);
    q.setFloor(2 * q.refreshMs);                                   // layar < minHz: aturan lama (lebih panjang dari refresh × batas)
    expect(q.floorMs).toBeCloseTo(2 * q.refreshMs, 9);
    // Hemat Energi 30 Hz di layar 120 Hz tanpa timer: turun ke minimum, laju tidak membaik → lantai 33.3 ms → naik lagi ke 1.0
    const r = system({ refresh: R120, work: () => 0, fixed: () => 4 * R120 + 0.05, cpu: 3, secs: 150, seed: 93 });
    expect(Math.abs(r.pc.refreshMs - R120)).toBeLessThan(R120 * 0.02);
    expect(r.minAt).toBeGreaterThan(0);
    expect(Math.abs(r.pc.floorMs - 4 * R120)).toBeLessThan(0.2);   // 4 × taksiran refresh (bisa ±0.02 ms dari 8.33)
    expect(r.ctrl.scale).toBe(1);
    // throttle 60 Hz di layar 120 Hz (2 vsync) = tepat target resolusi → tidak turun sama sekali (dulu: turun → lantai → naik)
    const h = system({ refresh: R120, work: () => 0, fixed: () => 2 * R120 + 0.05, cpu: 3, secs: 60, seed: 94 });
    expect(h.ctrl.changes).toBe(0);
    expect(h.pc.floorMs).toBe(0);
  });

  it('DynamicResolution.update memakai target resolusi (renderer & timer GPU tiruan)', () => {
    vi.stubGlobal('innerWidth', 1717); vi.stubGlobal('innerHeight', 965); vi.stubGlobal('devicePixelRatio', 1);
    try {
      const go = (frame: (rng: () => number, scale: number) => number) => {
        const pc = paced(165), rng = makeRng(95);
        let calls = 0;
        const renderer = { setPixelRatio: () => { calls++; } } as unknown as THREE.WebGLRenderer;
        const gpu = { need() { /* tiruan */ }, reset() { /* tiruan */ }, available: false, stale: false, recentCount: () => 0,
          recentPercentile: () => 0 } as unknown as GpuTimer;
        const dr = new DynamicResolution(renderer, { maxPixelRatio: 2, maxInternalPixels: 5_200_000 } as Preset, pc, gpu);
        for (let t = 0; t < 30;) { const f = frame(rng, dr.scale); pc.push(f, true); pc.cpu(3); dr.update(f / 1000); t += f / 1000; }
        return { dr, calls };
      };
      const fast = go((rng) => gsync(1, rng));                     // 100–125 FPS: tetap penuh, pixel ratio tidak disentuh
      expect([fast.dr.scale, fast.dr.changes, fast.calls]).toEqual([1, 0, 0]);
      const slow = go((rng, s) => quant(1 + 24 * s * s, R165, rng)); // 890M ULTRA ±40 FPS (GPU ∝ piksel): turun
      expect(slow.dr.scale).toBeLessThanOrEqual(0.7);
      expect(slow.calls).toBe(slow.dr.changes);
      expect(slow.dr.lastChange.why).toBe('late');
    } finally { vi.unstubAllGlobals(); }
  });
});

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Review 2026-12-02 (perbaikan akhir "usahakan resolusi jangan turun"):
// (1) dua kadens NYATA berasio (k+1):k di jendela tick (layar berganti 90 ↔ 60 / 120 ↔ 90 / 144 ↔ 96 Hz, menu 165 Hz → VRR 110 / 66 FPS)
//     dijelaskan basis tersirat F ÷ k → "layar 180–360 Hz" yang tak pulih: resolusi turun permanen, batas FPS ½ mati;
// (2) target resolusi layar refresh tinggi dihitung dari taksiran yang di layar VRR bisa mengikuti laju GPU stabil → melompat 2× /
//     berkedip di sekitar 115 Hz (plafon & backoff ikut direset) → kini dari refresh PANEL (FramePacing.panelMs);
// (3) lantai laju tidak pernah bertahan untuk beban CPU yang berselang-seling 2–3 vsync tanpa timer GPU → resolusi diam di minimum
//     (median dibulatkan = target → ditolak; ≥ 20% tick cepat melepasnya) → kini persentil 95 & pelepasan dari frame tepat waktu;
//     median awal penurunan hanya dari frame match (markLoad), bukan frame menu.
describe('Review: kadens (k+1):k, refresh panel, lantai laju beban CPU', () => {
  const FL = XCFG.pacing.floor;
  /** FramePacing setelah menu ringan `ticks` tick di `hz`. */
  const menu = (hz: number, seed: number, ticks = 400) => {
    const p = new FramePacing(), rng = makeRng(seed);
    for (let i = 0; i < ticks; i++) p.push(1000 / hz + (rng() - 0.5) * 0.2, true);
    return { p, rng };
  };

  it('layar berganti refresh berasio (k+1):k → refresh baru, tidak pernah lebih cepat dari layar; batas FPS ½ tetap bekerja', () => {
    for (const [a, b] of [[90, 60], [60, 90], [120, 90], [90, 120], [144, 96], [96, 144], [165, 110], [110, 165], [120, 80]]) {
      const A = 1000 / a, B = 1000 / b, { p, rng } = menu(a, a * 7 + b);
      let t = 0, fastest = Infinity, at = -1;
      while (t < 15000) {
        const f = B + (rng() - 0.5) * 0.2;
        p.push(f, true); t += f;
        fastest = Math.min(fastest, p.refreshMs);
        if (at < 0 && Math.abs(p.refreshMs - B) < B * 0.02) at = t;
      }
      const tag = `${a}→${b} Hz`;
      expect(1000 / fastest, tag).toBeLessThan(Math.max(a, b) * 1.03);   // dulu 180 / 288 / 330 / 360 Hz SELAMANYA
      expect(Math.abs(p.refreshMs - B), tag).toBeLessThan(B * 0.02);
      expect(at, tag).toBeGreaterThan(0);
      expect(at, tag).toBeLessThan(b > a ? 1000 : 8000);                 // lebih cepat: langsung; lebih lambat: bukti ±3 s
      expect(capSkips(B, p.refreshMs, 2), tag).toBe(true);               // batas ½: callback 1 vsync sesudahnya dilewati
      expect(p.lateFrac(60), tag).toBe(0);                               // frame 1 vsync layar baru = tepat waktu
      void A;
    }
  });

  it('ganti layar (k+1):k dengan resolusi otomatis tanpa timer (beban ringan): kembali / tetap 1.0, tanpa lantai', () => {
    for (const [a, b] of [[90, 60], [60, 90], [120, 90], [90, 120], [165, 110], [144, 96]]) {
      const B = 1000 / b, { p, rng } = menu(a, a * 3 + b), ctrl = new DynResController((s) => s);
      const S: DynResSample = { dt: 0, targetMs: 0, lateFrac: 0, gpuMs: null, cpuMs: 0, frameMs: 0, frameHiMs: 0, refreshMs: 0 };
      p.markLoad();
      for (let t = 0; t < 60;) {
        const f = B + (rng() - 0.5) * 0.2;
        p.push(f, true); p.cpu(3);
        ctrl.update(fillDynResSample(S, p, f / 1000, null, 3, dynResFrameMs(p, 0.5), dynResFrameMs(p, FL.pct)));
        if (ctrl.floorSuggest) { p.setFloor(ctrl.floorSuggest); ctrl.floorSuggest = 0; }
        t += f / 1000;
      }
      const tag = `${a}→${b} Hz`;
      expect(ctrl.scale, tag).toBe(1);                                    // dulu 90 → 60: 0.8 + lantai, 90 → 120: 0.6 selamanya
      expect(p.floorMs, tag).toBe(0);
      expect(Math.abs(p.refreshMs - B), tag).toBeLessThan(B * 0.02);
      // lebih cepat: paling banyak satu turun sesaat (frame layar lama di jendela ±1 s dinilai terhadap target baru, 60 → 90) + naik lagi
      if (b > a) expect(ctrl.changes, tag).toBeLessThanOrEqual(2);
    }
  });

  it('menu 165 Hz → VRR stabil (66–120 FPS ±1–3%): tidak pernah "330 Hz"; target resolusi tetap ½ panel walau taksiran mengikuti laju GPU', () => {
    for (const fps of [110, 66, 100, 120]) for (const jit of [0.01, 0.03]) {
      const { p, rng } = menu(165, fps * 10 + jit * 100);
      let t = 0, fastest = Infinity, minD = Infinity, maxD = 0;
      while (t < 20000) {
        const f = (1000 / fps) * (1 + (rng() * 2 - 1) * jit);
        p.push(f, true); t += f;
        fastest = Math.min(fastest, p.refreshMs); minD = Math.min(minD, p.dynTargetMs); maxD = Math.max(maxD, p.dynTargetMs);
      }
      const tag = `${fps} FPS ±${jit * 100}%`;
      expect(1000 / fastest, tag).toBeLessThan(170);                     // dulu 330 Hz di 20/20 benih (110 / 66 FPS ±1–2%)
      expect(Math.abs(p.panelMs - R165), tag).toBeLessThan(R165 * 0.02);  // panel tetap 165 Hz …
      expect(minD, tag).toBeGreaterThan(2 * R165 * 0.98);                // … target resolusi ≥ ½ panel (dulu 3.03 / 6.06 ms) …
      // … dan tidak mengikuti laju GPU ke atas selama laju itu > ½ panel (dulu 120 FPS → 16.7 ms, batas telat 48 FPS)
      expect(maxD, tag).toBeLessThan(fps > 82.5 ? 2 * R165 * 1.02 : (1000 / fps) * (1 + jit) * 1.03);
    }
  });

  it('VRR 113–117 FPS bergeser pelan: target resolusi konstan, 0 perubahan skala (dulu ½ ↔ 1× berkedip 6× per menit)', () => {
    const { p, rng } = menu(165, 3, 300), ctrl = new DynResController((s) => s);
    const S: DynResSample = { dt: 0, targetMs: 0, lateFrac: 0, gpuMs: null, cpuMs: 0, frameMs: 0, frameHiMs: 0, refreshMs: 0 };
    p.markLoad();
    let t = 0, minD = Infinity, maxD = 0, minHz = Infinity;
    while (t < 60000) {
      const f = (1000 / (115 + 2 * Math.sin(t / 3000))) * (1 + (rng() - 0.5) * 0.03);
      p.push(f, true); p.cpu(3);
      ctrl.update(fillDynResSample(S, p, f / 1000, null, 3, dynResFrameMs(p, 0.5), dynResFrameMs(p, FL.pct)));
      if (ctrl.floorSuggest) { p.setFloor(ctrl.floorSuggest); ctrl.floorSuggest = 0; }
      t += f;
      if (t > 1000) { minD = Math.min(minD, p.dynTargetMs); maxD = Math.max(maxD, p.dynTargetMs); minHz = Math.min(minHz, 1000 / p.refreshMs); }
    }
    expect(minHz).toBeLessThan(118);                                     // taksiran memang mengikuti laju GPU (jalur 'single') …
    expect(maxD - minD).toBeLessThan(0.05);                              // … target resolusi tidak
    expect(maxD).toBeLessThan(2 * R165 * 1.02);
    expect(ctrl.changes).toBe(0);
    // pergeseran pelan 165 → 100 FPS lewat penghalusan ±2% per taksiran: panel bergeser ≤ eps dari nilai terakhirnya
    const q = menu(165, 4, 300);
    for (let t2 = 0; t2 < 30000;) { const f = (R165 + (10 - R165) * Math.min(1, t2 / 20000)) * (1 + (q.rng() - 0.5) * 0.02); q.p.push(f, true); t2 += f; }
    expect(q.p.refreshMs).toBeGreaterThan(9.5);
    expect(q.p.panelMs).toBeLessThan(R165 * (1 + XCFG.pacing.refresh.eps) + 0.01);
    expect(q.p.dynTargetMs).toBeLessThan(2 * R165 * 1.03);
  });

  it('panel: layar diganti, beban ringan (satu nilai, bisa juga VRR) → panel tetap; frame 1–2 vsync (terkuantisasi) → panel ikut layar baru', () => {
    for (const [hz, keep, conf] of [[144, 2 * R165, 2000 / 144], [120, 2 * R165, 2 * R120], [100, 2 * R165, 10], [60, R60, R60]]) {
      const v = 1000 / hz, { p, rng } = menu(165, hz);
      for (let t = 0; t < 8000;) { const f = v + (rng() - 0.5) * 0.2; p.push(f, true); t += f; }
      const tag = `165 → ${hz} Hz`;
      expect(Math.abs(p.refreshMs - v), tag).toBeLessThan(v * 0.02);
      expect(Math.abs(p.panelMs - R165), tag).toBeLessThan(R165 * 0.02);
      expect(p.panelDiffers, tag).toBe(true);                            // F3: "layar N Hz (panel 165)"
      expect(p.dynTargetMs, tag).toBeCloseTo(keep, 0);                   // 60 Hz: refresh × batas FPS tetap menang (16.7 > 12.1)
      expect(p.targetMs, tag).toBeCloseTo(v, 1);                         // statistik tampilan tetap terhadap layar baru
      for (let t = 0; t < 8000;) { const f = (rng() < 0.7 ? 1 : 2) * v + (rng() - 0.5) * 0.2; p.push(f, true); t += f; }
      expect(Math.abs(p.panelMs - v), tag).toBeLessThan(v * 0.02);
      expect(p.panelDiffers, tag).toBe(false);
      expect(p.dynTargetMs, tag).toBeCloseTo(conf, 0);                   // aturan layar < / ≥ 115 Hz sesuai layar baru
    }
  });

  it('awal sesi GPU-bound tanpa menu (2/3 atau 3/4 vsync): basis tersirat tetap dipakai — taksiran belum pernah diisi dari tick', () => {
    for (const [hz, a, b] of [[120, 2, 3], [165, 2, 3], [165, 3, 4], [144, 2, 3], [240, 3, 4]]) {
      const v = 1000 / hz, p = new FramePacing(), rng = makeRng(hz + a);
      for (let i = 0; i < 600; i++) p.push((rng() < 0.5 ? a : b) * v + (rng() - 0.5) * 0.2, true);
      expect(Math.abs(p.refreshMs - v), `${hz} Hz ${a}/${b}`).toBeLessThan(v * 0.02);
      expect(Math.abs(p.panelMs - v), `${hz} Hz ${a}/${b}`).toBeLessThan(v * 0.02);
    }
  });

  it('beban CPU tanpa timer GPU (165 Hz 13 / 14.3 / 16 / 20 ms, 90 Hz 13 / 15 ms): lantai p95 → resolusi kembali 1.0; beban hilang → lantai lepas', () => {
    // dulu: 165 Hz 13 / 14.3 ms → usulan 12.1 (= target) ditolak, 16 ms → lantai 18.2 dilepas ±0.5 s → skala 0.6 selamanya
    for (const [hz, w, k] of [[165, 13, 3], [165, 14.3, 3], [165, 16, 3], [165, 20, 4], [90, 13, 2], [90, 15, 2]]) {
      const v = 1000 / hz, tag = `${hz} Hz kerja ${w} ms`;
      const r = system({ refresh: v, work: (_s, t) => (t < 60 ? w : 3), cpu: w, secs: 100, seed: Math.round(hz + w * 10) });
      expect(r.minAt, tag).toBeGreaterThan(0);                           // tanpa timer: turun dulu (telat & GPU tak diketahui) …
      expect(r.floors.length, tag).toBe(1);
      expect(r.floors[0] / r.pc.refreshMs, tag).toBeCloseTo(k, 1);       // … lantai = kelipatan vsync yang membuat p95 tepat waktu …
      const back = r.changes.find((c) => c.t > r.minAt && c.s === 1);
      expect(back, tag).toBeTruthy();
      expect(back!.t, tag).toBeLessThan(40);                             // … lalu naik kembali secepat GDD (4 s per langkah)
      expect(r.ctrl.scale, tag).toBe(1);
      expect(r.pc.floorMs, tag).toBe(0);                                 // beban hilang (t ≥ 60 s) → frame tepat waktu ±1 s → lepas
      expect(r.changes.filter((c) => c.t > back!.t).length, tag).toBe(0);
    }
    // selama beban masih ada, lantai bertahan (frame 2–3 vsync tetap sebagian telat terhadap target tanpa lantai)
    const hold = system({ refresh: R165, work: () => 14.3, cpu: 14.3, secs: 120, seed: 61 });
    expect(hold.ctrl.scale).toBe(1);
    expect(hold.pc.floorMs).toBeCloseTo(3 * hold.pc.refreshMs, 1);
    expect(hold.ctrl.changes).toBe(8);                                   // 4 turun + 4 naik, tanpa bolak-balik
  });

  it('awal match setelah menu ringan, GPU-bound yang MEMBAIK saat resolusi turun: tanpa lantai palsu (markLoad); tanpa markLoad → lantai palsu', () => {
    for (const [hz, g] of [[165, 49], [165, 34], [90, 49]] as const) {
      const v = 1000 / hz, tag = `${hz} Hz GPU ${g} ms`;
      const o = { refresh: v, work: (s: number) => 1 + g * s * s, cpu: 4.4, secs: 60, seed: 41 };
      const r = system(o);
      expect(r.ctrl.scale, tag).toBe(CFG.render.dynRes.min);
      expect(r.floors, tag).toEqual([]);
      expect(r.pc.floorMs, tag).toBe(0);
      expect(r.pc.onTimeFrac(), tag).toBeLessThan(0.9);                  // statistik tetap jujur (dulu lantai palsu → "tepat waktu 93%")
      // kontrol negatif: median awal penurunan dari frame MENU (6 / 11 ms) → "tidak membaik" → lantai palsu
      const bad = system({ ...o, mark: false });
      expect(bad.floors.length, tag).toBeGreaterThan(0);
      expect(bad.pc.floorMs, tag).toBeGreaterThan(bad.pc.dynBaseMs * 1.2);
    }
  });

  it('dynResFrameMs: hanya frame sejak markLoad (min floor.minFrames, maks floor.frames terbaru); belum pernah ditandai = semua', () => {
    const p = new FramePacing();
    for (let i = 0; i < 100; i++) p.push(5);
    expect(p.framesSinceMark).toBe(100);
    expect(dynResFrameMs(p, 0.5)).toBe(5);
    p.markLoad();
    expect(dynResFrameMs(p, 0.5)).toBe(0);
    for (let i = 0; i < FL.minFrames - 1; i++) p.push(20);
    expect(dynResFrameMs(p, 0.5)).toBe(0);                               // belum cukup frame beban baru
    p.push(20);
    expect(dynResFrameMs(p, 0.5)).toBe(20);
    expect(dynResFrameMs(p, 0.95)).toBe(20);                             // frame menu (5 ms) tidak ikut
    for (let i = 0; i < FL.frames; i++) p.push(i < FL.frames / 2 ? 10 : 30);
    expect(dynResFrameMs(p, 0.5)).toBe(30);                              // floor.frames terbaru saja
    expect(p.framesSinceMark).toBe(FL.minFrames + FL.frames);
  });
});

// QA 2026-12-02 (STB-08): konteks WebGL pulih → frame kompilasi ulang shader (0.4–1.3 s) dulu dihitung frame telat → skala ULTRA turun
// 0.1 tiap pemulihan (0.9 → 0.6) walau waktu GPU sebelum/sesudah sama. Engine memanggil dynRes.hold(3) saat pulih.
describe('Resolusi dinamis: jeda keputusan sesudah konteks WebGL pulih', () => {
  const dt = 1 / 90;
  /** Urutan pemulihan: 1.3 s frame beku (dt dijepit 0.1 oleh GameLoop) lalu ±1 s jendela berisi frame telat, lalu normal 3 s. */
  function recover(ctrl: DynResController) {
    let changed = 0;
    for (let i = 0; i < 13; i++) if (ctrl.update({ dt: 0.1, targetMs: R90, lateFrac: 1, gpuMs: null, cpuMs: 3 })) changed++;
    for (let i = 0; i < 90; i++) if (ctrl.update({ dt, targetMs: R90, lateFrac: 0.6 * (1 - i / 90), gpuMs: null, cpuMs: 3 })) changed++;
    for (let i = 0; i < 270; i++) if (ctrl.update({ dt, targetMs: R90, lateFrac: 0, gpuMs: null, cpuMs: 3 })) changed++;
    return changed;
  }
  const settled = () => {
    const c = new DynResController((s) => s);
    c.scale = 0.9;
    for (let i = 0; i < 300; i++) c.update({ dt, targetMs: R90, lateFrac: 0, gpuMs: null, cpuMs: 3 });   // stabil 3.3 s
    return c;
  };
  it('kontrol: tanpa jeda, frame beku pemulihan menurunkan skala (bug lama)', () => {
    const c = settled();
    expect(recover(c)).toBeGreaterThan(0);
    expect(c.scale).toBeLessThan(0.9);
  });
  it('hold(3): skala tidak turun & tidak ada lantai laju; 6 pemulihan beruntun tetap 0.9', () => {
    const c = settled();
    for (let k = 0; k < 6; k++) { c.hold(3); expect(recover(c)).toBe(0); }
    expect(c.scale).toBe(0.9);
    expect(c.floorSuggest).toBe(0);
  });
  it('sesudah jeda: telat sungguhan tetap menurunkan skala seperti biasa', () => {
    const c = settled();
    c.hold(3);
    recover(c);
    let changed = false;
    for (let i = 0; i < 300 && !changed; i++) changed = c.update({ dt, targetMs: R90, lateFrac: 0.3, gpuMs: null, cpuMs: 3 });
    expect(changed).toBe(true);
    expect(c.scale).toBe(0.8);
  });
});

// QA 2026-12-02 (STB-06): devicePixelRatio berubah tanpa resize (pindah monitor berskala lain) dulu tidak diterapkan → kanvas tetap
// DPR lama (1920×1080 di DPR 1 = ±2.1× biaya GPU). Media query `resolution` tidak memberi 'change' di emulasi CDP (terukur) →
// DynamicResolution.update membandingkan devicePixelRatio tiap frame dengan yang terakhir diterapkan (onDpr → Engine.resize → apply).
describe('Pantau devicePixelRatio tanpa resize', () => {
  const gpu = { need() { /* tiruan */ }, reset() { /* tiruan */ }, available: false, stale: false, recentCount: () => 0,
    recentPercentile: () => 0 } as unknown as GpuTimer;
  it('DPR berubah → onDpr ≤ 1 frame, pixel ratio = DPR baru; tanpa perubahan tidak dipanggil (tidak ada kerja tiap frame)', () => {
    vi.stubGlobal('devicePixelRatio', 1.5);
    vi.stubGlobal('innerWidth', 1280); vi.stubGlobal('innerHeight', 720);
    try {
      const ratios: number[] = [];
      const renderer = { setPixelRatio: (r: number) => { ratios.push(r); } } as unknown as THREE.WebGLRenderer;
      const dr = new DynamicResolution(renderer, { maxPixelRatio: 2, maxInternalPixels: 8_000_000 } as Preset, new FramePacing(), gpu);
      dr.enabled = false;
      dr.apply();
      const onDpr = vi.fn(() => dr.apply());               // Engine: resize() → dynRes.apply()
      dr.onDpr = onDpr;
      for (let i = 0; i < 30; i++) dr.update(1 / 60);
      expect(onDpr).not.toHaveBeenCalled();
      let n = 0;
      for (const d of [1, 2, 1.25, 1.5, 1, 2]) {
        vi.stubGlobal('devicePixelRatio', d);
        dr.update(1 / 60);
        expect(onDpr).toHaveBeenCalledTimes(++n);
        expect(ratios[ratios.length - 1]).toBeCloseTo(Math.min(d, 2), 9);
        for (let i = 0; i < 10; i++) dr.update(1 / 60);
        expect(onDpr).toHaveBeenCalledTimes(n);            // sekali per perubahan
      }
    } finally { vi.unstubAllGlobals(); }
  });
  it('tanpa onDpr (uji lama / renderer tiruan) & tanpa window: tidak memanggil apa pun, tidak melempar', () => {
    const renderer = { setPixelRatio: vi.fn() } as unknown as THREE.WebGLRenderer;
    const dr = new DynamicResolution(renderer, { maxPixelRatio: 2, maxInternalPixels: 8_000_000 } as Preset, new FramePacing(), gpu);
    dr.enabled = false;
    expect(() => { for (let i = 0; i < 5; i++) dr.update(1 / 60); }).not.toThrow();
    expect(renderer.setPixelRatio).not.toHaveBeenCalled();
  });
});
