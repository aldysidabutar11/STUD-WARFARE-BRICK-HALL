// src/combat/modelKit.ts — perkakas model senjata blocky (dipakai WeaponModels & weaponModelsX): balok ber-vertex color yang
// digabung jadi satu geometri (1 draw call). Konvensi ruang model: akar (0,0,0) = genggaman, laras ke −Z, popor ke +Z.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { SCOPES } from '../config/weaponsData';
import type { ChargeKind, ReloadStyle } from './reloadAnim';

/** Skala model senjata di scene viewmodel (unit model → unit kamera). sightHeight §9.1 / VM_SCALE = tinggi bidik model. */
export const VM_SCALE = 0.25;
/** Tinggi sumbu laras (unit model). */
export const BORE_Y = 0.28;
/** Tinggi garis bidik besi (unit model) = sightHeight iron §9.1 / VM_SCALE. Tidak ada balok senjata lain yang boleh menutupinya. */
export const IRON_Y = SCOPES.iron.sightHeight / VM_SCALE;
/** Puncak rel optik (unit model) — badan optik (opticModel) duduk di sini. */
export const RAIL_Y = 0.38;
export const D2R = THREE.MathUtils.degToRad;

export class Builder {
  geos: THREE.BufferGeometry[] = [];
  private c = new THREE.Color();
  /** Balok dari dua sudut berlawanan; opsional diputar pada sumbu X di sekitar `pivot`. */
  box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, color: number, rotX = 0, pivot?: THREE.Vector3) {
    const g = new THREE.BoxGeometry(Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0));
    g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    if (rotX && pivot) {
      g.translate(-pivot.x, -pivot.y, -pivot.z); g.rotateX(rotX); g.translate(pivot.x, pivot.y, pivot.z);
    }
    this.c.setHex(color, THREE.SRGBColorSpace);
    const n = g.attributes.position.count, col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { col[i * 3] = this.c.r; col[i * 3 + 1] = this.c.g; col[i * 3 + 2] = this.c.b; }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.deleteAttribute('uv');
    this.geos.push(g);
  }
  /** Gagang pistol senapan (sama untuk semua senjata panjang): miring 14° di bawah akar. */
  grip(color: number, rakeDeg = 14) {
    this.box(-0.07, -0.42, 0.12, 0.07, 0.13, -0.06, color, D2R(-rakeDeg), new THREE.Vector3(0, 0.1, 0.03));
  }
  /** Pelindung pelatuk (bawah + depan) di depan gagang. */
  guard(color: number, front = -0.3) {
    this.box(-0.025, -0.1, 0.02, 0.025, -0.06, front, color);
    this.box(-0.025, -0.1, front + 0.04, 0.025, 0.12, front, color);
  }
  build() { const g = mergeGeometries(this.geos)!; g.computeBoundingSphere(); return g; }
}

/** Bagian bergerak (viewmodel): pompa / bolt / slide / tutup pengumpan (M249, berengsel di pivot) / laras patah (S686, berengsel di
 *  pivot) — geometri relatif titik putar `pivot` (ruang model). */
export interface MovingPart {
  kind: 'pump' | 'bolt' | 'slide' | 'cover' | 'break';
  geometry: THREE.BufferGeometry;
  pivot: THREE.Vector3;
  /** Jarak geser ke belakang (+Z, unit model) saat kokang / hentak. */
  travel: number;
}

/** Benda reload (combat/reloadAnim): magazen / kotak sabuk (bagian model senjata) atau selongsong / klip (hanya di tangan). Geometri
 *  relatif titik pasang. Animasi: tarikan x 0..1 sepanjang `axis` × `len` dari titik pasang; tangan kiri di titik pasang + `grip`. */
export interface ReloadItem {
  geometry: THREE.BufferGeometry;
  /** Titik pasang (ruang model): puncak magazen di lubangnya / lubang pengisi / pemandu klip. */
  pivot: THREE.Vector3;
  /** Arah KELUAR (satuan, ruang model). */
  axis: THREE.Vector3;
  /** Jarak tarikan sampai benda bebas dari lubangnya (unit model). */
  len: number;
  /** Titik genggam tangan kiri relatif titik pasang (unit model) saat benda terpasang (bawaan: telapak di bawah dasar benda). */
  grip: THREE.Vector3;
  /** true = bagian geometri senjata (magazen); false = hanya tampil di tangan (selongsong / klip). */
  inGun: boolean;
  /** Benda yang DIJATUHKAN (magazen lama, selongsong terlempar, klip kosong) — relatif titik pasang; = geometry bila sama. */
  dropGeometry: THREE.BufferGeometry;
  /** Jumlah salinan dropGeometry yang jatuh (S686: 2 selongsong) & langkah antar-salinan (ruang model). */
  dropN: number;
  dropStep: THREE.Vector3;
}

export interface WeaponModel {
  /** Geometri lengkap (termasuk bagian bergerak di posisi diam): dunia, pratinjau, drop, killcam. */
  geometry: THREE.BufferGeometry;
  /** Viewmodel: geometri tanpa bagian bergerak (bagian bergerak = mesh anak yang dianimasikan). */
  vmGeometry: THREE.BufferGeometry;
  /** Selama magazen di luar senjata (reload): `geometry` / `vmGeometry` tanpa magazen (= sama bila benda tidak di senjata). userData
   *  sama dengan geometri lengkapnya. */
  geometryNoMag: THREE.BufferGeometry;
  vmGeometryNoMag: THREE.BufferGeometry;
  /** Benda reload (null = tanpa). */
  item: ReloadItem | null;
  /** Gaya reload & tuas kokang (diisi weaponModel(id) dari reloadAnim.RELOAD_OF). */
  style: ReloadStyle;
  charge: ChargeKind;
  part: MovingPart | null;
  muzzle: THREE.Vector3; ejectPort: THREE.Vector3; opticMount: THREE.Vector3;
  /** Posisi tangan kiri (handguard / pompa; pistol: menopang tangan kanan) — viewmodel & IK Venny. */
  leftHand: THREE.Vector3;
  pistol: boolean;
  length: number;
}

/** Spesifikasi benda reload untuk finish(): builder berkoordinat model (seperti balok senjata), titik pasang, arah keluar, panjang
 *  tarikan, titik genggam (default: 0.3 menuruni benda, sisi kiri), bagian senjata atau hanya di tangan. */
export interface ItemSpec { b: Builder; pivot: THREE.Vector3; axis: THREE.Vector3; len: number; grip?: THREE.Vector3; inGun: boolean;
  /** Benda yang dijatuhkan bila berbeda (klip Kar98k tanpa peluru, satu selongsong S686); koordinat model seperti `b`. */
  drop?: Builder; dropN?: number; dropStep?: THREE.Vector3 }

const merge = (gs: THREE.BufferGeometry[]) => { const g = mergeGeometries(gs)!; g.computeBoundingSphere(); return g; };

/** Rakit WeaponModel dari builder dasar + (opsional) builder bagian bergerak + (opsional) benda reload. */
export function finish(base: Builder, part: { b: Builder; kind: MovingPart['kind']; pivot: THREE.Vector3; travel: number } | null,
  o: { muzzle: THREE.Vector3; ejectPort: THREE.Vector3; opticMount: THREE.Vector3; leftHand: THREE.Vector3; pistol?: boolean; length: number;
    item?: ItemSpec }): WeaponModel {
  const baseG = base.build();
  const it = o.item ?? null, itemG = it ? it.b.build() : null, inGun = !!(it && it.inGun && itemG);
  const vmGeometry = inGun ? merge([baseG, itemG!]) : baseG;
  let geometry = vmGeometry, geometryNoMag = baseG, mp: MovingPart | null = null;
  if (part) {
    const pg = part.b.build();
    geometry = merge([vmGeometry, pg]);
    geometryNoMag = inGun ? merge([baseG, pg]) : geometry;
    const local = pg.clone(); local.translate(-part.pivot.x, -part.pivot.y, -part.pivot.z); local.computeBoundingSphere();
    mp = { kind: part.kind, geometry: local, pivot: part.pivot.clone(), travel: part.travel };
  }
  geometry.userData.leftHand = o.leftHand.toArray();
  // IK Venny (gunInfo) & rig TPS (model reload) membaca userData geometri yang SEDANG terpasang → keempat varian berbagi satu userData
  geometryNoMag.userData = geometry.userData; vmGeometry.userData = geometry.userData; baseG.userData = geometry.userData;
  let item: ReloadItem | null = null;
  if (it && itemG) {
    const toLocal = (g: THREE.BufferGeometry) => {
      const l = g.clone(); l.translate(-it.pivot.x, -it.pivot.y, -it.pivot.z); l.computeBoundingSphere(); l.computeBoundingBox(); return l;
    };
    const local = toLocal(itemG), axis = it.axis.clone().normalize();
    // genggaman bawaan: telapak DI BAWAH dasar benda (sejauh `reach` sepanjang sumbunya) — kepalan balok (0.36 unit model) lebih
    // besar dari penampang magazen (±0.15): digenggam di tengah, magazen tertutup tangan; di dasar, seluruh magazen terlihat di atasnya
    const pos = local.getAttribute('position'), v = new THREE.Vector3();
    let reach = 0;
    for (let i = 0; i < pos.count; i++) reach = Math.max(reach, v.fromBufferAttribute(pos, i).dot(axis));
    item = { geometry: local, pivot: it.pivot.clone(), axis, len: it.len, inGun, dropGeometry: it.drop ? toLocal(it.drop.build()) : local,
      dropN: it.dropN ?? 1, dropStep: it.dropStep ? it.dropStep.clone() : new THREE.Vector3(),
      grip: it.grip ? it.grip.clone() : axis.clone().multiplyScalar(reach + 0.12).add(new THREE.Vector3(-0.04, 0, 0)) };
  }
  return { geometry, vmGeometry, geometryNoMag, vmGeometryNoMag: baseG, item, style: 'rifle', charge: 'none', part: mp, muzzle: o.muzzle,
    ejectPort: o.ejectPort, opticMount: o.opticMount, leftHand: o.leftHand, pistol: !!o.pistol, length: o.length };
}

/** Arah keluar magazen yang dibangun sebagai balok turun dari titik pasangnya lalu diputar `deg` pada sumbu X (Builder.box rotX). */
export const magAxis = (deg: number) => new THREE.Vector3(0, -Math.cos(D2R(deg)), -Math.sin(D2R(deg)));
