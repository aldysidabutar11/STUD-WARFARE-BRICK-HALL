// src/core/ShadowCache.ts — cache peta bayangan statis (optimasi; gambar IDENTIK bit per bit dengan jalur three.js asli).
// three.js menggambar ulang SELURUH peta bayangan setiap frame: semua bangunan/tebing/pohon map (puluhan ribu segitiga ke peta
// 1024–4096²), padahal matahari/bulan & isi map tidak pernah bergerak (terukur HIGH 1717×965: 1.8–2.8 ms GPU).
// Kini: isi grup map (statis) digambar SEKALI ke peta bayangan lalu kedalamannya disalin ke cache. Tiap frame hanya area yang
// frame sebelumnya ditimpa benda bergerak dikembalikan dari cache (blit kedalaman = salinan mentah), lalu benda di luar grup map
// (karakter, senjata, granat, C4, props, serpihan, ghost killcam) digambar di atasnya tanpa clear. Peta bayangan = kedalaman
// MINIMUM semua fragmen (uji kedalaman ≤, tanpa blending) → urutan gambar tidak berpengaruh → isi peta sama persis dengan
// menggambar semuanya sekaligus. Area tiap benda = bola pembatas dunia (kulit/skinned diperlebar) diproyeksikan ke kamera
// bayangan ortografis + 2 texel, dibulatkan ke petak 32 texel — selalu lebih luas dari yang benar-benar digambar.
// Pelempar dinamis yang bayangannya MUSTAHIL terlihat dilewati: bola pembatasnya disapu searah cahaya sampai di bawah penerima
// bayangan terendah map (lantai/es), diperlebar radius filter PCF + bias; bila sapuan itu tidak menyentuh frustum kamera yang
// sedang dirender, tak ada piksel terlihat yang membaca texel-nya → gambar sama (mis. karakter jauh di belakang kamera).
// Syarat (dicek, kalau tidak → jalur asli): bayangan PCF, lampu directional dengan shadow.autoUpdate, kamera bayangan tetap
// (fitShadow), isi grup map yang melempar bayangan tidak bergerak (animasi map hanya di shader warna — bayangan memakai
// MeshDepthMaterial sehingga memang statis). Isi grup map berubah → setStatic/invalidate.
// Lampiran WARNA target bayangan (peta hidup lampu & cache) = R8, bukan RGBA8 bawaan three (2026-12-03, optimasi O-03): yang
// dipakai hanya KEDALAMAN — sampler bayangan PCF membaca depthTexture (WebGLLights), cache menyalin kedalaman (blit
// DEPTH_BUFFER_BIT) — warna tidak pernah dibaca, tetapi three selalu membuat lampiran warna. Peta 4096²: 64 → 16 MiB per target
// (dua target per lampu). Isi kedalaman tidak bergantung format warna; FBO tidak lengkap → kembali ke RGBA8 (jalur three).
import * as THREE from 'three';
import { rtComplete } from './glCheck';

type ShadowRender = (lights: THREE.Light[], scene: THREE.Object3D, camera: THREE.Camera) => void;

const TILE = 32;
const PAD = 2;
/** Lampiran warna terkecil yang bisa dirender WebGL2 (R8 wajib color-renderable). */
const SLIM: THREE.RenderTargetOptions = { format: THREE.RedFormat, type: THREE.UnsignedByteType };
const _sphere = new THREE.Sphere();
const _v = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _frustum = new THREE.Frustum();
const _pm = new THREE.Matrix4();
const _cs = new THREE.Sphere();
const _box = new THREE.Box3();

function inScene(o: THREE.Object3D, scene: THREE.Object3D): boolean {
  for (let a: THREE.Object3D | null = o; a; a = a.parent) if (a === scene) return true;
  return false;
}

/** Keadaan per lampu: target cache + petak yang ditimpa benda bergerak pada render terakhir. */
interface Slot {
  rt: THREE.WebGLRenderTarget;
  /** Kotak (x, y, w, h texel) yang harus dikembalikan dari cache sebelum render berikutnya. */
  dirty: number[];
  /** Isi peta hidup tidak diketahui (jalur asli baru saja menggambar) → kembalikan seluruh peta. */
  full: boolean;
  grid: Uint8Array;
  gw: number;
}

export class ShadowCache {
  /** false = selalu jalur three.js asli (uji A/B). */
  enabled = true;
  private root: THREE.Object3D | null = null;
  private stale = true;
  private readonly slots = new Map<THREE.Light, Slot>();
  private orig: ShadowRender | null = null;
  private readonly noClear = () => {};
  private lights: THREE.DirectionalLight[] = [];
  /** Arah cahaya (dunia, dari lampu ke sasaran) & margin filter per lampu, untuk uji keterlihatan bayangan. */
  private readonly ldir: THREE.Vector3[] = [];
  private readonly lmargin: number[] = [];
  private nl = 0;
  /** Penerima bayangan terendah grup map (y dunia) — batas sapuan bayangan pelempar dinamis. */
  private floorY = -1e9;
  /** Pelempar dinamis yang dilewati frame ini (castShadow dimatikan sementara selama pass dinamis). */
  private readonly culled: THREE.Object3D[] = [];
  /** Jumlah pelempar dinamis yang dilewati pada pembaruan terakhir (statistik/uji). */
  culledCount = 0;
  private frame = 0;
  private doneFrame = -1;
  private doneCam: THREE.Camera | null = null;
  private doneMask = 0;
  /** Lampiran warna R8 sah di konteks ini (null = belum dicek; false = FBO tidak lengkap → RGBA8 seperti three). */
  private slimOk: boolean | null = null;
  /** UJI A/B: true = lampiran warna RGBA8 seperti three asli (testLegacyColor). */
  private legacyColor = false;

  constructor(private readonly renderer: THREE.WebGLRenderer) { this.install(); }

  /** Peta bayangan memakai lampiran warna R8 (O-03) di konteks ini (diagnosa F3 / kotak hitam). */
  get slim(): boolean { return !this.legacyColor && this.slimOk === true; }

  /** Pasang di renderer.shadowMap (konstruktor). */
  install() {
    this.wrap();
    this.dispose();
  }

  /** Konteks WebGL pulih: three membuat WebGLShadowMap baru → pasang ulang. Slot cache LAMA dilupakan TANPA dispose: objek GL-nya
   *  hilang bersama konteks lama, dan dispose() di konteks baru = peringatan INVALID_OPERATION "object does not belong to this
   *  context" tiap pemulihan (QA 2026-12-02, STB-08). Cache dibangun ulang pada render bayangan berikutnya (gambar tetap identik). */
  reinstall() {
    this.wrap();
    this.slots.clear();
    this.stale = true;
    this.doneFrame = -1;
    this.slimOk = null;
  }

  /** UJI A/B (lewat __ctx, DEBUG): on = lampiran warna RGBA8 seperti three asli. Peta hidup lampu scene & cache dibuat ulang
   *  pada render bayangan berikutnya (three membuat peta RGBA8 sendiri bila on). */
  testLegacyColor(on: boolean, scene: THREE.Object3D) {
    this.legacyColor = on;
    scene.traverse(o => {
      const d = o as THREE.DirectionalLight;
      if (d.isDirectionalLight && d.shadow?.map) { d.shadow.map.dispose(); d.shadow.map = null; }
    });
    this.dispose();
  }

  private wrap() {
    const sm = this.renderer.shadowMap as unknown as { render: ShadowRender };
    this.orig = sm.render.bind(sm);
    sm.render = (lights, scene, camera) => this.render(lights, scene, camera);
  }

  /** Grup statis map aktif (null saat map dibongkar). Cache dibangun ulang pada render bayangan berikutnya. */
  setStatic(root: THREE.Object3D | null) { this.root = root; this.dispose(); }

  /** Isi statis berubah → bangun ulang cache pada render berikutnya. */
  invalidate() { this.stale = true; }

  /** Awal frame (Engine.render). Render kedua scene yang sama dalam satu frame (pass normal GTAO ULTRA) tidak memperbarui
   *  peta lagi: tidak ada yang bergerak di antara keduanya → isinya sama persis (three.js asli menggambarnya ulang). */
  beginFrame() { this.frame++; }

  dispose() {
    for (const s of this.slots.values()) s.rt.dispose();
    this.slots.clear();
    this.stale = true;
    this.doneFrame = -1;
  }

  private usable(lights: THREE.Light[]): boolean {
    for (const l of lights) {
      const d = l as THREE.DirectionalLight;
      if (!d.isDirectionalLight || !d.shadow || d.shadow.autoUpdate !== true || !(d.shadow.camera as THREE.OrthographicCamera).isOrthographicCamera) return false;
    }
    return true;
  }

  /** Peta hidup lampu directional PCF yang belum ada dibuat DI SINI dengan lampiran warna R8 — sama persis dengan
   *  WebGLShadowMap.render three r186 (ukuran, DepthTexture UnsignedInt + DepthFormat, nama, compareFunction, filter linear,
   *  updateProjectionMatrix) kecuali format warnanya; three lalu memakainya apa adanya (hanya membuat peta bila shadow.map null).
   *  Dipanggil tepat sebelum orig(), yang memulihkan render target di akhir. */
  private ensureLive(lights: THREE.Light[]) {
    const r = this.renderer;
    if (this.legacyColor || this.slimOk === false || r.shadowMap.type !== THREE.PCFShadowMap) return;
    const max = r.capabilities.maxTextureSize;
    for (const l of lights) {
      const d = l as THREE.DirectionalLight, sh = d.shadow;
      if (!d.isDirectionalLight || !sh || sh.map !== null || (sh.autoUpdate === false && sh.needsUpdate === false)) continue;
      const ext = sh.getFrameExtents(), w = sh.mapSize.x * ext.x, h = sh.mapSize.y * ext.y;
      if (!(w > 0 && h > 0 && w <= max && h <= max)) continue;          // di luar batas: three menyesuaikan ukurannya sendiri
      const map = new THREE.WebGLRenderTarget(w, h, SLIM);
      const dt = new THREE.DepthTexture(w, h, THREE.UnsignedIntType);
      dt.name = d.name + '.shadowMap';
      dt.format = THREE.DepthFormat;
      dt.compareFunction = r.state.buffers.depth.getReversed() ? THREE.GreaterEqualCompare : THREE.LessEqualCompare;
      dt.minFilter = THREE.LinearFilter;
      dt.magFilter = THREE.LinearFilter;
      map.depthTexture = dt;
      r.initRenderTarget(map);
      if (!rtComplete(this.renderer, map)) { map.dispose(); this.slimOk = false; return; }   // three membuat peta RGBA8 sendiri
      this.slimOk = true;
      sh.map = map;
      sh.camera.updateProjectionMatrix();
    }
  }

  /** Target cache kedalaman satu lampu (lampiran warna R8 bila sah, kalau tidak RGBA8). */
  private slotTarget(w: number, h: number): THREE.WebGLRenderTarget {
    const slim = !this.legacyColor && this.slimOk !== false;
    const rt = new THREE.WebGLRenderTarget(w, h, slim ? { generateMipmaps: false, ...SLIM } : { generateMipmaps: false });
    const dt = new THREE.DepthTexture(w, h, THREE.UnsignedIntType);
    dt.format = THREE.DepthFormat; dt.minFilter = THREE.NearestFilter; dt.magFilter = THREE.NearestFilter;
    rt.depthTexture = dt;
    this.renderer.initRenderTarget(rt);
    if (slim) {
      if (!rtComplete(this.renderer, rt)) { rt.dispose(); this.slimOk = false; return this.slotTarget(w, h); }
      this.slimOk = true;
    }
    return rt;
  }

  private render(lights: THREE.Light[], scene: THREE.Object3D, camera: THREE.Camera) {
    const orig = this.orig!, r = this.renderer, sm = r.shadowMap, root = this.root;
    // jalur asli (scene lain mis. viewmodel tanpa lampu berbayangan, uji A/B, kondisi tak didukung). Cache statis di target
    // terpisah tetap sah; bila jalur asli menggambar peta lampu yang di-cache, isi peta hidup tak diketahui → salin penuh nanti.
    if (!this.enabled || !root || !sm.enabled || (!sm.autoUpdate && !sm.needsUpdate) || lights.length === 0
      || sm.type !== THREE.PCFShadowMap || !this.usable(lights) || !inScene(root, scene)) {
      if (lights.length) { for (const s of this.slots.values()) s.full = true; this.doneFrame = -1; }
      if (sm.enabled && (sm.autoUpdate || sm.needsUpdate) && lights.length) this.ensureLive(lights);
      orig(lights, scene, camera);
      return;
    }
    if (this.doneFrame === this.frame && this.doneCam === camera && this.doneMask === camera.layers.mask) return;
    this.ensureLive(lights);
    const ls = this.lights; ls.length = 0;
    for (const l of lights) ls.push(l as THREE.DirectionalLight);
    if (!this.stale) for (const l of ls) {
      const map = l.shadow.map, s = this.slots.get(l);
      if (!map?.depthTexture || !s || s.rt.width !== map.width || s.rt.height !== map.height) { this.stale = true; break; }
    }
    if (this.stale) {
      // bagian statis: hanya subpohon grup map (clear + gambar seperti biasa), lalu simpan kedalamannya
      orig(lights, root, camera);
      for (const l of ls) {
        const map = l.shadow.map!;
        let s = this.slots.get(l);
        if (!s || s.rt.width !== map.width || s.rt.height !== map.height) {
          s?.rt.dispose();
          const rt = this.slotTarget(map.width, map.height);
          const gw = Math.ceil(map.width / TILE);
          s = { rt, dirty: [], full: false, grid: new Uint8Array(gw * Math.ceil(map.height / TILE)), gw };
          this.slots.set(l, s);
        }
        r.copyTextureToTexture(map.depthTexture!, s.rt.depthTexture!);
        s.dirty.length = 0; s.full = false;
      }
      this.floorY = this.floorOf(root);
      this.stale = false;
    } else {
      for (const l of ls) this.restore(l, this.slots.get(l)!);
    }
    // area yang akan ditimpa benda bergerak (dikembalikan sebelum render berikutnya) + pelempar yang bayangannya tak terlihat
    for (const l of ls) this.slots.get(l)!.grid.fill(0);
    this.cullSetup(camera);
    this.culled.length = 0;
    this.mark(scene, root, camera, true);
    for (const l of ls) this.toRects(l, this.slots.get(l)!);
    this.culledCount = this.culled.length;
    // bagian dinamis: semua yang di luar grup map, di atas kedalaman statis (tanpa clear)
    const vis = root.visible, clear = r.clear, cl = this.culled;
    root.visible = false; r.clear = this.noClear;
    for (let i = 0; i < cl.length; i++) cl[i].castShadow = false;
    try { orig(lights, scene, camera); } finally {
      r.clear = clear; root.visible = vis;
      for (let i = 0; i < cl.length; i++) cl[i].castShadow = true;
      cl.length = 0;
    }
    this.doneFrame = this.frame; this.doneCam = camera; this.doneMask = camera.layers.mask;
  }

  /** Salin balik dari cache: area kotor render sebelumnya (atau seluruh peta). Blit kedalaman = salinan mentah (tepat). */
  private restore(l: THREE.DirectionalLight, s: Slot) {
    const map = l.shadow.map!;
    if (s.full) { this.renderer.copyTextureToTexture(s.rt.depthTexture!, map.depthTexture!); s.full = false; s.dirty.length = 0; return; }
    const d = s.dirty;
    if (!d.length) return;
    const r = this.renderer, gl = r.getContext() as WebGL2RenderingContext, st = r.state;
    st.bindFramebuffer(gl.READ_FRAMEBUFFER, (r.properties.get(s.rt) as { __webglFramebuffer: WebGLFramebuffer }).__webglFramebuffer);
    st.bindFramebuffer(gl.DRAW_FRAMEBUFFER, (r.properties.get(map) as { __webglFramebuffer: WebGLFramebuffer }).__webglFramebuffer);
    for (let i = 0; i < d.length; i += 4) {
      const x0 = d[i], y0 = d[i + 1], x1 = x0 + d[i + 2], y1 = y0 + d[i + 3];
      gl.blitFramebuffer(x0, y0, x1, y1, x0, y0, x1, y1, gl.DEPTH_BUFFER_BIT, gl.NEAREST);
    }
    st.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    st.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
    d.length = 0;
  }

  /** Tandai petak yang mungkin ditimpa: syarat sama dengan renderObject three.js (visible berantai, layer kamera, castShadow),
   *  tanpa uji frustum (lebih luas = aman). */
  private mark(o: THREE.Object3D, root: THREE.Object3D, camera: THREE.Camera, top: boolean) {
    if (!top && (o === root || o.visible === false)) return;
    const m = o as THREE.Mesh;
    if ((m.isMesh || (o as THREE.Points).isPoints || (o as THREE.Line).isLine) && o.castShadow && o.layers.test(camera.layers)) this.markObject(m);
    const ch = o.children;
    for (let i = 0; i < ch.length; i++) this.mark(ch[i], root, camera, false);
  }

  private markObject(m: THREE.Mesh) {
    const g = m.geometry;
    if (!g.boundingSphere) g.computeBoundingSphere();   // three menghitungnya juga (malas) untuk frustum culling — nilai sama
    const inst = m as unknown as THREE.InstancedMesh;
    if (inst.isInstancedMesh) {
      // per instance (props bisa tersebar/jatuh); bola milik InstancedMesh TIDAK disentuh (dipakai culling three)
      for (let i = 0; i < inst.count; i++) {
        inst.getMatrixAt(i, _m);
        _sphere.copy(g.boundingSphere!).applyMatrix4(_m).applyMatrix4(m.matrixWorld);
        this.markSphere();
      }
      return;
    }
    const own = (m as unknown as { boundingSphere?: THREE.Sphere | null }).boundingSphere;
    _sphere.copy(own ?? g.boundingSphere!).applyMatrix4(m.matrixWorld);
    // kulit (skinned): pose tulang bisa keluar dari bola bind-pose → diperlebar besar-besaran
    if ((m as unknown as THREE.SkinnedMesh).isSkinnedMesh) _sphere.radius = Math.max(_sphere.radius * 1.5, _sphere.radius + 1.5);
    if (!this.shadowVisible()) { this.culled.push(m); return; }   // tidak digambar → tidak perlu dikembalikan
    this.markSphere();
  }

  /** Frustum kamera yang sedang dirender + arah cahaya & margin filter tiap lampu. */
  private cullSetup(camera: THREE.Camera) {
    const cam = camera as THREE.PerspectiveCamera & { reversedDepth?: boolean };
    _pm.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    _frustum.setFromProjectionMatrix(_pm, cam.coordinateSystem, cam.reversedDepth === true);
    this.nl = 0;
    for (const l of this.lights) {
      const sh = l.shadow, sc = sh.camera as THREE.OrthographicCamera, map = sh.map!;
      const d = this.ldir[this.nl] ?? (this.ldir[this.nl] = new THREE.Vector3());
      d.setFromMatrixPosition(l.target.matrixWorld).sub(_v.setFromMatrixPosition(l.matrixWorld)).normalize();
      const texel = Math.max((sc.right - sc.left) / map.width, (sc.top - sc.bottom) / map.height) / sc.zoom;
      // radius PCF (texel) + 3 texel tepi/perataan bilinear, ×1.5, + normalBias (penerima digeser sepanjang normal) + 0.5 u
      this.lmargin[this.nl++] = (sh.radius + 3) * texel * 1.5 + Math.abs(sh.normalBias) + 0.5;
    }
  }

  /** Mungkinkah bayangan bola _sphere jatuh di piksel yang terlihat kamera? (konservatif: ragu = ya) */
  private shadowVisible(): boolean {
    const c = _sphere.center, r0 = _sphere.radius;
    if (!Number.isFinite(r0) || r0 < 0 || !Number.isFinite(c.x + c.y + c.z)) return true;
    for (let k = 0; k < this.nl; k++) {
      const L = this.ldir[k];
      if (L.y > -0.05) return true;                          // cahaya nyaris datar: sapuan tak terbatas
      const D = Math.max(0, (c.y + r0 - this.floorY) / -L.y);
      if (!Number.isFinite(D) || D > 2000) return true;
      const step = Math.max(r0, 1), n = Math.ceil(D / step), R = Math.sqrt(r0 * r0 + step * step * 0.25) + this.lmargin[k];
      for (let i = 0; i <= n; i++) {
        _cs.center.copy(c).addScaledVector(L, Math.min(D, i * step)); _cs.radius = R;
        if (_frustum.intersectsSphere(_cs)) return true;
      }
    }
    return false;
  }

  /** y dunia terendah penerima bayangan di grup map (dikurangi 2 u). Tanpa penerima → tanpa batas (tidak ada yang dilewati). */
  private floorOf(root: THREE.Object3D): number {
    let y = Infinity;
    root.traverse(o => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || !m.receiveShadow) return;
      const g = m.geometry;
      if (!g.boundingBox) g.computeBoundingBox();
      if (!g.boundingBox || g.boundingBox.isEmpty()) return;
      _box.copy(g.boundingBox).applyMatrix4(m.matrixWorld);
      if (_box.min.y < y) y = _box.min.y;
    });
    return Number.isFinite(y) ? y - 2 : -1e9;
  }

  private markSphere() {
    if (!Number.isFinite(_sphere.radius) || _sphere.radius < 0 || !Number.isFinite(_sphere.center.x + _sphere.center.y + _sphere.center.z)) {
      for (const s of this.slots.values()) s.grid.fill(1);   // bola rusak → anggap semua petak ditimpa (aman)
      return;
    }
    for (const l of this.lights) {
      const s = this.slots.get(l)!, sh = l.shadow, cam = sh.camera as THREE.OrthographicCamera, map = sh.map!;
      _v.copy(_sphere.center).applyMatrix4(sh.matrix);
      const W = map.width, H = map.height;
      const hx = _sphere.radius * cam.zoom / (cam.right - cam.left) * W + PAD, hy = _sphere.radius * cam.zoom / (cam.top - cam.bottom) * H + PAD;
      const cx = _v.x * W, cy = _v.y * H;
      const tx0 = Math.max(0, Math.floor((cx - hx) / TILE)), tx1 = Math.min(s.gw - 1, Math.floor((cx + hx) / TILE));
      const gh = s.grid.length / s.gw;
      const ty0 = Math.max(0, Math.floor((cy - hy) / TILE)), ty1 = Math.min(gh - 1, Math.floor((cy + hy) / TILE));
      if (tx1 < tx0 || ty1 < ty0) continue;
      for (let ty = ty0; ty <= ty1; ty++) s.grid.fill(1, ty * s.gw + tx0, ty * s.gw + tx1 + 1);
    }
  }

  /** Petak bertanda → kotak: lari per baris petak, digabung ke bawah bila rentang x sama. */
  private toRects(l: THREE.DirectionalLight, s: Slot) {
    const map = l.shadow.map!, W = map.width, H = map.height, gw = s.gw, gh = s.grid.length / gw, g = s.grid, out = s.dirty;
    out.length = 0;
    let open: number[] = [];       // [tx0, tx1, ty0, idx]
    for (let ty = 0; ty <= gh; ty++) {
      const runs: number[] = [];
      if (ty < gh) for (let tx = 0; tx < gw;) {
        if (!g[ty * gw + tx]) { tx++; continue; }
        const a = tx; while (tx < gw && g[ty * gw + tx]) tx++;
        runs.push(a, tx);
      }
      const next: number[] = [];
      for (let i = 0; i < open.length; i += 4) {
        let cont = false;
        for (let j = 0; j < runs.length; j += 2) if (runs[j] === open[i] && runs[j + 1] === open[i + 1]) { runs[j] = -1; cont = true; break; }
        if (cont) next.push(open[i], open[i + 1], open[i + 2], 0);
        else {
          const x = open[i] * TILE, y = open[i + 2] * TILE;
          out.push(x, y, Math.min(W, open[i + 1] * TILE) - x, Math.min(H, ty * TILE) - y);
        }
      }
      for (let j = 0; j < runs.length; j += 2) if (runs[j] >= 0) next.push(runs[j], runs[j + 1], ty, 0);
      open = next;
    }
  }
}
