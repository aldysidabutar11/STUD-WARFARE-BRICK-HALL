// src/core/Gyro.ts — bidik dengan gyroscope HP (permintaan pengguna 2026-11-30: "di HP biasanya seperti PUBG Mobile pakai gyroscope").
// devicemotion.rotationRate (derajat/detik) → kecepatan yaw/pitch sesuai orientasi layar (touchMath.gyroToLook) → diintegrasikan per
// event (jam event) lalu diambil sekali per frame oleh Game (seperti gerak mouse). iPhone: izin wajib diminta dari ketukan
// (DeviceMotionEvent.requestPermission) dan hanya di HTTPS; Android: langsung jalan (HTTPS). HP tanpa gyro → available false.
import { XCFG } from '../config/extraConfig';
import { screenAngle } from './Device';
import { gyroToLook, softDead } from './touchMath';

export type GyroState = 'off' | 'needs-permission' | 'requesting' | 'on' | 'denied' | 'unsupported';

type MotionCtor = { requestPermission?: () => Promise<'granted' | 'denied'> };

export class Gyro {
  state: GyroState = 'off';
  /** Event dengan rotationRate sungguhan sudah diterima (sensor ada). */
  available = false;
  private yaw = 0; private pitch = 0;
  private lastT = -1;
  private sy = 0; private sp = 0;               // laju terhaluskan (rad/s)
  private bias = { a: 0, b: 0, g: 0 };
  private cal: { n: number; a: number; b: number; g: number; until: number; done: (ok: boolean) => void } | null = null;
  /** Laju terakhir (rad/s, setelah bias) — indikator di Pengaturan. */
  rate = { yaw: 0, pitch: 0 };
  private readonly onMotion = (e: DeviceMotionEvent) => this.motion(e);

  /** Perlu izin eksplisit (iPhone/iPad Safari 13+). */
  get needsPermission() { return typeof (globalThis as { DeviceMotionEvent?: MotionCtor }).DeviceMotionEvent?.requestPermission === 'function'; }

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
    const look = gyroToLook(r.alpha - this.bias.a, r.beta - this.bias.b, r.gamma - this.bias.g, screenAngle());
    const G = XCFG.touch.gyro;
    const yr = softDead(look.yaw, G.deadRadPerSec), pr = softDead(look.pitch, G.deadRadPerSec);
    this.rate.yaw = yr; this.rate.pitch = pr;
    if (this.lastT < 0) { this.lastT = t; this.sy = yr; this.sp = pr; return; }
    const dt = Math.min(G.maxStep, Math.max(0, (t - this.lastT) / 1000));
    this.lastT = t;
    // penghalus 1 kutub sangat ringan (konstanta waktu G.smooth s): meredam getar sensor tanpa terasa telat
    const k = G.smooth > 0 ? dt / (dt + G.smooth) : 1;
    this.sy += (yr - this.sy) * k; this.sp += (pr - this.sp) * k;
    this.yaw += this.sy * dt; this.pitch += this.sp * dt;
  }
}
