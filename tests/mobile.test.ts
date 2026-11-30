// tests/mobile.test.ts — mode HP (permintaan pengguna 2026-11-30: dibuka dari browser HP → tampilan & kontrol sentuh, gyroscope,
// aim assist KHUSUS lawan bot, room bebas campur PC/HP). Modul murni: joystick & gyro (core/touchMath), tata letak tombol
// (core/touchLayout), deteksi perangkat (core/Device), Gyro (DOM tiruan EventTarget), aim assist (game/aimAssist), setelan, flag room.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { XCFG } from '../src/config/extraConfig';
import { gyroPlayerLook, gyroToLook, normAngle, softDead, stickAxes, stickGrab, stickLock, stickSprint, upAlongScreen } from '../src/core/touchMath';
import {
  ITEM_IDS, TEMPLATE_COUNT, TOUCH_DEFAULTS, TOUCH_IDS, TOUCH_LABEL, cleanTemplates, cleanTouchLayout, copyTemplate, hudStyle, itemName,
  itemSizeRange, templateUsed, touchPos,
} from '../src/core/touchLayout';
import { detectDevice, resolveMobile, screenAngle, type DeviceInfo } from '../src/core/Device';
import { assistApply, assistPick } from '../src/game/aimAssist';
import { DEFAULTS, validate, type Settings } from '../src/ui/Settings';
import { Lobby, type RoomSettings } from '../src/game/Lobby';

const D2R = Math.PI / 180;
const T = XCFG.touch;

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('joystick sentuh', () => {
  const R = T.stick.radius, DEAD = T.stick.dead;

  it('pusat & zona mati → diam; dorong penuh → sumbu satuan; di luar radius dijepit', () => {
    expect(stickAxes(0, 0, R, DEAD)).toEqual({ x: 0, z: 0, m: 0 });
    const d = stickAxes(0, -R * DEAD * 0.9, R, DEAD);
    expect(d.x).toBe(0); expect(d.z).toBe(0); expect(d.m).toBeCloseTo(DEAD * 0.9, 6);
    const up = stickAxes(0, -R, R, DEAD);
    expect(up.z).toBeCloseTo(1, 9); expect(up.x).toBeCloseTo(0, 9);       // layar: y ke bawah → jari ke atas = maju
    expect(stickAxes(0, -4 * R, R, DEAD).z).toBeCloseTo(1, 9);
    expect(stickAxes(R, 0, R, DEAD).x).toBeCloseTo(1, 9);
    const diag = stickAxes(-R / Math.SQRT2, -R / Math.SQRT2, R, DEAD);
    expect(Math.hypot(diag.x, diag.z)).toBeCloseTo(1, 6);
    expect(diag.x).toBeLessThan(0); expect(diag.z).toBeGreaterThan(0);
  });

  it('tanpa lompatan di tepi zona mati: sisa defleksi direntang ulang 0..1', () => {
    expect(stickAxes(0, -R * (DEAD + 0.001), R, DEAD).z).toBeLessThan(0.002);
    expect(stickAxes(0, -R * (DEAD + (1 - DEAD) / 2), R, DEAD).z).toBeCloseTo(0.5, 6);
    let prev = -1;
    for (let i = 0; i <= 50; i++) {                                       // monoton naik
      const z = stickAxes(0, -R * i / 50, R, DEAD).z;
      expect(z).toBeGreaterThanOrEqual(prev); prev = z;
    }
  });

  it('lari: didorong jauh ke depan dalam ±sudut; samping/belakang/pelan = tidak', () => {
    const S = (dx: number, dy: number) => stickSprint(dx, dy, R, T.stick.sprintAt, T.stick.sprintHalfDeg);
    expect(S(0, -R)).toBe(true);
    expect(S(0, -R * (T.stick.sprintAt - 0.05))).toBe(false);
    const a = (T.stick.sprintHalfDeg - 5) * D2R, b = (T.stick.sprintHalfDeg + 5) * D2R;
    expect(S(R * Math.sin(a), -R * Math.cos(a))).toBe(true);
    expect(S(-R * Math.sin(a), -R * Math.cos(a))).toBe(true);
    expect(S(R * Math.sin(b), -R * Math.cos(b))).toBe(false);
    expect(S(R, 0)).toBe(false);
    expect(S(0, R)).toBe(false);
  });

  it('joystick TETAP: dipegang bila sentuhan ≤ fixedGrab × radius dari pusat alas', () => {
    const r = T.stick.radius, k = T.stick.fixedGrab;
    expect(stickGrab(0, 0, r, k)).toBe(true);
    expect(stickGrab(r * k * 0.99, 0, r, k)).toBe(true);
    expect(stickGrab(0, -r * k * 1.01, r, k)).toBe(false);
    expect(k).toBeGreaterThan(1);                                       // sedikit di luar alas tetap kena (jempol tidak presisi)
  });

  it('kunci lari: jari melewati tepi atas joystick sejauh lockExtra, tidak melenceng jauh ke samping', () => {
    const L = (dx: number, dy: number) => stickLock(dx, dy, R, T.stick.lockExtra);
    expect(L(0, -(R + T.stick.lockExtra))).toBe(true);
    expect(L(0, -(R + T.stick.lockExtra - 1))).toBe(false);
    expect(L(R * 0.9, -(R + T.stick.lockExtra + 10))).toBe(true);
    expect(L(R * 1.2, -(R + T.stick.lockExtra + 10))).toBe(false);
    expect(L(0, R + T.stick.lockExtra)).toBe(false);
    // kunci butuh dorongan lebih jauh dari ambang lari
    expect(R + T.stick.lockExtra).toBeGreaterThan(R * T.stick.sprintAt);
  });
});

// ── Model fisik untuk uji gyro: koordinat perangkat potret (X kanan, Y atas, Z keluar layar). rotationRate menurut spesifikasi W3C
// yang berlaku (dan Safari/Chrome): alpha = laju sumbu X, beta = sumbu Y, gamma = sumbu Z (°/s). Layar diputar θ berlawanan jarum
// jam: atas-layar = (sin θ, cos θ, 0), kanan-layar = (cos θ, −sin θ, 0). HP landscape dimiringkan ke belakang φ (0 = tegak, 90 = datar
// menghadap langit): atas dunia = cos φ · atas-layar + sin φ · Z.
type V3 = [number, number, number];
const axes = (ang: number) => {
  const th = normAngle(ang) * D2R, c = Math.round(Math.cos(th)), s = Math.round(Math.sin(th));
  return { up: [s, c, 0] as V3, right: [c, -s, 0] as V3, z: [0, 0, 1] as V3 };
};
const worldUp = (ang: number, tiltDeg: number): V3 => {
  const { up, z } = axes(ang), cp = Math.cos(tiltDeg * D2R), sp = Math.sin(tiltDeg * D2R);
  return [up[0] * cp + z[0] * sp, up[1] * cp + z[1] * sp, up[2] * cp + z[2] * sp];
};
/** Putaran w °/s terhadap sumbu (koordinat perangkat) → rotationRate {alpha, beta, gamma} sesuai spesifikasi. */
const rate = (axis: V3, w: number) => ({ alpha: axis[0] * w, beta: axis[1] * w, gamma: axis[2] * w });

describe('gyroscope → arah bidik', () => {
  it('sudut layar dinormalkan (window.orientation −90 / screen.orientation.angle 270)', () => {
    expect([0, 90, 180, 270, 360, -90, -180, 89, 271].map(normAngle)).toEqual([0, 90, 180, 270, 0, 270, 180, 90, 270]);
    expect(normAngle(NaN)).toBe(0);
  });

  it('sumbu sesuai spesifikasi W3C: alpha = sumbu X, beta = sumbu Y, gamma = sumbu Z (bukan Z/X/Y seperti deskripsi lama)', () => {
    // potret: putar pada sumbu Y (atas HP) = menoleh; positif (aturan tangan kanan) = kamera belakang berpaling ke kiri = yaw +
    const turnLeft = gyroToLook(0, 30, 0, 0);
    expect(turnLeft.yaw).toBeCloseTo(30 * D2R, 12); expect(turnLeft.pitch).toBe(0);
    // sumbu X (kanan HP) positif = tepi atas ke arah pemain = menengadah = pitch +
    const lookUp = gyroToLook(30, 0, 0, 0);
    expect(lookUp.pitch).toBeCloseTo(30 * D2R, 12); expect(lookUp.yaw).toBe(0);
    // sumbu Z (diputar seperti setir) tidak dipakai di mode lokal
    expect(gyroToLook(0, 0, 45, 0)).toEqual({ yaw: 0, pitch: 0 });
  });

  it('video pengguna 2026-11-30 (iPhone landscape): miring atas-bawah → HANYA atas-bawah, putar kiri-kanan → HANYA kiri-kanan', () => {
    for (const ang of [90, -90, 270]) {
      const { up, right } = axes(ang);
      const nod = rate(right, 40);                                       // tepi atas HP dimiringkan ke arah pemain
      const a = gyroToLook(nod.alpha, nod.beta, nod.gamma, ang);
      expect(a.pitch, `layar ${ang}`).toBeCloseTo(40 * D2R, 12); expect(a.yaw).toBeCloseTo(0, 12);
      const turn = rate(up, 40);                                          // HP diputar ke kiri
      const b = gyroToLook(turn.alpha, turn.beta, turn.gamma, ang);
      expect(b.yaw, `layar ${ang}`).toBeCloseTo(40 * D2R, 12); expect(b.pitch).toBeCloseTo(0, 12);
    }
    // landscape 90: atas-layar = sumbu X perangkat → yang dulu diabaikan (alpha) kini = menoleh; beta (sumbu Y) kini = atas-bawah
    expect(gyroToLook(20, 0, 0, 90).yaw).toBeCloseTo(20 * D2R, 12);
    expect(gyroToLook(0, 20, 0, 90).pitch).toBeCloseTo(-20 * D2R, 12);
  });

  it('di semua orientasi layar, putaran pada sumbu ATAS layar = yaw murni & sumbu KANAN layar = pitch murni', () => {
    for (const ang of [0, 90, 180, 270, -90]) {
      const { up, right } = axes(ang);
      const y = rate(up, 25), p = rate(right, 25);
      const ly = gyroToLook(y.alpha, y.beta, y.gamma, ang), lp = gyroToLook(p.alpha, p.beta, p.gamma, ang);
      expect(ly.yaw).toBeCloseTo(25 * D2R, 12); expect(ly.pitch).toBeCloseTo(0, 12);
      expect(lp.pitch).toBeCloseTo(25 * D2R, 12); expect(lp.yaw).toBeCloseTo(0, 12);
    }
  });

  it('ruang pemain: memutar badan memutar pandangan penuh di kemiringan HP berapa pun; mode lokal melemah saat HP miring', () => {
    for (const ang of [90, 270]) for (const tilt of [0, 30, 50, 70, 85]) {
      const u = worldUp(ang, tilt), turn = rate(u, 40);                    // putar badan ke kiri (sumbu tegak dunia)
      const pl = gyroPlayerLook(turn.alpha, turn.beta, turn.gamma, u[0], u[1], u[2], ang, T.gyro.relax);
      expect(pl.yaw, `layar ${ang} miring ${tilt}°`).toBeCloseTo(40 * D2R, 6); expect(pl.pitch).toBeCloseTo(0, 9);
      const lo = gyroToLook(turn.alpha, turn.beta, turn.gamma, ang);
      expect(lo.yaw).toBeCloseTo(40 * D2R * Math.cos(tilt * D2R), 6);   // lokal: hanya komponen sumbu atas-layar
      // mengangguk (sumbu kanan-layar) tetap atas-bawah murni di ruang pemain
      const { right } = axes(ang), nod = rate(right, 40);
      const pn = gyroPlayerLook(nod.alpha, nod.beta, nod.gamma, u[0], u[1], u[2], ang, T.gyro.relax);
      expect(pn.pitch).toBeCloseTo(40 * D2R, 9); expect(pn.yaw).toBeCloseTo(0, 9);
    }
  });

  it('ruang pemain: HP tegak = sama dengan lokal; diputar seperti setir saat tegak = diam, saat miring 45° = menoleh', () => {
    const ang = 90, up = worldUp(ang, 0), { z } = axes(ang);
    for (const r of [rate(axes(ang).up, 33), rate(axes(ang).right, -21)]) {
      const pl = gyroPlayerLook(r.alpha, r.beta, r.gamma, up[0], up[1], up[2], ang, T.gyro.relax), lo = gyroToLook(r.alpha, r.beta, r.gamma, ang);
      expect(pl.yaw).toBeCloseTo(lo.yaw, 12); expect(pl.pitch).toBeCloseTo(lo.pitch, 12);
    }
    const wheel = rate(z, 40);
    expect(gyroPlayerLook(wheel.alpha, wheel.beta, wheel.gamma, up[0], up[1], up[2], ang, T.gyro.relax).yaw).toBeCloseTo(0, 12);
    const u45 = worldUp(ang, 45);
    const w45 = gyroPlayerLook(wheel.alpha, wheel.beta, wheel.gamma, u45[0], u45[1], u45[2], ang, T.gyro.relax);
    expect(w45.yaw).toBeGreaterThan(0.95 * 40 * D2R); expect(w45.yaw).toBeLessThanOrEqual(40 * D2R + 1e-12);   // ≤ putaran lokal
  });

  it('tanda gravitasi dibaca dari sumbu atas-layar (OS memutar layar mengikuti HP → atas-layar condong ke atas dunia)', () => {
    for (const ang of [90, 270]) {
      const u = worldUp(ang, 40);
      expect(upAlongScreen(u[0], u[1], ang)).toBeCloseTo(Math.cos(40 * D2R), 12);     // konvensi spesifikasi (menunjuk ke atas)
      expect(upAlongScreen(-u[0], -u[1], ang)).toBeCloseTo(-Math.cos(40 * D2R), 12);  // browser yang membalik tanda
    }
  });

  it('zona mati lembut: di bawah ambang 0, di atasnya bergeser tanpa lompatan, tanda dipertahankan', () => {
    const d = T.gyro.deadRadPerSec;
    expect(softDead(d * 0.5, d)).toBe(0);
    expect(softDead(-d, d)).toBe(0);
    expect(softDead(d + 0.001, d)).toBeCloseTo(0.001, 9);
    expect(softDead(-(d + 0.2), d)).toBeCloseTo(-0.2, 9);
  });
});

describe('sudut layar (sumber arah)', () => {
  it('window.orientation dulu (iPhone & Android sepakat), screen.orientation.angle cadangan, tanpa keduanya 0', () => {
    vi.stubGlobal('window', { orientation: -90 });
    vi.stubGlobal('screen', { orientation: { angle: 90 } });              // Safari iOS: angle bisa terbalik dari Android (WebKit 254863)
    expect(screenAngle()).toBe(-90);
    vi.stubGlobal('window', {});
    expect(screenAngle()).toBe(90);
    vi.stubGlobal('screen', {});
    expect(screenAngle()).toBe(0);
  });
});

describe('Gyro (sensor tiruan)', () => {
  let now = 0;
  const G9 = 9.81;
  const setup = (perm?: () => Promise<'granted' | 'denied'>, orientation?: number, screenAng?: number) => {
    const win = Object.assign(new EventTarget(), orientation === undefined ? {} : { orientation });
    vi.stubGlobal('window', win);
    vi.stubGlobal('screen', screenAng === undefined ? undefined : { orientation: { angle: screenAng } });
    vi.stubGlobal('DeviceMotionEvent', perm ? { requestPermission: perm } : class {});
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    return win;
  };
  /** Event devicemotion tiruan: r = rotationRate (°/s), grav = accelerationIncludingGravity (m/s²) atau null. */
  const motion = (win: EventTarget, t: number, r: { alpha: number; beta: number; gamma: number }, grav: V3 | null = null) => {
    const e = new Event('devicemotion');
    Object.defineProperty(e, 'timeStamp', { value: t });
    Object.defineProperty(e, 'rotationRate', { value: r });
    Object.defineProperty(e, 'accelerationIncludingGravity', { value: grav ? { x: grav[0], y: grav[1], z: grav[2] } : null });
    win.dispatchEvent(e);
  };
  const run = (win: EventTarget, n: number, r: { alpha: number; beta: number; gamma: number }, grav: V3 | null = null, t0 = 1000) => {
    let t = t0;
    for (let i = 0; i <= n; i++, t += 16) motion(win, t, r, grav);
    return t;
  };
  const load = async () => (await import('../src/core/Gyro')).Gyro;
  const want = (degPerSec: number, secs: number) => (degPerSec * D2R - T.gyro.deadRadPerSec) * secs;

  it('izin: tanpa API sensor → tidak didukung; Android langsung jalan; iPhone diminta → diizinkan/ditolak/di luar gestur', async () => {
    const Gyro = await load();
    vi.stubGlobal('window', new EventTarget());
    vi.stubGlobal('DeviceMotionEvent', undefined);
    expect(await new Gyro().start()).toBe('unsupported');
    setup();
    const a = new Gyro();
    expect(a.needsPermission).toBe(false);
    expect(await a.start()).toBe('on');
    setup(() => Promise.resolve('granted'));
    const b = new Gyro();
    expect(b.needsPermission).toBe(true);
    expect(await b.start()).toBe('on');
    setup(() => Promise.resolve('denied'));
    expect(await new Gyro().start()).toBe('denied');
    setup(() => Promise.reject(new Error('NotAllowedError: requires user gesture')));
    expect(await new Gyro().start()).toBe('needs-permission');
  });

  it('laju sudut diintegrasikan per event; take() mengosongkan; discard() & stop() membuang', async () => {
    const Gyro = await load();
    const win = setup();
    const g = new Gyro();
    await g.start();
    expect(g.available).toBe(false);
    const out = { yaw: 0, pitch: 0 };
    let t = run(win, 31, { alpha: 0, beta: 40, gamma: 0 });                // potret: sumbu Y 40°/s = menoleh kiri 0.496 s
    expect(g.available).toBe(true);
    g.take(out);
    expect(out.yaw).toBeCloseTo(want(40, 0.496), 3);
    expect(Math.abs(out.pitch)).toBeLessThan(1e-9);
    expect(g.take(out).yaw).toBe(0);
    motion(win, t, { alpha: 0, beta: 40, gamma: 0 }); t += 16; motion(win, t, { alpha: 0, beta: 40, gamma: 0 });
    g.discard();
    expect(g.take(out).yaw).toBe(0);
    g.stop();
    motion(win, t + 16, { alpha: 0, beta: 40, gamma: 0 }); motion(win, t + 32, { alpha: 0, beta: 40, gamma: 0 });
    expect(g.take(out).yaw).toBe(0);
    expect(g.state).toBe('off');
  });

  it('jeda event panjang dijepit maxStep (tab kembali dari latar → pandangan tidak melompat)', async () => {
    const Gyro = await load();
    const win = setup();
    const g = new Gyro();
    await g.start();
    motion(win, 1000, { alpha: 0, beta: 40, gamma: 0 }); motion(win, 6000, { alpha: 0, beta: 40, gamma: 0 });
    expect(g.take({ yaw: 0, pitch: 0 }).yaw).toBeLessThanOrEqual((40 * D2R) * T.gyro.maxStep + 1e-9);
  });

  it('getar pelan di bawah zona mati diam; landscape (window.orientation menang atas screen.orientation.angle yang terbalik)', async () => {
    const Gyro = await load();
    let win = setup();
    let g = new Gyro();
    await g.start();
    const slow = (T.gyro.deadRadPerSec * 0.8) / D2R;
    run(win, 60, { alpha: slow, beta: -slow, gamma: slow });
    let o = g.take({ yaw: 0, pitch: 0 });
    expect(o.yaw).toBe(0); expect(o.pitch).toBe(0);
    g.stop();
    // Safari iOS: window.orientation −90 (searah jarum jam) tetapi screen.orientation.angle 90 → pakai −90 (= 270)
    win = setup(undefined, -90, 90);
    g = new Gyro();
    g.space = 'local';
    await g.start();
    run(win, 31, rate(axes(270).up, 40));                                   // HP diputar ke kiri
    o = g.take({ yaw: 0, pitch: 0 });
    expect(o.yaw).toBeCloseTo(want(40, 0.496), 3); expect(Math.abs(o.pitch)).toBeLessThan(1e-9);
    expect(normAngle(g.angle)).toBe(270);
    g.stop(); await g.start();                                              // keadaan penghalus bersih
    run(win, 31, rate(axes(270).right, 40), null, 3000);                    // tepi atas ke arah pemain
    o = g.take({ yaw: 0, pitch: 0 });
    expect(o.pitch).toBeCloseTo(want(40, 0.496), 3); expect(Math.abs(o.yaw)).toBeLessThan(1e-9);
  });

  it('ruang pemain (bawaan): gravitasi spesifikasi ATAU terbalik (Safari iOS) → tanda dipelajari, putar badan = menoleh penuh', async () => {
    const Gyro = await load();
    for (const flip of [1, -1]) for (const tilt of [10, 55]) {
      const win = setup(undefined, 90);
      const g = new Gyro();
      expect(g.space).toBe('player');
      await g.start();
      const u = worldUp(90, tilt), grav: V3 = [u[0] * G9 * flip, u[1] * G9 * flip, u[2] * G9 * flip];
      run(win, 31, rate(u, 40), grav);                                      // putar badan ke kiri 40°/s
      const o = g.take({ yaw: 0, pitch: 0 });
      expect(g.playerActive).toBe(true);
      expect(g.upSign, `flip ${flip}`).toBe(flip);
      expect(o.yaw, `flip ${flip} miring ${tilt}°`).toBeCloseTo(want(40, 0.496), 2);
      expect(Math.abs(o.pitch)).toBeLessThan(1e-6);
      g.stop();
    }
  });

  it('HP hampir datar: tanda tidak dipelajari (sumbu atas-layar mendatar) → tebakan awal per platform; tanpa data gravitasi → lokal', async () => {
    const Gyro = await load();
    const flat = worldUp(90, 86), turn = rate(flat, 40);
    let win = setup(undefined, 90);
    let g = new Gyro();
    g.upPrior = -1;                                                         // Game: iPhone
    await g.start();
    run(win, 31, turn, [-flat[0] * G9, -flat[1] * G9, -flat[2] * G9]);     // gravitasi terbalik, HP datar
    let o = g.take({ yaw: 0, pitch: 0 });
    expect(g.upSign).toBe(-1);
    expect(o.yaw).toBeCloseTo(want(40, 0.496), 2);
    g.stop();
    win = setup(undefined, 90);
    g = new Gyro();
    await g.start();
    run(win, 31, rate(axes(90).up, 40), null);                              // tanpa accelerationIncludingGravity
    o = g.take({ yaw: 0, pitch: 0 });
    expect(g.playerActive).toBe(false);
    expect(o.yaw).toBeCloseTo(want(40, 0.496), 3);
  });

  it('kalibrasi: HP diam ±1 s → bias dikurangkan (drift hilang); belum aktif → gagal', async () => {
    const Gyro = await load();
    const win = setup();
    const g = new Gyro();
    expect(await g.calibrate(1000)).toBe(false);
    await g.start();
    now = 5000;
    const p = g.calibrate(1000);
    let t = 0;
    for (let i = 0; i < 70; i++, t += 16, now += 16) motion(win, t, { alpha: 1, beta: 4, gamma: 6 });   // drift sensor
    expect(await p).toBe(true);
    g.take({ yaw: 0, pitch: 0 });
    for (let i = 0; i < 30; i++, t += 16) motion(win, t, { alpha: 1, beta: 4, gamma: 6 });
    // tanpa kalibrasi drift ini = ±0.03 rad dalam 0.48 s; sesudahnya hanya sisa peluruhan penghalus (≪ 0.01°)
    const o = g.take({ yaw: 0, pitch: 0 });
    expect(Math.abs(o.yaw)).toBeLessThan(1e-4); expect(Math.abs(o.pitch)).toBeLessThan(1e-4);
  });
});

describe('tata letak tombol sentuh', () => {
  it('data tersimpan dibersihkan: item asing dibuang, posisi 0..1, ukuran dalam rentang item, nilai rusak → bawaan', () => {
    expect(cleanTouchLayout(null)).toEqual({});
    expect(cleanTouchLayout('x')).toEqual({});
    const L = cleanTouchLayout({
      jump: { x: 2, y: -1, s: 9 }, fire: { x: 0.5, y: 0.5, s: 500 }, ads: { x: NaN, y: 0.5, s: 50 }, reload: { x: '0.5', y: 0.5, s: 50 },
      evil: { x: 0.5, y: 0.5, s: 50 }, crouch: null,
      stick: { x: 0.2, y: 0.7, s: 40 }, slots: { x: 0.5, y: 0.9, s: 999 }, minimap: { x: 0.1, y: 0.2, s: 75 },
    });
    expect(L).toEqual({
      jump: { x: 1, y: 0, s: 24 }, fire: { x: 0.5, y: 0.5, s: 160 },
      stick: { x: 0.2, y: 0.7, s: 80 }, slots: { x: 0.5, y: 0.9, s: 160 }, minimap: { x: 0.1, y: 0.2, s: 75 },
    });
    expect(touchPos(L, 'jump')).toEqual({ x: 1, y: 0, s: 24 });
    expect(touchPos(L, 'ads')).toBe(TOUCH_DEFAULTS.ads);
    expect(touchPos({}, 'stick')).toBe(TOUCH_DEFAULTS.stick);
    expect(itemSizeRange('stick')).toEqual([80, 180]); expect(itemSizeRange('minimap')).toEqual([60, 160]); expect(itemSizeRange('jump')).toEqual([24, 160]);
  });

  it('SEMUA kontrol bisa diatur: 15 tombol + joystick + bar slot senjata + radar, semua bernama', () => {
    expect(TOUCH_IDS).toHaveLength(15);
    expect([...ITEM_IDS].sort()).toEqual([...TOUCH_IDS, 'stick', 'slots', 'minimap'].sort());
    for (const id of ITEM_IDS) { expect(TOUCH_LABEL[id].length, id).toBeGreaterThan(0); expect(itemName(id).length).toBeGreaterThan(0); }
    expect(itemName('pause')).toBe('PAUSE');
  });

  it('3 template: selalu 3 entri bersih, tata letak lama dimigrasi ke Template 1, joystick tetap hanya bila true', () => {
    const empty = cleanTemplates(undefined);
    expect(empty).toHaveLength(TEMPLATE_COUNT); expect(TEMPLATE_COUNT).toBe(3);
    for (const t of empty) { expect(t).toEqual({ layout: {}, fixedStick: false }); expect(templateUsed(t)).toBe(false); }
    const legacy = cleanTemplates(undefined, { jump: { x: 0.5, y: 0.5, s: 60 } });
    expect(legacy[0].layout).toEqual({ jump: { x: 0.5, y: 0.5, s: 60 } }); expect(legacy[1].layout).toEqual({});
    const t = cleanTemplates([{ layout: { fire: { x: 0.3, y: 0.3, s: 90 } }, fixedStick: 'ya' }, null, { layout: 'rusak', fixedStick: true }, { extra: 1 }],
      { jump: { x: 0.5, y: 0.5, s: 60 } });
    expect(t).toHaveLength(3);                                            // entri ke-4 dibuang
    expect(t[0]).toEqual({ layout: { fire: { x: 0.3, y: 0.3, s: 90 } }, fixedStick: false });
    expect(t[1]).toEqual({ layout: {}, fixedStick: false });             // array baru → setelan lama TIDAK menimpa
    expect(t[2]).toEqual({ layout: {}, fixedStick: true }); expect(templateUsed(t[2])).toBe(true);
    const c = copyTemplate(t[0]);
    c.layout.fire!.x = 0.9;
    expect(t[0].layout.fire!.x).toBe(0.3);                              // salinan dalam (draf editor tidak mengubah tersimpan)
  });

  it('radar & bar slot yang digeser: posisi = pecahan area aman (ikut safe-area), skala %, tanpa entri = posisi CSS bawaan', () => {
    expect(hudStyle(undefined)).toBeNull();
    const st = hudStyle({ x: 0.25, y: 0.8, s: 120 })!;
    expect(st.left).toContain('env(safe-area-inset-left'); expect(st.left).toContain('* 0.25)');
    expect(st.top).toContain('env(safe-area-inset-top'); expect(st.top).toContain('* 0.8)');
    expect(st.transform).toBe('translate(-50%, -50%) scale(1.2)');
    expect(st.right).toBe('auto'); expect(st.bottom).toBe('auto');
  });

  it('bawaan (tombol + posisi joystick tetap) tidak saling tumpuk & tetap di layar pada HP landscape umum', () => {
    const ids = [...TOUCH_IDS, 'stick'] as const;
    // area aman (px CSS): iPhone SE, Android kecil, iPhone 14 (minus notch), iPhone Pro Max, Pixel, layar emulasi uji
    for (const [w, h] of [[667, 375], [740, 360], [750, 369], [838, 409], [915, 412], [844, 390]]) {
      for (let i = 0; i < ids.length; i++) {
        const a = TOUCH_DEFAULTS[ids[i]];
        expect(a.x * w - a.s / 2).toBeGreaterThanOrEqual(0); expect(a.x * w + a.s / 2).toBeLessThanOrEqual(w);
        expect(a.y * h - a.s / 2).toBeGreaterThanOrEqual(0); expect(a.y * h + a.s / 2).toBeLessThanOrEqual(h);
        for (let j = i + 1; j < ids.length; j++) {
          const b = TOUCH_DEFAULTS[ids[j]];
          const gap = Math.hypot((a.x - b.x) * w, (a.y - b.y) * h) - (a.s + b.s) / 2;
          expect(gap, `${ids[i]} ↔ ${ids[j]} @ ${w}×${h}`).toBeGreaterThanOrEqual(4);
        }
      }
    }
    // joystick tetap bawaan: radius bawaan, di setengah kiri (jempol kiri)
    expect(TOUCH_DEFAULTS.stick.s / 2).toBe(T.stick.radius); expect(TOUCH_DEFAULTS.stick.x).toBeLessThan(T.stick.zone);
  });

  it('tombol jempol kanan di luar zona joystick (kiri) — zona joystick tidak menelan tombol aksi utama', () => {
    for (const id of ['fire', 'ads', 'jump', 'crouch', 'reload', 'melee', 'use'] as const) {
      expect(TOUCH_DEFAULTS[id].x, id).toBeGreaterThan(T.stick.zone);
    }
  });
});

describe('deteksi perangkat', () => {
  const dev = (o: Partial<DeviceInfo>): DeviceInfo =>
    ({ touchPrimary: false, ios: false, android: false, standalone: false, canFullscreen: true, canVibrate: false, ...o });
  const stub = (ua: string, coarse: boolean, touchPoints: number, fullscreen: boolean, extra: Record<string, unknown> = {}) => {
    vi.stubGlobal('navigator', { userAgent: ua, maxTouchPoints: touchPoints, ...extra });
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q === '(pointer: coarse)' ? coarse : false }));
    vi.stubGlobal('document', { documentElement: fullscreen ? { requestFullscreen: () => Promise.resolve() } : {} });
  };

  it('Otomatis = layar sentuh sebagai pointer utama; setelan HP/PC & ?mobile=1|0 menang', () => {
    expect(resolveMobile('auto', dev({ touchPrimary: true }), '')).toBe(true);
    expect(resolveMobile('auto', dev({ touchPrimary: false }), '')).toBe(false);
    expect(resolveMobile('on', dev({}), '')).toBe(true);
    expect(resolveMobile('off', dev({ touchPrimary: true }), '')).toBe(false);
    expect(resolveMobile('off', dev({}), '?map=boston&mobile=1')).toBe(true);
    expect(resolveMobile('on', dev({ touchPrimary: true }), '?mobile=0')).toBe(false);
  });

  it('iPhone: sentuh, tanpa layar penuh elemen; iPad (mengaku Mac) tetap iOS; Android; laptop layar sentuh = PC', () => {
    stub('Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Version/17.5 Mobile/15E148 Safari/604.1', true, 5, true);
    let d = detectDevice();
    expect([d.touchPrimary, d.ios, d.android, d.canFullscreen, d.canVibrate]).toEqual([true, true, false, false, false]);
    stub('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/17.5 Safari/605.1.15', true, 5, true);
    d = detectDevice();
    expect([d.touchPrimary, d.ios, d.canFullscreen]).toEqual([true, true, true]);
    stub('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/130.0 Mobile Safari/537.36', true, 5, true, { vibrate: () => true });
    d = detectDevice();
    expect([d.touchPrimary, d.ios, d.android, d.canFullscreen, d.canVibrate]).toEqual([true, false, true, true, true]);
    stub('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0 Safari/537.36', false, 10, true);
    d = detectDevice();
    expect([d.touchPrimary, d.ios, d.android]).toEqual([false, false, false]);
    stub('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/17.5 Safari/605.1.15', false, 0, true);
    expect(detectDevice().ios).toBe(false);                               // Mac sungguhan (tanpa titik sentuh)
    stub('Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X)', true, 5, false, { standalone: true });
    expect(detectDevice().standalone).toBe(true);                         // dibuka dari Layar Utama
  });
});

describe('aim assist (khusus bot)', () => {
  const cone = T.assist.coneDeg * D2R, slow = T.assist.slow, pull = T.assist.pullDegPerSec * D2R;
  const P = (x: number, y: number, z: number) => ({ x, y, z });

  it('pilih target dengan selisih sudut terkecil di dalam kerucut & jangkauan; arah yaw/pitch = konvensi game', () => {
    expect(assistPick(0, 0, 0, 0, 0, [P(0, 0, -20)], cone, 75)!.off).toBeCloseTo(0, 9);
    const left = assistPick(0, 0, 0, 0, 0, [P(-1.2, 0, -20)], cone, 75)!;
    expect(left.dYaw).toBeGreaterThan(0);                                 // target di kiri → yaw bertambah (menoleh kiri)
    const up = assistPick(0, 0, 0, 0, 0, [P(0, 1, -20)], cone, 75)!;
    expect(up.dPitch).toBeGreaterThan(0);
    expect(assistPick(0, 0, 0, 0, 0, [P(-3, 0, -20)], cone, 75)).toBeNull();      // di luar kerucut
    expect(assistPick(0, 0, 0, 0, 0, [P(0, 0, -80)], cone, 75)).toBeNull();       // di luar jangkauan
    expect(assistPick(0, 0, 0, 0, 0, [P(0, 0, 20)], cone, 75)).toBeNull();        // di belakang
    expect(assistPick(0, 0, 0, 0, 0, [P(0, 5, 0)], cone, 75)).toBeNull();         // tepat di atas kepala
    expect(assistPick(0, 0, 0, 0, 0, [P(-1, 0, -20), P(0.3, 0, -20)], cone, 75)!.i).toBe(1);
    expect(assistPick(0, 0, 0, 0, 0, [P(-1, 0, -20), P(0.3, 0, -20)], cone, 75, 1)!.i).toBe(0);   // count membatasi kandidat
    const wrap = assistPick(0, 0, 0, Math.PI - 0.01, 0, [P(0, 0, 20)], cone, 75)!;               // melintasi ±π
    expect(wrap.dYaw).toBeCloseTo(0.01, 6);
  });

  it('perlambatan: paling kuat di tengah target, hilang di tepi kerucut; tanpa target tidak berubah', () => {
    expect(assistApply(0.01, -0.02, null, cone, slow, pull, 1 / 60, true)).toEqual({ yaw: 0.01, pitch: -0.02 });
    const mid = assistApply(0.01, 0, { i: 0, off: 0, dYaw: 0, dPitch: 0 }, cone, slow, pull, 1 / 60, true);
    expect(mid.yaw).toBeCloseTo(0.01 * slow, 12);
    const edge = assistApply(0.01, 0, { i: 0, off: cone, dYaw: cone, dPitch: 0 }, cone, slow, pull, 1 / 60, true);
    expect(edge.yaw).toBeCloseTo(0.01, 12);
  });

  it('tarikan pelan ke target hanya saat pemain membidik/bergerak, tidak pernah melewati target', () => {
    const pick = { i: 0, off: 0.02, dYaw: 0.02, dPitch: 0 };
    expect(assistApply(0, 0, pick, cone, slow, pull, 1 / 60, false)).toEqual({ yaw: 0, pitch: 0 });  // diam → tidak membidik sendiri
    const pulled = assistApply(0, 0, pick, cone, slow, pull, 1 / 60, true);
    expect(pulled.yaw).toBeGreaterThan(0);
    expect(pulled.yaw).toBeLessThan(pull / 60 + 1e-12);                     // ≤ laju tarikan maksimum
    expect(assistApply(0, 0, pick, cone, slow, pull, 10, true).yaw).toBeCloseTo(0.02, 12);   // dt besar → berhenti tepat di target
    // kecil: aim assist tidak menggantikan bidikan (tarikan maks per detik ≪ kerucut)
    expect(pull).toBeLessThan(cone * 2);
  });
});

describe('setelan & room', () => {
  it('bawaan mode HP: Otomatis, gyro saat ADS, aim assist (bot) aktif, petunjuk belum dilihat', () => {
    const s = validate(null);
    expect(s.mobileMode).toBe('auto'); expect(s.gyroMode).toBe('ads'); expect(s.gyroSpace).toBe('player'); expect(s.aimAssist).toBe(true);
    expect(s.touchTemplates).toEqual([{ layout: {}, fixedStick: false }, { layout: {}, fixedStick: false }, { layout: {}, fixedStick: false }]);
    expect(s.touchTemplate).toBe(0); expect(s.touchHintSeen).toBe(false);
    for (const k of ['touchSens', 'gyroSens', 'gyroAdsSens', 'gyroInvertX', 'gyroInvertY', 'fireLeft', 'tapAds', 'doubleTapSwitch',
      'sprintLock', 'haptics', 'touchOpacity', 'touchScale'] as const) expect(s[k], k).toBe(DEFAULTS[k]);
  });

  it('nilai rusak/di luar batas dari localStorage dibersihkan', () => {
    const s = validate({
      mobileMode: 'tablet', touchSens: 99, gyroMode: 'x', gyroSpace: 'world', gyroSens: -1, gyroAdsSens: Infinity, gyroInvertX: 'ya', aimAssist: 0,
      touchOpacity: 0, touchScale: 5, touchLayout: { jump: { x: 2, y: 0.5, s: 10 }, evil: { x: 0, y: 0, s: 40 } }, touchHintSeen: true,
    } as unknown as Partial<Settings>);
    expect(s.mobileMode).toBe('auto'); expect(s.touchSens).toBe(3); expect(s.gyroMode).toBe('ads'); expect(s.gyroSpace).toBe('player');
    expect(s.gyroSens).toBe(0.2); expect(s.gyroAdsSens).toBe(DEFAULTS.gyroAdsSens); expect(s.gyroInvertX).toBe(false);
    expect(s.aimAssist).toBe(true); expect(s.touchOpacity).toBe(0.2); expect(s.touchScale).toBe(1.4);
    expect(s.touchTemplates[0].layout).toEqual({ jump: { x: 1, y: 0.5, s: 24 } }); expect(s.touchHintSeen).toBe(true);   // migrasi setelan lama
    for (const bad of [3, -1, 1.5, '1', null]) {
      expect(validate({ touchTemplate: bad } as unknown as Partial<Settings>).touchTemplate, String(bad)).toBe(0);
    }
    const ok = validate({ touchTemplate: 2, touchTemplates: [null, null, { layout: { stick: { x: 0.2, y: 0.7, s: 120 } }, fixedStick: true }] } as unknown as Partial<Settings>);
    expect(ok.touchTemplate).toBe(2); expect(ok.touchTemplates[2]).toEqual({ layout: { stick: { x: 0.2, y: 0.7, s: 120 } }, fixedStick: true });
    // simpan → muat lagi (JSON localStorage) utuh
    expect(validate(JSON.parse(JSON.stringify(ok))).touchTemplates).toEqual(ok.touchTemplates);
  });

  it('room: tanda 📱 pemain HP ikut cermin klien; nilai bukan boolean → bukan HP', () => {
    const S: RoomSettings = { mode: 'tdm', scoreLimit: 50, timeLimit: 10, roundsToWin: 5, difficulty: 'normal', fillBots: true, map: 'brickhall', allTalk: true };
    const L = new Lobby('K7RB2X', S);
    const host = L.join('Aldy', { local: true })!;
    host.mobile = true;
    const pc = L.join('Teman')!;
    const st = JSON.parse(JSON.stringify(L.toState()));
    const C = Lobby.fromState(st, pc.id);
    expect(C.find(host.id)!.mobile).toBe(true);
    expect(C.find(pc.id)!.mobile).toBe(false);
    st.players[1].mobile = 'yes';
    expect(Lobby.fromState(st, pc.id).find(pc.id)!.mobile).toBe(false);
  });
});
