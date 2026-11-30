// src/core/Device.ts — deteksi perangkat untuk mode HP (permintaan pengguna 2026-11-30: "dibuka dari browser HP → tampilan & kontrol
// langsung berubah ke versi HP"). Berdasarkan KEMAMPUAN (pointer utama kasar = jari + titik sentuh), bukan nama browser: laptop
// layar sentuh (pointer utama mouse) tetap mode PC, iPad/tablet ikut mode HP. Override uji: ?mobile=1 / ?mobile=0.

export type MobileSetting = 'auto' | 'on' | 'off';

export interface DeviceInfo {
  /** Layar sentuh sebagai pointer utama (HP/tablet). */
  touchPrimary: boolean;
  ios: boolean;
  android: boolean;
  /** Dibuka dari Layar Utama (PWA/standalone) — iPhone hanya bisa layar penuh lewat cara ini. */
  standalone: boolean;
  /** Fullscreen API elemen tersedia (Android Chrome; iPhone Safari tidak). */
  canFullscreen: boolean;
  /** navigator.vibrate tersedia (Android; iPhone Safari tidak). */
  canVibrate: boolean;
}

export function detectDevice(): DeviceInfo {
  const nav = navigator as Navigator & { standalone?: boolean; userAgentData?: { platform?: string; mobile?: boolean } };
  const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  const touchPoints = (nav.maxTouchPoints ?? 0) > 0;
  const ua = nav.userAgent ?? '';
  // iPadOS 13+ mengaku "Macintosh" — dibedakan lewat titik sentuh
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && touchPoints);
  const android = /Android/i.test(ua);
  const standalone = nav.standalone === true || (typeof matchMedia === 'function' && (matchMedia('(display-mode: standalone)').matches
    || matchMedia('(display-mode: fullscreen)').matches));
  return {
    touchPrimary: coarse && touchPoints,
    ios, android, standalone,
    canFullscreen: typeof document.documentElement.requestFullscreen === 'function' && !(ios && !/iPad/.test(ua) && !/Macintosh/.test(ua)),
    canVibrate: typeof nav.vibrate === 'function',
  };
}

/** Mode HP aktif? Setelan (Otomatis/HP/PC) + override URL ?mobile=1|0 untuk uji. */
export function resolveMobile(setting: MobileSetting, dev: DeviceInfo, search = typeof location !== 'undefined' ? location.search : ''): boolean {
  const q = new URLSearchParams(search).get('mobile');
  if (q === '1') return true;
  if (q === '0') return false;
  return setting === 'on' || (setting === 'auto' && dev.touchPrimary);
}

/** Masuk layar penuh + kunci landscape (Android Chrome; harus dalam gestur ketuk). Diam-diam gagal di iPhone (tanpa Fullscreen API). */
export async function enterMobileFullscreen(dev: DeviceInfo): Promise<void> {
  if (!dev.canFullscreen) return;
  try {
    if (!document.fullscreenElement) await document.documentElement.requestFullscreen({ navigationUI: 'hide' } as FullscreenOptions);
    const so = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
    if (so && typeof so.lock === 'function') await so.lock('landscape').catch(() => undefined);
  } catch { /* ditolak browser: tetap main di jendela biasa */ }
}

/**
 * Sudut layar sekarang (mentah; dinormalkan di touchMath.normAngle), konvensi: 90 = HP diputar BERLAWANAN jarum jam.
 * window.orientation DULU: Safari iOS & Chrome Android sepakat (−90 = diputar searah jarum jam di keduanya), sedangkan
 * screen.orientation.angle di Safari iOS bisa terbalik dari Android untuk rotasi yang sama (WebKit bug 254863) → arah gyro terbalik.
 * screen.orientation.angle hanya cadangan (browser tanpa window.orientation).
 */
export function screenAngle(): number {
  const wo = typeof window !== 'undefined' ? (window as unknown as { orientation?: unknown }).orientation : undefined;
  if (typeof wo === 'number' && Number.isFinite(wo)) return wo;
  const so = typeof screen !== 'undefined' ? screen.orientation : undefined;
  if (so && typeof so.angle === 'number') return so.angle;
  return 0;
}
