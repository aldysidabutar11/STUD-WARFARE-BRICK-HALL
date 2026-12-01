// src/core/FramePacing.ts — ukuran KEHALUSAN frame, bukan cuma FPS rata-rata (laporan pengguna: "FPS 60–80 tapi tidak terasa
// 60–80"). Browser hanya menampilkan frame tepat di vsync: di layar 90 Hz frame yang lewat 11.1 ms tampil 22.2 ms (2 vsync).
// FPS 70 di layar 90 Hz = ±30% frame tampil dua kali lebih lama, berselang-seling acak (judder) → terasa lebih patah daripada
// 60 FPS stabil. Refresh layar ditaksir dari SETIAP callback requestAnimationFrame (tick, termasuk yang dilewati batas FPS);
// statistik frame dari frame yang benar-benar dijalankan. Target = refresh × batas FPS (div), tidak kurang dari lantai laju.
//
// Taksiran refresh LENGKET (laporan teman pengguna 2026-12-01: Radeon 890M ULTRA di layar 165 Hz → overlay "layar 41 Hz", frame
// 24 ms dianggap tepat waktu, resolusi dinamis tidak turun). Timestamp rAF Chrome = waktu vsync; saat GPU kalah cepat dari layar
// Chrome menunda rAF sampai frame sebelumnya selesai → interval = k × vsync dengan k ≥ 2 (890M: 3, 4, 5 → 18.2 / 24.2 / 30.3 ms) dan
// persentil 10 tick lama membaca kelipatan itu sebagai refresh. Kini:
//  • kadens lebih CEPAT dari taksiran → langsung dipakai (60 → 165 Hz, awal sesi);
//  • basis = kadens cepat ÷ m terbesar yang membuat ≥ 90% tick kelipatan bulatnya (18.2 / 24.2 / 30.3 → 6.06 ms = 165 Hz), dinilai
//    pada tick yang sama untuk semua m dan (m ≥ 2) hanya bila menjelaskan tick yang bukan kelipatan kadens cepat — burst tick rAF
//    dibatasi (±100 ms, jendela tertutup) tidak bisa membuat taksiran 2× terlalu cepat (330 Hz di layar 165 Hz) yang tak pulih;
//  • basis m ≥ 2 = TERSIRAT (tidak ada tick sebesar itu): bila lebih cepat dari taksiran, hanya dipakai saat taksiran belum pernah
//    diisi dari tick atau taksiran tidak teramati lagi dan kadens cepat tidak lebih cepat darinya (GPU-bound sejak awal sesi). Dua kadens
//    nyata berasio (k+1):k — layar berganti 90 ↔ 60 / 120 ↔ 90 / 144 ↔ 96 Hz (HP Android, refresh adaptif Windows), menu 165 Hz lalu
//    VRR 110 / 66 FPS — dulu dijelaskan basis F ÷ k → "layar 180–360 Hz" yang tak pulih (review 2026-12-02); kini kadens yang
//    teramati: lebih cepat → dipakai, sama → tetap, lebih lambat → lewat bukti di bawah;
//  • lebih LAMBAT hanya dengan bukti kuat yang bertahan beberapa detik: tick bukan kelipatan refresh lama (layar diganti 165 → 60),
//    atau beban CPU + GPU (timer GPU valid, diisi resolusi dinamis lewat gpuHint) jauh di bawah interval (layar / throttle memang lambat).
//    Tick yang semuanya kelipatan refresh lama (GPU-bound) atau tak terkuantisasi (VRR yang dibatasi GPU) tidak mengubah taksiran.
// Lantai laju (floorMs, diisi resolusi dinamis): laju yang tidak membaik walau resolusi sudah minimum (throttle 30 Hz Hemat Energi
// Chrome / Mode Daya Rendah iPhone, layar 120 → 60 Hz tanpa timer GPU, beban CPU) → target tidak lebih pendek dari itu; refreshMs tetap
// layar. Dilepas saat frame kembali tepat waktu terhadap target tanpa lantai ±1 s (XCFG.pacing.floor.clearS).
//
// DUA target (keputusan pengguna 2026-12-01 "usahakan resolusi jangan turun"; XCFG.pacing.highRefresh):
//  • targetMs (TAMPILAN) = refresh × batas FPS (≥ lantai) → statistik "tepat waktu" / lateFrac / grafik F3, jujur soal ritme frame;
//  • dynTargetMs (RESOLUSI OTOMATIS) = sama, kecuali di PANEL ≥ highRefresh.minHz: ≥ panel × max(batas FPS, highRefresh.div) — layar
//    165 Hz G-Sync mengejar 82.5 FPS, bukan 165 (VRR tidak terdeteksi browser). Semua keputusan resolusi dinamis memakai target ini
//    (lateFracFor, GPU sibuk/penuh, anggaran naik, lantai laju). Panel (panelMs) = refresh tercepat yang teramati; lebih lambat hanya
//    dengan bukti terkuantisasi — taksiran yang mengikuti laju GPU VRR stabil (jalur 'single') tidak menggeser target ini.
import { XCFG } from '../config/extraConfig';

const N = 240;
const RF = XCFG.pacing.refresh, HR = XCFG.pacing.highRefresh, FL = XCFG.pacing.floor;

/** Urutkan naik n sampel pertama a (sisanya diisi +∞) — tanpa membuat array / subarray baru (dipanggil di loop frame). */
function sortHead(a: Float32Array, n: number) { a.fill(Infinity, n); a.sort(); }

class Ring {
  readonly buf = new Float32Array(N);
  private readonly tmp = new Float32Array(N);
  n = 0;
  private i = 0;
  push(v: number) { this.buf[this.i] = v; this.i = (this.i + 1) % N; if (this.n < N) this.n++; }
  /** Sampel ke-k dari yang terlama (0) ke terbaru (n − 1). */
  at(k: number) { return this.buf[(this.i - this.n + k + N * 2) % N]; }
  /** Persentil-p (0..1) dari m sampel TERBARU (m = semua bila tidak diberikan); 0 bila kosong. */
  percentile(p: number, m = this.n): number {
    m = Math.min(m, this.n);
    if (!m) return 0;
    for (let k = 0; k < m; k++) this.tmp[k] = this.at(this.n - m + k);
    sortHead(this.tmp, m);
    return this.tmp[Math.min(m - 1, Math.floor(m * p))];
  }
  reset() { this.n = 0; this.i = 0; }
}

/** Hasil sampingan cadenceConsistency() / restConsistency(): jumlah tick yang dinilai, pecahan di kelipatan ≥ 2, jumlah tick sisa
 *  (tanpa alokasi objek). */
let infOut = 0, multiOut = 0, restOut = 0;

/** Toleransi "kelipatan bulat" basis b (ms). */
const tolOf = (b: number) => Math.min(b * 0.2, Math.max(RF.tolMin, b * RF.tolFrac));

/** v (ms) berjarak ≤ toleransi dari kelipatan bulat ≥ 1 basis b (toleransi tol)? */
const onMultiple = (v: number, b: number, tol: number) => { const k = Math.round(v / b); return k >= 1 && Math.abs(v - k * b) <= tol; };

/** Pecahan tick s[from..n) (terurut naik) yang berjarak ≤ toleransi dari kelipatan bulat b. Hanya tick ≤ lim yang dinilai (bawaan
 *  kMax × b; infOut = jumlahnya); multiOut = pecahan tick yang dinilai di kelipatan ≥ 2. */
export function cadenceConsistency(s: Float32Array, from: number, n: number, b: number, lim = b * RF.kMax + tolOf(b)): number {
  const tol = tolOf(b);
  let inf = 0, ok = 0, multi = 0;
  for (let i = from; i < n; i++) {
    const v = s[i];
    if (v > lim) break;
    inf++;
    const k = Math.round(v / b);
    if (k >= 1 && Math.abs(v - k * b) <= tol) { ok++; if (k >= 2) multi++; }
  }
  infOut = inf;
  multiOut = inf ? multi / inf : 0;
  return inf ? ok / inf : 0;
}

/** Di antara tick s[from..n) ≤ lim yang BUKAN kelipatan bulat a ("sisa", restOut = jumlahnya): pecahan yang kelipatan bulat c.
 *  Basis c = a ÷ k (k ≥ 2) menjelaskan semua kelipatan a dengan sendirinya — ia baru berarti bila juga menjelaskan sisanya. */
export function restConsistency(s: Float32Array, from: number, n: number, a: number, c: number, lim: number): number {
  const ta = tolOf(a), tc = tolOf(c);
  let rest = 0, ok = 0;
  for (let i = from; i < n; i++) {
    const v = s[i];
    if (v > lim) break;
    if (onMultiple(v, a, ta)) continue;
    rest++;
    if (onMultiple(v, c, tc)) ok++;
  }
  restOut = rest;
  return rest ? ok / rest : 0;
}

export class FramePacing {
  private readonly frames = new Ring();
  private readonly ticks = new Ring();
  private readonly cpuMs = new Ring();
  /** Jendela analisis refresh: tick terbaru, terurut naik (dipakai ulang). */
  private readonly win = new Float32Array(N);
  private sinceEstimate = 0;
  private msSinceEstimate = 0;
  /** Kandidat refresh lebih lambat yang buktinya sedang dikumpulkan (0 = tidak ada) & lama bukti (ms). */
  private slowCand = 0;
  private slowProof = 0;
  /** Frame sejak lantai laju dipasang (pelepasan hanya menilai frame SETELAH lantai, bukan sisa jendela sebelumnya; ≤ N). */
  private framesSinceFloor = 0;
  /** Frame sejak beban terakhir berganti (markLoad; ≤ N). */
  private sinceMark = N;
  /** Taksiran sudah pernah diisi dari tick (nilai awal 60 Hz bukan pengamatan) — lihat basis tersirat di estimateRefresh. */
  private seen = false;
  /** Taksiran interval vsync layar (ms). Default 60 Hz sampai cukup sampel. */
  refreshMs = 1000 / 60;
  /** Panel tersimpan (ms; 0 = belum ada) — lihat panelMs. */
  private panelV = 0;
  /** Nilai panel saat terakhir ditetapkan (bukan penghalusan): penghalusan ±eps di sekitarnya diikuti persis (panel = taksiran di layar
   *  biasa), penghalusan yang terus bergeser lebih jauh (laju GPU VRR yang berubah pelan) tidak. */
  private panelRef = 0;
  /** Batas FPS: 1 = ikut layar, 2 = ½ refresh, 3 = ⅓ refresh. */
  div = 1;
  /** p90 waktu GPU (ms) dari timer GPU yang VALID, NaN = tidak diketahui — diisi resolusi dinamis tiap frame; bukti "beban ringan". */
  gpuHint = NaN;
  /** Lantai laju (ms, 0 = tidak ada): interval frame yang tidak bisa dipercepat dengan menurunkan resolusi (lihat setFloor). */
  floorMs = 0;
  /** Jumlah perubahan taksiran refresh (bukan penghalusan ±2%) — diagnosa. */
  refreshChanges = 0;

  /** Interval frame yang dituju TAMPILAN (ms): refresh × batas FPS, tidak kurang dari lantai laju. Statistik tepat waktu / telat. */
  get targetMs() { return Math.max(this.refreshMs * this.div, this.floorMs); }

  /** Interval vsync PANEL (ms) untuk aturan layar refresh tinggi: refresh TERCEPAT yang teramati, lebih lambat hanya dengan bukti
   *  terkuantisasi (tick di beberapa kelipatan basis, atau beban ringan dari timer GPU yang valid); tidak lebih lambat dari taksiran,
   *  = taksiran sebelum ada. Di layar VRR / G-Sync taksiran refresh bisa mengikuti laju GPU yang stabil (jalur 'single', tak bisa
   *  dibedakan dari layar yang memang diganti) — target resolusi tetap dari panel. */
  get panelMs() { return this.panelV > 0 ? Math.min(this.panelV, this.refreshMs) : this.refreshMs; }

  /** Panel lebih cepat dari taksiran (> eps) — overlay F3 menampilkannya ("layar 110 Hz (panel 165)"). */
  get panelDiffers() { return this.panelMs < this.refreshMs * (1 - RF.eps); }

  /** Pembagi refresh PANEL untuk target RESOLUSI OTOMATIS: panel ≥ highRefresh.minHz → max(batas FPS, highRefresh.div), selain itu
   *  batas FPS. */
  get dynDiv() { return 1000 / this.panelMs >= HR.minHz ? Math.max(this.div, HR.div) : this.div; }

  /** Target resolusi otomatis TANPA lantai laju (ms): max(panel × dynDiv, refresh × batas FPS). = refresh × batas FPS di layar
   *  < highRefresh.minHz; panel 165 Hz → 12.12 ms walau taksiran mengikuti laju GPU VRR (110 → 12.12, bukan 9.09; 120 → bukan 16.7). */
  get dynBaseMs() { return Math.max(this.panelMs * this.dynDiv, this.refreshMs * this.div); }

  /** Interval frame yang dikejar RESOLUSI OTOMATIS (ms): dynBaseMs, tidak kurang dari lantai laju. = targetMs di layar
   *  < highRefresh.minHz; di layar refresh tinggi lebih panjang (165 Hz → 12.12 ms) kecuali batas FPS pemain sudah ½ / ⅓. */
  get dynTargetMs() { return Math.max(this.dynBaseMs, this.floorMs); }

  /** Target resolusi otomatis berbeda (lebih panjang) dari target tampilan — overlay F3 / kotak hitam menampilkannya. */
  get dynTargetDiffers() { return this.dynTargetMs > this.targetMs * (1 + RF.eps); }

  /** Interval antar-callback requestAnimationFrame (ms) — untuk menaksir refresh. */
  tick(ms: number) {
    if (!(ms > 0) || ms > 1000) return;              // abaikan jeda tab tersembunyi / sampel rusak
    this.ticks.push(ms);
    this.msSinceEstimate += ms;
    if (++this.sinceEstimate >= RF.every && this.ticks.n >= RF.minTicks) { this.sinceEstimate = 0; this.estimateRefresh(); }
  }

  /** Interval antar-frame yang dijalankan (ms). Tanpa tick terpisah (uji), sampel ini juga dipakai menaksir refresh. */
  push(ms: number, alsoTick = false) {
    if (!(ms > 0) || ms > 1000) return;
    this.frames.push(ms);
    if (this.framesSinceFloor < N) this.framesSinceFloor++;
    if (this.sinceMark < N) this.sinceMark++;
    if (alsoTick) this.tick(ms);
  }

  /** Beban berganti (match mulai): statistik frame keputusan resolusi (recentFramePct) hanya menilai frame sesudah ini. */
  markLoad() { this.sinceMark = 0; }

  /** Frame sejak markLoad() (≤ kapasitas jendela; belum pernah ditandai = penuh). */
  get framesSinceMark() { return Math.min(this.sinceMark, this.frames.n); }

  /** Persentil-p (0..1) dari m frame TERBARU (ms; 0 bila kosong). */
  recentFramePct(p: number, m: number): number { return this.frames.percentile(p, m); }

  /** Waktu CPU satu frame (ms): logika + fisika + submit render (resolusi dinamis memperhitungkannya). */
  cpu(ms: number) { if (ms >= 0 && ms < 1000) this.cpuMs.push(ms); }
  get cpuCount() { return this.cpuMs.n; }
  cpuPercentile(p: number): number { return this.cpuMs.percentile(p); }

  /** Persentil-p (0..1) interval frame jendela terakhir. */
  percentile(p: number): number { return this.frames.percentile(p); }

  /** Median interval dari m frame TERBARU (ms; 0 bila kosong). */
  recentFrameMs(m: number): number { return this.frames.percentile(0.5, m); }

  /** Lantai laju dari resolusi dinamis (ms, 0 = lepas). Hanya bermakna bila lebih panjang dari target resolusi tanpa lantai
   *  (dynBaseMs; = refresh × batas FPS di layar < highRefresh.minHz): lantai yang lebih pendek tidak mengubah keputusan
   *  resolusi dan hanya akan menggeser target tampilan (statistik tepat waktu tidak lagi jujur terhadap layar). */
  setFloor(ms: number) { this.floorMs = ms > this.dynBaseMs * (1 + RF.eps) ? ms : 0; this.framesSinceFloor = 0; }

  /** Lepas lantai laju bila ±clearS detik frame SETELAH lantai dipasang tepat waktu (≤ lateGood telat) terhadap target tanpa lantai:
   *  throttle berakhir / beban CPU hilang. Frame yang masih berselang-seling telat (beban CPU 2–3 vsync) mempertahankannya. */
  private checkFloorClear() {
    const base = this.dynBaseMs, k = Math.min(N, Math.max(FL.minFrames, Math.round((FL.clearS * 1000) / base)));
    if (this.framesSinceFloor >= k && this.lateFracFor(base, k) <= XCFG.pacing.lateGood) this.floorMs = 0;
  }

  /** Taksir ulang refresh dari tick terbaru (dipanggil tiap `every` tick) dan kembalikan hasilnya. Lengket: lihat kepala file. */
  estimateRefresh(): number {
    const elapsed = this.msSinceEstimate;
    this.msSinceEstimate = 0;
    if (this.floorMs > 0) this.checkFloorClear();
    const T = this.ticks, n = Math.min(T.n, RF.window), s = this.win;
    for (let k = 0; k < n; k++) s[k] = T.at(T.n - n + k);
    sortHead(s, n);
    let from = 0;
    while (from < n && s[from] < RF.minMs) from++;   // > 400 Hz: timestamp rusak, bukan layar
    const m = n - from;
    if (m < 8) return this.refreshMs;
    // 1. kadens cepat F: median cluster di sekitar persentil 10
    const p10 = s[from + Math.floor(m * RF.fastPct)], w = Math.max(RF.tolMin * 2, p10 * RF.clusterFrac);
    let a = from;
    while (a < n && s[a] < p10 - w) a++;
    let b = a;
    while (b < n && s[b] <= p10 + w) b++;
    const F = s[(a + b - 1) >> 1];
    // 2. basis: F ÷ k terbesar yang membuat tick kelipatan bulatnya. Semua k dinilai pada himpunan tick YANG SAMA (≤ kMax × F): dulu
    //    batasnya ikut kandidat → F ÷ 2 tidak menilai tick lambat yang bukan kelipatan (≥ 16 tick rAF dibatasi ±100 ms saat jendela
    //    tertutup) → "lolos" → 330 Hz di layar 165 Hz SELAMANYA (tick 6.06 ms = kelipatan bulat taksiran salah, tidak ada bukti
    //    "lebih lambat"). k ≥ 2 juga wajib menjelaskan tick yang TIDAK dijelaskan F (kelipatan F otomatis kelipatannya; sisa yang acak
    //    kebetulan kena ±20%), dengan sisa minimal 8 tick.
    //    Basis k ≥ 2 = TERSIRAT: yang lebih cepat dari taksiran hanya dinilai bila taksiran belum pernah diisi dari tick, atau tidak
    //    teramati lagi (< seenMin tick) dan F tidak lebih cepat darinya. Taksiran yang masih teramati + kadens lain berasio (k+1):k =
    //    dua kadens NYATA (layar berganti 90 → 60 Hz, menu 165 Hz → VRR 110 FPS), bukan layar 180 / 330 Hz yang GPU-bound.
    const cur = this.refreshMs, ct = tolOf(cur);
    let seenCur = 0;
    for (let i = from; i < n && s[i] <= cur + ct; i++) if (s[i] >= cur - ct) seenCur++;
    const inferFaster = !this.seen || (seenCur < RF.seenMin && F >= cur * (1 - RF.eps));
    const minInf = Math.max(8, m * RF.minInf), lim = F * RF.kMax + tolOf(F);
    let base = NaN, baseC = 0, single = false;
    for (let k = 1; k <= RF.mMax; k++) {
      const c = F / k;
      if (c < RF.minMs || (k > 1 && !inferFaster && c < cur * (1 - RF.eps))) break;
      const cc = cadenceConsistency(s, from, n, c, lim);
      if (cc < RF.consistent || infOut < minInf) continue;
      const sg = k === 1 && multiOut < 0.05;
      if (k > 1 && (restConsistency(s, from, n, F, c, lim) < RF.rest || restOut < 8)) continue;
      base = c; baseC = cc; single = sg; break;
    }
    // 3. keputusan
    const cand = base === base ? base : F;
    if (cand < cur * (1 - RF.eps)) this.adopt(cand, false);                         // lebih cepat terlihat: langsung
    else if (cand <= cur * (1 + RF.eps)) {                                         // penghalusan (jitter / 59.94 Hz)
      this.refreshMs = cand; this.slowCand = 0; this.seen = true;
      // tick di beberapa kelipatan basis ini (terkuantisasi, bukan satu nilai) = layar memang serefresh ini → panel ikut, juga bila
      // lebih lambat (layar diganti 165 → 144 Hz dengan beban ringan: dulu lewat jalur 'single' yang tidak menggeser panel)
      if ((base === base && !single) || !(this.panelV > 0) || cand < this.panelV) this.setPanel(cand);
      else if (Math.abs(cand - this.panelRef) <= this.panelRef * RF.eps) this.panelV = cand;   // jitter di sekitar panel
      // selain itu: lebih lambat dari panel tanpa bukti terkuantisasi (laju GPU VRR yang berubah pelan) → panel tetap
    }
    else if (base === base) this.slowerEvidence(base, baseC, single, s, from, n, minInf, elapsed);
    else this.slowCand = 0;   // lebih lambat & tak terkuantisasi (VRR / laju GPU): tetap
    return this.refreshMs;
  }

  /** Basis lebih lambat dari refresh sekarang: kumpulkan bukti (beban ringan, atau tick bukan kelipatan refresh lama). */
  private slowerEvidence(base: number, baseC: number, single: boolean, s: Float32Array, from: number, n: number,
    minInf: number, elapsed: number) {
    const cur = this.refreshMs, gpu = this.gpuHint;
    let cand = 0, hold = 0, sure = false;
    if (gpu === gpu && this.cpuPercentile(0.9) + gpu <= RF.lightFrac * base) { cand = base; hold = RF.holdLight; sure = true; }
    else {
      const cR = cadenceConsistency(s, from, n, cur);
      const judged = infOut >= minInf;
      const gpuBound = single && gpu === gpu && gpu > RF.gpuHeavyFrac * base;   // satu nilai ≈ waktu GPU: laju GPU di layar VRR?
      if (judged && cR < RF.inconsistent && !gpuBound && (!single || baseC >= RF.single)) {
        // tanpa bukti beban ringan: layar lebih lambat dari 48 Hz tidak wajar → bagi ke rentang wajar (tetap kelipatan basis)
        cand = base > RF.slowMaxMs ? base / Math.ceil(base / RF.slowMaxMs) : base;
        hold = single ? RF.holdSingle : RF.holdMulti;
        sure = !single;   // satu nilai bisa juga laju GPU stabil di layar VRR → panel tetap
      }
    }
    if (!cand) { this.slowCand = 0; return; }
    if (cand < cur * (1 - RF.eps)) { this.adopt(cand, false); return; }   // hasil bagi lebih cepat (tick bukan kelipatan nilai awal 60 Hz)
    if (cand <= cur * (1 + RF.eps)) { this.slowCand = 0; return; }
    if (this.slowCand > 0 && Math.abs(cand - this.slowCand) <= this.slowCand * 0.03) this.slowProof += elapsed;
    else { this.slowCand = cand; this.slowProof = elapsed; }
    if (this.slowProof >= hold * 1000) this.adopt(cand, sure);
  }

  /** Pakai taksiran baru. sure = lebih lambat dengan bukti terkuantisasi / beban ringan → panel ikut; selain itu panel hanya bisa
   *  lebih cepat. */
  private adopt(v: number, sure: boolean) {
    if (Math.abs(v - this.refreshMs) > this.refreshMs * RF.eps) { this.refreshChanges++; this.floorMs = 0; }
    this.refreshMs = v; this.slowCand = 0; this.slowProof = 0; this.seen = true;
    if (sure || !(this.panelV > 0) || v < this.panelV) this.setPanel(v);
  }

  private setPanel(v: number) { this.panelV = v; this.panelRef = v; }

  /** Batas "tepat waktu": telat ≥ 1 vsync dari target tampilan. */
  private get lateMs() { return this.targetMs + this.refreshMs * 0.5; }

  /** Pecahan frame (seluruh jendela) yang tampil tepat waktu (terhadap target TAMPILAN). */
  onTimeFrac(): number {
    const f = this.frames;
    if (!f.n) return 1;
    const lim = this.lateMs;
    let ok = 0;
    for (let k = 0; k < f.n; k++) if (f.buf[k] < lim) ok++;
    return ok / f.n;
  }

  /** Pecahan dari n frame TERAKHIR yang telat ≥ 1 vsync terhadap target TAMPILAN (statistik). */
  lateFrac(n: number): number { return this.lateFracFor(this.targetMs, n); }

  /** Pecahan dari n frame TERAKHIR yang telat ≥ 1 vsync terhadap target `targetMs` (batas = target + ½ refresh, seperti lateFrac) —
   *  resolusi dinamis memakai dynTargetMs. */
  lateFracFor(targetMs: number, n: number): number {
    const f = this.frames, m = Math.min(n, f.n);
    if (!m) return 0;
    const lim = targetMs + this.refreshMs * 0.5;
    let late = 0;
    for (let k = f.n - m; k < f.n; k++) if (f.at(k) >= lim) late++;
    return late / m;
  }

  /** Rata-rata interval frame (ms) jendela terakhir. */
  avg(): number {
    const f = this.frames;
    if (!f.n) return 0;
    let s = 0;
    for (let k = 0; k < f.n; k++) s += f.buf[k];
    return s / f.n;
  }

  /** Sampel frame ke-k dari yang terlama (0) ke terbaru (count − 1) — untuk grafik. */
  at(k: number): number { return this.frames.at(k); }
  get count() { return this.frames.n; }

  /** Kosongkan jendela. Taksiran refresh & panel dipertahankan (lengket); lantai laju & bukti yang sedang dikumpulkan dilepas. */
  reset() {
    this.frames.reset(); this.ticks.reset(); this.cpuMs.reset();
    this.sinceEstimate = 0; this.msSinceEstimate = 0; this.slowCand = 0; this.slowProof = 0; this.floorMs = 0;
    this.framesSinceFloor = 0;
  }
}
