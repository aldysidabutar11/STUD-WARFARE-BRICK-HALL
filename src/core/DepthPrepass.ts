// src/core/DepthPrepass.ts — depth prepass geometri statis map (optimasi; gambar IDENTIK bit per bit).
// Terukur (overdraw.js): tiap piksel dunia dihitung shader PBR rata-rata 1.6–2.8× karena mesh map gabungan (satu per material)
// tidak bisa diurutkan depan→belakang. Kini tiap mesh opaque map mendapat PROKSI kedalaman yang digambar paling awal
// (renderOrder −1e5): geometri & matriks sama, material = klon yang memakai PROGRAM SHADER YANG SAMA PERSIS (kunci cache program
// sama) → posisi verteks/kedalaman identik bit per bit di GPU mana pun (program yang sama, masukan sama). Klon: colorWrite false +
// uniform uZPre = true → fragmen keluar di baris pertama main() (murah). Pass warna lalu berjalan seperti biasa (urutan & keadaan
// asli, uji kedalaman ≤): karena kedalaman sudah = minimum semua fragmen mesh proksi, hanya fragmen terdepan yang lolos uji
// sebelum shader berjalan (early-z) → tiap piksel dunia dihitung sekali. Hasil = sama dengan tanpa prepass, termasuk fragmen
// berkedalaman persis sama (z-fighting): semua lolos ≤ dalam urutan asli → yang terakhir digambar tetap menang.
// Yang tidak ikut (tetap jalur biasa): transparan, alphaTest/alphaToCoverage, depthWrite/depthTest/colorWrite mati, depthFunc
// selain ≤, blending bukan normal, renderOrder ≠ 0, punya onBeforeRender sendiri, material jamak, ShaderMaterial (langit, dll.).
import * as THREE from 'three';

type Obc = THREE.Material['onBeforeCompile'];

const INJECT_FROM = 'void main() {';
const INJECT_TO = 'uniform bool uZPre;\nvoid main() {\n\tif ( uZPre ) { gl_FragColor = vec4( 0.0 ); return; }';

function eligible(o: THREE.Object3D): o is THREE.Mesh {
  const mesh = o as THREE.Mesh;
  if (!mesh.isMesh || (mesh as unknown as THREE.SkinnedMesh).isSkinnedMesh || (mesh as unknown as THREE.InstancedMesh).isInstancedMesh) return false;
  const m = mesh.material;
  if (Array.isArray(m) || !m) return false;
  const typeOk = (m as THREE.MeshStandardMaterial).isMeshStandardMaterial || (m as THREE.MeshLambertMaterial).isMeshLambertMaterial
    || (m as THREE.MeshPhongMaterial).isMeshPhongMaterial || (m as THREE.MeshBasicMaterial).isMeshBasicMaterial;
  return typeOk && !m.transparent && m.depthWrite && m.depthTest && m.colorWrite && m.alphaTest === 0 && !m.alphaToCoverage
    && !(m as THREE.MeshStandardMaterial).alphaHash && !(m as THREE.MeshStandardMaterial).wireframe
    && m.depthFunc === THREE.LessEqualDepth && m.blending === THREE.NormalBlending && mesh.renderOrder === 0
    && mesh.onBeforeRender === THREE.Object3D.prototype.onBeforeRender && !mesh.geometry.morphAttributes.position;
}

interface Patched { obc: Obc; origKey: () => string; key: () => string; fn: Obc }

/** Material yang sudah dibungkus (bertahan antar-muat map: material yang dipakai ulang tidak dibungkus dua kali —
 *  suntikan ganda = deklarasi uniform ganda = shader gagal kompilasi). */
const PATCHED = new WeakMap<THREE.Material, Patched>();

export class DepthPrepass {
  private readonly patched = new Map<THREE.Material, { p: Patched; clone: THREE.Material }>();
  private proxies: THREE.Mesh[] = [];
  private sources: THREE.Mesh[] = [];
  private on = true;

  /** Pasang proksi untuk mesh opaque grup statis map (dipanggil setelah map dibangun). */
  setup(root: THREE.Object3D) {
    this.clear();
    const targets: THREE.Mesh[] = [];
    root.traverse(o => { if (eligible(o)) targets.push(o); });
    for (const mesh of targets) {
      const m = mesh.material as THREE.Material;
      let e = this.patched.get(m);
      if (!e) {
        let p = PATCHED.get(m);
        if (!p) {
          const obc = m.onBeforeCompile, origKey = m.customProgramCacheKey, baseKey = m.customProgramCacheKey(), key = () => baseKey + '|zpre1';
          // fungsi yang SAMA untuk asli & klon → kunci cache program sama → program shader yang sama dipakai keduanya.
          // uZPre SELALU ada di uniform material (asli false, klon true): program dipakai bersama & nilai uniform disimpan per
          // program → tiap material wajib mengunggah nilainya sendiri.
          const fn: Obc = function (this: THREE.Material, sh, r) {
            obc.call(this, sh, r);
            sh.uniforms.uZPre = { value: this.userData.zpre === true };
            sh.fragmentShader = sh.fragmentShader.replace(INJECT_FROM, INJECT_TO);
          };
          p = { obc, origKey, key, fn };
          PATCHED.set(m, p);
        }
        m.onBeforeCompile = p.fn; m.customProgramCacheKey = p.key; m.needsUpdate = true;
        const c = m.clone();
        c.onBeforeCompile = p.fn; c.customProgramCacheKey = p.key;
        c.userData = { zpre: true };
        c.colorWrite = false;
        c.name = (m.name || m.type) + '_zpre';
        e = { p, clone: c };
        this.patched.set(m, e);
      }
      const px = new THREE.Mesh(mesh.geometry, e.clone);
      px.name = `${mesh.name}_zpre`;
      px.matrixAutoUpdate = false;
      px.matrix.copy(mesh.matrix);
      px.renderOrder = -100000;
      px.castShadow = false; px.receiveShadow = false;
      px.frustumCulled = mesh.frustumCulled;
      px.layers.mask = mesh.layers.mask;
      px.visible = this.on && mesh.visible;
      mesh.parent!.add(px);
      this.proxies.push(px);
      this.sources.push(mesh);
    }
  }

  /** Lepas proksi & klon (map dibongkar). Material asli ikut dibuang bersama map. */
  clear() {
    for (const px of this.proxies) px.removeFromParent();
    for (const e of this.patched.values()) e.clone.dispose();
    this.proxies = [];
    this.sources = [];
    this.patched.clear();
  }

  /** Nyala/mati prepass (uji A/B). Program shader tetap versi ber-uZPre (keluar dini hanya pada klon). */
  setEnabled(on: boolean) { this.on = on; this.sync(); }
  get enabled() { return this.on; }

  /** Per frame: proksi mengikuti visibilitas & layer mesh aslinya (saudara di induk yang sama → induk tersembunyi ikut). */
  sync() {
    const px = this.proxies, src = this.sources, on = this.on;
    for (let i = 0; i < px.length; i++) { px[i].visible = on && src[i].visible; px[i].layers.mask = src[i].layers.mask; }
  }

  /** Proksi disembunyikan sementara (render override, mis. pass normal GTAO: tidak perlu & menambah kerja). */
  setVisible(v: boolean) { if (!v) for (const px of this.proxies) px.visible = false; else this.sync(); }

  /** KHUSUS UJI: kembalikan program shader asli tanpa suntikan (on=false) atau pasang lagi (true) — untuk membuktikan gambar
   *  identik dengan versi sebelum optimasi. Memicu kompilasi ulang shader. */
  testRestorePrograms(original: boolean) {
    for (const [m, { p }] of this.patched) {
      // sumber shader asli persis (kunci asli); uZPre hanya ditambahkan ke objek uniform (tidak dipakai program asli) agar saat
      // kembali ke program bersama nilainya tetap diunggah (three memakai ulang objek uniform kompilasi terakhir)
      if (original) {
        const obc = p.obc;
        m.onBeforeCompile = function (this: THREE.Material, sh, r) { obc.call(this, sh, r); sh.uniforms.uZPre = { value: false }; };
        m.customProgramCacheKey = p.origKey;
      } else { m.onBeforeCompile = p.fn; m.customProgramCacheKey = p.key; }
      m.needsUpdate = true;
    }
  }

  get count() { return this.proxies.length; }
}
