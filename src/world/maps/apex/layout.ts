// src/world/maps/apex/layout.ts — denah APEX SKYPORT: pangkalan helipad di puncak pencakar langit di atas lautan awan senja (adaptasi
// dokumen pengguna "Blueprint Map Apex Skyport", 2026-11-30 — layout orisinal). Map TDM + Bomb Mission 5v5, 3 elevasi:
//   Tier 1 Y −5  Hangar Reaktor (zona B) — ruang industri cekung, 2 pilar inti reaktor cyan, kontainer, catwalk Y 0 + 2 tangga
//   Tier 2 Y  0  dek utama: bunker spawn, Helipad "A-01" (zona A) dengan pesawat VTOL yang kabinnya bisa dimasuki
//   Tier 3 Y +6  Menara ATC (Barat) + Kantor Operasi (Timur) dengan kaca panoramik destruktibel, dihubungkan Glass Skybridge
// DATA DITULIS DALAM "D2" = koordinat dokumen × 2 di XZ (Merah/Barat = −X, Biru/Timur = +X, Utara = +Z menara, Selatan = −Z hangar),
// lalu DIPUTAR +90° terhadap Y ke koordinat game: (x, z)_game = (z, −x)_D2 → Merah di Z positif, Biru di Z negatif (konvensi wajib),
// menara di +X, hangar di −X. Putaran (bukan cermin) menjaga arah tangga & handedness.
// Penyesuaian atas dokumen (permintaan pengguna: "kalau ada perhitungan yang salah langsung perbaiki"):
//  - UKURAN ×2 di XZ (tinggi tetap): 88 × 60 dokumen ≈ Meridian lama yang dinilai pengguna "terlalu kecil, cepat ketemu musuh, C4 tidak
//    terpakai" → kini 176 × 120 u (±63 × 43 m, sekelas Candi Arunika/Lembah Lonceng). Tinggi, pita cover, lompat, plafon, ruang kepala
//    5.4 & semua drop tetap. Prop (peti, barrier) tetap ukuran asli di posisi × 2; tangga 2× lebih panjang (33.7° → 18.4°).
//  - High ground di dokumen cuma milik Merah (Menara ATC di Barat; Biru harus lari 2× lebih jauh lewat skybridge) → ditambah KANTOR
//    OPERASI di ujung Timur skybridge (gambar referensi helipad memang memperlihatkan gedung di ujung skybridge) = cermin fungsi ATC.
//  - Tumpang-tindih dokumen diperbaiki: dek W/E menimpa dinding & ruang Hangar B, tangga B_STAIR menembus catwalk (dibuat ulang
//    menyusuri dinding samping hangar, sesuai gambar hangar), ruang di bawah catwalk 4.4 u (karakter 5.0 tersangkut → kini padat),
//    VTOL_NOSE_ROOF memadukan kokpit & atap (dipisah), kaca ATC 8.4…11.8 menyisakan celah ke atap (kini sampai 12).
//  - Edge nav dokumen "ATC → helipad lewat kaca pecah" mustahil: konsol 2.4 u > lompat 1.383 + langkah 0.6 → kaca pecah = jalur tembak saja.
//  - Matahari dokumen (+65, 38, +22) setelah putaran menyilaukan satu tim → matahari senja TEPAT di sisi hangar (−X game, z = 0).
//  - Bomb Mission di map simetris: dokumen memajukan bertahan hanya 4 u (0.5 s) → bertahan memakai slot khusus di dek Timur
//    (MapDef.bombSpawnSlots) agar sempat memegang zona (tests/apex.test.ts mengukur rasio jarak).
//  - Pagar keliling 1.2 + dinding tak terlihat grup BARRIER sampai Y 17 (karakter/granat/C4 tidak jatuh ke awan; peluru tembus).
// Tinggi pelindung patuh GDD §4.4: ≤ 2.4, 4.0, ≥ 5.6 relatif lantainya (pita terlarang 2.95–3.75 & 4.25–5.05).
import type { SurfaceMaterial } from '../../../core/EventBus';
import { distToBoxXZ, stairFrame, stairHeightAt, type Box, type Cat, type SpawnFloor, type Stair, type Style } from '../../MapData';
import type { BreakableDef } from '../../Breakables';

/** Lantai: hangar reaktor, dek, kabin VTOL, tier 3 (menara & skybridge). */
export const AP_Y = { pit: -5, deck: 0, cabin: 0.3, tier: 6, slabBot: 5.4 } as const;
export const AP_LEVELS = [-5, 0, 0.3, 6] as const;

// ───────────────────────── transform D2 → game
/** Titik D2 → game: (x, z) → (z, −x). */
export const toGame = (x: number, z: number): [number, number] => [z, -x];
/** Titik game → D2 (kebalikan): (x, z) → (−z, x). */
export const toD2 = (x: number, z: number): [number, number] => [-z, x];
/** Putaran D2 → game untuk Geo (rotY three.js +90°: x' = z, z' = −x). */
export const D2_ROT_Y = Math.PI / 2;

/** Baris balok D2: [id, kategori, gaya, x0, x1, y0, y1, z0, z1]. */
type Row = [string, Cat, Style, number, number, number, number, number, number];
const rowBox = ([id, cat, style, x0, x1, y0, y1, z0, z1]: Row): Box => ({ id, cat, style, min: [z0, y0, -x1], max: [z1, y1, -x0] });
/** Balok D2 (sebelum putaran) — dipakai builder visual yang menggambar dalam D2 lalu memutar seluruh geometri. */
export interface D2Box { id: string; cat: Cat; style: Style; x: [number, number]; y: [number, number]; z: [number, number] }

const ROWS: Row[] = [
  // ── massa dek (Y −6…0): semua lantai Y 0 kecuali lubang Hangar B (X −46…46, Z −58…−30) & parit terowongan
  ['G_N', 'shell', 'x_mass', -88, 88, -6, 0, -22, 60],
  ['G_CAT', 'shell', 'x_mass', -46, 46, -6, 0, -30, -22],
  ['G_WM', 'shell', 'x_mass', -88, -48, -6, 0, -48, -22],
  ['G_EM', 'shell', 'x_mass', 48, 88, -6, 0, -48, -22],
  ['G_WT', 'shell', 'x_mass', -88, -70, -6, 0, -56, -48],
  ['G_ET', 'shell', 'x_mass', 70, 88, -6, 0, -56, -48],
  ['G_WS', 'shell', 'x_mass', -88, -48, -6, 0, -60, -56],
  ['G_ES', 'shell', 'x_mass', 48, 88, -6, 0, -60, -56],
  ['TR_W', 'shell', 'x_mass', -70, -48, -6, -5, -56, -48],
  ['TR_E', 'shell', 'x_mass', 48, 70, -6, -5, -56, -48],
  ['PIT', 'shell', 'x_mass', -46, 46, -6, -5, -58, -30],
  // lantai ambang pintu terowongan di dalam tebal dinding hangar (X ±46…±48) — dulu tidak ada: strip 2 u bolong ke void
  ['DOOR_FL_W', 'shell', 'x_mass', -48, -46, -6, -5, -56, -48],
  ['DOOR_FL_E', 'shell', 'x_mass', 46, 48, -6, -5, -56, -48],

  // ── HANGAR REAKTOR (zona B): dinding −5…8.2, pintu terowongan di dinding samping (Z −56…−48, Y −5…1), dinding Utara di atas dek
  //    dengan 3 pintu ke helipad (X −34…−26, −8…8, 26…34; tinggi 6), atap 7.6…8.2 dengan 2 skylight di atas pilar reaktor
  ['HW_S', 'wall', 'x_hangar', -48, 48, -6, 8.2, -60, -58],
  ['HW_W1', 'wall', 'x_hangar', -48, -46, -6, 8.2, -58, -56],
  ['HW_WL', 'wall', 'x_lintel', -48, -46, 1, 8.2, -56, -48],
  ['HW_W2', 'wall', 'x_hangar', -48, -46, -6, 8.2, -48, -30],
  ['HW_WS2', 'wall', 'x_hangar', -48, -46, -6, 0, -30, -24],       // pintu samping Barat ke ujung catwalk (Y 0…6)
  ['HW_WL2', 'wall', 'x_lintel', -48, -46, 6, 8.2, -30, -24],
  ['HW_W3', 'wall', 'x_hangar', -48, -46, -6, 8.2, -24, -22],
  ['HW_E1', 'wall', 'x_hangar', 46, 48, -6, 8.2, -58, -56],
  ['HW_EL', 'wall', 'x_lintel', 46, 48, 1, 8.2, -56, -48],
  ['HW_E2', 'wall', 'x_hangar', 46, 48, -6, 8.2, -48, -30],
  ['HW_ES2', 'wall', 'x_hangar', 46, 48, -6, 0, -30, -24],         // pintu samping Timur
  ['HW_EL2', 'wall', 'x_lintel', 46, 48, 6, 8.2, -30, -24],
  ['HW_E3', 'wall', 'x_hangar', 46, 48, -6, 8.2, -24, -22],
  ['HW_N1', 'wall', 'x_hangar', -46, -34, 0, 7.6, -24, -22],
  ['HW_NL1', 'wall', 'x_lintel', -34, -26, 6, 7.6, -24, -22],
  ['HW_N2', 'wall', 'x_hangar', -26, -8, 0, 7.6, -24, -22],
  ['HW_NL2', 'wall', 'x_lintel', -8, 8, 6, 7.6, -24, -22],
  ['HW_N3', 'wall', 'x_hangar', 8, 26, 0, 7.6, -24, -22],
  ['HW_NL3', 'wall', 'x_lintel', 26, 34, 6, 7.6, -24, -22],
  ['HW_N4', 'wall', 'x_hangar', 34, 46, 0, 7.6, -24, -22],
  ['HR_1', 'wall', 'x_roof', -46, 46, 7.6, 8.2, -58, -50],
  ['HR_2', 'wall', 'x_roof', -46, 46, 7.6, 8.2, -38, -22],
  ['HR_3', 'wall', 'x_roof', -46, -28, 7.6, 8.2, -50, -38],
  ['HR_4', 'wall', 'x_roof', -12, 12, 7.6, 8.2, -50, -38],
  ['HR_5', 'wall', 'x_roof', 28, 46, 7.6, 8.2, -50, -38],
  // catwalk Utara (Y 0, di dalam hangar): pagar 1.2 di tepi lubang, celah drop X −10…10 (drop 5 u = 0 damage)
  ['CAT_RW', 'rail', 'x_rail', -40, -21, 0, 1.2, -30, -29.7],
  ['CAT_RW2', 'rail', 'x_rail', -19, -10, 0, 1.2, -30, -29.7],
  ['CAT_RE2', 'rail', 'x_rail', 10, 19, 0, 1.2, -30, -29.7],
  ['CAT_RE', 'rail', 'x_rail', 21, 40, 0, 1.2, -30, -29.7],
  // sekat baja catwalk → 3 balkon (Barat: tangga + pintu samping, tengah: celah drop, Timur): memutus garis 176 u sepanjang catwalk
  ['CAT_PW', 'wall', 'x_hangar', -21, -19, 0, 7.6, -30, -24],
  ['CAT_PE', 'wall', 'x_hangar', 19, 21, 0, 7.6, -30, -24],
  // matras pendaratan drop (garis hazard) — juga balok sasaran drop bot (MapDef.dropSpec)
  ['B_DROP_MAT', 'prop', 'x_mat', -6, 6, -5, -4.96, -38, -32],
  // pelindung lantai hangar
  ['B_STK_W', 'cover', 'x_contB', -40, -32, -5, 3, -58, -54],
  ['B_STK_E', 'cover', 'x_contO', 32, 40, -5, 3, -58, -54],
  ['B_CON_W', 'cover', 'x_contO', -36, -28, -5, -1, -37, -34],
  ['B_CON_E', 'cover', 'x_contB', 28, 36, -5, -1, -37, -34],
  ['B_BAR_W', 'cover', 'x_barrier', -12, -8, -5, -2.6, -40.6, -39.4],
  ['B_BAR_E', 'cover', 'x_barrier', 8, 12, -5, -2.6, -40.6, -39.4],
  ['B_GEN', 'cover', 'x_gen', -3, 3, -5, 0.6, -58, -54.5],
  ['B_TS_W', 'cover', 'x_crateG', -16, -12, -5, 0.6, -58, -54],
  ['B_TS_E', 'cover', 'x_crateG', 12, 16, -5, 0.6, -58, -54],
  ['B_IBC', 'cover', 'x_ibc', 5, 8, -5, -1, -57, -54],
  ['B_CR_W', 'cover', 'x_crate', -25, -22, -5, -2.6, -56, -53],
  ['B_CR_E', 'cover', 'x_crate', 22, 25, -5, -2.6, -35, -32],

  // ── terowongan servis Barat Daya & Tenggara (parit ber-ramp Y 0 → −5, tembok 4.0 di atas dek, separuh bawah beratap)
  ['TP_WN', 'wall', 'x_parapet', -70, -48, 0, 4, -48, -46],
  ['TP_WS', 'wall', 'x_parapet', -70, -48, 0, 4, -60, -56],
  ['TRF_W', 'wall', 'x_roof', -62, -48, 3.4, 4, -56, -48],
  ['TP_EN', 'wall', 'x_parapet', 48, 70, 0, 4, -48, -46],
  ['TP_ES', 'wall', 'x_parapet', 48, 70, 0, 4, -60, -56],
  ['TRF_E', 'wall', 'x_roof', 48, 62, 3.4, 4, -56, -48],

  // ── BUNKER KOMANDO MERAH (Barat, X −88…−60, Z −24…24; plafon 8.4, atap 9): 3 pintu (depan X −60 Z −5…5, Utara & Selatan X −70…−63);
  //    barikade 7.0 di dalam pintu depan + sekat 7.0 di dalam pintu samping (lorong menyerong ke aula slot) → slot tak terlihat dari luar
  ['RB_BK', 'spawn', 'x_wallR', -88, -87, 0, 8.4, -24, 24],
  ['RB_N1', 'spawn', 'x_wallR', -87, -70, 0, 8.4, 23, 24],
  ['RB_NL', 'spawn', 'x_lintel', -70, -63, 6, 8.4, 23, 24],
  ['RB_N2', 'spawn', 'x_wallR', -63, -60, 0, 8.4, 23, 24],
  ['RB_S1', 'spawn', 'x_wallR', -87, -70, 0, 8.4, -24, -23],
  ['RB_SL', 'spawn', 'x_lintel', -70, -63, 6, 8.4, -24, -23],
  ['RB_S2', 'spawn', 'x_wallR', -63, -60, 0, 8.4, -24, -23],
  ['RB_F1', 'spawn', 'x_wallR', -61, -60, 0, 8.4, -23, -5],
  ['RB_FL', 'spawn', 'x_lintel', -61, -60, 6, 8.4, -5, 5],
  ['RB_F2', 'spawn', 'x_wallR', -61, -60, 0, 8.4, 5, 23],
  ['RB_ROOF', 'spawn', 'x_roof', -88, -60, 8.4, 9, -24, 24],
  ['RB_NB', 'spawn', 'x_wallR', -80, -61, 0, 7, 15, 16],
  ['RB_SB', 'spawn', 'x_wallR', -80, -61, 0, 7, -16, -15],
  ['RB_BAR', 'cover', 'x_barr', -67.5, -66, 0, 7, -10, 10],
  ['RB_TBL', 'cover', 'x_table', -77, -73, 0, 2.4, -2.5, 2.5],
  // ── GUDANG LOGISTIK BIRU (Timur, cermin X)
  ['BB_BK', 'spawn', 'x_wallB', 87, 88, 0, 8.4, -24, 24],
  ['BB_N1', 'spawn', 'x_wallB', 70, 87, 0, 8.4, 23, 24],
  ['BB_NL', 'spawn', 'x_lintel', 63, 70, 6, 8.4, 23, 24],
  ['BB_N2', 'spawn', 'x_wallB', 60, 63, 0, 8.4, 23, 24],
  ['BB_S1', 'spawn', 'x_wallB', 70, 87, 0, 8.4, -24, -23],
  ['BB_SL', 'spawn', 'x_lintel', 63, 70, 6, 8.4, -24, -23],
  ['BB_S2', 'spawn', 'x_wallB', 60, 63, 0, 8.4, -24, -23],
  ['BB_F1', 'spawn', 'x_wallB', 60, 61, 0, 8.4, -23, -5],
  ['BB_FL', 'spawn', 'x_lintel', 60, 61, 6, 8.4, -5, 5],
  ['BB_F2', 'spawn', 'x_wallB', 60, 61, 0, 8.4, 5, 23],
  ['BB_ROOF', 'spawn', 'x_roof', 60, 88, 8.4, 9, -24, 24],
  ['BB_NB', 'spawn', 'x_wallB', 61, 80, 0, 7, 15, 16],
  ['BB_SB', 'spawn', 'x_wallB', 61, 80, 0, 7, -16, -15],
  ['BB_BAR', 'cover', 'x_barr', 66, 67.5, 0, 7, -10, 10],
  ['BB_RACK', 'cover', 'x_rack', 73, 77, 0, 2.4, -2.5, 2.5],

  // ── dek pendekat Barat & Timur (X ±40…±60): truk tangki di depan pintu bunker (memutus garis pandang helipad ↔ pintu), peti
  ['AW_TRK', 'cover', 'x_truck', -53, -49, 0, 5.6, -8, 4],
  ['AW_CAB', 'cover', 'x_cab', -53, -49, 0, 4, 4, 8],
  ['AW_CR1', 'cover', 'x_crate', -47, -44, 0, 4, 13, 16],
  ['AW_CR2', 'cover', 'x_crate', -59, -56, 0, 2.4, -21, -18],
  ['AW_CR3', 'cover', 'x_crateG', -44, -41, 0, 4, -20, -17],
  ['AE_TRK', 'cover', 'x_truck', 49, 53, 0, 5.6, -8, 4],
  ['AE_CAB', 'cover', 'x_cab', 49, 53, 0, 4, 4, 8],
  ['AE_CR1', 'cover', 'x_crate', 44, 47, 0, 4, 13, 16],
  ['AE_CR2', 'cover', 'x_crate', 56, 59, 0, 2.4, -21, -18],
  ['AE_CR3', 'cover', 'x_crateG', 41, 44, 0, 4, -20, -17],

  // ── HELIPAD "A-01" (X −40…40, Z −22…26) + VTOL tiltrotor (kokpit menghadap Barat, ramp kargo ke Timur)
  ['VT_FL', 'prop', 'x_vtol', -7, 16, 0, 0.3, -3.6, 7.6],
  ['VT_WS', 'wall', 'x_vtol', -7, 16, 0.3, 5.5, -3.6, -2.8],
  ['VT_WN1', 'wall', 'x_vtol', -7, -2, 0.3, 5.5, 6.8, 7.6],
  ['VT_WN2', 'wall', 'x_vtol', 4, 16, 0.3, 5.5, 6.8, 7.6],
  ['VT_RF', 'wall', 'x_vtol', -7, 16, 5.5, 6, -3.6, 7.6],
  ['VT_WING', 'wall', 'x_vtol', -2, 7, 6, 6.8, -15, 19],
  ['VT_FIN', 'wall', 'x_vtol', 13, 16, 6, 9.6, 1, 3],
  ['VT_STAB', 'wall', 'x_vtol', 13, 17, 9.6, 10, -5, 9],
  ['VT_CR', 'cover', 'x_crate', -6, -3, 0.3, 2.7, 2.5, 5.5],
  ['VT_STK', 'cover', 'x_crate', 5, 8, 0.3, 5.5, 3.8, 6.8],        // kargo setinggi kabin: garis ramp ↔ pintu samping terputus
  ['A_BW', 'cover', 'x_barrier', -29.6, -28.4, 0, 2.4, -3, 5],
  ['A_BE', 'cover', 'x_barrier', 28.4, 29.6, 0, 2.4, -3, 5],
  ['A_BS1', 'cover', 'x_barrier', -15, -9, 0, 2.4, -18.6, -17.4],
  ['A_BS2', 'cover', 'x_barrier', 13, 19, 0, 2.4, -18.6, -17.4],
  ['A_CNW', 'cover', 'x_crate', -32, -29, 0, 4, 15, 18],
  ['A_CNE', 'cover', 'x_crate', 29, 32, 0, 4, 15, 18],
  ['A_CSW', 'cover', 'x_crate', -24.5, -21.5, 0, 4, -13.5, -10.5],
  ['A_CSE', 'cover', 'x_crate', 23.5, 26.5, 0, 4, -13.5, -10.5],
  // tambahan (helipad x2 terlalu terbuka): tumpukan kargo di sudut, mobil tangki di depan pintu tengah hangar, unit daya darat
  ['A_STK_SW', 'cover', 'x_contB', -39, -34, 0, 5.6, -21, -17],
  ['A_STK_SE', 'cover', 'x_contO', 34, 39, 0, 5.6, -21, -17],
  ['A_STK_NW', 'cover', 'x_contO', -39, -34, 0, 5.6, 19, 26],
  ['A_STK_NE', 'cover', 'x_contB', 34, 39, 0, 5.6, 19, 26],
  ['A_BOWSER', 'cover', 'x_truck', 4, 12, 0, 5.6, -16, -12],
  ['A_GPU', 'cover', 'x_gen', -1, 5, 0, 4, 13, 16],
  ['A_IBC_W', 'cover', 'x_ibc', -21, -18, 0, 4, -4, -1],
  ['A_IBC_E', 'cover', 'x_ibc', 17, 20, 0, 4, 10, 13],

  // ── MENARA ATC (Barat, X −50…−22, Z 32…56, lantai Y 6 di atas dek — ruang bawah 5.4): pintu Barat (ramp NW) & Timur (skybridge),
  //    konsol radar 2.4 + 4 panel kaca destruktibel menghadap helipad, rak server 5.6, meja supervisor
  ['AT_FL', 'bridge', 'x_slab', -50, -22, 5.4, 6, 32, 56],
  ['AT_W1', 'wall', 'x_tower', -50, -49, 6, 12, 32, 40],
  ['AT_W2', 'wall', 'x_tower', -50, -49, 6, 12, 50, 56],
  ['AT_WL', 'wall', 'x_lintel', -50, -49, 11.6, 12, 40, 50],
  ['AT_N', 'wall', 'x_tower', -49, -23, 6, 12, 55, 56],
  ['AT_E1', 'wall', 'x_tower', -23, -22, 6, 12, 32, 40],
  ['AT_E2', 'wall', 'x_tower', -23, -22, 6, 12, 52, 56],
  ['AT_EL', 'wall', 'x_lintel', -23, -22, 11.6, 12, 40, 52],
  ['AT_CON', 'cover', 'x_console', -49, -23, 6, 8.4, 32, 33.8],
  ['AT_M1', 'wall', 'x_mullion', -42.8, -42.4, 8.4, 12, 32, 32.4],
  ['AT_M2', 'wall', 'x_mullion', -36.2, -35.8, 8.4, 12, 32, 32.4],
  ['AT_M3', 'wall', 'x_mullion', -29.6, -29.2, 8.4, 12, 32, 32.4],
  ['AT_ROOF', 'wall', 'x_roof', -51, -21, 12, 12.6, 31, 57],
  ['AT_SRV1', 'cover', 'x_server', -48.5, -45.5, 6, 11.6, 52, 55],
  ['AT_SRV2', 'cover', 'x_server', -26.5, -23.5, 6, 11.6, 52, 55],
  ['AT_DSK', 'cover', 'x_desk', -39, -33, 6, 8.4, 45, 48],
  ['AT_P1', 'pillar', 'x_pillar', -49.1, -47.9, 0, 5.4, 32.9, 34.1],
  ['AT_PIER', 'wall', 'x_tower', -38, -34, 0, 5.4, 30, 36],
  ['AT_P3', 'pillar', 'x_pillar', -24.1, -22.9, 0, 5.4, 32.9, 34.1],
  ['AT_P4', 'pillar', 'x_pillar', -49.1, -47.9, 0, 5.4, 53.9, 55.1],
  ['AT_P6', 'pillar', 'x_pillar', -24.1, -22.9, 0, 5.4, 53.9, 55.1],
  ['AT_CORE', 'wall', 'x_tower', -42, -30, 0, 5.4, 44, 56],
  // ── KANTOR OPERASI (Timur, cermin fungsi ATC): pintu Barat (skybridge) & Timur (ramp NE), meja operasi 2.4 + 4 panel kaca, loker 5.6
  ['OF_FL', 'bridge', 'x_slab', 22, 50, 5.4, 6, 32, 56],
  ['OF_W1', 'wall', 'x_tower', 22, 23, 6, 12, 32, 40],
  ['OF_W2', 'wall', 'x_tower', 22, 23, 6, 12, 52, 56],
  ['OF_WL', 'wall', 'x_lintel', 22, 23, 11.6, 12, 40, 52],
  ['OF_N', 'wall', 'x_tower', 23, 49, 6, 12, 55, 56],
  ['OF_E1', 'wall', 'x_tower', 49, 50, 6, 12, 32, 40],
  ['OF_E2', 'wall', 'x_tower', 49, 50, 6, 12, 50, 56],
  ['OF_EL', 'wall', 'x_lintel', 49, 50, 11.6, 12, 40, 50],
  ['OF_CON', 'cover', 'x_console', 23, 49, 6, 8.4, 32, 33.8],
  ['OF_M1', 'wall', 'x_mullion', 29.2, 29.6, 8.4, 12, 32, 32.4],
  ['OF_M2', 'wall', 'x_mullion', 35.8, 36.2, 8.4, 12, 32, 32.4],
  ['OF_M3', 'wall', 'x_mullion', 42.4, 42.8, 8.4, 12, 32, 32.4],
  ['OF_ROOF', 'wall', 'x_roof', 21, 51, 12, 12.6, 31, 57],
  ['OF_LK1', 'cover', 'x_locker', 23.5, 26.5, 6, 11.6, 52, 55],
  ['OF_LK2', 'cover', 'x_locker', 45.5, 48.5, 6, 11.6, 52, 55],
  ['OF_DSK', 'cover', 'x_desk', 33, 39, 6, 8.4, 45, 48],
  ['OF_P1', 'pillar', 'x_pillar', 22.9, 24.1, 0, 5.4, 32.9, 34.1],
  ['OF_PIER', 'wall', 'x_tower', 34, 38, 0, 5.4, 30, 36],
  ['OF_P3', 'pillar', 'x_pillar', 47.9, 49.1, 0, 5.4, 32.9, 34.1],
  ['OF_P4', 'pillar', 'x_pillar', 22.9, 24.1, 0, 5.4, 53.9, 55.1],
  ['OF_P6', 'pillar', 'x_pillar', 47.9, 49.1, 0, 5.4, 53.9, 55.1],
  ['OF_CORE', 'wall', 'x_tower', 30, 42, 0, 5.4, 44, 56],
  // ── GLASS SKYBRIDGE (X −22…22, Z 40…52, lantai 6, atap 11.6…12): kaca tahan peluru kedua sisi, 2 pintu tangga turun ke helipad
  ['SB_FL', 'bridge', 'x_slab', -22, 22, 5.4, 6, 40, 52],
  ['SB_RF', 'wall', 'x_roof', -22, 22, 11.6, 12, 40, 52],
  ['SB_GS1', 'wall', 'x_glassS', -22, -16, 6, 11.6, 40, 40.3],
  ['SB_GS2', 'wall', 'x_glassS', -8, 8, 6, 11.6, 40, 40.3],
  ['SB_GS3', 'wall', 'x_glassS', 16, 22, 6, 11.6, 40, 40.3],
  ['SB_GN', 'wall', 'x_glassS', -22, 22, 6, 11.6, 51.7, 52],
  ['SB_C1', 'cover', 'x_crate', -2, 2, 6, 11.6, 44.5, 47.5],
  ['SB_C2', 'cover', 'x_crate', -21, -18, 6, 8.4, 48, 51],
  ['SB_C3', 'cover', 'x_crate', 18, 21, 6, 8.4, 48, 51],

  // ── Utara (di bawah menara & skybridge, dek Barat Laut / Timur Laut)
  ['NW_CR1', 'cover', 'x_crate', -82, -79, 0, 4, 31, 34],
  ['NW_STK', 'cover', 'x_contB', -85, -79, 0, 5.6, 50, 55],
  ['NW_CR2', 'cover', 'x_crateG', -70, -67, 0, 2.4, 55, 58],
  ['NW_HV', 'cover', 'x_gen', -62, -56, 0, 5.6, 56.5, 59.6],
  ['NW_STK2', 'cover', 'x_contO', -50, -46, 0, 5.6, 26, 31],
  ['NE_CR1', 'cover', 'x_crate', 79, 82, 0, 4, 31, 34],
  ['NE_STK', 'cover', 'x_contO', 79, 85, 0, 5.6, 50, 55],
  ['NE_CR2', 'cover', 'x_crateG', 67, 70, 0, 2.4, 55, 58],
  ['NE_HV', 'cover', 'x_gen', 56, 62, 0, 5.6, 56.5, 59.6],
  ['NE_STK2', 'cover', 'x_contB', 46, 50, 0, 5.6, 26, 31],
  ['N_STK', 'cover', 'x_contB', 2, 7, 0, 5.6, 23, 35],
  ['SB_PIER', 'wall', 'x_tower', -2, 2, 0, 5.4, 40, 44],
  ['N_HV_W', 'cover', 'x_gen', -27, -21, 0, 5.6, 56.5, 59.6],
  ['N_HV_E', 'cover', 'x_gen', 21, 27, 0, 5.6, 56.5, 59.6],

  // ── Selatan (dek Barat Daya / Tenggara di luar hangar)
  ['SW_CR1', 'cover', 'x_crate', -62, -59, 0, 4, -45, -42],
  ['SW_GEN', 'cover', 'x_gen', -84, -79, 0, 5.6, -41, -36],
  ['SW_CR2', 'cover', 'x_crateG', -81, -78, 0, 2.4, -55, -52],
  ['SE_CR1', 'cover', 'x_crate', 59, 62, 0, 4, -45, -42],
  ['SE_GEN', 'cover', 'x_gen', 79, 84, 0, 5.6, -41, -36],
  ['SE_CR2', 'cover', 'x_crateG', 78, 81, 0, 2.4, -55, -52],

  // ── pagar keliling dek 1.2 (di tepi dek; di atasnya dinding BARRIER tak terlihat sampai Y 17)
  ['PR_N', 'rail', 'x_rail', -88, 88, 0, 1.2, 59.6, 60],
  ['PR_W1', 'rail', 'x_rail', -88, -87.6, 0, 1.2, 24, 59.6],
  ['PR_E1', 'rail', 'x_rail', 87.6, 88, 0, 1.2, 24, 59.6],
  ['PR_W2', 'rail', 'x_rail', -88, -87.6, 0, 1.2, -60, -24],
  ['PR_E2', 'rail', 'x_rail', 87.6, 88, 0, 1.2, -60, -24],
  ['PR_S1', 'rail', 'x_rail', -87.6, -70, 0, 1.2, -60, -59.6],
  ['PR_S2', 'rail', 'x_rail', 70, 87.6, 0, 1.2, -60, -59.6],
];

export const AP_D2: D2Box[] = ROWS.map(([id, cat, style, x0, x1, y0, y1, z0, z1]) => ({ id, cat, style, x: [x0, x1], y: [y0, y1], z: [z0, z1] }));

/** Pagar pengaman kuning (x_rail, D2): tiang 0.12 tiap ±2 u, rel atas setebal tapak, rel tengah — SATU sumber visual (emit.ts x_rail) &
 *  collider (STATIC; balok utuh = BARRIER → peluru & garis pandang lewat celah, permintaan pengguna 2026-12-01). Balok D2 [x0,x1,y0,y1,z0,z1];
 *  tag 'post' = tiang (tanpa muka bawah di visual). */
export function apRailParts(b: D2Box): { tag: 'post' | 'rail'; x: [number, number]; y: [number, number]; z: [number, number] }[] {
  const alongX = b.x[1] - b.x[0] >= b.z[1] - b.z[0], [x0, x1] = b.x, [z0, z1] = b.z, y0 = b.y[0], y1 = b.y[1];
  const out: ReturnType<typeof apRailParts> = [];
  const L0 = alongX ? x0 : z0, L1 = alongX ? x1 : z1, tm = alongX ? (z0 + z1) / 2 : (x0 + x1) / 2, n = Math.max(1, Math.round((L1 - L0) / 2));
  const part = (tag: 'post' | 'rail', l0: number, l1: number, ya: number, yb: number, t0: number, t1: number) =>
    out.push(alongX ? { tag, x: [l0, l1], y: [ya, yb], z: [t0, t1] } : { tag, x: [t0, t1], y: [ya, yb], z: [l0, l1] });
  for (let i = 0; i <= n; i++) {
    const l = Math.min(L1 - 0.06, Math.max(L0 + 0.06, L0 + (i / n) * (L1 - L0)));
    part('post', l - 0.06, l + 0.06, y0, y1, tm - 0.06, tm + 0.06);
  }
  part('rail', L0, L1, y1 - 0.1, y1, alongX ? z0 : x0, alongX ? z1 : x1);
  part('rail', L0, L1, y0 + 0.55, y0 + 0.63, tm - 0.04, tm + 0.04);
  return out;
}
export const AP_BOXES: Box[] = ROWS.map(rowBox);

// ───────────────────────── tangga / ramp (convexHull) — ditulis D2 lalu diputar
/** Ramp D2: naik sepanjang sumbu D2 `axis` dari `foot` (y0) ke `top` (y1); lebar = `cross` pada sumbu lain. */
export interface D2Stair { id: string; axis: 'x' | 'z'; cross: [number, number]; foot: number; top: number; y0: number; y1: number }
export const AP_D2_STAIRS: D2Stair[] = [
  // tangga Hangar B menyusuri dinding samping, naik ke Utara ke catwalk (5 u dalam 16 u = 17.4°)
  { id: 'R_BW', axis: 'z', cross: [-46, -40], foot: -46, top: -30, y0: -5, y1: 0 },
  { id: 'R_BE', axis: 'z', cross: [40, 46], foot: -46, top: -30, y0: -5, y1: 0 },
  // ramp terowongan servis turun ke hangar (5 u dalam 20 u = 14°)
  { id: 'R_TW', axis: 'x', cross: [-56, -48], foot: -50, top: -70, y0: -5, y1: 0 },
  { id: 'R_TE', axis: 'x', cross: [-56, -48], foot: 50, top: 70, y0: -5, y1: 0 },
  // ramp dek Barat Laut → pintu Barat Menara ATC & dek Timur Laut → pintu Timur Kantor Operasi (6 u dalam 18 u = 18.4°)
  { id: 'R_NW', axis: 'x', cross: [40, 50], foot: -68, top: -50, y0: 0, y1: 6 },
  { id: 'R_NE', axis: 'x', cross: [40, 50], foot: 68, top: 50, y0: 0, y1: 6 },
  // tangga helipad → pintu kaca skybridge (6 u dalam 18 u = 18.4°)
  { id: 'R_SKW', axis: 'z', cross: [-16, -8], foot: 22, top: 40, y0: 0, y1: 6 },
  { id: 'R_SKE', axis: 'z', cross: [8, 16], foot: 22, top: 40, y0: 0, y1: 6 },
  // ramp kargo VTOL (masuk mulus ke kabin Y 0.3)
  { id: 'R_VT', axis: 'x', cross: [-2.4, 6.4], foot: 23, top: 16, y0: 0, y1: 0.3 },
  // baji ambang pintu samping Utara kabin VTOL (0.3 u dalam 1.2 u = 14°). QA 2026-12-02: dulu ambang 0.3 tegak di bawah atap 5.5 tak
  // bisa dilangkahi — autostep Rapier butuh ruang kepala kapsul 5.0 + langkah 0.6 > 5.5, dan tepi 0.3 = lereng ±50° (> 45°) → pemain
  // berhenti di depan pintu, bot macet 1–5 s lalu melompat. Lantai kabin tetap 0.3 (test vector tanam dokumen (2, 0.3, 1) × 2).
  { id: 'R_VD', axis: 'z', cross: [-2, 4], foot: 8.8, top: 7.6, y0: 0, y1: 0.3 },
];
function stairToGame(s: D2Stair): Stair {
  if (s.axis === 'x') {
    // naik sepanjang X D2 → sepanjang Z game (z = −x); lebar D2 Z → X game
    return { id: s.id, x: [s.cross[0], s.cross[1]], zFoot: -s.foot, zTop: -s.top, openX: 0, yFoot: s.y0, yTop: s.y1 };
  }
  // naik sepanjang Z D2 → sepanjang X game (x = z); lebar D2 X → Z game [−x1, −x0]
  const z: [number, number] = [-s.cross[1], -s.cross[0]];
  return { id: s.id, x: [Math.min(s.foot, s.top), Math.max(s.foot, s.top)], zFoot: z[0], zTop: z[1], openX: 0, yFoot: s.y0, yTop: s.y1,
    alongX: { z, xFoot: s.foot, xTop: s.top } };
}
export const AP_STAIRS: Stair[] = AP_D2_STAIRS.map(stairToGame);

// ───────────────────────── bentuk cembung (collider convexHull; visual dibangun dari titik yang SAMA)
export interface ApHull { id: string; style: Style; pts: number[]; cover?: boolean }
/** Prisma tegak segi-n D2 (pusat cx, cz; jari-jari sudut r) → titik game. */
function prismPts(cx: number, cz: number, r: number, y0: number, y1: number, n: number, phase = Math.PI / n): number[] {
  const out: number[] = [];
  for (const y of [y0, y1]) for (let i = 0; i < n; i++) {
    const a = phase + (i / n) * Math.PI * 2, [gx, gz] = toGame(cx + Math.cos(a) * r, cz + Math.sin(a) * r);
    out.push(gx, y, gz);
  }
  return out;
}
/** Titik D2 [x, y, z, …] → game. */
const ptsToGame = (p: number[]): number[] => {
  const out: number[] = [];
  for (let i = 0; i < p.length; i += 3) { const [gx, gz] = toGame(p[i], p[i + 2]); out.push(gx, p[i + 1], gz); }
  return out;
};
/** Inti reaktor: oktagon (jari-jari sudut 3.9 → lebar 7.2) dari lantai hangar menembus skylight sampai Y 9.4. */
export const REACTORS: { id: string; x: number; z: number; r: number; y0: number; y1: number }[] = [
  { id: 'RC_W', x: -20, z: -44, r: 3.9, y0: -5, y1: 9.4 },
  { id: 'RC_E', x: 20, z: -44, r: 3.9, y0: -5, y1: 9.4 },
];
/** Nacelle mesin di ujung sayap VTOL (bawahnya 5.6: bisa dilewati berdiri). */
export const NACELLES: { id: string; x: number; z: number; r: number; y0: number; y1: number }[] = [
  { id: 'VT_NAC_S', x: 2.5, z: -14, r: 1.8, y0: 5.6, y1: 10.4 },
  { id: 'VT_NAC_N', x: 2.5, z: 18, r: 1.8, y0: 5.6, y1: 10.4 },
];
/** Hidung/kokpit VTOL (D2): penampang belakang menempel kabin (X −7), tengah X −11, ujung X −15. */
export const VTOL_NOSE: [number, number, number, number, number][] = [   // [x, z0, z1, y0, y1]
  [-7, -3.6, 7.6, 0, 6], [-11, -2.6, 6.6, 0.4, 5.4], [-15, 0.2, 3.8, 1.3, 4.0],
];
export const AP_HULLS: ApHull[] = [
  ...REACTORS.map(r => ({ id: r.id, style: 'x_hangar' as Style, pts: prismPts(r.x, r.z, r.r, r.y0, r.y1, 8) })),
  ...NACELLES.map(n => ({ id: n.id, style: 'x_vtol' as Style, pts: prismPts(n.x, n.z, n.r, n.y0, n.y1, 8) })),
  { id: 'VT_NOSE', style: 'x_vtol', pts: ptsToGame(VTOL_NOSE.flatMap(([x, z0, z1, y0, y1]) => [x, y0, z0, x, y0, z1, x, y1, z0, x, y1, z1])) },
];

// ───────────────────────── barrier beton jersey: profil dipakai visual (ekstrusi) DAN collider (convexHull)
/** Profil jersey [a melintang dari tengah, y dari kaki]: kaki tegak 0.35 lalu menyempit ke puncak 0.36·w. Dulu collider = kotak penuh
 *  tapak → sampai 0.38 u "udara padat" di atas lereng (peluru & granat tertahan di udara); kini collider = visual (aturan Steel Yard). */
export function jerseyProfile(w: number, h: number): [number, number][] {
  return [[w / 2, 0], [w / 2, 0.35], [w * 0.22, h - 0.05], [w * 0.18, h], [-w * 0.18, h], [-w * 0.22, h - 0.05], [-w / 2, 0.35], [-w / 2, 0]];
}
/** Angka bentuk bersama visual (emit.ts) & collider: truk tangki = bevel atas di dalam tapak; konsol = muka miring dari depan (z1, rendah)
 *  ke belakang dekat jendela (z0 + back, tinggi); meja = daun meja setebal `top` menjorok `inset` di atas badan. */
export const AP_SHAPE = { truckChamfer: 0.6, consoleSlope: 0.5, consoleBack: 0.4, deskInset: 0.2, deskTop: 0.25, handrail: 0.12 } as const;
/** Profil truk tangki [a melintang dari tengah, y dari kaki]: persegi penuh tapak, dua sudut atas dibevel. */
export function truckProfile(w: number, h: number): [number, number][] {
  const c = AP_SHAPE.truckChamfer;
  return [[-w / 2, 0], [w / 2, 0], [w / 2, h - c], [w / 2 - c, h], [-w / 2 + c, h], [-w / 2, h - c]];
}
/** Bentuk collider khusus balok D2 (null = balok penuh): hull = titik game, boxes = balok game. Dari angka yang SAMA dengan visual —
 *  dulu semua kotak penuh tapak: udara padat di atas lereng barrier (≤ 0.38 u) & bevel truk (0.6), baji di atas konsol miring (≤ 0.5),
 *  di bawah daun meja (0.2) → peluru/granat tertahan di udara, bekas tembakan melayang. */
export function apColShape(b: D2Box): { hulls: Float32Array[]; boxes: { min: [number, number, number]; max: [number, number, number] }[] } | null {
  const [x0, x1] = b.x, [y0, y1] = b.y, [z0, z1] = b.z, h = y1 - y0, alongZ = z1 - z0 > x1 - x0;
  const hull = (pts: [number, number, number][]) =>
    new Float32Array(pts.flatMap(([x, y, z]) => { const [gx, gz] = toGame(x, z); return [gx, y, gz]; }));
  /** Profil [a, y] melintang sumbu pendek, diekstrusi sepanjang sumbu panjang balok. */
  const extrude = (prof: [number, number][]) => {
    const pts: [number, number, number][] = [];
    if (alongZ) { const cx = (x0 + x1) / 2; for (const z of [z0, z1]) for (const [a, y] of prof) pts.push([cx + a, y0 + y, z]); }
    else { const cz = (z0 + z1) / 2; for (const x of [x0, x1]) for (const [a, y] of prof) pts.push([x, y0 + y, cz + a]); }
    return hull(pts);
  };
  const box = (ax0: number, ax1: number, ay0: number, ay1: number, az0: number, az1: number) =>
    ({ min: [az0, ay0, -ax1] as [number, number, number], max: [az1, ay1, -ax0] as [number, number, number] });
  switch (b.style) {
    case 'x_barrier': return { hulls: [extrude(jerseyProfile(alongZ ? x1 - x0 : z1 - z0, h))], boxes: [] };
    case 'x_truck': return { hulls: [extrude(truckProfile(alongZ ? x1 - x0 : z1 - z0, h))], boxes: [] };
    case 'x_console': {
      const S = AP_SHAPE.consoleSlope, B = AP_SHAPE.consoleBack, pts: [number, number, number][] = [];
      for (const x of [x0, x1]) for (const [z, y] of [[z0, y0], [z1, y0], [z1, y1 - S], [z0 + B, y1], [z0, y1]] as const) pts.push([x, y, z]);
      return { hulls: [hull(pts)], boxes: [] };
    }
    case 'x_desk': {
      const I = AP_SHAPE.deskInset, T = AP_SHAPE.deskTop;
      return { hulls: [], boxes: [box(x0 + I, x1 - I, y0, y1 - T, z0 + I, z1 - I), box(x0, x1, y1 - T, y1, z0, z1)] };
    }
  }
  return null;
}

// ───────────────────────── pagar miring (collider tipis + visual) di sisi terbuka tangga/ramp
export interface SlopedRail { a: [number, number, number]; b: [number, number, number] }
const RAIL_H = 1.1;
function railD2(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): SlopedRail {
  const [ax, az] = toGame(x0, z0), [bx, bz] = toGame(x1, z1);
  return { a: [ax, y0 + RAIL_H, az], b: [bx, y1 + RAIL_H, bz] };
}
export const AP_SLOPED_RAILS: SlopedRail[] = [
  railD2(-39.9, -5, -46, -39.9, 0, -30), railD2(39.9, -5, -46, 39.9, 0, -30),       // sisi dalam tangga hangar
  railD2(-68, 0, 40.1, -50, 6, 40.1), railD2(-68, 0, 49.9, -50, 6, 49.9),           // ramp ATC
  railD2(68, 0, 40.1, 50, 6, 40.1), railD2(68, 0, 49.9, 50, 6, 49.9),               // ramp Kantor Operasi
  railD2(-15.9, 0, 22, -15.9, 6, 40), railD2(-8.1, 0, 22, -8.1, 6, 40),            // tangga skybridge Barat
  railD2(8.1, 0, 22, 8.1, 6, 40), railD2(15.9, 0, 22, 15.9, 6, 40),                // tangga skybridge Timur
];

/** Dinding tak terlihat keliling (grup BARRIER: menahan karakter/granat/benda lepas; peluru & garis pandang tembus). */
export const AP_BARRIERS: { min: [number, number, number]; max: [number, number, number] }[] = ([
  [-89, 89, -61, -60], [-89, 89, 60, 61], [-89, -88, -60, 60], [88, 89, -60, 60],
] as const).map(([x0, x1, z0, z1]) => { const b = rowBox(['bar', 'wall', 'hidden', x0, x1, -6, 17, z0, z1]); return { min: b.min, max: b.max }; });

/** Panel kaca panoramik destruktibel (80 HP, dokumen §6.1) — 4 di Menara ATC + 4 di Kantor Operasi. Urutan = indeks jaringan. */
export const AP_GLASS: BreakableDef[] = ([
  ['GL_A1', -49, -42.8], ['GL_A2', -42.4, -36.2], ['GL_A3', -35.8, -29.6], ['GL_A4', -29.2, -23],
  ['GL_B1', 23, 29.2], ['GL_B2', 29.6, 35.8], ['GL_B3', 36.2, 42.4], ['GL_B4', 42.8, 49],
] as const).map(([id, x0, x1]) => { const b = rowBox([id, 'wall', 'hidden', x0, x1, 8.4, 12, 32, 32.4]); return { id, min: b.min, max: b.max, hp: 80 }; });

/** Batas area bermain (game): X −60…60, Z −88…88. */
export const AP_BOUNDS = { x: [-60, 60] as [number, number], z: [-88, 88] as [number, number] };

// ───────────────────────── spawn — TDM simetris di dalam bunker (5 slot per tim); Bomb Mission: bertahan ('blue') maju ke dek Timur
const slotsD2 = (pts: [number, number][]): [number, number, number][] => pts.map(([x, z]) => { const [gx, gz] = toGame(x, z); return [gx, 0, gz]; });
export const AP_SPAWNS: Record<'blue' | 'red', Record<SpawnFloor, [number, number, number][]>> = {
  red: { upper: [], ground: slotsD2([[-84, -10], [-84, -5], [-84, 0], [-84, 5], [-84, 10]]) },
  blue: { upper: [], ground: slotsD2([[84, -10], [84, -5], [84, 0], [84, 5], [84, 10]]) },
};
/** Bomb Mission: kelompok bertahan muncul di dek Timur antara gudang & helipad (lihat tests/apex.test.ts: rasio jarak ke zona). */
export const AP_BOMB_SPAWNS: Partial<Record<'blue' | 'red', Record<SpawnFloor, [number, number, number][]>>> = {
  blue: { upper: [], ground: slotsD2([[45.5, -20], [56, -12], [56, 12], [45.5, 20], [57, 0]]) },
};
/** Merah (D2 menghadap +X) → game menghadap −Z (yaw 0); Biru → +Z (yaw π). */
export const AP_SPAWN_YAW: Record<'blue' | 'red', number> = { blue: Math.PI, red: 0 };

// ───────────────────────── zona bom (AABB pemicu tanam) & titik tanam bot
export interface ApSite { id: 'A' | 'B'; min: [number, number, number]; max: [number, number, number]; botPlant: [number, number, number] }
const siteD2 = (id: 'A' | 'B', x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, p: [number, number, number]): ApSite => {
  const b = rowBox([id, 'wall', 'hidden', x0, x1, y0, y1, z0, z1]), [px, pz] = toGame(p[0], p[2]);
  return { id, min: b.min, max: b.max, botPlant: [px, p[1], pz] };
};
export const AP_SITES: readonly ApSite[] = [
  // A: kabin VTOL + landasan di sekitarnya (sisi Timur ramp kargo); bot menanam di DALAM kabin (aman dari ATC)
  siteD2('A', -10, 22, 0, 5.5, -11, 13, [4, 0.3, 2]),
  // B: lantai hangar di antara 2 pilar reaktor, digeser ke sisi bertahan (Timur) — map simetris TDM
  siteD2('B', -4, 18, -5, -1, -55, -39, [7, -5, -47]),
];

// ───────────────────────── nama area (radar) & permukaan
export function apZoneName(x: number, y: number, z: number): string {
  const [dx, dz] = toD2(x, z), ax = Math.abs(dx), E = dx > 0;
  if (ax >= 60 && dz > -24 && dz < 24 && y < 9) return E ? 'Gudang Logistik' : 'Bunker Komando';
  if (y > 5 && dz > 31 && dz < 57) {
    if (ax < 22) return 'Skybridge Kaca';
    if (ax <= 51) return E ? 'Kantor Operasi' : 'Menara ATC';
  }
  if (dz < -30 && ax < 46 && y < -0.5) return 'Hangar Reaktor (B)';
  if (dz < -22 && ax < 46) return 'Catwalk Hangar';
  if (y < -0.3 && ax >= 46) return E ? 'Terowongan Tenggara' : 'Terowongan Barat Daya';
  if (dz <= -24) return E ? 'Dek Tenggara' : 'Dek Barat Daya';
  if (ax < 40 && dz > -22 && dz < 26) {
    if (dx > -7.5 && dx < 16.5 && dz > -3.6 && dz < 7.6 && y < 5) return 'Kabin VTOL (A)';
    return 'Helipad A-01';
  }
  if (dz >= 26) {
    if (ax < 22) return 'Lorong Utara';
    if (ax <= 50) return 'Bawah Menara';
    return E ? 'Dek Timur Laut' : 'Dek Barat Laut';
  }
  return E ? 'Dek Timur' : 'Dek Barat';
}

const STYLE_SURF: Partial<Record<Style, SurfaceMaterial>> = {
  x_crate: 'wood', x_crateG: 'wood', x_table: 'metal', x_rack: 'metal', x_barrier: 'tile', x_parapet: 'tile', x_mat: 'carpet',
  x_glassS: 'glass', x_mullion: 'metal', x_desk: 'wood', x_cart: 'metal',
};
const FLOORISH = new Set<Style>(['x_mass']);
const OBJECTS = AP_BOXES.filter(b => !FLOORISH.has(b.style));
const STAIR_FRAMES = AP_STAIRS.map(s => ({ s, f: stairFrame(s) }));
/** Lantai area (D2): helipad & catwalk drop = aspal/beton ('tile'), lantai hangar = beton, dek/grating/menara = logam. */
function floorSurf(dx: number, dz: number, y: number): SurfaceMaterial {
  if (y < -4) return 'tile';                                             // lantai beton hangar & dasar terowongan
  if (y > 5) return 'metal';                                             // grating menara & skybridge
  if (Math.abs(dx) < 40 && dz > -22 && dz < 26) return 'tile';          // aspal helipad
  return 'metal';                                                        // pelat dek baja
}
/** Permukaan di titik: benda yang disentuh → materialnya (bawaan logam); tangga logam; lantai sesuai area. */
export function apSurfaceAt(x: number, y: number, z: number): SurfaceMaterial {
  for (const b of OBJECTS) {
    if (y < b.min[1] - 0.05 || y > b.max[1] + 0.05 || distToBoxXZ(b, x, z) > 0.05) continue;
    return STYLE_SURF[b.style] ?? 'metal';
  }
  for (const { f } of STAIR_FRAMES) {
    if (x < f.x[0] - 0.05 || x > f.x[1] + 0.05 || z < f.z[0] - 0.05 || z > f.z[1] + 0.05) continue;
    if (Math.abs(y - stairHeightAt(f, x, z)) < 0.6) return 'metal';
  }
  const [dx, dz] = toD2(x, z);
  return floorSurf(dx, dz, y);
}

// ───────────────────────── latihan, kamera menu, probe pantulan
const P = (x: number, y: number, z: number, m = false): [number, number, number, boolean] => { const [gx, gz] = toGame(x, z); return [gx, y, gz, m]; };
/** Mode Latihan: dummy Merah di semua elevasi (helipad, kabin VTOL, hangar, catwalk, menara, skybridge, terowongan). */
export const AP_PRACTICE: [number, number, number, boolean][] = [
  P(-30, 0, 10), P(4, 0.3, 2), P(0, -5, -47), P(-25, 0, -27), P(-36, 6, 44), P(36, 6, 44), P(-5, 6, 46),
  P(-60, -2.5, -52), P(-75, 0, -38), P(-75, 0, 38), P(-16, 0, -11, true), P(26, 0, 8, true),
];
/** Kamera menu: orbit di atas helipad memandang VTOL, menara & skybridge. */
export const AP_MENU_CAM: { look: [number, number, number]; rx: number; rz: number; y: number } = (() => {
  const [lx, lz] = toGame(0, 4);
  return { look: [lx, 9, lz], rx: 46, rz: 40, y: 24 };
})();
/** CubeCamera pantulan: udara di atas helipad. */
export const AP_ENV_PROBE: [number, number, number] = (() => { const [x, z] = toGame(-20, 0); return [x, 9, z]; })();
