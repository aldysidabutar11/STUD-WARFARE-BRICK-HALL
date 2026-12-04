// src/core/ChunkCull.ts — culling per POTONGAN segitiga mesh statis map (O-10 + perluasan multi-rentang; gambar IDENTIK bit per bit).
// Mesh map = gabungan per material (satu draw berisi ribuan segitiga di seluruh map) → culling objek three (bola batas) hampir tidak
// pernah membuang apa pun, padahal rata-rata 54–62% segitiganya di luar layar (terukur o10_measure.js, 7 map × ±2000 sudut).
// Tiap segitiga yang dikirim tetap menjalankan shader verteks (prepass + pass warna + normal GTAO ULTRA) sebelum diklip GPU:
// terukur ±7 ns/segitiga di Iris Xe MEDIUM (sudut yang memotong 86% segitiga Lembah Lonceng: GPU 3.18 → 2.13 ms).
// Hasil (Iris Xe, rata 5 sudut kuantil): MEDIUM 7 map −0.03…−0.46 ms GPU (rata −0.16), HIGH −0.31…−0.45, ULTRA −0.36…−0.63 ms;
// CPU 19–54 µs per frame saat kamera bergerak (o10_perf.js, o10_cpu.js).
//
// Cara: saat map dimuat, tiap geometri statis yang didaftarkan (`attach`) dipecah menjadi potongan CHUNK_TRIS segitiga BERURUTAN
// menurut indeks asli + kotak batas lokal per potongan (& per SUPER potongan untuk uji hierarki). Pembungkus
// `renderer.renderBufferDirect` (satu-satunya jalan three menggambar objek: pass warna, proksi prepass, bayangan, normal GTAO,
// CubeCamera) menghitung 6 bidang frustum di RUANG LOKAL objek dari matriks yang dipakai GPU untuk draw itu (proyeksi kamera ×
// matrixWorldInverse kamera × matrixWorld objek), menandai potongan yang kotaknya SELURUHNYA di luar satu bidang (dengan marjin
// konservatif), lalu menggambar sisanya dalam URUTAN ASLI: rentang pertama lewat three (group = rentang), rentang berikutnya lewat
// WEBGL_multi_draw (sub-draw dijalankan berurutan) dengan program/VAO/uniform/keadaan yang masih terpasang. Celah kecil antar-rentang
// ikut digambar (maks maxRuns rentang per draw: celah terbesar yang dibuang). Tanpa ekstensi → 1 rentang (pangkas awalan/akhiran).
//
// Kenapa identik: segitiga yang dilewati semua titiknya di luar bidang yang sama dari volume klip → GPU membuangnya seluruhnya
// (tanpa fragmen). Segitiga lain dikirim apa adanya, urutan sama → setiap fragmen dan urutannya sama (kedalaman ≤, z-fighting,
// blending) → warna/kedalaman/bayangan identik. Marjin (MARGIN_ABS + MARGIN_REL·|d|, unit lokal) ≫ galat float32 GPU (±1e-3 u).
// Jalur biasa (tanpa culling) bila: bukan Mesh biasa, material jamak/wireframe/ShaderMaterial/displacementMap/hook render material,
// suntikan onBeforeCompile yang tidak terdaftar aman (VERTEX_SAFE_PARTS — mis. farDepth SkyMark mengubah z), drawRange/grup khusus,
// atribut posisi/indeks berubah sejak didaftarkan, kedalaman terbalik/logaritmik, XR, atau dimatikan (uji A/B).
import * as THREE from 'three';

/** Segitiga per potongan (urutan indeks asli). */
export const CHUNK_TRIS = 64;
const CHUNK_IDX = CHUNK_TRIS * 3;
/** Potongan per super-potongan (uji hierarki: di luar / di dalam seluruhnya → anak tidak diuji). */
export const SUPER = 16;
/** Geometri dengan kurang dari ini potongan tidak didaftarkan (untung kecil, biaya uji tetap). */
export const MIN_CHUNKS = 4;
/** Rentang maksimum per draw dengan WEBGL_multi_draw (terukur 7 map: 1 → 12–26%, 4 → 37–56%, ideal 54–62% segitiga terbuang). */
export const MAX_RUNS = 4;
/** Batas atas maxRuns (uji). */
export const MAX_RUNS_CAP = 8;
/** Marjin konservatif bidang frustum (unit lokal; 1 u = 1 stud): kotak di luar hanya bila jaraknya < −(ABS + REL·|d|). */
export const MARGIN_ABS = 0.05, MARGIN_REL = 1e-4;

/** Bagian kunci program (customProgramCacheKey, dipisah '|') dari suntikan onBeforeCompile yang TIDAK menggeser verteks: hanya
 *  menambah varying/uniform (bake, salju Lonceng, kelap-kelip, uber Steel Yard, reaktor Apex, proksi prepass, skin senjata).
 *  Dijaga tests/chunkCull.test.ts (sumber tiap suntikan tidak menulis gl_Position/transformed/mvPosition). Suntikan baru yang
 *  menggeser verteks (angin, gelombang, farDepth…) JANGAN didaftarkan → otomatis jalur biasa. */
export const VERTEX_SAFE_PARTS: ReadonlySet<string> = new Set(['baked-v1', 'zpre1', 'lcsnow1', 'lc-twinkle1', 'sy-uber2', 'ap-reactor1', 'wskin1']);

const MAT_OBR_BASE = THREE.Material.prototype.onBeforeRender, MAT_OBC_BASE = THREE.Material.prototype.onBeforeCompile;
const OBR_BASE = THREE.Object3D.prototype.onBeforeRender;
/** Kunci program bawaan material tanpa suntikan (customProgramCacheKey bawaan = sumber onBeforeCompile) — juga bagian pertama kunci
 *  material polos yang dibungkus proksi prepass ('<bawaan>|zpre1'). */
const OBC_BASE_KEY = MAT_OBC_BASE.toString();

type Mat = THREE.Material & { isShaderMaterial?: boolean; displacementMap?: THREE.Texture | null; wireframe?: boolean };
/** Material yang posisi verteksnya = atribut posisi × matriks standar three (tanpa shader verteks sendiri / pergeseran). */
export function vertexSafe(m: THREE.Material): boolean {
  const x = m as Mat;
  if (x.isShaderMaterial || x.displacementMap || x.wireframe || m.onBeforeRender !== MAT_OBR_BASE) return false;
  if (m.onBeforeCompile === MAT_OBC_BASE) return true;
  const parts = m.customProgramCacheKey().split('|');
  for (const p of parts) if (p !== OBC_BASE_KEY && !VERTEX_SAFE_PARTS.has(p)) return false;
  return true;
}

/** Data potongan satu geometri. */
export interface ChunkEntry {
  g: THREE.BufferGeometry; pos: THREE.BufferAttribute; pver: number; idx: THREE.BufferAttribute; iver: number;
  /** Jumlah indeks (kelipatan 3), potongan, super-potongan. */
  n: number; k: number; ns: number;
  /** Kotak lokal per potongan / super-potongan: [minX, minY, minZ, maxX, maxY, maxZ] × jumlah (tak hingga = selalu terlihat). */
  box: Float32Array; sbox: Float32Array;
  /** Tipe indeks GL & byte per indeks. */
  type: number; bpe: number;
  /** Cache kamera: matriks proyeksi × view × model terakhir (hasil di bawah berlaku untuknya), maxRuns & marjinnya. */
  key: Float64Array; has: boolean; kr: number; km: number;
  /** Hasil: jumlah rentang, awal (indeks) & jumlah indeks per rentang; offset byte & jumlah sub-draw multi-draw (rentang 1..). */
  runs: number; rs: Int32Array; rc: Int32Array; mo: Int32Array; mc: Int32Array; sent: number;
  /** Kerja: terlihat per potongan, awal/akhir run potongan. */
  vis: Uint8Array; ra: Int32Array; rb: Int32Array;
}

/** Kotak batas lokal per potongan CHUNK_TRIS segitiga berurutan; null bila geometri tidak memenuhi syarat. */
export function buildChunks(g: THREE.BufferGeometry): ChunkEntry | null {
  const idx = g.index, pos = g.getAttribute('position') as THREE.BufferAttribute | THREE.InterleavedBufferAttribute | undefined;
  if (!idx || !pos || (pos as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute) return null;
  const P = pos as THREE.BufferAttribute;
  if (P.itemSize !== 3 || P.normalized || !(P.array instanceof Float32Array)) return null;
  const ia = idx.array;
  const u32 = ia instanceof Uint32Array, u16 = ia instanceof Uint16Array;
  if (!u32 && !u16) return null;
  if (g.morphAttributes.position || g.morphAttributes.normal || (g as THREE.InstancedBufferGeometry).isInstancedBufferGeometry) return null;
  const n = idx.count - (idx.count % 3), k = Math.ceil(n / CHUNK_IDX);
  if (k < MIN_CHUNKS) return null;
  const a = P.array, vc = P.count, ns = Math.ceil(k / SUPER);
  const box = new Float32Array(k * 6), sbox = new Float32Array(ns * 6);
  for (let s = 0; s < ns; s++) sbox.set([Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity], s * 6);
  for (let c = 0; c < k; c++) {
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity, bad = false;
    for (let j = c * CHUNK_IDX, e = Math.min(n, (c + 1) * CHUNK_IDX); j < e; j++) {
      const v = ia[j];
      if (v >= vc) { bad = true; break; }   // indeks di luar atribut: biarkan GPU/three yang memutuskan
      const x = a[v * 3], y = a[v * 3 + 1], z = a[v * 3 + 2];
      if (!(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z))) { bad = true; break; }
      if (x < x0) x0 = x; if (y < y0) y0 = y; if (z < z0) z0 = z;
      if (x > x1) x1 = x; if (y > y1) y1 = y; if (z > z1) z1 = z;
    }
    if (bad) { x0 = y0 = z0 = -Infinity; x1 = y1 = z1 = Infinity; }
    const o = c * 6, so = Math.floor(c / SUPER) * 6;
    box[o] = x0; box[o + 1] = y0; box[o + 2] = z0; box[o + 3] = x1; box[o + 4] = y1; box[o + 5] = z1;
    if (x0 < sbox[so]) sbox[so] = x0; if (y0 < sbox[so + 1]) sbox[so + 1] = y0; if (z0 < sbox[so + 2]) sbox[so + 2] = z0;
    if (x1 > sbox[so + 3]) sbox[so + 3] = x1; if (y1 > sbox[so + 4]) sbox[so + 4] = y1; if (z1 > sbox[so + 5]) sbox[so + 5] = z1;
  }
  return {
    g, pos: P, pver: P.version, idx, iver: idx.version, n, k, ns, box, sbox,
    type: u32 ? 0x1405 /* UNSIGNED_INT */ : 0x1403 /* UNSIGNED_SHORT */, bpe: u32 ? 4 : 2,
    key: new Float64Array(16), has: false, kr: 0, km: 0,
    runs: 0, rs: new Int32Array(MAX_RUNS_CAP), rc: new Int32Array(MAX_RUNS_CAP), mo: new Int32Array(MAX_RUNS_CAP), mc: new Int32Array(MAX_RUNS_CAP), sent: 0,
    vis: new Uint8Array(k), ra: new Int32Array(k), rb: new Int32Array(k),
  };
}

// bidang frustum lokal (a, b, c, d ternormalisasi) & marjin per bidang — dipakai ulang (tanpa alokasi)
const PL = new Float64Array(24), MG = new Float64Array(6);

/** 6 bidang volume klip WebGL (−w ≤ x, y, z ≤ w) dari matriks m (kolom-mayor, proyeksi × view × model) di ruang lokal model.
 *  false = bidang tidak sah (matriks rusak) → jangan meng-cull. */
export function frustumPlanes(me: ArrayLike<number>, marginAbs: number, out = PL, mg = MG): boolean {
  for (let i = 0; i < 6; i++) {
    const r = i >> 1, s = (i & 1) ? 1 : -1;   // 0: w − x, 1: w + x, 2: w − y, 3: w + y, 4: w − z (jauh), 5: w + z (dekat)
    const a = me[3] + s * me[r], b = me[7] + s * me[4 + r], c = me[11] + s * me[8 + r], d = me[15] + s * me[12 + r];
    const l = Math.hypot(a, b, c);
    if (!(l > 0) || !Number.isFinite(l) || !Number.isFinite(d)) return false;
    out[i * 4] = a / l; out[i * 4 + 1] = b / l; out[i * 4 + 2] = c / l; out[i * 4 + 3] = d / l;
    mg[i] = marginAbs + MARGIN_REL * Math.abs(d / l);
  }
  return true;
}

/** Klasifikasi kotak (offset o di b) terhadap bidang: 0 = seluruhnya di luar satu bidang (lewat marjin), 1 = seluruhnya di dalam
 *  semua bidang (lewat marjin), 2 = sebagian. Kotak tak hingga / NaN → 2 (perbandingan NaN selalu false → tidak pernah "di luar"). */
export function classifyBox(b: ArrayLike<number>, o: number, pl: ArrayLike<number> = PL, mg: ArrayLike<number> = MG): 0 | 1 | 2 {
  let inside = true;
  for (let i = 0; i < 6; i++) {
    const a = pl[i * 4], bb = pl[i * 4 + 1], c = pl[i * 4 + 2], d = pl[i * 4 + 3];
    // titik kotak paling jauh searah normal (p) & paling jauh berlawanan (n)
    const pd = a * (a > 0 ? b[o + 3] : b[o]) + bb * (bb > 0 ? b[o + 4] : b[o + 1]) + c * (c > 0 ? b[o + 5] : b[o + 2]) + d;
    if (pd < -mg[i]) return 0;
    if (inside) {
      const nd = a * (a > 0 ? b[o] : b[o + 3]) + bb * (bb > 0 ? b[o + 1] : b[o + 4]) + c * (c > 0 ? b[o + 2] : b[o + 5]) + d;
      if (!(nd >= mg[i])) inside = false;
    }
  }
  return inside ? 1 : 2;
}

/** Potongan terlihat → rentang indeks (≤ maxRuns; celah terkecil digabung) ke e.rs / e.rc / e.mo / e.mc. Tanpa alokasi. */
export function computeRuns(e: ChunkEntry, me: ArrayLike<number>, maxRuns: number, marginAbs: number) {
  const k = e.k, vis = e.vis;
  if (!frustumPlanes(me, marginAbs)) vis.fill(1);
  else {
    const sb = e.sbox, b = e.box;
    for (let s = 0; s < e.ns; s++) {
      const i0 = s * SUPER, i1 = Math.min(k, i0 + SUPER), c = classifyBox(sb, s * 6);
      if (c === 0) vis.fill(0, i0, i1);
      else if (c === 1) vis.fill(1, i0, i1);
      else for (let i = i0; i < i1; i++) vis[i] = classifyBox(b, i * 6) === 0 ? 0 : 1;
    }
  }
  // run potongan terlihat berurutan
  const ra = e.ra, rb = e.rb;
  let R = 0;
  for (let i = 0; i < k; i++) {
    if (!vis[i]) continue;
    if (R > 0 && rb[R - 1] === i) rb[R - 1] = i + 1; else { ra[R] = i; rb[R] = i + 1; R++; }
  }
  e.runs = 0; e.sent = 0;
  if (R === 0) return;
  const cap = Math.max(1, Math.min(MAX_RUNS_CAP, maxRuns | 0));
  // pilih (cap − 1) celah terbesar (seri → celah lebih awal) sebagai pemisah; celah lain ikut digambar
  const keep = _keep; let nk = 0;
  if (R > cap) {
    if (cap > 1) for (let j = 0; j < R - 1; j++) {
      const gj = ra[j + 1] - rb[j];
      if (nk < cap - 1) { keep[nk++] = j; }
      else {
        let w = 0;   // celah terkecil di antara yang dipilih (seri → yang paling akhir dibuang dulu)
        for (let t = 1; t < nk; t++) { const gt = ra[keep[t] + 1] - rb[keep[t]], gw = ra[keep[w] + 1] - rb[keep[w]]; if (gt < gw || (gt === gw && keep[t] > keep[w])) w = t; }
        if (gj > ra[keep[w] + 1] - rb[keep[w]]) keep[w] = j;
      }
    }
    // urutkan pemisah naik (nk ≤ 7: sisipan)
    for (let t = 1; t < nk; t++) { const v = keep[t]; let u = t - 1; while (u >= 0 && keep[u] > v) { keep[u + 1] = keep[u]; u--; } keep[u + 1] = v; }
  } else { for (let j = 0; j < R - 1; j++) keep[nk++] = j; }
  // rentang: [awal run pertama .. akhir run sebelum pemisah], … , [.. akhir run terakhir] (indeks; potongan terakhir bisa < CHUNK_IDX)
  const n = e.n;
  let start = ra[0], out = 0;
  for (let t = 0; t <= nk; t++) {
    const end = t < nk ? rb[keep[t]] : rb[R - 1];
    const a = start * CHUNK_IDX, z = Math.min(n, end * CHUNK_IDX);
    e.rs[out] = a; e.rc[out] = z - a; e.sent += z - a; out++;
    if (t < nk) start = ra[keep[t] + 1];
  }
  e.runs = out;
  for (let i = 1; i < out; i++) { e.mo[i - 1] = e.rs[i] * e.bpe; e.mc[i - 1] = e.rc[i]; }
}
const _keep = new Int32Array(MAX_RUNS_CAP);

/** renderBufferDirect three (tipe @types menulis group wajib, padahal three memanggilnya dengan null untuk draw tanpa grup). */
type DrawFn = (camera: THREE.Camera, scene: THREE.Scene | null, geometry: THREE.BufferGeometry, material: THREE.Material,
  object: THREE.Object3D, group: THREE.GeometryGroup | null) => void;
type MultiDraw = { multiDrawElementsWEBGL(mode: number, counts: Int32Array, co: number, type: number, offsets: Int32Array, oo: number, n: number): void };

const _pvm = new THREE.Matrix4();
const _grp: THREE.GeometryGroup = { start: 0, count: 0, materialIndex: 0 };

export class ChunkCull {
  private readonly entries = new WeakMap<THREE.BufferGeometry, ChunkEntry>();
  private list: ChunkEntry[] = [];
  private readonly matOk = new WeakMap<THREE.Material, { v: number; ok: boolean }>();
  private readonly orig: DrawFn;
  private md: { exts: unknown; ext: MultiDraw | null } = { exts: null, ext: null };
  /** Saklar (uji A/B; panel debug / `?cull=0` lewat DEBUG). */
  enabled = true;
  /** Rentang maks per draw dengan multi-draw (uji: 1..MAX_RUNS_CAP). */
  maxRuns = MAX_RUNS;
  /** Marjin absolut bidang (uji kontrol negatif: negatif = memotong segitiga terlihat di tepi layar). */
  marginAbs = MARGIN_ABS;
  /** Statistik sejak resetStats(): indeks terdaftar yang diminta digambar vs yang benar-benar dikirim. */
  idxAsked = 0; idxSent = 0;

  constructor(private readonly r: THREE.WebGLRenderer) {
    this.orig = r.renderBufferDirect as unknown as DrawFn;
    const wrap: DrawFn = (camera, scene, geometry, material, object, group) => this.draw(camera, scene, geometry, material, object, group);
    r.renderBufferDirect = wrap as unknown as THREE.WebGLRenderer['renderBufferDirect'];
  }

  /** Daftarkan geometri mesh statis di bawah root (map selesai dibangun; dibangun ulang tiap panggilan). Geometri yang sama
   *  dipakai proksi prepass → ikut. Benar untuk objek mana pun yang memakai geometri itu: culling dihitung per draw dari matriks
   *  objek & kamera draw tersebut, dengan syarat posisi/indeks tidak berubah (versi dicek) & material aman verteks. */
  attach(root: THREE.Object3D) {
    this.detach();
    const seen = new Set<THREE.BufferGeometry>();
    root.traverse(o => {
      const m = o as THREE.Mesh & { isSkinnedMesh?: boolean; isInstancedMesh?: boolean; isBatchedMesh?: boolean };
      if (!m.isMesh || m.isSkinnedMesh || m.isInstancedMesh || m.isBatchedMesh || seen.has(m.geometry)) return;
      seen.add(m.geometry);
      const e = buildChunks(m.geometry);
      if (e) { this.entries.set(m.geometry, e); this.list.push(e); }
    });
  }

  /** Lepas pendaftaran (map dibongkar): geometri yang terdaftar kembali ke jalur biasa. */
  detach() {
    for (const e of this.list) this.entries.delete(e.g);
    this.list = [];
  }

  /** Jumlah geometri terdaftar. */
  get count() { return this.list.length; }
  /** Aktif (ada geometri terdaftar & tidak dimatikan). */
  get active() { return this.enabled && this.list.length > 0; }
  /** Multi-draw tersedia di konteks sekarang (tanpa = pangkas awalan/akhiran saja). */
  get multi() { return this.multiExt() !== null; }

  resetStats() { this.idxAsked = 0; this.idxSent = 0; }

  private multiExt(): MultiDraw | null {
    const x = this.r.extensions;
    if (this.md.exts !== x) {   // konteks baru (pulih) → ekstensi diambil ulang; has() tidak memunculkan peringatan
      this.md = { exts: x, ext: x.has('WEBGL_multi_draw') ? x.get('WEBGL_multi_draw') as MultiDraw : null };
    }
    return this.md.ext;
  }

  private safe(m: THREE.Material): boolean {
    const c = this.matOk.get(m);
    if (c && c.v === m.version) return c.ok;
    const ok = vertexSafe(m);
    this.matOk.set(m, { v: m.version, ok });
    return ok;
  }

  private draw(camera: THREE.Camera, scene: THREE.Scene | null, geometry: THREE.BufferGeometry, material: THREE.Material, object: THREE.Object3D,
    group: THREE.GeometryGroup | null) {
    const e = this.enabled && group === null ? this.entries.get(geometry) : undefined;
    if (e === undefined) return this.orig.call(this.r, camera, scene, geometry, material, object, group);
    const o = object as THREE.Mesh & { isSkinnedMesh?: boolean; isInstancedMesh?: boolean; isBatchedMesh?: boolean };
    const caps = this.r.capabilities as THREE.WebGLCapabilities & { reversedDepthBuffer?: boolean };
    const dr = geometry.drawRange;
    if (!o.isMesh || o.isSkinnedMesh || o.isInstancedMesh || o.isBatchedMesh || o.onBeforeRender !== OBR_BASE
      || dr.start !== 0 || dr.count !== Infinity || geometry.index !== e.idx || e.idx.version !== e.iver
      || geometry.getAttribute('position') !== e.pos || e.pos.version !== e.pver
      || caps.reversedDepthBuffer || caps.logarithmicDepthBuffer || this.r.xr.isPresenting || !this.safe(material)) {
      return this.orig.call(this.r, camera, scene, geometry, material, object, group);
    }
    const ext = this.multiExt(), kr = ext ? this.maxRuns : 1;
    const me = _pvm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(object.matrixWorld).elements;
    const key = e.key;
    const ma = this.marginAbs;
    let same = e.has && e.kr === kr && e.km === ma;
    for (let i = 0; same && i < 16; i++) if (key[i] !== me[i]) same = false;
    if (!same) {
      for (let i = 0; i < 16; i++) key[i] = me[i];
      e.has = true; e.kr = kr; e.km = ma;
      computeRuns(e, me, kr, ma);
    }
    this.idxAsked += e.n; this.idxSent += e.sent;
    if (e.runs === 0) return;   // seluruhnya di luar layar: sama dengan objek yang di-cull three
    _grp.start = e.rs[0]; _grp.count = e.rc[0];
    this.orig.call(this.r, camera, scene, geometry, material, object, _grp);
    if (e.runs > 1 && ext) {
      // keadaan draw barusan (program, VAO + buffer indeks, uniform, tekstur, keadaan material) masih terpasang
      ext.multiDrawElementsWEBGL(0x0004 /* TRIANGLES */, e.mc, 0, e.type, e.mo, 0, e.runs - 1);
      let c = 0;
      for (let i = 1; i < e.runs; i++) c += e.rc[i];
      this.r.info.update(c, 0x0004, 1);
    }
  }
}
