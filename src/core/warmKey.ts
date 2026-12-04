// src/core/warmKey.ts — sidik keadaan pemanasan shader (optimasi O-07, 2026-12-04): Engine.warmup + warmDraw dilewati bila semua
// yang akan dipanaskan sudah dipanaskan dengan keadaan scene yang sama.
import type * as THREE from 'three';

/** Sidik pemanasan: `global` = keadaan yang memengaruhi SEMUA program (konteks, target, kabut, lingkungan, lampu);
 *  `items` = tiap pasangan (material + versinya, bendera objek) yang akan dikompilasi renderer.compile / dipakai warmDraw. */
export interface WarmSig { global: string; items: Set<string> }
/** Scene yang dipanaskan + kameranya (layer lampu) + material tambahan yang meshnya belum ada di scene. */
export type WarmScene = readonly [scene: THREE.Scene, camera: THREE.Camera, extra: Iterable<THREE.Material>];

type Renderable = THREE.Mesh & {
  isSkinnedMesh?: boolean; isInstancedMesh?: boolean; isBatchedMesh?: boolean; instanceColor?: unknown; morphTexture?: unknown;
  isPoints?: boolean; isLine?: boolean; isSprite?: boolean;
};

/** Bendera objek & geometri yang ikut menentukan program three SELAIN material (WebGLPrograms.getParameters r186: skinning,
 *  instancing + warna/morph instans, batching + warna, points/line/sprite, atribut normal/tangen/warna (3 vs 4 kanal)/uv/posisi,
 *  morph). tests/gfxOpt.test.ts menjaga daftar ini terhadap sumber three (upgrade yang menambah parameter objek → test gagal). */
export function objFlags(o: THREE.Object3D): number {
  const m = o as Renderable, g = m.geometry as THREE.BufferGeometry | undefined;
  let f = 0;
  if (m.isSkinnedMesh) f |= 1;
  if (m.isInstancedMesh) { f |= 2; if (m.instanceColor) f |= 4; if (m.morphTexture) f |= 8; }
  if (m.isBatchedMesh) { f |= 16; if ((m as { _colorsTexture?: unknown })._colorsTexture) f |= 1 << 17; }
  if (m.isPoints) f |= 32;
  if (m.isLine) f |= 64;
  if (m.isSprite) f |= 128;
  const a = g?.attributes, mo = g?.morphAttributes;
  if (a) {
    if (a.position) f |= 256;
    if (a.normal) f |= 512;
    if (a.tangent) f |= 1024;
    if (a.color) f |= a.color.itemSize === 4 ? 4096 : 2048;
    if (a.uv) f |= 8192;
  }
  if (mo) {
    if (mo.position) f |= 1 << 14;
    if (mo.normal) f |= 1 << 15;
    if (mo.color) f |= 1 << 16;
  }
  return f;
}

/** Nomor material three (Material.id ada di runtime, tidak dideklarasikan tipe @types/three). */
const mid = (m: THREE.Material) => (m as THREE.Material & { id: number }).id;

/** Objek yang dikompilasi renderer.compile (filter yang sama dengan three: Mesh / Points / Line / Sprite bermaterial). */
const renderable = (o: THREE.Object3D) => {
  const m = o as Renderable;
  return !!m.material && (m.isMesh || m.isPoints || m.isLine || m.isSprite);
};

function addScene(ws: WarmScene, p: string, glob: string[], items: Set<string>) {
  const [scene, cam, extra] = ws;
  const fog = scene.fog as (THREE.Fog | THREE.FogExp2) | null;
  glob.push(`${p}f${fog ? ((fog as THREE.FogExp2).isFogExp2 ? 'x' : 'l') : '-'}`, `${p}e${scene.environment?.uuid ?? '-'}`,
    `${p}o${scene.overrideMaterial ? mid(scene.overrideMaterial) : '-'}`);
  // lampu = cara renderer.compile mengumpulkannya (traverseVisible + layer kamera); id, jenis & bayangan (lebih ketat dari jumlah)
  scene.traverseVisible(o => {
    const l = o as THREE.Light;
    if (l.isLight && l.layers.test(cam.layers)) glob.push(`${p}l${l.id}.${l.type}.${l.castShadow ? 1 : 0}`);
  });
  scene.traverse(o => {
    if (!renderable(o)) return;
    const m = (o as THREE.Mesh).material, fl = objFlags(o);
    if (Array.isArray(m)) for (const x of m) items.add(`${p}${mid(x)}.${x.version}.${fl}`);
    else items.add(`${p}${mid(m)}.${m.version}.${fl}`);
  });
  for (const x of extra) items.add(`${p}x${mid(x)}.${x.version}`);
}

/** Sidik pemanasan untuk scene dunia & viewmodel. `ctxGen` = generasi konteks WebGL (naik tiap pulih: semua program hilang). */
export function warmSig(r: THREE.WebGLRenderer, ctxGen: number, post: boolean, world: WarmScene, vm: WarmScene): WarmSig {
  const items = new Set<string>();
  const glob = [`c${ctxGen}`, `p${post ? 1 : 0}`, `s${r.shadowMap.enabled ? r.shadowMap.type : -1}`, `t${r.toneMapping}`,
    `o${r.outputColorSpace}`, `k${r.localClippingEnabled ? 1 : 0}`];
  addScene(world, 'w', glob, items);
  addScene(vm, 'v', glob, items);
  return { global: glob.join('|'), items };
}

/** `cur` sudah tercakup pemanasan `done`: keadaan global sama & setiap item sekarang sudah dipanaskan (objek yang DIBUANG —
 *  mis. entitas sesudah match — tidak butuh pemanasan). */
export function warmCovered(cur: WarmSig, done: WarmSig | null): boolean {
  if (!done || cur.global !== done.global) return false;
  for (const k of cur.items) if (!done.items.has(k)) return false;
  return true;
}
