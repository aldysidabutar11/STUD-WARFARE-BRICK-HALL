// src/core/BlackBox.ts — "kotak hitam": catatan kejadian penting terakhir (mulai/akhir match, grafis WebGL hilang/pulih, status
// koneksi WebRTC, error JS, pintasan browser yang dicegah, keluar halaman) di sessionStorage. sessionStorage bertahan saat halaman
// di-REFRESH di tab yang sama (hilang saat tab ditutup) — persis yang dibutuhkan untuk menjelaskan "game tiba-tiba ke-refresh"
// (laporan pengguna 2026-11-25: host ter-refresh di tengah Eliminasi → semua teman terlempar). BUKAN localStorage (khusus settings).
// Halaman berikutnya membaca catatan sesi sebelumnya; bila berakhir tidak normal (di tengah match / room online), menu utama
// menampilkan ringkasan sebabnya + tombol "Salin laporan" (teks polos, tanpa nama pemain).
// Diagnosa performa jarak jauh (2026-12-01): entri 'perf' tiap 60 s selama match (FPS, refresh, % tepat waktu, 1% low, GPU/CPU,
// preset, resolusi internal, skala, batas FPS, stutter + sebab) + catatan stutter terakhir (core/HitchLog) di bagian tersendiri.
import { XCFG } from '../config/extraConfig';
import { HC_LEGEND } from './HitchLog';

const KEY = 'studwarfare.blackbox.v1';
const KEY_PREV = 'studwarfare.blackbox.prev.v1';
const MAX = 80;
/** Panjang maksimum pesan satu entri (entri 'perf' ±350–500 karakter, terpanjang ±746 dengan daftar optimasi aktif lengkap O-01…O-11
 *  termasuk "culling potongan MATI" O-10 — tests/hitchLog.test.ts; 80 entri × 760 ≈ 61 KB sessionStorage). */
export const MSG_MAX = 760;
/** Catatan stutter terakhir yang disimpan per sesi (= yang diingat HitchLog). */
export const HITCH_MAX = XCFG.hitch.records;

export interface BBEntry { t: number; k: string; m: string }
export interface BBState {
  inMatch: boolean;
  /** offline | host | client */
  role: string;
  mode: string;
  map: string;
  /** match ke-n di halaman ini */
  match: number;
  /** sedang di room online (host dengan teman / klien) */
  room: boolean;
}
export interface BBSession {
  start: number;
  entries: BBEntry[];
  state: BBState;
  /** pagehide sempat terjadi (halaman ditutup/di-refresh/berpindah secara normal) */
  closed: boolean;
  /** alasan muat ulang yang disengaja game (mis. ganti preset grafis) */
  closeReason: string;
  /** detak terakhir (ms epoch) — perkiraan waktu halaman berhenti bila crash */
  beat: number;
  info: string;
  /** Catatan stutter terakhir (teks, terlama → terbaru; ≤ HITCH_MAX). Tidak ada di sesi versi lama. */
  hitches?: string[];
}

const two = (n: number) => String(n).padStart(2, '0');
/** Jam lokal HH:MM:SS. */
export const clock = (t: number) => { const d = new Date(t); return `${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`; };

/** " · fungsi@berkas:baris ← …" dari err.stack (format Chrome "at f (url:l:c)" & Safari/Firefox "f@url:l:c"; maks `max` bingkai,
 *  berkas tanpa alamat situs/kueri). '' bila tidak ada tumpukan. Murni (diuji). */
export function stackBrief(err: unknown, max = 4): string {
  const st = err && typeof (err as { stack?: unknown }).stack === 'string' ? (err as { stack: string }).stack : '';
  const out: string[] = [];
  for (const raw of st.split('\n')) {
    const l = raw.trim();
    const m = /^at (?:(.+?) \()?(.+?):(\d+)(?::\d+)?\)?$/.exec(l) ?? /^(.*?)@(.+?):(\d+)(?::\d+)?$/.exec(l);
    if (!m) continue;
    const file = m[2].split(/[?#]/)[0].split('/').pop() ?? '';
    out.push(`${(m[1] || '?').slice(0, 64)}@${file.slice(0, 48)}:${m[3]}`);
    if (out.length >= max) break;
  }
  return out.length ? ' · ' + out.join(' ← ') : '';
}

export function newSession(t = Date.now()): BBSession {
  return { start: t, entries: [], state: { inMatch: false, role: 'offline', mode: '', map: '', match: 0, room: false }, closed: false,
    closeReason: '', beat: t, info: '' };
}

/** Sebab sesi berakhir (murni, diuji). null = berakhir normal (tidak di tengah match / room online). */
export function endSummary(s: BBSession): string | null {
  const live = s.state.inMatch || s.state.room;
  if (!live) return null;
  // sejak pindah host otomatis: teman-teman melanjutkan dengan host baru (bukan ikut terputus)
  const where = s.state.inMatch ? `di tengah match ${modeName(s.state.mode)}${s.state.role === 'host' ? ' (kamu host — teman-teman dipindah ke host baru)' : ''}`
    : 'saat berada di room online';
  if (s.closeReason) return `Halaman dimuat ulang oleh game ${where}: ${s.closeReason}`;
  // grafis hilang yang tidak pernah pulih sebelum halaman berakhir
  for (let i = s.entries.length - 1; i >= 0; i--) {
    const k = s.entries[i].k;
    if (k === 'grafis-pulih') break;
    if (k === 'grafis-hilang') return `Grafis (WebGL) hilang dan tidak pulih ${where}`;
  }
  if (s.closed) {
    const asked = s.entries.some(e => e.k === 'keluar-halaman' && e.m.startsWith('dialog'));
    return `Halaman di-refresh / ditutup ${where}` + (asked ? ' — dialog "Yakin keluar?" muncul dan dipilih keluar/muat ulang'
      : ' (F5 / Ctrl+R / tutup tab / tombol kembali)');
  }
  return `Halaman berhenti mendadak tanpa sempat menutup ${where} — kemungkinan tab crash atau kehabisan memori`;
}

const modeName = (m: string) => (m === 'elim' ? 'Eliminasi' : m === 'tdm' ? 'Team Deathmatch' : m === 'bomb' ? 'Bomb Mission'
  : m === 'practice' ? 'Latihan' : m);

/** Laporan teks polos untuk dikirim ke pengembang (murni, diuji). */
export function reportText(prev: BBSession | null, cur: BBSession): string {
  const sec = (title: string, s: BBSession) => {
    const out = [`== ${title} (mulai ${clock(s.start)}) ==`];
    if (s.info) out.push(s.info);
    const st = s.state;
    out.push(`keadaan terakhir: ${st.inMatch ? `dalam match ke-${st.match} ${modeName(st.mode)} · ${st.map}` : 'di menu'} · peran ${st.role}`
      + `${st.room ? ' · room online' : ''} · detak terakhir ${clock(s.beat)} · ${s.closed ? 'halaman ditutup normal' : 'TIDAK ada penutupan normal'}`);
    const why = endSummary(s);
    if (why) out.push(`sebab berakhir: ${why}`);
    for (const e of s.entries) out.push(`${clock(e.t)} ${e.k}${e.m ? ': ' + e.m : ''}`);
    const h = s.hitches ?? [];
    if (h.length) { out.push(`stutter terakhir (${h.length}, terlama → terbaru):`); for (const l of h) out.push('  ' + l); }
    return out.join('\n');
  };
  const parts = ['Stud Warfare — laporan teknis'];
  if (prev) parts.push(sec('Sesi sebelumnya', prev));
  parts.push(sec('Sesi ini', cur));
  // keterangan sebab stutter sekali saja, bila ada data performa
  const perf = (s: BBSession | null) => !!s && (!!s.hitches?.length || s.entries.some(e => e.k === 'perf'));
  if (perf(prev) || perf(cur)) parts.push(HC_LEGEND);
  return parts.join('\n\n');
}

type Store = { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void };
const store = (): Store | null => {
  try { return typeof sessionStorage === 'undefined' ? null : sessionStorage; } catch { return null; }
};
const read = (k: string): BBSession | null => {
  try {
    const raw = store()?.getItem(k);
    if (!raw) return null;
    const s = JSON.parse(raw) as BBSession;
    if (!s || !Array.isArray(s.entries) || !s.state) return null;
    if (s.hitches !== undefined && !(Array.isArray(s.hitches) && s.hitches.every(l => typeof l === 'string'))) delete s.hitches;
    return s;
  } catch { return null; }
};

export class BlackBox {
  /** Sesi halaman SEBELUMNYA di tab ini (null = tidak ada / sudah ditutup pengguna). */
  prev: BBSession | null;
  readonly cur: BBSession;
  private lastLog = new Map<string, number>();
  /** Dipanggil tepat sebelum laporan disusun (Game: perbarui catatan stutter terbaru). */
  onReport: (() => void) | null = null;

  constructor(t = Date.now()) {
    const s = store();
    const last = read(KEY);
    // sesi sebelumnya disimpan di kunci terpisah sampai pengguna menutup pemberitahuannya (refresh berikutnya tidak menghapusnya)
    this.prev = last && endSummary(last) ? last : read(KEY_PREV);
    try { if (this.prev) s?.setItem(KEY_PREV, JSON.stringify(this.prev)); } catch { /* penyimpanan penuh/diblokir */ }
    this.cur = newSession(t);
    this.save();
  }

  /** Catat kejadian. `throttleMs` > 0: jenis+pesan yang sama tidak dicatat ulang dalam jeda itu (mis. pintasan ditekan beruntun). */
  log(k: string, m = '', throttleMs = 0) {
    const t = Date.now();
    if (throttleMs > 0) {
      const key = k + '|' + m, last = this.lastLog.get(key) ?? -Infinity;
      if (t - last < throttleMs) return;
      this.lastLog.set(key, t);
    }
    const e = this.cur.entries;
    e.push({ t, k, m: m.length > MSG_MAX ? m.slice(0, MSG_MAX) + '…' : m });
    if (e.length > MAX) e.splice(0, e.length - MAX);
    this.save();
  }

  /** Catatan stutter terakhir (core/HitchLog) — disimpan bersama sesi agar ikut laporan walau halaman di-refresh/crash. */
  setHitches(lines: readonly string[]) {
    const h = lines.slice(-HITCH_MAX).map(l => (l.length > MSG_MAX ? l.slice(0, MSG_MAX) + '…' : l));
    const old = this.cur.hitches ?? [];
    if (h.length === old.length && h.every((l, i) => l === old[i])) return;   // tidak berubah → tanpa tulis ulang
    this.cur.hitches = h;
    this.save();
  }

  state(p: Partial<BBState>) { Object.assign(this.cur.state, p); this.save(); }
  info(s: string) { this.cur.info = s; this.save(); }
  beat() { this.cur.beat = Date.now(); this.save(); }

  /** Halaman akan berakhir. reason = alasan muat ulang yang disengaja game (kosong = pagehide biasa). */
  closing(reason = '') {
    this.cur.closed = true;
    if (reason && !this.cur.closeReason) this.cur.closeReason = reason;
    this.cur.beat = Date.now();
    this.save();
  }

  /** Muat ulang yang disengaja game di MENU (di luar match & room) — mis. preset grafis baru yang ditunda sampai pemain kembali ke
   *  menu utama: keadaan dipastikan bukan match / room online → halaman berikutnya TIDAK menampilkan banner "Sesi sebelumnya
   *  berakhir tidak normal" (dulu ganti preset di tengah match memuat ulang seketika & bannernya muncul). */
  closingAtMenu(reason: string) {
    this.state({ inMatch: false, room: false });
    this.closing(reason);
  }

  /** Ringkasan masalah sesi sebelumnya untuk menu (null = tidak ada). */
  prevIssue(): { when: string; text: string } | null {
    const p = this.prev, why = p ? endSummary(p) : null;
    return p && why ? { when: clock(p.beat), text: why } : null;
  }
  dismissPrev() { this.prev = null; try { store()?.removeItem(KEY_PREV); } catch { /* abaikan */ } }
  report() {
    try { this.onReport?.(); } catch { /* laporan tetap bisa disalin walau pengisi gagal */ }
    return reportText(this.prev, this.cur);
  }

  private save() { try { store()?.setItem(KEY, JSON.stringify(this.cur)); } catch { /* penyimpanan penuh/diblokir: catatan tetap di memori */ } }

  /** Pasang pencatat global (dipanggil sekali di main.ts): error JS, promise ditolak, tab tersembunyi, halaman berakhir, detak 5 s. */
  install() {
    // + ringkasan tumpukan panggilan: error pertama yang "meracuni" mesin lain (mis. panic wasm Rapier "unreachable" → setelahnya
    // "recursive use of an object…") hanya bisa dilacak dari pemanggilnya
    addEventListener('error', (e) => this.log('error', `${e.message} @ ${(e.filename || '').split('/').pop()}:${e.lineno}`
      + stackBrief((e as ErrorEvent).error), 2000));
    addEventListener('unhandledrejection', (e) => this.log('error', 'promise: ' + String((e as PromiseRejectionEvent).reason), 2000));
    document.addEventListener('visibilitychange', () => this.log('tab', document.hidden ? 'tersembunyi' : 'terlihat'));
    addEventListener('pagehide', () => this.closing());
    setInterval(() => this.beat(), 5000);
  }
}

export const blackbox = new BlackBox();
