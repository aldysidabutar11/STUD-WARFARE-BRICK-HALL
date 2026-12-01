// src/core/SceneMatrices.ts — matriks dunia scene diperbarui SEKALI per frame & hanya untuk rantai yang terlihat (optimasi CPU;
// gambar identik). three.js memanggil scene.updateMatrixWorld() di SETIAP renderer.render(scene): menyusun ulang matriks lokal
// & mengalikan matriks dunia SEMUA node, termasuk subpohon tersembunyi (pool efek, senjata/pisau/granat yang tidak dipegang,
// bagian viewmodel lain, ghost killcam, ...) — terukur ±0.4 µs per node di frame sungguhan (HIGH Lembah Lonceng: 492 node scene
// dunia, 175 tersembunyi; viewmodel 63 node, 44 tersembunyi) — dan ULTRA mengulanginya untuk pass normal GTAO (scene yang sama).
// Engine.render kini memanggil updateVisibleMatrices() sekali untuk scene dunia & viewmodel, lalu mematikan
// scene.matrixWorldAutoUpdate selama render frame itu. Untuk setiap node di rantai visible hasilnya sama persis dengan
// updateMatrixWorld three (rumus & urutan operasi sama; scene sebagai akar ber-matrixAutoUpdate memaksa SEMUA anak dihitung —
// di sini anak selalu dipaksa). Node tersembunyi memang tidak dirender (projectObject & pass bayangan three, ShadowCache.mark,
// DepthPrepass melewatinya); matriksnya diperbarui lagi begitu kembali terlihat, sebelum digambar. Pembaca matrixWorld di luar
// render: DeathFx & jejak pisau memanggil updateMatrixWorld sendiri lebih dulu; getWorldPosition/localToWorld menghitung rantainya
// sendiri. Hitbox karakter TIDAK (raycast Ballistics.castShot / Melee, riwayat lag compensation membaca matrixWorld langsung):
// Game.update menghitung akar tiap karakter hidup (sebelum animasi) dan Game.render menghitung rig hidup yang TERSEMBUNYI (killcam,
// rekan yang ditonton dari matanya) setelah animasi → raycast di fixedUpdate frame berikutnya melihat pose yang sama seperti dulu.
// Game.loadMap menghitung SEMUA node sekali setelah map dibangun (mesh map yang tersembunyi sejak awal tetap punya matriks sah,
// mis. untuk ShadowCache.floorOf).
// ATURAN kode baru: jangan membaca .matrixWorld objek yang mungkin tersembunyi tanpa updateMatrixWorld/updateWorldMatrix dulu
// (atau tanpa memastikan ia dihitung tiap frame seperti hitbox di atas).
// Kelas yang menimpa updateMatrixWorld (Camera, SkinnedMesh, ...) memakai metodenya sendiri untuk subpohonnya (seperti dulu).
import * as THREE from 'three';

const BASE = THREE.Object3D.prototype.updateMatrixWorld;

/** Seperti root.updateMatrixWorld() three, tetapi subpohon `visible === false` dilewati. Mengembalikan jumlah node yang dihitung. */
export function updateVisibleMatrices(root: THREE.Object3D): number {
  if (root.updateMatrixWorld !== BASE) { root.updateMatrixWorld(); return 1; }
  if (root.matrixAutoUpdate) root.updateMatrix();
  if (root.matrixWorldNeedsUpdate) {
    if (root.matrixWorldAutoUpdate) {
      if (root.parent === null) root.matrixWorld.copy(root.matrix);
      else root.matrixWorld.multiplyMatrices(root.parent.matrixWorld, root.matrix);
    }
    root.matrixWorldNeedsUpdate = false;
  }
  let n = 1;
  const ch = root.children;
  for (let i = 0; i < ch.length; i++) n += visit(ch[i], root);
  return n;
}

/** Satu node + anak-anaknya (force = true, seperti cascade dari akar scene three). */
function visit(o: THREE.Object3D, parent: THREE.Object3D): number {
  if (o.visible === false) return 0;
  if (o.updateMatrixWorld !== BASE) { o.updateMatrixWorld(true); return 1; }
  if (o.matrixAutoUpdate) o.updateMatrix();
  if (o.matrixWorldAutoUpdate === true) o.matrixWorld.multiplyMatrices(parent.matrixWorld, o.matrix);
  o.matrixWorldNeedsUpdate = false;
  let n = 1;
  const ch = o.children;
  for (let i = 0; i < ch.length; i++) n += visit(ch[i], o);
  return n;
}
