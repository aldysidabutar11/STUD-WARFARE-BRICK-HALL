// src/core/Engine.ts — WebGLRenderer, preset kualitas, resize, context-loss (GDD §2.1–2.3, §9.1)
import * as THREE from 'three';
import { CFG, type Preset, type PresetName } from '../config/gameConfig';
import { gfxOf, presetOf, type GfxProfile } from '../config/presets';
import { PostFX } from './PostFX';
import { XCFG } from '../config/extraConfig';
import { DynamicResolution } from './DynamicResolution';
import { FramePacing } from './FramePacing';
import { GpuTimer } from './GpuTimer';
import { ShadowCache } from './ShadowCache';
import { DepthPrepass } from './DepthPrepass';
import { ChunkCull } from './ChunkCull';
import { updateVisibleMatrices } from './SceneMatrices';
import { opaqueSort } from './renderSort';
import { warmSig, type WarmSig } from './warmKey';

/** Geometri kecil (posisi + normal + uv) untuk mengompilasi material yang belum punya mesh di scene. */
const WARM_GEO = new THREE.BoxGeometry(0.01, 0.01, 0.01);
/** Versi ber-skin (1 tulang) dari WARM_GEO: varian program KULIT (SkinnedMesh — Venny & mayatnya). */
const WARM_SKIN_GEO = (() => {
  const g = WARM_GEO.clone(), n = g.attributes.position.count, w = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) w[i * 4] = 1;
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(n * 4), 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(w, 4));
  return g;
})();
/** Detik (jam resolusi dinamis) tanpa perubahan skala otomatis setelah konteks WebGL pulih: frame kompilasi ulang shader (terukur
 *  0.4–1.3 s) + jendela frame telat ±1 s keluar dulu (QA 2026-12-02, STB-08). */
const RESTORE_HOLD_S = 3;
const _warmP = new THREE.Vector3();

export class Engine {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly vmScene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly vmCamera: THREE.PerspectiveCamera;
  readonly preset: Preset;
  /** Fitur grafik preset ini (PBR, pantulan, bloom, SSAO, ...). */
  readonly gfx: GfxProfile;
  /** Pasca-proses (HIGH/ULTRA); null = render langsung dengan tone mapping. */
  readonly post: PostFX | null = null;
  readonly dynRes: DynamicResolution;
  /** Kehalusan frame (refresh layar, % tepat waktu) — diisi tiap frame dari interval requestAnimationFrame. */
  readonly pacing = new FramePacing();
  /** Waktu GPU per frame (query timer WebGL2) — aktif saat dibutuhkan. */
  readonly gpu: GpuTimer;
  /** Peta bayangan: isi map statis digambar sekali, tiap frame hanya benda bergerak (gambar identik). */
  readonly shadowCache: ShadowCache;
  /** Depth prepass geometri statis map: tiap piksel dunia dihitung shader sekali (gambar identik). */
  readonly prepass = new DepthPrepass();
  /** Culling per potongan segitiga mesh statis map (O-10; pembungkus renderBufferDirect, gambar identik). */
  readonly chunkCull: ChunkCull;
  showViewmodel = false;
  /** Matriks dunia scene & viewmodel dihitung SEKALI per frame, hanya rantai yang terlihat (core/SceneMatrices; gambar identik).
   *  false = setiap renderer.render menghitung ulang semua node seperti three.js asli (KHUSUS uji A/B). */
  matrixOnce = true;
  /** UJI A/B (O-09): true = clear kanvas sebelum render dunia selalu dijalankan seperti dulu (padahal three membersihkannya lagi). */
  testDoubleClear = false;
  /** Konteks WebGL hilang (GPU di-reset / driver / memori): render & warmup dilewati, simulasi tetap jalan. */
  contextLost = false;
  /** Dipanggil saat konteks hilang / pulih (Game: layar "Memulihkan grafis…", tangkap ulang peta lingkungan, kotak hitam). */
  onContextLost: (() => void) | null = null;
  onContextRestored: (() => void) | null = null;
  /** Generasi konteks WebGL (naik tiap konteks pulih). */
  ctxGen = 0;
  maxAnisotropy = 1;

  constructor(readonly canvas: HTMLCanvasElement, readonly presetName: PresetName) {
    this.preset = presetOf(presetName);
    this.gfx = gfxOf(presetName);
    // pasca-proses memakai target ber-MSAA sendiri → antialias kanvas tidak perlu
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: this.preset.antialias && !this.gfx.post, powerPreference: 'high-performance' });
    // tone mapping ala film (ACES) + eksposur: highlight lembut, bayangan kaya (semua preset)
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = XCFG.gfx.exposure;
    this.renderer.autoClear = false;
    this.renderer.info.autoReset = false;
    // urutan opaque = bawaan three, plus kunci material virtual untuk bagian karakter bermaterial bersama (core/renderSort)
    this.renderer.setOpaqueSort(opaqueSort);
    this.renderer.shadowMap.enabled = this.preset.shadowMap > 0;
    this.renderer.shadowMap.type = THREE.PCFShadowMap; // PCFSoftShadowMap deprecated sejak r186
    this.shadowCache = new ShadowCache(this.renderer);
    this.chunkCull = new ChunkCull(this.renderer);
    this.maxAnisotropy = Math.min(this.preset.anisotropy, this.renderer.capabilities.getMaxAnisotropy());
    this.gpu = new GpuTimer(this.renderer.getContext() as WebGL2RenderingContext);
    this.camera = new THREE.PerspectiveCamera(CFG.camera.baseFov, innerWidth / innerHeight, CFG.camera.near, CFG.camera.far);
    this.camera.rotation.order = 'YXZ';
    this.vmCamera = new THREE.PerspectiveCamera(CFG.camera.viewmodelFov, innerWidth / innerHeight, XCFG.viewmodel.near, XCFG.viewmodel.far);
    this.scene.background = new THREE.Color(0x2a1d14);
    this.dynRes = new DynamicResolution(this.renderer, this.preset, this.pacing, this.gpu);
    this.resize();
    if (this.gfx.post) this.post = new PostFX(this.renderer, this.scene, this.camera, this.vmScene, this.vmCamera,
      { samples: this.gfx.ssao && this.preset.antialias ? 4 : 0, fxaa: !this.gfx.ssao, bloom: this.gfx.bloom, ssao: this.gfx.ssao, prepass: this.prepass });
    addEventListener('resize', () => this.resize());
    // devicePixelRatio berubah tanpa resize (pindah monitor berskala lain): pixel ratio renderer & resolusi dinamis ikut (QA STB-06)
    this.dynRes.onDpr = () => this.resize();
    // Konteks pulih → dipulihkan DI TEMPAT (three.js membangun ulang state GL-nya sendiri di listener yang terpasang lebih dulu;
    // Game menangkap ulang peta lingkungan & mengompilasi ulang shader). Dulu → location.reload(): bila terjadi di HOST, room &
    // match ikut hilang dan semua teman terlempar (laporan pengguna 2026-11-25).
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.contextLost = true; this.onContextLost?.(); });
    canvas.addEventListener('webglcontextrestored', () => {
      this.contextLost = false;
      this.ctxGen++;   // semua program shader hilang bersama konteks lama → sidik pemanasan (warmSignature) berubah
      this.gpu.restore(this.renderer.getContext() as WebGL2RenderingContext);
      // three membuat WebGLShadowMap baru saat konteks pulih; slot cache lama dilupakan (objek GL-nya hilang bersama konteks lama)
      this.shadowCache.reinstall();
      // frame kompilasi ulang shader sesudah ini tersendat BUKAN karena resolusi → skala tidak diturunkan karenanya
      this.dynRes.markLoad(); this.dynRes.hold(RESTORE_HOLD_S);
      this.onContextRestored?.();
    });
  }

  resize() {
    const w = innerWidth, h = innerHeight;
    this.renderer.setSize(w, h, false);
    this.canvas.style.width = '100%';
    this.canvas.style.height = '100%';
    this.dynRes.apply();
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    this.vmCamera.aspect = w / h; this.vmCamera.updateProjectionMatrix();
  }

  /** Kompilasi shader SEMUA objek scene dunia & viewmodel — termasuk pool efek yang masih tersembunyi (granat, debris,
   *  jejak pisau, ...) — sebelum match. Tanpa ini program shader dibuat saat efek pertama kali muncul → satu frame macet
   *  ±40 ms (terukur: lemparan granat pertama). extra = material yang meshnya baru dibuat belakangan (balok tubuh mati).
   *  Panggil SETELAH lampu, kabut, dan peta lingkungan final (kunci program bergantung pada keadaan scene). */
  warmup(extra: Iterable<THREE.Material> = [], vmExtra: Iterable<THREE.Material> = []): boolean {
    if (this.contextLost) return false;
    const r = this.renderer, prev = r.getRenderTarget();
    // pasca-proses merender ke target HDR (tanpa tone mapping, ruang warna linear) → kompilasi untuk target yang sama
    if (this.post) r.setRenderTarget(this.post.composer.readBuffer);
    const mats = new Set(extra);
    const tmp = new THREE.Group();
    for (const m of mats) tmp.add(new THREE.Mesh(WARM_GEO, m));
    this.scene.add(tmp);
    r.compile(this.scene, this.camera);
    this.scene.remove(tmp);
    // viewmodel: + material yang meshnya belum ada di scene viewmodel (mis. skin senjata — satu program untuk semua skin)
    const vmTmp = new THREE.Group();
    for (const m of vmExtra) vmTmp.add(new THREE.Mesh(WARM_GEO, m));
    this.vmScene.add(vmTmp);
    r.compile(this.vmScene, this.vmCamera);
    this.vmScene.remove(vmTmp);
    r.setRenderTarget(prev);
    // gambar pemanasan (varian bayangan & gambar pertama) di awal frame render berikutnya — lihat warmDraw
    if (this.warmPending) for (const m of mats) this.warmPending.add(m); else this.warmPending = mats;
    return true;
  }

  /** Jalur optimasi grafis yang aktif di perangkat ini (diagnosa F3 & entri 'perf' kotak hitam): laporan teman langsung menunjukkan
   *  jalur mana yang lolos uji mandiri & apakah prepass sedang dimatikan untuk uji (O-01). Kosong = tidak ada (mis. LOW). */
  optState(): string {
    const o: string[] = [];
    if (this.prepass.count > 0) o.push(this.prepass.enabled ? 'prepass' : 'prepass MATI');
    if (this.shadowCache.slim) o.push('bayangan R8');
    const p = this.post;
    if (p?.merged) o.push('ekor gabungan');
    if (p?.chain.aoSlim) o.push('AO R16F');
    if (p?.chain.vmRect) o.push('viewmodel kotak');
    if (p?.chain.bloomMerge) o.push('bloom di Output');
    const cc = this.chunkCull;
    if (cc.count > 0) o.push(!cc.enabled ? 'culling potongan MATI' : cc.multi ? 'culling potongan' : 'culling awal/akhir');
    return o.join(', ');
  }

  /** Sidik pemanasan (core/warmKey, O-07): Game melewati warmup bila sidik sekarang sudah tercakup pemanasan terakhir. Argumen =
   *  argumen warmup. Dihitung SESUDAH warmup untuk disimpan (renderer.compile menaikkan versi material transparan dua sisi). */
  warmSignature(extra: Iterable<THREE.Material>, vmExtra: Iterable<THREE.Material>): WarmSig {
    return warmSig(this.renderer, this.ctxGen, !!this.post, [this.scene, this.camera, extra], [this.vmScene, this.vmCamera, vmExtra]);
  }

  /** Material pemanasan yang menunggu warmDraw (frame render berikutnya); null = tidak ada. */
  private warmPending: Set<THREE.Material> | null = null;
  /** Target 1×1 HDR (preset pasca-proses): format & kunci program = buffer composer, terpisah dari rantai pasca-proses. */
  private warmRT: THREE.WebGLRenderTarget | null = null;

  /** Lampu matahari berbayangan scene (null = preset/map tanpa bayangan). */
  private shadowSun(): THREE.DirectionalLight | null {
    let sun = null as THREE.DirectionalLight | null;
    this.scene.traverseVisible(o => {
      if (!sun && (o as THREE.DirectionalLight).isDirectionalLight && o.castShadow) sun = o as THREE.DirectionalLight;
    });
    return sun;
  }

  /**
   * Pemanasan dengan GAMBAR sungguhan, di awal frame render (sebelum gambar frame itu; QA 2026-12-02, STB-05):
   * - renderer.compile hanya membuat program pass utama. WebGLShadowMap baru membuat klon MeshDepthMaterial per material ber-map
   *   + alphaTest (karakter, serpihan) dan varian ber-skin (Venny & mayatnya) pada render bayangan pertama yang memuatnya → frame awal
   *   match & kematian Venny pertama macet 44–56 ms (HIGH/ULTRA).
   * - Program yang dikompilasi tetapi belum pernah DIGAMBAR (tubuh Venny pemain sendiri ada di layer 1, tak terlihat kamera FPS →
   *   program-nya baru dipakai mayatnya) → kompilasi tertunda driver (ANGLE/D3D11) membuat frame kematian ±33 ms walau thread utama
   *   menganggur.
   * Satu render scene INI (lampu, kabut, target sama → kunci program sama persis): benda contoh per material (balok; + kulit 1 tulang
   * untuk material ber-map + alphaTest & material setiap SkinnedMesh di scene) di tengah kamera bayangan (pass bayangan) dan tepat di
   * depan kamera pemanasan mungil jauh di atas map (pass utama — map & benda lain terpotong frustum), dibatasi 1 piksel. Preset
   * pasca-proses → target 1×1 sendiri; tanpa pasca-proses → kanvas, lalu frame ini membersihkan & menggambar ulang seluruh kanvas
   * (tanpa kedip: tidak pernah ditampilkan). Cache bayangan dimatikan selama render ini (jalur three asli, cache tidak menyimpan apa
   * pun) → render berikutnya menyalin ulang peta statis dari cache → gambar tetap identik.
   */
  private warmDraw(mats: Set<THREE.Material>) {
    const r = this.renderer, skins = new Set<THREE.Material>();
    this.scene.traverse(o => {
      const sk = o as THREE.SkinnedMesh;
      if (sk.isSkinnedMesh && !Array.isArray(sk.material)) skins.add(sk.material);
    });
    if (!mats.size && !skins.size) return;
    const sun = r.shadowMap.enabled ? this.shadowSun() : null;
    const S = new THREE.Group(), M = new THREE.Group(), skel: THREE.Skeleton[] = [], sphere = new THREE.Sphere(new THREE.Vector3(), 0.05);
    const add = (g: THREE.Group, m: THREE.Material, skinned: boolean, shadow: boolean) => {
      let o: THREE.Mesh;
      if (skinned) {
        const sk = new THREE.SkinnedMesh(WARM_SKIN_GEO, m), bone = new THREE.Bone(), s = new THREE.Skeleton([bone]);
        sk.add(bone); sk.bind(s); sk.boundingSphere = sphere; skel.push(s); o = sk;
      } else o = new THREE.Mesh(WARM_GEO, m);
      o.castShadow = shadow;
      g.add(o);
    };
    const cutout = (m: THREE.Material) => { const mm = m as THREE.MeshLambertMaterial; return mm.alphaTest > 0 && !!(mm.map || mm.alphaMap); };
    for (const m of mats) { add(M, m, false, false); if (sun) { add(S, m, false, true); if (cutout(m)) add(S, m, true, true); } }
    for (const m of skins) { add(M, m, true, false); if (sun) add(S, m, true, true); }
    const cam = new THREE.PerspectiveCamera(1, 1, 0.01, 0.02);
    if (sun) {
      sun.updateMatrixWorld(); sun.target.updateMatrixWorld();
      sun.shadow.updateMatrices(sun);
      _warmP.set(0, 0, 0).unproject(sun.shadow.camera);              // pusat kotak kamera bayangan ortografis (dunia)
      S.position.copy(_warmP);
    } else _warmP.set(0, 0, 0);
    cam.position.set(_warmP.x, _warmP.y + 1e5, _warmP.z);           // jauh dari map & benda bayangan; menghadap −Z
    M.position.set(_warmP.x, _warmP.y + 1e5, _warmP.z - 0.015);     // di dalam frustum mungil kamera pemanasan
    cam.updateMatrixWorld();
    const sc = this.shadowCache, cacheOn = sc.enabled, prev = r.getRenderTarget(), sm = r.shadowMap, smAuto = sm.autoUpdate;
    const scis = r.getScissorTest(), box = r.getScissor(new THREE.Vector4()), over = this.scene.overrideMaterial;
    sc.enabled = false;
    this.scene.add(S, M);
    try {
      if (this.post) r.setRenderTarget(this.warmRT ??= new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType }));
      else { r.setRenderTarget(null); r.setScissorTest(true); r.setScissor(0, 0, 1, 1); }
      r.render(this.scene, cam);
      if (this.post && this.gfx.ssao) {
        // ULTRA: pass normal GTAO menggambar scene dengan material override MeshNormalMaterial → varian ber-kulit (mayat Venny) juga
        // baru dikompilasi saat muncul pertama (terukur 33 + 56 ms). Program sama untuk material normal mana pun (tanpa kunci kustom).
        sm.autoUpdate = false;                                          // peta bayangan sudah digambar di render pertama
        // = GTAOPass.normalMaterial three: MeshNormalMaterial + NoBlending (blending ikut kunci program lewat 'opaque')
        this.scene.overrideMaterial = this.warmNormal ??= new THREE.MeshNormalMaterial({ blending: THREE.NoBlending });
        r.render(this.scene, cam);
      }
    } finally {
      this.scene.overrideMaterial = over; sm.autoUpdate = smAuto;
      this.scene.remove(S, M);
      sc.enabled = cacheOn;
      r.setRenderTarget(prev);
      r.setScissor(box); r.setScissorTest(scis);
      for (const s of skel) s.dispose();
    }
  }
  private warmNormal: THREE.MeshNormalMaterial | null = null;

  /** Uji sekali per perangkat (saat memuat map): ekor pasca-proses gabungan identik dengan pass terpisah? (PostFX.selfTest),
   *  target AO R16F identik dengan RGBA16F? (PostFX.aoSelfTest, ULTRA), resolve MSAA viewmodel berkotak identik dengan layar penuh?
   *  (PostFX.vmSelfTest, ULTRA) & komposit bloom di pass Output identik dengan blend aditif? (PostFX.bloomSelfTest, sesudah selfTest:
   *  ekor yang diuji = ekor yang dipakai) — tiap optimasi hanya dipakai bila identik di perangkat ini. */
  verifyPost() {
    if (this.contextLost || !this.post) return;
    if (this.post.mergedOk === null) this.post.selfTest(false);
    if (this.post.aoSlimOk === null) this.post.aoSelfTest();
    if (this.post.vmRectOk === null) this.post.vmSelfTest();
    if (this.post.bloomMergeOk === null) this.post.bloomSelfTest(false);
  }

  render() {
    if (this.contextLost) return;
    const r = this.renderer;
    if (this.warmPending) { const m = this.warmPending; this.warmPending = null; this.warmDraw(m); }   // sekali, sebelum gambar frame ini
    r.info.reset();
    this.shadowCache.beginFrame();
    this.prepass.sync();   // visibilitas proksi depth prepass dulu → matriksnya ikut dihitung di bawah
    // matriks dunia sekali per frame (rantai terlihat saja); render-render frame ini (pass scene, pass normal GTAO ULTRA, viewmodel)
    // tidak menghitungnya ulang. Tidak ada yang menggeser objek di antaranya (onBeforeRender yang memutar mesh — rotor Apex —
    // memperbarui matrixWorld-nya sendiri).
    const once = this.matrixOnce, S = this.scene, V = this.vmScene;
    if (once) { updateVisibleMatrices(S); updateVisibleMatrices(V); S.matrixWorldAutoUpdate = false; V.matrixWorldAutoUpdate = false; }
    this.gpu.begin();
    try {
      if (this.post) this.post.render(this.showViewmodel);
      else {
        // Latar scene berupa WARNA → three membersihkan target ini sendiri di dalam render (WebGLBackground: forceClear, mask
        // warna & kedalaman dipaksa aktif, sesudah pass bayangan yang menggambar ke target lain) → clear di sini dobel. Hanya
        // tanpa scissor (clear three = renderer.clear dengan scissor renderer) & tanpa XR (optimasi O-09, gambar identik).
        if (this.testDoubleClear || !(S.background as THREE.Color | null)?.isColor || r.getScissorTest() || r.xr.enabled) r.clear();
        r.render(S, this.camera);
        if (this.showViewmodel) { r.clearDepth(); r.render(V, this.vmCamera); }
      }
    } finally {
      if (once) { S.matrixWorldAutoUpdate = true; V.matrixWorldAutoUpdate = true; }
    }
    this.gpu.end();
  }
}
