// src/combat/weaponSkins.ts — skin senjata (permintaan pengguna 2026-12-02: 10 desain pengguna di "IDE SKIN SENJATA/" (lokal, acuan saja)
// + 14 desain Claude). Keputusan pengguna: skin MENEMPEL permanen di tiap senjata (tidak bisa diganti di Loadout), terlihat pemain lain,
// bot memakai skin ACAK, SEMUA benda kebagian (40 senjata api, 4 senjata jarak dekat, K-400 & flashbang). Kosmetik murni (tanpa angka
// gameplay). Modul murni tanpa three.js: id, nama, pemetaan tetap, undian bot deterministik (seed match → host & klien sepakat tanpa
// paket tambahan). Tampilan: combat/skinArt.ts (pola) + combat/skinMaterial.ts (shader).
import { WEAPON_ORDER, type WeaponId } from '../config/weaponsData';
import { MELEE_ORDER, X_ORDER, type MeleeId } from '../config/weaponsExtra';

export const WSKIN_IDS = [
  // desain pengguna
  'obsidian', 'prism', 'venom', 'arctic', 'ronin', 'cyber', 'tiger', 'hazard', 'molten', 'synthwave',
  // desain Claude
  'parang', 'mendung', 'digital', 'woodland', 'carbon', 'damascus', 'galaxy', 'dragon', 'aurora', 'marble', 'storm', 'sakura', 'gold', 'rust',
] as const;
export type WeaponSkinId = (typeof WSKIN_IDS)[number];

export const WSKIN_NAME: Readonly<Record<WeaponSkinId, string>> = {
  obsidian: 'Obsidian Gold', prism: 'Titanium Prism', venom: 'Venom Acid', arctic: 'Arctic Glacier', ronin: 'Crimson Ronin',
  cyber: 'Cyber Pulse', tiger: 'Desert Tiger', hazard: 'Hazard Industrial', molten: 'Molten Forge', synthwave: 'Neon Synthwave',
  parang: 'Batik Parang', mendung: 'Mega Mendung', digital: 'Digital Urban', woodland: 'Woodland', carbon: 'Carbon Strike',
  damascus: 'Damascus', galaxy: 'Galaxy Nebula', dragon: 'Dragon Scale', aurora: 'Aurora Borealis', marble: 'Royal Marble',
  storm: 'Storm Surge', sakura: 'Sakura Bloom', gold: 'Gold Rush', rust: 'Wasteland Rust',
};

/** Warna khas skin (titik warna di Loadout). */
export const WSKIN_SWATCH: Readonly<Record<WeaponSkinId, string>> = {
  obsidian: '#d8a842', prism: '#a777e0', venom: '#44ff6a', arctic: '#cfe4f2', ronin: '#a8232a', cyber: '#3cf0ff', tiger: '#c98a4b',
  hazard: '#f2b705', molten: '#ff6a1a', synthwave: '#ff3fb0', parang: '#8a5a33', mendung: '#3d67b0', digital: '#8a8f95',
  woodland: '#5a633b', carbon: '#e8222a', damascus: '#a7adb3', galaxy: '#7a2bd1', dragon: '#23b07f', aurora: '#3dff9e',
  marble: '#efece6', storm: '#7fd8ff', sakura: '#ff9ec0', gold: '#e0b04a', rust: '#b5652e',
};

/** 10 desain pengguna — senjata yang digambar di acuannya mendapat skin itu. */
export const WSKIN_BY_USER: ReadonlySet<WeaponSkinId> = new Set<WeaponSkinId>(
  ['obsidian', 'prism', 'venom', 'arctic', 'ronin', 'cyber', 'tiger', 'hazard', 'molten', 'synthwave']);

/** Benda yang berskin: senjata api, senjata jarak dekat, K-400 ('frag') & flashbang ('flash'). */
export type SkinItem = WeaponId | MeleeId | 'frag' | 'flash';
export const SKIN_ITEMS: readonly SkinItem[] = [...WEAPON_ORDER, ...X_ORDER, ...MELEE_ORDER, 'frag', 'flash'];

/** Skin tetap tiap benda (pemain manusia). Desain pengguna di senjata gambarnya (M416, AUG, P90, AWM, AKM, Vector, SCAR-L, SPAS-12,
 *  Beryl, Desert Eagle); sisanya dibagi ±2 benda per skin, kelas yang sama tidak kembar. */
export const FIXED_WSKIN: Readonly<Record<SkinItem, WeaponSkinId>> = {
  // AR GDD
  m416: 'obsidian', akm: 'ronin', scarl: 'tiger', beryl: 'molten', aug: 'prism', qbz: 'mendung', m16a4: 'woodland', g36c: 'digital',
  mk47: 'rust', groza: 'storm',
  // SMG
  mp5: 'carbon', vector: 'cyber', p90: 'venom', ump45: 'digital', mp7: 'synthwave', uzi: 'gold',
  // shotgun
  m870: 'rust', spas12: 'hazard', m1014: 'dragon', s12k: 'aurora', s686: 'marble',
  // sniper & DMR
  awm: 'arctic', m200: 'cyber', kar98k: 'damascus', m82: 'galaxy', svd: 'parang', mini14: 'tiger',
  // LMG
  m249: 'hazard', dp28: 'storm', rpk: 'woodland',
  // pistol
  deagle: 'synthwave', glock18: 'carbon', usps: 'obsidian', m1911: 'parang', m9: 'marble',
  // AR tambahan
  famas: 'sakura', asval: 'galaxy', badger: 'aurora', fal: 'gold', galil: 'dragon',
  // jarak dekat
  knife: 'ronin', karambit: 'prism', kukri: 'damascus', tomahawk: 'molten',
  // benda lempar
  frag: 'venom', flash: 'arctic',
};

export const isWeaponSkinId = (v: unknown): v is WeaponSkinId => typeof v === 'string' && (WSKIN_IDS as readonly string[]).includes(v);

/** Hash 32-bit (xorshift-multiply) — sama di semua mesin JS. */
function hash3(a: number, b: number, c: number) {
  let h = (Math.imul(a >>> 0, 0x9e3779b1) ^ Math.imul(b + 0x7f4a7c15, 0x85ebca6b) ^ Math.imul(c + 0x165667b1, 0xc2b2ae35)) >>> 0;
  h ^= h >>> 16; h = Math.imul(h, 0x7feb352d) >>> 0; h ^= h >>> 15; h = Math.imul(h, 0x846ca68b) >>> 0; h ^= h >>> 16;
  return h >>> 0;
}

/** Skin acak bot untuk satu benda: deterministik dari seed match + id entitas + benda → host & semua klien mendapat skin yang sama. */
export function botWeaponSkin(seed: number, entityId: number, item: SkinItem): WeaponSkinId {
  const i = Math.max(0, SKIN_ITEMS.indexOf(item));
  return WSKIN_IDS[hash3(seed, entityId, i) % WSKIN_IDS.length];
}

/** Skin benda-benda yang dibawa satu entitas. */
export interface EntitySkins { primary: WeaponSkinId; pistol: WeaponSkinId; melee: WeaponSkinId; frag: WeaponSkinId; flash: WeaponSkinId }

/** Skin entitas: manusia = skin tetap tiap benda; bot = undian per benda. pickup = senjata utama yang dipungut (offline) membawa skinnya. */
export function skinsFor(lo: { weapon: WeaponId; pistol: WeaponId; melee: MeleeId }, bot: boolean, seed: number, entityId: number,
  pickup: { weapon: WeaponId; skin: WeaponSkinId } | null = null): EntitySkins {
  const pick = (item: SkinItem) => (bot ? botWeaponSkin(seed, entityId, item) : FIXED_WSKIN[item]);
  return {
    primary: pickup && pickup.weapon === lo.weapon ? pickup.skin : pick(lo.weapon), pistol: pick(lo.pistol), melee: pick(lo.melee),
    frag: pick('frag'), flash: pick('flash'),
  };
}
