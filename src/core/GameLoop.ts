// src/core/GameLoop.ts — fixed timestep 60 Hz + update per frame (GDD §2.6) + batas FPS rata (pembagi refresh layar)
// + keep-alive host online: tab host di belakang / diminimalkan → rAF berhenti; Worker (timer tidak di-throttle) tetap
//   menjalankan simulasi tanpa render agar match teman tidak membeku.
// + ketahanan (QA 2026-12-02, STB-02): frame berikutnya dijadwalkan SEBELUM hook dijalankan & tiap fase (awal frame, fixed step,
//   update, render, akhir frame) diisolasi try/catch. Dulu satu exception (mis. handler event / vfx / AudioParam NaN) melewati
//   requestAnimationFrame berikutnya → game beku SELAMANYA tanpa pesan; di host online snapshot berhenti → semua teman pindah host.
import { CFG } from '../config/gameConfig';
import { reportCaught } from './EventBus';
import type { FramePacing } from './FramePacing';

/** Fase loop tempat exception tertangkap (laporan / onError). */
export type LoopPhase = 'beginFrame' | 'fixedUpdate' | 'update' | 'render' | 'endFrame';

export interface LoopHooks {
  beginFrame(): void;
  fixedUpdate(dt: number): void;
  update(dt: number, alpha: number, rawDt: number): void;
  render(): void;
  endFrame(): void;
}

/** Apakah tick vsync ini dilewati oleh batas FPS: jalankan frame hanya bila sudah ±div vsync sejak frame terakhir.
 *  Ambang (div − 0.5) vsync → tahan jitter timestamp; frame yang telat tidak menggeser jadwal berikutnya lebih dari perlu. */
export function capSkips(sinceLastMs: number, refreshMs: number, div: number): boolean {
  return div > 1 && sinceLastMs < refreshMs * (div - 0.5);
}

export class GameLoop {
  readonly STEP = CFG.world.fixedStep;
  readonly MAX_SUBSTEPS = CFG.world.maxSubSteps;
  timeScale = 1;
  private acc = 0;
  private last = 0;
  private lastTick = 0;
  private running = false;
  private lastRaf = 0;
  private worker: Worker | null = null;
  lastFrameMs = 16.6;
  /** Batas FPS: 1 = ikut layar, 2 = ½ refresh, 3 = ⅓ refresh (selalu kelipatan vsync → tetap rata). */
  capDiv = 1;
  /** Exception yang tertangkap di hook (game tetap jalan) sejak start — diagnosa / uji. */
  errors = 0;
  /** Opsional: dipanggil tiap exception hook tertangkap (sudah dilaporkan ke konsol & kotak hitam, maks 1×/s per fase). */
  onError: ((err: unknown, phase: LoopPhase) => void) | null = null;

  constructor(private hooks: LoopHooks, private pacing: FramePacing | null = null) {}

  start() {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    this.lastTick = 0;
    requestAnimationFrame(this.frame);
  }

  stop() { this.running = false; this.setKeepAlive(false); }

  /** Host online: jalankan frame tanpa render dari Worker bila rAF tidak datang > 100 ms (tab tersembunyi). */
  setKeepAlive(on: boolean) {
    if (on && !this.worker && typeof Worker !== 'undefined') {
      try {
        const url = URL.createObjectURL(new Blob(['setInterval(() => postMessage(0), 16);'], { type: 'text/javascript' }));
        this.worker = new Worker(url);
        URL.revokeObjectURL(url);
        this.worker.onmessage = () => {
          const now = performance.now();
          if (this.running && now - this.lastRaf > 100) this.step(now, false);
        };
      } catch { this.worker = null; }   // CSP melarang worker blob: host tetap jalan selama tab terlihat
    } else if (!on && this.worker) { this.worker.terminate(); this.worker = null; }
  }

  get keepAlive() { return !!this.worker; }

  private frame = (now: number) => {
    if (!this.running) return;
    requestAnimationFrame(this.frame);                  // paling awal: exception di hook tidak boleh memutus rantai frame
    this.lastRaf = now;
    const P = this.pacing;
    if (P) {
      if (this.lastTick) P.tick(now - this.lastTick);   // setiap vsync, juga yang dilewati → taksiran refresh layar
      this.lastTick = now;
      P.div = this.capDiv;
      if (capSkips(now - this.last, P.refreshMs, this.capDiv)) return;
    }
    P?.push(now - this.last);
    this.step(now, true);
  };

  /** Satu frame. Tiap fase diisolasi: exception di satu fase dilaporkan lalu fase berikutnya tetap jalan (render & akhir frame —
   *  tepi tekan input dibersihkan — juga setelah update gagal). Fixed step yang gagal membuang sisa akumulator (tanpa "mengejar"). */
  private step(now: number, render: boolean) {
    if (now <= this.last) return;
    const rawDt = Math.min((now - this.last) / 1000, 0.1);
    this.lastFrameMs = now - this.last;
    this.last = now;
    const dt = rawDt * this.timeScale;
    const h = this.hooks;
    try { h.beginFrame(); } catch (err) { this.fail(err, 'beginFrame'); }
    this.acc += dt;
    let n = 0;
    try {
      while (this.acc >= this.STEP && n < this.MAX_SUBSTEPS) { h.fixedUpdate(this.STEP); this.acc -= this.STEP; n++; }
      if (n === this.MAX_SUBSTEPS) this.acc = 0; // cegah spiral-of-death
    } catch (err) { this.acc = 0; this.fail(err, 'fixedUpdate'); }
    try { h.update(dt, this.acc / this.STEP, rawDt); } catch (err) { this.fail(err, 'update'); }
    if (render) try { h.render(); } catch (err) { this.fail(err, 'render'); }
    try { h.endFrame(); } catch (err) { this.fail(err, 'endFrame'); }
  }

  private fail(err: unknown, phase: LoopPhase) {
    this.errors++;
    reportCaught('loop ' + phase, err);
    try { this.onError?.(err, phase); } catch { /* pengamat gagal: loop tetap jalan */ }
  }
}
