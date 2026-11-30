// src/core/touchLayout.ts — tombol kontrol sentuh: posisi bawaan (pecahan area aman layar, pusat tombol) & ukuran (px CSS sebelum
// skala), label, plus validasi tata letak tersimpan (editor tombol di Pengaturan → Sentuh & Gyro). Data murni (diuji).

export type TouchBtnId = 'fire' | 'fireL' | 'ads' | 'jump' | 'crouch' | 'reload' | 'nade' | 'flash' | 'melee' | 'use' | 'view'
  | 'score' | 'pause' | 'chat' | 'voice';

export interface TouchBtnPos { x: number; y: number; s: number }
export type TouchLayout = Partial<Record<TouchBtnId, TouchBtnPos>>;

/** Tata letak bawaan untuk layar HP landscape (±740–930 × 360–430 px CSS): jempol kanan = tembak/ADS/lompat/jongkok,
 *  jempol kiri = joystick mengambang (zona kiri) + tombol tembak kiri opsional, tombol sistem di tepi atas. */
export const TOUCH_DEFAULTS: Readonly<Record<TouchBtnId, TouchBtnPos>> = {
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
};

export const TOUCH_LABEL: Readonly<Record<TouchBtnId, string>> = {
  fire: 'TEMBAK', fireL: 'TEMBAK', ads: 'ADS', jump: 'LOMPAT', crouch: 'JONGKOK', reload: 'RELOAD', nade: 'K-400', flash: 'FLASH',
  melee: 'PUKUL', use: 'AMBIL', view: 'FPS/TPS', score: 'SKOR', pause: 'II', chat: 'CHAT', voice: 'MIC',
};

export const TOUCH_IDS = Object.keys(TOUCH_DEFAULTS) as TouchBtnId[];

const num = (v: unknown, a: number, b: number): number | null => (typeof v === 'number' && Number.isFinite(v) ? Math.min(b, Math.max(a, v)) : null);

/** Tata letak tersimpan → hanya tombol dikenal, posisi 0..1, ukuran 24..160 px (sisanya bawaan). */
export function cleanTouchLayout(raw: unknown): TouchLayout {
  const out: TouchLayout = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const id of TOUCH_IDS) {
    const v = (raw as Record<string, unknown>)[id];
    if (!v || typeof v !== 'object') continue;
    const o = v as Record<string, unknown>, x = num(o.x, 0, 1), y = num(o.y, 0, 1), s = num(o.s, 24, 160);
    if (x !== null && y !== null && s !== null) out[id] = { x, y, s };
  }
  return out;
}

/** Posisi efektif tombol (tersimpan → bawaan). */
export const touchPos = (layout: TouchLayout, id: TouchBtnId): TouchBtnPos => layout[id] ?? TOUCH_DEFAULTS[id];
