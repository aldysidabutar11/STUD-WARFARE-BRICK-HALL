// src/ui/Settings.ts — pengaturan tersimpan (GDD §13.2): localStorage 'studwarfare.settings.v1', divalidasi ke rentang.
// Tambahan pasca-MVP: aturan match, rebind tombol, gamepad, crosshair kustom, kecerahan, skala resolusi, opsi HUD.
import { VARIANTS, type Variant } from '../entities/variants';
import { CFG, type PresetName } from '../config/gameConfig';
import { XCFG, type Difficulty } from '../config/extraConfig';
import type { ScopeId, WeaponId } from '../config/weaponsData';
import { DEFAULT_LOADOUT, cleanLoadout } from '../combat/Loadout';
import type { MeleeId } from '../config/weaponsExtra';
import { BINDS_VERSION, DEFAULT_BINDS, migrateBinds, validateBinds, type Binds } from '../core/Bindings';
import { XH_MODES, XH_SHAPES, type XhMode, type XhShape } from './Crosshair';
import { cleanName, isMapChoice, type MapChoice } from '../game/Lobby';
import type { MobileSetting } from '../core/Device';
import { TEMPLATE_COUNT, cleanTemplates, emptyTemplate, type TouchTemplate } from '../core/touchLayout';
export { XH_COLORS } from './Crosshair';

export type GyroMode = 'off' | 'ads' | 'always';
/** Gyro kiri-kanan: ikut badan (sumbu tegak dunia dari gravitasi — HP boleh tegak/miring/datar) atau sumbu atas-layar HP. */
export type GyroSpace = 'player' | 'local';

export type MatchMode = 'tdm' | 'elim' | 'bomb';
export const RENDER_SCALES = [0, 1, 0.85, 0.7, 0.5] as const;   // 0 = otomatis (resolusi dinamis §2.3)
export const FPS_CAPS = [1, 2, 3] as const;                       // batas FPS = refresh layar ÷ n (selalu rata)
export const SCORE_LIMITS = [25, 50, 75, 100] as const;
export const TIME_LIMITS = [5, 10, 15, 20] as const;             // menit
export const ROUNDS_TO_WIN = [3, 4, 5, 7] as const;

export interface Settings {
  sens: number; adsMult: number; fov: number; invertY: boolean;
  adsToggle: boolean; crouchToggle: boolean;
  preset: PresetName;
  volMaster: number; volSfx: number; volUi: number;
  showFps: boolean; difficulty: Difficulty; allies: number; enemies: number;
  fullPause: boolean;
  /** Loadout: senjata utama + optik (slot 1), pistol + optik (slot 2) — combat/Loadout. */
  weapon: WeaponId; scope: ScopeId; pistol: WeaponId; pscope: ScopeId; melee: MeleeId;
  /** Tampilan karakter pemain: 'm' pria / 'f' wanita (desain karakter pengguna). */
  charVariant: Variant;
  /** Nama pemain di room/lobby (lihat game/Lobby.cleanName); '' = belum diisi. */
  playerName: string;
  // aturan match
  mode: MatchMode; scoreLimit: number; timeLimit: number; roundsToWin: number;
  /** Map pilihan main solo / Latihan & bawaan room baru: 'brickhall' | 'steelyard' | 'random' (Acak: diundi tiap match). */
  map: MapChoice;
  // kontrol
  binds: Binds; padSens: number;
  /** Versi skema tombol (migrasi otomatis setelan lama, lihat Bindings.migrateBinds). */
  bindsVer: number;
  // crosshair (default = spesifikasi GDD §13: 4 garis 8×2 px putih, outline 1 px, gap dinamis) — lihat ui/Crosshair.ts
  xhShape: XhShape; xhMode: XhMode; xhColor: string; xhAlpha: number;
  xhLen: number; xhThick: number; xhGap: number; xhDotSize: number; xhDotAlpha: number; xhCircleR: number; xhCircleThick: number;
  xhOutline: boolean; xhOutlineThick: number; xhOutlineAlpha: number; xhDynMult: number;
  // tampilan & HUD
  brightness: number; shake: number; renderScale: number;
  /** Batas FPS: 1 = ikut layar, 2 = ½ refresh, 3 = ⅓ refresh (lihat XCFG.pacing). */
  fpsCap: 1 | 2 | 3;
  // efek grafik (berlaku bila preset mendukung — lihat XCFG.gfx.profiles)
  gfxBloom: boolean; gfxSsao: boolean; gfxReflect: boolean; gfxFog: boolean; gfxDust: boolean;
  minimap: boolean; nameplates: boolean; killcam: boolean; dmgNumbers: boolean;
  /** Garis lintasan + titik jatuh saat memegang granat / flashbang (vfx/ThrowArcView). */
  nadeArc: boolean;
  /** Bintang kill beruntun nyawa ini di kanan bar HP, bolong = headshot (ui/KillStars). */
  killStars: boolean;
  /** Callout bot (laporan musuh) ikut tampil di chat tim. */
  chatBots: boolean;
  /** Voice chat (dengar & bicara) + volumenya (0–100). */
  voice: boolean; volVoice: number;
  // ── mode HP (kontrol sentuh & gyroscope; permintaan pengguna 2026-11-30)
  /** Otomatis (deteksi layar sentuh) / HP / PC. */
  mobileMode: MobileSetting;
  /** Sensitivitas geser layar (1.0 = XCFG.touch.lookRadPerPx). */
  touchSens: number;
  /** Gyro: mati / hanya saat ADS / selalu; sensitivitas tanpa optik & saat ADS (1.0 = HP diputar 10° → pandangan 10°). */
  gyroMode: GyroMode; gyroSens: number; gyroAdsSens: number; gyroInvertX: boolean; gyroInvertY: boolean; gyroSpace: GyroSpace;
  /** Aim assist pemain sentuh — HANYA terhadap bot/dummy (keputusan pengguna), tidak pernah terhadap pemain manusia. */
  aimAssist: boolean;
  /** Tombol TEMBAK kedua di kiri, ketuk crosshair = ADS, ketuk ganda = senjata sebelumnya, kunci sprint joystick, getar (Android). */
  fireLeft: boolean; tapAds: boolean; doubleTapSwitch: boolean; sprintLock: boolean; haptics: boolean;
  /** Tampilan tombol: kepekatan & skala ukuran (global). */
  touchOpacity: number; touchScale: number;
  /** 3 template tata letak (posisi/ukuran semua item + joystick tetap/mengambang) & template yang dipakai (0..2). Setelan lama
   *  `touchLayout` (satu tata letak) dimigrasi ke Template 1. */
  touchTemplates: TouchTemplate[]; touchTemplate: number;
  /** Petunjuk kontrol sentuh sudah pernah ditampilkan. */
  touchHintSeen: boolean;
}

export const KEY = 'studwarfare.settings.v1';
export const DEFAULTS: Settings = {
  sens: 1.0, adsMult: 1.0, fov: 75, invertY: false, adsToggle: false, crouchToggle: true, preset: 'MEDIUM',
  volMaster: 80, volSfx: 100, volUi: 70, showFps: false, difficulty: 'normal', allies: 4, enemies: 5, fullPause: false,
  ...DEFAULT_LOADOUT, charVariant: 'm', playerName: '',
  mode: 'tdm', scoreLimit: CFG.match.scoreLimit, timeLimit: CFG.match.timeLimit / 60, roundsToWin: XCFG.elim.roundsToWin,
  map: 'brickhall',
  binds: { ...DEFAULT_BINDS }, padSens: 1.0, bindsVer: BINDS_VERSION,
  xhShape: 'cross', xhMode: 'dynamic', xhColor: '#ffffff', xhAlpha: 1, xhLen: XCFG.hud.crosshairLen, xhThick: XCFG.hud.crosshairWidth,
  xhGap: 0, xhDotSize: XCFG.hud.crosshairWidth, xhDotAlpha: 1, xhCircleR: 10, xhCircleThick: 2,
  xhOutline: true, xhOutlineThick: 1, xhOutlineAlpha: 0.75, xhDynMult: 1,
  brightness: 1.0, shake: 100, renderScale: 0, fpsCap: 1,
  gfxBloom: true, gfxSsao: true, gfxReflect: true, gfxFog: true, gfxDust: true,
  minimap: true, nameplates: true, killcam: true, dmgNumbers: false, nadeArc: true, killStars: true, chatBots: true, voice: true, volVoice: 90,
  mobileMode: 'auto', touchSens: 1.0, gyroMode: 'ads', gyroSens: 1.0, gyroAdsSens: 1.0, gyroInvertX: false, gyroInvertY: false,
  gyroSpace: 'player',
  aimAssist: true, fireLeft: true, tapAds: false, doubleTapSwitch: true, sprintLock: true, haptics: true,
  touchOpacity: 0.55, touchScale: 1.0, touchTemplates: Array.from({ length: TEMPLATE_COUNT }, emptyTemplate), touchTemplate: 0,
  touchHintSeen: false,
};

const clamp = (v: unknown, a: number, b: number, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(b, Math.max(a, v)) : d);
const bool = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d);
const oneOf = <T extends string>(v: unknown, list: readonly T[], d: T): T => (list.includes(v as T) ? (v as T) : d);
const pick = <T extends number>(v: unknown, list: readonly T[], d: T): T => (list.includes(v as T) ? (v as T) : d);

export function validate(raw: Partial<Settings> | null): Settings {
  const r = raw ?? {};
  const legacy = r as Record<string, unknown>;
  const D = DEFAULTS;
  const lo = cleanLoadout(r.weapon, r.scope, r.pistol, r.pscope, r.melee);
  return {
    sens: clamp(r.sens, 0.1, 5.0, D.sens), adsMult: clamp(r.adsMult, 0.5, 1.5, D.adsMult), fov: clamp(r.fov, 70, 90, D.fov),
    invertY: bool(r.invertY, D.invertY), adsToggle: bool(r.adsToggle, D.adsToggle), crouchToggle: bool(r.crouchToggle, D.crouchToggle),
    preset: oneOf(r.preset, ['LOW', 'MEDIUM', 'HIGH', 'ULTRA'] as const, D.preset),
    gfxBloom: bool(r.gfxBloom, D.gfxBloom), gfxSsao: bool(r.gfxSsao, D.gfxSsao), gfxReflect: bool(r.gfxReflect, D.gfxReflect),
    gfxFog: bool(r.gfxFog, D.gfxFog), gfxDust: bool(r.gfxDust, D.gfxDust),
    volMaster: clamp(r.volMaster, 0, 100, D.volMaster), volSfx: clamp(r.volSfx, 0, 100, D.volSfx), volUi: clamp(r.volUi, 0, 100, D.volUi),
    showFps: bool(r.showFps, D.showFps), difficulty: oneOf(r.difficulty, ['easy', 'normal', 'hard'] as const, D.difficulty),
    allies: Math.round(clamp(r.allies, 0, 4, D.allies)), enemies: Math.round(clamp(r.enemies, 1, 5, D.enemies)),
    fullPause: bool(r.fullPause, D.fullPause), ...lo, charVariant: oneOf(r.charVariant, VARIANTS, D.charVariant),
    playerName: typeof r.playerName === 'string' ? cleanName(r.playerName) : D.playerName,
    mode: oneOf(r.mode, ['tdm', 'elim', 'bomb'] as const, D.mode),
    scoreLimit: pick(r.scoreLimit, SCORE_LIMITS, D.scoreLimit as 50), timeLimit: pick(r.timeLimit, TIME_LIMITS, D.timeLimit as 10),
    roundsToWin: pick(r.roundsToWin, ROUNDS_TO_WIN, D.roundsToWin as 5),
    map: isMapChoice(r.map) ? r.map : D.map,
    binds: validateBinds(migrateBinds(r.binds, typeof r.bindsVer === 'number' ? r.bindsVer : 1)), bindsVer: BINDS_VERSION,
    padSens: clamp(r.padSens, 0.3, 3, D.padSens),
    // crosshair; setelan lama (xhDot / xhLen 0 / xhDynamic) dimigrasi ke bentuk & perilaku
    xhShape: oneOf(r.xhShape, XH_SHAPES.map(x => x[0]), legacy.xhLen === 0 ? 'dot' : legacy.xhDot === true ? 'crossdot' : D.xhShape),
    xhMode: oneOf(r.xhMode, XH_MODES.map(x => x[0]), legacy.xhDynamic === false ? 'static' : D.xhMode),
    xhColor: typeof r.xhColor === 'string' && /^#[0-9a-f]{6}$/i.test(r.xhColor) ? r.xhColor.toLowerCase() : D.xhColor,
    xhAlpha: clamp(r.xhAlpha, 0.2, 1, D.xhAlpha),
    xhLen: legacy.xhLen === 0 ? D.xhLen : Math.round(clamp(r.xhLen, 1, 20, D.xhLen)), xhThick: Math.round(clamp(r.xhThick, 1, 6, D.xhThick)),
    xhGap: Math.round(clamp(r.xhGap, -3, 15, D.xhGap)),
    xhDotSize: Math.round(clamp(r.xhDotSize, 1, 10, D.xhDotSize)), xhDotAlpha: clamp(r.xhDotAlpha, 0, 1, D.xhDotAlpha),
    xhCircleR: Math.round(clamp(r.xhCircleR, 3, 40, D.xhCircleR)), xhCircleThick: Math.round(clamp(r.xhCircleThick, 1, 5, D.xhCircleThick)),
    xhOutline: bool(r.xhOutline, D.xhOutline), xhOutlineThick: Math.round(clamp(r.xhOutlineThick, 1, 3, D.xhOutlineThick)),
    xhOutlineAlpha: clamp(r.xhOutlineAlpha, 0.1, 1, D.xhOutlineAlpha), xhDynMult: clamp(r.xhDynMult, 0, 3, D.xhDynMult),
    brightness: clamp(r.brightness, 0.6, 1.6, D.brightness), shake: Math.round(clamp(r.shake, 0, 100, D.shake)),
    renderScale: pick(r.renderScale, RENDER_SCALES, 0), fpsCap: pick(r.fpsCap, FPS_CAPS, 1),
    minimap: bool(r.minimap, D.minimap), nameplates: bool(r.nameplates, D.nameplates), killcam: bool(r.killcam, D.killcam),
    chatBots: bool(r.chatBots, D.chatBots), voice: bool(r.voice, D.voice), volVoice: clamp(r.volVoice, 0, 100, D.volVoice),
    dmgNumbers: bool(r.dmgNumbers, D.dmgNumbers), nadeArc: bool(r.nadeArc, D.nadeArc), killStars: bool(r.killStars, D.killStars),
    mobileMode: oneOf(r.mobileMode, ['auto', 'on', 'off'] as const, D.mobileMode),
    touchSens: clamp(r.touchSens, 0.2, 3, D.touchSens),
    gyroMode: oneOf(r.gyroMode, ['off', 'ads', 'always'] as const, D.gyroMode),
    gyroSens: clamp(r.gyroSens, 0.2, 4, D.gyroSens), gyroAdsSens: clamp(r.gyroAdsSens, 0.2, 4, D.gyroAdsSens),
    gyroInvertX: bool(r.gyroInvertX, D.gyroInvertX), gyroInvertY: bool(r.gyroInvertY, D.gyroInvertY),
    gyroSpace: oneOf(r.gyroSpace, ['player', 'local'] as const, D.gyroSpace),
    aimAssist: bool(r.aimAssist, D.aimAssist), fireLeft: bool(r.fireLeft, D.fireLeft), tapAds: bool(r.tapAds, D.tapAds),
    doubleTapSwitch: bool(r.doubleTapSwitch, D.doubleTapSwitch), sprintLock: bool(r.sprintLock, D.sprintLock), haptics: bool(r.haptics, D.haptics),
    touchOpacity: clamp(r.touchOpacity, 0.2, 1, D.touchOpacity), touchScale: clamp(r.touchScale, 0.7, 1.4, D.touchScale),
    touchTemplates: cleanTemplates(r.touchTemplates, legacy.touchLayout),
    touchTemplate: typeof r.touchTemplate === 'number' && Number.isInteger(r.touchTemplate) && r.touchTemplate >= 0 && r.touchTemplate < TEMPLATE_COUNT
      ? r.touchTemplate : 0,
    touchHintSeen: bool(r.touchHintSeen, D.touchHintSeen),
  };
}

/**
 * "Reset ke bawaan" di layar Pengaturan memakai pembagian SEMUA kunci Settings menjadi dua daftar (laporan QA 2026-12-02: reset
 * ikut menghapus karakter, pistol, senjata jarak dekat, nama pemain & ketiga template tata letak sentuh). tests/uiQa.test.ts
 * mewajibkan setiap kunci DEFAULTS masuk TEPAT satu daftar → kunci baru yang lupa diklasifikasikan membuat test gagal.
 *  - KEEP_ON_RESET: DATA pemain & pilihan dari layar lain — loadout (senjata utama/pistol + optik, jarak dekat), karakter, nama,
 *    aturan match & bot (Atur Match), map, tombol (punya "Reset tombol" sendiri di Kontrol), preset grafis (ganti preset memuat ulang
 *    halaman), 3 template tata letak sentuh + template aktif (editor tata letak), status petunjuk sentuh → dipertahankan.
 *  - RESET_KEYS: pengaturan yang diatur di layar Pengaturan → kembali ke DEFAULTS.
 */
export const KEEP_ON_RESET = [
  'weapon', 'scope', 'pistol', 'pscope', 'melee', 'charVariant', 'playerName',
  'mode', 'scoreLimit', 'timeLimit', 'roundsToWin', 'difficulty', 'allies', 'enemies', 'map',
  'binds', 'bindsVer', 'preset', 'touchTemplates', 'touchTemplate', 'touchHintSeen',
] as const satisfies readonly (keyof Settings)[];
export const RESET_KEYS = [
  'sens', 'adsMult', 'fov', 'invertY', 'adsToggle', 'crouchToggle', 'padSens',
  'volMaster', 'volSfx', 'volUi', 'voice', 'volVoice', 'showFps', 'fullPause',
  'xhShape', 'xhMode', 'xhColor', 'xhAlpha', 'xhLen', 'xhThick', 'xhGap', 'xhDotSize', 'xhDotAlpha', 'xhCircleR', 'xhCircleThick',
  'xhOutline', 'xhOutlineThick', 'xhOutlineAlpha', 'xhDynMult',
  'brightness', 'shake', 'renderScale', 'fpsCap', 'gfxBloom', 'gfxSsao', 'gfxReflect', 'gfxFog', 'gfxDust',
  'minimap', 'nameplates', 'killcam', 'dmgNumbers', 'nadeArc', 'killStars', 'chatBots',
  'mobileMode', 'touchSens', 'gyroMode', 'gyroSens', 'gyroAdsSens', 'gyroInvertX', 'gyroInvertY', 'gyroSpace', 'aimAssist',
  'fireLeft', 'tapAds', 'doubleTapSwitch', 'sprintLock', 'haptics', 'touchOpacity', 'touchScale',
] as const satisfies readonly (keyof Settings)[];

/** Hasil "Reset ke bawaan": RESET_KEYS = bawaan, KEEP_ON_RESET = nilai sekarang (salinan bersih lewat validate). */
export function resetSettings(cur: Settings): Settings {
  const out: Record<string, unknown> = { ...DEFAULTS };
  for (const k of KEEP_ON_RESET) out[k] = cur[k];
  return validate(out as Partial<Settings>);
}

export function loadSettings(): Settings {
  try { return validate(JSON.parse(localStorage.getItem(KEY) ?? 'null')); } catch { return validate(null); }
}

export function saveSettings(s: Settings) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* storage diblokir: tetap jalan dengan nilai di memori */ }
}
