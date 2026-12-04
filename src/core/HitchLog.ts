// src/core/HitchLog.ts — detektor STUTTER + statistik frame per jendela untuk diagnosa jarak jauh: entri 'perf' kotak hitam tiap
// 60 s, catatan stutter terakhir di "Salin laporan teknis", baris overlay F3. Laporan teman pengguna 2026-12-01 (Radeon 890M iGPU +
// RTX 4060 laptop, layar 165 Hz G-Sync): ULTRA 43 FPS di iGPU dengan resolusi dinamis tidak turun, "kadang tersendat" di ±120 FPS
// RTX dengan timer GPU tanpa sampel — laporan harus langsung menunjukkan APA yang lambat (GPU / CPU / resolusi / preset) dan KAPAN
// serta KENAPA frame tersendat.
//
// Waktu: interval frame k = t_k − t_{k−1} (cap waktu requestAnimationFrame, GameLoop.lastFrameMs). Yang mengisi interval itu adalah
// KERJA frame k−1 (logika, fisika, submit render) + tunggu vsync/GPU + tugas lain di thread utama → sebab yang dicatat untuk interval
// k = semua yang terjadi sejak awal frame k−1 sampai awal frame k (mark() terkumpul lalu ditutup di frame()).
// Murni (tanpa DOM/WebGL; tests/hitchLog.test.ts) & tanpa alokasi per frame: ring bertipe, median bergulir dari sort salinan buffer
// tetap tiap beberapa frame. Teks hanya dibuat saat laporan (tiap 60 s / tombol salin) atau overlay (≤ 4×/s).
import { CFG } from '../config/gameConfig';
import { XCFG } from '../config/extraConfig';
import type { EventBus } from './EventBus';

/** Bit sebab stutter (satu frame bisa punya beberapa). */
export const HC = {
  /** Kerja JS frame sebelumnya (logika + fisika + submit render) ≥ cpuShare × interval. */
  cpu: 1 << 0,
  /** Selain itu: waktu hilang di luar kerja JS game (GPU/driver, browser/compositor, GC, tugas lain di thread utama). */
  outside: 1 << 1,
  /** Langkah fisika tetap di frame sebelumnya ≥ physicsSteps DAN lebih banyak dari biasanya di FPS itu (mengejar ketertinggalan). */
  physics: 1 << 2,
  /** Skala resolusi dinamis berubah (render target dibuat ulang). */
  scale: 1 << 3,
  /** Ukuran drawing buffer berubah tanpa perubahan skala (jendela / layar penuh). */
  resize: 1 << 4,
  /** Program shader baru dikompilasi (renderer.info.programs bertambah). */
  shader: 1 << 5,
  kill: 1 << 6,
  death: 1 << 7,
  /** Ledakan K-400 / C4. */
  explode: 1 << 8,
  flash: 1 << 9,
  spawn: 1 << 10,
  /** Killcam mulai tampil. */
  killcam: 1 << 11,
  /** Keadaan match berubah (hitung mundur, ronde baru/selesai, hasil). */
  round: 1 << 12,
  /** Panel kaca pecah. */
  glass: 1 << 13,
  /** Tab tersembunyi/terlihat atau fokus jendela berubah. */
  tab: 1 << 14,
} as const;

/** Label laporan per bit (urut bit 0 → 14). */
export const HC_LABEL: readonly string[] = ['CPU', 'luar-frame', 'fisika', 'skala', 'ukuran', 'shader', 'kill', 'mati', 'ledakan',
  'flash', 'spawn', 'killcam', 'ronde', 'kaca', 'tab'];
const NC = HC_LABEL.length;

/** Penjelasan sebab (sekali di laporan teks). */
export const HC_LEGEND = [
  'sebab stutter: CPU = kerja JS frame sebelumnya (logika + fisika + submit render) ≥ ½ interval',
  'luar-frame = waktu hilang di luar kerja JS game (GPU/driver, browser/compositor, GC, tugas lain)',
  'fisika = langkah fisika lebih banyak dari biasanya (mengejar ketertinggalan)',
  'skala = resolusi dinamis berubah', 'ukuran = drawing buffer berubah', 'shader = program shader baru',
  'lainnya = kejadian game di frame itu',
  '"thread utama tertahan" = Long Animation Frame > 50 ms (+ skrip terlamanya); "tidak tertahan" = waktu hilang di GPU/compositor/OS',
].join(' · ');

/** Masukan per frame — SATU objek dipakai ulang pemanggil (tanpa alokasi). */
export interface HitchFrame {
  /** performance.now() di awal frame ini (ms). */
  now: number;
  /** Interval sejak awal frame sebelumnya (ms) = GameLoop.lastFrameMs. */
  interval: number;
  /** Interval vsync taksiran (FramePacing.refreshMs) & interval yang dituju (× batas FPS). */
  refresh: number;
  target: number;
  /** Waktu CPU frame SEBELUMNYA (beginFrame → endFrame, ms) — kerja yang mengisi interval ini. */
  cpuPrev: number;
  /** Penghitung langkah fisika (ctx.fixedIndex): selisih dengan frame sebelumnya = langkah fisika frame sebelumnya. */
  fixedIndex: number;
  /** Jumlah program shader hidup (renderer.info.programs.length). */
  programs: number;
  /** Ukuran drawing buffer kanvas (piksel). */
  bufW: number;
  bufH: number;
  /** Skala resolusi dinamis. */
  scale: number;
  /** Killcam sedang tampil. */
  killcam: boolean;
  /** Waktu GPU terakhir (ms, rata-rata bergerak GpuTimer); −1 = tidak ada sampel. */
  gpuMs: number;
  /** Frame main yang dinilai (match berjalan, tidak pause, bukan layar hasil). false = hanya menjaga keadaan. */
  live: boolean;
  /** Tab terlihat (false = frame keep-alive host tanpa render). */
  visible: boolean;
}

export const newHitchFrame = (): HitchFrame => ({ now: 0, interval: 0, refresh: 1000 / 60, target: 1000 / 60, cpuPrev: 0,
  fixedIndex: 0, programs: 0, bufW: 0, bufH: 0, scale: 1, killcam: false, gpuMs: -1, live: false, visible: true });

export type HitchCfg = { [K in keyof typeof XCFG.hitch]: number };

/** Satu catatan stutter (untuk teks laporan). */
export interface HitchRec {
  /** performance.now() awal frame yang tersendat (ms). */
  t: number;
  ms: number;
  /** Median frame main saat itu (0 = belum ada: ambang awal coldMs). */
  median: number;
  cpu: number;
  gpu: number;
  steps: number;
  causes: number;
  /** Perubahan skala resolusi (from = to = 0 bila tidak berubah). */
  from: number;
  to: number;
  /** Program shader baru. */
  programs: number;
  w: number;
  h: number;
  /** Frame panjang thread utama (Long Animation Frames) yang tumpang-tindih (ms, 0 = tidak ada / belum diketahui) + skrip terlamanya. */
  loafMs: number;
  loafTopMs: number;
  loafTop: string;
}

/** Ringkasan satu jendela perf (sejak resetWindow). */
export interface HitchWindow {
  /** Panjang jendela (detik, jam dinding). */
  seconds: number;
  /** Frame main yang dinilai; 0 = pause/menu sepanjang jendela. */
  frames: number;
  fps: number;
  /** % interval < target + ½ vsync (definisi "tepat waktu" FramePacing). */
  onTimePct: number;
  p50: number;
  p99: number;
  /** FPS 1% terendah = 1000 / p99. */
  low1: number;
  cpuAvg: number;
  cpuP90: number;
  /** Rata-rata & p90 waktu GPU (ms) per frame main di jendela ini (nilai yang sama: GpuTimer.avgMs tiap frame); −1 = tidak ada. */
  gpuAvg: number;
  gpuP90: number;
  stutters: number;
  worst: number;
  /** Σ (interval − median) frame stutter (ms): waktu yang "hilang". */
  lostMs: number;
  /** Sebab teratas, mis. "luar-frame 3, fisika 1". */
  top: string;
  scaleChanges: number;
  /** Frame thread utama > 50 ms selama main (Long Animation Frames); −1 = browser tidak mendukung. longMax = terlama (ms). */
  longFrames: number;
  longMax: number;
}

/** Bentuk minimal entri 'long-animation-frame' yang dibaca (PerformanceLongAnimationFrameTiming; belum ada di lib.dom TS). */
interface LoafScript { duration?: unknown; invoker?: unknown; sourceFunctionName?: unknown; sourceURL?: unknown }
interface LoafLike { startTime?: unknown; duration?: unknown; scripts?: ArrayLike<LoafScript | null | undefined> }

/** Nama berkas saja dari URL (tanpa asal/kueri) — laporan tanpa alamat situs/ekstensi. */
const baseName = (u: string) => u.split(/[?#]/)[0].split('/').pop() ?? '';

/** "FrameRequestCallback step() @index-abc.js" — pemanggil, fungsi & berkas skrip terlama di satu frame panjang. */
function scriptLabel(s: LoafScript): string {
  let inv = typeof s.invoker === 'string' ? s.invoker : '?';
  if (inv.includes('://')) inv = baseName(inv);
  const fn = typeof s.sourceFunctionName === 'string' && s.sourceFunctionName ? ` ${s.sourceFunctionName}()` : '';
  const file = typeof s.sourceURL === 'string' ? baseName(s.sourceURL) : '';
  const out = `${inv}${fn}${file ? ' @' + file : ''}`;
  return out.length > 80 ? out.slice(0, 79) + '…' : out;
}

/** Langkah fisika tetap (ms). */
const STEP_MS = CFG.world.fixedStep * 1000;
const HBIN = 0.5, HN = 500;     // histogram interval frame: 0.5 ms × 500 = 250 ms (+ satu bin luapan)
const CBIN = 0.25, CN = 200;    // histogram waktu CPU: 0.25 ms × 200 = 50 ms (+ luapan)
const GBIN = 0.25, GN = 400;    // histogram waktu GPU: 0.25 ms × 400 = 100 ms (+ luapan)

/** Persentil dari histogram (definisi FramePacing: elemen ke-floor(n·p) terurut, 0-based). */
function histPct(h: Uint32Array, n: number, p: number, bin: number): number {
  if (!n) return 0;
  const want = Math.min(n, Math.floor(n * p) + 1);
  let acc = 0;
  for (let k = 0; k < h.length; k++) { acc += h[k]; if (acc >= want) return (k + 0.5) * bin; }
  return h.length * bin;
}

/** "luar-frame 3, fisika 1" — sebab terbanyak dulu (maks `max`). */
export function topCauses(counts: ArrayLike<number>, max = 4): string {
  const idx: number[] = [];
  for (let b = 0; b < Math.min(NC, counts.length); b++) if (counts[b] > 0) idx.push(b);
  idx.sort((a, b) => counts[b] - counts[a] || a - b);
  return idx.slice(0, max).map(b => `${HC_LABEL[b]} ${counts[b]}`).join(', ');
}

/** Label sebab dari bit, mis. "luar-frame, ledakan". */
export function causeText(bits: number): string {
  const out: string[] = [];
  for (let b = 0; b < NC; b++) if (bits & (1 << b)) out.push(HC_LABEL[b]);
  return out.join(', ');
}

const two = (n: number) => String(n).padStart(2, '0');
const hhmmss = (t: number) => { const d = new Date(t); return `${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`; };
const f1 = (v: number) => v.toFixed(1);
/** Skala resolusi: maks 2 desimal tanpa nol di belakang (1 · 0.9 · 0.85 — skala tetap setelan bisa 0.85). */
const fs = (v: number) => String(+v.toFixed(2));

/** Satu baris laporan untuk satu stutter. epoch = performance.timeOrigin (ms) agar jam cocok dengan entri kotak hitam.
 *  noLongFrame = Long Animation Frames didukung, catatan sudah "matang", tanpa frame panjang thread utama yang tumpang-tindih. */
export function hitchLine(r: HitchRec, epoch: number, noLongFrame = false): string {
  let s = `${hhmmss(epoch + r.t)} ${Math.round(r.ms)} ms (normal ${r.median > 0 ? f1(r.median) : '?'}) · CPU ${f1(r.cpu)} ms`;
  if (r.gpu >= 0) s += ` · GPU ${f1(r.gpu)} ms`;
  s += ` · ${r.steps} langkah fisika · ${causeText(r.causes)}`;
  if (r.programs > 0) s += ` · ${r.programs} shader baru`;
  if (r.from !== r.to) s += ` · skala ${fs(r.from)}→${fs(r.to)}`;
  if (r.loafMs > 0) s += ` · thread utama tertahan ${Math.round(r.loafMs)} ms`
    + (r.loafTop ? ` (skrip terlama ${r.loafTop} ${Math.round(r.loafTopMs)} ms)` : ' (tanpa skrip: GC/style/layout)');
  else if (noLongFrame) s += ' · thread utama tidak tertahan > 50 ms';
  return s + ` · ${r.w}×${r.h}`;
}

export class HitchLog {
  private readonly c: HitchCfg;
  // median bergulir interval frame MAIN (frame menu/pause tidak masuk)
  private readonly ring: Float32Array;
  private readonly sorted: Float32Array;
  private rn = 0;
  private ri = 0;
  private sinceSort = 0;
  /** Median interval frame main (ms); 0 = belum cukup sampel (ambang awal coldMs). */
  median = 0;
  // keadaan frame sebelumnya
  private prevFixed = -1;
  private prevPrograms = -1;
  private prevW = 0;
  private prevH = 0;
  private prevScale = -1;
  private prevKc = false;
  private prevLive = false;
  /** Bit sebab yang terkumpul sejak awal frame sebelumnya. */
  private pend = 0;
  // catatan stutter terakhir (ring bertipe)
  private readonly rT: Float64Array;
  private readonly rMs: Float32Array;
  private readonly rMed: Float32Array;
  private readonly rCpu: Float32Array;
  private readonly rGpu: Float32Array;
  private readonly rSteps: Uint8Array;
  private readonly rCause: Uint32Array;
  private readonly rFrom: Float32Array;
  private readonly rTo: Float32Array;
  private readonly rProg: Uint16Array;
  private readonly rW: Uint16Array;
  private readonly rH: Uint16Array;
  private readonly rLoaf: Float32Array;
  private readonly rLoafTopMs: Float32Array;
  private readonly rLoafTop: string[];
  private recN = 0;
  private recI = 0;
  // frame panjang thread utama terakhir (Long Animation Frames, PerformanceObserver di Game): entri bisa datang SEBELUM catatan
  // stutter-nya dibuat (dilaporkan begitu frame panjang selesai) atau SESUDAHNYA → dicocokkan dua arah (judge & addLongFrame)
  /** Browser mendukung Long Animation Frames (diisi pemasang observer). */
  longFrames = false;
  private readonly lfStart: Float64Array;
  private readonly lfDur: Float32Array;
  private readonly lfTopMs: Float32Array;
  private readonly lfTop: string[];
  private lfN = 0;
  private lfI = 0;
  private wLoaf = 0;
  private wLoafMax = 0;
  /** Awal (f.now) frame main pertama setelah menu/pause/muat map — frame panjang yang mulai sebelumnya bukan bagian dari main. */
  private liveStart = Infinity;
  /** Stutter sejak halaman dimuat (naik → catatan baru). */
  total = 0;
  /** Perubahan skala resolusi sejak halaman dimuat + perubahan terakhir. */
  scaleChanges = 0;
  lastFrom = 0;
  lastTo = 0;
  // jendela perf (sejak resetWindow)
  private wStart = 0;
  private wFrames = 0;
  private wMs = 0;
  private wOnTime = 0;
  private wCpu = 0;
  private wGpu = 0;
  private wGpuN = 0;
  private wStutters = 0;
  private wWorst = 0;
  private wLost = 0;
  private wScale = 0;
  private readonly wCause = new Uint32Array(NC);
  private readonly hist = new Uint32Array(HN + 1);
  private readonly cpuHist = new Uint32Array(CN + 1);
  private readonly gpuHist = new Uint32Array(GN + 1);
  // stutter per detik, 60 detik bergulir (overlay F3)
  private readonly secN = new Uint16Array(60);
  private readonly secId = new Float64Array(60).fill(-1);

  constructor(cfg: Partial<HitchCfg> = {}) {
    this.c = { ...XCFG.hitch, ...cfg };
    const W = Math.max(8, Math.round(this.c.window)), R = Math.max(1, Math.round(this.c.records));
    this.ring = new Float32Array(W); this.sorted = new Float32Array(W);
    this.rT = new Float64Array(R); this.rMs = new Float32Array(R); this.rMed = new Float32Array(R); this.rCpu = new Float32Array(R);
    this.rGpu = new Float32Array(R); this.rSteps = new Uint8Array(R); this.rCause = new Uint32Array(R); this.rFrom = new Float32Array(R);
    this.rTo = new Float32Array(R); this.rProg = new Uint16Array(R); this.rW = new Uint16Array(R); this.rH = new Uint16Array(R);
    this.rLoaf = new Float32Array(R); this.rLoafTopMs = new Float32Array(R); this.rLoafTop = new Array<string>(R).fill('');
    const L = Math.max(1, Math.round(this.c.loafKeep));
    this.lfStart = new Float64Array(L); this.lfDur = new Float32Array(L); this.lfTopMs = new Float32Array(L);
    this.lfTop = new Array<string>(L).fill('');
  }

  /** Kejadian yang mungkin memperlambat frame (dicatat sebagai sebab bila interval yang memuatnya tersendat). */
  mark(bit: number) { this.pend |= bit; }

  /** Awal tiap frame (GameLoop beginFrame). true = interval frame ini stutter (dicatat). */
  frame(f: HitchFrame): boolean {
    // 1. keadaan yang berubah sejak frame sebelumnya = kerja frame sebelumnya → calon sebab
    const steps = this.prevFixed >= 0 ? Math.max(0, f.fixedIndex - this.prevFixed) : 0;
    this.prevFixed = f.fixedIndex;
    // di < 60 FPS 2 langkah per frame itu normal (41 FPS: 1–2) → hanya lebih dari ceil(median / langkah) yang dianggap mengejar
    // (belum ada median: ≤ 2 dianggap normal, ≥ 30 FPS)
    const usual = this.median > 0 ? Math.max(1, Math.ceil(this.median / STEP_MS - 0.05)) : 2;
    if (steps >= this.c.physicsSteps && steps > usual) this.pend |= HC.physics;
    const prog = this.prevPrograms >= 0 ? Math.max(0, f.programs - this.prevPrograms) : 0;
    this.prevPrograms = f.programs;
    if (prog > 0) this.pend |= HC.shader;
    let from = 0, to = 0;
    if (this.prevScale >= 0 && f.scale !== this.prevScale) {
      this.pend |= HC.scale; from = this.prevScale; to = f.scale;
      this.scaleChanges++; this.wScale++; this.lastFrom = from; this.lastTo = to;
    } else if (this.prevW > 0 && (f.bufW !== this.prevW || f.bufH !== this.prevH)) this.pend |= HC.resize;
    this.prevScale = f.scale; this.prevW = f.bufW; this.prevH = f.bufH;
    if (f.killcam && !this.prevKc) this.pend |= HC.killcam;
    this.prevKc = f.killcam;
    // 2. nilai interval — hanya antar-dua frame main berurutan: interval pertama setelah menu/pause/muat map memuat kerja di luar
    //    main (mulai match, warmup shader) dan median dibangun ulang dari frame main saja (batas FPS / jendela bisa berubah saat pause)
    const live = f.live && f.visible && f.interval > 0 && f.interval <= this.c.maxMs;
    let hit = false;
    if (live && !this.prevLive) { this.rn = 0; this.ri = 0; this.sinceSort = 0; this.median = 0; this.liveStart = f.now; }
    else if (live) { hit = this.judge(f, steps, prog, from, to); this.push(f.interval); }
    this.prevLive = live;
    this.pend = 0;
    return hit;
  }

  private judge(f: HitchFrame, steps: number, prog: number, from: number, to: number): boolean {
    const ms = f.interval, c = this.c;
    this.wFrames++; this.wMs += ms;
    if (ms < f.target + 0.5 * f.refresh) this.wOnTime++;
    this.hist[Math.min(HN, Math.floor(ms / HBIN))]++;
    const cpu = Math.max(0, f.cpuPrev);
    this.wCpu += cpu; this.cpuHist[Math.min(CN, Math.floor(cpu / CBIN))]++;
    if (f.gpuMs >= 0) { this.wGpu += f.gpuMs; this.wGpuN++; this.gpuHist[Math.min(GN, Math.floor(f.gpuMs / GBIN))]++; }
    const m = this.median;
    let lim: number;
    if (this.rn < c.minFrames || m <= 0) lim = Math.max(c.coldMs, c.floorMs);
    else {
      const r = f.refresh > 0 ? Math.min(f.refresh, m) : m;
      lim = Math.max(Math.max(c.factor * m, m + c.vsyncs * r) - c.tol * r, c.floorMs);
    }
    if (!(ms > lim)) return false;
    const causes = this.pend | (cpu >= c.cpuShare * ms ? HC.cpu : HC.outside);
    const i = this.recI, R = this.rT.length;
    this.rT[i] = f.now; this.rMs[i] = ms; this.rMed[i] = m; this.rCpu[i] = cpu; this.rGpu[i] = f.gpuMs;
    this.rSteps[i] = Math.min(255, steps); this.rCause[i] = causes; this.rFrom[i] = from; this.rTo[i] = to;
    this.rProg[i] = Math.min(65535, prog); this.rW[i] = Math.min(65535, f.bufW); this.rH[i] = Math.min(65535, f.bufH);
    this.rLoaf[i] = 0; this.rLoafTopMs[i] = 0; this.rLoafTop[i] = '';
    // frame panjang yang sudah dilaporkan sebelum catatan ini dibuat
    const L = this.lfStart.length;
    for (let k = 0; k < this.lfN; k++) {
      const j = (this.lfI - this.lfN + k + L) % L;
      this.attachLoaf(i, this.lfStart[j], this.lfDur[j], this.lfTopMs[j], this.lfTop[j]);
    }
    this.recI = (i + 1) % R; if (this.recN < R) this.recN++;
    this.total++; this.wStutters++;
    if (ms > this.wWorst) this.wWorst = ms;
    this.wLost += ms - (m > 0 ? m : f.target);
    for (let b = 0; b < NC; b++) if (causes & (1 << b)) this.wCause[b]++;
    const sec = Math.floor(f.now / 1000), k = ((sec % 60) + 60) % 60;
    if (this.secId[k] !== sec) { this.secId[k] = sec; this.secN[k] = 0; }
    if (this.secN[k] < 65535) this.secN[k]++;
    return true;
  }

  private push(ms: number) {
    const W = this.ring.length;
    this.ring[this.ri] = ms; this.ri = (this.ri + 1) % W;
    if (this.rn < W) this.rn++;
    if (this.rn < this.c.minFrames) return;
    if (this.median > 0 && ++this.sinceSort < this.c.every) return;
    this.sinceSort = 0;
    // salin ring ke buffer tetap; slot belum terisi (setelah reset, data [rn, W) basi) = +∞ agar di ujung setelah sort
    const s = this.sorted;
    s.set(this.ring);
    if (this.rn < W) s.fill(Infinity, this.rn);
    s.sort();
    this.median = s[this.rn >> 1];
  }

  /** Jumlah stutter dalam 60 detik terakhir (per detik, bergulir). */
  recent(now: number): number {
    const sec = Math.floor(now / 1000);
    let n = 0;
    for (let k = 0; k < 60; k++) if (this.secId[k] > sec - 60 && this.secId[k] <= sec) n += this.secN[k];
    return n;
  }

  /** Entri PerformanceObserver 'long-animation-frame' (Chrome ≥ 123; dibaca defensif). Hanya untuk frame thread utama > 50 ms →
   *  alokasi (teks skrip) di sini boleh. */
  addLongFrame(entry: unknown) {
    const e = entry as LoafLike | null;
    if (!e || typeof e.startTime !== 'number' || typeof e.duration !== 'number' || !(e.duration > 0)) return;
    const start = e.startTime, dur = e.duration;
    let top = '', topMs = 0;
    const sc = e.scripts;
    if (sc && typeof sc.length === 'number') for (let k = 0; k < sc.length; k++) {
      const s = sc[k], d = s && typeof s.duration === 'number' ? s.duration : 0;
      if (s && d > topMs) { topMs = d; top = scriptLabel(s); }
    }
    const L = this.lfStart.length, j = this.lfI;
    this.lfStart[j] = start; this.lfDur[j] = dur; this.lfTopMs[j] = topMs; this.lfTop[j] = top;
    this.lfI = (j + 1) % L; if (this.lfN < L) this.lfN++;
    // jendela perf: hanya frame yang BERAKHIR saat main & di jendela ini — frame muat map / boot (1.9–3.8 s, laporannya datang setelah
    // match mulai) selesai sebelum frame main pertama; frame main pertama sendiri (mis. 400 ms di match pertama) tetap dihitung, sama
    // dengan catatan stutter-nya (interval berikutnya dinilai)
    if (this.prevLive && start + dur > Math.max(this.liveStart, this.wStart)) { this.wLoaf++; if (dur > this.wLoafMax) this.wLoafMax = dur; }
    // catatan stutter yang sudah dibuat sebelum entri ini datang
    const R = this.rT.length;
    for (let k = 0; k < this.recN; k++) this.attachLoaf((this.recI - this.recN + k + R) % R, start, dur, topMs, top);
  }

  /** Pasangkan frame panjang ke catatan i bila tumpang-tindih > ¼ interval stutter-nya (yang terpanjang menang). */
  private attachLoaf(i: number, start: number, dur: number, topMs: number, top: string) {
    const b = this.rT[i], a = b - this.rMs[i], ov = Math.min(b, start + dur) - Math.max(a, start);
    if (ov > 0.25 * this.rMs[i] && dur > this.rLoaf[i]) { this.rLoaf[i] = dur; this.rLoafTopMs[i] = topMs; this.rLoafTop[i] = top; }
  }

  /** Catatan tersimpan (≤ records). */
  get recordCount() { return this.recN; }

  /** Catatan ke-k dari yang terlama (0). */
  record(k: number): HitchRec {
    const R = this.rT.length, i = (this.recI - this.recN + k + R * 2) % R;
    return { t: this.rT[i], ms: this.rMs[i], median: this.rMed[i], cpu: this.rCpu[i], gpu: this.rGpu[i], steps: this.rSteps[i],
      causes: this.rCause[i], from: this.rFrom[i], to: this.rTo[i], programs: this.rProg[i], w: this.rW[i], h: this.rH[i],
      loafMs: this.rLoaf[i], loafTopMs: this.rLoafTopMs[i], loafTop: this.rLoafTop[i] };
  }

  /** Catatan stutter terakhir sebagai teks (terlama → terbaru). epoch = performance.timeOrigin; now = performance.now() — catatan
   *  > 1 s tanpa frame panjang thread utama (dan API didukung, stutter ≥ loafMs) ditandai "tidak tertahan". */
  lines(epoch: number, now = Infinity): string[] {
    const out: string[] = [];
    for (let k = 0; k < this.recN; k++) {
      const r = this.record(k);
      out.push(hitchLine(r, epoch, this.longFrames && r.ms >= this.c.loafMs && now - r.t > 1000));
    }
    return out;
  }

  /** Ringkasan jendela sejak resetWindow (dipanggil tiap entri perf — alokasi kecil di sini boleh). */
  window(now: number): HitchWindow {
    const n = this.wFrames, p99 = histPct(this.hist, n, 0.99, HBIN);
    return {
      seconds: Math.max(0, (now - this.wStart) / 1000), frames: n, fps: this.wMs > 0 ? (n * 1000) / this.wMs : 0,
      onTimePct: n ? (this.wOnTime / n) * 100 : 0, p50: histPct(this.hist, n, 0.5, HBIN), p99, low1: p99 > 0 ? 1000 / p99 : 0,
      cpuAvg: n ? this.wCpu / n : 0, cpuP90: histPct(this.cpuHist, n, 0.9, CBIN), gpuAvg: this.wGpuN ? this.wGpu / this.wGpuN : -1,
      gpuP90: this.wGpuN ? histPct(this.gpuHist, this.wGpuN, 0.9, GBIN) : -1,
      stutters: this.wStutters, worst: this.wWorst, lostMs: this.wLost, top: topCauses(this.wCause), scaleChanges: this.wScale,
      longFrames: this.longFrames ? this.wLoaf : -1, longMax: this.wLoafMax,
    };
  }

  resetWindow(now: number) {
    this.wStart = now; this.wFrames = 0; this.wMs = 0; this.wOnTime = 0; this.wCpu = 0; this.wGpu = 0; this.wGpuN = 0;
    this.wStutters = 0; this.wWorst = 0; this.wLost = 0; this.wScale = 0; this.wLoaf = 0; this.wLoafMax = 0;
    this.wCause.fill(0); this.hist.fill(0); this.cpuHist.fill(0); this.gpuHist.fill(0);
  }

  /** Pasang pencatat kejadian game (sekali). Kembalian: lepas semua. */
  attach(bus: EventBus): () => void {
    const offs = [
      bus.on('kill', () => this.mark(HC.kill)),
      bus.on('death', () => this.mark(HC.death)),
      bus.on('grenade:explode', () => this.mark(HC.explode)),
      bus.on('bomb', (e) => { if (e.kind === 'detonated') this.mark(HC.explode); }),
      bus.on('flash:explode', () => this.mark(HC.flash)),
      bus.on('spawn', () => this.mark(HC.spawn)),
      bus.on('match:state', () => this.mark(HC.round)),
      bus.on('glass:break', () => this.mark(HC.glass)),
    ];
    return () => { for (const off of offs) off(); };
  }

  /** Tab tersembunyi/terlihat & fokus jendela berubah (window: blur/focus, document: visibilitychange). */
  attachDom(win: EventTarget, doc: EventTarget): () => void {
    const fn = () => this.mark(HC.tab);
    win.addEventListener('blur', fn); win.addEventListener('focus', fn); doc.addEventListener('visibilitychange', fn);
    return () => { win.removeEventListener('blur', fn); win.removeEventListener('focus', fn); doc.removeEventListener('visibilitychange', fn); };
  }
}

/** Nama GPU ringkas untuk overlay F3. "ANGLE (AMD, AMD Radeon(TM) 890M Graphics (0x0000150E) Direct3D11 vs_5_0 ps_5_0, D3D11)" →
 *  "AMD Radeon 890M Graphics · D3D11". Teks lengkap tetap di laporan teknis (info sesi). */
export function shortGpuName(raw: string, max = 48): string {
  let s = (raw ?? '').trim(), api = '';
  if (!s) return '?';
  const ang = /^ANGLE \((.*)\)$/.exec(s);
  if (ang) {
    const parts = ang[1].split(', ');
    if (parts.length >= 3) { s = parts.slice(1, -1).join(', '); api = parts[parts.length - 1]; }
    else s = parts[parts.length - 1];
  }
  const vk = /^Vulkan [\d.]+ \((.*)\)$/.exec(s);
  if (vk) { s = vk[1]; api = 'Vulkan'; }
  if (/Metal Renderer:/.test(s)) { s = s.replace(/^.*Metal Renderer:\s*/, ''); api = 'Metal'; }
  s = s.replace(/\((?:R|TM|tm|r)\)/g, '').replace(/\s*\(0x[0-9a-fA-F]+\)/g, '').replace(/\s+Direct3D\S*(?:\s+[vp]s_\S+)*/g, '')
    .replace(/\/PCIe?\/SSE2/g, '').replace(/\s+/g, ' ').trim();
  api = api.trim();
  if (/^D3D/i.test(api)) api = api.replace(/-.*$/, '');                    // "D3D11-31.0.15.5222" → "D3D11"
  else if (/^OpenGL ES/i.test(api)) api = 'GLES';
  else if (/^OpenGL/i.test(api)) api = 'OpenGL';
  else if (api !== 'Metal' && api !== 'Vulkan') api = '';               // "Unspecified Version", nama driver, …
  const out = api ? `${s || '?'} · ${api}` : s || '?';
  return out.length > max ? out.slice(0, max - 1) + '…' : out;
}

/** Keadaan timer GPU untuk laporan: 'n/a' ekstensi tidak ada · 'off' tidak diukur · 'stale' aktif tapi tanpa sampel · 'ok'. */
export type GpuState = 'n/a' | 'off' | 'stale' | 'ok';

/** Bahan satu entri 'perf' kotak hitam. */
export interface PerfSnap {
  win: HitchWindow;
  refreshHz: number;
  /** Batas FPS: 1 ikut layar, 2 = ½, 3 = ⅓. */
  capDiv: number;
  gpu: GpuState;
  /** p90 waktu GPU (ms) jendela yang SAMA dengan rata-rata (HitchWindow.gpuP90 — dulu 120 sampel terakhir GpuTimer: "GPU 5.7 ms
   *  (p90 5.3)"); < 0 = tidak ada. */
  gpuP90: number;
  preset: string;
  /** Drawing buffer (piksel internal) & pixel ratio renderer; dpr & ukuran jendela CSS. */
  bufW: number;
  bufH: number;
  pixelRatio: number;
  dpr: number;
  cssW: number;
  cssH: number;
  /** Skala resolusi otomatis (resolusi dinamis) atau tetap (setelan). */
  auto: boolean;
  scale: number;
  lastFrom: number;
  lastTo: number;
  /** Memori JS (MB); < 0 = tidak tersedia. */
  memMB: number;
  geometries: number;
  textures: number;
  /** Teman tersambung (host); < 0 = bukan host. */
  friends: number;
  /** Jendela terakhir yang belum genap 60 s (match selesai). */
  final: boolean;
  /** Hasil query timer GPU sepanjang sesi: valid / dibuang karena disjoint / dibuang karena tidak kunjung tersedia (GpuTimer;
   *  < 0 / tidak ada = tidak diketahui). */
  gpuValid?: number;
  gpuDisjoint?: number;
  gpuLost?: number;
  /** Berapa kali taksiran refresh layar berubah (FramePacing; < 0 / tidak ada = tidak diketahui). */
  refreshChanges?: number;
  /** Lantai laju (ms, FramePacing.floorMs): laju yang tidak membaik walau resolusi minimum (throttle browser/OS); 0 = tidak ada. */
  floorMs?: number;
  /** Sebab perubahan skala terakhir dari resolusi dinamis (DynamicResolution.lastChange.why: late / gpu / up / probe). */
  lastWhy?: string;
  /** Jalur optimasi grafis aktif (Engine.optState; kosong / tidak ada = tidak ditampilkan). */
  opt?: string;
  /** Target resolusi otomatis (ms, FramePacing.dynTargetMs) bila berbeda dari target tampilan (layar ≥ highRefresh.minHz: ½ refresh);
   *  0 / tidak ada = sama dengan target tampilan atau skala tetap. */
  resTargetMs?: number;
}

/** Sebab perubahan skala resolusi dinamis → teks laporan. */
const WHY_TEXT: Record<string, string> = { late: 'frame telat', gpu: 'GPU penuh', up: 'naik, prediksi GPU muat', probe: 'coba naik' };

const capText = (div: number, hz: number) => (div <= 1 ? 'ikut layar' : `${div === 2 ? '½' : '⅓'} layar (${Math.round(hz / div)})`);

/** Satu entri 'perf' kotak hitam (±350–450 karakter, ≤ BlackBox MSG_MAX). */
export function perfLine(p: PerfSnap): string {
  const w = p.win, valid = p.gpuValid ?? -1, disj = p.gpuDisjoint ?? -1, rc = p.refreshChanges ?? -1, floor = p.floorMs ?? 0;
  const lost = p.gpuLost ?? -1;
  const counts = valid >= 0 && disj >= 0 ? `: ${valid} valid / ${disj} disjoint${lost > 0 ? ` / ${lost} hilang` : ''}` : '';
  const gpu = p.gpu === 'n/a' ? 'GPU n/a (timer tidak didukung)' : p.gpu === 'off' ? 'GPU tidak diukur'
    : p.gpu === 'stale' || w.gpuAvg < 0 ? `GPU tanpa sampel (timer macet${counts})`
    : `GPU ${f1(w.gpuAvg)} ms${p.gpuP90 >= 0 ? ` (p90 ${f1(p.gpuP90)})` : ''}`;
  // hasOwnProperty, bukan Object.hasOwn (ES2022: Safari < 15.4 / Chrome < 93 → TypeError yang menghentikan loop game)
  const why = !p.lastWhy ? '' : Object.prototype.hasOwnProperty.call(WHY_TEXT, p.lastWhy) ? WHY_TEXT[p.lastWhy]
    : p.lastWhy.replace(/[^a-z]/g, '').slice(0, 12);
  const rt = p.resTargetMs ?? 0;
  const sc = `skala ${p.auto ? 'otomatis' : 'tetap'} ×${fs(p.scale)} (${w.scaleChanges} ubah`
    + `${w.scaleChanges ? `, terakhir ${fs(p.lastFrom)}→${fs(p.lastTo)}${why ? ` ${why}` : ''}` : ''})`
    + (p.auto && rt > 0 ? `, target ${Math.round(1000 / rt)} FPS` : '');
  const st = `stutter ${w.stutters}${w.stutters ? `: ${w.top} (terburuk ${Math.round(w.worst)} ms, hilang ${Math.round(w.lostMs)} ms)` : ''}`;
  return [
    `${w.frames ? Math.round(w.fps) : '—'} fps`, `layar ${Math.round(p.refreshHz)} Hz${rc > 0 ? ` (taksiran berubah ${rc}×)` : ''}`,
    `tepat waktu ${Math.round(w.onTimePct)}%`, `1% low ${Math.round(w.low1)}`, `frame p50 ${f1(w.p50)} / p99 ${f1(w.p99)} ms`, gpu,
    `CPU ${f1(w.cpuAvg)} ms (p90 ${f1(w.cpuP90)})`,
    `${p.preset} ${p.bufW}×${p.bufH} @${p.pixelRatio.toFixed(2)} (dpr ${+p.dpr.toFixed(2)}, jendela ${p.cssW}×${p.cssH})`, sc,
    `batas FPS ${capText(p.capDiv, p.refreshHz)}${floor > 0 ? `, lantai ${Math.round(1000 / floor)}` : ''}`, st,
    ...(w.longFrames >= 0 ? [`thread utama > 50 ms ${w.longFrames}×${w.longFrames ? ` (maks ${Math.round(w.longMax)} ms)` : ''}`] : []),
    `memori JS ${p.memMB >= 0 ? Math.round(p.memMB) + ' MB' : '?'}`, `geometri ${p.geometries}`, `tekstur ${p.textures}`,
    ...(p.opt ? [`optimasi ${p.opt}`] : []),
    ...(p.friends >= 0 ? [`teman ${p.friends}`] : []), ...(p.final ? [`akhir match (${Math.round(w.seconds)} s)`] : []),
  ].join(' · ');
}
