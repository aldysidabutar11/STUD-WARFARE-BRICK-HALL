// src/world/maps/types.ts — KONTRAK multi-map (Brick Hall, Steel Yard, …). Setiap map menyediakan MapDef; modul game membaca map
// AKTIF lewat registry (`currentMap()` di registry.ts), BUKAN mengimpor data Brick Hall langsung. Ganti map = bongkar map lama
// (`BuiltMap.dispose()`) lalu bangun map baru saat match dimulai — tanpa reload halaman (penting untuk room online WebRTC).
import type * as THREE from 'three';
import type { Preset, PresetName } from '../../config/gameConfig';
import type { SurfaceMaterial } from '../../core/EventBus';
import type { Box, SpawnFloor, Stair } from '../MapData';
import type { EdgeKind } from '../NavGraph';

export type MapId = 'brickhall' | 'steelyard' | 'boston' | 'meridian' | 'arunika' | 'lonceng' | 'apex';
/** Urutan tampil di menu. */
export const MAP_IDS: readonly MapId[] = ['brickhall', 'steelyard', 'boston', 'meridian', 'arunika', 'lonceng', 'apex'];
/** Map berzona bom (mode Bomb Mission dimainkan di sini; urutan menu, yang pertama = cadangan). SAMA dengan map yang punya
 *  MapDef.bombSites di registry (dicek tests/maps.test.ts) — modul murni (Lobby) memakai daftar ini tanpa mengimpor registry. */
export const BOMB_MAP_IDS: readonly MapId[] = ['meridian', 'arunika', 'lonceng', 'apex'];
export const isBombMap = (id: string): boolean => (BOMB_MAP_IDS as readonly string[]).includes(id);

/** Template graf navigasi (gaya GDD §11.6). {H} = S (Biru, Z negatif) / N (Merah, Z positif); {X} = W (X negatif) / E;
 *  awalan C_ = garis tengah Z = 0. Koordinat ditulis untuk H=S, X=W lalu dicerminkan otomatis (N: z → −z, E: x → −x). */
export interface NavTemplate {
  /** [nama, x, z, level y lantai (0 = lantai dasar, 10 = lantai 2 Brick Hall)] */
  nodes: [string, number, number, number][];
  /** [a, b, jenis, gerbang?] — edge bergerbang hanya dilalui bila gerbangnya terbuka (NavGraph.setGate; mis. kaca pecah). */
  edges: ([string, string, EdgeKind] | [string, string, EdgeKind, string])[];
  /** Map asimetris (Boston): nama node apa adanya (tanpa {H}/{X}/cermin); sisi node S/N/C dari posisinya. */
  asym?: { side(x: number, z: number, level: number): 'S' | 'N' | 'C' };
  /** Drop satu arah (opsional): [takeoff, landing, id balok pendaratan tanpa sufiks sisi]. */
  drops?: [string, string, string][];
  /** Node yang dianggap posisi berlindung. */
  cover: string[];
  /** Opsional (map dengan banyak elevasi, mis. Meridian Vault 0 / 1.5 / 3 / 6.5): `NavGraph.nearest` memilih node yang lantainya
   *  ≤ toleransi ini dari tinggi posisi. Bawaan (Brick Hall, Steel Yard, Boston): aturan lama lantai 0 / 10 (y > 5 → 10). */
  levelTol?: number;
}

/** Jalur bot (GDD §11.1/§11.7) — bobot pemilihan + rute node yang sudah diekspansi untuk tim di sisi `own`. */
export interface LaneDef {
  id: string;
  weight: number;
  /** x = posisi X bot saat rute dimulai (opsional). Map dengan spawn di sudut (Steel Yard) memakai sisi W/E bot sendiri;
   *  Brick Hall (spawn di tengah) mengabaikannya & tetap mengundi W/E. */
  route(own: 'S' | 'N', x?: number): string[];
}

/** Suasana: kabut & latar. Map luar ruang membangun langit/pegunungan sendiri di builder. */
export interface Atmosphere {
  outdoor: boolean;
  fogColor: number;
  fogDensity: number;
  /** Warna latar scene bila tidak ada langit (indoor). */
  background: number;
  /** Bloom HIGH+ (opsional; bawaan XCFG.gfx.bloom). Luar ruang: langit terang di atas ambang dalam ruang → ambang lebih tinggi. */
  bloom?: { threshold: number; strength: number };
}

/** Hasil membangun map ke scene. Semua objek, collider, lampu & tekstur yang dibuat builder WAJIB dilepas di dispose(). */
export interface BuiltMap {
  group: THREE.Group;
  sun: THREE.DirectionalLight;
  hemi: THREE.HemisphereLight;
  triangles: number;
  colliders: number;
  /** Medan cahaya hasil bake (probe karakter + shader bakedMaterial). */
  light: import('../LightBake').LightField;
  /** Rak Brick Hall untuk buku fisika (Props) & stress test; map lain: []. */
  shelves: import('../BrickHallBuilder').ShelfInfo[];
  /** Partikel/berkas cahaya opsional (uniform uTime diperbarui Game). */
  dust: THREE.Points | null;
  shafts: THREE.Mesh | null;
  /** Lepas semua: mesh/geometri/material/tekstur, collider Rapier, lampu, objek tambahan. */
  dispose(): void;
}

export interface MapDef {
  id: MapId;
  /** Nama tampil, mis. "Brick Hall", "Steel Yard". */
  name: string;
  /** Satu kalimat deskripsi untuk menu / room. */
  desc: string;
  /** Batas area bermain (minimap, kamera menu, validasi). */
  bounds: { x: [number, number]; z: [number, number] };
  /** Semua balok collider statis + dasar visual. Box.rotY (opsional, radian) = putaran di pusat balok. */
  boxes: Box[];
  stairs: Stair[];
  /** Slot spawn per tim & lantai; lantai yang tidak ada = array kosong (SpawnSystem jatuh ke lantai lain). */
  spawnSlots: Record<'blue' | 'red', Record<SpawnFloor, [number, number, number][]>>;
  /** Arah hadap per kelompok slot (opsional; bawaan Biru π = +Z, Merah 0 = −Z). Mode Bomb Mission menukar kelompok slot saat tukar
   *  sisi, arah hadap ikut kelompok slot (bukan warna tim). */
  spawnYaw?: Record<'blue' | 'red', number>;
  /** Slot khusus mode Bomb Mission (opsional; Apex Skyport): map simetris TDM memajukan kelompok slot BERTAHAN ('blue' — penyerang
   *  selalu kelompok 'red') agar bertahan sempat memegang zona sebelum penyerang tiba. Kelompok yang tidak diisi = spawnSlots. */
  bombSpawnSlots?: Partial<Record<'blue' | 'red', Record<SpawnFloor, [number, number, number][]>>>;
  nav: NavTemplate;
  lanes: LaneDef[];
  surfaceAt(x: number, y: number, z: number): SurfaceMaterial;
  /** true = surfaceAt membedakan permukaan per BENDA (dinding/atap kontainer, prop) → material pantulan granat dicari di titik
   *  kontak (raycast pendek dari pusat granat). Bawaan (Brick Hall: permukaan lantai per wilayah) = pusat granat. */
  contactSurface?: boolean;
  zoneName(x: number, y: number, z: number): string;
  /** Mode Latihan: [x, y, z, bergerak kiri-kanan]. Dummy tim Merah. */
  practice: [number, number, number, boolean][];
  /** Kamera menu mengorbit `look` dengan jari-jari rx/rz pada ketinggian y. */
  menuCam: { look: [number, number, number]; rx: number; rz: number; y: number };
  /** Posisi CubeCamera untuk peta lingkungan (pantulan PBR). */
  envProbe: [number, number, number];
  atmosphere: Atmosphere;
  /** Watermark langit "SIDABUTAR™" (world/SkyMark.ts): arah & lebar dalam derajat (yang tidak diisi = XCFG.skyMark). dist = jarak dari
   *  kamera dengan kedalaman sungguhan (Boston: langit = lukisan di silinder panorama yang menulis kedalaman); tanpa dist = di tak hingga
   *  (di belakang semua benda, terlihat lewat langit / skylight). */
  skyMark?: { az?: number; el?: number; width?: number; dist?: number };
  /** Radar per lantai (opsional; Boston: [0, 10]) — lantai atas hampir menutupi denah, jadi radar menggambar satu lantai saja
   *  sesuai ketinggian pemain. Bawaan: satu gambar gabungan (Brick Hall: balkon di atas aula). */
  radarFloors?: number[];
  /** Panel kaca destruktibel (opsional; Boston) — runtime: world/Breakables.ts (urutan = indeks jaringan). */
  breakables?: import('../Breakables').BreakableDef[];
  /** Jumlah lantai untuk kartu menu (opsional; bawaan = level nav kelipatan 10). */
  floors?: number;
  /** Zona tanam bom (opsional; mode Bomb Mission hanya bisa dimainkan di map yang punya zona — Meridian Vault). */
  bombSites?: readonly import('../../game/BombRules').BombSiteDef[];
  /** Spesifikasi lompat drop bot per balok pendaratan (opsional; bawaan = rak Brick Hall). */
  dropSpec?(boxId: string): { jumpDist: number; sprint: boolean; brake: boolean } | undefined;
  /** Data buku fisika (Props) — hanya Brick Hall. */
  props?: {
    bookPiles: [number, number][];
    /** Lantai kertas (opsional; hanya Brick Hall). */
    floorArea?: { x: [number, number]; z: [number, number] };
    groundObstacles?(): { x: [number, number]; z: [number, number]; top: number }[];
    /** Benda kantor dinamis (opsional; Boston): laptop, tumbler, kursi. */
    items?: import('../propKinds').PropItem[];
  };
  /** Bangun mesh + collider + lampu + bake cahaya ke scene. */
  build(scene: THREE.Scene, preset: Preset, presetName: PresetName, aniso: number): BuiltMap;
}
