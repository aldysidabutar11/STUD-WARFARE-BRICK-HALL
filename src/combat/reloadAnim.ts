// src/combat/reloadAnim.ts — animasi reload realistis (permintaan pengguna 2026-12-02: "animasi reload semua senjata lebih realistis seperti
// game FPS lain, jangan hanya menundukkan senjata"; disetujui + magazen jatuh ke lantai + variasi reload kosong). Menggantikan pose reload
// GDD §9 (viewmodel turun 0.15 + roll 25°) & §3 (ShoulderL.x = 90° − 50°·sin πp). Modul MURNI (tanpa three.js, tanpa alokasi saat sampel):
// dipakai WeaponSystem (jadwal bunyi/cue), Viewmodel (FPS), BlockyCharacter + Venny (TPS) & MagDrops (magazen jatuh).
//
// ATURAN: waktu = pecahan durasi reload senjata (angka GDD / weaponsExtra TIDAK berubah). Benda baru (magazen / selongsong / klip /
// kotak sabuk) "klik masuk" TEPAT di titik komit 80% (CFG.combat.reloadCommit) = saat amunisi resmi masuk; batal sebelumnya = tanpa
// amunisi. Reload per selongsong (shotgun tabung) memakai siklus per selongsong (WeaponSystem.reloadProgress).
import type { WeaponId } from '../config/weaponsData';

/** Gaya reload (bentuk gerakan): magazen bawah (senapan), bullpup (magazen di belakang gagang), magazen di gagang (SMG ringkas),
 *  pistol, magazen atas (P90, DP-28), kotak sabuk (M249), tabung per selongsong (shotgun pompa / semi), laras patah (S686), klip (Kar98k). */
export type ReloadStyle = 'rifle' | 'bullpup' | 'grip' | 'pistol' | 'top' | 'belt' | 'tube' | 'break' | 'clip';
/** Tuas kokang untuk reload kosong: sisi kanan (gaya AK), kiri depan (gaya HK/FAL), belakang atas (gagang-T AR-15), atas (di bawah
 *  gagang angkat), bolt (senapan bolt), slide (pistol: dilepas jempol), tanpa. */
export type ChargeKind = 'side' | 'left' | 'rear' | 'top' | 'bolt' | 'slide' | 'none';

export const RELOAD_OF: Readonly<Record<WeaponId, { style: ReloadStyle; charge: ChargeKind }>> = {
  // AR GDD
  m416: { style: 'rifle', charge: 'rear' }, akm: { style: 'rifle', charge: 'side' }, scarl: { style: 'rifle', charge: 'left' },
  beryl: { style: 'rifle', charge: 'side' }, aug: { style: 'bullpup', charge: 'left' }, qbz: { style: 'bullpup', charge: 'top' },
  m16a4: { style: 'rifle', charge: 'rear' }, g36c: { style: 'rifle', charge: 'top' }, mk47: { style: 'rifle', charge: 'side' },
  groza: { style: 'bullpup', charge: 'side' },
  // SMG
  mp5: { style: 'rifle', charge: 'left' }, vector: { style: 'rifle', charge: 'left' }, p90: { style: 'top', charge: 'side' },
  ump45: { style: 'rifle', charge: 'left' }, mp7: { style: 'grip', charge: 'rear' }, uzi: { style: 'grip', charge: 'top' },
  // shotgun
  m870: { style: 'tube', charge: 'none' }, spas12: { style: 'tube', charge: 'none' }, m1014: { style: 'tube', charge: 'none' },
  s12k: { style: 'rifle', charge: 'side' }, s686: { style: 'break', charge: 'none' },
  // sniper / DMR
  awm: { style: 'rifle', charge: 'bolt' }, m200: { style: 'rifle', charge: 'bolt' }, kar98k: { style: 'clip', charge: 'bolt' },
  m82: { style: 'rifle', charge: 'side' }, svd: { style: 'rifle', charge: 'side' }, mini14: { style: 'rifle', charge: 'side' },
  // LMG
  m249: { style: 'belt', charge: 'side' }, dp28: { style: 'top', charge: 'side' }, rpk: { style: 'rifle', charge: 'side' },
  // pistol
  deagle: { style: 'pistol', charge: 'slide' }, glock18: { style: 'pistol', charge: 'slide' }, usps: { style: 'pistol', charge: 'slide' },
  m1911: { style: 'pistol', charge: 'slide' }, m9: { style: 'pistol', charge: 'slide' },
  // AR tambahan
  famas: { style: 'bullpup', charge: 'top' }, asval: { style: 'rifle', charge: 'side' }, badger: { style: 'rifle', charge: 'rear' },
  fal: { style: 'rifle', charge: 'left' }, galil: { style: 'rifle', charge: 'side' },
};

/** Benda di senjata (magazen, kotak sabuk) atau hanya di tangan (selongsong, klip): gaya yang bendanya bagian dari model senjata. */
export const itemInGun = (s: ReloadStyle) => s !== 'tube' && s !== 'break' && s !== 'clip';

/** Cue reload (bunyi & kejadian): event 'reloadCue', MiscFx tipe 9 online. Angka = kode jaringan (u8) — jangan diubah urutannya. */
export const CUE = {
  MAG_OUT: 0, DROP: 1, POUCH: 2, MAG_IN: 3, TAP: 4, CHARGE: 5, SLIDE: 6, BOLT_OPEN: 7, BOLT_CLOSE: 8,
  COVER_OPEN: 9, COVER_CLOSE: 10, BELT: 11, BREAK_OPEN: 12, BREAK_CLOSE: 13, EJECT: 14, CLIP: 15,
} as const;
export type ReloadCue = (typeof CUE)[keyof typeof CUE];
export const CUE_COUNT = 16;
export const isCue = (v: unknown): v is ReloadCue => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < CUE_COUNT;

/** Keadaan benda (magazen / selongsong / klip) pada segmen: terpasang (bagian geometri senjata / tersembunyi), keluar dipandu sumbunya,
 *  di tangan (lama), sudah dilepas (jatuh), di tangan (baru), masuk dipandu sumbunya (baru). */
export const MS = { SEATED: 0, GUIDE_OLD: 1, HAND_OLD: 2, GONE: 3, HAND_NEW: 4, GUIDE_NEW: 5 } as const;
/** Jangkar tangan kiri: pegangan diam (handguard / penopang pistol), benda di senjata (MS + tarikan x), rompi (di luar layar), tuas kokang,
 *  tutup pengumpan (sabuk). Posisi jangkar dihitung konsumen dari model senjata (viewmodel / Venny) atau dipetakan ke sudut bahu (R6). */
export const AN = { REST: 0, MAG: 1, VEST: 2, CHARGE: 3, COVER: 4 } as const;
export const ANCHOR_COUNT = 5;

type V3 = readonly [number, number, number];
type G6 = readonly [number, number, number, number, number, number];
/** Keyframe: pada waktu u tangan di jangkar h (+ offset o, unit model senjata), keadaan benda m BERLAKU dari u sampai key berikut,
 *  tarikan benda x (0 = terpasang … 1 = keluar penuh), pose senjata g (viewmodel: dx, dy, dz unit kamera; rx, ry, rz rad — ditambahkan
 *  ke pose pinggul/ADS), bagian bergerak p (slide terkunci / bolt / tutup / laras patah 0..1). */
export interface RKey { readonly u: number; readonly h: number; readonly o: V3; readonly m: number; readonly x: number; readonly g: G6; readonly p: number }
export interface RCue { readonly u: number; readonly c: ReloadCue }
export interface Timeline { readonly keys: readonly RKey[]; readonly cues: readonly RCue[] }

const O: V3 = [0, 0, 0];
const D = Math.PI / 180;
const k = (u: number, h: number, m: number, x: number, g: G6, p = 0, o: V3 = O): RKey => ({ u, h, o, m, x, g, p });
const c = (u: number, cue: ReloadCue): RCue => ({ u, c: cue });

// pose senjata viewmodel (tambahan terhadap pose pinggul): DIANGKAT ke tengah layar & dimiringkan agar lubang magazen menghadap tangan
// kiri / kamera (dulu di tepi bawah layar → magazen tertutup tangan & terpotong layar)
const G0: G6 = [0, 0, 0, 0, 0, 0];
const CANT_A: G6 = [-0.1, 0.1, 0.05, 12 * D, 20 * D, -28 * D];
const CANT2_A: G6 = [-0.12, 0.09, 0.06, 14 * D, 24 * D, -34 * D];
const SEAT_A: G6 = [-0.1, 0.125, 0.04, 15 * D, 20 * D, -25 * D];
// bullpup: lubang magazen DI BELAKANG gagang (dekat kamera, tepi bawah layar) → senjata diangkat lebih tinggi & moncong sedikit turun
const CANT_B: G6 = [-0.12, 0.2, 0, -6 * D, 24 * D, -32 * D];
const CANT2_B: G6 = [-0.14, 0.19, 0.01, -4 * D, 28 * D, -38 * D];
const SEAT_B: G6 = [-0.12, 0.225, -0.005, -3 * D, 24 * D, -29 * D];      // hentakan naik saat magazen "klik" masuk
const CH_SIDE: G6 = [-0.04, 0.07, 0.03, 8 * D, -4 * D, 18 * D];          // sisi kanan menghadap kamera (tuas kanan)
const CH_LEFT: G6 = [-0.06, 0.07, 0.03, 8 * D, 18 * D, -20 * D];
const CH_REAR: G6 = [-0.02, 0.08, 0.05, 14 * D, 8 * D, -8 * D];
const CH_TOP: G6 = [-0.04, 0.07, 0.04, 8 * D, 10 * D, -12 * D];
const CH_BOLT: G6 = [-0.02, 0.06, 0.04, 6 * D, -4 * D, 14 * D];
const JOLT = (g: G6): G6 => [g[0], g[1] + 0.02, g[2] + 0.025, g[3] + 3 * D, g[4], g[5]];
const CP: G6 = [-0.1, 0.12, 0.03, 12 * D, 18 * D, -48 * D];          // pistol: diangkat & diputar ke tengah
const CP2: G6 = [-0.12, 0.11, 0.04, 14 * D, 22 * D, -54 * D];
const CP_SEAT: G6 = [-0.1, 0.14, 0.025, 14 * D, 18 * D, -45 * D];
const CT: G6 = [-0.05, 0.05, -0.02, 8 * D, 12 * D, 42 * D];              // magazen atas: miring ke kiri, atas menghadap tangan
const CT2: G6 = [-0.06, 0.04, -0.01, 10 * D, 15 * D, 48 * D];
const CB: G6 = [-0.07, 0.06, 0, 8 * D, 16 * D, 30 * D];             // sabuk: kotak di kiri bawah, tutup di atas
const CK: G6 = [-0.06, 0.07, 0, 6 * D, 12 * D, 28 * D];               // laras patah
const CL: G6 = [-0.05, 0.07, -0.02, 8 * D, 8 * D, 36 * D];             // klip: atas receiver & bolt kanan menghadap kamera

// offset tangan (unit model senjata)
const AWAY: V3 = [-0.35, -0.5, 0.15];          // magazen lama ditarik menjauh (kiri-bawah) sebelum dilepas
const BELOW: V3 = [-0.3, -0.55, 0.12];         // magazen baru mendekat dari kiri-bawah
const TAPV: V3 = [0, -0.08, 0.02];             // telapak menepuk dasar magazen (genggaman sudah di dasar)
const RELEASE: V3 = [0, 0.3, 0.04];            // jari naik ke tombol pelepas magazen (dari dasar ke dekat lubangnya)
const AWAY_T: V3 = [-0.55, 0.15, 0.25];
const ABOVE_T: V3 = [-0.35, 0.28, 0.1];
const PRESS_T: V3 = [0, -0.06, 0];
const BELT_TRAY: V3 = [0.36, 0.5, 0.02];       // M249: dari sisi kotak naik ke baki pengumpan (sabuk diletakkan)
const PULL: Readonly<Record<ChargeKind, V3>> = {
  side: [0.02, 0, 0.26], left: [0, 0, 0.26], rear: [0, 0.02, 0.32], top: [0, 0, 0.26], bolt: O, slide: O, none: O,
};
const CHPOSE: Readonly<Record<ChargeKind, G6>> = { side: CH_SIDE, left: CH_LEFT, rear: CH_REAR, top: CH_TOP, bolt: CH_BOLT, slide: CP, none: CANT_A };

/** Ekor reload kosong sesudah magazen masuk (0.80): kokang tuas / bolt. Mengembalikan key & cue. */
function chargeTail(ch: ChargeKind, keys: RKey[], cues: RCue[]) {
  if (ch === 'bolt') {   // kenop bolt di kanan = tangan kanan; tangan kiri kembali menopang handguard
    keys.push(k(0.83, AN.REST, MS.SEATED, 0, CH_BOLT, 0), k(0.86, AN.REST, MS.SEATED, 0, CH_BOLT, 0.5),
      k(0.89, AN.REST, MS.SEATED, 0, CH_BOLT, 1), k(0.92, AN.REST, MS.SEATED, 0, CH_BOLT, 0.5),
      k(0.94, AN.REST, MS.SEATED, 0, CH_BOLT, 0), k(1, AN.REST, MS.SEATED, 0, G0));
    cues.push(c(0.845, CUE.BOLT_OPEN), c(0.915, CUE.BOLT_CLOSE));
    return;
  }
  const g = CHPOSE[ch];
  keys.push(k(0.85, AN.CHARGE, MS.SEATED, 0, g), k(0.89, AN.CHARGE, MS.SEATED, 0, g, 0, PULL[ch]),
    k(0.92, AN.CHARGE, MS.SEATED, 0, JOLT(g)), k(1, AN.REST, MS.SEATED, 0, G0));
  cues.push(c(0.89, CUE.CHARGE));
}

/** Magazen bawah / bullpup / di gagang (SMG): tarik → lepas → ambil dari rompi → masuk (80%) → tepuk (taktis) / kokang (kosong). */
function rifle(empty: boolean, ch: ChargeKind, bull = false): Timeline {
  const keys: RKey[] = [], cues: RCue[] = [];
  const CANT = bull ? CANT_B : CANT_A, CANT2 = bull ? CANT2_B : CANT2_A, SEAT = bull ? SEAT_B : SEAT_A;
  if (!empty) {
    keys.push(k(0, AN.REST, MS.SEATED, 0, G0), k(0.11, AN.MAG, MS.SEATED, 0, CANT), k(0.15, AN.MAG, MS.GUIDE_OLD, 0, CANT),
      k(0.25, AN.MAG, MS.HAND_OLD, 1, CANT2), k(0.31, AN.MAG, MS.GONE, 1, CANT2, 0, AWAY), k(0.45, AN.VEST, MS.HAND_NEW, 1, CANT2),
      k(0.6, AN.MAG, MS.HAND_NEW, 1, CANT, 0, BELOW), k(0.7, AN.MAG, MS.GUIDE_NEW, 1, CANT), k(0.79, AN.MAG, MS.GUIDE_NEW, 0.06, CANT),
      k(0.8, AN.MAG, MS.SEATED, 0, SEAT), k(0.84, AN.MAG, MS.SEATED, 0, CANT, 0, TAPV), k(0.88, AN.MAG, MS.SEATED, 0, CANT, 0, [-0.05, -0.22, 0.02]),
      k(1, AN.REST, MS.SEATED, 0, G0));
    cues.push(c(0.15, CUE.MAG_OUT), c(0.31, CUE.DROP), c(0.42, CUE.POUCH), c(0.8, CUE.MAG_IN), c(0.835, CUE.TAP));
    return { keys, cues };
  }
  keys.push(k(0, AN.REST, MS.SEATED, 0, G0), k(0.09, AN.MAG, MS.SEATED, 0, CANT, 0, RELEASE), k(0.1, AN.MAG, MS.GONE, 0, CANT, 0, RELEASE),
    k(0.3, AN.VEST, MS.HAND_NEW, 1, CANT2), k(0.48, AN.MAG, MS.HAND_NEW, 1, CANT, 0, BELOW), k(0.6, AN.MAG, MS.GUIDE_NEW, 1, CANT),
    k(0.79, AN.MAG, MS.GUIDE_NEW, 0.06, CANT), k(0.8, AN.MAG, MS.SEATED, 0, SEAT));
  cues.push(c(0.09, CUE.MAG_OUT), c(0.1, CUE.DROP), c(0.27, CUE.POUCH), c(0.8, CUE.MAG_IN));
  chargeTail(ch, keys, cues);
  return { keys, cues };
}

/** Pistol: tangan penopang mencabut magazen dari gagang; kosong = slide terkunci di belakang (p 1) sampai dilepas jempol (0.86). */
function pistol(empty: boolean): Timeline {
  if (!empty) return {
    keys: [k(0, AN.REST, MS.SEATED, 0, G0), k(0.1, AN.MAG, MS.SEATED, 0, CP), k(0.13, AN.MAG, MS.GUIDE_OLD, 0, CP),
      k(0.22, AN.MAG, MS.HAND_OLD, 1, CP), k(0.28, AN.MAG, MS.GONE, 1, CP2, 0, AWAY), k(0.44, AN.VEST, MS.HAND_NEW, 1, CP2),
      k(0.6, AN.MAG, MS.HAND_NEW, 1, CP, 0, BELOW), k(0.68, AN.MAG, MS.GUIDE_NEW, 1, CP), k(0.79, AN.MAG, MS.GUIDE_NEW, 0.05, CP),
      k(0.8, AN.MAG, MS.SEATED, 0, CP_SEAT), k(0.88, AN.REST, MS.SEATED, 0, CP), k(1, AN.REST, MS.SEATED, 0, G0)],
    cues: [c(0.12, CUE.MAG_OUT), c(0.28, CUE.DROP), c(0.4, CUE.POUCH), c(0.8, CUE.MAG_IN)],
  };
  return {
    keys: [k(0, AN.REST, MS.SEATED, 0, G0, 1), k(0.07, AN.MAG, MS.SEATED, 0, CP, 1), k(0.08, AN.MAG, MS.GONE, 0, CP, 1),
      k(0.28, AN.VEST, MS.HAND_NEW, 1, CP2, 1), k(0.46, AN.MAG, MS.HAND_NEW, 1, CP, 1, BELOW), k(0.56, AN.MAG, MS.GUIDE_NEW, 1, CP, 1),
      k(0.79, AN.MAG, MS.GUIDE_NEW, 0.05, CP, 1), k(0.8, AN.MAG, MS.SEATED, 0, CP_SEAT, 1), k(0.85, AN.REST, MS.SEATED, 0, CP, 1),
      k(0.87, AN.REST, MS.SEATED, 0, JOLT(CP), 0), k(1, AN.REST, MS.SEATED, 0, G0, 0)],
    cues: [c(0.07, CUE.MAG_OUT), c(0.08, CUE.DROP), c(0.25, CUE.POUCH), c(0.8, CUE.MAG_IN), c(0.86, CUE.SLIDE)],
  };
}

/** Magazen atas (P90, piringan DP-28): diangkat lepas ke kiri-atas, yang baru diturunkan & ditekan. */
function top(empty: boolean, ch: ChargeKind): Timeline {
  const keys: RKey[] = [k(0, AN.REST, MS.SEATED, 0, G0)], cues: RCue[] = [];
  if (!empty) {
    keys.push(k(0.12, AN.MAG, MS.SEATED, 0, CT), k(0.16, AN.MAG, MS.GUIDE_OLD, 0, CT), k(0.27, AN.MAG, MS.HAND_OLD, 1, CT2),
      k(0.34, AN.MAG, MS.GONE, 1, CT2, 0, AWAY_T), k(0.48, AN.VEST, MS.HAND_NEW, 1, CT2));
    cues.push(c(0.15, CUE.MAG_OUT), c(0.34, CUE.DROP), c(0.45, CUE.POUCH));
  } else {
    keys.push(k(0.08, AN.MAG, MS.SEATED, 0, CT), k(0.12, AN.MAG, MS.GUIDE_OLD, 0, CT), k(0.2, AN.MAG, MS.HAND_OLD, 1, CT2),
      k(0.25, AN.MAG, MS.GONE, 1, CT2, 0, AWAY_T), k(0.4, AN.VEST, MS.HAND_NEW, 1, CT2));
    cues.push(c(0.11, CUE.MAG_OUT), c(0.25, CUE.DROP), c(0.36, CUE.POUCH));
  }
  keys.push(k(0.62, AN.MAG, MS.HAND_NEW, 1, CT, 0, ABOVE_T), k(0.7, AN.MAG, MS.GUIDE_NEW, 1, CT), k(0.79, AN.MAG, MS.GUIDE_NEW, 0.05, CT),
    k(0.8, AN.MAG, MS.SEATED, 0, JOLT(CT)));
  cues.push(c(0.8, CUE.MAG_IN));
  if (empty) { chargeTail(ch, keys, cues); return { keys, cues }; }
  keys.push(k(0.84, AN.MAG, MS.SEATED, 0, CT, 0, PRESS_T), k(1, AN.REST, MS.SEATED, 0, G0));
  cues.push(c(0.835, CUE.TAP));
  return { keys, cues };
}

/** Kotak sabuk (M249): buka tutup → ganti kotak → rapikan sabuk → tutup tutup pengumpan (= komit 80%) → kokang bila kosong. */
function belt(empty: boolean, ch: ChargeKind): Timeline {
  const keys: RKey[] = [k(0, AN.REST, MS.SEATED, 0, G0), k(0.07, AN.COVER, MS.SEATED, 0, CB, 0, [0, 0.04, 0]), k(0.1, AN.COVER, MS.SEATED, 0, CB, 0),
    k(0.16, AN.COVER, MS.SEATED, 0, CB, 1, [0, 0.06, 0]), k(0.2, AN.MAG, MS.SEATED, 0, CB, 1), k(0.23, AN.MAG, MS.GUIDE_OLD, 0, CB, 1),
    k(0.31, AN.MAG, MS.HAND_OLD, 1, CB, 1), k(0.37, AN.MAG, MS.GONE, 1, CB, 1, AWAY), k(0.5, AN.VEST, MS.HAND_NEW, 1, CB, 1),
    k(0.62, AN.MAG, MS.HAND_NEW, 1, CB, 1, BELOW), k(0.67, AN.MAG, MS.GUIDE_NEW, 1, CB, 1), k(0.71, AN.MAG, MS.SEATED, 0, CB, 1),
    k(0.75, AN.MAG, MS.SEATED, 0, CB, 1, BELT_TRAY), k(0.78, AN.COVER, MS.SEATED, 0, CB, 1, [0, 0.05, 0]),
    k(0.8, AN.COVER, MS.SEATED, 0, JOLT(CB), 0, [0, 0.03, 0])];
  const cues: RCue[] = [c(0.1, CUE.COVER_OPEN), c(0.22, CUE.MAG_OUT), c(0.37, CUE.DROP), c(0.46, CUE.POUCH), c(0.71, CUE.MAG_IN),
    c(0.75, CUE.BELT), c(0.8, CUE.COVER_CLOSE)];
  if (empty) { chargeTail(ch, keys, cues); return { keys, cues }; }
  keys.push(k(0.86, AN.COVER, MS.SEATED, 0, CB, 0, [0, 0.12, 0]), k(1, AN.REST, MS.SEATED, 0, G0));
  return { keys, cues };
}

/** Tabung (per selongsong): SATU siklus — tangan turun mengambil selongsong, naik ke lubang pengisi, dorong masuk, turun lagi. Pose
 *  senjata ditangani Viewmodel (kemiringan reload selongsong). Bunyi: event 'reload' per selongsong (WeaponSystem). */
const TUBE_LOW: V3 = [0.6, 1.1, -0.2];
const TUBE: Timeline = {
  keys: [k(0, AN.VEST, MS.HAND_NEW, 1, G0, 0, TUBE_LOW), k(0.42, AN.MAG, MS.HAND_NEW, 1, G0, 0, [0, -0.22, 0.05]),
    k(0.6, AN.MAG, MS.GUIDE_NEW, 1, G0), k(0.95, AN.MAG, MS.GUIDE_NEW, 0.04, G0), k(0.97, AN.MAG, MS.SEATED, 0, G0),
    k(1, AN.VEST, MS.HAND_NEW, 1, G0, 0, TUBE_LOW)],
  cues: [],
};

/** Laras patah (S686): buka → 2 selongsong terlempar → ambil 2 selongsong → masukkan (80%) → tutup. */
const BREAK: Timeline = {
  keys: [k(0, AN.REST, MS.SEATED, 0, G0, 0), k(0.08, AN.REST, MS.SEATED, 0, CK, 0), k(0.16, AN.REST, MS.SEATED, 0, CK, 1),
    k(0.22, AN.REST, MS.SEATED, 0, CK, 1), k(0.4, AN.VEST, MS.HAND_NEW, 1, CK, 1), k(0.56, AN.MAG, MS.HAND_NEW, 1, CK, 1, [-0.2, -0.05, 0.1]),
    k(0.66, AN.MAG, MS.GUIDE_NEW, 1, CK, 1), k(0.79, AN.MAG, MS.GUIDE_NEW, 0.02, CK, 1), k(0.8, AN.MAG, MS.SEATED, 0, CK, 1),
    k(0.86, AN.REST, MS.SEATED, 0, CK, 1), k(0.91, AN.REST, MS.SEATED, 0, JOLT(CK), 0), k(1, AN.REST, MS.SEATED, 0, G0, 0)],
  cues: [c(0.07, CUE.BREAK_OPEN), c(0.17, CUE.EJECT), c(0.36, CUE.POUCH), c(0.8, CUE.MAG_IN), c(0.9, CUE.BREAK_CLOSE)],
};

/** Klip (Kar98k): buka bolt → ambil klip → tekan peluru masuk (80%) → klip terlepas → tutup bolt. */
const CLIP: Timeline = {
  keys: [k(0, AN.REST, MS.SEATED, 0, G0, 0), k(0.07, AN.REST, MS.SEATED, 0, CL, 0), k(0.12, AN.REST, MS.SEATED, 0, CL, 0.5),
    k(0.17, AN.REST, MS.SEATED, 0, CL, 1), k(0.4, AN.VEST, MS.HAND_NEW, 1, CL, 1), k(0.54, AN.MAG, MS.HAND_NEW, 1, CL, 1, [-0.2, 0.25, 0.05]),
    k(0.6, AN.MAG, MS.GUIDE_NEW, 1, CL, 1), k(0.79, AN.MAG, MS.GUIDE_NEW, 0, CL, 1), k(0.8, AN.MAG, MS.GUIDE_NEW, 0, CL, 1),
    k(0.84, AN.REST, MS.GUIDE_NEW, 0, CL, 1), k(0.88, AN.REST, MS.GONE, 0, CL, 1), k(0.91, AN.REST, MS.GONE, 0, CL, 0.5),
    k(0.94, AN.REST, MS.GONE, 0, JOLT(CL), 0), k(1, AN.REST, MS.GONE, 0, G0, 0)],
  cues: [c(0.11, CUE.BOLT_OPEN), c(0.32, CUE.POUCH), c(0.66, CUE.CLIP), c(0.8, CUE.MAG_IN), c(0.88, CUE.DROP), c(0.9, CUE.BOLT_CLOSE)],
};

const STYLE_IX: Readonly<Record<ReloadStyle, number>> = { rifle: 0, bullpup: 1, grip: 2, pistol: 3, top: 4, belt: 5, tube: 6, break: 7, clip: 8 };
const CHARGE_IX: Readonly<Record<ChargeKind, number>> = { side: 0, left: 1, rear: 2, top: 3, bolt: 4, slide: 5, none: 6 };
/** Cache per indeks angka (dipanggil tiap frame per karakter yang reload — tanpa merangkai string kunci). */
const cache: (Timeline | undefined)[] = [];
/** Timeline (di-cache) untuk gaya + tuas + reload kosong. */
export function timelineOf(style: ReloadStyle, charge: ChargeKind, empty: boolean): Timeline {
  const key = (STYLE_IX[style] * 7 + CHARGE_IX[charge]) * 2 + (empty ? 1 : 0);
  let t = cache[key];
  if (t) return t;
  if (style === 'pistol') t = pistol(empty);
  else if (style === 'top') t = top(empty, charge);
  else if (style === 'belt') t = belt(empty, charge);
  else if (style === 'tube') t = TUBE;
  else if (style === 'break') t = BREAK;
  else if (style === 'clip') t = CLIP;
  else t = rifle(empty, charge, style === 'bullpup');
  cache[key] = t;
  return t;
}

/** Timeline senjata (taktis / kosong). Senjata tanpa reload kosong tersendiri (tabung, laras patah, klip) memakai satu timeline. */
export function timelineFor(id: WeaponId, empty: boolean): Timeline {
  const r = RELOAD_OF[id];
  return timelineOf(r.style, r.charge, empty);
}

/** Sampel timeline (tanpa alokasi: `out` dipakai ulang). */
export interface ReloadSample {
  /** jangkar & offset awal/akhir segmen tangan kiri + bobot (sudah di-ease) */
  hA: number; oA: [number, number, number]; hB: number; oB: [number, number, number]; t: number;
  /** keadaan benda pada segmen, tarikan 0..1, pose senjata (6), bagian bergerak 0..1 */
  m: number; x: number; g: [number, number, number, number, number, number]; p: number;
  /** waktu key pelepasan benda lama terakhir (MS.GONE dimulai) — untuk menjatuhkan magazen viewmodel bila frame melompat */
  goneAt: number;
}
export const newSample = (): ReloadSample => ({ hA: 0, oA: [0, 0, 0], hB: 0, oB: [0, 0, 0], t: 0, m: 0, x: 0, g: [0, 0, 0, 0, 0, 0], p: 0, goneAt: -1 });

const ease = (t: number) => t * t * (3 - 2 * t);

export function sampleTimeline(tl: Timeline, u: number, out: ReloadSample): ReloadSample {
  const K = tl.keys, n = K.length;
  const uu = Math.min(1, Math.max(0, u));
  let i = 0;
  while (i < n - 2 && uu >= K[i + 1].u) i++;
  const a = K[i], b = K[i + 1];
  const t = b.u > a.u ? Math.min(1, Math.max(0, (uu - a.u) / (b.u - a.u))) : 1, e = ease(t);
  out.hA = a.h; out.hB = b.h; out.t = e;
  for (let j = 0; j < 3; j++) { out.oA[j] = a.o[j]; out.oB[j] = b.o[j]; }
  out.m = uu >= b.u ? b.m : a.m;
  out.x = a.x + (b.x - a.x) * e;
  for (let j = 0; j < 6; j++) out.g[j] = a.g[j] + (b.g[j] - a.g[j]) * e;
  out.p = a.p + (b.p - a.p) * e;
  out.goneAt = -1;
  for (let j = 0; j <= i; j++) if (K[j].m === MS.GONE && (j === 0 || K[j - 1].m !== MS.GONE)) out.goneAt = K[j].u;
  return out;
}

// ── TPS (rig R6 tanpa siku): jangkar tangan kiri → sudut bahu kiri. rel = relatif pose pegang (x ditambah ke sudut bidik), selain
//    itu absolut (lengan di samping badan). z = ayun lengan ke DALAM (ke garis tengah badan; Euler XYZ: rotasi Y hanya memuntir balok).
export interface TpsArm { readonly rel: boolean; readonly x: number; readonly z: number }
const TA = (rel: boolean, x: number, z: number): TpsArm => ({ rel, x, z });
const TPS_REST = TA(true, 0, 0);
const TPS_VEST = TA(false, 0.25, -0.15);
const TPS_COVER = TA(true, 0.3, 0.85);
const TPS_MAG = TA(true, -0.35, 0.9), TPS_MAG_TOP = TA(true, 0.2, 0.85), TPS_MAG_PISTOL = TA(true, -0.3, 0.55), TPS_MAG_BREAK = TA(true, 0, 0.8);
const TPS_CHARGE: Readonly<Record<ChargeKind, TpsArm>> = {
  side: TA(true, -0.1, 1.0), left: TA(true, 0, 0.55), rear: TA(true, 0.25, 0.75), top: TA(true, 0.15, 0.8), bolt: TA(true, 0.05, 1.0),
  slide: TA(true, 0, 0.5), none: TA(true, 0, 0.6),
};
/** Sudut bahu kiri TPS untuk jangkar `anchor` (AN) pada gaya & tuas reload (konstanta — tanpa alokasi). */
export function tpsArm(style: ReloadStyle, charge: ChargeKind, anchor: number): TpsArm {
  if (anchor === AN.MAG) return style === 'top' || style === 'clip' ? TPS_MAG_TOP : style === 'pistol' || style === 'grip' ? TPS_MAG_PISTOL
    : style === 'break' ? TPS_MAG_BREAK : TPS_MAG;
  if (anchor === AN.VEST) return TPS_VEST;
  if (anchor === AN.CHARGE) return TPS_CHARGE[charge];
  if (anchor === AN.COVER) return TPS_COVER;
  return TPS_REST;
}

/** Rekaman killcam (satu angka per frame): progres reload, + 2 bila reload kosong; −1 = tidak reload. */
export const encodeReload = (p: number, empty: boolean) => (p >= 0 && empty ? p + 2 : p);
export const decodeReloadP = (v: number) => (v >= 2 ? v - 2 : v);

/** Cue yang dilewati antara progres u0 (tidak termasuk) dan u1 (termasuk); `out` diisi ulang (tanpa alokasi). u0 < 0 = awal reload. */
export function cuesBetween(tl: Timeline, u0: number, u1: number, out: ReloadCue[]): number {
  out.length = 0;
  for (let i = 0; i < tl.cues.length; i++) { const q = tl.cues[i]; if (q.u > u0 && q.u <= u1) out.push(q.c); }
  return out.length;
}
