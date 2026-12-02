// tests/blackbox.test.ts — kotak hitam (src/core/BlackBox.ts): sebab sesi berakhir & laporan bertahan saat halaman di-refresh.
// sessionStorage tiruan (Map) dipasang sebelum modul dimuat; "refresh" = membuat BlackBox baru di atas penyimpanan yang sama.
import { beforeEach, describe, expect, it } from 'vitest';

const mem = new Map<string, string>();
let writes = 0;
Object.assign(globalThis, {
  sessionStorage: {
    getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { writes++; mem.set(k, v); },
    removeItem: (k: string) => { mem.delete(k); },
  },
});
const { BlackBox, HITCH_MAX, MSG_MAX, endSummary, newSession, reportText, stackBrief } = await import('../src/core/BlackBox');
const { HC_LEGEND, perfLine } = await import('../src/core/HitchLog');

describe('BlackBox — sebab sesi berakhir', () => {
  beforeEach(() => mem.clear());

  it('di menu (bukan match / room online) → berakhir normal, tidak ada pemberitahuan', () => {
    const s = newSession(); s.closed = true;
    expect(endSummary(s)).toBeNull();
  });

  it('host ter-refresh di tengah Eliminasi → "di-refresh / ditutup", sebut host & teman terputus', () => {
    const s = newSession(); s.state = { inMatch: true, role: 'host', mode: 'elim', map: 'steelyard', match: 7, room: true }; s.closed = true;
    const why = endSummary(s)!;
    expect(why).toMatch(/di-refresh \/ ditutup/);
    expect(why).toMatch(/Eliminasi/);
    expect(why).toMatch(/host/);
    s.entries.push({ t: 1, k: 'keluar-halaman', m: 'dialog "Yakin keluar?" ditampilkan' });
    expect(endSummary(s)).toMatch(/dipilih keluar/);
  });

  it('tanpa penutupan normal → crash / kehabisan memori; grafis hilang tanpa pulih → sebab grafis; muat ulang disengaja → alasannya', () => {
    const s = newSession(); s.state.inMatch = true; s.state.mode = 'tdm';
    expect(endSummary(s)).toMatch(/crash|memori/);
    s.entries.push({ t: 1, k: 'grafis-hilang', m: '' });
    expect(endSummary(s)).toMatch(/Grafis \(WebGL\) hilang/);
    s.entries.push({ t: 2, k: 'grafis-pulih', m: '' });
    expect(endSummary(s)).toMatch(/crash|memori/);                     // sudah pulih → bukan sebab
    s.closeReason = 'ganti preset grafis';
    expect(endSummary(s)).toMatch(/ganti preset grafis/);
  });

  it('room online tanpa match (host dengan teman di room) tetap dianggap tidak normal', () => {
    const s = newSession(); s.state.room = true; s.closed = true;
    expect(endSummary(s)).toMatch(/room online/);
  });

  it('muat ulang disengaja di menu utama (preset grafis baru) → tanpa banner "tidak normal"', () => {
    const s = newSession(); s.closed = true; s.closeReason = 'ganti preset grafis';
    expect(endSummary(s)).toBeNull();
  });
});

// QA 2026-12-02 (UX-06): preset grafis yang diganti selama match/room ditunda → dimuat ulang saat pemain kembali ke menu utama
describe('BlackBox — muat ulang preset di menu (closingAtMenu)', () => {
  beforeEach(() => mem.clear());

  it('sesudah match & room (keadaan terakhir masih tercatat live) → halaman berikutnya tanpa pemberitahuan', () => {
    const a = new BlackBox();
    a.state({ inMatch: true, role: 'host', mode: 'elim', map: 'steelyard', match: 2, room: true });
    a.log('match-selesai', '#2');
    a.closingAtMenu('ganti preset grafis');
    expect(a.cur.state.inMatch).toBe(false);
    expect(a.cur.state.room).toBe(false);
    expect(a.cur.closeReason).toBe('ganti preset grafis');
    expect(endSummary(a.cur)).toBeNull();
    const b = new BlackBox();                                          // halaman baru setelah muat ulang
    expect(b.prevIssue()).toBeNull();
    expect(b.report()).not.toMatch(/sebab berakhir/);
  });

  it('pemberitahuan lama yang belum ditutup tetap dipertahankan (tidak ditimpa sesi normal)', () => {
    const a = new BlackBox();
    a.state({ inMatch: true, role: 'offline', mode: 'tdm', map: 'brickhall', match: 1, room: false });
    // crash di tengah match → halaman berikutnya membawa pemberitahuan
    const b = new BlackBox();
    expect(b.prevIssue()?.text).toMatch(/crash|memori/);
    b.closingAtMenu('ganti preset grafis');
    expect(new BlackBox().prevIssue()?.text).toMatch(/crash|memori/);
  });
});

describe('BlackBox — bertahan saat halaman di-refresh (sessionStorage)', () => {
  beforeEach(() => mem.clear());

  it('sesi tidak normal terbaca setelah "refresh", bertahan sampai ditutup, laporan berisi kedua sesi', () => {
    const a = new BlackBox();
    a.info('versi index-abc.js · preset MEDIUM');
    a.state({ inMatch: true, role: 'host', mode: 'elim', map: 'steelyard', match: 7, room: true });
    a.log('match-mulai', '#7 elim · steelyard · peran host');
    a.log('koneksi', 'dari teman 1a2b3c: connected');
    a.closing();                                                       // pagehide saat refresh
    const b = new BlackBox();                                          // halaman baru
    expect(b.prevIssue()?.text).toMatch(/di-refresh \/ ditutup di tengah match Eliminasi/);
    const rep = b.report();
    expect(rep).toMatch(/Sesi sebelumnya/);
    expect(rep).toMatch(/match-mulai: #7 elim/);
    expect(rep).toMatch(/versi index-abc\.js/);
    expect(rep).toMatch(/Sesi ini/);
    const c = new BlackBox();                                          // refresh lagi sebelum ditutup → masih ada
    expect(c.prevIssue()).not.toBeNull();
    c.dismissPrev();
    expect(new BlackBox().prevIssue()).toBeNull();                     // sudah ditutup pengguna
  });

  it('sesi normal tidak memunculkan pemberitahuan; catatan dibatasi 80 & pesan beruntun bisa diredam', () => {
    const a = new BlackBox();
    for (let i = 0; i < 120; i++) a.log('perf', `#${i}`);
    expect(a.cur.entries).toHaveLength(80);
    expect(a.cur.entries[0].m).toBe('#40');
    a.log('pintasan-dicegah', 'Ctrl+R', 2000); a.log('pintasan-dicegah', 'Ctrl+R', 2000);
    expect(a.cur.entries.filter(e => e.k === 'pintasan-dicegah')).toHaveLength(1);
    a.closing();
    expect(new BlackBox().prevIssue()).toBeNull();
  });

  it('laporan teks polos memuat keadaan terakhir & sebabnya', () => {
    const s = newSession(); s.state.inMatch = true; s.state.mode = 'elim'; s.state.match = 3; s.state.map = 'brickhall';
    const t = reportText(null, s);
    expect(t).toMatch(/dalam match ke-3 Eliminasi · brickhall/);
    expect(t).toMatch(/TIDAK ada penutupan normal/);
    expect(t).toMatch(/sebab berakhir/);
  });
});

// diagnosa performa jarak jauh (2026-12-01): entri 'perf' lengkap + catatan stutter terakhir (core/HitchLog) di "Salin laporan teknis"
describe('BlackBox — entri perf & catatan stutter', () => {
  beforeEach(() => { mem.clear(); writes = 0; });

  const line = () => perfLine({ win: { seconds: 60, frames: 2580, fps: 43.2, onTimePct: 97.6, p50: 23.25, p99: 27.75, low1: 36.04,
    cpuAvg: 4.41, cpuP90: 6.125, gpuAvg: 25.2, gpuP90: 28, stutters: 3, worst: 85.4, lostMs: 140.2, top: 'luar-frame 2, fisika 1', scaleChanges: 1,
    longFrames: 2, longMax: 120.4 },
  refreshHz: 165, capDiv: 1, gpu: 'ok', gpuP90: 28, preset: 'ULTRA', bufW: 2560, bufH: 1600, pixelRatio: 1.25, dpr: 1.25, cssW: 2048,
  cssH: 1280, auto: true, scale: 0.9, lastFrom: 1, lastTo: 0.9, memMB: 212, geometries: 301, textures: 122, friends: 2, final: false });

  it('entri perf lengkap tidak terpotong (dulu 240 karakter) & masuk laporan + keterangan sebab; pesan > MSG_MAX dipotong', () => {
    const a = new BlackBox(), l = line();
    expect(l.length).toBeGreaterThan(240);
    expect(l.length).toBeLessThanOrEqual(MSG_MAX);
    a.log('perf', l);
    expect(a.cur.entries.at(-1)!.m).toBe(l);
    const rep = a.report();
    for (const part of ['43 fps', 'layar 165 Hz', 'tepat waktu 98%', '1% low 36', 'GPU 25.2 ms (p90 28.0)', 'CPU 4.4 ms (p90 6.1)',
      'ULTRA 2560×1600 @1.25 (dpr 1.25, jendela 2048×1280)', 'skala otomatis ×0.9 (1 ubah, terakhir 1→0.9)', 'batas FPS ikut layar',
      'stutter 3: luar-frame 2, fisika 1 (terburuk 85 ms', 'thread utama > 50 ms 2× (maks 120 ms)', 'teman 2'])
      expect(rep).toContain(part);
    expect(rep.split(HC_LEGEND)).toHaveLength(2);                     // keterangan sebab tepat sekali
    a.log('x', 'y'.repeat(MSG_MAX + 50));
    expect(a.cur.entries.at(-1)!.m).toHaveLength(MSG_MAX + 1);
    expect(a.cur.entries.at(-1)!.m.endsWith('…')).toBe(true);
  });

  it('batas 80 entri tetap berlaku untuk entri perf panjang', () => {
    const a = new BlackBox();
    for (let i = 0; i < 100; i++) a.log('perf', `#${i} ` + line());
    expect(a.cur.entries).toHaveLength(80);
    expect(a.cur.entries[0].m.startsWith('#20 ')).toBe(true);
    expect(a.cur.entries.every(e => !e.m.endsWith('…'))).toBe(true);
  });

  it('catatan stutter: ≤ HITCH_MAX terakhir, masuk laporan, bertahan saat refresh, tanpa tulis ulang bila sama', () => {
    const a = new BlackBox();
    a.state({ inMatch: true, role: 'offline', mode: 'tdm', map: 'lonceng', match: 1, room: false });
    const lines = Array.from({ length: 20 }, (_, i) => `20:17:${String(i).padStart(2, '0')} ${60 + i} ms (normal 23.1) · luar-frame`);
    a.setHitches(lines);
    expect(a.cur.hitches).toHaveLength(HITCH_MAX);
    expect(a.cur.hitches![0]).toBe(lines[4]);
    const w = writes;
    a.setHitches(lines);                                              // sama → sessionStorage tidak ditulis ulang
    expect(writes).toBe(w);
    const rep = a.report();
    expect(rep).toContain(`stutter terakhir (${HITCH_MAX}, terlama → terbaru):`);
    expect(rep).toContain('\n  ' + lines[19]);
    expect(rep).not.toContain(lines[3]);
    a.closing();
    const b = new BlackBox();                                         // refresh di tengah match → sesi sebelumnya membawa catatannya
    expect(b.prev?.hitches).toHaveLength(HITCH_MAX);
    const rb = b.report();
    expect(rb.indexOf('stutter terakhir')).toBeGreaterThan(rb.indexOf('Sesi sebelumnya'));
    expect(rb.indexOf('stutter terakhir')).toBeLessThan(rb.indexOf('== Sesi ini'));
    expect(rb).toContain(HC_LEGEND);
  });

  it('onReport mengisi catatan terbaru tepat sebelum laporan disusun; error di dalamnya tidak menggagalkan laporan', () => {
    const a = new BlackBox();
    let n = 0;
    a.onReport = () => { n++; a.setHitches(['20:00:00 90 ms (normal 6.1) · luar-frame']); };
    expect(a.report()).toContain('\n  20:00:00 90 ms (normal 6.1) · luar-frame');
    expect(n).toBe(1);
    a.onReport = () => { throw new Error('rusak'); };
    expect(a.report()).toMatch(/^Stud Warfare — laporan teknis/);
  });

  it('sesi versi lama (tanpa catatan stutter) & catatan rusak tetap terbaca; tanpa data performa → tanpa keterangan sebab', () => {
    const old = newSession(); old.state.inMatch = true; old.state.mode = 'tdm';   // crash di tengah match → jadi "sesi sebelumnya"
    mem.set('studwarfare.blackbox.v1', JSON.stringify(old));
    const b = new BlackBox();
    expect(b.prev).not.toBeNull();
    expect(b.prev!.hitches).toBeUndefined();
    expect(b.report()).not.toContain('stutter terakhir');
    expect(b.report()).not.toContain(HC_LEGEND);
    b.dismissPrev();
    for (const bad of [['ok', 5], 'bukan daftar', { a: 1 }]) {
      mem.set('studwarfare.blackbox.v1', JSON.stringify({ ...old, hitches: bad }));
      const c = new BlackBox();
      expect(c.prev).not.toBeNull();
      expect(c.prev!.hitches).toBeUndefined();
      expect(() => c.report()).not.toThrow();
    }
  });
});

describe('BlackBox — ringkasan tumpukan error (error pertama yang meracuni mesin, mis. panic wasm Rapier)', () => {
  it('Chrome & Safari/Firefox: fungsi@berkas:baris, tanpa alamat situs/kueri, maks 4 bingkai; bingkai wasm dilewati; tanpa tumpukan → kosong', () => {
    const NL = String.fromCharCode(10), chrome = new Error('unreachable');
    chrome.stack = ['RuntimeError: unreachable',
      '    at rapier_wasm3d.wasm.__rust_start_panic (wasm://wasm/rapier_wasm3d-0a1b2c3d:wasm-function[1234]:0x56789)',
      '    at RawKinematicCharacterController.computeColliderMovement (http://localhost:5173/node_modules/.vite/deps/rapier.js?v=ab12:4501:18)',
      '    at PlayerController.fixedUpdate (http://localhost:5173/src/entities/PlayerController.ts?t=171:212:16)',
      '    at Game.fixedUpdate (https://situs.vercel.app/assets/index-AbC123.js:88:1031)',
      '    at http://localhost:5173/src/core/GameLoop.ts:91:62',
      '    at GameLoop.step (http://localhost:5173/src/core/GameLoop.ts:91:20)'].join(NL);
    expect(stackBrief(chrome)).toBe(' · RawKinematicCharacterController.computeColliderMovement@rapier.js:4501'
      + ' ← PlayerController.fixedUpdate@PlayerController.ts:212 ← Game.fixedUpdate@index-AbC123.js:88 ← ?@GameLoop.ts:91');
    const safari = { stack: ['step@http://x/assets/index-Q.js:12:3', '@http://x/assets/index-Q.js:40:9'].join(NL) };
    expect(stackBrief(safari)).toBe(' · step@index-Q.js:12 ← ?@index-Q.js:40');
    for (const none of [null, undefined, 'teks', {}, { stack: 7 }, new Error('x')]) expect(() => stackBrief(none)).not.toThrow();
    expect(stackBrief(null)).toBe('');
    const long = { stack: Array.from({ length: 50 }, (_, i) => `    at f${'x'.repeat(200)}${i} (http://a/b.js:${i}:1)`).join(NL) };
    expect((' x' + stackBrief(long)).length).toBeLessThan(MSG_MAX);
  });
});
