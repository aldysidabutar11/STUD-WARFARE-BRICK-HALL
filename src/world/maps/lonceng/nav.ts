// src/world/maps/lonceng/nav.ts — graf navigasi bot Lembah Lonceng (map asimetris Utara–Selatan: penyerang babak 1 = Merah di peron
// stasiun Utara, bertahan = Biru di Pondok Kayu Selatan; sisi node dari Z). Semua node ≥ 0.9 u dari penghalang lantainya, edge datar
// lurus selebar kapsul (tests/lonceng.test.ts: sapuan 2D + raycast Rapier). Elevasi: es sungai −3, tanah 0, panggung altar & panggung
// bengkel 1.5, geladak jembatan 3 — konektor = edge 'stair' (ramp jembatan, tangga sungai berbordes, tangga panggung).
import type { EdgeKind } from '../../NavGraph';
import type { LaneDef, NavTemplate } from '../types';
import { XCFG } from '../../../config/extraConfig';

/** [id, x, z, lantai]. */
const N: [string, number, number, number][] = [
  // ── Spawn Merah "Stasiun" (peron) + lorong tiket + gerbang samping
  ['RS_C', 0, 73, 0], ['RS_W', -18, 73, 0], ['RS_E', 18, 73, 0], ['RS_WW', -30, 73, 0], ['RS_EE', 30, 73, 0],
  ['RS_SWC', -23, 63.5, 0], ['RS_SEC', 23, 63.5, 0], ['RS_GW_IN', -12, 63.5, 0], ['RS_GE_IN', 12, 63.5, 0],
  ['RS_GW_OUT', -12, 51, 0], ['RS_GE_OUT', 12, 51, 0],
  ['RS_WS', -38.5, 63.3, 0], ['RS_WG_IN', -38.5, 68, 0], ['RS_WN', -38.5, 73.3, 0], ['RS_WG_OUT', -51, 68, 0],
  ['RS_ES', 38.5, 63.3, 0], ['RS_EG_IN', 38.5, 68, 0], ['RS_EN', 38.5, 73.3, 0], ['RS_EG_OUT', 51, 68, 0],
  // ── Hutan Pinus (Barat, utara sungai)
  ['WL_N1', -49.5, 62.5, 0], ['WL_N1B', -50, 54, 0], ['WL_N2', -43, 53, 0], ['WL_MID1', -43, 46, 0], ['WL_MID2', -48.5, 46, 0],
  ['WL_MID3', -50, 39.5, 0], ['WL_ALLEY_W', -41, 37.5, 0], ['WL_ALLEY', -33, 37, 0], ['WL_GATE_N', -50, 27, 0],
  // ── Jembatan (geladak Y 3)
  ['BRW', -50, 10, 3], ['BRC', 0, 10, 3], ['BRE', 48, 10, 3],
  // ── Jalan Katedral & Plaza Katedral
  ['WL_GATE_S', -50, -6.5, 0], ['WL_SB', -42, -5.5, 0], ['WL_S1', -50, -16, 0], ['PZ_N', -48, -21, 0], ['PZ_W', -55, -26, 0],
  ['PZ_E', -41, -27, 0], ['PZ_PW', -51.5, -32.5, 0], ['PZ_PO', -49, -33.5, 0], ['PZ_PE', -44, -33, 0],
  // ── Zona A "Katedral" (dalam ruang) + panggung altar 1.5
  ['CA_N', -49, -39.5, 0], ['CA_NW', -55, -39.5, 0], ['CA_NE', -42, -39.5, 0], ['CA_AISLE', -49, -43.5, 0], ['CA_W', -55, -46, 0],
  ['CA_E', -42, -45, 0], ['CA_SITE', -49, -49.5, 0], ['CA_EDOOR', -42, -49, 0], ['CA_SW', -56, -51, 0], ['CA_SDOOR', -56.5, -56.5, 0],
  ['CA_ALTAR', -49, -54.8, 1.5],
  // ── A-pendek & jalur sakristi
  ['AS_N', -24, -33, 0], ['AS_1', -25, -41, 0], ['AS_DOOR', -35.5, -49, 0], ['AS_CX', -22, -47, 0], ['AS_2', -25, -52, 0],
  ['AS_3', -30, -56, 0], ['A_GATE_OUT', -32, -62, 0], ['SP_E', -40, -62, 0], ['SP_DOOR', -56.5, -62, 0],
  // ── Alun-alun Natal
  ['SQ_N', 0, -6.5, 0], ['SQ_NW', -11, 1.8, 0], ['SQ_NE', 11, 1.8, 0], ['SQ_NW2', -9, -6, 0], ['SQ_NE2', 9, -6, 0],
  ['SQ_W', -13, -16, 0], ['SQ_E', 13, -16, 0], ['SQ_SW', -12, -27, 0], ['SQ_SE', 12, -27.5, 0], ['SQ_S', 0, -27, 0],
  ['SQ_SW2', -22, -29, 0], ['SQ_SE2', 22, -29, 0],
  // ── Jalan Lilin & Gang Roti Jahe
  ['CC_N', 0, -33, 0], ['CC_1', 0, -41, 0], ['CC_JW', -3.4, -47, 0], ['CC_JE', 3.4, -47, 0], ['CC_2', 0, -52, 0], ['CC_S', 0, -61.5, 0],
  ['CX_W', -12.5, -47, 0], ['CX_E', 12.5, -47, 0],
  // ── Zona B "Bengkel Sinterklas" + panggung 1.5
  ['BS_N', 24, -33, 0], ['B_W1', 24, -40, 0], ['B_CX', 22, -47, 0], ['B_W_FOOT', 27.5, -46, 0], ['B_W_TOP', 35.5, -46, 1.5],
  ['B_P_NW', 37, -42.5, 1.5], ['B_P_N', 42.5, -42.5, 1.5], ['B_P_SW', 37, -49.5, 1.5], ['B_P_S', 42.5, -49.5, 1.5],
  ['B_E_TOP', 49.5, -43.5, 1.5], ['B_N_FOOT', 42.5, -34.5, 0], ['B_S_FOOT', 42.5, -57.5, 0], ['B_E_FOOT', 55.5, -43.5, 0],
  ['B_NE', 52, -35.5, 0], ['B_SWA', 26, -50, 0], ['B_SW', 26, -56, 0], ['B_GATE_OUT', 32, -61.5, 0],
  // ── Jalan Pabrik (Timur, selatan sungai)
  ['EL_GATE_S', 48, -6.5, 0], ['EL_S1', 48, -14, 0], ['EL_E', 58, -14, 0], ['EL_S2', 46, -27, 0], ['EL_SW', 40.5, -32, 0],
  // ── Gelanggang Es (Timur, utara sungai)
  ['EL_GATE_N', 48, 27, 0], ['EL_SW1', 40.5, 26, 0], ['EL_W1', 40, 31, 0], ['EL_W2', 40, 37, 0], ['EL_ALLEY', 33, 37, 0],
  ['EL_W3', 40, 47.5, 0], ['EL_RINK_S', 49, 30, 0], ['EL_RINK_C', 49, 38, 0], ['EL_RINK_N', 49, 46, 0], ['EL_SE1', 57.5, 26, 0],
  ['EL_E1', 58, 32, 0], ['EL_E2', 58, 49, 0], ['EL_N1', 43.5, 51, 0], ['EL_N1B', 49, 50, 0], ['EL_N2', 42, 54, 0],
  ['EL_N4', 44, 61, 0], ['EL_N5', 50, 62.5, 0],
  // ── Pasar Natal & alun-alun stasiun
  ['MK_NW', -20, 51, 0], ['MK_N', 0, 52.3, 0], ['MK_NE', 21, 51, 0], ['MK_CW', -9, 45, 0], ['MK_CE', 9, 46, 0], ['MK_W', -22, 37, 0],
  ['MK_E', 22, 37, 0], ['MK_C', -6, 36, 0], ['MK_C2', 6, 31, 0], ['MK_SW', -18, 32, 0], ['MK_SE', 16, 31, 0], ['MK_S', 0, 27, 0],
  ['MK_SW2', -9, 27, 0], ['MK_SE2', 9, 27, 0], ['MK_BW', -10, 19, 0], ['MK_BE', 12, 19.5, 0],
  // ── tepi sungai (bordes tangga di parit, setinggi tanah) & sungai beku (es −3)
  ['RV_NW_BANK', -17, 18.5, 0], ['RV_NW_TOP', -17, 14.5, 0], ['RV_NE_BANK', 42, 18.5, 0], ['RV_NE_TOP', 42, 14.5, 0],
  ['RV_SW_BANK', -42, 1.5, 0], ['RV_SW_TOP', -42, 5.5, 0], ['RV_SE_BANK', 17, 1.5, 0], ['RV_SE_TOP', 17, 5.5, 0],
  ['RV_WS', -55.3, 6.5, -3], ['RV_WN', -55.3, 13.5, -3], ['RV_W1', -50, 6.5, -3], ['RV_W2', -50, 13.5, -3], ['RV_A', -42, 10, -3], ['RV_B', -30, 9, -3],
  ['RV_SW_FOOT', -29.5, 5.5, -3], ['RV_NW_FOOT', -29.5, 14.5, -3], ['RV_C', -14, 9.5, -3], ['RV_CS', 0, 6.5, -3], ['RV_CN', 0, 13.5, -3],
  ['RV_D', 14, 10, -3], ['RV_E', 30, 11, -3], ['RV_SE_FOOT', 29.5, 5.5, -3], ['RV_NE_FOOT', 29.5, 14.5, -3], ['RV_EC', 40, 10, -3],
  ['RV_E1', 48, 6.5, -3], ['RV_E2', 48, 13.5, -3], ['RV_EE', 56, 10, -3],
  // ── Spawn Biru "Pondok Kayu"
  ['BS_C', 0, -74, 0], ['BS_W', -18, -75, 0], ['BS_E', 18, -75, 0], ['BS_GA_IN', -32, -67.5, 0], ['BS_GC_IN', 0, -67.5, 0],
  ['BS_GB_IN', 32, -67.5, 0], ['BS_GAW', -18, -67.5, 0], ['BS_GBE', 18, -67.5, 0],
];

type E = [string, string, EdgeKind];
const EDGES: E[] = [
  // Spawn Merah
  ['RS_C', 'RS_W', 'walk'], ['RS_C', 'RS_E', 'walk'], ['RS_W', 'RS_WW', 'walk'], ['RS_E', 'RS_EE', 'walk'], ['RS_WW', 'RS_WN', 'walk'],
  ['RS_EE', 'RS_EN', 'walk'], ['RS_WN', 'RS_WG_IN', 'walk'], ['RS_EN', 'RS_EG_IN', 'walk'], ['RS_WG_IN', 'RS_WS', 'walk'],
  ['RS_EG_IN', 'RS_ES', 'walk'], ['RS_WS', 'RS_SWC', 'walk'], ['RS_ES', 'RS_SEC', 'walk'], ['RS_SWC', 'RS_GW_IN', 'walk'],
  ['RS_SEC', 'RS_GE_IN', 'walk'], ['RS_GW_IN', 'RS_GE_IN', 'walk'], ['RS_W', 'RS_SWC', 'walk'], ['RS_E', 'RS_SEC', 'walk'],
  ['RS_GW_IN', 'RS_GW_OUT', 'door'], ['RS_GE_IN', 'RS_GE_OUT', 'door'], ['RS_WG_IN', 'RS_WG_OUT', 'door'], ['RS_EG_IN', 'RS_EG_OUT', 'door'],
  // Hutan Pinus
  ['RS_WG_OUT', 'WL_N1', 'walk'], ['WL_N1', 'WL_N1B', 'walk'], ['WL_N1B', 'WL_N2', 'walk'], ['WL_N2', 'WL_MID1', 'walk'],
  ['WL_MID1', 'WL_MID2', 'walk'], ['WL_MID2', 'WL_MID3', 'walk'], ['WL_MID1', 'WL_ALLEY_W', 'walk'], ['WL_MID3', 'WL_ALLEY_W', 'walk'],
  ['WL_ALLEY_W', 'WL_ALLEY', 'walk'], ['WL_MID3', 'WL_GATE_N', 'walk'],
  // Jembatan Batu
  ['WL_GATE_N', 'BRW', 'stair'], ['BRW', 'WL_GATE_S', 'stair'],
  // Jalan Katedral & plaza
  ['WL_GATE_S', 'WL_SB', 'walk'], ['WL_GATE_S', 'WL_S1', 'walk'], ['WL_S1', 'PZ_N', 'walk'], ['PZ_N', 'PZ_W', 'walk'], ['PZ_N', 'PZ_E', 'walk'],
  ['PZ_W', 'PZ_PW', 'walk'], ['PZ_E', 'PZ_PE', 'walk'], ['PZ_PW', 'PZ_PO', 'walk'], ['PZ_PE', 'PZ_PO', 'walk'],
  ['WL_SB', 'RV_SW_BANK', 'walk'],
  // Katedral
  ['PZ_PO', 'CA_N', 'door'], ['CA_N', 'CA_NW', 'walk'], ['CA_N', 'CA_NE', 'walk'], ['CA_N', 'CA_AISLE', 'walk'], ['CA_AISLE', 'CA_SITE', 'walk'],
  ['CA_NW', 'CA_W', 'walk'], ['CA_W', 'CA_SW', 'walk'], ['CA_SW', 'CA_SDOOR', 'walk'], ['CA_NE', 'CA_E', 'walk'], ['CA_E', 'CA_EDOOR', 'walk'],
  ['CA_EDOOR', 'CA_SITE', 'walk'], ['CA_SITE', 'CA_SW', 'walk'], ['CA_SITE', 'CA_ALTAR', 'stair'],
  ['CA_EDOOR', 'AS_DOOR', 'door'], ['CA_SDOOR', 'SP_DOOR', 'door'],
  // A-pendek & sakristi
  ['AS_N', 'AS_1', 'walk'], ['AS_1', 'AS_DOOR', 'walk'], ['AS_1', 'AS_CX', 'walk'], ['AS_CX', 'AS_DOOR', 'walk'], ['AS_CX', 'AS_2', 'walk'],
  ['AS_DOOR', 'AS_2', 'walk'], ['AS_2', 'AS_3', 'walk'], ['AS_3', 'A_GATE_OUT', 'walk'], ['A_GATE_OUT', 'SP_E', 'walk'], ['SP_E', 'SP_DOOR', 'walk'],
  ['A_GATE_OUT', 'BS_GA_IN', 'door'], ['AS_CX', 'CX_W', 'walk'],
  // Alun-alun Natal
  ['BRC', 'SQ_N', 'stair'], ['SQ_N', 'SQ_NW2', 'walk'], ['SQ_N', 'SQ_NE2', 'walk'], ['SQ_NW2', 'SQ_NW', 'walk'], ['SQ_NE2', 'SQ_NE', 'walk'],
  ['SQ_NW2', 'SQ_W', 'walk'], ['SQ_NE2', 'SQ_E', 'walk'], ['SQ_W', 'SQ_SW', 'walk'], ['SQ_E', 'SQ_SE', 'walk'], ['SQ_SW', 'SQ_S', 'walk'],
  ['SQ_SE', 'SQ_S', 'walk'], ['SQ_SW', 'SQ_SW2', 'walk'], ['SQ_SE', 'SQ_SE2', 'walk'], ['SQ_SW2', 'AS_N', 'walk'], ['SQ_SE2', 'BS_N', 'walk'],
  ['SQ_S', 'CC_N', 'walk'], ['SQ_NE', 'RV_SE_BANK', 'walk'],
  // Jalan Lilin & Gang Roti Jahe
  ['CC_N', 'CC_1', 'walk'], ['CC_1', 'CC_JW', 'walk'], ['CC_1', 'CC_JE', 'walk'], ['CC_JW', 'CC_2', 'walk'], ['CC_JE', 'CC_2', 'walk'],
  ['CC_2', 'CC_S', 'walk'], ['CC_JW', 'CX_W', 'walk'], ['CC_JE', 'CX_E', 'walk'], ['CX_E', 'B_CX', 'walk'], ['CC_S', 'BS_GC_IN', 'door'],
  // Zona B
  ['BS_N', 'B_W1', 'walk'], ['B_W1', 'B_CX', 'walk'], ['B_W1', 'B_W_FOOT', 'walk'], ['B_CX', 'B_W_FOOT', 'walk'], ['B_W_FOOT', 'B_SWA', 'walk'],
  ['B_SWA', 'B_SW', 'walk'], ['B_SW', 'B_GATE_OUT', 'walk'], ['B_SW', 'B_S_FOOT', 'walk'], ['B_GATE_OUT', 'B_S_FOOT', 'walk'],
  ['B_GATE_OUT', 'BS_GB_IN', 'door'], ['B_W_FOOT', 'B_W_TOP', 'stair'], ['B_W_TOP', 'B_P_NW', 'walk'], ['B_W_TOP', 'B_P_SW', 'walk'],
  ['B_P_NW', 'B_P_N', 'walk'], ['B_P_SW', 'B_P_S', 'walk'], ['B_P_N', 'B_E_TOP', 'walk'], ['B_N_FOOT', 'B_P_N', 'stair'],
  ['B_S_FOOT', 'B_P_S', 'stair'], ['B_E_TOP', 'B_E_FOOT', 'stair'], ['B_E_FOOT', 'B_NE', 'walk'],
  // Jalan Pabrik
  ['BRE', 'EL_GATE_S', 'stair'], ['EL_GATE_S', 'EL_S1', 'walk'], ['EL_S1', 'EL_E', 'walk'], ['EL_S1', 'EL_S2', 'walk'], ['EL_S2', 'EL_SW', 'walk'],
  ['EL_S2', 'B_N_FOOT', 'walk'], ['EL_SW', 'B_N_FOOT', 'walk'], ['EL_S2', 'B_NE', 'walk'],
  // Gelanggang Es
  ['EL_GATE_N', 'BRE', 'stair'], ['EL_GATE_N', 'EL_RINK_S', 'walk'], ['EL_GATE_N', 'EL_SW1', 'walk'], ['EL_GATE_N', 'EL_SE1', 'walk'],
  ['EL_SW1', 'EL_W1', 'walk'], ['EL_W1', 'EL_W2', 'walk'], ['EL_W2', 'EL_ALLEY', 'walk'], ['EL_W2', 'EL_W3', 'walk'], ['EL_W3', 'EL_N1', 'walk'],
  ['EL_RINK_S', 'EL_RINK_C', 'walk'], ['EL_RINK_C', 'EL_RINK_N', 'walk'], ['EL_RINK_N', 'EL_N1B', 'walk'], ['EL_N1', 'EL_N1B', 'walk'],
  ['EL_N1B', 'EL_E2', 'walk'], ['EL_E2', 'EL_E1', 'walk'], ['EL_E1', 'EL_SE1', 'walk'], ['EL_N1', 'EL_N2', 'walk'], ['EL_N2', 'EL_N4', 'walk'],
  ['EL_N4', 'EL_N5', 'walk'], ['EL_N5', 'RS_EG_OUT', 'walk'], ['EL_SW1', 'RV_NE_BANK', 'walk'],
  // Pasar Natal
  ['RS_GW_OUT', 'MK_NW', 'walk'], ['RS_GW_OUT', 'MK_CW', 'walk'], ['RS_GW_OUT', 'MK_N', 'walk'], ['RS_GE_OUT', 'MK_N', 'walk'],
  ['RS_GE_OUT', 'MK_NE', 'walk'], ['RS_GE_OUT', 'MK_CE', 'walk'], ['MK_NW', 'MK_CW', 'walk'], ['MK_CW', 'MK_W', 'walk'], ['MK_CW', 'MK_C', 'walk'],
  ['MK_W', 'MK_SW', 'walk'], ['MK_W', 'WL_ALLEY', 'walk'], ['MK_SW', 'MK_SW2', 'walk'], ['MK_SW', 'MK_C', 'walk'], ['MK_C', 'MK_SW2', 'walk'],
  ['MK_SW2', 'MK_S', 'walk'], ['MK_SW2', 'MK_BW', 'walk'], ['MK_CE', 'MK_C2', 'walk'], ['MK_C2', 'MK_SE2', 'walk'], ['MK_SE2', 'MK_S', 'walk'],
  ['MK_SE2', 'MK_BE', 'walk'], ['MK_C2', 'MK_SE', 'walk'], ['MK_SE', 'MK_E', 'walk'], ['MK_E', 'EL_ALLEY', 'walk'], ['MK_E', 'MK_CE', 'walk'],
  ['MK_S', 'BRC', 'stair'], ['MK_BW', 'RV_NW_BANK', 'walk'], ['MK_SW', 'RV_NW_BANK', 'walk'],
  // tangga sungai & sungai beku
  ['RV_NW_BANK', 'RV_NW_TOP', 'walk'], ['RV_NE_BANK', 'RV_NE_TOP', 'walk'], ['RV_SW_BANK', 'RV_SW_TOP', 'walk'], ['RV_SE_BANK', 'RV_SE_TOP', 'walk'],
  ['RV_NW_TOP', 'RV_NW_FOOT', 'stair'], ['RV_NE_TOP', 'RV_NE_FOOT', 'stair'], ['RV_SW_TOP', 'RV_SW_FOOT', 'stair'], ['RV_SE_TOP', 'RV_SE_FOOT', 'stair'],
  ['RV_WS', 'RV_W1', 'walk'], ['RV_WN', 'RV_W2', 'walk'], ['RV_WS', 'RV_WN', 'walk'], ['RV_W1', 'RV_A', 'walk'], ['RV_W2', 'RV_A', 'walk'], ['RV_A', 'RV_B', 'walk'],
  ['RV_B', 'RV_SW_FOOT', 'walk'], ['RV_B', 'RV_NW_FOOT', 'walk'], ['RV_B', 'RV_C', 'walk'], ['RV_C', 'RV_CS', 'walk'], ['RV_C', 'RV_CN', 'walk'],
  ['RV_CS', 'RV_D', 'walk'], ['RV_CN', 'RV_D', 'walk'], ['RV_D', 'RV_E', 'walk'], ['RV_E', 'RV_SE_FOOT', 'walk'], ['RV_E', 'RV_NE_FOOT', 'walk'],
  ['RV_E', 'RV_EC', 'walk'], ['RV_EC', 'RV_E1', 'walk'], ['RV_EC', 'RV_E2', 'walk'], ['RV_E1', 'RV_EE', 'walk'], ['RV_E2', 'RV_EE', 'walk'],
  // Spawn Biru
  ['BS_GC_IN', 'BS_GAW', 'walk'], ['BS_GC_IN', 'BS_GBE', 'walk'], ['BS_GA_IN', 'BS_GAW', 'walk'], ['BS_GB_IN', 'BS_GBE', 'walk'],
  ['BS_GAW', 'BS_W', 'walk'], ['BS_GBE', 'BS_E', 'walk'], ['BS_W', 'BS_C', 'walk'], ['BS_E', 'BS_C', 'walk'],
];

/** Sisi node: Utara (Z > 20) = setengah Merah 'N', Selatan (Z < −20) = setengah Biru 'S', sungai & tepinya = tengah. */
function side(_x: number, z: number): 'S' | 'N' | 'C' { return z > 20 ? 'N' : z < -20 ? 'S' : 'C'; }

export const LC_NAV: NavTemplate = {
  nodes: N,
  edges: EDGES,
  asym: { side },
  levelTol: 1,
  cover: ['RS_SWC', 'RS_SEC', 'WL_ALLEY_W', 'WL_MID3', 'WL_N2', 'PZ_PW', 'PZ_PE', 'PZ_E', 'CA_W', 'CA_E', 'CA_NW', 'CA_NE', 'CA_SW', 'AS_1',
    'AS_2', 'AS_3', 'MK_C', 'MK_C2', 'MK_SW', 'MK_SE', 'MK_CW', 'MK_CE', 'MK_BW', 'MK_BE', 'SQ_W', 'SQ_E', 'SQ_SW', 'SQ_SE', 'SQ_NW2',
    'SQ_NE2', 'CC_JW', 'CC_JE', 'B_W1', 'B_SW', 'B_P_NW', 'B_P_SW', 'B_NE', 'EL_E', 'EL_S2', 'EL_W2', 'EL_RINK_C', 'EL_E1', 'RV_B', 'RV_C',
    'RV_D', 'RV_E', 'MK_NE', 'WL_SB'],
};

const pickOne = <T,>(a: readonly T[]): T => a[Math.floor(Math.random() * a.length)];

/** Rute jalur bot TDM / Eliminasi: Barat (Hutan Pinus → Jembatan Batu → plaza → katedral), tengah (lorong tiket → pasar → Jembatan
 *  Lonceng → alun-alun → Jalan Lilin), sungai (turun ke sungai beku, naik di tepi seberang → B-pendek / plaza katedral), Timur
 *  (gelanggang es → Jembatan Kayu → Jalan Pabrik → panggung B). Rute Biru ('S') & Merah ('N') ditulis terpisah; berakhir di setengah lawan. */
const ROUTES: Record<string, { S: string[][]; N: string[][] }> = {
  west: {
    N: [['RS_W', 'RS_WW', 'RS_WN', 'RS_WG_IN', 'RS_WG_OUT', 'WL_N1', 'WL_N1B', 'WL_N2', 'WL_MID1', 'WL_MID2', 'WL_MID3', 'WL_GATE_N', 'BRW',
      'WL_GATE_S', 'WL_S1', 'PZ_N', 'PZ_W', 'PZ_PW', 'PZ_PO', 'CA_N', 'CA_AISLE', 'CA_SITE'],
    ['RS_W', 'RS_WW', 'RS_WN', 'RS_WG_IN', 'RS_WG_OUT', 'WL_N1', 'WL_N1B', 'WL_N2', 'WL_MID1', 'WL_ALLEY_W', 'WL_MID3', 'WL_GATE_N', 'BRW',
      'WL_GATE_S', 'WL_S1', 'PZ_N', 'PZ_E', 'PZ_PE', 'PZ_PO', 'CA_N', 'CA_NE', 'CA_E', 'CA_EDOOR']],
    S: [['BS_W', 'BS_GAW', 'BS_GA_IN', 'A_GATE_OUT', 'SP_E', 'SP_DOOR', 'CA_SDOOR', 'CA_SW', 'CA_W', 'CA_NW', 'CA_N', 'PZ_PO', 'PZ_PE', 'PZ_E',
      'PZ_N', 'WL_S1', 'WL_GATE_S', 'BRW', 'WL_GATE_N', 'WL_MID3', 'WL_MID2', 'WL_MID1', 'WL_N2']],
  },
  mid: {
    N: [['RS_C', 'RS_W', 'RS_SWC', 'RS_GW_IN', 'RS_GW_OUT', 'MK_CW', 'MK_C', 'MK_SW2', 'MK_S', 'BRC', 'SQ_N', 'SQ_NW2', 'SQ_W', 'SQ_SW',
      'SQ_S', 'CC_N', 'CC_1', 'CC_JW', 'CC_2', 'CC_S'],
    ['RS_C', 'RS_E', 'RS_SEC', 'RS_GE_IN', 'RS_GE_OUT', 'MK_CE', 'MK_C2', 'MK_SE2', 'MK_S', 'BRC', 'SQ_N', 'SQ_NE2', 'SQ_E', 'SQ_SE', 'SQ_S',
      'CC_N', 'CC_1', 'CC_JE', 'CC_2', 'CC_S']],
    S: [['BS_C', 'BS_W', 'BS_GAW', 'BS_GC_IN', 'CC_S', 'CC_2', 'CC_JW', 'CC_1', 'CC_N', 'SQ_S', 'SQ_SW', 'SQ_W', 'SQ_NW2', 'SQ_N', 'BRC', 'MK_S',
      'MK_SW2', 'MK_C', 'MK_CW'],
    ['BS_C', 'BS_E', 'BS_GBE', 'BS_GC_IN', 'CC_S', 'CC_2', 'CC_JE', 'CC_1', 'CC_N', 'SQ_S', 'SQ_SE', 'SQ_E', 'SQ_NE2', 'SQ_N', 'BRC', 'MK_S',
      'MK_SE2', 'MK_C2', 'MK_CE']],
  },
  river: {
    N: [['RS_W', 'RS_SWC', 'RS_GW_IN', 'RS_GW_OUT', 'MK_CW', 'MK_C', 'MK_SW2', 'MK_BW', 'RV_NW_BANK', 'RV_NW_TOP', 'RV_NW_FOOT', 'RV_B', 'RV_C',
      'RV_CS', 'RV_D', 'RV_E', 'RV_SE_FOOT', 'RV_SE_TOP', 'RV_SE_BANK', 'SQ_NE', 'SQ_NE2', 'SQ_E', 'SQ_SE', 'SQ_SE2', 'BS_N', 'B_W1',
      'B_W_FOOT', 'B_W_TOP'],
    ['RS_E', 'RS_EE', 'RS_EN', 'RS_EG_IN', 'RS_EG_OUT', 'EL_N5', 'EL_N4', 'EL_N2', 'EL_N1', 'EL_W3', 'EL_W2', 'EL_W1', 'EL_SW1', 'RV_NE_BANK',
      'RV_NE_TOP', 'RV_NE_FOOT', 'RV_E', 'RV_D', 'RV_CN', 'RV_C', 'RV_B', 'RV_SW_FOOT', 'RV_SW_TOP', 'RV_SW_BANK', 'WL_SB', 'WL_GATE_S',
      'WL_S1', 'PZ_N', 'PZ_W', 'PZ_PW', 'PZ_PO', 'CA_N']],
    S: [['BS_E', 'BS_GBE', 'BS_GB_IN', 'B_GATE_OUT', 'B_SW', 'B_SWA', 'B_W_FOOT', 'B_W1', 'BS_N', 'SQ_SE2', 'SQ_SE', 'SQ_E', 'SQ_NE2', 'SQ_NE',
      'RV_SE_BANK', 'RV_SE_TOP', 'RV_SE_FOOT', 'RV_E', 'RV_D', 'RV_CN', 'RV_C', 'RV_B', 'RV_NW_FOOT', 'RV_NW_TOP', 'RV_NW_BANK', 'MK_BW',
      'MK_SW2', 'MK_C']],
  },
  east: {
    N: [['RS_E', 'RS_EE', 'RS_EN', 'RS_EG_IN', 'RS_EG_OUT', 'EL_N5', 'EL_N4', 'EL_N2', 'EL_N1', 'EL_N1B', 'EL_RINK_N', 'EL_RINK_C', 'EL_RINK_S',
      'EL_GATE_N', 'BRE', 'EL_GATE_S', 'EL_S1', 'EL_S2', 'B_N_FOOT', 'B_P_N', 'B_P_NW', 'B_W_TOP'],
    ['RS_E', 'RS_EE', 'RS_EN', 'RS_EG_IN', 'RS_EG_OUT', 'EL_N5', 'EL_N4', 'EL_N2', 'EL_N1', 'EL_N1B', 'EL_E2', 'EL_E1', 'EL_SE1', 'EL_GATE_N',
      'BRE', 'EL_GATE_S', 'EL_S1', 'EL_S2', 'B_NE', 'B_E_FOOT', 'B_E_TOP', 'B_P_N']],
    S: [['BS_E', 'BS_GBE', 'BS_GB_IN', 'B_GATE_OUT', 'B_S_FOOT', 'B_P_S', 'B_P_SW', 'B_W_TOP', 'B_P_NW', 'B_P_N', 'B_N_FOOT', 'EL_S2', 'EL_S1',
      'EL_GATE_S', 'BRE', 'EL_GATE_N', 'EL_RINK_S', 'EL_RINK_C', 'EL_RINK_N', 'EL_N1B', 'EL_N1', 'EL_N2']],
  },
};

export const LC_LANES: LaneDef[] = Object.entries(XCFG.bots.lanesLonceng).map(([id, weight]) => ({
  id, weight, route: (own: 'S' | 'N') => [...pickOne(ROUTES[id][own])],
}));
