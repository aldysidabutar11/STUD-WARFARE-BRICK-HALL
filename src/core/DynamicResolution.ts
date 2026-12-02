// src/core/DynamicResolution.ts — skala resolusi internal adaptif (GDD §2.3), sadar refresh layar (disetujui pengguna).
// GDD: turun bila rata-rata frame > 17.5 ms, naik bila < 13 ms selama 4 s → dirancang untuk layar 60 Hz. Di layar 90 Hz game
// diam di 60–80 FPS dengan frame berselang-seling 11/22 ms (judder) karena 14 ms "masih di bawah 17.5". Dan di layar mana pun
// yang ber-vsync, rata-rata tidak pernah < interval vsync → GDD tidak pernah naik lagi setelah turun.
// Kini: target = interval vsync × batas FPS (FramePacing), turun bila > 5% frame telat ≥ 1 vsync DAN GPU memang berat
// (GpuTimer), naik bila prediksi CPU + GPU di skala berikutnya muat (sisa 10%) selama 4 s. Tanpa timer GPU yang memberi sampel
// valid: turun karena frame telat, naik dengan "mencoba" setelah 10 s tanpa frame telat + backoff berlipat (laporan teman pengguna
// 2026-12-01: skala naik-turun → tiap ganti skala semua render target pasca-proses dibuat ulang = tersendat). Laju yang tidak membaik
// walau sudah di skala minimum (throttle 30 Hz, layar lebih lambat, beban CPU) → lantai laju target (FramePacing.setFloor) = kelipatan
// vsync yang membuat persentil 95 frame tepat waktu → resolusi naik lagi (dulu median: beban CPU 2–3 vsync → lantai = target → ditolak →
// diam di skala minimum). Median & persentil hanya dari frame sejak beban berganti (markLoad saat match mulai): dulu penurunan pertama
// di awal match mencatat median frame MENU → "tidak membaik" → lantai palsu.
// Target = TARGET RESOLUSI FramePacing.dynTargetMs (keputusan pengguna 2026-12-01 "usahakan resolusi jangan turun"): di layar
// ≥ XCFG.pacing.highRefresh.minHz (115) ½ refresh (165 Hz G-Sync → 82.5 FPS) — frame 90–132 FPS tidak lagi dianggap telat dan resolusi
// tetap; layar < 115 Hz = refresh × batas FPS seperti sebelumnya. Statistik tepat waktu (F3) tetap terhadap target tampilan.
// Nilai GDD tetap: min 0.6, max 1.0, langkah 0.1, jeda 2 s antar-perubahan.
import type * as THREE from 'three';
import { CFG, type Preset } from '../config/gameConfig';
import { XCFG } from '../config/extraConfig';
import type { FramePacing } from './FramePacing';
import type { GpuTimer } from './GpuTimer';

const R = CFG.render.dynRes, P = XCFG.pacing;

/** Satu pengamatan untuk keputusan resolusi. */
export interface DynResSample {
  /** Detik sejak pengamatan sebelumnya. */
  dt: number;
  /** Interval frame yang dikejar resolusi (ms) = FramePacing.dynTargetMs: refresh × batas FPS (layar ≥ highRefresh.minHz: × max(batas
   *  FPS, highRefresh.div)), tidak kurang dari lantai laju. SEMUA keputusan memakainya (telat, GPU sibuk/penuh, anggaran naik). */
  targetMs: number;
  /** Pecahan frame ±1 s terakhir yang telat ≥ 1 vsync terhadap targetMs (FramePacing.lateFracFor). */
  lateFrac: number;
  /** p90 waktu GPU (ms) jendela terakhir; null = timer GPU tidak tersedia / tanpa sampel valid baru. */
  gpuMs: number | null;
  /** Median waktu CPU per frame (ms). */
  cpuMs: number;
  /** Median interval frame terbaru (ms); 0 / tidak ada = lantai laju tidak dinilai. */
  frameMs?: number;
  /** Persentil XCFG.pacing.floor.pct interval frame terbaru (ms) — nilai lantai laju; 0 / tidak ada = median. */
  frameHiMs?: number;
  /** Interval vsync (ms) — lantai laju = kelipatannya. */
  refreshMs?: number;
}

/** Sebab perubahan skala: telat (frame telat & GPU berat/tak diketahui), gpu (p90 GPU sendiri > 95% target), naik dengan prediksi
 *  timer GPU, coba naik tanpa timer. */
export type DynResWhy = 'late' | 'gpu' | 'up' | 'probe';

/** Logika keputusan murni (diuji tanpa WebGL). pixelRatioAt(skala) → pixel ratio efektif (untuk prediksi biaya ∝ piksel). */
export class DynResController {
  scale = 1.0;
  /** Jumlah perubahan skala (diagnosa). */
  changes = 0;
  /** Perubahan terakhir (objek dipakai ulang; t = detik jam pengendali). */
  readonly lastChange: { t: number; from: number; to: number; why: DynResWhy | '' } = { t: 0, from: 1, to: 1, why: '' };
  /** Usulan lantai laju (ms) untuk FramePacing.setFloor; 0 = tidak ada. Dibaca lalu dinolkan pemakai. */
  floorSuggest = 0;
  private t = 0;
  private sinceChange = 1e9;
  private goodTime = 0;
  private lastUpAt = -1e9;
  private lastWasUp = false;
  private ceiling = Infinity;       // skala yang terbukti terlalu berat (turun lagi segera setelah naik)
  private ceilingUntil = 0;
  private backoff: number = P.backoff.start;
  private lastTarget = 0;
  private descentMs = 0;            // median interval frame saat mulai turun (0 = tidak sedang dinilai)
  private atMinLate = 0;            // detik di skala minimum & masih telat
  private recover = false;          // lantai laju baru dipasang: resolusi terbukti tidak menentukan laju → naik kembali secepat GDD (4 s)
  private holdT = 0;                // sisa jeda keputusan (hold)

  constructor(private readonly pixelRatioAt: (scale: number) => number) {}

  /** Tanpa keputusan apa pun selama `sec` detik (jam pengendali = dt sampel): frame tersendat yang BUKAN karena resolusi (kompilasi
   *  ulang shader setelah konteks WebGL pulih) tidak menurunkan skala / memasang lantai laju. Dulu ULTRA turun 0.1 tiap pemulihan
   *  (0.9 → 0.6) walau waktu GPU sebelum/sesudah sama (QA 2026-12-02, STB-08). */
  hold(sec: number) { this.holdT = Math.max(this.holdT, sec); this.goodTime = 0; this.atMinLate = 0; }

  /** true bila skala berubah. */
  update(s: DynResSample): boolean {
    this.t += s.dt; this.sinceChange += s.dt;
    if (this.holdT > 0) {                    // jendela frame telat (±1 s) berisi frame beku: tunggu sampai keluar
      this.holdT -= s.dt; this.goodTime = 0; this.atMinLate = 0;
      return false;
    }
    // target berubah (taksiran refresh / lantai laju / batas FPS): kegagalan lama dinilai terhadap target lain → lupakan
    if (this.lastTarget > 0 && Math.abs(s.targetMs - this.lastTarget) > this.lastTarget * 0.05) {
      this.ceiling = Infinity; this.backoff = P.backoff.start;
    }
    this.lastTarget = s.targetMs;
    // kenaikan terakhir bertahan lama → level itu memang kuat: lupakan kegagalan lama
    if (this.lastWasUp && this.t - this.lastUpAt > P.backoff.reset) this.backoff = P.backoff.start;
    this.goodTime = s.lateFrac <= P.lateGood ? this.goodTime + s.dt : 0;
    if (this.sinceChange > P.floor.settle) this.descentMs = 0;
    this.checkFloor(s);
    if (this.sinceChange < R.cooldown) return false;
    const gpu = s.gpuMs;
    const gpuHeavy = gpu === null || gpu > s.targetMs * P.gpuBusy;
    const gpuOver = gpu !== null && gpu > s.targetMs * P.gpuOver;
    const late = s.lateFrac > P.lateDown;
    let next = this.scale, why: DynResWhy = 'late';
    if ((late && gpuHeavy) || gpuOver) { next = Math.max(R.min, this.scale - R.step); why = late && gpuHeavy ? 'late' : 'gpu'; }
    else {
      const up = Math.min(R.max, this.scale + R.step);
      const blocked = up >= this.ceiling - 1e-6 && this.t < this.ceilingUntil;
      if (up > this.scale && !blocked) {
        if (gpu === null) {                                              // tanpa timer: coba naik jarang (gagal → backoff)
          if (this.goodTime > (this.recover ? P.goodTime : P.goodTimeBlind)) { next = up; why = 'probe'; }
        } else if (this.goodTime > P.goodTime) {
          const k = (this.pixelRatioAt(up) / Math.max(1e-6, this.pixelRatioAt(this.scale))) ** 2;
          if (s.cpuMs + gpu * k <= s.targetMs * P.budget) { next = up; why = 'up'; }   // gagal pun aman: turun lagi + backoff
        }
      }
    }
    next = Math.round(next * 10) / 10;
    if (next === this.scale) return false;
    if (next < this.scale) {
      if (this.t - this.lastUpAt < P.failWindow) {                      // naik barusan gagal → blok level itu sementara
        this.ceiling = this.scale; this.ceilingUntil = this.t + this.backoff;
        this.backoff = Math.min(P.backoff.max, this.backoff * 2);
      }
      if (!this.descentMs && s.frameMs) this.descentMs = s.frameMs;    // laju di level asal penurunan (lantai laju)
      this.recover = false;
    } else { this.lastUpAt = this.t; this.descentMs = 0; }
    this.lastWasUp = next > this.scale;
    const L = this.lastChange;
    L.t = this.t; L.from = this.scale; L.to = next; L.why = why;
    this.changes++;
    this.scale = next; this.sinceChange = 0; this.goodTime = 0;
    return true;
  }

  /** Beban berganti (match mulai): penurunan yang sedang dinilai untuk lantai laju dilupakan (titik awalnya dari beban lain). */
  resetDescent() { this.descentMs = 0; this.atMinLate = 0; }

  /** Sudah di skala minimum, masih telat ≥ floor.hold detik, dan laju TIDAK membaik dibanding saat mulai turun → resolusi bukan
   *  penyebab (throttle browser / layar lebih lambat / beban non-piksel) → usulkan lantai target: kelipatan vsync terkecil yang
   *  membuat frame persentil floor.pct tepat waktu (batas telat = lantai + ½ vsync) — hanya bila lebih panjang dari target sekarang
   *  (lantai yang tidak mengubah target tidak menolong; resolusi juga tidak dinaikkan "secepat GDD" karenanya). */
  private checkFloor(s: DynResSample) {
    const fm = s.frameMs ?? 0;
    if (this.scale > R.min + 1e-6 || !(s.lateFrac > P.lateDown) || !(fm > 0) || !this.descentMs) { this.atMinLate = 0; return; }
    this.atMinLate += s.dt;
    if (this.atMinLate < P.floor.hold) return;
    this.atMinLate = 0;
    const from = this.descentMs;
    this.descentMs = 0;                                                 // dinilai sekali per penurunan
    if (fm < from * (1 - P.floor.gain)) return;                         // membaik: memang GPU → tetap di skala minimum
    const v = s.refreshMs ?? 0, hi = Math.max(fm, s.frameHiMs ?? 0);
    const floor = v > 0 ? Math.max(1, Math.floor(hi / v - 0.5) + 1) * v : hi;
    if (!(floor > s.targetMs * (1 + P.refresh.eps))) return;
    this.floorSuggest = floor;
    this.recover = true;
  }
}

/** p90 waktu GPU yang LAYAK dipakai keputusan, atau null: tanpa ekstensi, `stale` (tidak ada sampel valid beberapa detik), atau
 *  sampel valid baru-baru ini terlalu sedikit (sebagian besar 'disjoint') → perilaku tanpa timer (GPU dianggap berat). */
export function dynResGpuMs(g: Pick<GpuTimer, 'available' | 'stale' | 'recentCount' | 'recentPercentile'>): number | null {
  if (!g.available || g.stale) return null;
  if (g.recentCount(P.gpuWindowMs) < P.gpuMinSamples) return null;
  return g.recentPercentile(0.9, P.gpuWindowMs);
}

/** Isi sampel keputusan dari FramePacing (tanpa alokasi; S dipakai ulang): target = dynTargetMs (target RESOLUSI), frame telat
 *  dihitung terhadap target itu atas ±1 s frame di laju target (min 20). Satu jalur untuk DynamicResolution.update & uji. */
export function fillDynResSample(S: DynResSample, pc: Pick<FramePacing, 'dynTargetMs' | 'lateFracFor' | 'refreshMs'>, dt: number,
  gpuMs: number | null, cpuMs: number, frameMs: number, frameHiMs = 0): DynResSample {
  const target = pc.dynTargetMs;
  S.dt = dt; S.targetMs = target; S.lateFrac = pc.lateFracFor(target, Math.max(20, Math.round(1000 / target)));
  S.gpuMs = gpuMs; S.cpuMs = cpuMs; S.frameMs = frameMs; S.frameHiMs = frameHiMs; S.refreshMs = pc.refreshMs;
  return S;
}

/** devicePixelRatio saat ini (1 di lingkungan tanpa window). Properti murah — aman dibaca tiap frame (tanpa tata letak). */
export const currentDpr = () => (typeof devicePixelRatio === 'number' && devicePixelRatio > 0 ? devicePixelRatio : 1);

/** Persentil-p interval frame untuk keputusan lantai laju: floor.frames frame TERBARU sejak beban berganti (markLoad); 0 bila
 *  < floor.minFrames (belum dinilai). Satu jalur untuk DynamicResolution.update & uji. */
export function dynResFrameMs(pc: Pick<FramePacing, 'framesSinceMark' | 'recentFramePct'>, p: number): number {
  const k = Math.min(P.floor.frames, pc.framesSinceMark);
  return k >= P.floor.minFrames ? pc.recentFramePct(p, k) : 0;
}

export class DynamicResolution {
  private readonly ctrl: DynResController;
  enabled = true;
  /** Perubahan skala terakhir (objek dipakai ulang): t = performance.now() (ms), dari → ke, sebab. */
  readonly lastChange: { t: number; from: number; to: number; why: DynResWhy | '' } = { t: 0, from: 1, to: 1, why: '' };
  /** Dipanggil tiap skala berubah (diagnosa: kotak hitam / log). */
  onChange: ((from: number, to: number, why: DynResWhy) => void) | null = null;
  /** Dipanggil (update, tiap frame) bila devicePixelRatio berbeda dari yang terakhir diterapkan — Engine: resize → apply. Berubah TANPA
   *  event resize saat jendela dipindah ke monitor berskala Windows lain; media query `resolution` juga tidak selalu memberi 'change'
   *  (terukur: emulasi CDP) → dulu kanvas tetap memakai DPR lama sampai jendela di-resize (±2.1× biaya GPU terbuang / gambar buram;
   *  QA 2026-12-02, STB-06). */
  onDpr: (() => void) | null = null;
  private appliedDpr = 0;
  private readonly sample: DynResSample = { dt: 0, targetMs: 0, lateFrac: 0, gpuMs: null, cpuMs: 0, frameMs: 0, frameHiMs: 0, refreshMs: 0 };
  private statsT = 1e9;
  private gpuMs: number | null = null;
  private cpuMs = 0;
  private frameMs = 0;
  private frameHiMs = 0;

  constructor(private renderer: THREE.WebGLRenderer, private preset: Preset, private pacing: FramePacing, private gpu: GpuTimer) {
    this.ctrl = new DynResController((s) => this.pixelRatioAt(s));
  }

  get scale() { return this.ctrl.scale; }
  set scale(v: number) { this.ctrl.scale = v; }
  /** Jumlah perubahan skala otomatis sejak halaman dimuat (diagnosa; overlay / laporan). */
  get changes() { return this.ctrl.changes; }

  setPreset(p: Preset) { this.preset = p; this.apply(); }

  /** Pixel ratio efektif: min(dpr, maxPixelRatio) × scale, dibatasi total piksel internal (GDD §2.3). */
  pixelRatioAt(scale: number) {
    const w = innerWidth, h = innerHeight;
    const pr = Math.min(devicePixelRatio, this.preset.maxPixelRatio) * scale;
    const maxPr = Math.sqrt(this.preset.maxInternalPixels / Math.max(1, w * h));
    return Math.min(pr, maxPr);
  }

  apply() { this.appliedDpr = currentDpr(); this.renderer.setPixelRatio(this.pixelRatioAt(this.scale)); }

  /** Beban berganti (match mulai, dipanggil Game): lantai laju hanya menilai frame sesudah ini (median saat mulai turun bukan frame
   *  menu). Skala & lantai yang sudah ada tetap. */
  markLoad() { this.pacing.markLoad(); this.ctrl.resetDescent(); this.statsT = 1e9; }

  /** Tanpa perubahan skala otomatis selama `sec` detik (lihat DynResController.hold) — Engine: konteks WebGL pulih. */
  hold(sec: number) { this.ctrl.hold(sec); this.statsT = 1e9; }

  /** Per frame. Timer GPU hanya aktif selama resolusi dinamis dipakai (atau overlay F3 terbuka). */
  update(dt: number) {
    if (this.onDpr && currentDpr() !== this.appliedDpr) this.onDpr();   // pindah monitor berskala lain: ≤ 1 frame
    this.gpu.need('dynres', this.enabled);
    const pc = this.pacing;
    // statistik (sort ring CPU / GPU / frame) dihitung ulang ±10× per detik, bukan tiap frame
    this.statsT += dt;
    if (this.statsT >= P.statsEvery) {
      this.statsT = 0;
      this.gpuMs = dynResGpuMs(this.gpu);
      this.cpuMs = pc.cpuCount >= 30 ? pc.cpuPercentile(0.5) : 0;
      this.frameMs = dynResFrameMs(pc, 0.5);
      this.frameHiMs = dynResFrameMs(pc, P.floor.pct);
    }
    pc.gpuHint = this.gpuMs ?? NaN;   // bukti "beban ringan" untuk taksiran refresh (juga saat resolusi tetap & overlay terbuka)
    if (!this.enabled) { if (pc.floorMs) pc.setFloor(0); return; }
    const S = fillDynResSample(this.sample, pc, dt, this.gpuMs, this.cpuMs, this.frameMs, this.frameHiMs);
    const from = this.ctrl.scale, changed = this.ctrl.update(S);
    if (this.ctrl.floorSuggest > 0) { pc.setFloor(this.ctrl.floorSuggest); this.ctrl.floorSuggest = 0; }
    if (!changed) return;
    this.apply();
    this.gpu.reset();               // sampel GPU skala lama tidak dipakai untuk keputusan berikutnya
    this.gpuMs = null; this.statsT = 0;
    const L = this.lastChange, why = this.ctrl.lastChange.why || 'late';
    L.t = performance.now(); L.from = from; L.to = this.ctrl.scale; L.why = why;
    this.onChange?.(from, this.ctrl.scale, why);
  }
}
