// src/game/gameFlow.ts — aturan alur aplikasi yang dipakai Game.ts, dipisah agar bisa diuji tanpa browser (tests/gameFlow.test.ts):
// kunci mouse yang terus ditolak, pause saat HP diputar ke potret, tombol "pakai" gamepad di Bomb Mission, preset grafis yang
// ditunda selama match / room, syarat "Main Lagi" / "Ulangi" room, petunjuk tombol menu, spread crosshair, acak kripto kode room.
import { spreadDeg } from '../combat/Ballistics';
import type { WeaponDef } from '../config/weaponsData';
import { Lobby, type StartCheck } from './Lobby';

// ───────────────────────────────── kunci mouse (Pointer Lock)
/** Kegagalan kunci mouse beruntun yang masih dijawab layar "Klik di mana saja untuk lanjut"; berikutnya → menu pause + pesan.
 *  Desktop: penolakan pertama biasanya hanya jeda ±1 s Chrome setelah Esc (klik sekali lagi berhasil). HP dengan "Mode tampilan:
 *  PC" (Chrome Android / Safari iPhone tanpa kunci mouse) dulu berputar selamanya: klik → gagal → klik … (QA 2026-12-02). */
export const LOCK_FAILS_MAX = 2;

/** Tanggapan atas kunci mouse yang gagal ke-`fails` (beruntun, sudah termasuk yang ini): 'click' = layar klik-untuk-lanjut,
 *  'pause' = menu pause + pesan (jalan keluar: Pengaturan / Keluar). API Pointer Lock tidak ada → langsung 'pause'. */
export function lockFallback(fails: number, apiAvailable: boolean): 'click' | 'pause' {
  return apiAvailable && fails < LOCK_FAILS_MAX ? 'click' : 'pause';
}

// ───────────────────────────────── mode HP
/** HP diputar ke potret di tengah match (mode sentuh): overlay "Putar HP" (CSS) menutup layar & tombol pause → game di-pause
 *  seperti pindah aplikasi. Mode PC tidak terpengaruh; kembali ke landscape tidak otomatis lanjut (pemain mengetuk Lanjut). */
export function pauseOnPortrait(portrait: boolean, touchMode: boolean, inMatch: boolean, paused: boolean, state: string): boolean {
  return portrait && touchMode && inMatch && !paused && state !== 'RESULTS';
}

// ───────────────────────────────── gamepad Bomb Mission
/** Gamepad di Bomb Mission: X DITAHAN = "pakai" (tanam / jinakkan C4) selama pemain bisa atau sedang menanam / menjinakkan. Di
 *  keadaan itu X bukan reload; di luar zona X tetap reload / ambil senjata. Keyboard: tahan E (aksi 'pickup'). */
export function padBombUse(bombMode: boolean, padActive: boolean, xDown: boolean, canPlant: boolean, canDefuse: boolean,
  planting: boolean, defusing: boolean): boolean {
  return bombMode && padActive && xDown && (canPlant || canDefuse || planting || defusing);
}

// ───────────────────────────────── preset grafis
/** Ganti preset (antialias/MSAA hanya bisa ditentukan saat WebGLRenderer dibuat → muat ulang halaman):
 *  'none' = preset sama / kembali ke preset aktif, 'reload' = muat ulang sekarang (menu, tanpa match/room),
 *  'defer' = match atau room berjalan → disimpan, dipasang setelah kembali ke menu utama (dulu halaman langsung dimuat ulang:
 *  match hilang, host online memaksa semua teman pindah host). */
export function presetPlan(active: string, want: string, live: boolean): 'none' | 'reload' | 'defer' {
  if (want === active) return 'none';
  return live ? 'defer' : 'reload';
}

/** Preset tertunda dipasang (muat ulang) begitu pemain berada di menu utama tanpa match & tanpa room. */
export function presetReloadDue(pending: boolean, inMatch: boolean, inRoom: boolean, screen: string | null): boolean {
  return pending && !inMatch && !inRoom && screen === 'main';
}

// ───────────────────────────────── room: Main Lagi / Ulangi
/**
 * Syarat "Main Lagi" / "Ulangi match" room = syarat Mulai SETELAH teman yang terputus dibuang (NetHost.prune), dihitung pada
 * SALINAN room — room asli tidak diubah: bila ditolak, match berjalan terus & teman yang terputus masih bisa bergabung ulang.
 * connected = pid teman yang tersambung; null = tanpa NetHost (tidak ada yang dibuang, sama dengan `host?.prune()`).
 */
export function restartCheck(L: Lobby, meId: string, connected: ReadonlySet<string> | null): StartCheck {
  if (!connected) return L.canStart(meId);
  const gone = L.players.filter(p => !p.local && !p.sim && !connected.has(p.id));
  if (!gone.length) return L.canStart(meId);
  const copy = Lobby.fromState(L.toState(), meId);
  for (const p of gone) copy.leave(p.id);
  return copy.canStart(meId);
}

// ───────────────────────────────── teks petunjuk
/** Cara membuka menu pause untuk input yang sedang dipakai (teks pesan): HP = tombol II, gamepad = Menu (Start), lainnya Esc. */
export function menuKeyHint(touchMode: boolean, padActive: boolean): string {
  return touchMode ? 'tombol II (pause)' : padActive ? 'Menu (Start)' : 'Esc';
}

// ───────────────────────────────── crosshair
export interface HeldWeaponView { holdingGun: boolean; adsActive: boolean; def: WeaponDef; adsP: number }

/** Spread crosshair dinamis (derajat): senjata api di tangan = spread senjata itu, persis seperti peluru (Ballistics.fireOne: def +
 *  progres ADS optik; shotgun = pola pellet); pisau / granat / C4 = spread dasar GDD §7. Dulu selalu spread AR GDD (2.2° hipfire)
 *  untuk semua senjata — sniper/shotgun/SMG/LMG salah. Hanya tampilan; akurasi peluru tidak berubah. */
export function crosshairSpread(w: HeldWeaponView, airborne: boolean, moving: boolean, crouched: boolean): number {
  return w.holdingGun ? spreadDeg(w.adsActive, airborne, moving, crouched, w.def, w.adsP) : spreadDeg(w.adsActive, airborne, moving, crouched);
}

// ───────────────────────────────── acak kripto
const _u32 = new Uint32Array(1);
/** Bilangan acak [0, 1) dari RNG kripto (crypto.getRandomValues) — untuk kode room (= kunci masuk room di kanal signaling) &
 *  kode pengganti host. Cadangan Math.random bila Web Crypto tidak tersedia. */
export function cryptoRandom(): number {
  const c = (globalThis as { crypto?: { getRandomValues?: (a: Uint32Array) => Uint32Array } }).crypto;
  if (c && typeof c.getRandomValues === 'function') { c.getRandomValues(_u32); return _u32[0] / 4294967296; }
  return Math.random();
}
