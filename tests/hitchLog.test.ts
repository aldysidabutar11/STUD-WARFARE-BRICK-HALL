// tests/hitchLog.test.ts — detektor stutter & statistik frame per jendela (src/core/HitchLog.ts) untuk diagnosa jarak jauh:
// ambang kokoh (median bergulir + kuantisasi vsync + taksiran refresh salah), awal match / pause, sebab (fisika, shader, skala,
// ukuran, killcam, kejadian game, tab, CPU vs luar-frame), jendela perf (FPS, tepat waktu, 1% low, CPU/GPU), hitungan 60 s bergulir,
// catatan N terakhir, nama GPU ringkas, entri 'perf' kotak hitam.
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { EventBus } from '../src/core/EventBus';
import { HC, HitchLog, causeText, hitchLine, newHitchFrame, perfLine, shortGpuName, topCauses, type HitchWindow, type PerfSnap }
  from '../src/core/HitchLog';
import { MSG_MAX } from '../src/core/BlackBox';

/** Simulator frame: tiap step() = awal frame baru dengan interval `ms` sejak frame sebelumnya. */
class Sim {
  readonly log: HitchLog;
  readonly f = newHitchFrame();
  t = 0;
  fixed = 0;
  constructor(refresh: number, cfg: ConstructorParameters<typeof HitchLog>[0] = {}) {
    this.log = new HitchLog(cfg);
    this.f.refresh = refresh; this.f.target = refresh; this.f.live = true; this.f.visible = true;
    this.f.bufW = 1920; this.f.bufH = 1080; this.f.programs = 40;
  }
  step(ms: number, o: { cpu?: number; steps?: number; live?: boolean; visible?: boolean; gpu?: number; programs?: number;
    scale?: number; killcam?: boolean; w?: number; h?: number } = {}): boolean {
    const f = this.f;
    this.t += ms; f.now = this.t; f.interval = ms; f.cpuPrev = o.cpu ?? 3;
    this.fixed += o.steps ?? 1; f.fixedIndex = this.fixed;
    if (o.programs !== undefined) f.programs = o.programs;
    if (o.scale !== undefined) f.scale = o.scale;
    if (o.killcam !== undefined) f.killcam = o.killcam;
    if (o.w !== undefined) f.bufW = o.w;
    if (o.h !== undefined) f.bufH = o.h;
    f.live = o.live ?? true; f.visible = o.visible ?? true; f.gpuMs = o.gpu ?? -1;
    return this.log.frame(f);
  }
  /** n frame berinterval `ms` (+ jitter deterministik ±j); jumlah stutter yang terdeteksi. */
  run(n: number, ms: number, j = 0, o: Parameters<Sim['step']>[1] = {}): number {
    let hits = 0;
    for (let i = 0; i < n; i++) if (this.step(ms + j * Math.sin(i * 1.7), o)) hits++;
    return hits;
  }
}

const R60 = 1000 / 60, R165 = 1000 / 165;

describe('HitchLog — ambang stutter', () => {
  it('60 Hz rata: tanpa stutter; frame 2 vsync bukan stutter, 3 vsync & 80 ms stutter (sebab luar-frame), median ±16.7', () => {
    const s = new Sim(R60);
    expect(s.run(300, R60, 0.4)).toBe(0);
    expect(s.log.median).toBeCloseTo(R60, 0);
    expect(s.step(R60 * 2)).toBe(false);                       // satu vsync terlewat: bukan stutter
    expect(s.step(R60 * 3)).toBe(true);                        // 50 ms (2 vsync terlewat)
    expect(s.step(80)).toBe(true);
    const r = s.log.record(1);
    expect(r.ms).toBeCloseTo(80, 3);
    expect(r.causes).toBe(HC.outside);                         // kerja JS frame sebelumnya 3 ms ≪ 80 ms
    expect(r.median).toBeCloseTo(R60, 0);
    expect(s.log.total).toBe(2);
  });

  it('165 Hz: interval terkuantisasi vsync (1–3 vsync berselang-seling ±97 FPS) bukan stutter; 4 vsync = 2× median → stutter', () => {
    const s = new Sim(R165);
    const pat = [2, 1, 2, 2, 3, 2, 1, 2, 2, 2];               // ±97 FPS: median 2 vsync
    let hits = 0;
    for (let i = 0; i < 400; i++) if (s.step(R165 * pat[i % pat.length] + 0.25 * Math.sin(i))) hits++;
    expect(hits).toBe(0);
    expect(s.log.median).toBeCloseTo(R165 * 2, 0);
    expect(s.step(R165 * 3 + 0.3)).toBe(false);
    expect(s.step(R165 * 4 - 0.3)).toBe(true);
    // 165 FPS rata (median 1 vsync): frame 3 vsync (18 ms) masih di bawah batas absolut 20 ms, 4 vsync stutter
    const q = new Sim(R165);
    expect(q.run(300, R165, 0.2)).toBe(0);
    expect(q.step(R165 * 2)).toBe(false);
    expect(q.step(R165 * 3)).toBe(false);
    expect(q.step(R165 * 4)).toBe(true);
  });

  it('taksiran refresh yang salah (30 Hz di layar cepat, frame ±23 ms) tidak melonggarkan ambang: refresh dijepit ≤ median', () => {
    const s = new Sim(1000 / 30);
    expect(s.run(200, 23, 0.5)).toBe(0);
    expect(s.step(55)).toBe(false);
    // tanpa penjepit: max(46, 23 + 2 × 33.3) − 16.7 = 73 → 70 ms lolos; dengan penjepit: max(46, 69) − 11.5 = 57.5
    expect(s.step(70)).toBe(true);
    // refresh benar (165 Hz): max(46, 23 + 12.1) − 3 = 43 → 50 ms stutter
    const ok = new Sim(R165);
    ok.run(200, 23, 0.5);
    expect(ok.step(50)).toBe(true);
  });

  it('awal match / lanjut dari pause: interval peralihan tidak dinilai, median dibangun ulang, sebelum itu hanya > coldMs', () => {
    const s = new Sim(R165);
    s.run(50, R165, 0, { live: false });                       // menu (frame ringan) — tidak masuk median
    expect(s.step(400)).toBe(false);                           // frame pertama match: memuat kerja mulai match/warmup
    expect(s.log.median).toBe(0);
    s.run(10, 23);
    expect(s.step(50)).toBe(false);                            // median belum ada → ambang awal 100 ms
    expect(s.step(150)).toBe(true);
    s.run(40, 23, 0.4);
    expect(s.log.median).toBeCloseTo(23, 0);
    expect(s.step(50)).toBe(true);                             // kini 2× median
    s.run(5, 23, 0, { live: false });                          // pause
    expect(s.step(500)).toBe(false);                           // lanjut: peralihan
    expect(s.log.median).toBe(0);
    expect(s.log.total).toBe(2);
  });

  it('frame keep-alive (tab tersembunyi) & interval > maxMs (laptop tidur) bukan stutter', () => {
    const s = new Sim(R60);
    s.run(100, R60);
    expect(s.run(50, R60, 0, { visible: false })).toBe(0);
    expect(s.step(R60)).toBe(false);                           // kembali terlihat = peralihan
    s.run(100, R60);
    expect(s.step(6000)).toBe(false);
    expect(s.step(200)).toBe(false);                           // setelah jeda: peralihan lagi
    expect(s.step(200)).toBe(true);                            // median belum ada → > 100 ms
    expect(s.log.total).toBe(1);
  });
});

describe('HitchLog — sebab', () => {
  it('fisika, shader, skala, killcam, kejadian game & CPU dicatat di interval yang memuatnya, lalu direset', () => {
    const s = new Sim(R60);
    const bus = new EventBus();
    s.log.attach(bus);
    s.run(100, R60, 0, { programs: 40, scale: 1 });
    bus.emit('grenade:explode', { position: new THREE.Vector3(), ownerId: 1 });
    expect(s.step(80, { cpu: 70, steps: 3, programs: 42, scale: 0.9, killcam: true })).toBe(true);
    let r = s.log.record(0);
    expect(r.causes).toBe(HC.cpu | HC.physics | HC.shader | HC.scale | HC.killcam | HC.explode);
    expect(r.steps).toBe(3);
    expect(r.programs).toBe(2);
    expect(r.from).toBeCloseTo(1, 5); expect(r.to).toBeCloseTo(0.9, 5);
    expect(s.log.scaleChanges).toBe(1);
    expect(s.log.lastTo).toBeCloseTo(0.9, 5);
    // frame berikut tanpa kejadian: hanya luar-frame (killcam masih tampil = bukan "mulai")
    expect(s.step(80)).toBe(true);
    expect(s.log.record(1).causes).toBe(HC.outside);
    // kejadian di frame yang BUKAN stutter tidak terbawa ke frame sesudahnya
    bus.emit('kill', { killerId: 1, victimId: 2, weaponId: 'k400', headshot: false });
    expect(s.step(R60)).toBe(false);
    expect(s.step(80)).toBe(true);
    expect(s.log.record(2).causes).toBe(HC.outside);
    // ukuran drawing buffer berubah tanpa perubahan skala = jendela / layar penuh
    expect(s.step(80, { w: 1600, h: 900 })).toBe(true);
    expect(s.log.record(3).causes).toBe(HC.outside | HC.resize);
    // semua kejadian game yang dipantau
    for (const [emit, bit] of [
      [() => bus.emit('death', { entityId: 2, impulse: new THREE.Vector3(), grenade: false }), HC.death],
      [() => bus.emit('flash:explode', { position: new THREE.Vector3(), ownerId: 1 }), HC.flash],
      [() => bus.emit('spawn', { entityId: 2, slot: 0 }), HC.spawn],
      [() => bus.emit('match:state', { state: 'ROUND_END', scores: [1, 0], timeLeft: 0 }), HC.round],
      [() => bus.emit('glass:break', { index: 0, position: new THREE.Vector3() }), HC.glass],
      [() => bus.emit('bomb', { kind: 'detonated', id: -1, site: 'A', position: new THREE.Vector3() }), HC.explode],
    ] as const) {
      emit();
      expect(s.step(80, { w: 1600, h: 900 })).toBe(true);
      expect(s.log.record(s.log.recordCount - 1).causes).toBe(HC.outside | bit);
    }
    bus.emit('bomb', { kind: 'planted', id: 3, site: 'A', position: new THREE.Vector3() });   // bukan ledakan
    s.step(80, { w: 1600, h: 900 });
    expect(s.log.record(s.log.recordCount - 1).causes).toBe(HC.outside);
  });

  it('"fisika" = langkah lebih banyak dari biasanya di FPS itu: 41 FPS (1–2 langkah per frame) → 2 normal, 3 mengejar', () => {
    const s = new Sim(R165);
    for (let i = 0; i < 200; i++) s.step(24.24 + 0.2 * Math.sin(i), { steps: i % 2 ? 2 : 1 });
    expect(s.step(60, { steps: 2 })).toBe(true);
    expect(s.log.record(0).causes & HC.physics).toBe(0);
    expect(s.log.record(0).steps).toBe(2);
    expect(s.step(60, { steps: 3 })).toBe(true);
    expect(s.log.record(1).causes & HC.physics).toBe(HC.physics);
  });

  it('tab tersembunyi/terlihat & fokus jendela (EventTarget) → sebab "tab"; attach/attachDom bisa dilepas', () => {
    const s = new Sim(R60), win = new EventTarget(), doc = new EventTarget(), bus = new EventBus();
    const offDom = s.log.attachDom(win, doc), offBus = s.log.attach(bus);
    s.run(100, R60);
    doc.dispatchEvent(new Event('visibilitychange'));
    expect(s.step(80)).toBe(true);
    expect(s.log.record(0).causes).toBe(HC.outside | HC.tab);
    win.dispatchEvent(new Event('blur'));
    s.step(80);
    expect(s.log.record(1).causes).toBe(HC.outside | HC.tab);
    offDom(); offBus();
    win.dispatchEvent(new Event('focus'));
    bus.emit('spawn', { entityId: 2, slot: 0 });
    s.step(80);
    expect(s.log.record(2).causes).toBe(HC.outside);
  });

  it('teks sebab & sebab teratas', () => {
    expect(causeText(HC.outside | HC.physics | HC.explode)).toBe('luar-frame, fisika, ledakan');
    const c = new Uint32Array(15); c[1] = 3; c[2] = 1; c[5] = 3; c[8] = 2;
    expect(topCauses(c)).toBe('luar-frame 3, shader 3, ledakan 2, fisika 1');
    expect(topCauses(c, 2)).toBe('luar-frame 3, shader 3');
    expect(topCauses(new Uint32Array(15))).toBe('');
  });
});

describe('HitchLog — jendela perf, 60 s bergulir, catatan', () => {
  it('jendela: FPS, % tepat waktu, p50/p99/1% low, CPU, GPU dari frame main saja; stutter & sebab teratas; reset', () => {
    const s = new Sim(R60);
    s.log.resetWindow(0);
    s.run(20, R60, 0, { live: false });                        // pause: tidak dihitung
    s.step(R60);                                               // peralihan: tidak dihitung
    s.run(90, R60, 0, { gpu: 8 });
    s.run(10, R60 * 2);                                        // telat 1 vsync, bukan stutter
    let w = s.log.window(s.t);
    expect(w.frames).toBe(100);
    expect(w.fps).toBeCloseTo(100000 / (90 * R60 + 10 * R60 * 2), 1);
    expect(w.onTimePct).toBeCloseTo(90, 5);
    expect(w.p50).toBeCloseTo(16.75, 5);                       // bin 0.5 ms
    expect(w.p99).toBeCloseTo(33.25, 5);
    expect(w.low1).toBeCloseTo(1000 / 33.25, 5);
    expect(w.cpuAvg).toBeCloseTo(3, 5);
    expect(w.cpuP90).toBeCloseTo(3.125, 5);                    // bin 0.25 ms
    expect(w.gpuAvg).toBeCloseTo(8, 5);
    expect(w.gpuP90).toBeCloseTo(8.125, 5);                    // bin 0.25 ms — jendela & nilai yang SAMA dengan rata-rata
    expect(w.stutters).toBe(0);
    expect(w.top).toBe('');
    expect(w.seconds).toBeCloseTo(s.t / 1000, 5);
    s.log.mark(HC.explode);
    expect(s.step(100)).toBe(true);
    w = s.log.window(s.t);
    expect(w.stutters).toBe(1);
    expect(w.worst).toBeCloseTo(100, 3);
    expect(w.lostMs).toBeCloseTo(100 - R60, 0);
    expect(w.top).toBe('luar-frame 1, ledakan 1');
    s.log.resetWindow(s.t);
    w = s.log.window(s.t);
    expect([w.frames, w.stutters, w.fps, w.gpuAvg, w.gpuP90, w.top]).toEqual([0, 0, 0, -1, -1, '']);
    expect(s.log.total).toBe(1);                               // total sejak halaman dimuat tidak ikut direset
  });

  it('hitungan stutter 60 s bergulir (overlay F3)', () => {
    const s = new Sim(R60);
    s.run(600, R60);                                           // ±10 s
    expect(s.step(90)).toBe(true);
    s.run(1800, R60);                                          // ±40 s
    expect(s.step(90)).toBe(true);
    expect(s.log.recent(50_000)).toBe(2);
    expect(s.log.recent(70_500)).toBe(1);
    expect(s.log.recent(101_000)).toBe(0);
  });

  it('catatan: hanya N terakhir (terlama → terbaru) & teks baris laporan', () => {
    const s = new Sim(R60, { records: 16 });
    s.run(60, R60);
    for (let i = 0; i < 20; i++) { expect(s.step(60 + i)).toBe(true); s.run(3, R60); }
    expect(s.log.recordCount).toBe(16);
    expect(s.log.record(0).ms).toBeCloseTo(64, 3);
    expect(s.log.record(15).ms).toBeCloseTo(79, 3);
    const lines = s.log.lines(Date.UTC(2026, 11, 1, 12));
    expect(lines).toHaveLength(16);
    expect(lines[0]).toMatch(/^\d\d:\d\d:\d\d 64 ms \(normal 16\.7\) · CPU 3\.0 ms · 1 langkah fisika · luar-frame · 1920×1080$/);
    const line = hitchLine({ t: 1000, ms: 84.6, median: 23.14, cpu: 4.12, gpu: 25.2, steps: 2, causes: HC.outside | HC.physics | HC.explode,
      from: 1, to: 0.9, programs: 2, w: 2560, h: 1600, loafMs: 0, loafTopMs: 0, loafTop: '' }, Date.UTC(2026, 11, 1, 12));
    expect(line).toMatch(/^\d\d:\d\d:\d\d 85 ms \(normal 23\.1\) · CPU 4\.1 ms · GPU 25\.2 ms · 2 langkah fisika · luar-frame, fisika, ledakan · 2 shader baru · skala 1→0\.9 · 2560×1600$/);
    expect(line.length).toBeLessThan(MSG_MAX);
  });
});

describe('shortGpuName — nama GPU ringkas (overlay F3)', () => {
  it.each([
    ['ANGLE (AMD, AMD Radeon(TM) 890M Graphics (0x0000150E) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'AMD Radeon 890M Graphics · D3D11'],
    ['ANGLE (NVIDIA, NVIDIA GeForce RTX 4060 Laptop GPU (0x000028E0) Direct3D11 vs_5_0 ps_5_0, D3D11)',
      'NVIDIA GeForce RTX 4060 Laptop GPU · D3D11'],
    ['ANGLE (NVIDIA, NVIDIA GeForce RTX 4060 Laptop GPU (0x000028E0) Direct3D11 vs_5_0 ps_5_0, D3D11-31.0.15.5222)',
      'NVIDIA GeForce RTX 4060 Laptop GPU · D3D11'],
    ['ANGLE (Intel, Intel(R) Iris(R) Xe Graphics (0x0000A7A0) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'Intel Iris Xe Graphics · D3D11'],
    ['ANGLE (Apple, ANGLE Metal Renderer: Apple M2 Pro, Unspecified Version)', 'Apple M2 Pro · Metal'],
    ['ANGLE (NVIDIA Corporation, NVIDIA GeForce GTX 1080/PCIe/SSE2, OpenGL 4.5.0 NVIDIA 535.54.03)', 'NVIDIA GeForce GTX 1080 · OpenGL'],
    ['ANGLE (Intel, Vulkan 1.3.0 (Intel(R) UHD Graphics 620 (0x00003EA0)), Intel open-source Mesa driver)', 'Intel UHD Graphics 620 · Vulkan'],
    ['ANGLE (Qualcomm, Adreno (TM) 740, OpenGL ES 3.2)', 'Adreno 740 · GLES'],
    ['Adreno (TM) 650', 'Adreno 650'],
    ['Apple GPU', 'Apple GPU'],
    ['', '?'],
  ])('%s', (raw, want) => expect(shortGpuName(raw)).toBe(want));

  it('dipotong ke panjang maksimum', () => {
    const s = shortGpuName('ANGLE (X, ' + 'Very Long GPU Name '.repeat(6) + '(0x0000AAAA) Direct3D11 vs_5_0 ps_5_0, D3D11)');
    expect(s.length).toBe(48);
    expect(s.endsWith('…')).toBe(true);
  });
});

describe('perfLine — entri perf kotak hitam', () => {
  const win = (o: Partial<HitchWindow> = {}): HitchWindow => ({ seconds: 60, frames: 2580, fps: 43.2, onTimePct: 97.6, p50: 23.25, p99: 27.75,
    low1: 36.04, cpuAvg: 4.41, cpuP90: 6.125, gpuAvg: 25.2, gpuP90: 28.04, stutters: 0, worst: 0, lostMs: 0, top: '', scaleChanges: 0, longFrames: -1, longMax: 0, ...o });
  const snap = (o: Partial<PerfSnap> = {}): PerfSnap => ({ win: win(), refreshHz: 165.2, capDiv: 1, gpu: 'ok', gpuP90: 28.04, preset: 'ULTRA',
    bufW: 2560, bufH: 1600, pixelRatio: 1.25, dpr: 1.25, cssW: 2048, cssH: 1280, auto: true, scale: 1, lastFrom: 0, lastTo: 0,
    memMB: 212.4, geometries: 301, textures: 122, friends: -1, final: false, ...o });

  it('memuat semua angka diagnosa', () => {
    const l = perfLine(snap());
    for (const part of ['43 fps', 'layar 165 Hz', 'tepat waktu 98%', '1% low 36', 'frame p50 23.3 / p99 27.8 ms', 'GPU 25.2 ms (p90 28.0)',
      'CPU 4.4 ms (p90 6.1)', 'ULTRA 2560×1600 @1.25 (dpr 1.25, jendela 2048×1280)', 'skala otomatis ×1 (0 ubah)', 'batas FPS ikut layar',
      'stutter 0', 'memori JS 212 MB', 'geometri 301', 'tekstur 122']) expect(l).toContain(part);
    expect(l).not.toContain('teman');
    expect(l).not.toContain('akhir match');
    expect(l).not.toContain('optimasi');                                                           // optState kosong / tidak diisi
  });

  it('jalur optimasi grafis aktif (Engine.optState, O-01 2026-12-04) dicatat sesudah tekstur bila diisi', () => {
    expect(perfLine(snap({ opt: 'prepass, bayangan R8, ekor gabungan, AO R16F' })))
      .toContain('tekstur 122 · optimasi prepass, bayangan R8, ekor gabungan, AO R16F');
    expect(perfLine(snap({ opt: 'prepass MATI' }))).toContain('optimasi prepass MATI');
    expect(perfLine(snap({ opt: '' }))).not.toContain('optimasi');
  });

  it('varian: GPU n/a / tidak diukur / tanpa sampel, skala tetap & perubahan, batas FPS, stutter + sebab, teman, akhir match', () => {
    expect(perfLine(snap({ gpu: 'n/a' }))).toContain('GPU n/a (timer tidak didukung)');
    expect(perfLine(snap({ gpu: 'off' }))).toContain('GPU tidak diukur');
    expect(perfLine(snap({ gpu: 'stale' }))).toContain('GPU tanpa sampel (timer macet)');
    expect(perfLine(snap({ win: win({ gpuAvg: -1 }) }))).toContain('GPU tanpa sampel');
    expect(perfLine(snap({ gpuP90: -1 }))).toContain('GPU 25.2 ms ·');
    const l = perfLine(snap({ auto: false, scale: 0.85, capDiv: 2, friends: 2, final: true, memMB: -1,
      win: win({ seconds: 34, scaleChanges: 3, stutters: 3, top: 'luar-frame 2, fisika 1', worst: 85.4, lostMs: 140.2 }),
      lastFrom: 0.9, lastTo: 0.8 }));
    for (const part of ['skala tetap ×0.85 (3 ubah, terakhir 0.9→0.8)', 'batas FPS ½ layar (83)',
      'stutter 3: luar-frame 2, fisika 1 (terburuk 85 ms, hilang 140 ms)', 'memori JS ?', 'teman 2', 'akhir match (34 s)'])
      expect(l).toContain(part);
    expect(perfLine(snap({ capDiv: 3 }))).toContain('batas FPS ⅓ layar (55)');
    expect(perfLine(snap({ win: win({ frames: 0 }) }))).toMatch(/^— fps/);
  });

  it('diagnosa GpuTimer / FramePacing / thread utama (opsional): hitungan query, taksiran refresh berubah, lantai laju, frame panjang', () => {
    expect(perfLine(snap({ gpu: 'stale', gpuValid: 0, gpuDisjoint: 523 }))).toContain('GPU tanpa sampel (timer macet: 0 valid / 523 disjoint)');
    expect(perfLine(snap({ gpu: 'stale', gpuValid: 4, gpuDisjoint: 0, gpuLost: 2 })))
      .toContain('GPU tanpa sampel (timer macet: 4 valid / 0 disjoint / 2 hilang)');
    expect(perfLine(snap({ gpuValid: 9000, gpuDisjoint: 3 }))).toContain('GPU 25.2 ms (p90 28.0)');   // timer sehat: tanpa hitungan
    expect(perfLine(snap({ refreshChanges: 2 }))).toContain('layar 165 Hz (taksiran berubah 2×)');
    expect(perfLine(snap({ refreshChanges: 0 }))).toContain('layar 165 Hz ·');
    expect(perfLine(snap({ floorMs: 1000 / 30 }))).toContain('batas FPS ikut layar, lantai 30');
    const sw = (lastWhy: string) => perfLine(snap({ lastWhy, lastFrom: 1, lastTo: 0.9, scale: 0.9, win: win({ scaleChanges: 2 }) }));
    expect(sw('gpu')).toContain('skala otomatis ×0.9 (2 ubah, terakhir 1→0.9 GPU penuh)');
    expect(sw('late')).toContain('terakhir 1→0.9 frame telat)');
    expect(sw('<b>x</b>')).toContain('terakhir 1→0.9 bxb)');                                         // nilai asing disaring
    expect(sw('')).toContain('terakhir 1→0.9)');
    expect(perfLine(snap({ win: win({ longFrames: 3, longMax: 121.6 }) }))).toContain('thread utama > 50 ms 3× (maks 122 ms)');
    expect(perfLine(snap({ win: win({ longFrames: 0 }) }))).toContain('thread utama > 50 ms 0× ·');
    expect(perfLine(snap())).not.toContain('thread utama');                                         // API tidak didukung
  });

  it('target resolusi otomatis (layar ≥ 115 Hz: ½ refresh, keputusan pengguna 2026-12-01) dicatat di samping skala bila diisi', () => {
    expect(perfLine(snap({ resTargetMs: 2000 / 165.2 }))).toContain('skala otomatis ×1 (0 ubah), target 83 FPS · batas FPS ikut layar');
    const sw = perfLine(snap({ resTargetMs: 2000 / 120, lastFrom: 1, lastTo: 0.9, scale: 0.9, lastWhy: 'late', win: win({ scaleChanges: 1 }) }));
    expect(sw).toContain('skala otomatis ×0.9 (1 ubah, terakhir 1→0.9 frame telat), target 60 FPS ·');
    for (const o of [{}, { resTargetMs: 0 }, { resTargetMs: -1 }, { resTargetMs: NaN }, { resTargetMs: 12.1, auto: false }] as Partial<PerfSnap>[])
      expect(perfLine(snap(o))).not.toContain('target');                                           // sama dengan tampilan / skala tetap
  });

  it('kasus terpanjang tetap muat di satu entri kotak hitam (≤ MSG_MAX)', () => {
    const big = { preset: 'MEDIUM', bufW: 3840, bufH: 2160, pixelRatio: 2, dpr: 2, cssW: 1920, cssH: 1080,
      friends: 9, final: true, memMB: 4095, geometries: 99999, textures: 99999, refreshHz: 360, gpuP90: 234.5, lastFrom: 0.6, lastTo: 0.7,
      gpu: 'stale', gpuValid: 999999, gpuDisjoint: 999999, gpuLost: 999999, refreshChanges: 999, lastWhy: 'up',   // teks sebab terpanjang
      opt: 'prepass MATI, bayangan R8, ekor gabungan, AO R16F, viewmodel kotak, bloom di Output, culling potongan MATI',  // optState terpanjang
      win: win({ fps: 999, onTimePct: 100, p50: 250.5, p99: 250.5, low1: 3.99, cpuAvg: 123.4, cpuP90: 50.25, gpuAvg: 123.4,
        stutters: 99999, worst: 99999, lostMs: 9999999, top: 'luar-frame 99999, fisika 99999, killcam 99999, shader 99999',
        scaleChanges: 999, seconds: 9999, longFrames: 99999, longMax: 99999 }) } as const;
    // lantai laju & target resolusi tidak pernah tampil bersamaan (lantai dipasang hanya bila > target resolusi → keduanya sama), dan
    // target resolusi hanya berbeda saat batas FPS ikut layar (½ / ⅓ = target resolusi itu sendiri)
    for (const o of [{ capDiv: 3, floorMs: 1000 / 30 }, { capDiv: 1, resTargetMs: 1000 / 180 }] as Partial<PerfSnap>[]) {
      const l = perfLine(snap({ ...big, ...o }));
      expect(l.length).toBeLessThanOrEqual(MSG_MAX);
    }
  });
});

describe('HitchLog — frame panjang thread utama (Long Animation Frames)', () => {
  /** Entri tiruan PerformanceLongAnimationFrameTiming. */
  const loaf = (startTime: number, duration: number, scripts: object[] = []) => ({ startTime, duration, scripts });

  it('entri yang datang SEBELUM atau SESUDAH catatan stutter dipasangkan (skrip terlama, tumpang-tindih > ¼ interval)', () => {
    const s = new Sim(R60);
    s.log.longFrames = true;
    s.run(100, R60);
    const t0 = s.t;
    // frame panjang dilaporkan lebih dulu (sebelum frame berikutnya mulai): JS game 85 ms di frame sebelumnya
    s.log.addLongFrame(loaf(t0 - 2, 88, [{ duration: 85, invoker: 'FrameRequestCallback', sourceFunctionName: 'step',
      sourceURL: 'https://contoh.vercel.app/assets/index-abc.js?v=1' }, { duration: 1, invoker: 'TimerHandler:setInterval' }]));
    expect(s.step(90, { cpu: 86 })).toBe(true);
    let r = s.log.record(0);
    expect(r.loafMs).toBeCloseTo(88, 3);
    expect(r.loafTop).toBe('FrameRequestCallback step() @index-abc.js');            // tanpa alamat situs
    expect(r.loafTopMs).toBeCloseTo(85, 3);
    // stutter lain: entri datang sesudah catatan dibuat (pesan jaringan 70 ms di antara dua frame); tanpa skrip = GC/style/layout
    s.run(5, R60);
    expect(s.step(95)).toBe(true);
    const t1 = s.t;
    s.log.addLongFrame(loaf(t1 - 90, 72, [{ duration: 70, invoker: 'RTCDataChannel.onmessage' }]));
    r = s.log.record(1);
    expect(r.loafTop).toBe('RTCDataChannel.onmessage');
    s.run(5, R60);
    expect(s.step(80)).toBe(true);
    s.log.addLongFrame(loaf(s.t - 75, 60));
    s.log.addLongFrame(loaf(s.t - 200, 60));                    // frame lain yang tidak tumpang-tindih
    expect(s.log.record(2).loafMs).toBeCloseTo(60, 3);
    expect(s.log.record(2).loafTop).toBe('');
    // tumpang-tindih kecil (ujung frame sebelumnya) tidak dipasangkan
    s.run(5, R60);
    expect(s.step(100)).toBe(true);
    s.log.addLongFrame(loaf(s.t - 100 - 55, 60));               // hanya 5 ms masuk ke interval stutter
    expect(s.log.record(3).loafMs).toBe(0);
    const lines = s.log.lines(0, s.t + 5000);
    expect(lines[0]).toContain('thread utama tertahan 88 ms (skrip terlama FrameRequestCallback step() @index-abc.js 85 ms)');
    expect(lines[1]).toContain('thread utama tertahan 72 ms (skrip terlama RTCDataChannel.onmessage 70 ms)');
    expect(lines[2]).toContain('thread utama tertahan 60 ms (tanpa skrip: GC/style/layout)');
    expect(lines[3]).toContain('thread utama tidak tertahan > 50 ms');                  // waktunya hilang di GPU/compositor/OS
  });

  it('"tidak tertahan" hanya bila API didukung, catatan > 1 s, stutter ≥ loafMs; entri rusak diabaikan; hitungan jendela saat main', () => {
    const s = new Sim(R60);
    s.run(100, R60);
    s.log.resetWindow(s.t);
    expect(s.step(100)).toBe(true);
    expect(s.log.lines(0, s.t + 5000)[0]).not.toContain('thread utama');              // API tidak didukung
    s.log.longFrames = true;
    expect(s.log.lines(0, s.t + 500)[0]).not.toContain('thread utama');               // entri bisa masih dalam perjalanan
    expect(s.log.lines(0, s.t + 5000)[0]).toContain('tidak tertahan');
    s.run(5, R60);
    expect(s.step(55)).toBe(true);                                                     // < loafMs 60: tidak bisa dinilai
    expect(s.log.lines(0, s.t + 5000)[1]).not.toContain('thread utama');
    for (const bad of [null, undefined, 5, {}, { startTime: 'x', duration: 70 }, { startTime: 1, duration: -3 }, { startTime: s.t - 10, duration: 70, scripts: 7 }])
      expect(() => s.log.addLongFrame(bad)).not.toThrow();
    s.log.addLongFrame(loaf(s.t - 30, 120, [null as unknown as object, { duration: 'x' }, { duration: 50, invoker: 'https://ext/abc/content.js' }]));
    expect(s.log.window(s.t).longFrames).toBe(2);              // entri sah (scripts bukan daftar tetap dihitung) — saat main
    expect(s.log.window(s.t).longMax).toBeCloseTo(120, 3);
    s.run(3, R60, 0, { live: false });                          // pause: frame panjang tidak dihitung ke jendela main
    s.log.addLongFrame(loaf(s.t, 300));
    expect(s.log.window(s.t).longFrames).toBe(2);
    s.log.resetWindow(s.t);
    expect(s.log.window(s.t).longFrames).toBe(0);
    s.log.longFrames = false;
    expect(s.log.window(s.t).longFrames).toBe(-1);
  });

  it('frame panjang yang selesai SEBELUM main (muat map / boot) tidak masuk jendela perf walau dilaporkan sesudah match mulai', () => {
    // terukur (v_loaf.js): frame muat 341..2281 ms (1941 ms) dilaporkan setelah jendela dimulai (2256) → dulu "thread utama > 50 ms
    // 7× (maks 3824 ms)" di entri perf pertama, padahal stutter terburuk saat main 356 ms. Frame main pertama (407 ms) tetap dihitung.
    const s = new Sim(R60);
    s.log.longFrames = true;
    s.run(30, R60, 0, { live: false });                        // menu
    const load0 = s.t;
    s.t += 1941;                                               // muat map: satu frame ±1.9 s
    s.log.resetWindow(s.t - 25);                               // startMatch di ujung frame muat
    s.step(R60);                                               // frame main pertama (peralihan)
    const first = s.t;
    s.run(4, R60);
    s.log.addLongFrame(loaf(load0, 1941));                     // laporan frame muat datang terlambat
    expect(s.log.window(s.t).longFrames).toBe(0);
    s.log.addLongFrame(loaf(first - 1, 407));                  // frame main pertama yang panjang (match pertama halaman)
    expect(s.log.window(s.t).longFrames).toBe(1);
    expect(s.log.window(s.t).longMax).toBeCloseTo(407, 3);
    s.run(3, R60, 0, { live: false });                         // pause: frame panjang yang selesai saat pause …
    const paused = s.t;
    s.run(3, R60);                                             // … dilaporkan setelah main lagi → tidak dihitung
    s.log.addLongFrame(loaf(paused - 70, 65));
    expect(s.log.window(s.t).longFrames).toBe(1);
  });
});
