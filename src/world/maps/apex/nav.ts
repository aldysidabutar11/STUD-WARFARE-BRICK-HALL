// src/world/maps/apex/nav.ts — graf navigasi bot Apex Skyport. Node ditulis dalam D2 (dokumen × 2; Merah/Barat −X, Biru/Timur +X,
// menara +Z, hangar −Z) lalu diputar ke game seperti denah (layout.toGame). Graf asimetris (asym): sisi node dari Z game (Merah N /
// Biru S / tengah C). Elevasi: lantai hangar & dasar terowongan −5, dek 0, kabin VTOL 0.3, menara & skybridge 6 — konektor = edge
// 'stair' (tangga hangar, ramp terowongan, ramp menara, tangga skybridge). Catwalk → lantai hangar = drop satu arah (5 u, 0 damage)
// ke matras B_DROP_MAT. Dokumen: edge "ATC → helipad lewat kaca pecah" tidak dibuat (konsol 2.4 tak bisa dilompati).
import type { EdgeKind } from '../../NavGraph';
import type { LaneDef, NavTemplate } from '../types';
import { XCFG } from '../../../config/extraConfig';
import { toGame } from './layout';

/** [id, x, z, lantai] dalam D2. */
const D: [string, number, number, number][] = [
  // ── Bunker Komando Merah (Barat): aula slot, lorong samping, ruang depan (meja holo + barikade), pintu
  ['RS_HN', -83.5, 12, 0], ['RS_HC', -83.5, 0, 0], ['RS_HS', -83.5, -12, 0],
  ['RS_VN', -83.5, 19.5, 0], ['RS_VNE', -66.5, 19.5, 0], ['RS_DN_OUT', -66.5, 28.5, 0],
  ['RS_VS', -83.5, -19.5, 0], ['RS_VSE', -66.5, -19.5, 0], ['RS_DS_OUT', -66.5, -28.5, 0],
  ['RS_FR_N', -72, 12.5, 0], ['RS_FR_S', -72, -12.5, 0], ['RS_FDN', -63.5, 12.5, 0], ['RS_FDS', -63.5, -12.5, 0], ['RS_FD', -63.5, 0, 0],
  ['RS_FOUT', -56.5, 0, 0],
  // ── Gudang Logistik Biru (Timur, cermin)
  ['BS_HN', 83.5, 12, 0], ['BS_HC', 83.5, 0, 0], ['BS_HS', 83.5, -12, 0],
  ['BS_VN', 83.5, 19.5, 0], ['BS_VNE', 66.5, 19.5, 0], ['BS_DN_OUT', 66.5, 28.5, 0],
  ['BS_VS', 83.5, -19.5, 0], ['BS_VSE', 66.5, -19.5, 0], ['BS_DS_OUT', 66.5, -28.5, 0],
  ['BS_FR_N', 72, 12.5, 0], ['BS_FR_S', 72, -12.5, 0], ['BS_FDN', 63.5, 12.5, 0], ['BS_FDS', 63.5, -12.5, 0], ['BS_FD', 63.5, 0, 0],
  ['BS_FOUT', 56.5, 0, 0],
  // ── dek pendekat Barat & Timur
  ['AW_N', -56, 12, 0], ['AW_S', -56, -12, 0], ['AW_PN', -45, 9, 0], ['AW_PS', -45, -8, 0], ['AW_NN', -50, 20, 0], ['AW_SS', -52, -20, 0],
  ['HD_W_OUT', -52, -27, 0],
  ['AE_N', 56, 12, 0], ['AE_S', 56, -12, 0], ['AE_PN', 45, 9, 0], ['AE_PS', 45, -8, 0], ['AE_NN', 50, 20, 0], ['AE_SS', 52, -20, 0],
  ['HD_E_OUT', 52, -27, 0],
  // ── Helipad A-01 + VTOL (kabin Y 0.3)
  ['A_W', -36, 2, 0], ['A_NW', -28, 12, 0], ['A_SW', -30, -8.5, 0], ['A_NC_W', -12, 10.5, 0], ['A_S_W', -12, -8.5, 0], ['A_S_C', 0, -8, 0],
  ['A_E', 36, 2, 0], ['A_NE', 28, 12, 0], ['A_SE', 30, -8.5, 0], ['A_S_E', 14, -8.5, 0], ['A_NC_E', 18, 16.5, 0],
  ['A_MID_N', 0, 20.5, 0], ['A_N2W', -20, 22, 0], ['A_N2E', 20, 22, 0],
  ['VT_DOOR_OUT', 1, 10.5, 0], ['VT_IN_W', -3, 0, 0.3], ['VT_IN_C', 4, 2, 0.3], ['VT_IN_E', 12, 2, 0.3], ['VT_RAMP_OUT', 25.5, 2, 0],
  ['A_SKW_FOOT', -12, 19.5, 0], ['A_SKE_FOOT', 12, 19.5, 0],
  ['A_HDW', -30, -19, 0], ['A_HDC', 0, -19.8, 0], ['A_HDE', 30, -19, 0],
  // ── catwalk hangar (Y 0) & lantai hangar (Y −5)
  ['C_W', -30, -27, 0], ['C_C', 0, -27.5, 0], ['C_E', 30, -27, 0], ['C_BW_TOP', -43, -27, 0], ['C_BE_TOP', 43, -27, 0],
  ['H_W', -42, -51, -5], ['H_E', 42, -51, -5], ['H_NW', -30, -42, -5], ['H_NE', 30, -42, -5], ['H_SW', -30, -51, -5], ['H_SE', 30, -51, -5],
  ['H_RW_N', -20, -36, -5], ['H_RW_S', -20, -52, -5], ['H_RE_N', 20, -36, -5], ['H_RE_S', 20, -52, -5],
  ['H_MID_W', -9.5, -47, -5], ['H_MID_E', 9.5, -47, -5], ['H_DROP', 0, -35, -5], ['H_C', 0, -47, -5], ['H_C_S', 0, -51, -5],
  // ── terowongan servis (puncak Y 0 di dek, dasar Y −5 di depan pintu hangar)
  ['T_W_TOP', -73, -52, 0], ['T_W_BOT', -49, -52, -5], ['T_E_TOP', 73, -52, 0], ['T_E_BOT', 49, -52, -5],
  // ── dek Barat Daya & Tenggara
  ['SW_C', -58, -40, 0], ['SW_A', -76, -32, 0], ['SE_C', 58, -40, 0], ['SE_A', 76, -32, 0],
  // ── dek Barat Laut & Timur Laut, bawah menara, lorong Utara
  ['NW_RFOOT', -71, 45, 0], ['NW_A', -76, 38, 0], ['NW_N', -74, 54, 0], ['NW_B', -57, 52, 0], ['NW_C', -56, 34, 0],
  ['NE_RFOOT', 71, 45, 0], ['NE_A', 76, 38, 0], ['NE_N', 74, 54, 0], ['NE_B', 57, 52, 0], ['NE_C', 56, 34, 0],
  ['UA_W', -44, 44, 0], ['UA_NW', -44, 51, 0], ['UA_C', -36, 39, 0], ['UA_E', -28, 42, 0],
  ['UO_W', 28, 42, 0], ['UO_C', 36, 39, 0], ['UO_E', 44, 44, 0], ['UO_NE', 44, 51, 0],
  ['N_W', -19, 44, 0], ['N_C', 0, 48, 0], ['N_E', 19, 44, 0], ['N_W2', -19, 30, 0], ['N_E2', 19, 30, 0], ['N_SC', -2, 34, 0],
  ['N_SCW', -5.5, 43, 0],
  ['N_NW', -12, 56, 0], ['N_NE', 12, 56, 0],
  // ── tier 3: Menara ATC, Glass Skybridge, Kantor Operasi (Y 6)
  ['AT_IN_W', -46, 45, 6], ['AT_C', -36, 41, 6], ['AT_GL_W', -44, 37, 6], ['AT_GL_E', -28, 37, 6], ['AT_IN_E', -25.5, 46, 6],
  ['SK_W', -17, 45, 6], ['SK_SW_TOP', -12, 43.5, 6], ['SK_C_S', 0, 42.5, 6], ['SK_C_N', 0, 49.5, 6], ['SK_SE_TOP', 12, 43.5, 6], ['SK_E', 17, 45, 6],
  ['OF_IN_W', 25.5, 46, 6], ['OF_C', 36, 41, 6], ['OF_GL_W', 28, 37, 6], ['OF_GL_E', 44, 37, 6], ['OF_IN_E', 46, 45, 6],
];

type E = [string, string, EdgeKind];
const EDGES: E[] = [
  // Bunker Merah
  ['RS_HN', 'RS_HC', 'walk'], ['RS_HC', 'RS_HS', 'walk'], ['RS_HN', 'RS_VN', 'walk'], ['RS_HS', 'RS_VS', 'walk'],
  ['RS_VN', 'RS_VNE', 'walk'], ['RS_VS', 'RS_VSE', 'walk'], ['RS_VNE', 'RS_DN_OUT', 'door'], ['RS_VSE', 'RS_DS_OUT', 'door'],
  ['RS_HN', 'RS_FR_N', 'walk'], ['RS_HS', 'RS_FR_S', 'walk'], ['RS_FR_N', 'RS_FDN', 'walk'], ['RS_FR_S', 'RS_FDS', 'walk'],
  ['RS_FDN', 'RS_FD', 'walk'], ['RS_FDS', 'RS_FD', 'walk'], ['RS_FD', 'RS_FOUT', 'door'],
  // Gudang Biru
  ['BS_HN', 'BS_HC', 'walk'], ['BS_HC', 'BS_HS', 'walk'], ['BS_HN', 'BS_VN', 'walk'], ['BS_HS', 'BS_VS', 'walk'],
  ['BS_VN', 'BS_VNE', 'walk'], ['BS_VS', 'BS_VSE', 'walk'], ['BS_VNE', 'BS_DN_OUT', 'door'], ['BS_VSE', 'BS_DS_OUT', 'door'],
  ['BS_HN', 'BS_FR_N', 'walk'], ['BS_HS', 'BS_FR_S', 'walk'], ['BS_FR_N', 'BS_FDN', 'walk'], ['BS_FR_S', 'BS_FDS', 'walk'],
  ['BS_FDN', 'BS_FD', 'walk'], ['BS_FDS', 'BS_FD', 'walk'], ['BS_FD', 'BS_FOUT', 'door'],
  // dek pendekat
  ['RS_FOUT', 'AW_N', 'walk'], ['RS_FOUT', 'AW_S', 'walk'], ['AW_N', 'AW_PN', 'walk'], ['AW_S', 'AW_PS', 'walk'], ['AW_N', 'AW_NN', 'walk'],
  ['AW_S', 'AW_SS', 'walk'], ['AW_PN', 'AW_PS', 'walk'],
  ['BS_FOUT', 'AE_N', 'walk'], ['BS_FOUT', 'AE_S', 'walk'], ['AE_N', 'AE_PN', 'walk'], ['AE_S', 'AE_PS', 'walk'], ['AE_N', 'AE_NN', 'walk'],
  ['AE_S', 'AE_SS', 'walk'], ['AE_PN', 'AE_PS', 'walk'],
  // helipad
  ['AW_PN', 'A_W', 'walk'], ['AW_PS', 'A_W', 'walk'], ['A_W', 'A_NW', 'walk'], ['A_W', 'A_SW', 'walk'], ['AW_NN', 'A_NW', 'walk'],
  ['A_NW', 'A_N2W', 'walk'], ['A_NE', 'A_N2E', 'walk'], ['A_N2W', 'A_SKW_FOOT', 'walk'], ['A_N2E', 'A_SKE_FOOT', 'walk'],
  ['A_MID_N', 'A_SKW_FOOT', 'walk'], ['A_MID_N', 'A_SKE_FOOT', 'walk'], ['A_MID_N', 'A_NC_W', 'walk'], ['A_MID_N', 'A_NC_E', 'walk'],
  ['AW_SS', 'A_SW', 'walk'], ['A_NW', 'A_NC_W', 'walk'], ['A_SW', 'A_S_W', 'walk'], ['A_S_W', 'A_S_C', 'walk'], ['A_S_C', 'A_S_E', 'walk'],
  ['A_NC_W', 'VT_DOOR_OUT', 'walk'], ['VT_DOOR_OUT', 'A_NC_E', 'walk'], ['A_NC_E', 'A_NE', 'walk'],
  ['AE_PN', 'A_E', 'walk'], ['AE_PS', 'A_E', 'walk'], ['A_E', 'A_NE', 'walk'], ['A_E', 'A_SE', 'walk'], ['AE_NN', 'A_NE', 'walk'],
  ['AE_SS', 'A_SE', 'walk'], ['A_SE', 'A_S_E', 'walk'], ['A_S_E', 'VT_RAMP_OUT', 'walk'],
  ['A_NE', 'VT_RAMP_OUT', 'walk'],
  // kabin VTOL: pintu samping Utara & ramp kargo Timur
  ['VT_DOOR_OUT', 'VT_IN_C', 'door'], ['VT_IN_W', 'VT_IN_C', 'walk'], ['VT_IN_C', 'VT_IN_E', 'walk'], ['VT_IN_E', 'VT_RAMP_OUT', 'walk'],
  // tangga skybridge
  ['A_NC_W', 'A_SKW_FOOT', 'walk'], ['A_NW', 'A_SKW_FOOT', 'walk'], ['A_NC_E', 'A_SKE_FOOT', 'walk'],
  ['A_SKW_FOOT', 'SK_SW_TOP', 'stair'], ['A_SKE_FOOT', 'SK_SE_TOP', 'stair'],
  // pintu hangar (helipad ↔ catwalk), catwalk, tangga hangar
  ['A_SW', 'A_HDW', 'walk'], ['A_S_C', 'A_HDC', 'walk'], ['A_S_W', 'A_HDC', 'walk'], ['A_SE', 'A_HDE', 'walk'], ['A_S_E', 'A_HDE', 'walk'],
  // pintu samping hangar (dek pendekat ↔ ujung catwalk di puncak tangga hangar)
  ['HD_W_OUT', 'C_BW_TOP', 'door'], ['HD_W_OUT', 'AW_SS', 'walk'], ['HD_W_OUT', 'RS_DS_OUT', 'walk'], ['HD_W_OUT', 'SW_C', 'walk'],
  ['HD_E_OUT', 'C_BE_TOP', 'door'], ['HD_E_OUT', 'AE_SS', 'walk'], ['HD_E_OUT', 'BS_DS_OUT', 'walk'], ['HD_E_OUT', 'SE_C', 'walk'],
  ['A_HDW', 'C_W', 'door'], ['A_HDC', 'C_C', 'door'], ['A_HDE', 'C_E', 'door'],
  ['C_BW_TOP', 'C_W', 'walk'], ['C_E', 'C_BE_TOP', 'walk'],
  ['C_BW_TOP', 'H_W', 'stair'], ['C_BE_TOP', 'H_E', 'stair'],
  // lantai hangar
  ['H_W', 'H_SW', 'walk'], ['H_W', 'H_NW', 'walk'], ['H_NW', 'H_RW_N', 'walk'], ['H_SW', 'H_RW_S', 'walk'], ['H_NW', 'H_SW', 'walk'],
  ['H_RW_N', 'H_DROP', 'walk'], ['H_RW_S', 'H_MID_W', 'walk'], ['H_RW_N', 'H_MID_W', 'walk'], ['H_MID_W', 'H_C', 'walk'],
  ['H_DROP', 'H_C', 'walk'], ['H_C', 'H_C_S', 'walk'], ['H_MID_W', 'H_C_S', 'walk'], ['H_MID_E', 'H_C_S', 'walk'],
  ['H_E', 'H_SE', 'walk'], ['H_E', 'H_NE', 'walk'], ['H_NE', 'H_RE_N', 'walk'], ['H_SE', 'H_RE_S', 'walk'], ['H_NE', 'H_SE', 'walk'],
  ['H_RE_N', 'H_DROP', 'walk'], ['H_RE_S', 'H_MID_E', 'walk'], ['H_RE_N', 'H_MID_E', 'walk'], ['H_MID_E', 'H_C', 'walk'],
  // terowongan & dek Selatan
  ['T_W_TOP', 'T_W_BOT', 'stair'], ['T_W_BOT', 'H_W', 'door'], ['T_E_TOP', 'T_E_BOT', 'stair'], ['T_E_BOT', 'H_E', 'door'],
  ['RS_DS_OUT', 'T_W_TOP', 'walk'], ['RS_DS_OUT', 'SW_C', 'walk'], ['RS_DS_OUT', 'SW_A', 'walk'], ['SW_A', 'T_W_TOP', 'walk'],
  ['SW_C', 'AW_SS', 'walk'],
  ['BS_DS_OUT', 'T_E_TOP', 'walk'], ['BS_DS_OUT', 'SE_C', 'walk'], ['BS_DS_OUT', 'SE_A', 'walk'], ['SE_A', 'T_E_TOP', 'walk'],
  ['SE_C', 'AE_SS', 'walk'],
  // Utara: dek Barat Laut/Timur Laut, ramp menara, bawah menara, lorong Utara
  ['RS_DN_OUT', 'NW_A', 'walk'], ['RS_DN_OUT', 'NW_RFOOT', 'walk'], ['NW_A', 'NW_RFOOT', 'walk'], ['RS_DN_OUT', 'AW_NN', 'walk'],
  ['NW_A', 'NW_N', 'walk'], ['NW_N', 'NW_RFOOT', 'walk'], ['NW_N', 'NW_B', 'walk'], ['NW_B', 'UA_NW', 'walk'], ['UA_NW', 'UA_W', 'walk'],
  ['NW_RFOOT', 'AT_IN_W', 'stair'], ['RS_DN_OUT', 'NW_C', 'walk'], ['NW_C', 'UA_C', 'walk'], ['UA_W', 'UA_C', 'walk'], ['UA_C', 'UA_E', 'walk'], ['UA_E', 'N_W', 'walk'],
  ['BS_DN_OUT', 'NE_A', 'walk'], ['BS_DN_OUT', 'NE_RFOOT', 'walk'], ['NE_A', 'NE_RFOOT', 'walk'], ['BS_DN_OUT', 'AE_NN', 'walk'],
  ['NE_A', 'NE_N', 'walk'], ['NE_N', 'NE_RFOOT', 'walk'], ['NE_N', 'NE_B', 'walk'], ['NE_B', 'UO_NE', 'walk'], ['UO_NE', 'UO_E', 'walk'],
  ['NE_RFOOT', 'OF_IN_E', 'stair'], ['BS_DN_OUT', 'NE_C', 'walk'], ['NE_C', 'UO_C', 'walk'], ['UO_E', 'UO_C', 'walk'], ['UO_C', 'UO_W', 'walk'], ['UO_W', 'N_E', 'walk'],
  // lorong Utara: di bawah skybridge (Z 40…52) menerus; Z 22…40 terbelah 2 tangga skybridge → 3 ceruk (Barat, tengah, Timur)
  ['N_W', 'N_C', 'walk'], ['N_C', 'N_E', 'walk'], ['N_C', 'N_NW', 'walk'], ['N_C', 'N_NE', 'walk'], ['N_W', 'N_W2', 'walk'], ['N_E', 'N_E2', 'walk'], ['N_W2', 'A_N2W', 'walk'], ['N_E2', 'A_N2E', 'walk'],
  ['N_SC', 'N_SCW', 'walk'], ['N_SCW', 'N_C', 'walk'], ['N_SCW', 'N_W', 'walk'], ['N_SC', 'A_MID_N', 'walk'],
  // tier 3
  ['AT_IN_W', 'AT_C', 'walk'], ['AT_IN_W', 'AT_GL_W', 'walk'], ['AT_C', 'AT_GL_W', 'walk'], ['AT_C', 'AT_GL_E', 'walk'],
  ['AT_GL_E', 'AT_IN_E', 'walk'], ['AT_C', 'AT_IN_E', 'walk'], ['AT_IN_E', 'SK_W', 'door'],
  ['SK_W', 'SK_SW_TOP', 'walk'], ['SK_SW_TOP', 'SK_C_S', 'walk'], ['SK_W', 'SK_C_N', 'walk'], ['SK_C_S', 'SK_SE_TOP', 'walk'],
  ['SK_C_N', 'SK_E', 'walk'], ['SK_SE_TOP', 'SK_E', 'walk'],
  ['SK_E', 'OF_IN_W', 'door'], ['OF_IN_W', 'OF_C', 'walk'], ['OF_IN_W', 'OF_GL_W', 'walk'], ['OF_C', 'OF_GL_W', 'walk'], ['OF_C', 'OF_GL_E', 'walk'],
  ['OF_GL_E', 'OF_IN_E', 'walk'], ['OF_C', 'OF_IN_E', 'walk'],
];

/** Node D2 → game. */
const NODES: [string, number, number, number][] = D.map(([id, x, z, l]) => { const [gx, gz] = toGame(x, z); return [id, gx, gz, l]; });

/** Sisi node dari Z game: Merah (Barat D2) Z > 20 → 'N', Biru Z < −20 → 'S', tengah peta 'C'. */
function side(_x: number, z: number): 'S' | 'N' | 'C' { return z > 20 ? 'N' : z < -20 ? 'S' : 'C'; }

export const AP_NAV: NavTemplate = {
  nodes: NODES,
  edges: EDGES,
  asym: { side },
  // drop satu arah catwalk → lantai hangar (celah pagar X −10…10, 5 u = 0 damage) ke matras pendaratan
  drops: [['C_C', 'H_DROP', 'B_DROP_MAT']],
  levelTol: 1,
  cover: ['RS_FR_N', 'RS_FR_S', 'BS_FR_N', 'BS_FR_S', 'AW_PN', 'AW_PS', 'AE_PN', 'AE_PS', 'A_NW', 'A_SW', 'A_NE', 'A_SE', 'A_S_W', 'A_S_E',
    'A_NC_W', 'A_NC_E', 'VT_IN_W', 'VT_IN_E', 'A_HDW', 'A_HDE', 'C_W', 'C_E', 'H_NW', 'H_NE', 'H_SW', 'H_SE', 'H_RW_N', 'H_RW_S', 'H_RE_N',
    'H_RE_S', 'H_MID_W', 'H_MID_E', 'H_C_S', 'SW_C', 'SE_C', 'UA_C', 'UO_C', 'N_C', 'AT_GL_W', 'AT_GL_E', 'OF_GL_W', 'OF_GL_E', 'SK_C_S',
    'SK_C_N', 'AT_C', 'OF_C', 'NW_A', 'NE_A'],
};

/** Spesifikasi drop bot ke matras hangar: jalan (tanpa sprint), lompat 6.5 u sebelum pusat matras, rem setelah melewatinya. */
export const AP_DROP_SPEC = { jumpDist: 6.5, sprint: false, brake: true };

const pickOne = <T,>(a: readonly T[]): T => a[Math.floor(Math.random() * a.length)];
/** Cermin rute Merah (D2 Barat) → Biru (D2 Timur). Bunker, pendekat & dek sudut dinamai cermin (RS_VNE ↔ BS_VNE = ujung dekat pintu);
 *  Menara ATC ↔ Kantor Operasi & bawah menara dinamai menurut arah mutlak → awalan ditukar DAN akhiran W/E dibalik. */
const PFX: [string, string, boolean][] = [['RS_', 'BS_', false], ['AW_', 'AE_', false], ['NW_', 'NE_', false], ['SW_', 'SE_', false],
  ['AT_', 'OF_', true], ['UA_', 'UO_', true]];
function flipWE(id: string): string {
  const m = id.match(/^(.*?)(W|E)(_[A-Z]+)?$/);
  return m ? `${m[1]}${m[2] === 'W' ? 'E' : 'W'}${m[3] ?? ''}` : id;
}
function mirrorId(id: string): string {
  for (const [a, b, flip] of PFX) {
    if (id.startsWith(a)) { const r = b + id.slice(a.length); return flip ? flipWE(r) : r; }
    if (id.startsWith(b)) { const r = a + id.slice(b.length); return flip ? flipWE(r) : r; }
  }
  if (id.startsWith('VT_')) return id;                     // kabin VTOL tidak simetris (ramp kargo di Timur)
  return flipWE(id);
}
/** Rute jalur bot TDM / Eliminasi (dokumen §7: helipad 40%, ATC & skybridge 30%, hangar B 30%). Ditulis untuk Merah ('N'); rute
 *  Biru = cermin X, kecuali lewat kabin VTOL (pintu samping Utara ↔ ramp kargo Timur) yang ditulis sendiri. Berakhir di setengah lawan. */
const ROUTES_N: Record<string, string[][]> = {
  pad: [
    ['RS_HC', 'RS_HN', 'RS_FR_N', 'RS_FDN', 'RS_FD', 'RS_FOUT', 'AW_N', 'AW_PN', 'A_W', 'A_NW', 'A_NC_W', 'VT_DOOR_OUT', 'VT_IN_C', 'VT_IN_E',
      'VT_RAMP_OUT', 'A_E', 'AE_PN'],
    ['RS_HC', 'RS_HS', 'RS_FR_S', 'RS_FDS', 'RS_FD', 'RS_FOUT', 'AW_S', 'AW_PS', 'A_W', 'A_SW', 'A_S_W', 'A_S_C', 'A_S_E', 'A_SE', 'A_E',
      'AE_PS'],
    ['RS_HN', 'RS_FR_N', 'RS_FDN', 'RS_FD', 'RS_FOUT', 'AW_N', 'AW_NN', 'A_NW', 'A_NC_W', 'VT_DOOR_OUT', 'A_NC_E', 'A_NE', 'AE_NN'],
  ],
  north: [
    ['RS_HN', 'RS_VN', 'RS_VNE', 'RS_DN_OUT', 'NW_RFOOT', 'AT_IN_W', 'AT_C', 'AT_IN_E', 'SK_W', 'SK_C_N', 'SK_E', 'OF_IN_W', 'OF_C', 'OF_IN_E'],
    ['RS_HN', 'RS_VN', 'RS_VNE', 'RS_DN_OUT', 'NW_RFOOT', 'AT_IN_W', 'AT_GL_W', 'AT_GL_E', 'AT_IN_E', 'SK_W', 'SK_SW_TOP', 'SK_C_S',
      'SK_SE_TOP', 'A_SKE_FOOT', 'A_NC_E', 'A_NE', 'AE_NN'],
    ['RS_HN', 'RS_VN', 'RS_VNE', 'RS_DN_OUT', 'NW_B', 'UA_W', 'UA_C', 'UA_E', 'N_W', 'N_C', 'N_E', 'UO_W', 'UO_C', 'UO_E'],
  ],
  hangar: [
    ['RS_HS', 'RS_VS', 'RS_VSE', 'RS_DS_OUT', 'T_W_TOP', 'T_W_BOT', 'H_W', 'H_SW', 'H_RW_S', 'H_MID_W', 'H_C', 'H_MID_E', 'H_RE_S',
      'H_SE', 'H_E'],
    ['RS_HC', 'RS_HS', 'RS_FR_S', 'RS_FDS', 'RS_FD', 'RS_FOUT', 'AW_S', 'AW_SS', 'A_SW', 'A_HDW', 'C_W', 'C_BW_TOP', 'H_W', 'H_NW',
      'H_RW_N', 'H_MID_W', 'H_C', 'H_MID_E', 'H_RE_N', 'H_NE', 'H_E'],
    ['RS_HS', 'RS_VS', 'RS_VSE', 'RS_DS_OUT', 'HD_W_OUT', 'C_BW_TOP', 'H_W', 'H_NW', 'H_RW_N', 'H_DROP', 'H_RE_N', 'H_NE', 'H_E', 'H_SE'],
  ],
};
/** Biru lewat kabin: masuk ramp kargo (Timur), keluar pintu samping Utara. */
const PAD_CABIN_S = ['BS_HC', 'BS_HN', 'BS_FR_N', 'BS_FDN', 'BS_FD', 'BS_FOUT', 'AE_N', 'AE_PN', 'A_E', 'VT_RAMP_OUT', 'VT_IN_E', 'VT_IN_C',
  'VT_DOOR_OUT', 'A_NC_W', 'A_NW', 'A_W', 'AW_PN'];
const ROUTES: Record<string, { N: string[][]; S: string[][] }> = Object.fromEntries(Object.entries(ROUTES_N).map(([k, rs]) =>
  [k, { N: rs, S: rs.map((r, i) => (k === 'pad' && i === 0 ? [...PAD_CABIN_S] : r.map(mirrorId))) }]));

export const AP_LANES: LaneDef[] = Object.entries(XCFG.bots.lanesApex).map(([id, weight]) => ({
  id, weight, route: (own: 'S' | 'N') => [...pickOne(ROUTES[id][own])],
}));

/** Untuk test: cermin id rute. */
export const _mirrorId = mirrorId;
