// src/core/Gyro.ts — bidik dengan gyroscope HP (permintaan pengguna 2026-11-30: "di HP biasanya seperti PUBG Mobile pakai gyroscope").
// devicemotion.rotationRate (°/s; alpha = sumbu X, beta = sumbu Y, gamma = sumbu Z perangkat — spesifikasi W3C & Safari/Chrome) →
// kecepatan yaw/pitch sesuai orientasi layar (touchMath) → diintegrasikan per event (jam event) lalu diambil sekali per frame oleh
// Game (seperti gerak mouse). Mode 'player' (bawaan): kiri-kanan = putaran terhadap sumbu TEGAK dunia dari gravitasi
// (accelerationIncludingGravity dihaluskan; tandanya dipelajari dari sensor — sebagian browser membaliknya), jadi HP boleh dipegang
// tegak, miring, atau hampir datar; tanpa data gravitasi → sumbu lokal HP. iPhone: izin wajib diminta dari ketukan
// (DeviceMotionEvent.requestPermission) dan hanya di HTTPS; Android: langsung jalan (HTTPS). HP tanpa gyro → available false.
import { XCFG } from '../config/extraConfig';
import { screenAngle } from './Device';
import { gyroPlayerLook, gyroToLook, softDead, upAlongScreen, type Look } from './touchMath';

export type GyroState = 'off' | 'needs-permission' | 'requesting' | 'on' | 'denied' | 'unsupported';
export type GyroSpace = 'player' | 'local';

type MotionCtor = { requestPermission?: () => Promise<'granted' | 'denied'> };

export class Gyro {
  state: GyroState = 'off';
  /** Event dengan rotationRate sungguhan sudah diterima (sensor ada). */
  available = false;
  /** Kiri-kanan ikut badan (gravitasi) atau sumbu atas-layar HP (Settings.gyroSpace). */
  space: GyroSpace = 'player';
  /** Tebakan tanda gravitasi sebelum dipelajari: +1 = spesifikasi (menunjuk ke atas saat diam); Game memberi −1 untuk iPhone. */
  upPrior = 1;
  /** Gravitasi terbaca (ada data accelerationIncludingGravity, bukan jatuh bebas) — syarat mode 'player'. */
  gravOk = false;
  /** Sudut layar mentah terakhir (diagnosa di Pengaturan). */
  angle = 0;
  private yaw = 0; private pitch = 0;
  private lastT = -1;
  private sy = 0; private sp = 0;               // laju terhaluskan (rad/s)
  private bias = { a: 0, b: 0, g: 0 };
  private cal: { n: number; a: number; b: number; g: number; until: number; done: (ok: boolean) => void } | null = null;
  private gx = 0; private gy = 0; private gz = 0; private gInit = false;
  /** Suara tanda gravitasi (± upVoteMax): positif = konvensi spesifikasi, negatif = terbalik. 0 = pakai upPrior. */
  private upVotes = 0;
  private readonly look: Look = { yaw: 0, pitch: 0 };
  /** Laju terakhir (rad/s, setelah bias) — indikator di Pengaturan. */
  rate = { yaw: 0, pitch: 0 };
  private readonly onMotion = (e: DeviceMotionEvent) => this.motion(e);

  /** Perlu izin eksplisit (iPhone/iPad Safari 13+). */
  get needsPermission() { return typeof (globalThis as { DeviceMotionEvent?: MotionCtor }).DeviceMotionEvent?.requestPermission === 'function'; }

  /** Tanda arah gravitasi terbaca: +1 = accelerationIncludingGravity menunjuk ke atas (spesifikasi), −1 = terbalik. */
  get upSign(): number { return this.upVotes > 0 ? 1 : this.upVotes < 0 ? -1 : this.upPrior; }

  /** Mode ikut badan sedang dipakai (dipilih & data gravitasi ada). */
  get playerActive(): boolean { return this.space === 'player' && this.gravOk; }

  /** Mulai mendengarkan. Di iPhone harus dipanggil dari gestur (ketuk) agar dialog izin muncul. */
  async start(): Promise<GyroState> {
    if (this.state === 'on' || this.state === 'requesting') return this.state;
    const DM = (globalThis as { DeviceMotionEvent?: MotionCtor }).DeviceMotionEvent;
    if (!DM) { this.state = 'unsupported'; return this.state; }
    if (typeof DM.requestPermission === 'function') {
      this.state = 'requesting';
      try {
        const r = await DM.requestPermission();
        if (r !== 'granted') { this.state = 'denied'; return this.state; }
      } catch { this.state = 'needs-permission'; return this.state; }   // dipanggil di luar gestur → coba lagi dari ketukan
    }
    window.addEventListener('devicemotion', this.onMotion);
    this.state = 'on';
    return this.state;
  }

  stop() {
    window.removeEventListener('devicemotion', this.onMotion);
    if (this.state === 'on') this.state = 'off';
    this.yaw = 0; this.pitch = 0; this.lastT = -1; this.sy = 0; this.sp = 0;
    this.gInit = false; this.gravOk = false;     // tanda gravitasi (upVotes) = sifat browser → tetap diingat
  }

  /** Ambil putaran terkumpul sejak frame sebelumnya (rad) — dikosongkan. */
  take(out: { yaw: number; pitch: number }) {
    out.yaw = this.yaw; out.pitch = this.pitch;
    this.yaw = 0; this.pitch = 0;
    return out;
  }

  /** Buang putaran terkumpul (mis. saat tidak membidik) agar tidak "melompat" ketika gyro aktif lagi. */
  discard() { this.yaw = 0; this.pitch = 0; }

  /** Kalibrasi: HP diam ±1 s → rata-rata laju jadi bias yang dikurangkan (menghapus "melayang" pelan). */
  calibrate(ms = 1000): Promise<boolean> {
    return new Promise((done) => {
      if (this.state !== 'on') { done(false); return; }
      this.cal = { n: 0, a: 0, b: 0, g: 0, until: performance.now() + ms, done };
    });
  }

  private motion(e: DeviceMotionEvent) {
    const r = e.rotationRate;
    if (!r || r.alpha === null || r.beta === null || r.gamma === null) return;
    this.available = true;
    const t = e.timeStamp || performance.now();
    if (this.cal) {
      const c = this.cal;
      c.n++; c.a += r.alpha; c.b += r.beta; c.g += r.gamma;
      if (performance.now() >= c.until) {
        this.cal = null;
        if (c.n >= 10) this.bias = { a: c.a / c.n, b: c.b / c.n, g: c.g / c.n };
        c.done(c.n >= 10);
      }
    }
    const G = XCFG.touch.gyro, ang = screenAngle();
    this.angle = ang;
    const dt = this.lastT < 0 ? 0 : Math.min(G.maxStep, Math.max(0, (t - this.lastT) / 1000));
    this.gravity(e.accelerationIncludingGravity, dt, ang);
    const a = r.alpha - this.bias.a, b = r.beta - this.bias.b, g = r.gamma - this.bias.g;
    let look: Look;
    if (this.playerActive) {
      const k = this.upSign / Math.hypot(this.gx, this.gy, this.gz);
      look = gyroPlayerLook(a, b, g, this.gx * k, this.gy * k, this.gz * k, ang, G.relax, this.look);
    } else look = gyroToLook(a, b, g, ang, this.look);
    const yr = softDead(look.yaw, G.deadRadPerSec), pr = softDead(look.pitch, G.deadRadPerSec);
    this.rate.yaw = yr; this.rate.pitch = pr;
    if (this.lastT < 0) { this.lastT = t; this.sy = yr; this.sp = pr; return; }
    this.lastT = t;
    // penghalus 1 kutub sangat ringan (konstanta waktu G.smooth s): meredam getar sensor tanpa terasa telat
    const k = G.smooth > 0 ? dt / (dt + G.smooth) : 1;
    this.sy += (yr - this.sy) * k; this.sp += (pr - this.sp) * k;
    this.yaw += this.sy * dt; this.pitch += this.sp * dt;
  }

  /** Gravitasi dihaluskan (meredam goyangan tangan) + belajar tanda konvensi browser dari komponen sumbu atas-layar. */
  private gravity(acc: DeviceMotionEventAcceleration | null, dt: number, ang: number) {
    if (!acc || acc.x === null || acc.y === null || acc.z === null) { this.gravOk = false; return; }
    const G = XCFG.touch.gyro;
    if (!this.gInit) { this.gx = acc.x; this.gy = acc.y; this.gz = acc.z; this.gInit = true; }
    else if (dt > 0) {
      const k = dt / (dt + G.gravSmooth);
      this.gx += (acc.x - this.gx) * k; this.gy += (acc.y - this.gy) * k; this.gz += (acc.z - this.gz) * k;
    }
    const n = Math.hypot(this.gx, this.gy, this.gz);
    this.gravOk = n >= G.gravMin;
    if (!this.gravOk) return;
    const v = upAlongScreen(this.gx / n, this.gy / n, ang);
    if (Math.abs(v) >= G.upVoteMin) this.upVotes = Math.max(-G.upVoteMax, Math.min(G.upVoteMax, this.upVotes + Math.sign(v)));
  }
}
