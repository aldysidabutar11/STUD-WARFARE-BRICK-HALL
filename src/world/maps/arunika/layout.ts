// src/world/maps/arunika/layout.ts — denah CANDI ARUNIKA: kompleks candi di hutan tropis saat matahari terbit (map Bomb Mission ke-2,
// desain bebas Claude atas permintaan pengguna 2026-11-28 "sekreatif mungkin"; gaya candi Jawa, layout orisinal).
// Utara = +Z (penyerang / slot 'red': dermaga sungai), Selatan = −Z (bertahan / slot 'blue': wihara). Barat = −X.
//  • Zona A "Teras Stupa" (barat daya): teras batu Y 3 dengan stupa induk + 4 stupa kecil berkisi, tangga utara/timur/selatan.
//  • Zona B "Taman Air" (tenggara): pendopo bertiang beratap joglo di panggung 1.5, 2 kolam teratai, arca, kamboja.
//  • Tengah: Pasar Desa → Gapura Bentar (2 menara + pintu samping) → Pelataran dengan Candi Induk (memecah garis pandang tengah),
//    kolam pantul, 4 candi perwara, arca dwarapala → A-pendek (sudut barat daya) & B-pendek (sudut tenggara); lorong biksu ke wihara.
//  • Jalur barat "Jalan Beringin" (pohon beringin, lentera batu, reruntuhan) & jalur timur "Gua Air Terjun" (atap batu, pilar).
// Ukuran area main 120 × 160 u (±43 × 58 m) — sekelas Meridian Vault x2. Tinggi pelindung patuh GDD §4.4 (≤ 2.4, 4.0, ≥ 5.6).
import type { SurfaceMaterial } from '../../../core/EventBus';
import { makeRng } from '../../../core/Rng';
import { hashStr } from '../steelyard/visual/geo';
import { vnoise } from '../steelyard/visual/textures';
import { distToBoxXZ, stairFrame, stairHeightAt, type Box, type Cat, type SpawnFloor, type Stair, type Style } from '../../MapData';

/** Baris balok: [id, kategori, gaya, x0, x1, y0, y1, z0, z1]. */
type Row = [string, Cat, Style, number, number, number, number, number, number];

/** Lantai, panggung pendopo, teras stupa. */
export const AR_Y = { floor: 0, plinth: 1.5, terrace: 3 } as const;

/** Bangunan bertingkat (candi, menara gapura, cetiya, stupa): tiap tingkat = balok yang menyempit; visual dibangun dari balok yang
 *  sama (collider = visual). Tingkat = [y0, y1, sisip −X, sisip +X, sisip −Z, sisip +Z] dari tapak dasar. */
function tiers(id: string, cat: Cat, style: Style, x0: number, x1: number, z0: number, z1: number,
  levels: [number, number, number, number, number, number][]): Row[] {
  return levels.map(([y0, y1, a, b, c, d], i): Row => [`${id}_${i + 1}`, cat, style, x0 + a, x1 - b, y0, y1, z0 + c, z1 - d]);
}
/** Cetiya/candi perwara 6 × 6 × 8: kaki 2.4, tubuh, 2 tingkat atap. */
const SHRINE_TIERS: [number, number, number, number, number, number][] = [
  [0, 2.4, 0, 0, 0, 0], [2.4, 5.6, 0.6, 0.6, 0.6, 0.6], [5.6, 6.8, 1.1, 1.1, 1.1, 1.1], [6.8, 8, 1.8, 1.8, 1.8, 1.8],
];

const ROWS: Row[] = [
  // ── batas: tebing hutan Barat/Timur/Selatan, tanggul sungai Utara (di atasnya pembatas tak terlihat AR_BARRIERS → sungai terlihat)
  ['GROUND', 'shell', 'a_ground', -64, 64, -1, 0, -84, 82],
  ['OUT_W', 'shell', 'a_cliff', -64, -60, 0, 14, -84, 84],
  ['OUT_E', 'shell', 'a_cliff', 60, 64, 0, 14, -84, 84],
  ['OUT_S', 'shell', 'a_cliff', -60, 60, 0, 14, -84, -80],
  ['OUT_N_LOW', 'shell', 'a_embank', -60, 60, 0, 1.2, 80, 82],

  // ── Spawn Merah "Dermaga" (X −38…38, Z 66…80): 2 gerbang Selatan ke pasar, gerbang Barat & Timur ke jalur samping;
  //    tiap gerbang dibentengi aling-aling (tembok penghalang) di dalamnya → slot tidak terlihat dari luar
  ['RS_S1', 'spawn', 'a_wall', -38, -16, 0, 8, 64, 66],
  ['RS_S2', 'spawn', 'a_wall', -8, 8, 0, 8, 64, 66],
  ['RS_S3', 'spawn', 'a_wall', 16, 38, 0, 8, 64, 66],
  ['RS_W1', 'spawn', 'a_wall', -40, -38, 0, 8, 64, 69],
  ['RS_W2', 'spawn', 'a_wall', -40, -38, 0, 8, 77, 80],
  ['RS_E1', 'spawn', 'a_wall', 38, 40, 0, 8, 64, 69],
  ['RS_E2', 'spawn', 'a_wall', 38, 40, 0, 8, 77, 80],
  ['RS_GT_W1', 'spawn', 'a_bentar', -44, -38, 0, 12, 69, 71],
  ['RS_GT_W2', 'spawn', 'a_bentar', -44, -38, 0, 12, 75, 77],
  ['RS_GT_E1', 'spawn', 'a_bentar', 38, 44, 0, 12, 69, 71],
  ['RS_GT_E2', 'spawn', 'a_bentar', 38, 44, 0, 12, 75, 77],
  ['RS_AL_W', 'spawn', 'a_aling', -35, -34, 0, 6, 68.5, 77.5],
  ['RS_AL_E', 'spawn', 'a_aling', 34, 35, 0, 6, 68.5, 77.5],
  ['RS_AL_S', 'spawn', 'a_aling', -19, 19, 0, 6, 69, 70],

  // ── Jalur Barat "Jalan Beringin" (X −60…−38): beringin, batu, reruntuhan, pilar rebah, lentera, candi kecil di tebing
  ['W_TRUNK_1', 'cover', 'a_trunk', -54, -50, 0, 9, 54, 58],
  ['W_ROCK_1', 'cover', 'a_rock', -44, -40, 0, 4, 44, 48],
  ...tiers('W_SHRINE', 'wall', 'a_shrine', -60, -55, 38, 46, [[0, 2.4, 0, 0, 0, 0], [2.4, 5.6, 0, 0.6, 0.6, 0.6], [5.6, 6.8, 0, 1.1, 1.2, 1.2], [6.8, 8, 0, 1.6, 2, 2]]),
  ['W_RUIN_1', 'cover', 'a_ruin', -52, -46, 0, 4, 32, 34],
  ['W_PILLAR', 'cover', 'a_pillar', -60, -58, 0, 2.4, 24, 30],
  ...tiers('W_RG_1', 'wall', 'a_ruinT', -60, -54, 14, 20, [[0, 4.5, 0, 0, 0, 0], [4.5, 7.5, 0, 0.8, 0.6, 0.6], [7.5, 9, 0, 2.6, 0.9, 2.4]]),
  ...tiers('W_RG_2', 'wall', 'a_ruinT', -44, -38, 14, 20, [[0, 4.5, 0, 0, 0, 0], [4.5, 7.5, 0.8, 0, 0.6, 0.6], [7.5, 8.4, 2.2, 0, 2.6, 0.8]]),
  ['W_TRUNK_2', 'cover', 'a_trunk', -52, -48, 0, 9, 2, 6],
  ['W_RUIN_2', 'cover', 'a_ruin', -58, -54, 0, 2.4, -4, 0],
  ['W_TRUNK_3', 'cover', 'a_trunk', -54, -50, 0, 9, -16, -12],
  ['W_LANT_1', 'cover', 'a_lantern', -44, -42.8, 0, 2.4, 62, 63.2],
  ['W_LANT_2', 'cover', 'a_lantern', -58.8, -57.6, 0, 2.4, 48, 49.2],
  ['W_LANT_3', 'cover', 'a_lantern', -43, -41.8, 0, 2.4, 0, 1.2],

  // ── deret bangunan pemisah (rumah desa di sisi pasar, tembok candi di sisi pelataran & A/B-pendek) + gang Z 46…52
  ['W_ROW_C', 'wall', 'a_wall', -38, -30, 0, 9, -34, 22],
  ['W_ROW_M', 'wall', 'a_house', -38, -30, 0, 6, 22, 46],
  ['W_ROW_N', 'wall', 'a_house', -38, -30, 0, 6, 52, 64],
  ['E_ROW_C', 'wall', 'a_wall', 30, 38, 0, 9, -34, 22],
  ['E_ROW_M', 'wall', 'a_house', 30, 38, 0, 6, 22, 46],
  ['E_ROW_N', 'wall', 'a_house', 30, 38, 0, 6, 52, 64],

  // ── Pasar Desa (X −30…30, Z 30…64): lapak, sumur, gerobak, tumpukan peti & keranjang
  ['M_STALL_W1', 'cover', 'a_stall', -28, -22, 0, 2.4, 57, 59],
  ['M_STALL_W2', 'cover', 'a_stall', -28, -22, 0, 2.4, 40, 42],
  ['M_STALL_E1', 'cover', 'a_stall', 22, 28, 0, 2.4, 54, 56],
  ['M_STALL_E2', 'cover', 'a_stall', 22, 28, 0, 2.4, 37, 39],
  ['M_BANYAN', 'cover', 'a_trunk', -3, 3, 0, 9, 48, 54],
  ['M_WELL', 'cover', 'a_well', -20, -16, 0, 1.2, 46, 50],
  ['M_CART', 'cover', 'a_cart', 8, 13, 0, 2.4, 45, 48],
  ['M_CRATES_1', 'cover', 'a_crate', -15, -12, 0, 4, 54, 57],
  ['M_BASKETS', 'cover', 'a_basket', 15, 18, 0, 2.4, 57, 60],
  ['M_CRATES_2', 'cover', 'a_crate', -15, -12, 0, 4, 35, 38],

  // ── Gapura Bentar (Z 22…34): 2 menara (lorong tengah 10 u) + tembok bertepi pintu samping 4 u
  // candi bentar: tiap menara menyempit ke atas di 3 sisi, sisi dalam (bidang "terbelah") tegak rata
  ...tiers('G_TOWER_W', 'wall', 'a_tower', -15, -5, 22, 34, [[0, 5, 0, 0, 0, 0], [5, 9, 1, 0, 1, 1], [9, 12, 2, 0, 2, 2], [12, 14, 3.5, 0, 3.5, 3.5]]),
  ...tiers('G_TOWER_E', 'wall', 'a_tower', 5, 15, 22, 34, [[0, 5, 0, 0, 0, 0], [5, 9, 0, 1, 1, 1], [9, 12, 0, 2, 2, 2], [12, 14, 0, 3.5, 3.5, 3.5]]),
  ['G_WALL_W1', 'wall', 'a_wall', -30, -26, 0, 10, 26, 30],
  ['G_WALL_W2', 'wall', 'a_wall', -22, -15, 0, 10, 26, 30],
  ['G_LINT_W', 'wall', 'a_lintel', -26, -22, 6, 10, 26, 30],
  ['G_WALL_E1', 'wall', 'a_wall', 15, 22, 0, 10, 26, 30],
  ['G_WALL_E2', 'wall', 'a_wall', 26, 30, 0, 10, 26, 30],
  ['G_LINT_E', 'wall', 'a_lintel', 22, 26, 6, 10, 26, 30],

  // ── Pelataran (X −30…30, Z −22…22): Candi Induk, kolam pantul (airnya dangkal, bisa diseberangi), 4 candi perwara, dwarapala
  // Candi Induk: kaki 4, tubuh, 3 tingkat atap + ratna
  ...tiers('C_TEMPLE', 'wall', 'a_temple', -8, 8, -10, 6, [[0, 4, 0, 0, 0, 0], [4, 9, 1.5, 1.5, 1.5, 1.5], [9, 12, 3, 3, 3, 3],
    [12, 14.5, 4.5, 4.5, 4.5, 4.5], [14.5, 16.5, 6, 6, 6, 6], [16.5, 18.5, 7.4, 7.4, 7.4, 7.4]]),
  ['C_POOL_N', 'cover', 'a_pond', -8, 8, 0, 0.5, 14.4, 15],
  ['C_POOL_S', 'cover', 'a_pond', -8, 8, 0, 0.5, 9, 9.6],
  ['C_POOL_W', 'cover', 'a_pond', -8, -7.4, 0, 0.5, 9.6, 14.4],
  ['C_POOL_E', 'cover', 'a_pond', 7.4, 8, 0, 0.5, 9.6, 14.4],
  ['C_STATUE_GW', 'cover', 'a_statue', -11, -8, 0, 4, 17, 20],
  ['C_STATUE_GE', 'cover', 'a_statue', 8, 11, 0, 4, 17, 20],
  ...tiers('C_SHRINE_NW', 'wall', 'a_shrine', -28, -22, 12, 18, SHRINE_TIERS),
  ...tiers('C_SHRINE_NE', 'wall', 'a_shrine', 22, 28, 12, 18, SHRINE_TIERS),
  ...tiers('C_SHRINE_SW', 'wall', 'a_shrine', -28, -22, -18, -12, SHRINE_TIERS),
  ...tiers('C_SHRINE_SE', 'wall', 'a_shrine', 22, 28, -18, -12, SHRINE_TIERS),
  ['C_STATUE_W', 'cover', 'a_statue', -19, -16, 0, 4, -4, -1],
  ['C_STATUE_E', 'cover', 'a_statue', 16, 19, 0, 4, -4, -1],
  ['C_LANT_1', 'cover', 'a_lantern', -14, -12.8, 0, 2.4, 10, 11.2],
  ['C_LANT_2', 'cover', 'a_lantern', 12.8, 14, 0, 2.4, 10, 11.2],
  ['C_LANT_3', 'cover', 'a_lantern', -14, -12.8, 0, 2.4, -17, -15.8],
  ['C_LANT_4', 'cover', 'a_lantern', 12.8, 14, 0, 2.4, -17, -15.8],
  ['C_PLANT_W', 'cover', 'a_planter', -26, -22, 0, 2.4, -2, 4],
  ['C_PLANT_E', 'cover', 'a_planter', 22, 26, 0, 2.4, -2, 4],

  // ── Wihara (X −19…19, Z −64…−22): blok asrama + Lorong Biksu 10 u; Balai Genta bertiang (Z −46…−38) dengan pintu samping
  //    ke A-pendek & B-pendek (rotasi bertahan antar zona, jalur tengah penyerang)
  ['MON_W1', 'wall', 'a_wall', -19, -5, 0, 10, -64, -46],
  ['MON_W2', 'wall', 'a_wall', -19, -5, 0, 10, -38, -22],
  ['MON_WH_S', 'wall', 'a_wall', -19, -12, 0, 10, -46, -44],
  ['MON_WH_N', 'wall', 'a_wall', -19, -12, 0, 10, -40, -38],
  ['MON_WH_L', 'wall', 'a_lintel', -19, -12, 6, 10, -44, -40],
  ['MON_E1', 'wall', 'a_wall', 5, 19, 0, 10, -64, -46],
  ['MON_E2', 'wall', 'a_wall', 5, 19, 0, 10, -38, -22],
  ['MON_EH_S', 'wall', 'a_wall', 12, 19, 0, 10, -46, -44],
  ['MON_EH_N', 'wall', 'a_wall', 12, 19, 0, 10, -40, -38],
  ['MON_EH_L', 'wall', 'a_lintel', 12, 19, 6, 10, -44, -40],
  ['MON_COL_1', 'pillar', 'a_column', -9, -8, 0, 7, -46, -45],
  ['MON_COL_2', 'pillar', 'a_column', 8, 9, 0, 7, -46, -45],
  ['MON_COL_3', 'pillar', 'a_column', -9, -8, 0, 7, -39, -38],
  ['MON_COL_4', 'pillar', 'a_column', 8, 9, 0, 7, -39, -38],
  ['MON_ROOF', 'wall', 'a_roof', -12, 12, 7, 8, -46, -38],
  ['MON_BELL', 'cover', 'a_bell', -1.5, 1.5, 0, 6, -43.5, -40.5],
  ['MON_GATE', 'wall', 'a_lintel', -5, 5, 7, 10, -24, -22],
  ['MON_URN_1', 'cover', 'a_urn', -3, -1, 0, 2.4, -31, -29],
  ['MON_URN_2', 'cover', 'a_urn', 1, 3, 0, 2.4, -58, -56],

  // ── Zona A "Teras Stupa" (X −60…−19, Z −64…−34): teras batu Y 3, stupa induk + 4 stupa kecil berkisi, 3 tangga
  ['A_TERRACE', 'mass', 'a_terrace', -54, -30, 0, 3, -52, -34],
  // stupa induk: lapik 8 × 8 + genta (hull AR_HULLS) + harmika + yasti; 4 stupa kecil = lapik 3 × 3 + genta berkisi (hull)
  ...tiers('A_STUPA', 'wall', 'a_stupa', -46, -38, -47, -39, [[3, 5.5, 0, 0, 0, 0], [10, 11, 3.2, 3.2, 3.2, 3.2], [11, 15, 3.6, 3.6, 3.6, 3.6]]),
  ['A_SST_1', 'cover', 'a_stupaS', -53.4, -50.4, 3, 4, -51.4, -48.4],
  ['A_SST_2', 'cover', 'a_stupaS', -33.6, -30.6, 3, 4, -51.4, -48.4],
  ['A_SST_3', 'cover', 'a_stupaS', -53.4, -50.4, 3, 4, -37.6, -34.6],
  ['A_SST_4', 'cover', 'a_stupaS', -33.6, -30.6, 3, 4, -37.6, -34.6],
  ['A_BAL_N1', 'rail', 'a_balus', -54, -46, 3, 4.2, -34.6, -34],
  ['A_BAL_N2', 'rail', 'a_balus', -38, -30, 3, 4.2, -34.6, -34],
  ['A_BAL_S1', 'rail', 'a_balus', -54, -46, 3, 4.2, -52, -51.4],
  ['A_BAL_S2', 'rail', 'a_balus', -38, -30, 3, 4.2, -52, -51.4],
  ['A_BAL_E1', 'rail', 'a_balus', -30.6, -30, 3, 4.2, -51.4, -47],
  ['A_BAL_E2', 'rail', 'a_balus', -30.6, -30, 3, 4.2, -39, -34.6],
  ['A_BAL_W', 'rail', 'a_balus', -54, -53.4, 3, 4.2, -51.4, -34.6],
  ['A_STONE', 'cover', 'a_rock', -52, -48, 0, 2.4, -31, -28],
  ['A_RUIN', 'cover', 'a_ruin', -60, -57, 0, 4, -50, -42],
  ['A_LANT_1', 'cover', 'a_lantern', -29.4, -28.2, 0, 2.4, -21, -19.8],
  ['A_CRATES', 'cover', 'a_crate', -29, -26, 0, 4, -58, -55],
  ['A_ROCK', 'cover', 'a_rock', -59, -56, 0, 2.4, -63, -60],

  // ── Zona B "Taman Air" (X 19…60, Z −64…−34): pendopo bertiang beratap joglo di panggung 1.5, 2 kolam teratai, arca, kamboja
  ['B_PLAT', 'mass', 'a_plinth', 36, 52, 0, 1.5, -50, -38],
  ['B_COL_1', 'pillar', 'a_column', 37.5, 38.5, 1.5, 8, -48.5, -47.5],
  ['B_COL_2', 'pillar', 'a_column', 43.5, 44.5, 1.5, 8, -48.5, -47.5],
  ['B_COL_3', 'pillar', 'a_column', 49.5, 50.5, 1.5, 8, -48.5, -47.5],
  ['B_COL_4', 'pillar', 'a_column', 37.5, 38.5, 1.5, 8, -40.5, -39.5],
  ['B_COL_5', 'pillar', 'a_column', 43.5, 44.5, 1.5, 8, -40.5, -39.5],
  ['B_COL_6', 'pillar', 'a_column', 49.5, 50.5, 1.5, 8, -40.5, -39.5],
  ['B_ROOF', 'wall', 'a_roof', 35, 53, 8, 9, -51, -37],
  ['B_ALTAR', 'cover', 'a_altar', 43, 45, 1.5, 3.9, -46.5, -44.5],
  ['B_POND1_N', 'cover', 'a_pond', 20, 25.8, 0, 0.4, -56.6, -56],
  ['B_POND1_S', 'cover', 'a_pond', 20, 25.8, 0, 0.4, -62, -61.4],
  ['B_POND1_W', 'cover', 'a_pond', 20, 20.6, 0, 0.4, -61.4, -56.6],
  ['B_POND1_E', 'cover', 'a_pond', 25.2, 25.8, 0, 0.4, -61.4, -56.6],
  ['B_POND2_N', 'cover', 'a_pond', 52, 59, 0, 0.4, -56.6, -56],
  ['B_POND2_S', 'cover', 'a_pond', 52, 59, 0, 0.4, -62, -61.4],
  ['B_POND2_W', 'cover', 'a_pond', 52, 52.6, 0, 0.4, -61.4, -56.6],
  ['B_POND2_E', 'cover', 'a_pond', 58.4, 59, 0, 0.4, -61.4, -56.6],
  ['B_STATUE', 'cover', 'a_statue', 24, 27, 0, 4, -50, -47],
  ['B_TRUNK_1', 'cover', 'a_trunk', 56, 57.2, 0, 8, -53, -51.8],
  ['B_TRUNK_2', 'cover', 'a_trunk', 26.5, 27.7, 0, 8, -41, -39.8],
  ['B_PLANTER', 'cover', 'a_planter', 53, 57, 0, 2.4, -32, -28],
  ['B_LANT', 'cover', 'a_lantern', 33, 34.2, 0, 2.4, -55, -53.8],
  ['B_CRATES', 'cover', 'a_crate', 26, 29, 0, 4, -27, -24],

  // ── Jalur Timur "Gua Air Terjun" (X 38…60): atap batu Z −10…28 berlubang (sumur cahaya di atas kolam air terjun X 50…60 Z 3…15
  //    + lubang Z 20…25), pilar batu, batu, beringin, lentera
  ['E_CAVE_R1', 'wall', 'a_cave', 38, 60, 9, 12, -10, 3],
  ['E_CAVE_R2', 'wall', 'a_cave', 38, 50, 9, 12, 3, 15],
  ['E_CAVE_R3', 'wall', 'a_cave', 38, 60, 9, 12, 15, 20],
  ['E_CAVE_R4', 'wall', 'a_cave', 38, 41, 9, 12, 20, 25],
  ['E_CAVE_R5', 'wall', 'a_cave', 47, 60, 9, 12, 20, 25],
  ['E_CAVE_R6', 'wall', 'a_cave', 38, 60, 9, 12, 25, 28],
  ['E_PIL_1', 'wall', 'a_rock', 46, 50, 0, 9, 2, 6],
  ['E_PIL_2', 'wall', 'a_rock', 52, 56, 0, 9, 16, 20],
  ['E_POOL_W', 'cover', 'a_pond', 52.4, 53, 0, 0.4, 3.4, 14.6],
  ['E_POOL_N', 'cover', 'a_pond', 53, 60, 0, 0.4, 14, 14.6],
  ['E_POOL_S', 'cover', 'a_pond', 53, 60, 0, 0.4, 3.4, 4],
  ['E_ROCK_1', 'cover', 'a_rock', 40, 43, 0, 2.4, 10, 13],
  ['E_ROCK_2', 'cover', 'a_rock', 54, 57, 0, 4, -6, -3],
  ['E_ROCK_3', 'cover', 'a_rock', 41, 45, 0, 4, 44, 48],
  ['E_TRUNK_1', 'cover', 'a_trunk', 44, 47, 0, 8, 58, 61],
  ['E_TRUNK_2', 'cover', 'a_trunk', 52, 55, 0, 8, 36, 39],
  ['E_LANT_1', 'cover', 'a_lantern', 42.8, 44, 0, 2.4, 62, 63.2],

  // ── Spawn Biru "Wihara" (X −40…40, Z −80…−66): tembok Utara dengan 3 gerbang (A, Lorong Biksu, B), 3 aling-aling 3 u di
  //    belakangnya (celah 4.5 u di antaranya, tidak segaris gerbang mana pun), cetiya di belakang
  ['BS_N1', 'spawn', 'a_wall', -40, -36, 0, 8, -66, -64],
  ['BS_N2', 'spawn', 'a_wall', -28, -5, 0, 8, -66, -64],
  ['BS_N3', 'spawn', 'a_wall', 5, 28, 0, 8, -66, -64],
  ['BS_N4', 'spawn', 'a_wall', 36, 40, 0, 8, -66, -64],
  ['BLK_SW', 'mass', 'a_cliff', -60, -40, 0, 12, -80, -64],
  ['BLK_SE', 'mass', 'a_cliff', 40, 60, 0, 12, -80, -64],
  ['BS_AL_A', 'spawn', 'a_aling', -40, -20.5, 0, 6, -70, -69],
  ['BS_AL_C', 'spawn', 'a_aling', -16, 16, 0, 6, -70, -69],
  ['BS_AL_B', 'spawn', 'a_aling', 20.5, 40, 0, 6, -70, -69],
  ...tiers('BS_SHRINE', 'wall', 'a_shrine', -4, 4, -80, -76, [[0, 2, 0, 0, 0, 0], [2, 4.6, 0.6, 0.6, 0, 0.6], [4.6, 6, 1.6, 1.6, 0, 1.2]]),
];

export const AR_BOXES: Box[] = ROWS.map(([id, cat, style, x0, x1, y0, y1, z0, z1]) => ({ id, cat, style, min: [x0, y0, z0], max: [x1, y1, z1] }));

// ───────────────────────── bentuk bulat/miring (collider convexHull, visual dari profil yang SAMA)
/** Collider cembung (Rapier convexHull) — genta stupa, atap pelana rumah, atap joglo. `cover` = dihitung pelindung (tinggi §4.4). */
export interface ArHull { id: string; style: Style; pts: number[]; cover?: boolean }
/** Profil genta [y, jari-jari] (dari dasar ke puncak). */
export type BellProfile = readonly (readonly [number, number])[];
/** Genta stupa induk (Borobudur): mangkuk menggembung lalu membulat ke harmika. */
export const STUPA_BELL: BellProfile = [[5.5, 3.3], [6.2, 3.6], [7.4, 3.65], [8.4, 3.35], [9.2, 2.7], [9.8, 1.8], [10, 1.2]];
/** Genta stupa kecil berkisi (lapik 3 × 3, puncak 7.0 = 4.0 di atas teras → pita cover §4.4 aman). */
export const SMALL_BELL: BellProfile = [[4, 1.15], [4.5, 1.38], [5.4, 1.42], [6.2, 1.15], [6.7, 0.75], [7, 0.4]];
export const BELL_SEG = 16;
export function bellPts(cx: number, cz: number, prof: BellProfile): number[] {
  const out: number[] = [];
  for (const [y, r] of prof) for (let i = 0; i < BELL_SEG; i++) {
    const a = (i / BELL_SEG) * Math.PI * 2;
    out.push(cx + Math.cos(a) * r, y, cz + Math.sin(a) * r);
  }
  return out;
}
/** Atap pelana sepanjang Z (rumah desa): lis 0.5 di luar tembok samping, ujung pelana `oz0/oz1` (0 = menempel tembok tetangga). */
export function gablePts(x0: number, x1: number, z0: number, z1: number, yEave: number, yRidge: number, oz0: number, oz1: number): number[] {
  const o = 0.5, cx = (x0 + x1) / 2, a = z0 - oz0, b = z1 + oz1;
  return [x0 - o, yEave, a, x1 + o, yEave, a, x0 - o, yEave, b, x1 + o, yEave, b, cx, yRidge, a, cx, yRidge, b];
}
/** Limas terpancung (rok joglo / brunjung): alas (x0..x1, z0..z1) di y0, atas menyempit `ins` di y1 (ins ≥ setengah lebar → puncak). */
export function frustumPts(x0: number, x1: number, z0: number, z1: number, y0: number, y1: number, insX: number, insZ: number): number[] {
  const tx0 = Math.min(x0 + insX, (x0 + x1) / 2 - 0.05), tx1 = Math.max(x1 - insX, (x0 + x1) / 2 + 0.05);
  const tz0 = Math.min(z0 + insZ, (z0 + z1) / 2 - 0.05), tz1 = Math.max(z1 - insZ, (z0 + z1) / 2 + 0.05);
  return [x0, y0, z0, x1, y0, z0, x0, y0, z1, x1, y0, z1, tx0, y1, tz0, tx1, y1, tz0, tx0, y1, tz1, tx1, y1, tz1];
}
export const AR_HULLS: ArHull[] = [
  { id: 'A_STUPA_BELL', style: 'a_stupa', pts: bellPts(-42, -43, STUPA_BELL) },
  ...([[-51.9, -49.9], [-32.1, -49.9], [-51.9, -36.1], [-32.1, -36.1]] as const).map(([x, z], i): ArHull =>
    ({ id: `A_SST_${i + 1}_BELL`, style: 'a_stupaS', pts: bellPts(x, z, SMALL_BELL), cover: true })),
  // rumah desa: atap pelana genteng (tembok 6, bubungan 10)
  { id: 'W_ROW_M_ROOF', style: 'a_house', pts: gablePts(-38, -30, 22, 46, 6, 10, 0, 0.5) },
  { id: 'W_ROW_N_ROOF', style: 'a_house', pts: gablePts(-38, -30, 52, 64, 6, 10, 0.5, 0) },
  { id: 'E_ROW_M_ROOF', style: 'a_house', pts: gablePts(30, 38, 22, 46, 6, 10, 0, 0.5) },
  { id: 'E_ROW_N_ROOF', style: 'a_house', pts: gablePts(30, 38, 52, 64, 6, 10, 0.5, 0) },
  // atap joglo: rok landai di atas pelat + brunjung curam
  { id: 'B_ROOF_SKIRT', style: 'a_roof', pts: frustumPts(35, 53, -51, -37, 9, 10.4, 4.5, 3.5) },
  { id: 'B_ROOF_PEAK', style: 'a_roof', pts: frustumPts(39.5, 48.5, -47.5, -40.5, 10.4, 13.4, 3.9, 3.0) },
  { id: 'MON_ROOF_SKIRT', style: 'a_roof', pts: frustumPts(-12, 12, -46, -38, 8, 9.2, 5, 2) },
  { id: 'MON_ROOF_PEAK', style: 'a_roof', pts: frustumPts(-7, 7, -44, -40, 9.2, 11.6, 6.2, 1.7) },
];

// ───────────────────────── pohon jalur (balok a_trunk): BATANG = COLLIDER
// Laporan pengguna 2026-12-01 (tangkapan layar Pasar Desa): menembak di samping batang beringin tertahan "lapisan bening". Dulu collider =
// kotak penuh tapak (beringin 3–6 u, kamboja 1.2 × 8) padahal batang visual hanya ±0.62 × setengah lebar → udara padat 1–2.4 u di samping
// batang & kolom tak terlihat di atas batang kamboja. Kini satu bentuk dipakai visual (nature.ts) DAN collider (convexHull).
/** Beringin = prisma segi-12 meruncing yang MENGISI tapak (apotema 0.96 × setengah lebar; menjaga fungsi pelindung & pemotong garis
 *  pandang pasar), akar napas menempel di permukaannya; kamboja = prisma segi-8 r 0.4 × lebar sampai Y 5 (dahan & daun di atasnya tanpa
 *  collider). Penentu jenis sama dengan nature.emitTrees: lebar X ≥ 3 = beringin. */
export const AR_TREE = { banyanMin: 3, banyanSides: 12, banyanFill: 0.96, banyanTop: 0.8, kambojaSides: 8, kambojaR: 0.4, kambojaH: 5, kambojaTop: 0.8 } as const;
export interface TreeTrunk { cx: number; cz: number; y0: number; y1: number; r0: number; r1: number; sides: number; banyan: boolean }
export function treeTrunk(b: Box): TreeTrunk {
  const ex = b.max[0] - b.min[0], ez = b.max[2] - b.min[2], cx = (b.min[0] + b.max[0]) / 2, cz = (b.min[2] + b.max[2]) / 2;
  if (ex >= AR_TREE.banyanMin) {
    const n = AR_TREE.banyanSides, r0 = (Math.min(ex, ez) / 2) * AR_TREE.banyanFill / Math.cos(Math.PI / n);
    return { cx, cz, y0: b.min[1], y1: b.max[1], r0, r1: r0 * AR_TREE.banyanTop, sides: n, banyan: true };
  }
  const r0 = ex * AR_TREE.kambojaR;
  return { cx, cz, y0: b.min[1], y1: Math.min(b.max[1], AR_TREE.kambojaH), r0, r1: r0 * AR_TREE.kambojaTop, sides: AR_TREE.kambojaSides, banyan: false };
}
/** Titik hull batang = verteks prisma visual (Geo.prismY fase 0). */
export function treeHullPts(b: Box): number[] {
  const t = treeTrunk(b);
  return prismPts(t.cx, t.cz, t.r0, t.r1, t.y0, t.y1, t.sides);
}

// ───────────────────────── properti: COLLIDER = VISUAL
// Sapuan konsistensi kedalaman (pw/map_depth.js, 2026-12-01): dulu SEMUA properti = kotak penuh tapak padahal visualnya bulat / berlubang
// / menyempit → udara padat di samping tiang pendopo, arca, lapak pasar, sumur, gerobak, lentera, tungku, genta, pilar rebah, batu, tingkat
// atas candi bentar, reruntuhan gompal, lapik & payung stupa, lis genteng puncak tembok. Tiap bentuk ditulis SEKALI di sini (fungsi
// *Parts) dan dipakai visual (emit.ts) DAN collider (colliders.ts lewat arColShape). Balok data AR_BOXES (pita cover, nav, bake) tetap.
export interface ColBox { min: [number, number, number]; max: [number, number, number] }
export interface ColShape { boxes: ColBox[]; hulls: number[][] }
export interface PrismDef { cx: number; cz: number; r0: number; r1: number; y0: number; y1: number; n: number; phase?: number }
const cb = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): ColBox => ({ min: [x0, y0, z0], max: [x1, y1, z1] });
const okBox = (c: ColBox) => c.max[0] - c.min[0] > 0.02 && c.max[1] - c.min[1] > 0.02 && c.max[2] - c.min[2] > 0.02;
/** Titik prisma tegak segi-n = verteks Geo.prismY (sudut fase + i/n·2π, x = cx + cos·r, z = cz + sin·r). */
export function prismPts(cx: number, cz: number, r0: number, r1: number, y0: number, y1: number, n: number, phase = 0): number[] {
  const out: number[] = [];
  for (const [y, r] of [[y0, r0], [y1, r1]] as const) for (let i = 0; i < n; i++) {
    const a = phase + (i / n) * Math.PI * 2;
    out.push(cx + Math.cos(a) * r, y, cz + Math.sin(a) * r);
  }
  return out;
}
const prismOf = (p: PrismDef) => prismPts(p.cx, p.cz, p.r0, p.r1, p.y0, p.y1, p.n, p.phase ?? 0);
/** Titik permukaan putar = verteks lathe() di emit.ts (profil [y, r], seg segi, fase 0). */
export function lathePts(cx: number, cz: number, prof: readonly (readonly [number, number])[], seg: number): number[] {
  const out: number[] = [];
  for (const [y, r] of prof) for (let i = 0; i < seg; i++) { const a = (i / seg) * Math.PI * 2; out.push(cx + Math.cos(a) * r, y, cz + Math.sin(a) * r); }
  return out;
}

/** Batu besar (a_rock): badan bawah (tapak penuh, sudut tegak terpotong, tepi atas miring) + blok atas menyempit (acak per id). */
export interface ChamferPart { x0: number; y0: number; z0: number; x1: number; y1: number; z1: number; c: number }
export function rockParts(b: Box): ChamferPart[] {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max, rng = makeRng(hashStr(b.id)), h = y1 - y0;
  const ix = (x1 - x0) * (0.12 + rng() * 0.12), iz = (z1 - z0) * (0.12 + rng() * 0.12);
  return [
    { x0, y0, z0, x1, y1: y1 - h * 0.25, z1, c: 0.45 },
    { x0: x0 + ix, y0: y1 - h * 0.3, z0: z0 + iz, x1: x1 - ix * 0.6, y1, z1: z1 - iz * 0.8, c: 0.35 },
  ];
}
/** Cincin oktagon blok bersudut terpotong: A kaki, B awal tepi miring, C puncak (masuk cc). Dipakai visual & hull. */
export function chamferRings(p: ChamferPart): { A: [number, number, number][]; B: [number, number, number][]; C: [number, number, number][] } {
  const { x0, y0, z0, x1, y1, z1 } = p, cc = Math.min(p.c, (x1 - x0) / 3, (z1 - z0) / 3, (y1 - y0) / 3);
  const ring = (y: number, ins: number): [number, number, number][] => [
    [x0 + cc + ins, y, z0 + ins], [x1 - cc - ins, y, z0 + ins], [x1 - ins, y, z0 + cc + ins], [x1 - ins, y, z1 - cc - ins],
    [x1 - cc - ins, y, z1 - ins], [x0 + cc + ins, y, z1 - ins], [x0 + ins, y, z1 - cc - ins], [x0 + ins, y, z0 + cc + ins]];
  return { A: ring(y0, 0), B: ring(y1 - cc, 0), C: ring(y1, cc) };
}
export function chamferHullPts(p: ChamferPart): number[] { const { A, B, C } = chamferRings(p); return [...A, ...B, ...C].flat(); }

/** Tiang jati pendopo/wihara: umpak batu, alas segi-8, tiang segi-12, sunduk (kepala) kotak, cincin emas. */
export function columnParts(b: Box) {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, w = Math.min(x1 - x0, z1 - z0);
  return {
    base: cb(cx - w * 0.46, y0, cz - w * 0.46, cx + w * 0.46, y0 + 0.45, cz + w * 0.46),
    plinth: { cx, cz, r0: w * 0.4, r1: w * 0.32, y0: y0 + 0.45, y1: y0 + 0.7, n: 8, phase: Math.PI / 8 } as PrismDef,
    shaft: { cx, cz, r0: w * 0.34, r1: w * 0.34, y0: y0 + 0.7, y1: y1 - 0.6, n: 12 } as PrismDef,
    cap: cb(cx - w * 0.5, y1 - 0.6, cz - w * 0.5, cx + w * 0.5, y1, cz + w * 0.5),
    ring: { cx, cz, r0: w * 0.36, r1: w * 0.36, y0: y1 - 0.75, y1: y1 - 0.6, n: 12 } as PrismDef,
  };
}
/** Lentera batu: alas, tiang, lis, 4 tiang sudut rumah lampu + api, papan atas, atap limas. */
export function lanternParts(b: Box) {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, w = x1 - x0;
  const h0 = y1 - 0.92, h1 = y1 - 0.4, p = 0.14, fy = (h0 + h1) / 2, fh = (h1 - h0) * 0.35;
  return {
    base: cb(x0, y0, z0, x1, y0 + 0.3, z1),
    shaft: cb(cx - w * 0.28, y0 + 0.3, cz - w * 0.28, cx + w * 0.28, y1 - 1.0, cz + w * 0.28),
    ledge: cb(x0 + 0.05, y1 - 1.0, z0 + 0.05, x1 - 0.05, h0, z1 - 0.05),
    posts: ([[x0 + 0.08, z0 + 0.08], [x1 - 0.08 - p, z0 + 0.08], [x0 + 0.08, z1 - 0.08 - p], [x1 - 0.08 - p, z1 - 0.08 - p]] as const)
      .map(([x, z]) => cb(x, h0, z, x + p, h1, z + p)),
    flame: cb(cx - w * 0.18, fy - fh, cz - w * 0.18, cx + w * 0.18, fy + fh, cz + w * 0.18),
    slab: cb(x0, h1, z0, x1, h1 + 0.12, z1),
    roof: { cx, cz, r0: w * 0.5, r1: 0.05, y0: h1 + 0.12, y1, n: 4, phase: Math.PI / 4 } as PrismDef,
  };
}
/** Sumur batu segi-8 (sisi rata = tepi tapak): dinding sampai muka air, bibir 0.25 (cincin), 2 tiang + palang kerekan. */
export function wellParts(b: Box) {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, r = (x1 - x0) / 2 / Math.cos(Math.PI / 8);
  return {
    cx, cz, r, rIn: r * 0.82, y0, y1, water: y1 - 0.25, n: 8, phase: Math.PI / 8,
    posts: [-1, 1].map(sg => cb(cx + sg * r * 0.8 - 0.12, y1, cz - 0.12, cx + sg * r * 0.8 + 0.12, 3.6, cz + 0.12)),
    bar: cb(cx - r * 0.85, 3.4, cz - 0.1, cx + r * 0.85, 3.6, cz + 0.1),
  };
}
/** Gerobak: bak, papan atas, 2 roda cakram (sumbu Z) di kedua sisi. */
export function cartParts(b: Box) {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max, cx = (x0 + x1) / 2, r = 1.05, t = 0.36;
  return {
    body: cb(x0 + 0.1, y0, z0 + 0.35, x1 - 0.1, y1 - 0.5, z1 - 0.35),
    top: cb(x0, y1 - 0.5, z0 + 0.25, x1, y1, z1 - 0.25),
    wheels: ([[z0, z0 + t, -1], [z1 - t, z1, 1]] as const).map(([za, zb, side]) => ({ cx, cy: y0 + r, r, za, zb, side, n: 12 })),
  };
}
/** Arca: dwarapala (berlutut, gada) / Buddha bersila di atas teratai. */
export function statueParts(b: Box) {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, w = x1 - x0;
  const base = cb(x0, y0, z0, x1, y0 + 1.1, z1);
  if (b.id === 'B_STATUE') return {
    cx, cz, w, base, buddha: {
      lotus: { cx, cz, r0: w * 0.46, r1: w * 0.46, y0: y0 + 1.1, y1: y0 + 1.45, n: 12 } as PrismDef,
      lap: cb(cx - w * 0.42, y0 + 1.45, cz - w * 0.3, cx + w * 0.42, y0 + 1.95, cz + w * 0.3),
      body: cb(cx - w * 0.22, y0 + 1.95, cz - w * 0.16, cx + w * 0.22, y0 + 3.0, cz + w * 0.16),
      head: { cx, cz, r0: w * 0.15, r1: w * 0.12, y0: y0 + 3.0, y1: y0 + 3.62, n: 10 } as PrismDef,
      ush: { cx, cz, r0: w * 0.08, r1: 0.02, y0: y0 + 3.62, y1: y1 - 0.02, n: 8 } as PrismDef,
    }, dvara: null,
  };
  return {
    cx, cz, w, base, buddha: null, dvara: {
      legs: cb(cx - w * 0.36, y0 + 1.1, cz - w * 0.32, cx + w * 0.36, y0 + 1.7, cz + w * 0.36),
      body: cb(cx - w * 0.3, y0 + 1.7, cz - w * 0.28, cx + w * 0.3, y0 + 3.0, cz + w * 0.2),
      head: cb(cx - w * 0.24, y0 + 3.0, cz - w * 0.2, cx + w * 0.24, y1 - 0.05, cz + w * 0.24),
      crown: cb(cx - w * 0.26, y1 - 0.25, cz - w * 0.22, cx + w * 0.26, y1, cz + w * 0.22),
      club: cb(cx + w * 0.3, y0 + 1.1, cz + w * 0.1, cx + w * 0.46, y0 + 3.1, cz + w * 0.3),
    },
  };
}
/** Genta perunggu di rangka jati: profil lathe CEMBUNG (jari-jari menyempit makin cepat ke atas) → hull Rapier = visual persis. Dulu
 *  berpinggang (0.98 → 0.86) → hull cembung 0.09 u lebih gemuk di pinggang. */
export const BELL_PROF: readonly (readonly [number, number])[] = [[1.25, 1.18], [1.5, 1.17], [2.2, 1.12], [3.4, 1.0], [4.3, 0.88], [4.65, 0.62], [4.8, 0.2]];
export function bellParts(b: Box) {
  const [x0, y0] = b.min, [x1, y1] = b.max, cx = (x0 + x1) / 2, cz = (b.min[2] + b.max[2]) / 2;
  return {
    cx, cz, seg: 16, prof: BELL_PROF,
    posts: [cb(x0, y0, cz - 0.25, x0 + 0.4, y1 - 0.4, cz + 0.25), cb(x1 - 0.4, y0, cz - 0.25, x1, y1 - 0.4, cz + 0.25)],
    feet: [cb(x0, y0, cz - 0.35, x0 + 0.5, y0 + 0.4, cz + 0.35), cb(x1 - 0.5, y0, cz - 0.35, x1, y0 + 0.4, cz + 0.35)],
    beam: cb(x0, y1 - 0.5, cz - 0.3, x1, y1, cz + 0.3),
    trim: cb(x0 + 0.4, y1 - 0.55, cz - 0.32, x1 - 0.4, y1 - 0.5, cz + 0.32),
    rod: cb(cx - 0.08, 4.8, cz - 0.08, cx + 0.08, y1 - 0.5, cz + 0.08),
  };
}
/** Tungku dupa: umpak batu + bejana perunggu (lathe). */
export function urnParts(b: Box) {
  const [x0, y0, z0] = b.min, [x1, , z1] = b.max, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, w = x1 - x0;
  return {
    cx, cz, w, seg: 12, base: cb(x0, y0, z0, x1, y0 + 0.9, z1),
    // profil cembung (hull = visual): dulu leher 0.4w di bawah bibir 0.44w → hull 0.1 u lebih gemuk di leher
    prof: [[0.9, w * 0.22], [1.05, w * 0.42], [1.6, w * 0.48], [2.0, w * 0.46], [2.15, w * 0.44], [2.2, w * 0.3]] as [number, number][],
  };
}
/** Altar: kaki, badan menjorok masuk, papan atas, sesaji (keranjang + 4 kuntum bunga). */
export function altarParts(b: Box) {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  return {
    cx, cz, base: cb(x0, y0, z0, x1, y0 + 0.3, z1), body: cb(x0 + 0.15, y0 + 0.3, z0 + 0.15, x1 - 0.15, y1 - 0.5, z1 - 0.15),
    slab: cb(x0, y1 - 0.5, z0, x1, y1 - 0.3, z1), basket: cb(cx - 0.5, y1 - 0.3, cz - 0.5, cx + 0.5, y1 - 0.12, cz + 0.5),
    flowers: ([[-0.25, -0.2, 0xf4f0e8], [0.2, -0.22, 0xe9572c], [-0.18, 0.24, 0xf2c23a], [0.24, 0.2, 0xd8346a]] as const)
      .map(([dx, dz, color]) => ({ color, box: cb(cx + dx - 0.11, y1 - 0.12, cz + dz - 0.11, cx + dx + 0.11, y1, cz + dz + 0.11) })),
  };
}
/** Pagar batu teras: kaki penuh, badan berelief masuk 0.06, lis atas penuh. */
export function balusParts(b: Box): ColBox[] {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max;
  return [cb(x0, y0, z0, x1, y0 + 0.15, z1), cb(x0 + 0.06, y0 + 0.15, z0 + 0.06, x1 - 0.06, y1 - 0.25, z1 - 0.06), cb(x0, y1 - 0.25, z0, x1, y1, z1)];
}
/** Tingkat candi / perwara: tingkat kecil (≤ 1.5) = ratna (pinakel), tingkat 1 = kaki + pita tengah masuk 0.12 + lis; lainnya balok penuh. */
export function templeParts(b: Box): { boxes: ColBox[]; prisms: PrismDef[] } | null {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max, w = x1 - x0, d = z1 - z0, n = Number(b.id.split('_').pop());
  if (w <= 1.5 && d <= 1.5) return { boxes: [], prisms: ratnaPrisms((x0 + x1) / 2, y0, (z0 + z1) / 2, Math.min(w, d), y1 - y0) };
  if (n === 1) return { prisms: [], boxes: [cb(x0, y0, z0, x1, y0 + 0.35, z1), cb(x0 + 0.12, y0 + 0.35, z0 + 0.12, x1 - 0.12, y1 - 0.45, z1 - 0.12),
    cb(x0, y1 - 0.45, z0, x1, y1, z1)] };
  return null;
}
/** Pilar batu rebah sepanjang Z (silinder segi-10) + kepala pilar patah (kotak). */
export function pillarParts(b: Box) {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max, cx = (x0 + x1) / 2, r = (x1 - x0) / 2;
  return { cx, cy: y0 + r, r, n: 10, zc: (z0 + z1) / 2, za: z0 + 1.1, zb: z1, head: cb(x0, y0, z0, x1, y1, z0 + 1.1) };
}
/** Menara candi bentar: tingkat menyempit di X (lis andesit 7…7.4 penuh, 7.4…10.8 masuk 0.4, puncak masuk 1.2). */
export function bentarParts(b: Box): ColBox[] {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max;
  return [cb(x0, y0, z0, x1, 7.4, z1), cb(x0 + 0.4, 7.4, z0, x1 - 0.4, 10.8, z1), cb(x0 + 1.2, 10.8, z0, x1 - 1.2, y1, z1)];
}
/** Reruntuhan: badan + ruas puncak gompal (tinggi acak per id). */
export function ruinParts(b: Box): { body: ColBox; segs: ColBox[] } {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max, rng = makeRng(hashStr(b.id));
  const alongZ = z1 - z0 > x1 - x0, L = alongZ ? z1 - z0 : x1 - x0, n = Math.max(2, Math.round(L / 1.1)), segs: ColBox[] = [];
  for (let i = 0; i < n; i++) {
    const a = (alongZ ? z0 : x0) + (i / n) * L, c = a + L / n, hh = y1 - 0.35 * rng();
    segs.push(alongZ ? cb(x0, y1 - 0.35, a, x1, hh, c) : cb(a, y1 - 0.35, z0, c, hh, z1));
  }
  return { body: cb(x0, y0, z0, x1, y1 - 0.35, z1), segs };
}
/** Lapik stupa kecil: kaki penuh + badan masuk 0.1. */
export function stupaSParts(b: Box): ColBox[] {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max;
  return [cb(x0, y0, z0, x1, y0 + 0.4, z1), cb(x0 + 0.1, y0 + 0.4, z0 + 0.1, x1 - 0.1, y1, z1 - 0.1)];
}
/** Ratna (mahkota bertingkat) = 3 prisma segi-8 menyempit — visual (emit.ratna) & collider (puncak yasti) memakai ini. */
export function ratnaPrisms(x: number, y: number, z: number, w: number, h: number): PrismDef[] {
  const r = w / 2, ph = Math.PI / 8;
  return [
    { cx: x, cz: z, r0: r, r1: r, y0: y, y1: y + h * 0.25, n: 8, phase: ph },
    { cx: x, cz: z, r0: r * 0.92, r1: r * 0.7, y0: y + h * 0.25, y1: y + h * 0.55, n: 8, phase: ph },
    { cx: x, cz: z, r0: r * 0.7, r1: r * 0.08, y0: y + h * 0.55, y1: y + h, n: 8, phase: ph },
  ];
}
/** Stupa induk: lapik berundak (A_STUPA_1) / harmika (_2, balok penuh) / yasti + 3 payung chattra + ratna (_3). */
export function stupaParts(b: Box): { boxes: ColBox[]; prisms: PrismDef[] } | null {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, w = x1 - x0;
  if (b.id === 'A_STUPA_1') return { prisms: [], boxes: [cb(x0, y0, z0, x1, y0 + 0.6, z1), cb(x0 + 0.3, y0 + 0.6, z0 + 0.3, x1 - 0.3, y0 + 1.5, z1 - 0.3),
    cb(x0 + 0.15, y0 + 1.5, z0 + 0.15, x1 - 0.15, y1, z1 - 0.15)] };
  if (b.id !== 'A_STUPA_3') return null;
  const prisms: PrismDef[] = [{ cx, cz, r0: w * 0.35, r1: w * 0.18, y0, y1: y1 - 0.4, n: 8 }];
  for (let i = 0; i < 3; i++) { const y = y0 + 0.6 + i * 1.0, r = w * 0.5 - i * 0.06; prisms.push({ cx, cz, r0: r, r1: r, y0: y, y1: y + 0.18, n: 8 }); }
  prisms.push(...ratnaPrisms(cx, y1 - 0.4, cz, w * 0.5, 0.4));
  return { boxes: [], prisms };
}
/** Lapak pasar: papan meja, badan meja, baki per petak + tumpukan dagangan (tinggi & warna acak per id). */
export const STALL_GOODS = [0xd94b2b, 0xe6a122, 0x7bae3a, 0x9b3fa0, 0xf2d24a, 0x3c8c4e] as const;
export function stallParts(b: Box) {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max, rng = makeRng(hashStr(b.id));
  const cells: { tray: ColBox; good: ColBox | null; color: number }[] = [];
  for (let x = x0 + 0.15; x < x1 - 0.1; x += 0.95) for (let z = z0 + 0.15; z < z1 - 0.1; z += 0.95) {
    const color = STALL_GOODS[Math.floor(rng() * STALL_GOODS.length)], hh = 0.45 + rng() * 0.6;
    const good = cb(x + 0.1, y1 - 0.85, z + 0.1, Math.min(x + 0.75, x1 - 0.15), Math.min(y1, y1 - 0.85 + hh), Math.min(z + 0.75, z1 - 0.15));
    cells.push({ tray: cb(x, y1 - 1.05, z, Math.min(x + 0.85, x1 - 0.05), y1 - 0.85, Math.min(z + 0.85, z1 - 0.05)), good: okBox(good) ? good : null, color });
  }
  return { top: cb(x0, y1 - 1.3, z0, x1, y1 - 1.05, z1), body: cb(x0 + 0.05, y0, z0 + 0.05, x1 - 0.05, y1 - 1.3, z1 - 0.05), cells, clothIdx: Math.floor(rng() * 4) };
}
/** Tinggi lis genteng (roofCap) di puncak tembok: wihara & spawn Biru 0.7, dermaga 0.5, lainnya 0 (lis andesit rata = balok penuh). */
export function wallCap(b: Box): number {
  if (b.style !== 'a_wall') return 0;
  if (b.id.startsWith('MON_') || b.id.startsWith('BS_')) return 0.7;
  return b.id.startsWith('RS_') ? 0.5 : 0;
}
/** Tembok + lis pelana = prisma segi-5 (bubungan di sepanjang sumbu panjang, sama dengan roofCap). */
export function wallCapHullPts(b: Box, cap: number): number[] {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max, ye = y1 - cap;
  const pts = [x0, y0, z0, x1, y0, z0, x0, y0, z1, x1, y0, z1, x0, ye, z0, x1, ye, z0, x0, ye, z1, x1, ye, z1];
  if (z1 - z0 >= x1 - x0) { const cx = (x0 + x1) / 2; pts.push(cx, y1, z0, cx, y1, z1); } else { const cz = (z0 + z1) / 2; pts.push(x0, y1, cz, x1, y1, cz); }
  return pts;
}
/** Bentuk collider khusus balok (null = balok penuh): SATU tempat untuk semua properti di atas. */
export function arColShape(b: Box): ColShape | null {
  switch (b.style) {
    case 'a_trunk': return { boxes: [], hulls: [treeHullPts(b)] };
    case 'a_rock': return { boxes: [], hulls: rockParts(b).map(chamferHullPts) };
    case 'a_column': { const P = columnParts(b); return { boxes: [P.base, P.cap], hulls: [prismOf(P.plinth), prismOf(P.shaft)] }; }
    case 'a_lantern': { const P = lanternParts(b); return { boxes: [P.base, P.shaft, P.ledge, ...P.posts, P.flame, P.slab], hulls: [prismOf(P.roof)] }; }
    case 'a_well': {
      const P = wellParts(b), hulls = [prismPts(P.cx, P.cz, P.r, P.r, P.y0, P.water, P.n, P.phase)];
      for (let i = 0; i < P.n; i++) {                                  // bibir: 8 ruas antara cincin dalam & luar
        const a0 = P.phase + (i / P.n) * Math.PI * 2, a1 = P.phase + ((i + 1) / P.n) * Math.PI * 2, pts: number[] = [];
        for (const y of [P.water, P.y1]) for (const r of [P.rIn, P.r]) for (const a of [a0, a1]) pts.push(P.cx + Math.cos(a) * r, y, P.cz + Math.sin(a) * r);
        hulls.push(pts);
      }
      return { boxes: [...P.posts, P.bar], hulls };
    }
    case 'a_cart': {
      const P = cartParts(b), hulls: number[][] = [];
      for (const wh of P.wheels) {
        const pts: number[] = [];
        for (const z of [wh.za, wh.zb]) for (let i = 0; i < wh.n; i++) { const a = (i / wh.n) * Math.PI * 2; pts.push(wh.cx + Math.cos(a) * wh.r, wh.cy + Math.sin(a) * wh.r, z); }
        hulls.push(pts);
      }
      return { boxes: [P.body, P.top], hulls };
    }
    case 'a_statue': {
      const P = statueParts(b);
      if (P.buddha) return { boxes: [P.base, P.buddha.lap, P.buddha.body], hulls: [prismOf(P.buddha.lotus), prismOf(P.buddha.head), prismOf(P.buddha.ush)] };
      const D = P.dvara!;
      return { boxes: [P.base, D.legs, D.body, D.head, D.crown, D.club], hulls: [] };
    }
    case 'a_bell': { const P = bellParts(b); return { boxes: [...P.posts, ...P.feet, P.beam, P.rod], hulls: [lathePts(P.cx, P.cz, P.prof, P.seg)] }; }
    case 'a_urn': { const P = urnParts(b); return { boxes: [P.base], hulls: [lathePts(P.cx, P.cz, P.prof, P.seg)] }; }
    case 'a_altar': { const P = altarParts(b); return { boxes: [P.base, P.body, P.slab, P.basket, ...P.flowers.map(f => f.box)], hulls: [] }; }
    case 'a_balus': return { boxes: balusParts(b), hulls: [] };
    case 'a_temple': case 'a_shrine': { const P = templeParts(b); return P ? { boxes: P.boxes, hulls: P.prisms.map(prismOf) } : null; }
    case 'a_pillar': {
      const P = pillarParts(b), pts: number[] = [];
      for (const z of [P.za, P.zb]) for (let i = 0; i < P.n; i++) { const a = (i / P.n) * Math.PI * 2; pts.push(P.cx + Math.cos(a) * P.r, P.cy - Math.sin(a) * P.r, z); }
      return { boxes: [P.head], hulls: [pts] };
    }
    case 'a_bentar': return { boxes: bentarParts(b), hulls: [] };
    case 'a_ruin': { const P = ruinParts(b); return { boxes: [P.body, ...P.segs.filter(okBox)], hulls: [] }; }
    case 'a_stupaS': return { boxes: stupaSParts(b), hulls: [] };
    case 'a_stupa': { const P = stupaParts(b); return P ? { boxes: P.boxes, hulls: P.prisms.map(prismOf) } : null; }
    case 'a_stall': {
      const P = stallParts(b);
      return { boxes: [P.top, P.body, ...P.cells.map(c => c.tray).filter(okBox), ...P.cells.flatMap(c => c.good ? [c.good] : [])], hulls: [] };
    }
    case 'a_wall': { const cap = wallCap(b); return cap > 0 ? { boxes: [], hulls: [wallCapHullPts(b, cap)] } : null; }
  }
  return null;
}

/** Muka tebing batu di batas map (OUT_W/E/S + BLK_SW/SE), dipahat ke DALAM balok: o = kaki di ujung awal, u = arah sepanjang muka,
 *  n = normal ke area main, depth × 1.1 = pahatan maks. SATU sumber visual (nature.ts emitCliffs) & collider (trimesh, colliders.ts) —
 *  keputusan pengguna 2026-12-02 (QA #2 MAP-14, "ikuti saran lo"): dulu collider = balok penuh → bekas peluru melayang & peluru berhenti
 *  0.6–1.1 u di DEPAN batu yang terlihat (OUT_W ±433 ribu piksel / 738 tampilan pada sapuan kedalaman). Pola Lembah Lonceng. */
export interface ArRockFace {
  id: string; o: [number, number, number]; u: [number, number, number]; n: [number, number, number]; L: number; H: number; depth: number; seed: number;
}
export function arRockFaces(): ArRockFace[] {
  const H = (id: string) => AR_BOXES.find(b => b.id === id)!.max[1];
  return [
    { id: 'OUT_W', o: [-60, 0, 84], u: [0, 0, -1], n: [1, 0, 0], L: 164, H: H('OUT_W'), depth: 1.1, seed: 4411 },   // muka Timur tebing Barat
    { id: 'OUT_E', o: [60, 0, -84], u: [0, 0, 1], n: [-1, 0, 0], L: 164, H: H('OUT_E'), depth: 1.1, seed: 4413 },   // muka Barat tebing Timur
    { id: 'OUT_S', o: [-40, 0, -80], u: [1, 0, 0], n: [0, 0, 1], L: 80, H: H('OUT_S'), depth: 1.1, seed: 4415 },     // muka Utara tebing Selatan
    { id: 'BLK_SW', o: [-40, 0, -64], u: [0, 0, -1], n: [1, 0, 0], L: 16, H: H('BLK_SW'), depth: 0.9, seed: 4417 },  // blok SW: Timur & Utara
    { id: 'BLK_SW', o: [-60, 0, -64], u: [1, 0, 0], n: [0, 0, 1], L: 20, H: H('BLK_SW'), depth: 0.9, seed: 4419 },
    { id: 'BLK_SE', o: [40, 0, -80], u: [0, 0, 1], n: [-1, 0, 0], L: 16, H: H('BLK_SE'), depth: 0.9, seed: 4421 },
    { id: 'BLK_SE', o: [40, 0, -64], u: [1, 0, 0], n: [0, 0, 1], L: 20, H: H('BLK_SE'), depth: 0.9, seed: 4423 },
  ];
}
/** Pahatan maks semua muka (0.75 + 0.35) × 1.1 = 1.21 u — inti collider STATIC di belakangnya. */
export const AR_ROCK_CORE = 1.35;
/** Pahatan → 0 dalam ±1.4 u dari kedua ujung muka: muka bertemu tepat di rusuk balok (sudut tidak bolong, QA 2026-12-02 MAP-13). */
export const AR_ROCK_TAPER = 1.4;
/** Grid muka tebing (= Geo.grid nu × nv, titik di (i/nu, j/nv), diagonal sel (i,j)–(i+1,j+1)). Angka = visual lama, kecuali takik bibir
 *  yang kini meruncing di ujung muka. */
export function arRockGrid(f: ArRockFace) {
  const nA = vnoise(8, 4, f.seed), nB = vnoise(32, 12, f.seed + 1);
  const nu = Math.max(2, Math.round(f.L / 1.4)), nv = Math.max(2, Math.round(f.H / 1.1));
  const at = (s: number, t: number): [number, number, number] => {
    const foot = Math.min(1, t / 0.06);                               // kaki tebing rata dengan tepi tanah (tanpa celah)
    const end = Math.min(1, (s * f.L) / AR_ROCK_TAPER, ((1 - s) * f.L) / AR_ROCK_TAPER);
    const d = (nA(s * f.L / 40, t) * 0.75 + nB(s * f.L / 12, t * 3) * 0.35) * f.depth * foot * foot * end;
    // takik bibir atas ikut meruncing di ujung muka (= Lembah Lonceng): dulu di sudut cembung blok SW/SE kedua muka bertakik beda tinggi →
    // "jendela" di sudut: dari teras A terlihat tembus, padahal sinar Rapier kena sisi belakang trimesh muka sebelah (sapuan 2026-12-02)
    const y = t * f.H - (t > 0.98 ? nB(s * 7, 0.3) * 1.2 * end : 0);
    return [f.o[0] + f.u[0] * s * f.L - f.n[0] * d, y, f.o[2] + f.u[2] * s * f.L - f.n[2] * d];
  };
  return { nu, nv, at };
}

/** Puncak pembatas tak terlihat di atas tebing batas (Y). */
export const AR_CLIFF_BARRIER_TOP = 40;
/** Pembatas tak terlihat di atas tanggul sungai & tebing batas (grup BARRIER: menahan karakter/granat/benda lepas; peluru & garis
 *  pandang tembus → tidak ada bekas peluru melayang di udara, sungai & perahu tetap terlihat). */
export const AR_BARRIERS: { min: [number, number, number]; max: [number, number, number] }[] = [
  { min: [-60, 1.2, 80], max: [60, 30, 84] },
  // QA 2026-12-02 (pertahanan berlapis): pembatas dari puncak tebing batas Barat/Timur/Selatan & blok tebing sudut wihara sampai Y 40.
  // Dulu puncaknya terbuka → pemain yang memanjat (bug status menapak, atap gua → tebing Timur) berdiri di tebing, melompat keluar map
  // & mengintip ruang spawn Biru dari blok sudut. Kini puncak tebing tak bisa diinjak; lemparan granat tertinggi (±31) di bawah Y 40.
  ...['OUT_W', 'OUT_E', 'OUT_S', 'BLK_SW', 'BLK_SE'].map((id) => {
    const b = AR_BOXES.find(q => q.id === id)!;
    return { min: [b.min[0], b.max[1], b.min[2]] as [number, number, number], max: [b.max[0], AR_CLIFF_BARRIER_TOP, b.max[2]] as [number, number, number] };
  }),
];

/** Batas area bermain (dalam tebing / tanggul). */
export const AR_BOUNDS = { x: [-60, 60] as [number, number], z: [-80, 80] as [number, number] };

// ───────────────────────── tangga (ramp convexHull)
export const AR_STAIRS: Stair[] = [
  // teras stupa A: Utara (dari Jalan Beringin) & Selatan (dari gerbang wihara) naik ke teras Y 3; Timur dari A-pendek
  { id: 'A_STAIR_N', x: [-46, -38], zFoot: -26, zTop: -34, openX: 0, yFoot: 0, yTop: 3 },
  { id: 'A_STAIR_S', x: [-46, -38], zFoot: -60, zTop: -52, openX: 0, yFoot: 0, yTop: 3 },
  { id: 'A_STAIR_E', x: [-30, -23], zFoot: -47, zTop: -39, openX: 0, yFoot: 0, yTop: 3, alongX: { z: [-47, -39], xFoot: -23, xTop: -30 } },
  // panggung pendopo B 0 → 1.5 dari 4 sisi
  { id: 'B_STEP_N', x: [40, 48], zFoot: -34, zTop: -38, openX: 0, yFoot: 0, yTop: 1.5 },
  { id: 'B_STEP_S', x: [40, 48], zFoot: -54, zTop: -50, openX: 0, yFoot: 0, yTop: 1.5 },
  { id: 'B_STEP_W', x: [32, 36], zFoot: -47, zTop: -41, openX: 0, yFoot: 0, yTop: 1.5, alongX: { z: [-47, -41], xFoot: 32, xTop: 36 } },
  { id: 'B_STEP_E', x: [52, 56], zFoot: -47, zTop: -41, openX: 0, yFoot: 0, yTop: 1.5, alongX: { z: [-47, -41], xFoot: 56, xTop: 52 } },
];

// ───────────────────────── spawn (5 slot per kelompok) — 'red' = dermaga Utara (penyerang babak 1), 'blue' = wihara Selatan
export const AR_SPAWNS: Record<'blue' | 'red', Record<SpawnFloor, [number, number, number][]>> = {
  blue: { upper: [], ground: [[-22, 0, -74], [-11, 0, -77], [0, 0, -73.5], [11, 0, -77], [22, 0, -74]] },
  red: { upper: [], ground: [[-22, 0, 75], [-11, 0, 77], [0, 0, 74], [11, 0, 77], [22, 0, 75]] },
};
/** Arah hadap: Selatan menghadap Utara (+Z, yaw π), Utara menghadap Selatan (−Z, yaw 0). */
export const AR_SPAWN_YAW: Record<'blue' | 'red', number> = { blue: Math.PI, red: 0 };

// ───────────────────────── zona bom (AABB pemicu tanam) & titik tanam bawaan bot
export interface BombSite { id: 'A' | 'B'; min: [number, number, number]; max: [number, number, number]; botPlant: [number, number, number] }
export const AR_SITES: readonly BombSite[] = [
  { id: 'A', min: [-54, 3, -52], max: [-30, 7, -34], botPlant: [-42, 3, -36.5] },
  { id: 'B', min: [34, 0, -54], max: [54, 5, -34], botPlant: [40.5, 1.5, -44] },
];

// ───────────────────────── nama area (radar) & permukaan
export function arZoneName(x: number, y: number, z: number): string {
  const ax = Math.abs(x);
  if ((z >= 64 && ax < 38) || (ax >= 38 && ax <= 44 && z >= 69 && z <= 77)) return 'Dermaga';
  if (z <= -64 && ax < 40) return 'Wihara';
  if (x <= -38 && z > -22) return 'Jalan Beringin';
  if (x >= 38 && z > -22) return z < 29 ? 'Gua Air Terjun' : 'Hutan Timur';
  if (z <= -22 && z > -34) {
    if (x <= -38) return 'A Utama';
    if (x >= 38) return 'B Utama';
    if (x < -19) return 'A-Pendek';
    if (x > 19) return 'B-Pendek';
  }
  if (z <= -34 && x < -19) return y >= 2.5 ? 'Teras Stupa (A)' : 'Zona A';
  if (z <= -34 && x > 19) return 'Taman Air (B)';
  if (z <= -38 && z >= -46 && ax < 19) return 'Balai Genta';
  if (z <= -22) return 'Lorong Biksu';
  if (z >= 34) return 'Pasar Desa';
  if (z >= 22) return 'Gapura';
  return 'Pelataran';
}

const STYLE_SURF: Partial<Record<Style, SurfaceMaterial>> = {
  a_column: 'wood', a_stall: 'wood', a_crate: 'wood', a_cart: 'wood', a_basket: 'wood', a_roof: 'wood', a_plinth: 'wood',
  a_bell: 'metal', a_trunk: 'wood',
};
const FLOORISH = new Set<Style>(['a_ground']);
const OBJECTS = AR_BOXES.filter(b => !FLOORISH.has(b.style));
const STAIR_FRAMES = AR_STAIRS.map(s => ({ s, f: stairFrame(s) }));
/** Area tanah (jalur rumput/tanah) vs paving batu: jalur samping & hutan = pasir/tanah, dermaga = kayu, sisanya batu. */
function groundSurf(x: number, z: number): SurfaceMaterial {
  if (z >= 66 && x > -38 && x < 38) return 'wood';
  if (x <= -38 || x >= 38) return z > -22 ? 'sand' : 'tile';
  return 'tile';
}
/** Permukaan di titik: benda yang disentuh → materialnya; tangga batu; lantai sesuai area. */
export function arSurfaceAt(x: number, y: number, z: number): SurfaceMaterial {
  for (const w of AR_WATER) if (y < w.y + 0.2 && x > w.x[0] && x < w.x[1] && z > w.z[0] && z < w.z[1]) return 'water';
  for (const b of OBJECTS) {
    if (y < b.min[1] - 0.05 || y > b.max[1] + 0.05 || distToBoxXZ(b, x, z) > 0.05) continue;
    return STYLE_SURF[b.style] ?? 'tile';
  }
  for (const { f } of STAIR_FRAMES) {
    if (x < f.x[0] - 0.05 || x > f.x[1] + 0.05 || z < f.z[0] - 0.05 || z > f.z[1] + 0.05) continue;
    if (Math.abs(y - stairHeightAt(f, x, z)) < 0.6) return 'tile';
  }
  return y < 0.3 ? groundSurf(x, z) : 'tile';
}

// ───────────────────────── latihan, kamera menu, probe pantulan
/** Mode Latihan: dummy Merah di semua area & elevasi; pemain (Biru) mulai di wihara. */
export const AR_PRACTICE: [number, number, number, boolean][] = [
  [-48, 0, 40, false], [-46, 0, -2, false], [-42, 3, -36.5, false], [-26, 0, -36, false], [0, 0, 44, false], [-20, 0, 12, false],
  [20, 0, -8, false], [48, 1.5, -44, false], [27, 0, -36, false], [48, 0, 12, false], [0, 0, -16, true], [6, 0, 58, true],
];
/** Kamera menu: orbit di atas pelataran memandang kolam pantul & Candi Induk. */
export const AR_MENU_CAM: { look: [number, number, number]; rx: number; rz: number; y: number } = { look: [0, 8, 12], rx: 26, rz: 30, y: 18 };
/** CubeCamera pantulan: udara pelataran di depan candi. */
export const AR_ENV_PROBE: [number, number, number] = [0, 7, 16];

// ───────────────────────── air (visual): kolam pantul, kolam teratai, sungai di luar tanggul
export const AR_WATER: { x: [number, number]; z: [number, number]; y: number; lotus: number }[] = [
  { x: [-7.4, 7.4], z: [9.6, 14.4], y: 0.28, lotus: 5 },
  { x: [20.6, 25.2], z: [-61.4, -56.6], y: 0.22, lotus: 5 },
  { x: [52.6, 58.4], z: [-61.4, -56.6], y: 0.22, lotus: 6 },
  { x: [53, 60], z: [4, 14], y: 0.24, lotus: 0 },
];

/** Pohon latar (visual, tanpa collider): kelapa & kamboja di balik tebing/tanggul dan sudut taman. [x, z, tinggi, jenis]. */
export const AR_PALMS: [number, number, number, 'palm' | 'kamboja'][] = [
  [-56, 86, 13, 'palm'], [-40, 88, 15, 'palm'], [-18, 87, 12, 'palm'], [12, 89, 14, 'palm'], [34, 86, 13, 'palm'], [54, 88, 15, 'palm'],
  [-68, 60, 14, 'palm'], [-69, 20, 16, 'palm'], [-67, -30, 13, 'palm'], [68, 54, 15, 'palm'], [69, 4, 13, 'palm'], [67, -48, 16, 'palm'],
  [-40, -86, 14, 'palm'], [-6, -88, 13, 'palm'], [30, -87, 15, 'palm'],
];
