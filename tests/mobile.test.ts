// tests/mobile.test.ts — mode HP (permintaan pengguna 2026-11-30: dibuka dari browser HP → tampilan & kontrol sentuh, gyroscope,
// aim assist KHUSUS lawan bot, room bebas campur PC/HP). Modul murni: joystick & gyro (core/touchMath), tata letak tombol
// (core/touchLayout), deteksi perangkat (core/Device), Gyro (DOM tiruan EventTarget), aim assist (game/aimAssist), setelan, flag room.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { XCFG } from '../src/config/extraConfig';
import { gyroToLook, normAngle, softDead, stickAxes, stickLock, stickSprint } from '../src/core/touchMath';
import { TOUCH_DEFAULTS, TOUCH_IDS, TOUCH_LABEL, cleanTouchLayout, touchPos } from '../src/core/touchLayout';
import { detectDevice, resolveMobile, type DeviceInfo } from '../src/core/Device';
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

describe('gyroscope → arah bidik', () => {
  it('sudut layar dinormalkan (screen.orientation.angle / window.orientation iOS lama)', () => {
    expect([0, 90, 180, 270, 360, -90, -180, 89, 271].map(normAngle)).toEqual([0, 90, 180, 270, 0, 270, 180, 90, 270]);
    expect(normAngle(NaN)).toBe(0);
  });

  it('potret: putar pada sumbu atas HP (gamma) = menoleh, sumbu kanan (beta) = menengadah; tanda = konvensi game', () => {
    const turnLeft = gyroToLook(0, 0, 30, 0);                    // +gamma: kamera belakang HP berpaling ke kiri
    expect(turnLeft.yaw).toBeCloseTo(30 * D2R, 9);               // yaw bertambah = menoleh kiri
    expect(turnLeft.pitch).toBeCloseTo(0, 9);
    const lookUp = gyroToLook(0, 30, 0, 0);                      // +beta: tepi atas HP ke arah pemain → kamera naik
    expect(lookUp.pitch).toBeCloseTo(30 * D2R, 9);
    expect(lookUp.yaw).toBeCloseTo(0, 9);
    expect(gyroToLook(45, 0, 0, 0)).toEqual({ yaw: 0, pitch: 0 });   // putar pada sumbu tegak layar (alpha) diabaikan
  });

  it('di semua orientasi layar, putaran pada sumbu ATAS layar = yaw murni & sumbu KANAN layar = pitch murni', () => {
    for (const ang of [0, 90, 180, 270, -90]) {
      const th = normAngle(ang) * D2R, w = 25;
      // sumbu atas-layar dalam koordinat perangkat = (sin θ, cos θ); kanan-layar = (cos θ, −sin θ)
      const yawOnly = gyroToLook(0, w * Math.sin(th), w * Math.cos(th), ang);
      expect(yawOnly.yaw).toBeCloseTo(w * D2R, 9); expect(yawOnly.pitch).toBeCloseTo(0, 9);
      const pitchOnly = gyroToLook(0, w * Math.cos(th), -w * Math.sin(th), ang);
      expect(pitchOnly.pitch).toBeCloseTo(w * D2R, 9); expect(pitchOnly.yaw).toBeCloseTo(0, 9);
    }
    // landscape 90 (HP diputar berlawanan jarum jam): atas layar = kanan perangkat → beta jadi yaw
    expect(gyroToLook(0, 20, 0, 90).yaw).toBeCloseTo(20 * D2R, 9);
    expect(gyroToLook(0, 20, 0, 270).yaw).toBeCloseTo(-20 * D2R, 9);
  });

  it('zona mati lembut: di bawah ambang 0, di atasnya bergeser tanpa lompatan, tanda dipertahankan', () => {
    const d = T.gyro.deadRadPerSec;
    expect(softDead(d * 0.5, d)).toBe(0);
    expect(softDead(-d, d)).toBe(0);
    expect(softDead(d + 0.001, d)).toBeCloseTo(0.001, 9);
    expect(softDead(-(d + 0.2), d)).toBeCloseTo(-0.2, 9);
  });
});

describe('Gyro (sensor tiruan)', () => {
  let now = 0;
  const setup = (perm?: () => Promise<'granted' | 'denied'>, orientation?: number) => {
    const win = Object.assign(new EventTarget(), orientation === undefined ? {} : { orientation });
    vi.stubGlobal('window', win);
    vi.stubGlobal('screen', undefined);
    vi.stubGlobal('DeviceMotionEvent', perm ? { requestPermission: perm } : class {});
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    return win;
  };
  const motion = (win: EventTarget, t: number, a: number, b: number, g: number) => {
    const e = new Event('devicemotion');
    Object.defineProperty(e, 'timeStamp', { value: t });
    Object.defineProperty(e, 'rotationRate', { value: { alpha: a, beta: b, gamma: g } });
    win.dispatchEvent(e);
  };
  const load = async () => (await import('../src/core/Gyro')).Gyro;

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
    let t = 1000;
    for (let i = 0; i <= 31; i++, t += 16) motion(win, t, 0, 0, 40);       // 40°/s menoleh kiri selama 0.496 s
    expect(g.available).toBe(true);
    const want = (40 * D2R - T.gyro.deadRadPerSec) * 0.496;
    g.take(out);
    expect(out.yaw).toBeCloseTo(want, 3);
    expect(Math.abs(out.pitch)).toBeLessThan(1e-9);
    expect(g.take(out).yaw).toBe(0);
    motion(win, t, 0, 0, 40); t += 16; motion(win, t, 0, 0, 40);
    g.discard();
    expect(g.take(out).yaw).toBe(0);
    g.stop();
    motion(win, t + 16, 0, 0, 40); motion(win, t + 32, 0, 0, 40);
    expect(g.take(out).yaw).toBe(0);
    expect(g.state).toBe('off');
  });

  it('jeda event panjang dijepit maxStep (tab kembali dari latar → pandangan tidak melompat)', async () => {
    const Gyro = await load();
    const win = setup();
    const g = new Gyro();
    await g.start();
    motion(win, 1000, 0, 0, 40); motion(win, 6000, 0, 0, 40);
    expect(g.take({ yaw: 0, pitch: 0 }).yaw).toBeLessThanOrEqual((40 * D2R) * T.gyro.maxStep + 1e-9);
  });

  it('getar pelan di bawah zona mati tidak menggeser bidikan; landscape memetakan sumbu sesuai layar', async () => {
    const Gyro = await load();
    let win = setup();
    let g = new Gyro();
    await g.start();
    const slow = (T.gyro.deadRadPerSec * 0.8) / D2R;                     // °/s
    for (let i = 0, t = 0; i < 60; i++, t += 16) motion(win, t, slow, -slow, slow);
    let o = g.take({ yaw: 0, pitch: 0 });
    expect(o.yaw).toBe(0); expect(o.pitch).toBe(0);
    g.stop();
    win = setup(undefined, 90);                                         // landscape: atas layar = kanan perangkat (beta)
    g = new Gyro();
    await g.start();
    for (let i = 0, t = 0; i <= 31; i++, t += 16) motion(win, t, 0, 40, 0);
    o = g.take({ yaw: 0, pitch: 0 });
    expect(o.yaw).toBeCloseTo((40 * D2R - T.gyro.deadRadPerSec) * 0.496, 3);
    expect(Math.abs(o.pitch)).toBeLessThan(1e-9);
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
    for (let i = 0; i < 70; i++, t += 16, now += 16) motion(win, t, 1, 4, 6);   // drift sensor ±6°/s
    expect(await p).toBe(true);
    g.take({ yaw: 0, pitch: 0 });
    for (let i = 0; i < 30; i++, t += 16) motion(win, t, 1, 4, 6);
    // tanpa kalibrasi drift ini = ±0.036 rad dalam 0.48 s; sesudahnya hanya sisa peluruhan penghalus (≪ 0.01°)
    const o = g.take({ yaw: 0, pitch: 0 });
    expect(Math.abs(o.yaw)).toBeLessThan(1e-4); expect(Math.abs(o.pitch)).toBeLessThan(1e-4);
  });
});

describe('tata letak tombol sentuh', () => {
  it('data tersimpan dibersihkan: tombol asing dibuang, posisi 0..1, ukuran 24..160, nilai rusak → bawaan', () => {
    expect(cleanTouchLayout(null)).toEqual({});
    expect(cleanTouchLayout('x')).toEqual({});
    const L = cleanTouchLayout({
      jump: { x: 2, y: -1, s: 9 }, fire: { x: 0.5, y: 0.5, s: 500 }, ads: { x: NaN, y: 0.5, s: 50 }, reload: { x: '0.5', y: 0.5, s: 50 },
      evil: { x: 0.5, y: 0.5, s: 50 }, crouch: null,
    });
    expect(L).toEqual({ jump: { x: 1, y: 0, s: 24 }, fire: { x: 0.5, y: 0.5, s: 160 } });
    expect(touchPos(L, 'jump')).toEqual({ x: 1, y: 0, s: 24 });
    expect(touchPos(L, 'ads')).toBe(TOUCH_DEFAULTS.ads);
  });

  it('semua tombol berlabel; bawaan tidak saling tumpuk & tetap di layar pada HP landscape umum', () => {
    for (const id of TOUCH_IDS) expect(TOUCH_LABEL[id].length).toBeGreaterThan(0);
    // area aman (px CSS): iPhone SE, Android kecil, iPhone 14 (minus notch), iPhone Pro Max, Pixel, layar emulasi uji
    for (const [w, h] of [[667, 375], [740, 360], [750, 369], [838, 409], [915, 412], [844, 390]]) {
      for (let i = 0; i < TOUCH_IDS.length; i++) {
        const a = TOUCH_DEFAULTS[TOUCH_IDS[i]];
        expect(a.x * w - a.s / 2).toBeGreaterThanOrEqual(0); expect(a.x * w + a.s / 2).toBeLessThanOrEqual(w);
        expect(a.y * h - a.s / 2).toBeGreaterThanOrEqual(0); expect(a.y * h + a.s / 2).toBeLessThanOrEqual(h);
        for (let j = i + 1; j < TOUCH_IDS.length; j++) {
          const b = TOUCH_DEFAULTS[TOUCH_IDS[j]];
          const gap = Math.hypot((a.x - b.x) * w, (a.y - b.y) * h) - (a.s + b.s) / 2;
          expect(gap, `${TOUCH_IDS[i]} ↔ ${TOUCH_IDS[j]} @ ${w}×${h}`).toBeGreaterThanOrEqual(4);
        }
      }
    }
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
    expect(s.mobileMode).toBe('auto'); expect(s.gyroMode).toBe('ads'); expect(s.aimAssist).toBe(true);
    expect(s.touchLayout).toEqual({}); expect(s.touchHintSeen).toBe(false);
    for (const k of ['touchSens', 'gyroSens', 'gyroAdsSens', 'gyroInvertX', 'gyroInvertY', 'fireLeft', 'tapAds', 'doubleTapSwitch',
      'sprintLock', 'haptics', 'touchOpacity', 'touchScale'] as const) expect(s[k], k).toBe(DEFAULTS[k]);
  });

  it('nilai rusak/di luar batas dari localStorage dibersihkan', () => {
    const s = validate({
      mobileMode: 'tablet', touchSens: 99, gyroMode: 'x', gyroSens: -1, gyroAdsSens: Infinity, gyroInvertX: 'ya', aimAssist: 0,
      touchOpacity: 0, touchScale: 5, touchLayout: { jump: { x: 2, y: 0.5, s: 10 }, evil: { x: 0, y: 0, s: 40 } }, touchHintSeen: true,
    } as unknown as Partial<Settings>);
    expect(s.mobileMode).toBe('auto'); expect(s.touchSens).toBe(3); expect(s.gyroMode).toBe('ads');
    expect(s.gyroSens).toBe(0.2); expect(s.gyroAdsSens).toBe(DEFAULTS.gyroAdsSens); expect(s.gyroInvertX).toBe(false);
    expect(s.aimAssist).toBe(true); expect(s.touchOpacity).toBe(0.2); expect(s.touchScale).toBe(1.4);
    expect(s.touchLayout).toEqual({ jump: { x: 1, y: 0.5, s: 24 } }); expect(s.touchHintSeen).toBe(true);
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
