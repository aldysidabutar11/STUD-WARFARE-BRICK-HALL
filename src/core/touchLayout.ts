// src/core/touchLayout.ts — tata letak kontrol sentuh: posisi bawaan (pecahan AREA AMAN layar, pusat item) & ukuran, label, validasi
// tata letak tersimpan, dan 3 TEMPLATE (permintaan pengguna 2026-11-30: "semua tombol bisa diganti posisinya + 3 template yang bisa
// di-save"). Data murni (diuji). Editor: Pengaturan → Sentuh & Gyro → Atur tata letak tombol (core/Touch.ts).
//  - 15 tombol: s = diameter px CSS (sebelum skala "Ukuran tombol").
//  - 'stick' (joystick): s = diameter alas px; posisi dipakai bila joystick TETAP (template.fixedStick), mengambang = muncul di jari.
//  - 'slots' (bar slot senjata) & 'minimap' (radar): elemen HUD; s = skala % (100 = ukuran asli). Tanpa entri = posisi CSS bawaan.

export type TouchBtnId = 'fire' | 'fireL' | 'ads' | 'jump' | 'crouch' | 'reload' | 'nade' | 'flash' | 'melee' | 'use' | 'view'
  | 'score' | 'pause' | 'chat' | 'voice';
export type TouchHudId = 'slots' | 'minimap';
/** Semua item yang bisa digeser di editor. */
export type TouchItemId = TouchBtnId | 'stick' | TouchHudId;

export interface TouchBtnPos { x: number; y: number; s: number }
export type TouchLayout = Partial<Record<TouchItemId, TouchBtnPos>>;

/** Tata letak bawaan untuk layar HP landscape (±740–930 × 360–430 px CSS): jempol kanan = tembak/ADS/lompat/jongkok,
 *  jempol kiri = joystick (zona kiri) + tombol tembak kiri opsional, tombol sistem di tepi atas. 'stick' = posisi joystick TETAP. */
export const TOUCH_DEFAULTS: Readonly<Record<TouchBtnId | 'stick', TouchBtnPos>> = {
  fire:   { x: 0.875, y: 0.62, s: 84 },
  fireL:  { x: 0.225, y: 0.37, s: 58 },
  ads:    { x: 0.765, y: 0.44, s: 58 },
  jump:   { x: 0.945, y: 0.86, s: 58 },
  crouch: { x: 0.815, y: 0.87, s: 52 },
  reload: { x: 0.955, y: 0.42, s: 46 },
  nade:   { x: 0.665, y: 0.26, s: 44 },
  flash:  { x: 0.755, y: 0.21, s: 40 },
  melee:  { x: 0.73, y: 0.73, s: 48 },
  use:    { x: 0.66, y: 0.6, s: 60 },
  view:   { x: 0.955, y: 0.21, s: 36 },
  score:  { x: 0.885, y: 0.07, s: 38 },
  pause:  { x: 0.035, y: 0.07, s: 38 },
  chat:   { x: 0.1, y: 0.07, s: 38 },
  voice:  { x: 0.165, y: 0.07, s: 38 },
  stick:  { x: 0.17, y: 0.66, s: 116 },
};

export const TOUCH_LABEL: Readonly<Record<TouchItemId, string>> = {
  fire: 'TEMBAK', fireL: 'TEMBAK', ads: 'ADS', jump: 'LOMPAT', crouch: 'JONGKOK', reload: 'RELOAD', nade: 'K-400', flash: 'FLASH',
  melee: 'PUKUL', use: 'AMBIL', view: 'FPS/TPS', score: 'SKOR', pause: 'II', chat: 'CHAT', voice: 'MIC',
  stick: 'JOYSTICK', slots: 'SLOT SENJATA', minimap: 'RADAR',
};

/** Nama di bilah editor (label tombol pause = "II"). */
export const itemName = (id: TouchItemId): string => (id === 'pause' ? 'PAUSE' : id === 'fireL' ? 'TEMBAK KIRI' : TOUCH_LABEL[id]);

export const TOUCH_IDS = (Object.keys(TOUCH_DEFAULTS) as (TouchBtnId | 'stick')[]).filter((k): k is TouchBtnId => k !== 'stick');
export const HUD_IDS: readonly TouchHudId[] = ['slots', 'minimap'];
export const ITEM_IDS: readonly TouchItemId[] = [...TOUCH_IDS, 'stick', ...HUD_IDS];

/** Rentang ukuran per item (s): tombol px, joystick px diameter, HUD skala %. */
export function itemSizeRange(id: TouchItemId): readonly [number, number] {
  return id === 'stick' ? [80, 180] : id === 'slots' || id === 'minimap' ? [60, 160] : [24, 160];
}

/** Ukuran dasar elemen HUD (px CSS pada skala 100%) — dipakai editor bila elemen belum tampil (dibuka dari menu utama) & penjepit
 *  posisi (hudStyle / hudCenter). h = tinggi tampilan; up = jarak pusat KOTAK elemen ke tepi atas tampilan (bawaan h/2): radar = kotak
 *  108 + nama area 2 baris di bawah kotaknya (±26 px) → pusat kotak 54 px dari atas, 80 px dari bawah tampilan. */
export const HUD_BASE: Readonly<Record<TouchHudId, { w: number; h: number; up?: number }>> = {
  slots: { w: 340, h: 36 }, minimap: { w: 108, h: 134, up: 54 },
};
/** Jarak pusat kotak elemen HUD ke tepi kiri/kanan (half), atas (up) & bawah (down) tampilannya pada skala `k`. */
export function hudExtent(id: TouchHudId, k: number): { half: number; up: number; down: number } {
  const b = HUD_BASE[id], up = b.up ?? b.h / 2;
  return { half: (b.w / 2) * k, up: up * k, down: (b.h - up) * k };
}
/** Pusat kotak elemen HUD (px area) dari pecahan tersimpan, dijepit agar seluruh tampilannya (termasuk nama area radar) di dalam area
 *  W×H — sama dengan CSS clamp() hudStyle(p, id). `w` = lebar terukur bila ada (bar slot melebar mengikuti nama senjata). */
export function hudCenter(id: TouchHudId, fx: number, fy: number, k: number, W: number, H: number, w?: number): { x: number; y: number } {
  const e = hudExtent(id, k), half = w !== undefined ? w / 2 : e.half;
  return { x: Math.max(half, Math.min(fx * W, W - half)), y: Math.max(e.up, Math.min(fy * H, H - e.down)) };
}

const num = (v: unknown, a: number, b: number): number | null => (typeof v === 'number' && Number.isFinite(v) ? Math.min(b, Math.max(a, v)) : null);

/** Tata letak tersimpan → hanya item dikenal, posisi 0..1, ukuran dalam rentang item (sisanya bawaan). */
export function cleanTouchLayout(raw: unknown): TouchLayout {
  const out: TouchLayout = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const id of ITEM_IDS) {
    const v = (raw as Record<string, unknown>)[id];
    if (!v || typeof v !== 'object') continue;
    const [lo, hi] = itemSizeRange(id);
    const o = v as Record<string, unknown>, x = num(o.x, 0, 1), y = num(o.y, 0, 1), s = num(o.s, lo, hi);
    if (x !== null && y !== null && s !== null) out[id] = { x, y, s };
  }
  return out;
}

/** Posisi efektif tombol / joystick (tersimpan → bawaan). */
export const touchPos = (layout: TouchLayout, id: TouchBtnId | 'stick'): TouchBtnPos => layout[id] ?? TOUCH_DEFAULTS[id];

/**
 * Pusat item (px dari tepi kiri/atas area aman) yang dijepit agar SELURUH item (lebar/tinggi `size` px) tetap di dalam area `area` px
 * (laporan QA 2026-12-02: tombol bisa digeser sampai setengahnya keluar layar; template dari HP besar keluar layar di HP kecil).
 * Sama persis dengan CSS clamp() di clampPos: batas bawah menang bila area lebih kecil dari item. Posisi tersimpan tidak diubah —
 * dijepit saat dipakai, jadi template yang sama tetap pas di HP mana pun.
 */
export const clampCenter = (frac: number, size: number, area: number): number => Math.max(size / 2, Math.min(frac * area, area - size / 2));

/** CSS left/top item yang dijepit (persen area + batas px setengah ukuran) — ikut berubah saat layar diputar / berubah ukuran tanpa JS. */
export const clampPos = (frac: number, size: number): string => {
  const half = +(Math.max(0, size) / 2).toFixed(1);
  return `clamp(${half}px, ${(frac * 100).toFixed(2)}%, calc(100% - ${half}px))`;
};

// ── template
/** Satu template tata letak: posisi & ukuran semua item + joystick tetap / mengambang. */
export interface TouchTemplate { layout: TouchLayout; fixedStick: boolean }
export const TEMPLATE_COUNT = 3;
export const emptyTemplate = (): TouchTemplate => ({ layout: {}, fixedStick: false });
/** Template pernah diubah dari bawaan. */
export const templateUsed = (t: TouchTemplate): boolean => t.fixedStick || Object.keys(t.layout).length > 0;
export const copyTemplate = (t: TouchTemplate): TouchTemplate => ({ layout: JSON.parse(JSON.stringify(t.layout)) as TouchLayout, fixedStick: t.fixedStick });

/** Template tersimpan → selalu TEMPLATE_COUNT entri bersih. Setelan lama (satu `touchLayout`) dimigrasi ke Template 1. */
export function cleanTemplates(raw: unknown, legacyLayout?: unknown): TouchTemplate[] {
  const arr = Array.isArray(raw) ? raw : null;
  const out: TouchTemplate[] = [];
  for (let i = 0; i < TEMPLATE_COUNT; i++) {
    const t = arr?.[i] as Record<string, unknown> | undefined;
    out.push(t && typeof t === 'object' ? { layout: cleanTouchLayout(t.layout), fixedStick: t.fixedStick === true } : emptyTemplate());
  }
  if (!arr && legacyLayout !== undefined) out[0].layout = cleanTouchLayout(legacyLayout);
  return out;
}

/**
 * Gaya CSS elemen HUD (radar / bar slot) yang digeser: pusat di pecahan AREA AMAN layar (#hud = seluruh layar, jadi inset safe-area
 * dihitung di calc — ikut berubah saat layar diputar tanpa JS), skala s %. null = kembali ke posisi CSS bawaan.
 * Dengan `id`: pusat dijepit (CSS clamp, ukuran HUD_BASE × skala — hudExtent) agar seluruh elemen tetap di dalam area aman di layar
 * mana pun — template dari HP besar tidak keluar layar di HP kecil.
 */
export function hudStyle(p: TouchBtnPos | undefined, id?: TouchHudId): { left: string; top: string; right: string; bottom: string; transform: string } | null {
  if (!p) return null;
  const f = (v: number) => (Math.round(v * 10000) / 10000).toString();
  const sl = 'env(safe-area-inset-left, 0px)', sr = 'env(safe-area-inset-right, 0px)';
  const st = 'env(safe-area-inset-top, 0px)', sb = 'env(safe-area-inset-bottom, 0px)';
  let left = `calc(${sl} + (100% - ${sl} - ${sr}) * ${f(p.x)})`;
  let top = `calc(${st} + (100% - ${st} - ${sb}) * ${f(p.y)})`;
  if (id) {
    const e = hudExtent(id, p.s / 100);
    left = `clamp(calc(${sl} + ${f(e.half)}px), ${left}, calc(100% - ${sr} - ${f(e.half)}px))`;
    top = `clamp(calc(${st} + ${f(e.up)}px), ${top}, calc(100% - ${sb} - ${f(e.down)}px))`;
  }
  return { left, top, right: 'auto', bottom: 'auto', transform: `translate(-50%, -50%) scale(${f(p.s / 100)})` };
}
