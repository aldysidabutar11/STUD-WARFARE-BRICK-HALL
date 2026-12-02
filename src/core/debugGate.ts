// src/core/debugGate.ts — gerbang alat uji & debug (keputusan pengguna 2026-12-02, QA #2 SEC-06-prod: "A saja demi keamanan game").
// Dulu aktif di situs publik: panel debug ` (god mode, kamera noclip, label bot menembus dinding, slow-mo, Stress Test), konsol
// window.__game / __ctx (ubah HP/amunisi/posisi), simulator jaringan ?netlag/?netjitter/?netloss (link room bisa disisipi &netloss=90
// untuk merusak koneksi korban), ?autostart & ?signal=local (memaksa uji lokal tanpa internet). Kini hanya di dev server
// (import.meta.env.DEV) atau bila URL membawa ?debug=1. Kode tetap berjalan di browser pemain — ini menutup jalan MUDAH, bukan semua
// cara; aturan match online tetap dijaga host (opsi debug yang mengubah aturan nonaktif saat online, god mode hanya offline).

/** Alat uji & debug boleh aktif: dev server, atau parameter URL debug=1 persis. Murni (diuji). */
export function debugAllowed(search: string, dev: boolean): boolean {
  return dev || new URLSearchParams(search).get('debug') === '1';
}

/** Untuk halaman ini (dihitung sekali saat modul dimuat). */
export const DEBUG = debugAllowed(typeof location === 'undefined' ? '' : location.search, import.meta.env.DEV === true);
