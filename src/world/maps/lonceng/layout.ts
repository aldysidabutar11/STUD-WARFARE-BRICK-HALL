// src/world/maps/lonceng/layout.ts — denah LEMBAH LONCENG: desa pegunungan bersalju di malam Natal (map Bomb Mission ke-3, desain bebas
// Claude atas permintaan pengguna 2026-11-29: "se-kreatif & se-epic mungkin, unsur Natal & salju, ukuran seperti Candi Arunika").
// Layout orisinal. Utara = +Z (penyerang babak 1 / slot 'red': peron stasiun "Ekspres Natal"), Selatan = −Z (bertahan / slot 'blue':
// Pondok Kayu). Barat = −X.
//  • Peta dibelah SUNGAI BEKU (Z 4…16, es Y −3, tebing batu + langkan): 3 jembatan melengkung (Batu di Barat, Lonceng di tengah, kayu
//    beratap di Timur; geladak Y 3, kolong 5.5 → jalur sungai menerus di bawahnya) + 4 tangga sungai berbordes.
//  • Utara sungai: stasiun (2 lorong), alun-alun stasiun dengan komidi putar, PASAR NATAL (kios, piramida Natal, rumah roti jahe),
//    deret rumah; jalur Barat "Hutan Pinus" (stasiun lift ski), jalur Timur "Gelanggang Es".
//  • Selatan sungai: ALUN-ALUN dengan POHON NATAL RAKSASA (memotong garis pandang tengah) & kandang Natal; deret toko; jalur Barat ke
//    plaza katedral, jalur Timur "Jalan Pabrik".
//  • Zona A "Katedral" (barat daya, DALAM RUANG): pintu utama Utara, pintu Timur (A-pendek), pintu sakristi Selatan; nave berpilar,
//    bangku, panggung altar 1.5; menara lonceng 36 u.
//  • Zona B "Bengkel Sinterklas" (tenggara): panggung kayu 1.5 beratap dengan kereta luncur raksasa, 4 tangga, aula bengkel, nutcracker.
//  • Tengah selatan: Jalan Lilin (lorong ke spawn bertahan) + Gang Roti Jahe (penghubung A-pendek ↔ tengah ↔ B).
// Area main 120 × 160 u (±43 × 58 m) = Candi Arunika. Tinggi pelindung patuh GDD §4.4 RELATIF lantainya (sungai −3, tanah 0, panggung
// 1.5, geladak jembatan 3).
import type { SurfaceMaterial } from '../../../core/EventBus';
import { makeRng } from '../../../core/Rng';
import { hashStr } from '../steelyard/visual/geo';
import { vnoise } from '../steelyard/visual/textures';
import { distToBoxXZ, stairFrame, stairHeightAt, type Box, type Cat, type SpawnFloor, type Stair, type Style } from '../../MapData';

/** Baris balok: [id, kategori, gaya, x0, x1, y0, y1, z0, z1]. */
type Row = [string, Cat, Style, number, number, number, number, number, number];

/** Lantai: es sungai, tanah, panggung (altar katedral & panggung bengkel), geladak jembatan. */
export const LC_Y = { river: -3, floor: 0, stage: 1.5, deck: 3 } as const;
export const LC_LEVELS = [-3, 0, 1.5, 3] as const;

/** Bangunan bertingkat: tiap tingkat = balok menyempit [y0, y1, sisip −X, sisip +X, sisip −Z, sisip +Z] dari tapak dasar. */
function tiers(id: string, cat: Cat, style: Style, x0: number, x1: number, z0: number, z1: number,
  levels: [number, number, number, number, number, number][]): Row[] {
  return levels.map(([y0, y1, a, b, c, d], i): Row => [`${id}_${i + 1}`, cat, style, x0 + a, x1 - b, y0, y1, z0 + c, z1 - d]);
}

// ───────────────────────── pohon pinus (batang = balok, daun = 3 kerucut terpancung convexHull — visual dari kerucut yang SAMA)
/** [id, x, z, tinggi puncak]. Rok daun bawah ≥ 1.8 u dari dinding/ramp/tebing ATAU menempel penuh (tanpa celah sempit tempat kapsul
 *  terjepit di bawah rok daun — terukur: bot macet di celah 1.2 u antara ramp Jembatan Kayu & pinus). */
export const LC_PINES: [string, number, number, number][] = [
  // Hutan Pinus (Barat, utara sungai)
  ['PN_W1', -54.5, 58.5, 12], ['PN_W2', -46, 58, 10], ['PN_W3', -54, 45, 13],
  // Jalan Katedral (Barat, selatan sungai)
  ['PN_W6', -54.5, -12, 12], ['PN_W7', -44, -10, 10],
  // Gelanggang Es & Jalan Pabrik (Timur) — PN_E1 & PN_E3 menempel tebing Timur
  ['PN_E1', 58, 60, 9], ['PN_E3', 57.5, 21.5, 9], ['PN_E4', 43, -14, 10.5],
];
/** Jari-jari dasar daun pinus (y 1.5) dari tinggi. */
export const pineRadius = (h: number) => 0.3 * h;
/** Jumlah sisi kerucut daun pinus & pohon Natal raksasa — SATU angka untuk hull collider dan rok daun visual (emit.ts pineSkirt): dulu
 *  pohon raksasa hull 16-gon vs visual 24-gon (selisih ±0.07 u di antara titik sudut). */
export const PINE_SEG = 10, TREE_SEG = 24;
/** Tiga tingkat daun pinus: [y0, y1, r0, r1] (kerucut terpancung, saling menumpuk seperti rok). */
export function pineTiers(h: number): [number, number, number, number][] {
  const y0 = 1.5, H = h - y0, R = pineRadius(h);
  return [[y0, y0 + 0.46 * H, R, 0.42 * R], [y0 + 0.3 * H, y0 + 0.74 * H, 0.74 * R, 0.28 * R], [y0 + 0.58 * H, h, 0.5 * R, 0.04]];
}

const ROWS: Row[] = [
  // ── batas: tanah (berlubang sungai), dasar sungai, tebing gunung Barat/Timur/Selatan, tanggul salju di belakang kereta
  ['GROUND_N', 'shell', 'l_ground', -64, 64, -4, 0, 16, 84],
  ['GROUND_S', 'shell', 'l_ground', -64, 64, -4, 0, -84, 4],
  ['RIVER_BED', 'shell', 'l_river', -64, 64, -4, -3, 4, 16],
  ['OUT_W', 'shell', 'l_cliff', -64, -60, 0, 14, -84, 84],
  ['OUT_W_R', 'shell', 'l_bank', -64, -60, -3, 0, 4, 16],
  ['OUT_E', 'shell', 'l_cliff', 60, 64, 0, 14, -84, 84],
  ['OUT_E_R', 'shell', 'l_bank', 60, 64, -3, 0, 4, 16],
  ['OUT_S', 'shell', 'l_cliff', -60, 60, 0, 14, -84, -80],
  ['OUT_N', 'shell', 'l_embank', -60, 60, 0, 9, 80, 84],

  // ── Spawn Merah "Stasiun" (peron X −40…40, Z 62…75): gedung stasiun (2 lorong 8 u), papan jadwal di belakang lorong, gerbang
  //    Barat & Timur (menara 8 u dalam) dengan papan penghalang di dalamnya → slot tidak terlihat dari luar; kereta = tembok Utara
  ['ST_W', 'wall', 'l_station', -40, -16, 0, 9, 54, 62],
  ['ST_C', 'wall', 'l_station', -8, 8, 0, 9, 54, 62],
  ['ST_E', 'wall', 'l_station', 16, 40, 0, 9, 54, 62],
  ['ST_LW', 'wall', 'l_lintel', -16, -8, 7, 9, 54, 62],
  ['ST_LE', 'wall', 'l_lintel', 8, 16, 7, 9, 54, 62],
  ...tiers('ST_CLOCK', 'wall', 'l_clock', -4, 4, 55, 61, [[9, 18, 0, 0, 0, 0], [18, 21, 0.6, 0.6, 0.6, 0.6]]),
  ['RS_CANOPY', 'wall', 'l_canopy', -36, 36, 7, 7.4, 62, 67.5],
  ['RS_AL_S', 'spawn', 'l_board', -20, 20, 0, 6, 65, 66],
  ['RS_W1', 'spawn', 'l_wall', -42, -40, 0, 8, 62, 64],
  ['RS_GT_W1', 'spawn', 'l_gate', -48, -40, 0, 10, 64, 66],
  ['RS_GT_W2', 'spawn', 'l_gate', -48, -40, 0, 10, 70, 72],
  ['RS_GL_W', 'spawn', 'l_lintel', -48, -40, 7, 10, 66, 70],
  ['RS_W2', 'spawn', 'l_wall', -42, -40, 0, 8, 72, 75],
  ['RS_AL_W', 'spawn', 'l_board', -37, -36, 0, 6, 64.5, 71.5],
  ['RS_E1', 'spawn', 'l_wall', 40, 42, 0, 8, 62, 64],
  ['RS_GT_E1', 'spawn', 'l_gate', 40, 48, 0, 10, 64, 66],
  ['RS_GT_E2', 'spawn', 'l_gate', 40, 48, 0, 10, 70, 72],
  ['RS_GL_E', 'spawn', 'l_lintel', 40, 48, 7, 10, 66, 70],
  ['RS_E2', 'spawn', 'l_wall', 40, 42, 0, 8, 72, 75],
  ['RS_AL_E', 'spawn', 'l_board', 36, 37, 0, 6, 64.5, 71.5],

  // ── kereta "Ekspres Natal" (Z 75…80): gerbong belakang, 3 gerbong penumpang, tender, lokomotif uap; bogie di bawah badan gerbong
  ['TR_CORNER_W', 'wall', 'l_snowwall', -60, -55, 0, 6, 75, 80],
  ['TR_CAB_B1', 'wall', 'l_bogie', -54, -50.5, 0, 1, 75.6, 79.4],
  ['TR_CAB_B2', 'wall', 'l_bogie', -49.5, -46, 0, 1, 75.6, 79.4],
  ['TR_CAB', 'wall', 'l_carR', -55, -45, 1, 6.2, 75, 80],
  ['TR_CAB_CUP', 'wall', 'l_carR', -52, -48, 7.2, 8.4, 76.2, 78.8],
  ['TR_C3_B1', 'wall', 'l_bogie', -42.5, -38.5, 0, 1, 75.6, 79.4],
  ['TR_C3_B2', 'wall', 'l_bogie', -28.5, -24.5, 0, 1, 75.6, 79.4],
  ['TR_C3', 'wall', 'l_carG', -43.5, -23.5, 1, 6.2, 75, 80],
  ['TR_C2_B1', 'wall', 'l_bogie', -21, -17, 0, 1, 75.6, 79.4],
  ['TR_C2_B2', 'wall', 'l_bogie', -7, -3, 0, 1, 75.6, 79.4],
  ['TR_C2', 'wall', 'l_carR', -22, -2, 1, 6.2, 75, 80],
  ['TR_C1_B1', 'wall', 'l_bogie', 0.5, 4.5, 0, 1, 75.6, 79.4],
  ['TR_C1_B2', 'wall', 'l_bogie', 14.5, 18.5, 0, 1, 75.6, 79.4],
  ['TR_C1', 'wall', 'l_carG', -0.5, 19.5, 1, 6.2, 75, 80],
  ['TR_TD_B', 'wall', 'l_bogie', 21.6, 28.4, 0, 1, 75.6, 79.4],
  ['TR_TD', 'wall', 'l_tender', 21, 29, 1, 5.2, 75, 80],
  ['TR_LO_CH', 'wall', 'l_loco', 30, 48, 0, 1.4, 75.6, 79.4],
  ['TR_LO_CAB', 'wall', 'l_loco', 30, 36, 1.4, 7, 75, 80],
  ['TR_LO_CABR', 'wall', 'l_loco', 29.6, 36.4, 7, 7.6, 75, 80],
  ['TR_LO_RUN', 'wall', 'l_loco', 36, 48, 1.4, 2, 75, 80],
  ['TR_LO_LAMP', 'wall', 'l_loco', 47.4, 48.4, 6.3, 7.3, 77, 78],
  ['TR_CORNER_E', 'wall', 'l_snowwall', 50, 60, 0, 6, 75, 80],

  // ── Hutan Pinus (Barat, utara sungai) & deret rumah pemisah pasar ↔ jalur samping (gang Z 34…40)
  ['W_HOUSE_N', 'wall', 'l_house', -38, -28, 0, 7, 40, 54],
  ['W_HOUSE_S', 'wall', 'l_house', -38, -28, 0, 7, 16, 34],
  ['E_HOUSE_N', 'wall', 'l_house', 28, 38, 0, 7, 40, 54],
  ['E_HOUSE_S', 'wall', 'l_house', 28, 38, 0, 7, 16, 34],
  ['W_LIFT', 'wall', 'l_hut', -60, -52, 0, 6, 30, 38],
  ['W_LOGS', 'cover', 'l_log', -47, -42, 0, 2.4, 34, 36.4],
  ['W_LAMP_1', 'pillar', 'l_lamp', -39, -38.4, 0, 5.6, 46.7, 47.3],
  ['W_LAMP_2', 'pillar', 'l_lamp', -59.2, -58.6, 0, 5.6, 12.6 + 6, 13.2 + 6],

  // ── Gelanggang Es (Timur, utara sungai): papan rink 1.2 (celah Utara & Selatan), patung es, gubuk sewa sepatu
  ['RINK_N1', 'rail', 'l_rink', 42, 47, 0, 1.2, 47.5, 48],
  ['RINK_N2', 'rail', 'l_rink', 51, 56, 0, 1.2, 47.5, 48],
  ['RINK_S1', 'rail', 'l_rink', 42, 47, 0, 1.2, 28, 28.5],
  ['RINK_S2', 'rail', 'l_rink', 51, 56, 0, 1.2, 28, 28.5],
  ['RINK_W', 'rail', 'l_rink', 42, 42.5, 0, 1.2, 28.5, 47.5],
  ['RINK_E', 'rail', 'l_rink', 55.5, 56, 0, 1.2, 28.5, 47.5],
  ['ICE_SWAN', 'cover', 'l_icesc', 45, 47.4, 0, 2.4, 33, 35.4],
  ['ICE_DEER', 'cover', 'l_icesc', 50.6, 53, 0, 4, 40, 42.4],
  ['E_HUT', 'wall', 'l_hut', 45, 51, 0, 5.6, 52, 56],
  ['E_KIOSK', 'cover', 'l_kiosk', 57, 59.4, 0, 2.4, 52, 55],
  ['E_LAMP_1', 'pillar', 'l_lamp', 38.4, 39, 0, 5.6, 46.7, 47.3],

  // ── Pasar Natal & alun-alun stasiun (X −28…28, Z 16…54): piramida Natal, kios (meja 2.4 + atap), rumah roti jahe, peti hadiah
  ...tiers('MK_PYR', 'wall', 'l_pyramid', -3, 3, 29, 35, [[0, 2.4, 0, 0, 0, 0], [2.4, 7, 0.6, 0.6, 0.6, 0.6], [7, 10, 1.2, 1.2, 1.2, 1.2],
    [10, 12.4, 1.9, 1.9, 1.9, 1.9]]),
  ['K_W1', 'cover', 'l_stall', -25, -19, 0, 2.4, 44, 47],
  ['K_W1_R', 'wall', 'l_stallroof', -25, -19, 4.6, 5, 44, 47],
  ['K_W2', 'cover', 'l_stall', -25, -19, 0, 2.4, 26, 29],
  ['K_W2_R', 'wall', 'l_stallroof', -25, -19, 4.6, 5, 26, 29],
  ['K_W3', 'cover', 'l_stall', -14, -9, 0, 2.4, 37, 40],
  ['K_W3_R', 'wall', 'l_stallroof', -14, -9, 4.6, 5, 37, 40],
  ['K_E1', 'cover', 'l_stall', 19, 25, 0, 2.4, 42, 45],
  ['K_E1_R', 'wall', 'l_stallroof', 19, 25, 4.6, 5, 42, 45],
  ['K_E2', 'cover', 'l_stall', 19, 25, 0, 2.4, 25, 28],
  ['K_E2_R', 'wall', 'l_stallroof', 19, 25, 4.6, 5, 25, 28],
  ['MK_GINGER', 'wall', 'l_ginger', 9, 15, 0, 5.6, 34, 40],
  ['MK_CR1', 'cover', 'l_crate', -15, -12, 0, 4, 24.5, 27.5],
  ['MK_CR2', 'cover', 'l_gift', 17, 20, 0, 4, 46, 49],

  // ── Sungai beku: langkan tepi Utara (Z 16…16.6) & Selatan (Z 3.4…4), bordes tangga sungai, jembatan, perahu & bongkah es
  ['BAL_N1', 'rail', 'l_balus', -60, -54, 0, 1, 16, 16.6],
  ['BAL_N2', 'rail', 'l_balus', -46, -38, 0, 1, 16, 16.6],
  ['BAL_N3A', 'rail', 'l_balus', -28, -19, 0, 1, 16, 16.6],
  ['BAL_N3', 'rail', 'l_balus', -15, -6, 0, 1, 16, 16.6],
  ['BAL_N4', 'rail', 'l_balus', 6, 28, 0, 1, 16, 16.6],
  ['BAL_N5A', 'rail', 'l_balus', 38, 40, 0, 1, 16, 16.6],
  ['BAL_N6', 'rail', 'l_balus', 52, 60, 0, 1, 16, 16.6],
  ['BAL_S1', 'rail', 'l_balus', -60, -54, 0, 1, 3.4, 4],
  ['BAL_S2', 'rail', 'l_balus', -46, -44, 0, 1, 3.4, 4],
  ['BAL_S2A', 'rail', 'l_balus', -40, -38, 0, 1, 3.4, 4],
  ['BAL_S3', 'rail', 'l_balus', -28, -6, 0, 1, 3.4, 4],
  ['BAL_S4', 'rail', 'l_balus', 6, 15, 0, 1, 3.4, 4],
  ['BAL_S4A', 'rail', 'l_balus', 19, 28, 0, 1, 3.4, 4],
  ['BAL_S5', 'rail', 'l_balus', 38, 44, 0, 1, 3.4, 4],
  ['BAL_S6', 'rail', 'l_balus', 52, 60, 0, 1, 3.4, 4],
  ['LND_NW', 'mass', 'l_landing', -19, -15, -3, 0, 13, 16],
  ['LND_SE', 'mass', 'l_landing', 15, 19, -3, 0, 4, 7],
  ['LND_SW', 'mass', 'l_landing', -44, -40, -3, 0, 4, 7],
  ['LND_NE', 'mass', 'l_landing', 40, 44, -3, 0, 13, 16],
  // Jembatan Batu (Barat)
  ['BR_W_DECK', 'bridge', 'l_bridge', -54, -46, 2.5, 3, 4, 16],
  ['BR_W_PW', 'rail', 'l_parapet', -54, -53.4, 3, 4, 4, 16],
  ['BR_W_PE', 'rail', 'l_parapet', -46.6, -46, 3, 4, 4, 16],
  ['BR_W_PIER', 'wall', 'l_pier', -53.5, -46.5, -3, 2.5, 9, 11],
  // Jembatan Lonceng (tengah): gapura lonceng di tengah geladak
  ['BR_C_DECK', 'bridge', 'l_bridge', -6, 6, 2.5, 3, 4, 16],
  ['BR_C_PW', 'rail', 'l_parapet', -6, -5.4, 3, 4, 4, 16],
  ['BR_C_PE', 'rail', 'l_parapet', 5.4, 6, 3, 4, 4, 16],
  ['BR_C_PIER', 'wall', 'l_pier', -5.5, 5.5, -3, 2.5, 9, 11],
  ['BR_C_POSTW', 'pillar', 'l_arch', -6, -5.4, 4, 10.5, 9.5, 10.5],
  ['BR_C_POSTE', 'pillar', 'l_arch', 5.4, 6, 4, 10.5, 9.5, 10.5],
  ['BR_C_ARCH', 'wall', 'l_arch', -6, 6, 10.5, 11.5, 9.5, 10.5],
  // Jembatan Kayu Beratap (Timur): dinding setengah 2.4 + tiang + atap
  ['BR_E_DECK', 'bridge', 'l_wbridge', 44, 52, 2.5, 3, 4, 16],
  ['BR_E_WW', 'cover', 'l_wbridge', 44, 44.6, 3, 5.4, 4, 16],
  ['BR_E_WE', 'cover', 'l_wbridge', 51.4, 52, 3, 5.4, 4, 16],
  ['BR_E_P1W', 'pillar', 'l_wpost', 44, 44.6, 5.4, 8.6, 4, 4.6],
  ['BR_E_P2W', 'pillar', 'l_wpost', 44, 44.6, 5.4, 8.6, 9.7, 10.3],
  ['BR_E_P3W', 'pillar', 'l_wpost', 44, 44.6, 5.4, 8.6, 15.4, 16],
  ['BR_E_P1E', 'pillar', 'l_wpost', 51.4, 52, 5.4, 8.6, 4, 4.6],
  ['BR_E_P2E', 'pillar', 'l_wpost', 51.4, 52, 5.4, 8.6, 9.7, 10.3],
  ['BR_E_P3E', 'pillar', 'l_wpost', 51.4, 52, 5.4, 8.6, 15.4, 16],
  ['BR_E_ROOF', 'wall', 'l_wroof', 43.5, 52.5, 8.6, 9, 3.5, 16.5],
  ['BR_E_PIER', 'wall', 'l_pier', 44.5, 51.5, -3, 2.5, 9, 11],
  // isi sungai (tinggi relatif es −3 = 5.6 → memotong garis pandang sepanjang sungai di tiap pita Z yang tidak tertutup pilar
  // jembatan): tongkang beku bertambat di tebing + lempeng es tegak; air terjun beku di ujung Barat
  ['RV_BARGE_W', 'cover', 'l_boat', -18, -10, -3, 2.6, 4, 7],
  ['RV_BARGE_E', 'cover', 'l_boat', 10, 18, -3, 2.6, 13, 16],
  ['RV_ICE1', 'cover', 'l_ice', -37, -34, -3, 2.6, 11, 16],
  ['RV_ICE2', 'cover', 'l_ice', 34, 37, -3, 2.6, 4, 9],
  ['RV_ICEFALL', 'wall', 'l_icefall', -60, -57, -3, 12, 5, 15],

  // ── Alun-alun Natal (X −28…28, Z −30…4): pohon Natal raksasa (pot 14 × 14), kandang Natal (terbuka ke Timur), kios, kereta salju
  ['SQ_TREE', 'cover', 'l_planter', -7, 7, 0, 2.4, -23, -9],
  ['SQ_STB_B', 'wall', 'l_stable', -25, -24.4, 0, 5.6, -16, -8],
  ['SQ_STB_N', 'wall', 'l_stable', -24.4, -17, 0, 5.6, -8.6, -8],
  ['SQ_STB_S', 'wall', 'l_stable', -24.4, -17, 0, 5.6, -16, -15.4],
  ['SQ_MANGER', 'cover', 'l_manger', -23, -21, 0, 1.2, -13, -11],
  ['SQ_K1', 'cover', 'l_stall', 18, 24, 0, 2.4, -14, -11],
  ['SQ_K1_R', 'wall', 'l_stallroof', 18, 24, 4.6, 5, -14, -11],
  ['SQ_K2', 'cover', 'l_stall', -24, -18, 0, 2.4, -27, -24],
  ['SQ_K2_R', 'wall', 'l_stallroof', -24, -18, 4.6, 5, -27, -24],
  ['SQ_SLEIGH', 'cover', 'l_sleigh', 14, 20, 0, 2.4, -26, -23],

  // ── deret toko selatan (pemisah alun-alun ↔ jalur samping), atap beragam
  ['W_SHOP_1', 'wall', 'l_shop', -38, -28, 0, 8, -8, 4],
  ['W_SHOP_2', 'wall', 'l_shop', -38, -28, 0, 9.5, -22, -8],
  ['W_SHOP_3', 'wall', 'l_shop', -38, -28, 0, 7.5, -36, -22],
  ['E_SHOP_1', 'wall', 'l_shop', 28, 38, 0, 9, -10, 4],
  ['E_SHOP_2', 'wall', 'l_shop', 28, 38, 0, 7.5, -22, -10],
  ['E_SHOP_3', 'wall', 'l_shop', 28, 38, 0, 8.5, -36, -22],

  // ── Jalan Katedral (Barat, selatan sungai) & Plaza Katedral: menara lonceng, air mancur beku (hull), kereta salju
  ...tiers('CT', 'wall', 'l_ctower', -60, -54, -36, -30, [[0, 16, 0, 0, 0, 0], [16, 23, 0.4, 0.4, 0.4, 0.4], [23, 24.2, 0.1, 0.1, 0.1, 0.1]]),
  ['WS_SLEIGH', 'cover', 'l_sleigh', -46, -41, 0, 2.4, -20.4, -18],
  ['WS_LOGS', 'cover', 'l_log', -58, -54, 0, 2.4, -22, -19.6],
  ['WS_LAMP', 'pillar', 'l_lamp', -39.6, -39, 0, 5.6, -24.3, -23.7],

  // ── Zona A "Katedral" (X −60…−38, Z −60…−36): dinding 1.5, pintu utama Utara (X −52…−46), pintu Timur (Z −51…−47), pintu sakristi
  //    Selatan (X −58.5…−54.5); 6 pilar, 4 bangku, bilik pengakuan, panggung altar 1.5 + tangga, meja altar, mimbar
  ['CAT_N1', 'wall', 'l_cath', -60, -52, 0, 12, -37.5, -36],
  ['CAT_N2', 'wall', 'l_cath', -46, -38, 0, 12, -37.5, -36],
  ['CAT_NL', 'wall', 'l_cathL', -52, -46, 7.5, 12, -37.5, -36],
  ['CAT_W', 'wall', 'l_cath', -60, -58.5, 0, 12, -58.5, -37.5],
  ['CAT_E1', 'wall', 'l_cath', -39.5, -38, 0, 12, -47, -37.5],
  ['CAT_E2', 'wall', 'l_cath', -39.5, -38, 0, 12, -58.5, -51],
  ['CAT_EL', 'wall', 'l_cathL', -39.5, -38, 6, 12, -51, -47],
  ['CAT_S0', 'wall', 'l_cath', -60, -58.5, 0, 12, -60, -58.5],
  ['CAT_SL', 'wall', 'l_cathL', -58.5, -54.5, 6, 12, -60, -58.5],
  ['CAT_S1', 'wall', 'l_cath', -54.5, -38, 0, 12, -60, -58.5],
  ['CAT_COL_1', 'pillar', 'l_column', -53.5, -52.5, 0, 12, -42, -41],
  ['CAT_COL_2', 'pillar', 'l_column', -45.5, -44.5, 0, 12, -42, -41],
  ['CAT_COL_3', 'pillar', 'l_column', -53.5, -52.5, 0, 12, -47, -46],
  ['CAT_COL_4', 'pillar', 'l_column', -45.5, -44.5, 0, 12, -47, -46],
  ['CAT_COL_5', 'pillar', 'l_column', -53.5, -52.5, 0, 12, -53, -52],
  ['CAT_COL_6', 'pillar', 'l_column', -45.5, -44.5, 0, 12, -53, -52],
  ['CAT_PEW_1', 'cover', 'l_pew', -52, -50, 0, 1.2, -42.4, -41.6],
  ['CAT_PEW_2', 'cover', 'l_pew', -48, -46, 0, 1.2, -42.4, -41.6],
  ['CAT_PEW_3', 'cover', 'l_pew', -52, -50, 0, 1.2, -45.4, -44.6],
  ['CAT_PEW_4', 'cover', 'l_pew', -48, -46, 0, 1.2, -45.4, -44.6],
  ['CAT_CONF', 'cover', 'l_confess', -58.5, -56.5, 0, 4, -45, -41],
  ['CAT_ALTAR', 'mass', 'l_altar', -54, -44, 0, 1.5, -58.5, -54],
  ['CAT_TABLE', 'cover', 'l_altartable', -50.5, -47.5, 1.5, 2.7, -57.5, -56],
  ['CAT_PULPIT', 'cover', 'l_pulpit', -43.5, -41.5, 0, 2.4, -57.5, -55.5],

  // ── A-pendek (X −38…−20 di selatan deret toko) & jalur sakristi (Z −64…−60)
  ['AS_CART', 'cover', 'l_cart', -32, -28, 0, 2.4, -41, -38.6],
  ['AS_TREES', 'cover', 'l_treelot', -27, -22, 0, 2.4, -58, -55],
  ['AS_CRATES', 'cover', 'l_crate', -35.5, -32.5, 0, 4, -57, -54],

  // ── tengah selatan: blok toko roti jahe & kantor pos, Jalan Lilin (X −5…5), Gang Roti Jahe (Z −50…−44), kios cokelat panas
  ['CB_W1', 'wall', 'l_shop', -20, -5, 0, 9, -44, -30],
  ['CB_W2', 'wall', 'l_shop', -20, -5, 0, 9, -64, -50],
  ['CB_WL', 'wall', 'l_lintel', -20, -5, 6.5, 9, -50, -44],
  ['CB_E1', 'wall', 'l_shop', 5, 20, 0, 9, -44, -30],
  ['CB_E2', 'wall', 'l_shop', 5, 20, 0, 9, -64, -50],
  ['CB_EL', 'wall', 'l_lintel', 5, 20, 6.5, 9, -50, -44],
  ['CC_ARCH', 'wall', 'l_arch', -5, 5, 7, 9.5, -32, -30],
  ['CC_KIOSK', 'cover', 'l_kiosk', -1.2, 1.2, 0, 2.4, -48.2, -45.8],
  ['CC_CANOPY', 'wall', 'l_canopy', -5, 5, 6.5, 7, -50, -44],
  ['CC_CR1', 'cover', 'l_gift', -4.5, -2, 0, 2.4, -38, -35.5],
  ['CC_CR2', 'cover', 'l_gift', 2, 4.5, 0, 4, -59, -56.5],

  // ── Jalan Pabrik (Timur, selatan sungai): tumpukan peti hadiah, gerobak
  ['ES_GIFT1', 'cover', 'l_gift', 54, 57, 0, 4, -12, -9],
  ['ES_GIFT2', 'cover', 'l_gift', 40.5, 43.5, 0, 2.4, -25, -22],
  ['ES_CART', 'cover', 'l_cart', 50, 55, 0, 2.4, -30, -27.6],
  ['ES_LAMP', 'pillar', 'l_lamp', 39, 39.6, 0, 5.6, 1.2 - 6, 1.8 - 6],

  // ── Zona B "Bengkel Sinterklas" (tenggara): panggung kayu 1.5 (X 34…50, Z −52…−40) beratap di 6 tiang, kereta luncur raksasa +
  //    2 rusa, aula bengkel (X 54…60), 2 nutcracker raksasa mengapit tangga Barat, peti hadiah, ban berjalan
  ['B_STAGE', 'mass', 'l_stage', 34, 50, 0, 1.5, -52, -40],
  ['B_COL_1', 'pillar', 'l_column', 35, 36, 1.5, 8, -51, -50],
  ['B_COL_2', 'pillar', 'l_column', 48, 49, 1.5, 8, -51, -50],
  ['B_COL_3', 'pillar', 'l_column', 35, 36, 1.5, 8, -42, -41],
  ['B_COL_4', 'pillar', 'l_column', 48, 49, 1.5, 8, -42, -41],
  ['B_ROOF', 'wall', 'l_stroof', 33, 51, 8, 8.6, -53, -39],
  ['B_SLEIGH', 'cover', 'l_sleigh', 38.5, 46.5, 1.5, 3.9, -47.5, -44.5],
  ['B_DEER', 'cover', 'l_reindeer', 47, 49.5, 1.5, 3.9, -46.6, -45.4],
  ['B_HALL', 'wall', 'l_workshop', 54, 60, 0, 10, -64, -50],
  ['B_CHIM', 'wall', 'l_chimney', 56, 58, 10, 15.5, -58, -56],
  ['B_NUT1', 'cover', 'l_nut', 27.6, 29.4, 0, 2.2, -52.4, -50.6],
  ...tiers('B_NUT1T', 'wall', 'l_nut', 27.6, 29.4, -52.4, -50.6, [[2.2, 4.6, 0.1, 0.1, 0.1, 0.1], [4.6, 5.6, 0.3, 0.3, 0.3, 0.3], [5.6, 6.6, 0.35, 0.35, 0.35, 0.35]]),
  ['B_NUT2', 'cover', 'l_nut', 27.6, 29.4, 0, 2.2, -41.4, -39.6],
  ...tiers('B_NUT2T', 'wall', 'l_nut', 27.6, 29.4, -41.4, -39.6, [[2.2, 4.6, 0.1, 0.1, 0.1, 0.1], [4.6, 5.6, 0.3, 0.3, 0.3, 0.3], [5.6, 6.6, 0.35, 0.35, 0.35, 0.35]]),
  ['B_GIFT1', 'cover', 'l_gift', 22, 25, 0, 2.4, -58.6, -56.2],
  ['B_GIFT2', 'cover', 'l_gift', 55, 58.4, 0, 4, -38, -35],
  ['B_GIFT3', 'cover', 'l_gift', 44, 47, 0, 2.4, -62, -59.6],
  ['B_CONV', 'cover', 'l_conveyor', 50, 54, 0, 1.2, -57, -55],
  ['B_CRATES', 'cover', 'l_crate', 22, 25, 0, 4, -62, -59],

  // ── Spawn Biru "Pondok Kayu" (X −40…40, Z −80…−66): pagar kayu Utara dengan 3 gerbang (A, Jalan Lilin, B), 3 papan penghalang di
  //    belakangnya (celah 4.5 u tidak segaris gerbang mana pun), pondok + cerobong di belakang
  ['BS_N1', 'spawn', 'l_logwall', -40, -36, 0, 8, -66, -64],
  ['BS_N2', 'spawn', 'l_logwall', -28, -5, 0, 8, -66, -64],
  ['BS_N3', 'spawn', 'l_logwall', 5, 28, 0, 8, -66, -64],
  ['BS_N4', 'spawn', 'l_logwall', 36, 40, 0, 8, -66, -64],
  ['BLK_SW', 'mass', 'l_cliff', -60, -40, 0, 12, -80, -64],
  ['BLK_SE', 'mass', 'l_cliff', 40, 60, 0, 12, -80, -64],
  ['BS_AL_A', 'spawn', 'l_aling', -40, -20.5, 0, 6, -70, -69],
  ['BS_AL_C', 'spawn', 'l_aling', -16, 16, 0, 6, -70, -69],
  ['BS_AL_B', 'spawn', 'l_aling', 20.5, 40, 0, 6, -70, -69],
  ['BS_LODGE', 'wall', 'l_lodge', -8, 8, 0, 6, -80, -77],
  ['BS_CHIM', 'wall', 'l_chimney', 8, 10, 0, 11, -80, -78.5],
];

export const LC_BOXES: Box[] = ROWS.map(([id, cat, style, x0, x1, y0, y1, z0, z1]) => ({ id, cat, style, min: [x0, y0, z0], max: [x1, y1, z1] }));

/** Langkan sungai granit (l_balus, 1.0): alas, pegangan (menonjol 0.04), tiang tiap ±4 u (menjulang 0.12), baluster heksagonal tiap ±0.55
 *  menyempit r0 → r1 — SATU sumber visual (visual/emit.ts l_balus) & collider (STATIC; baluster = hull prisma, balok utuh = BARRIER →
 *  peluru & garis pandang lewat celah baluster, permintaan pengguna 2026-12-01). */
export const LC_BALUS = { r0: 0.16, r1: 0.12, n: 6 };
export function lcBalusParts(b: Box) {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max, alongX = x1 - x0 >= z1 - z0, L = alongX ? x1 - x0 : z1 - z0;
  const boxes: { tag: 'plinth' | 'top' | 'pillar'; min: [number, number, number]; max: [number, number, number] }[] = [
    { tag: 'plinth', min: [x0, y0, z0], max: [x1, 0.18, z1] },
    { tag: 'top', min: [x0 - 0.04, y1 - 0.16, z0 - 0.04], max: [x1 + 0.04, y1, z1 + 0.04] },
  ];
  const pn = Math.max(1, Math.round(L / 4));
  for (let i = 0; i <= pn; i++) {
    const c = (alongX ? x0 : z0) + (i * L) / pn;
    boxes.push(alongX ? { tag: 'pillar', min: [Math.max(x0, c - 0.25), y0, z0 - 0.02], max: [Math.min(x1, c + 0.25), y1 + 0.12, z1 + 0.02] }
      : { tag: 'pillar', min: [x0 - 0.02, y0, Math.max(z0, c - 0.25)], max: [x1 + 0.02, y1 + 0.12, Math.min(z1, c + 0.25)] });
  }
  const n = Math.max(1, Math.round(L / 0.55)), posts: { x: number; z: number; y0: number; y1: number }[] = [];
  for (let i = 0; i < n; i++) {
    const c = (alongX ? x0 : z0) + ((i + 0.5) * L) / n;
    posts.push(alongX ? { x: c, z: (z0 + z1) / 2, y0: 0.18, y1: y1 - 0.16 } : { x: (x0 + x1) / 2, z: c, y0: 0.18, y1: y1 - 0.16 });
  }
  return { boxes, posts };
}
/** Bentuk collider = visual (sapuan kedalaman 2026-12-01: dinding tak terlihat) — angka SAMA dengan visual/emit.ts (dijaga
 *  tests/loncengShapes.test.ts: sinar ke mesh visual asli vs Rapier): kolom katedral & tiang tongkat permen (prisma), kios (meja, konter,
 *  4 tiang), piramida Natal tingkat 2+ (pelat, lis, tiang sudut, poros, figur), pilar jembatan (prisma bertanjung + cincin es), tumpukan
 *  kayu (silinder), patung es, pot pohon raksasa, deretan cemara, tongkang (lambung, kabin, atap), lempeng es (alas + lempeng acak = rng
 *  visual), tumpukan kado (per kotak), gerobak (bak, roda, kado), menara gerbang Spawn Merah (badan, lis, puncak masuk 0.2), sasis
 *  lokomotif (rangka 0.3…, roda, hub, batang — kolong terbuka). Balok utuh = BARRIER (gerak & granat seperti dulu), bagian = STATIC. */
export function lcColShape(b: Box): { boxes: { min: number[]; max: number[] }[]; hulls: Float32Array[] } | null {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  const boxes: { min: number[]; max: number[] }[] = [], hulls: Float32Array[] = [];
  const B = (ax: number, ay: number, az: number, bx: number, by: number, bz: number) => boxes.push({ min: [ax, ay, az], max: [bx, by, bz] });
  const BC = (x: number, y: number, z: number, sx: number, sy: number, sz: number) => B(x - sx / 2, y - sy / 2, z - sz / 2, x + sx / 2, y + sy / 2, z + sz / 2);
  /** prisma tegak n-gon (titik sudut di r0 bawah / r1 atas, fase ph = Geo.prismY) */
  const prism = (px: number, pz: number, r0: number, r1: number, ya: number, yb: number, n: number, ph = 0) => {
    const p: number[] = [];
    for (let i = 0; i < n; i++) { const a = ph + (i / n) * 2 * Math.PI, c = Math.cos(a), s = Math.sin(a); p.push(px + c * r0, ya, pz + s * r0, px + c * r1, yb, pz + s * r1); }
    hulls.push(new Float32Array(p));
  };
  const rng = makeRng(hashStr(b.id));
  switch (b.style) {
    case 'l_column': {
      const r = (x1 - x0) / 2;
      if (b.id.startsWith('B_COL')) {   // tongkat permen: ruas 0.5 bergaris berputar 0.4 rad (fase = visual) + topi kuningan
        for (let j = 0, y = y0; y < y1; j++, y += 0.5) prism(cx, cz, r * 0.9, r * 0.9, y, Math.min(y1, y + 0.5), 8, j * 0.4);
        prism(cx, cz, r, r, y1 - 0.25, y1, 8);
        break;
      }
      B(x0 - 0.05, y0, z0 - 0.05, x1 + 0.05, 0.5, z1 + 0.05);
      prism(cx, cz, r * 0.92, r * 0.92, 0.5, y1 - 0.6, 12);
      B(x0 - 0.05, y1 - 0.6, z0 - 0.05, x1 + 0.05, y1, z1 + 0.05);
      break;
    }
    case 'l_stall':
      B(x0, y0, z0, x1, y1 - 1.1, z1);
      B(x0 - 0.06, y1 - 1.1, z0 - 0.06, x1 + 0.06, y1 - 0.95, z1 + 0.06);
      for (const [sx, sz] of [[x0 + 0.1, z0 + 0.1], [x1 - 0.1, z0 + 0.1], [x0 + 0.1, z1 - 0.1], [x1 - 0.1, z1 - 0.1]]) B(sx - 0.1, y1 - 0.95, sz - 0.1, sx + 0.1, 4.6, sz + 0.1);
      break;
    case 'l_pyramid': {
      const lvl = Number(b.id.slice(-1));
      if (lvl === 1) return null;
      const top = y1 - 0.25;
      B(x0, top, z0, x1, y1, z1);
      B(x0 - 0.04, top - 0.08, z0 - 0.04, x1 + 0.04, top, z1 + 0.04);
      for (const [sx, sz] of [[x0 + 0.15, z0 + 0.15], [x1 - 0.15, z0 + 0.15], [x0 + 0.15, z1 - 0.15], [x1 - 0.15, z1 - 0.15]]) BC(sx, (y0 + top) / 2, sz, 0.18, top - y0, 0.18);
      prism(cx, cz, 0.18, 0.18, y0, top, 6);
      const w = (x1 - x0) * 0.3, fh = Math.min(1.4, (top - y0) * 0.55);
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + lvl, fx = cx + Math.cos(a) * w, fz = cz + Math.sin(a) * w;
        prism(fx, fz, 0.22, 0.12, y0, y0 + fh, 6);
        BC(fx, y0 + fh + 0.12, fz, 0.2, 0.22, 0.2);
      }
      break;
    }
    case 'l_pier': {   // badan masuk 0.6 di kedua ujung X + pemecah arus runcing (prisma heksagon) + cincin es di dasar
      const p: number[] = [];
      for (const y of [y0, y1]) p.push(x0, y, cz, x0 + 0.6, y, z0, x1 - 0.6, y, z0, x1, y, cz, x1 - 0.6, y, z1, x0 + 0.6, y, z1);
      hulls.push(new Float32Array(p));
      B(x0 - 0.3, y0, z0 - 0.3, x1 + 0.3, y0 + 0.25, z1 + 0.3);
      break;
    }
    case 'l_log': {    // silinder 8-gon r 0.42 bertumpuk berselang (sumbu = sumbu panjang balok)
      const alongX = x1 - x0 >= z1 - z0, r = 0.42, rows = Math.max(1, Math.floor((y1 - y0) / (r * 1.8)));
      for (let j = 0; j < rows; j++) {
        const wd = alongX ? z1 - z0 : x1 - x0, n = Math.max(1, Math.floor((wd - (j % 2) * r) / (r * 2)));
        for (let i = 0; i < n; i++) {
          const c = (alongX ? z0 : x0) + r + (j % 2) * r + i * r * 2, y = y0 + r + j * r * 1.75, p: number[] = [];
          for (let k = 0; k < 8; k++) {
            const a = (k / 8) * 2 * Math.PI, ca = Math.cos(a) * r, sa = Math.sin(a) * r;
            if (alongX) p.push(x0, y + ca, c + sa, x1, y + ca, c + sa); else p.push(c + ca, y - sa, z0, c + ca, y - sa, z1);
          }
          hulls.push(new Float32Array(p));
        }
      }
      break;
    }
    case 'l_icesc': {
      B(x0 + 0.1, y0, z0 + 0.1, x1 - 0.1, y0 + 0.5, z1 - 0.1);
      if (b.id === 'ICE_SWAN') {
        prism(cx, cz, 0.95, 0.7, 0.5, 1.4, 10);
        BC(cx + 0.35, 1.9, cz, 0.3, 1.2, 0.3); BC(cx + 0.6, 2.35, cz, 0.6, 0.22, 0.24); BC(cx - 0.4, 1.5, cz, 0.6, 0.4, 1.7);
      } else {
        const H = y1 - y0;
        BC(cx, 2.0, cz, 2.0, 0.9, 0.8);
        for (const dx of [-0.75, 0.75]) for (const dz of [-0.25, 0.25]) BC(cx + dx, 1.05, cz + dz, 0.22, 1.1, 0.22);
        BC(cx + 1.0, 2.75, cz, 0.35, 0.9, 0.35); BC(cx + 1.2, 3.25, cz, 0.6, 0.35, 0.35);
        BC(cx + 1.0, H - 0.25, cz - 0.4, 0.1, 0.5, 0.5); BC(cx + 1.0, H - 0.25, cz + 0.4, 0.1, 0.5, 0.5);
      }
      break;
    }
    case 'l_planter':   // alas, badan masuk 0.2, bibir atas + 4 kado tiap muka (menempel 0.1 di luar muka; ukuran = rng visual)
      B(x0, y0, z0, x1, 0.5, z1); B(x0 + 0.2, 0.5, z0 + 0.2, x1 - 0.2, y1 - 0.25, z1 - 0.2); B(x0, y1 - 0.25, z0, x1, y1, z1);
      for (const side of ['n', 's', 'e', 'w'] as const) {
        const alongX = side === 'n' || side === 's', plane = side === 's' ? z0 : side === 'n' ? z1 : side === 'w' ? x0 : x1;
        const a0 = alongX ? x0 : z0, a1 = alongX ? x1 : z1, out = side === 's' || side === 'w' ? -0.1 : 0.1;
        for (let i = 0; i < 4; i++) {
          const sc = a0 + 1.6 + i * ((a1 - a0 - 3.2) / 3), w = 0.7 + rng() * 0.4, h = 0.6 + rng() * 0.9;
          const p0 = Math.min(plane, plane + out), p1 = Math.max(plane, plane + out);
          if (alongX) B(sc - w, 0.5, p0, sc + w, 0.5 + h, p1); else B(p0, 0.5, sc - w, p1, 0.5 + h, sc + w);
        }
      }
      break;
    case 'l_treelot':
      B(x0, y0, z0, x1, 0.3, z1);
      for (let i = 0; i < 5; i++) for (let k = 0; k < 2; k++) {
        const x = x0 + 0.5 + i * ((x1 - x0 - 1) / 4), z = z0 + 0.8 + k * ((z1 - z0) - 1.6);
        prism(x, z, 0.55, 0.05, 0.3, y1 - 0.5, 7);
        B(x - 0.5, 1.0, z - 0.04, x + 0.5, 1.1, z + 0.04);
      }
      break;
    case 'l_boat': {
      const cx0 = x0 + 1.2, cx1 = x1 - 1.6;
      B(x0, y0, z0, x1, y0 + 2.0, z1); B(x0 - 0.02, y0 + 1.6, z0 - 0.02, x1 + 0.02, y0 + 1.85, z1 + 0.02);
      B(cx0, y0 + 2.0, z0, cx1, y1 - 0.35, z1); B(cx0 - 0.2, y1 - 0.35, z0 - 0.1, cx1 + 0.2, y1, z1 + 0.1);
      break;
    }
    case 'l_ice': {    // alas (mundur 0.02 di ujung sumbu panjang: ujungnya dulu sebidang lempeng inti = z-fighting) + lempeng inti setinggi
      // penuh + 5 lempeng berputar (urutan rng = visual: cx, cz, lebar, tinggi, warna, putaran)
      const ax = x1 - x0 >= z1 - z0, e = 0.02;
      B(ax ? x0 + e : x0, y0, ax ? z0 : z0 + e, ax ? x1 - e : x1, y0 + 1.6, ax ? z1 : z1 - e);
      if (x1 - x0 >= z1 - z0) B(x0, y0, cz - 0.25, x1, y1, cz + 0.25); else B(cx - 0.25, y0, z0, cx + 0.25, y1, z1);
      for (let i = 0; i < 5; i++) {
        const px = x0 + 0.5 + rng() * (x1 - x0 - 1), pz = z0 + 0.5 + rng() * (z1 - z0 - 1), w = 0.8 + rng() * 1.2, h = (y1 - y0) * (0.55 + rng() * 0.45);
        rng();
        const rot = rng() * Math.PI, c = Math.cos(rot), s = Math.sin(rot), hh = Math.min(h, y1 - y0), p: number[] = [];
        for (const lx of [-w / 2, w / 2]) for (const lz of [-0.25, 0.25]) for (const ly of [0, hh]) p.push(px + lx * c + lz * s, y0 + ly, pz - lx * s + lz * c);
        hulls.push(new Float32Array(p));
      }
      break;
    }
    case 'l_gift': {   // kotak kado per tingkat (masuk 0.12 / tingkat), celah 0.04 di antara kotak
      const H = y1 - y0, rows = Math.max(1, Math.round(H / 1.2)), h = H / rows;
      for (let j = 0; j < rows; j++) {
        const ins = j * 0.12, nx = (x1 - x0) > 2.4 ? 2 : 1, nz = (z1 - z0) > 2.4 ? 2 : 1;
        for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) {
          const ax = x0 + ins + ((x1 - x0 - 2 * ins) * i) / nx, bx = x0 + ins + ((x1 - x0 - 2 * ins) * (i + 1)) / nx;
          const az = z0 + ins + ((z1 - z0 - 2 * ins) * k) / nz, bz = z0 + ins + ((z1 - z0 - 2 * ins) * (k + 1)) / nz;
          B(ax + 0.02, y0 + j * h, az + 0.02, bx - 0.02, y0 + (j + 1) * h - (j === rows - 1 ? 0.12 : 0), bz - 0.02);
        }
      }
      break;
    }
    case 'l_cart': {   // bak + 4 roda 10-gon (matriks = visual) + 4 kado (tinggi dari rng visual)
      const alongX = x1 - x0 >= z1 - z0;
      B(x0 + 0.2, 0.7, z0 + 0.1, x1 - 0.2, 1.4, z1 - 0.1);
      const wheels = alongX ? [[x0 + 0.9, z0], [x1 - 0.9, z0], [x0 + 0.9, z1 - 0.15], [x1 - 0.9, z1 - 0.15]]
        : [[x0, z0 + 0.9], [x0, z1 - 0.9], [x1 - 0.15, z0 + 0.9], [x1 - 0.15, z1 - 0.9]];
      for (const [wx, wz] of wheels) {
        const p: number[] = [];
        for (let k = 0; k < 10; k++) {
          const a = (k / 10) * 2 * Math.PI, lx = Math.cos(a) * 0.62, lz = Math.sin(a) * 0.62;
          for (const ly of [-0.15, 0]) {
            if (alongX) p.push(wx + lx, 0.65 - lz, wz + 0.15 + ly);          // RotX(π/2): y' = −z, z' = y
            else p.push(wx + 0.15 - ly, 0.65 + lx, wz + lz);                 // RotZ(π/2): x' = −y, y' = x
          }
        }
        hulls.push(new Float32Array(p));
      }
      for (let i = 0; i < 4; i++) {
        const t = (i + 0.5) / 4, px = alongX ? x0 + 0.4 + t * (x1 - x0 - 0.8) : (x0 + x1) / 2, pz = alongX ? (z0 + z1) / 2 : z0 + 0.4 + t * (z1 - z0 - 0.8);
        B(px - 0.32, 1.4, pz - 0.32, px + 0.32, 1.4 + 0.45 + rng() * 0.5, pz + 0.32);
      }
      break;
    }
    case 'l_icefall': {   // air terjun beku: dinding es mundur 0.6 + tiang es heksagonal (rng visual); pita cahaya kaki = hiasan
      B(x0, y0, z0, x1 - 0.6, y1, z1);
      for (let z = z0 + 0.3; z < z1 - 0.2; z += 0.45 + rng() * 0.5) {
        const top = y1 - rng() * 1.5, bot = y0 + rng() * 2.5, r = 0.25 + rng() * 0.3;
        rng();                                                                     // warna
        prism(x1 - 0.6 + r * 0.6, z, r, r * 0.7, bot, top, 6);
        // deco.icicles(…, rng, 3): es runcing kecil di bawah tiang = hiasan (rng dikonsumsi sama dengan visual)
        for (let s = z - 0.3 + rng() * 0.4; s < z + 0.3; s += (0.25 + rng() * 0.6) / 3) { rng(); rng(); rng(); rng(); }
      }
      break;
    }
    case 'l_sleigh': {   // kereta luncur: lari + lengkung, badan (siluet cekung = 4 potong cembung), lis, bantal, karung, kado (rng visual)
      const alongX = x1 - x0 >= z1 - z0, H = y1 - y0, L0 = alongX ? x0 : z0, L1 = alongX ? x1 : z1, W0 = alongX ? z0 : x0, W1 = alongX ? z1 : x1;
      const BB = (l0: number, ya: number, w0: number, l1: number, yb: number, w1: number) => alongX
        ? B(Math.min(l0, l1), ya, Math.min(w0, w1), Math.max(l0, l1), yb, Math.max(w0, w1))
        : B(Math.min(w0, w1), ya, Math.min(l0, l1), Math.max(w0, w1), yb, Math.max(l0, l1));
      for (const w of [W0 + 0.08, W1 - 0.26]) {   // lari 0.04 di luar badan (dulu sebidang sisi badan = z-fighting)
        BB(L0 + 0.15, y0, w, L1 - 0.9, y0 + 0.14, w + 0.18);
        for (let i = 0; i < 7; i++) {
          const a = (i / 6) * Math.PI * 0.95, cl = L1 - 0.9 + Math.sin(a) * 0.62, cy = y0 + 0.62 - Math.cos(a) * 0.62;
          BB(cl - 0.09, cy - 0.07, w, cl + 0.09, cy + 0.07, w + 0.18);
        }
        for (const l of [L0 + 0.8, (L0 + L1) / 2, L1 - 1.6]) BB(l - 0.06, y0 + 0.14, w + 0.02, l + 0.06, y0 + 0.45, w + 0.16);
      }
      const prof = lcSleighProfile(L0, L1, y0, H), q0: [number, number] = [L0 + 1.55, y0 + 0.45];
      for (const piece of [[prof[9], prof[0], q0, prof[7], prof[8]], [q0, prof[1], prof[6], prof[7]], [prof[1], prof[2], prof[3], prof[6]],
        [prof[3], prof[4], prof[5], prof[6]]]) {
        const p: number[] = [];
        for (const [l, y] of piece) for (const w of [W0 + 0.12, W1 - 0.12]) p.push(...(alongX ? [l, y, w] : [w, y, l]));
        hulls.push(new Float32Array(p));
      }
      BB(L0 + 0.22, y0 + H * 0.5 - 0.05, W0 + 0.08, L1 - 0.95, y0 + H * 0.5 + 0.05, W1 - 0.08);
      BB(L0 + 0.22, y0 + H * 0.97 - 0.06, W0 + 0.08, L0 + 1.33, y0 + H * 0.97 + 0.04, W1 - 0.08);
      BB(L0 + 1.0, y0 + H * 0.5, W0 + 0.3, L0 + 2.4, y0 + H * 0.62, W1 - 0.3);
      const mid = (L0 + L1) / 2, wm = (W0 + W1) / 2;
      prism(alongX ? mid : wm, alongX ? wm : mid, Math.min(0.9, (W1 - W0) * 0.32), 0.25, y0 + H * 0.6, y1 - 0.05, 8);
      for (let i = 0; i < 3; i++) {
        const l = mid + 0.9 + i * 0.5, w = W0 + 0.6 + rng() * (W1 - W0 - 1.2), gx = alongX ? l : w, gz = alongX ? w : l;
        B(gx - 0.25, y0 + H * 0.6, gz - 0.25, gx + 0.25, y0 + H * 0.6 + 0.4 + rng() * 0.3, gz + 0.25);
      }
      break;
    }
    case 'l_pew': {        // bangku katedral: dudukan, sandaran, 2 sisi, bantal — kolong dudukan tembus (dulu balok penuh 1.2)
      B(x0, 0.45, z0, x1, 0.6, z1); B(x0, 0.6, z1 - 0.15, x1, y1, z1);
      for (const x of [x0, x1 - 0.12]) B(x, y0, z0, x + 0.12, y1, z1);
      B(x0 + 0.12, 0.6, z0 + 0.05, x1 - 0.12, 0.66, z1 - 0.2);
      break;
    }
    case 'l_pulpit': {     // mimbar segi delapan (sudut balok dulu padat) + lis kuningan
      const r = (x1 - x0) / 2;
      prism(cx, cz, r, r, y0, y1 - 0.2, 8, Math.PI / 8); prism(cx, cz, r + 0.02, r + 0.02, y1 - 0.2, y1, 8, Math.PI / 8);
      break;
    }
    case 'l_crate': {      // tumpukan 2 peti: peti atas masuk 0.18
      const n = y1 - y0 > 3 ? 2 : 1, h = (y1 - y0) / n;
      if (n === 1) return null;
      for (let j = 0; j < n; j++) { const ins = j * 0.18; B(x0 + ins, y0 + j * h, z0 + ins, x1 - ins, y0 + (j + 1) * h, z1 - ins); }
      break;
    }
    case 'l_reindeer': {   // rusa: badan, 4 kaki, leher, kepala, tanduk, tali kekang (hidung bersinar = hiasan)
      const H = y1 - y0;
      B(x0 + 0.3, y0 + H * 0.4, z0 + 0.1, x1 - 0.7, y0 + H * 0.68, z1 - 0.1);
      for (const x of [x0 + 0.45, x1 - 0.95]) for (const z of [z0 + 0.15, z1 - 0.35]) B(x, y0, z, x + 0.2, y0 + H * 0.42, z + 0.2);
      B(x1 - 0.85, y0 + H * 0.62, cz - 0.2, x1 - 0.45, y0 + H * 0.85, cz + 0.2);
      B(x1 - 0.65, y0 + H * 0.78, cz - 0.22, x1 - 0.1, y0 + H * 0.92, cz + 0.22);
      for (const s of [-1, 1]) {
        B(x1 - 0.6, y0 + H * 0.92, cz + s * 0.15 - 0.04, x1 - 0.5, y1, cz + s * 0.15 + 0.04);
        B(x1 - 0.75, y1 - 0.25, cz + s * 0.15 - 0.04, x1 - 0.35, y1 - 0.15, cz + s * 0.15 + 0.04);
      }
      B(x1 - 0.9, y0 + H * 0.6, z0 + 0.05, x1 - 0.8, y0 + H * 0.69, z1 - 0.05);
      break;
    }
    case 'l_nut': {        // alas nutcracker: alas, 2 sepatu bot, 2 kaki celana (tingkat jaket/kepala/topi = balok penuh)
      if (b.id.endsWith('T_1') || b.id.endsWith('T_2') || b.id.endsWith('T_3')) return null;
      B(x0, y0, z0, x1, 0.4, z1);
      B(x0 + 0.15, 0.4, z0 + 0.15, cx - 0.05, 1.1, z1 - 0.15); B(cx + 0.05, 0.4, z0 + 0.15, x1 - 0.15, 1.1, z1 - 0.15);
      B(x0 + 0.2, 1.1, z0 + 0.2, cx - 0.05, y1, z1 - 0.2); B(cx + 0.05, 1.1, z0 + 0.2, x1 - 0.2, y1, z1 - 0.2);
      break;
    }
    case 'l_conveyor': {   // konveyor: 2 kaki, sabuk, 3 kado di atas sabuk (tinggi dari rng visual)
      for (const x of [x0 + 0.2, x1 - 0.4]) B(x, y0, z0 + 0.2, x + 0.2, y1 - 0.25, z1 - 0.2);
      B(x0, y1 - 0.25, z0, x1, y1, z1);
      for (let i = 0; i < 3; i++) { const x = x0 + 0.5 + i * 1.2; B(x, y1, z0 + 0.4, x + 0.7, y1 + 0.5 + rng() * 0.3, z1 - 0.4); }
      break;
    }
    case 'l_bogie': {      // bogie gerbong: rangka + roda silinder sumbu Z (= visual rotasi X)
      B(x0, y0 + 0.3, z0 + 0.3, x1, y1, z1 - 0.3);
      const n = Math.max(2, Math.round((x1 - x0) / 1.6));
      for (let i = 0; i < n; i++) {
        const wx = x0 + ((i + 0.5) * (x1 - x0)) / n;
        for (const z of [z0, z1 - 0.3]) {
          const p: number[] = [];
          for (let k = 0; k < 12; k++) { const a = (k / 12) * 2 * Math.PI; for (const ly of [0, 0.3]) p.push(wx + Math.cos(a) * 0.5, 0.5 - Math.sin(a) * 0.5, z + ly); }
          hulls.push(new Float32Array(p));
        }
      }
      break;
    }
    case 'l_gate':     // menara gerbang Spawn Merah: badan, lis menjorok 0.12, puncak masuk 0.2 (= visual; dulu balok penuh sampai y1 →
      // udara padat 0.2 u di sekeliling puncak, tampak langit di belakangnya — QA 2026-12-02)
      B(x0, y0, z0, x1, y1 - 0.8, z1); B(x0 - 0.12, y1 - 0.8, z0 - 0.12, x1 + 0.12, y1 - 0.5, z1 + 0.12);
      B(x0 + 0.2, y1 - 0.5, z0 + 0.2, x1 - 0.2, y1, z1 - 0.2);
      break;
    case 'l_loco': {   // sasis lokomotif: rangka 0.3… + roda penggerak, hub, batang penghubung (= visual; dulu balok penuh dari tanah)
      if (b.id !== 'TR_LO_CH') return null;
      const W = LC_LOCO_WHEELS;
      B(x0, y0 + 0.3, z0, x1, y1, z1);
      for (let i = 0; i < W.n; i++) for (const z of [z0 - 0.02, z1 - 0.3]) {
        hulls.push(wheelZ(W.x0 + i * W.dx, W.y, z, W.r, 0, W.w, 16), wheelZ(W.x0 + i * W.dx, W.y, z, W.hub, -0.02, W.w + 0.02, 8));
      }
      B(W.rod[0], W.rod[1], z0 - 0.12, W.rod[2], W.rod[3], z0 - 0.02);
      break;
    }
    case 'l_clock': case 'l_ctower': {   // ruang lonceng terbuka: 4 tiang sudut + ambang atas + inti gelap mundur (ST_CLOCK_2, CT_2)
      const w = b.id === 'CT_2' ? 0.9 : b.id === 'ST_CLOCK_2' ? 0.8 : 0, top = b.id === 'CT_2' ? 1.2 : 0.5;
      if (!w) return null;
      for (const [sx, sz] of [[x0, z0], [x1 - w, z0], [x0, z1 - w], [x1 - w, z1 - w]]) B(sx, y0, sz, sx + w, y1, sz + w);
      B(x0, y1 - top, z0, x1, y1, z1);
      B(x0 + w, y0, z0 + w, x1 - w, y1 - top, z1 - w);
      break;
    }
    default: return null;
  }
  return { boxes, hulls };
}

/** Roda lokomotif (visual emit.ts l_loco): 4 per sisi di x0 + i·dx, poros y, jari-jari r (16 sisi), tebal w, hub r 0.3 (8 sisi), batang
 *  penghubung [x0, y0, x1, y1] di sisi Selatan. */
export const LC_LOCO_WHEELS = { x0: 37.5, dx: 2.6, n: 4, y: 0.8, r: 0.8, w: 0.32, hub: 0.3, rod: [37, 0.75, 46, 0.9] as const };
/** Titik hull roda bersumbu Z = Geo.prismY(…, r, a, b, n) di dalam makeRotationX(π/2).setPosition(cx, cy, cz): x = cx + r·cos θ,
 *  y = cy − r·sin θ, z = cz + (a | b). */
export function wheelZ(cx: number, cy: number, cz: number, r: number, a: number, b: number, n: number): Float32Array {
  const p: number[] = [];
  for (let k = 0; k < n; k++) { const t = (k / n) * 2 * Math.PI; for (const l of [a, b]) p.push(cx + Math.cos(t) * r, cy - Math.sin(t) * r, cz + l); }
  return new Float32Array(p);
}

/** Siluet samping kereta luncur [sepanjang, y] (= visual emit.ts l_sleigh extrude): sandaran tinggi, dudukan rendah, ujung depan melengkung. */
export function lcSleighProfile(L0: number, L1: number, y0: number, H: number): [number, number][] {
  return [[L0 + 0.25, y0 + 0.45], [L1 - 1.25, y0 + 0.45], [L1 - 0.55, y0 + 0.85], [L1 - 0.3, y0 + H * 0.62],
    [L1 - 0.45, y0 + H * 0.92], [L1 - 0.85, y0 + H * 0.86], [L1 - 0.95, y0 + H * 0.55], [L0 + 1.55, y0 + H * 0.5], [L0 + 1.3, y0 + H * 0.97],
    [L0 + 0.25, y0 + H * 0.97]];
}

/** Muka tebing batu gunung di batas map (OUT_W/E/S + BLK_SW/SE), dipahat ke DALAM balok: o = kaki di ujung awal, u = arah sepanjang muka,
 *  n = normal ke area main, depth × 1.1 = pahatan maks. SATU sumber visual (nature.ts) & collider (trimesh colliders.ts): dulu collider =
 *  balok penuh → permukaan batu terlihat 0.3…1.2 u di belakang "dinding bening" (sapuan kedalaman 2026-12-01: ±1.2 juta titik). */
export interface LcRockFace {
  id: string; o: [number, number, number]; u: [number, number, number]; n: [number, number, number]; L: number; H: number; depth: number; seed: number;
  /** Panjang (u) peruncingan pahatan → 0 di ujung s = 0 / s = 1 (sudut cekung tempat muka bertemu muka lain; bibir atas juga tidak
   *  diturunkan di sana). QA 2026-12-02: dulu kedua muka dipahat penuh sampai ujungnya → baji sudut OUT_S × BLK_SW/SE terbuka, tanpa
   *  visual & tanpa collider → garis pandang & peluru lolos keluar map. */
  taper?: [number, number];
}
export function lcRockFaces(): LcRockFace[] {
  const H = (id: string) => LC_BOXES.find(b => b.id === id)!.max[1];
  return [
    { id: 'OUT_W', o: [-60, 0, 84], u: [0, 0, -1], n: [1, 0, 0], L: 168, H: H('OUT_W'), depth: 1.1, seed: 8411 },
    { id: 'OUT_E', o: [60, 0, -84], u: [0, 0, 1], n: [-1, 0, 0], L: 168, H: H('OUT_E'), depth: 1.1, seed: 8413 },
    { id: 'OUT_S', o: [-40, 0, -80], u: [1, 0, 0], n: [0, 0, 1], L: 80, H: H('OUT_S'), depth: 1.1, seed: 8415, taper: [LC_ROCK_TAPER, LC_ROCK_TAPER] },
    { id: 'BLK_SW', o: [-40, 0, -64], u: [0, 0, -1], n: [1, 0, 0], L: 16, H: H('BLK_SW'), depth: 0.9, seed: 8417, taper: [0, LC_ROCK_TAPER] },
    { id: 'BLK_SW', o: [-60, 0, -64], u: [1, 0, 0], n: [0, 0, 1], L: 20, H: H('BLK_SW'), depth: 0.9, seed: 8419 },
    { id: 'BLK_SE', o: [40, 0, -80], u: [0, 0, 1], n: [-1, 0, 0], L: 16, H: H('BLK_SE'), depth: 0.9, seed: 8421, taper: [LC_ROCK_TAPER, 0] },
    { id: 'BLK_SE', o: [40, 0, -64], u: [1, 0, 0], n: [0, 0, 1], L: 20, H: H('BLK_SE'), depth: 0.9, seed: 8423 },
  ];
}
/** Pahatan maks semua muka (0.75 + 0.35) × depth — inti collider di belakangnya. */
export const LC_ROCK_CORE = 1.35;
/** Panjang peruncingan pahatan di sudut cekung tebing (± satu sel grid 2.4 u). */
export const LC_ROCK_TAPER = 2.4;
/** Grid muka tebing (= Geo.grid nu × nv, titik di (i/nu, j/nv), diagonal sel (i,j)–(i+1,j+1)). */
export function lcRockGrid(f: LcRockFace) {
  const nA = vnoise(8, 4, f.seed), nB = vnoise(32, 12, f.seed + 1);
  const nu = Math.max(2, Math.round(f.L / 2.4)), nv = Math.max(2, Math.round(f.H / 1.6));
  const [ta, tb] = f.taper ?? [0, 0];
  const at = (s: number, t: number): [number, number, number] => {
    const foot = Math.min(1, t / 0.06), end = (ta ? Math.min(1, (s * f.L) / ta) : 1) * (tb ? Math.min(1, ((1 - s) * f.L) / tb) : 1);
    const d = (nA(s * f.L / 40, t) * 0.75 + nB(s * f.L / 12, t * 3) * 0.35) * f.depth * foot * foot * end;
    const y = t * f.H - (t > 0.98 ? nB(s * 7, 0.3) * 1.2 * end : 0);
    return [f.o[0] + f.u[0] * s * f.L - f.n[0] * d, y, f.o[2] + f.u[2] * s * f.L - f.n[2] * d];
  };
  return { nu, nv, at };
}

/** Balok bubungan atap pelana menjorok sejauh ini di luar kedua bidang pelana (visual emit.ts gableRoofZ & collider atap katedral; dulu
 *  ujungnya sebidang segitiga pelana = z-fighting). */
export const LC_RIDGE_OUT = 0.03;
/** Ruang dalam katedral (= visual emit.ts cathedralInterior): langit-langit kayu = muka bawah atap pelana dari tepi YE ke bubungan YR. */
export const LC_CATH_IN = { X0: -58.5, X1: -39.5, Z0: -58.5, Z1: -37.5, YE: 12, YR: 20 };
/** Lebar (sumbu Z) kaki kuda-kuda: kaki Barat 0.32, Timur 0.30 — kedua kaki bertumpuk di puncak; lebar sama = muka Z sebidang
 *  (z-fighting serat kayu di puncak langit-langit). */
export const lcCathLegW = (dir: number) => (dir > 0 ? 0.32 : 0.3);
/** Posisi Z kuda-kuda kayu (tiap 3.5 u). */
export function lcCathTrusses(): number[] {
  const out: number[] = [];
  for (let z = LC_CATH_IN.Z0 + 1.75; z < LC_CATH_IN.Z1 - 0.5; z += 3.5) out.push(z);
  return out;
}
/** Collider atap katedral pengganti hull CAT_ROOF pejal (dasarnya rata di Y 12 → peluru & granat tertahan "plafon bening" sampai 8 u di
 *  bawah langit-langit kayu): 2 baji atap (luar = hull CAT_ROOF, dalam = langit-langit), 2 ujung pelana, kuda-kuda (balok tarik, tiang
 *  raja = kotak; kaki miring = balok miring w × h). */
export function lcCathRoofParts() {
  const { X0, X1, Z0, Z1, YE, YR } = LC_CATH_IN, CX = (X0 + X1) / 2, roof = LC_HULLS.find(h => h.id === 'CAT_ROOF')!.pts;
  const xs = [roof[0], roof[3]], za = roof[2], zb = roof[8];          // tepi luar atap (gableZ: x0−ox, x1+ox, z0−oz, z1+oz)
  const prism = (tri: [number, number][], zA: number, zB: number) => new Float32Array(tri.flatMap(([x, y]) => [x, y, zA, x, y, zB]));
  const hulls = [
    prism([[xs[0], YE], [X0, YE], [CX, YR]], za, zb), prism([[xs[1], YE], [X1, YE], [CX, YR]], za, zb),
    prism([[xs[0], YE], [xs[1], YE], [CX, YR]], za, Z0), prism([[xs[0], YE], [xs[1], YE], [CX, YR]], Z1, zb),
  ];
  const boxes: { min: number[]; max: number[] }[] = [], beams: { a: [number, number, number]; b: [number, number, number]; w: number; h: number }[] = [];
  boxes.push({ min: [CX - 0.2, YR - 0.12, za - LC_RIDGE_OUT], max: [CX + 0.2, YR + 0.08, zb + LC_RIDGE_OUT] });   // balok bubungan (visual gableRoofZ)
  for (const z of lcCathTrusses()) {
    boxes.push({ min: [X0, YE - 0.35, z - 0.18], max: [X1, YE, z + 0.18] }, { min: [CX - 0.18, YE, z - 0.18], max: [CX + 0.18, YR - 0.4, z + 0.18] });
    for (const xa of [X0, X1]) beams.push({ a: [xa, YE - 0.2, z], b: [CX, YR - 0.2, z], w: lcCathLegW(xa === X0 ? 1 : -1), h: 0.36 });
  }
  return { hulls, boxes, beams };
}

/** Kuda komidi putar (= visual emit.ts): balok lokal [tag, min, max] di sekitar titik kuda, diputar yaw (= makeRotationY). */
export const LC_HORSE_PARTS: [string, [number, number, number], [number, number, number]][] = [
  ['body', [-0.3, 1.45, -0.85], [0.3, 2.05, 0.65]], ['head', [-0.22, 1.9, 0.55], [0.22, 2.55, 0.95]], ['saddle', [-0.32, 1.95, -0.3], [0.32, 2.08, 0.2]],
  ...[-0.7, 0.5].flatMap(sz => [-0.2, 0.2].map((sx): [string, [number, number, number], [number, number, number]] => ['leg', [sx - 0.07, 1.2, sz - 0.07], [sx + 0.07, 1.5, sz + 0.07]])),
  ['pole', [-0.05, 0.4, -0.05], [0.05, 7.2, 0.05]], ['blanket', [-0.33, 2.05, -0.4], [0.33, 2.15, 0.1]],   // (±0.32 = sebidang pelana)
];
/** Titik & yaw kuda ke-i (yaw visual: kepala searah putaran). */
export function lcHorse(i: number): { x: number; z: number; yaw: number } {
  const a = (i / CAROUSEL.horses) * Math.PI * 2 + Math.PI / CAROUSEL.horses;
  return { x: CAROUSEL.x + Math.cos(a) * 3.5, z: CAROUSEL.z + Math.sin(a) * 3.5, yaw: Math.atan2(Math.cos(a) * 3.5, Math.sin(a) * 3.5) + Math.PI / 2 };
}

/** Api unggun Spawn Biru (hull BS_FIRE = visual emit.ts): cincin batu r0 → r1, tinggi h, abu & bara rata di bibir (dilangkahi). */
export const LC_FIREPIT = { x: -5.5, z: -75, r0: 1.2, r1: 1.1, h: 0.5, n: 12 };

/** Titik hull satu baluster (= Geo.prismY: titik sudut di jari-jari, fase 0). */
export function lcBalusHull(p: { x: number; z: number; y0: number; y1: number }): Float32Array {
  const out: number[] = [];
  for (let i = 0; i < LC_BALUS.n; i++) {
    const a = (i / LC_BALUS.n) * 2 * Math.PI, c = Math.cos(a), s = Math.sin(a);
    out.push(p.x + c * LC_BALUS.r0, p.y0, p.z + s * LC_BALUS.r0, p.x + c * LC_BALUS.r1, p.y1, p.z + s * LC_BALUS.r1);
  }
  return new Float32Array(out);
}

// ───────────────────────── bentuk bulat/miring (collider convexHull; visual dibangun dari titik/profil yang SAMA)
/** Collider cembung (Rapier convexHull). `cover` = dihitung pelindung (pita tinggi §4.4 relatif lantainya). */
export interface LcHull { id: string; style: Style; pts: number[]; cover?: boolean }
const SEG = 16;
/** Kerucut terpancung tegak (r1 ≈ 0 → kerucut). */
export function frustum(cx: number, cz: number, y0: number, y1: number, r0: number, r1: number, seg = SEG): number[] {
  const out: number[] = [];
  for (const [y, r] of [[y0, r0], [y1, Math.max(0.02, r1)]] as const) for (let i = 0; i < seg; i++) {
    const a = (i / seg) * Math.PI * 2;
    out.push(cx + Math.cos(a) * r, y, cz + Math.sin(a) * r);
  }
  return out;
}
/** Profil putar [y, r] (lonceng, patung) → titik hull. */
export function lathe(cx: number, cz: number, prof: readonly (readonly [number, number])[], seg = SEG): number[] {
  const out: number[] = [];
  for (const [y, r] of prof) for (let i = 0; i < seg; i++) {
    const a = (i / seg) * Math.PI * 2;
    out.push(cx + Math.cos(a) * r, y, cz + Math.sin(a) * r);
  }
  return out;
}
/** Atap pelana, bubungan sepanjang Z: lis `ox` di luar sisi X, ujung pelana `oz`. */
export function gableZ(x0: number, x1: number, z0: number, z1: number, yEave: number, yRidge: number, ox = 0.5, oz = 0.5): number[] {
  const cx = (x0 + x1) / 2, a = z0 - oz, b = z1 + oz;
  return [x0 - ox, yEave, a, x1 + ox, yEave, a, x0 - ox, yEave, b, x1 + ox, yEave, b, cx, yRidge, a, cx, yRidge, b];
}
/** Atap pelana, bubungan sepanjang X. */
export function gableX(x0: number, x1: number, z0: number, z1: number, yEave: number, yRidge: number, ox = 0.5, oz = 0.5): number[] {
  const cz = (z0 + z1) / 2, a = x0 - ox, b = x1 + ox;
  return [a, yEave, z0 - oz, a, yEave, z1 + oz, b, yEave, z0 - oz, b, yEave, z1 + oz, a, yRidge, cz, b, yRidge, cz];
}
/** Limas (atap menara): alas persegi di y0, puncak di y1. */
export function pyramid(x0: number, x1: number, z0: number, z1: number, y0: number, y1: number): number[] {
  return [x0, y0, z0, x1, y0, z0, x0, y0, z1, x1, y0, z1, (x0 + x1) / 2, y1, (z0 + z1) / 2];
}
/** Balok terputar yaw di (cx, cz) sebagai hull (kuda komidi putar). */
export function boxHull(cx: number, cz: number, yaw: number, hw: number, hd: number, y0: number, y1: number): number[] {
  const c = Math.cos(yaw), s = Math.sin(yaw), out: number[] = [];
  for (const [u, v] of [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]] as const) for (const y of [y0, y1]) out.push(cx + u * c + v * s, y, cz - u * s + v * c);
  return out;
}
/** Tabung mendatar sepanjang X (ketel lokomotif). */
export function cylX(x0: number, x1: number, cy: number, cz: number, r: number, seg = SEG): number[] {
  const out: number[] = [];
  for (const x of [x0, x1]) for (let i = 0; i < seg; i++) {
    const a = (i / seg) * Math.PI * 2;
    out.push(x, cy + Math.sin(a) * r, cz + Math.cos(a) * r);
  }
  return out;
}
/** Profil atap gerbong melengkung (z, y relatif) diekstrusi sepanjang X. */
export function archRoofX(x0: number, x1: number, z0: number, z1: number, y0: number, h: number): number[] {
  const out: number[] = [], cz = (z0 + z1) / 2, hw = (z1 - z0) / 2;
  for (const x of [x0, x1]) for (let i = 0; i <= 8; i++) {
    const t = -1 + (2 * i) / 8;
    out.push(x, y0 + h * Math.sqrt(Math.max(0, 1 - t * t)), cz + t * hw);
  }
  return out;
}
/** Gundukan salju (setengah elipsoid) di (cx, cz): jari-jari rx × rz, tinggi h. */
export function dome(cx: number, cz: number, rx: number, rz: number, h: number, y0 = 0): number[] {
  const out: number[] = [];
  for (let j = 0; j <= 4; j++) {
    const t = j / 4, rr = Math.cos(t * Math.PI / 2), y = y0 + h * Math.sin(t * Math.PI / 2);
    const n = j === 4 ? 1 : 12;
    for (let i = 0; i < n; i++) { const a = (i / 12) * Math.PI * 2; out.push(cx + Math.cos(a) * rx * rr, y, cz + Math.sin(a) * rz * rr); }
  }
  return out;
}

/** Lonceng perunggu (profil [y, r] relatif mulut lonceng). */
export const BELL_PROFILE: readonly (readonly [number, number])[] = [[0, 1.25], [0.25, 1.15], [0.8, 0.85], [1.5, 0.72], [2.0, 0.55], [2.2, 0.2]];
/** Pohon Natal raksasa: 4 tingkat daun [y0, y1, r0, r1] di atas pot (pusat 0, −16). */
export const TREE_C: [number, number] = [0, -16];
export const TREE_TIERS: [number, number, number, number][] = [[2.4, 10, 6.6, 3.6], [8, 16, 5.2, 2.4], [14, 22, 3.8, 1.2], [20, 27, 2.4, 0.1]];
/** Komidi putar di alun-alun stasiun. */
export const CAROUSEL: { x: number; z: number; r: number; horses: number } = { x: 0, z: 45, r: 5, horses: 8 };
/** Air mancur beku di plaza katedral. */
export const FOUNTAIN: { x: number; z: number; r: number } = { x: -48, z: -26.5, r: 2.8 };
/** Semburan air mancur yang membeku (profil [y, r]; puncak 7.0: di luar pita relatif tanah & kolam). Profil TIDAK cembung (lereng
 *  −0.25 → −0.10 → −0.20): collider = hull per pasang cincin (colliders.ts latheHulls, pola lonceng) dari titik lathe yang SAMA dengan
 *  visual es (emit.ts latheGeo, FOUNTAIN_SEG sisi) — dulu satu hull menjembatani lekukan, ≤ 0.085 u di depan es (QA 2026-12-02). */
export const FOUNTAIN_JET: readonly (readonly [number, number])[] = [[1.2, 0.95], [1.8, 0.8], [3.2, 0.55], [4.6, 0.4], [5.8, 0.28], [6.6, 0.16], [7.0, 0.08]];
export const FOUNTAIN_SEG = 12;
/** Gundukan salju pelindung: [id, x, z, rx, rz, tinggi] (tinggi 1.0 = dilompati / 2.4 = pelindung penuh). */
export const LC_SNOWBANKS: [string, number, number, number, number, number][] = [
  ['SB_1', -54, 66, 1.8, 3.2, 2.4], ['SB_2', 54, 68, 1.6, 3.0, 2.4], ['SB_4', 22, -4, 2.6, 1.4, 2.4],
  ['SB_5', -14, -2, 2.6, 1.4, 2.4], ['SB_8', 58, -20, 1.6, 2.6, 2.4],
];
/** Manusia salju raksasa (3 bola, collider bola Rapier = visual): [id, x, z]. Tinggi 5.8 (≥ 5.6 §4.4). */
export const LC_SNOWMEN: [string, number, number][] = [['SM_W', -48, 50], ['SM_E', 50, -20]];
export const SNOWMAN_BALLS: readonly (readonly [number, number])[] = [[1.4, 1.5], [3.6, 1.1], [5.0, 0.8]];   // [y pusat, r]

export const LC_HULLS: LcHull[] = [
  // atap rumah & toko (pelana; bubungan sepanjang Z)
  { id: 'W_HOUSE_N_R', style: 'l_house', pts: gableZ(-38, -28, 40, 54, 7, 11.5, 0.5, 0) },
  { id: 'W_HOUSE_S_R', style: 'l_house', pts: gableZ(-38, -28, 16, 34, 7, 11.5, 0.5, 0) },
  { id: 'E_HOUSE_N_R', style: 'l_house', pts: gableZ(28, 38, 40, 54, 7, 11.5, 0.5, 0) },
  { id: 'E_HOUSE_S_R', style: 'l_house', pts: gableZ(28, 38, 16, 34, 7, 11.5, 0.5, 0) },
  { id: 'W_SHOP_1_R', style: 'l_shop', pts: gableZ(-38, -28, -8, 4, 8, 12, 0.5, 0) },
  { id: 'W_SHOP_2_R', style: 'l_shop', pts: gableZ(-38, -28, -22, -8, 9.5, 13.5, 0.5, 0) },
  { id: 'W_SHOP_3_R', style: 'l_shop', pts: gableZ(-38, -28, -36, -22, 7.5, 11.5, 0.5, 0) },
  { id: 'E_SHOP_1_R', style: 'l_shop', pts: gableZ(28, 38, -10, 4, 9, 13, 0.5, 0) },
  { id: 'E_SHOP_2_R', style: 'l_shop', pts: gableZ(28, 38, -22, -10, 7.5, 11.5, 0.5, 0) },
  { id: 'E_SHOP_3_R', style: 'l_shop', pts: gableZ(28, 38, -36, -22, 8.5, 12.5, 0.5, 0) },
  { id: 'CB_W1_R', style: 'l_shop', pts: gableZ(-20, -5, -44, -30, 9, 13, 0, 0.5) },
  { id: 'CB_W2_R', style: 'l_shop', pts: gableZ(-20, -5, -64, -50, 9, 13, 0, 0) },
  { id: 'CB_E1_R', style: 'l_shop', pts: gableZ(5, 20, -44, -30, 9, 13, 0, 0.5) },
  { id: 'CB_E2_R', style: 'l_shop', pts: gableZ(5, 20, -64, -50, 9, 13, 0, 0) },
  // stasiun (bubungan sepanjang X) + atap limas menara jam
  { id: 'ST_ROOF', style: 'l_station', pts: gableX(-40, 40, 54, 62, 9, 13, 0, 0.5) },
  { id: 'ST_CLOCK_R', style: 'l_clock', pts: pyramid(-3.6, 3.6, 55.4, 60.6, 21, 26.5) },
  // katedral: atap pelana curam + puncak menara lonceng
  { id: 'CAT_ROOF', style: 'l_cath', pts: gableZ(-60, -38, -60, -36, 12, 20, 0, 0.5) },
  { id: 'CT_SPIRE', style: 'l_ctower', pts: pyramid(-59.9, -54.1, -35.9, -30.1, 24.2, 36) },
  // kios pasar (atap pelana kecil di atas pelat atap)
  ...([['K_W1', -25, -19, 44, 47], ['K_W2', -25, -19, 26, 29], ['K_W3', -14, -9, 37, 40], ['K_E1', 19, 25, 42, 45], ['K_E2', 19, 25, 25, 28],
    ['SQ_K1', 18, 24, -14, -11], ['SQ_K2', -24, -18, -27, -24]] as const).map(([id, x0, x1, z0, z1]): LcHull =>
    ({ id: `${id}_G`, style: 'l_stallroof', pts: gableX(x0, x1, z0, z1, 5, 6.4, 0.3, 0.3) })),
  { id: 'MK_GINGER_R', style: 'l_ginger', pts: gableZ(9, 15, 34, 40, 5.6, 8.6, 0.5, 0.5) },
  { id: 'W_LIFT_R', style: 'l_hut', pts: gableZ(-60, -52, 30, 38, 6, 8.5, 0, 0.5) },
  { id: 'E_HUT_R', style: 'l_hut', pts: gableX(45, 51, 52, 56, 5.6, 7.8, 0.4, 0.4) },
  { id: 'SQ_STB_R', style: 'l_stable', pts: gableZ(-25, -17, -16, -8, 5.6, 7.6, 0.4, 0.4) },
  { id: 'BR_E_ROOF_G', style: 'l_wroof', pts: gableZ(43.5, 52.5, 3.5, 16.5, 9, 11.6, 0, 0) },
  { id: 'B_ROOF_G', style: 'l_stroof', pts: gableX(33, 51, -53, -39, 8.6, 11.4, 0, 0) },
  { id: 'B_HALL_R', style: 'l_workshop', pts: gableZ(54, 60, -64, -50, 10, 13, 0, 0.5) },
  { id: 'BS_LODGE_R', style: 'l_lodge', pts: gableX(-8, 8, -80, -77, 6, 8.2, 0.4, 0) },
  // kereta: atap gerbong melengkung, ketel & cerobong lokomotif, bajak salju
  ...([['TR_CAB', -55, -45], ['TR_C3', -43.5, -23.5], ['TR_C2', -22, -2], ['TR_C1', -0.5, 19.5]] as const).map(([id, x0, x1]): LcHull =>
    ({ id: `${id}_R`, style: id === 'TR_C3' || id === 'TR_C1' ? 'l_carG' : 'l_carR', pts: archRoofX(x0 - 0.1, x1 + 0.1, 75, 80, 6.2, 1.0) })),
  { id: 'TR_LO_BOIL', style: 'l_loco', pts: cylX(36, 47.4, 4.1, 77.5, 2.1) },
  { id: 'TR_LO_STACK', style: 'l_loco', pts: frustum(45, 77.5, 6.0, 9.4, 0.7, 1.05, 12) },
  { id: 'TR_LO_DOME', style: 'l_loco', pts: lathe(40.5, 77.5, [[6, 0.85], [6.7, 0.8], [7.2, 0.5], [7.35, 0.1]], 12) },
  { id: 'TR_LO_PLOW', style: 'l_loco', pts: [48, 0, 75.6, 48, 0, 79.4, 48, 1.4, 75.6, 48, 1.4, 79.4, 50, 0, 77.5, 49.2, 1.4, 77.5] },
  // komidi putar: lantai, tiang, kanopi kerucut, kuda
  { id: 'CAR_FLOOR', style: 'l_carousel', pts: frustum(CAROUSEL.x, CAROUSEL.z, 0, 0.4, CAROUSEL.r, CAROUSEL.r) },
  { id: 'CAR_POLE', style: 'l_carousel', pts: frustum(CAROUSEL.x, CAROUSEL.z, 0.4, 7.2, 1.3, 1.3) },
  { id: 'CAR_TOP', style: 'l_carousel', pts: frustum(CAROUSEL.x, CAROUSEL.z, 7.2, 9.6, CAROUSEL.r + 0.8, 0.3) },
  ...Array.from({ length: CAROUSEL.horses }, (_, i): LcHull => {
    const a = (i / CAROUSEL.horses) * Math.PI * 2 + Math.PI / CAROUSEL.horses;
    return { id: `CAR_HORSE_${i + 1}`, style: 'l_carousel', cover: true,
      pts: boxHull(CAROUSEL.x + Math.cos(a) * 3.5, CAROUSEL.z + Math.sin(a) * 3.5, -a, 0.35, 0.95, 1.2, 2.6) };
  }),
  // pohon Natal raksasa (4 tingkat daun)
  ...TREE_TIERS.map(([y0, y1, r0, r1], i): LcHull => ({ id: `SQ_TREE_T${i + 1}`, style: 'l_xtree', pts: frustum(TREE_C[0], TREE_C[1], y0, y1, r0, r1, TREE_SEG) })),
  // pinus
  ...LC_PINES.flatMap(([id, x, z, h]) => pineTiers(h).map(([y0, y1, r0, r1], i): LcHull => ({ id: `${id}_T${i + 1}`, style: 'l_pine', pts: frustum(x, z, y0, y1, r0, r1, PINE_SEG) }))),
  // air mancur beku: kolam (permukaan es Y 1.2) + patung malaikat (puncak 7.0: di luar pita relatif tanah & kolam)
  { id: 'FTN_BASIN', style: 'l_fountain', cover: true, pts: frustum(FOUNTAIN.x, FOUNTAIN.z, 0, 1.2, FOUNTAIN.r, FOUNTAIN.r - 0.15) },
  { id: 'FTN_STATUE', style: 'l_fountain', pts: lathe(FOUNTAIN.x, FOUNTAIN.z, FOUNTAIN_JET, FOUNTAIN_SEG) },
  // lonceng gapura Jembatan Lonceng (mulut Y 8.3 = 5.3 di atas geladak)
  { id: 'BR_C_BELL', style: 'l_bell', pts: lathe(0, 10, BELL_PROFILE.map(([y, r]) => [8.3 + y, r] as const)) },
  // gundukan salju
  ...LC_SNOWBANKS.map(([id, x, z, rx, rz, h]): LcHull => ({ id, style: 'l_snowbank', cover: true, pts: dome(x, z, rx, rz, h) })),
  // lubang api unggun di spawn Biru (0.5: dilangkahi)
  { id: 'BS_FIRE', style: 'l_firepit', pts: frustum(LC_FIREPIT.x, LC_FIREPIT.z, 0, LC_FIREPIT.h, LC_FIREPIT.r0, LC_FIREPIT.r1, LC_FIREPIT.n) },
];

/** Pembatas tak terlihat (grup BARRIER: granat/karakter/benda lepas tertahan; peluru & garis pandang tembus): di atas kereta & tanggul
 *  Utara (granat yang dilambungkan tidak jatuh ke luar map), dan di atas SEMUA tebing batas — puncak tebing Barat/Timur/Selatan (14) &
 *  blok sudut BLK_SW/SE (12) sampai Y 40 (QA 2026-12-02: pemain yang terpanjat ke puncak tebing lewat bug status menapak berjalan
 *  keluar map & jatuh di z −97; kini dinding tak terlihat menerus dari tanah sampai Y 40 di semua sisi). */
export const LC_BARRIERS: { min: [number, number, number]; max: [number, number, number] }[] = [
  { min: [-60, 9.6, 75], max: [60, 40, 84] },
  { min: [-64, 14, -84], max: [-60, 40, 84] },     // tebing Barat OUT_W
  { min: [60, 14, -84], max: [64, 40, 84] },       // tebing Timur OUT_E
  { min: [-60, 14, -84], max: [60, 40, -80] },     // tebing Selatan OUT_S
  { min: [-60, 12, -80], max: [-40, 40, -64] },    // blok sudut BLK_SW
  { min: [40, 12, -80], max: [60, 40, -64] },      // blok sudut BLK_SE
];

/** Batas area bermain. */
export const LC_BOUNDS = { x: [-60, 60] as [number, number], z: [-80, 80] as [number, number] };

// ───────────────────────── tangga (ramp convexHull)
export const LC_STAIRS: Stair[] = [
  // jembatan melengkung: ramp 9 u naik ke geladak Y 3 di kedua tepi
  { id: 'BR_W_RN', x: [-54, -46], zFoot: 25, zTop: 16, openX: 0, yFoot: 0, yTop: 3 },
  { id: 'BR_W_RS', x: [-54, -46], zFoot: -5, zTop: 4, openX: 0, yFoot: 0, yTop: 3 },
  { id: 'BR_C_RN', x: [-6, 6], zFoot: 25, zTop: 16, openX: 0, yFoot: 0, yTop: 3 },
  { id: 'BR_C_RS', x: [-6, 6], zFoot: -5, zTop: 4, openX: 0, yFoot: 0, yTop: 3 },
  { id: 'BR_E_RN', x: [44, 52], zFoot: 25, zTop: 16, openX: 0, yFoot: 0, yTop: 3 },
  { id: 'BR_E_RS', x: [44, 52], zFoot: -5, zTop: 4, openX: 0, yFoot: 0, yTop: 3 },
  // tangga sungai (di dalam parit, menempel tebing; puncak bertemu bordes setinggi tanah)
  { id: 'RS_NW', x: [-28, -19], zFoot: 13, zTop: 16, openX: 0, yFoot: -3, yTop: 0, alongX: { z: [13, 16], xFoot: -28, xTop: -19 } },
  { id: 'RS_SE', x: [19, 28], zFoot: 4, zTop: 7, openX: 0, yFoot: -3, yTop: 0, alongX: { z: [4, 7], xFoot: 28, xTop: 19 } },
  { id: 'RS_SW', x: [-40, -31], zFoot: 4, zTop: 7, openX: 0, yFoot: -3, yTop: 0, alongX: { z: [4, 7], xFoot: -31, xTop: -40 } },
  { id: 'RS_NE', x: [31, 40], zFoot: 13, zTop: 16, openX: 0, yFoot: -3, yTop: 0, alongX: { z: [13, 16], xFoot: 31, xTop: 40 } },
  // panggung altar katedral 0 → 1.5
  { id: 'CAT_STEP', x: [-51, -47], zFoot: -51, zTop: -54, openX: 0, yFoot: 0, yTop: 1.5 },
  // panggung bengkel 0 → 1.5 dari 4 sisi
  { id: 'B_STEP_N', x: [38, 46], zFoot: -36, zTop: -40, openX: 0, yFoot: 0, yTop: 1.5 },
  { id: 'B_STEP_S', x: [38, 46], zFoot: -56, zTop: -52, openX: 0, yFoot: 0, yTop: 1.5 },
  { id: 'B_STEP_W', x: [30, 34], zFoot: -49, zTop: -43, openX: 0, yFoot: 0, yTop: 1.5, alongX: { z: [-49, -43], xFoot: 30, xTop: 34 } },
  { id: 'B_STEP_E', x: [50, 54], zFoot: -49, zTop: -43, openX: 0, yFoot: 0, yTop: 1.5, alongX: { z: [-49, -43], xFoot: 54, xTop: 50 } },
];

// ───────────────────────── spawn (5 slot per kelompok) — 'red' = peron stasiun Utara (penyerang babak 1), 'blue' = Pondok Kayu Selatan
export const LC_SPAWNS: Record<'blue' | 'red', Record<SpawnFloor, [number, number, number][]>> = {
  blue: { upper: [], ground: [[-22, 0, -74], [-11, 0, -77], [0, 0, -73.5], [11, 0, -77], [22, 0, -74]] },
  red: { upper: [], ground: [[-24, 0, 70.5], [-12, 0, 72.5], [0, 0, 70.5], [12, 0, 72.5], [24, 0, 70.5]] },
};
/** Arah hadap: Selatan menghadap Utara (+Z, yaw π), Utara menghadap Selatan (−Z, yaw 0). */
export const LC_SPAWN_YAW: Record<'blue' | 'red', number> = { blue: Math.PI, red: 0 };

// ───────────────────────── zona bom (AABB pemicu tanam) & titik tanam bawaan bot
export interface BombSite { id: 'A' | 'B'; min: [number, number, number]; max: [number, number, number]; botPlant: [number, number, number] }
export const LC_SITES: readonly BombSite[] = [
  { id: 'A', min: [-58.5, 0, -58.5], max: [-39.5, 6, -45], botPlant: [-49, 0, -49.5] },
  { id: 'B', min: [32, 0, -54], max: [52, 5, -38], botPlant: [37, 1.5, -46] },
];

// ───────────────────────── nama area (radar) & permukaan
export function lcZoneName(x: number, y: number, z: number): string {
  const ax = Math.abs(x);
  if ((z >= 62 && ax < 40) || (ax >= 40 && ax <= 48 && z >= 64 && z <= 72)) return 'Stasiun';
  if (z <= -64 && ax < 40) return 'Pondok Kayu';
  if (z > 4 && z < 16) {
    if (y < -1) return 'Sungai Beku';
    if (x < -40) return 'Jembatan Batu';
    if (x > 40) return 'Jembatan Kayu';
    if (ax < 10) return 'Jembatan Lonceng';
    return 'Tepi Sungai';
  }
  if (z >= 16) {
    if (x <= -38) return 'Hutan Pinus';
    if (x >= 38) return 'Gelanggang Es';
    if (ax >= 28) return 'Gang Rumah';
    return z >= 46 ? 'Alun-alun Stasiun' : 'Pasar Natal';
  }
  if (x <= -38) {
    if (z > -22) return 'Jalan Katedral';
    if (z > -36) return 'Plaza Katedral';
    if (z > -60) return 'Katedral (A)';
    return 'Jalur Sakristi';
  }
  if (x >= 38 && z > -36) return 'Jalan Pabrik';
  if (z > -30 && ax < 28) return 'Alun-alun Natal';
  if (ax < 5) return 'Jalan Lilin';
  if (ax <= 20 && z <= -44 && z >= -50) return 'Gang Roti Jahe';
  if (x < 0) return 'A-Pendek';
  if (x < 32) return 'B-Pendek';
  return 'Bengkel Sinterklas (B)';
}

const STYLE_SURF: Partial<Record<Style, SurfaceMaterial>> = {
  l_stall: 'wood', l_stallroof: 'wood', l_crate: 'wood', l_cart: 'wood', l_log: 'wood', l_hut: 'wood', l_wbridge: 'wood',
  l_wpost: 'wood', l_wroof: 'wood', l_pew: 'wood', l_confess: 'wood', l_pulpit: 'wood', l_stage: 'wood', l_sleigh: 'wood',
  l_reindeer: 'wood', l_nut: 'wood', l_kiosk: 'wood', l_stable: 'wood', l_manger: 'wood', l_treelot: 'wood', l_logwall: 'wood',
  l_lodge: 'wood', l_boat: 'wood', l_rink: 'wood', l_gift: 'carpet', l_canopy: 'metal', l_board: 'wood',
  l_carR: 'metal', l_carG: 'metal', l_tender: 'metal', l_loco: 'metal', l_bogie: 'metal', l_lamp: 'metal', l_arch: 'metal',
  l_conveyor: 'metal', l_ice: 'glass', l_icesc: 'glass', l_icefall: 'glass', l_bridge: 'snow', l_snowwall: 'snow', l_planter: 'snow',
  l_ground: 'snow', l_embank: 'snow', l_cliff: 'snow',
};
const FLOORISH = new Set<Style>(['l_ground', 'l_river']);
const OBJECTS = LC_BOXES.filter(b => !FLOORISH.has(b.style));
const STAIR_FRAMES = LC_STAIRS.map(s => ({ s, f: stairFrame(s) }));
const STAIR_SURF: Record<string, SurfaceMaterial> = { BR_E_RN: 'wood', BR_E_RS: 'wood', B_STEP_N: 'wood', B_STEP_S: 'wood', B_STEP_W: 'wood', B_STEP_E: 'wood',
  BR_W_RN: 'snow', BR_W_RS: 'snow', BR_C_RN: 'snow', BR_C_RS: 'snow' };
/** Gelanggang es (permukaan es di dalam papan). */
export const RINK = { x: [42.5, 55.5] as [number, number], z: [28.5, 47.5] as [number, number] };
/** Lantai area: dalam katedral = batu (karpet di lorong tengah), peron di bawah kanopi = batu, sisanya salju. */
function groundSurf(x: number, z: number): SurfaceMaterial {
  if (x > -58.5 && x < -39.5 && z > -58.5 && z < -37.5) return x > -50 && x < -48 ? 'carpet' : 'tile';
  if (z > 62 && z < 67.5 && Math.abs(x) < 36) return 'tile';
  if (x > RINK.x[0] && x < RINK.x[1] && z > RINK.z[0] && z < RINK.z[1]) return 'glass';
  return 'snow';
}
/** Material bentuk hull (AABB-nya) — sisanya (atap, pohon, gundukan) = salju. */
const HULL_SURF: Partial<Record<Style, SurfaceMaterial>> = {
  l_carousel: 'wood', l_bell: 'metal', l_loco: 'metal', l_carR: 'metal', l_carG: 'metal', l_fountain: 'tile', l_firepit: 'tile',
};
const HULL_BOXES = LC_HULLS.filter(h => HULL_SURF[h.style]).map(h => {
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < h.pts.length; i += 3) for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], h.pts[i + k]); mx[k] = Math.max(mx[k], h.pts[i + k]); }
  return { mn, mx, surf: HULL_SURF[h.style]! };
});
/** Permukaan di titik: parit sungai (es di dasar, tebing batu); benda yang disentuh → materialnya; tangga; lantai sesuai area. */
export function lcSurfaceAt(x: number, y: number, z: number): SurfaceMaterial {
  if (y < -0.05 && z > 3.95 && z < 16.05) {
    for (const b of OBJECTS) if (y >= b.min[1] - 0.05 && y <= b.max[1] + 0.05 && distToBoxXZ(b, x, z) <= 0.05) return STYLE_SURF[b.style] ?? 'tile';
    return y < -2.9 ? 'glass' : 'tile';
  }
  for (const b of OBJECTS) {
    if (y < b.min[1] - 0.05 || y > b.max[1] + 0.05 || distToBoxXZ(b, x, z) > 0.05) continue;
    return STYLE_SURF[b.style] ?? 'tile';
  }
  for (const { s, f } of STAIR_FRAMES) {
    if (x < f.x[0] - 0.05 || x > f.x[1] + 0.05 || z < f.z[0] - 0.05 || z > f.z[1] + 0.05) continue;
    if (Math.abs(y - stairHeightAt(f, x, z)) < 0.6) return STAIR_SURF[s.id] ?? 'tile';
  }
  if (y < 0.3 && y > -0.5) return groundSurf(x, z);
  for (const h of HULL_BOXES) if (x >= h.mn[0] - 0.05 && x <= h.mx[0] + 0.05 && y >= h.mn[1] - 0.05 && y <= h.mx[1] + 0.05
    && z >= h.mn[2] - 0.05 && z <= h.mx[2] + 0.05) return h.surf;
  return 'snow';
}

// ───────────────────────── latihan, kamera menu, probe pantulan
/** Mode Latihan: dummy Merah di semua area & elevasi (sungai, jembatan, panggung, katedral); pemain (Biru) mulai di Pondok Kayu. */
export const LC_PRACTICE: [number, number, number, boolean][] = [
  [-50, 0, 40, false], [-49, 3, 10, false], [0, 3, 12, false], [-24, -3, 10, false], [-12, 0, 30, false], [20, 0, -20, false],
  [-49, 0, -49.5, false], [-55, 0, -48, false], [42, 1.5, -43.5, false], [50, 0, 34, false], [-14, 0, -6, true], [0, 0, -27, true],
];
/** Kamera menu: orbit di atas alun-alun memandang pohon Natal raksasa & Jembatan Lonceng. */
export const LC_MENU_CAM: { look: [number, number, number]; rx: number; rz: number; y: number } = { look: [0, 11, -6], rx: 30, rz: 34, y: 20 };
/** CubeCamera pantulan: udara alun-alun di depan pohon. */
export const LC_ENV_PROBE: [number, number, number] = [0, 7, -2];
