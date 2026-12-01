// src/core/GpuTimer.ts — waktu GPU per frame (EXT_disjoint_timer_query_webgl2). Waktu JS saja tidak cukup: perintah WebGL
// dikerjakan GPU secara asinkron, jadi frame bisa telat vsync karena GPU walau CPU cuma 4 ms (terukur: HIGH 11 ms GPU di
// layar 90 Hz = batas 11.1 ms). Hasil query baru tersedia 1–3 frame kemudian; dibaca tanpa menunggu (non-blocking).
// Tidak tersedia di semua browser → available = false dan pemanggil memakai cara lain.
// Ekstensi bisa ADA tetapi tidak berguna (laporan teman pengguna 2026-12-01, RTX 4060 + Radeon 890M, Chrome ANGLE D3D11: overlay
// "GPU …" terus = tidak pernah ada sampel valid; hasil 'disjoint' / tidak pernah tersedia) → `stale` setelah XCFG.pacing.gpuStaleMs
// tanpa sampel valid, dan resolusi dinamis hanya memakai sampel valid BARU (recentCount / recentPercentile).
// Antrean hasil dikuras SETIAP frame (end(), juga saat tidak ada query baru): dulu hanya setelah query baru, sedangkan query baru
// ditolak bila antrean penuh (7) → satu lonjakan GPU ≥ 7 frame (muat shader / buat ulang render target / driver) membuat timer mati
// sepanjang sesi ("GPU …" terus). Query tertua yang tidak kunjung tersedia XCFG.pacing.gpuQueryWait frame dibuang (lostCount).
import { XCFG } from '../config/extraConfig';

interface TimerExt { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number }

const RING = 120;

export class GpuTimer {
  private ext: TimerExt | null;
  private readonly pending: WebGLQuery[] = [];
  private readonly free: WebGLQuery[] = [];
  private active: WebGLQuery | null = null;
  private readonly ring = new Float32Array(RING);
  /** Waktu (ms, jam `clock`) tiap sampel di ring diterima. */
  private readonly when = new Float64Array(RING);
  private readonly tmp = new Float32Array(RING);
  private n = 0;
  private i = 0;
  /** Pemakai yang sedang membutuhkan pengukuran (overlay F3, resolusi dinamis). Kosong = tidak ada query sama sekali. */
  private readonly users = new Set<string>();
  /** Sejak kapan pengukuran aktif (pemakai pertama / konteks pulih) — dasar penilaian `stale`. */
  private activeSince = 0;
  get enabled() { return this.users.size > 0; }
  need(user: string, on: boolean) {
    const was = this.users.size > 0;
    if (on) this.users.add(user); else this.users.delete(user);
    if (!was && this.users.size > 0) this.activeSince = this.clock();
  }
  /** Rata-rata bergerak waktu GPU (ms). */
  avgMs = 0;
  /** Waktu (ms, jam `clock`) sampel valid terakhir; −∞ = belum pernah. */
  lastValidAt = -Infinity;
  /** Diagnosa sepanjang sesi: hasil query yang diterima / dibuang karena disjoint / dibuang karena tidak kunjung tersedia. */
  validCount = 0;
  disjointCount = 0;
  lostCount = 0;
  /** Putaran poll berturut-turut query tertua belum tersedia. */
  private headWait = 0;

  /** clock: jam ms (bawaan performance.now; uji memakai jam tiruan). */
  constructor(private gl: WebGL2RenderingContext, private readonly clock: () => number = () => performance.now()) {
    this.ext = gl.getExtension('EXT_disjoint_timer_query_webgl2') as TimerExt | null;
  }

  /** Konteks WebGL pulih: query lama sudah tidak berlaku & ekstensi harus diminta ulang. */
  restore(gl: WebGL2RenderingContext) {
    this.gl = gl;
    this.ext = gl.getExtension('EXT_disjoint_timer_query_webgl2') as TimerExt | null;
    this.pending.length = 0; this.free.length = 0; this.active = null; this.headWait = 0;
    this.activeSince = this.clock();
    this.reset();
  }

  get available() { return this.ext !== null; }
  /** Jumlah sampel valid di jendela. */
  get count() { return this.n; }

  /** Ekstensi ada & sedang dipakai, tetapi tidak ada sampel valid selama > XCFG.pacing.gpuStaleMs (selalu disjoint / hasil tidak
   *  pernah tersedia). Overlay menulis "GPU n/a"; resolusi dinamis memperlakukannya seperti tanpa timer. */
  get stale(): boolean {
    if (!this.ext || !this.enabled) return false;
    return this.clock() - Math.max(this.lastValidAt, this.activeSince) > XCFG.pacing.gpuStaleMs;
  }

  begin() {
    if (!this.enabled || !this.ext || this.active) return;
    if (this.pending.length > 6) return;                  // GPU sangat tertinggal: jangan menumpuk query
    const q = this.free.pop() ?? this.gl.createQuery();
    if (!q) return;
    this.gl.beginQuery(this.ext.TIME_ELAPSED_EXT, q);
    this.active = q;
  }

  /** Akhir frame (dipanggil tiap frame render): tutup query frame ini (bila ada) lalu kuras hasil yang sudah tersedia — juga tanpa
   *  query baru (antrean penuh / tidak dipakai lagi), agar antrean tidak macet selamanya. */
  end() {
    if (!this.ext) return;
    if (this.active) {
      this.gl.endQuery(this.ext.TIME_ELAPSED_EXT);
      this.pending.push(this.active);
      this.active = null;
    }
    if (this.pending.length) this.poll();
  }

  /** Persentil-p (0..1) waktu GPU jendela terakhir (ms). */
  percentile(p: number): number {
    if (!this.n) return 0;
    const t = this.tmp;
    t.set(this.ring); t.fill(Infinity, this.n); t.sort();      // tanpa subarray (alokasi) — sisa ring diisi +∞
    return t[Math.min(this.n - 1, Math.floor(this.n * p))];
  }

  /** Jumlah sampel valid yang diterima dalam `ms` terakhir. */
  recentCount(ms: number): number {
    const lim = this.clock() - ms;
    let c = 0;
    for (let k = 0; k < this.n; k++) if (this.when[k] >= lim) c++;
    return c;
  }

  /** Persentil-p (0..1) sampel valid yang diterima dalam `ms` terakhir (0 bila tidak ada). */
  recentPercentile(p: number, ms: number): number {
    const lim = this.clock() - ms, t = this.tmp;
    let c = 0;
    for (let k = 0; k < this.n; k++) if (this.when[k] >= lim) t[c++] = this.ring[k];
    if (!c) return 0;
    t.fill(Infinity, c); t.sort();
    return t[Math.min(c - 1, Math.floor(c * p))];
  }

  reset() { this.n = 0; this.i = 0; this.avgMs = 0; }

  private poll() {
    const gl = this.gl, ext = this.ext!;
    let disjoint: boolean | null = null;
    while (this.pending.length) {
      const q = this.pending[0];
      if (!gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) {
        // hasil tertua tidak kunjung tersedia (driver): dibuang, query di belakangnya tetap dibaca (dulu menahan antrean selamanya)
        if (++this.headWait <= XCFG.pacing.gpuQueryWait) break;
        this.pending.shift(); gl.deleteQuery(q); this.lostCount++; this.headWait = 0;
        continue;
      }
      this.headWait = 0;
      this.pending.shift();
      // disjoint = jam GPU tidak bisa dipercaya (ganti daya/clock) → buang sampel. Bendera direset saat dibaca → dibaca SEKALI per
      // putaran dan berlaku untuk semua hasil yang tersedia sekarang (dulu dibaca per hasil: hanya hasil pertama yang dibuang)
      if (disjoint === null) disjoint = !!gl.getParameter(ext.GPU_DISJOINT_EXT);
      if (disjoint) this.disjointCount++;
      else {
        const ms = (gl.getQueryParameter(q, gl.QUERY_RESULT) as number) / 1e6, now = this.clock();
        this.ring[this.i] = ms; this.when[this.i] = now; this.i = (this.i + 1) % RING;
        if (this.n < RING) this.n++;
        this.avgMs = this.n === 1 ? ms : this.avgMs + (ms - this.avgMs) * 0.1;
        this.lastValidAt = now; this.validCount++;
      }
      this.free.push(q);
    }
  }
}
