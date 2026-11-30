// src/world/maps/apex/build.ts — visual + collider + lampu + bake cahaya OUTDOOR SENJA Apex Skyport. Geometri dari visual/emit.ts ditulis
// dalam D2 lalu diputar sekali di akar Geo (rotY +90° → konvensi game), digabung per material (1 mesh per bucket = 1 draw call), lalu
// di-bake LightField mode luar ruang: AO + langit terbuka + pantul hangat dari permukaan yang kena matahari + LAMPU (hangar, bunker,
// menara, suar landasan). Langit senja 1 draw call (lautan awan & siluet kota), 48 gumpalan awan & 18 menara jauh (InstancedMesh),
// rotor VTOL & piringan radar ATC berputar (mesh terpisah tanpa bayangan + onBeforeRender → tidak ikut cache bayangan/depth prepass).
import * as THREE from 'three';
import type { Preset, PresetName } from '../../../config/gameConfig';
import { XCFG } from '../../../config/extraConfig';
import { gfxOf, isHigh } from '../../../config/presets';
import { LightField, bakedMaterial } from '../../LightBake';
import type { Box } from '../../MapData';
import { disposeTree, removeColliders } from '../shared';
import type { Atmosphere, BuiltMap } from '../types';
import { Geo } from '../steelyard/visual/geo';
import { makeSmoke, type SmokeSource } from '../arunika/visual/smoke';
import { AP_BOUNDS, AP_BOXES, AP_STAIRS, D2_ROT_Y, NACELLES, REACTORS, VTOL_NOSE, toGame } from './layout';
import { apexColliders } from './colliders';
import { AP_NO_BAKE, AP_NO_CAST, makeApexMaterials, type ApMat } from './visual/materials';
import { LAMPS, emitApex } from './visual/emit';
import { makeCloudPuffs, makeCloudSea, makeSunsetSky, makeTowers } from './visual/sky';

/** Kabut senja persik (= cakrawala langit → awan & menara jauh menyatu). Bloom HIGH+ ambang luar ruang (matahari & langit terang). */
export const AP_ATMOSPHERE: Atmosphere = { outdoor: true, fogColor: 0xdcb4a0, fogDensity: 0.0024, background: 0xdcb4a0,
  bloom: { threshold: 1.3, strength: 0.55 } };

/** Matahari senja TEPAT di sisi hangar (−X game, z = 0 → tidak ada tim yang menghadap matahari di sumbu serang Utara–Selatan), elevasi
 *  ±26°: bayangan panjang hangar & menara melintasi helipad; penembak di Menara ATC/Kantor Operasi menghadap silau matahari. */
const SUN_POS = new THREE.Vector3(-90, 44, 0);

/** Penghalang tambahan khusus bake (bentuk hull: pilar reaktor, hidung & nacelle VTOL) — koordinat game. */
function bakeOccluders(): Box[] {
  const out: Box[] = [];
  const bxD2 = (id: string, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => {
    const [a0, b0] = toGame(x0, z0), [a1, b1] = toGame(x1, z1);
    out.push({ id, cat: 'wall', style: 'hidden', min: [Math.min(a0, a1), y0, Math.min(b0, b1)], max: [Math.max(a0, a1), y1, Math.max(b0, b1)] });
  };
  for (const r of REACTORS) { const k = r.r * 0.92; bxD2(r.id, r.x - k, r.y0, r.z - k, r.x + k, r.y1, r.z + k); }
  for (const n of NACELLES) { const k = n.r * 0.9; bxD2(n.id, n.x - k, n.y0, n.z - k, n.x + k, n.y1, n.z + k); }
  const [s0, , s2] = VTOL_NOSE;
  bxD2('VT_NOSE', s2[0], s0[3], s0[1] + 1, s0[0], s0[4], s0[2] - 1);
  return out;
}

/** Kamera bayangan ortografis memeluk map dari Y −6 (lantai hangar) sampai `top` (fitShadow Steel Yard mulai dari Y 0). */
function fitShadowY(sun: THREE.DirectionalLight, bx: [number, number], bz: [number, number], yMin: number, top: number) {
  const m = new THREE.Matrix4().lookAt(sun.position, sun.target.position, new THREE.Vector3(0, 1, 0));
  const xa = new THREE.Vector3(), ya = new THREE.Vector3(), za = new THREE.Vector3();
  m.extractBasis(xa, ya, za);
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, d0 = Infinity, d1 = -Infinity;
  const v = new THREE.Vector3();
  for (const x of [bx[0] - 2, bx[1] + 2]) for (const z of [bz[0] - 2, bz[1] + 2]) for (const y of [yMin, top + 1]) {
    v.set(x, y, z).sub(sun.position);
    const lx = v.dot(xa), ly = v.dot(ya), dd = -v.dot(za);
    x0 = Math.min(x0, lx); x1 = Math.max(x1, lx); y0 = Math.min(y0, ly); y1 = Math.max(y1, ly); d0 = Math.min(d0, dd); d1 = Math.max(d1, dd);
  }
  const cam = sun.shadow.camera as THREE.OrthographicCamera;
  cam.left = x0 - 1; cam.right = x1 + 1; cam.bottom = y0 - 1; cam.top = y1 + 1;
  cam.near = Math.max(0.5, d0 - 30); cam.far = d1 + 5;
  cam.updateProjectionMatrix();
}

/** Mesh berputar terpisah (rotor VTOL 0.9 rad/s dokumen, piringan radar ATC) — tanpa bayangan; matriks diperbarui di onBeforeRender
 *  (sebelum modelViewMatrix dihitung → berlaku di frame yang sama). */
function spinner(geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, speed: number, t0: number): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = false; m.receiveShadow = false;
  m.matrixAutoUpdate = false;
  m.updateMatrix();
  m.onBeforeRender = () => {
    m.rotation.y = ((performance.now() - t0) * 0.001 * speed) % (Math.PI * 2);
    m.updateMatrix();
    if (m.parent) m.matrixWorld.multiplyMatrices(m.parent.matrixWorld, m.matrix); else m.matrixWorld.copy(m.matrix);
  };
  return m;
}
function rotorGeometry(r: number): THREE.BufferGeometry {
  const g = new Geo();
  g.color(0x2a2e33);
  for (let i = 0; i < 3; i++) {
    g.push(new THREE.Matrix4().makeRotationY((i / 3) * Math.PI * 2));
    g.box('m', 0.4, -0.05, -0.32, r, 0.05, 0.32);
    g.color(0xe5a823); g.box('m', r - 0.7, -0.055, -0.33, r, 0.055, 0.33); g.color(0x2a2e33);
    g.pop();
  }
  g.prismY('m', 0, 0, 0.55, -0.25, 0.25, 8, { bottom: true });
  return g.geometry('m')!;
}
function radarGeometry(): THREE.BufferGeometry {
  const g = new Geo();
  g.color(0xd8dce0);
  g.box('m', -3.2, 0, -0.12, 3.2, 1.1, 0.12);                 // antena batang radar
  g.color(0x3a4048); g.box('m', -0.3, -0.4, -0.3, 0.3, 0, 0.3);
  g.color(0xff3a2a); g.box('m', 2.9, 1.1, -0.1, 3.2, 1.3, 0.1);
  return g.geometry('m')!;
}

export function buildApex(scene: THREE.Scene, preset: Preset, presetName: PresetName, aniso: number): BuiltMap {
  const t0 = performance.now();
  const gfx = gfxOf(presetName), shadows = preset.shadowMap > 0;
  const group = new THREE.Group();
  group.name = 'ApexSkyport';
  const M = makeApexMaterials(gfx, aniso);
  const tMat = performance.now();

  const geo = new Geo();
  geo.pushAt(0, 0, 0, D2_ROT_Y);      // seluruh emit ditulis dalam D2
  emitApex(geo);
  geo.pop();
  const tGeo = performance.now();

  const sunTo = SUN_POS.clone().normalize(), sunDir = sunTo.clone().negate();
  let top = 10;
  for (const b of AP_BOXES) top = Math.max(top, b.max[1]);
  const light = new LightField({
    min: [AP_BOUNDS.x[0] - 5, -6.5, AP_BOUNDS.z[0] - 5], max: [AP_BOUNDS.x[1] + 5, top + 2, AP_BOUNDS.z[1] + 5],
    boxes: [...AP_BOXES, ...bakeOccluders()], stairs: AP_STAIRS,
    sunDir: [sunDir.x * 100, sunDir.y * 100, sunDir.z * 100],
    outdoor: { bounce: 0.34, openDist: 24, openElevDeg: 32, openMin: 0.36, lamps: LAMPS },
  });
  const bakedMats = new Map<THREE.Material, THREE.Material>();
  let tris = 0;
  const tStart = performance.now();
  for (const key of geo.keys() as ApMat[]) {
    const g = geo.geometry(key);
    if (!g) continue;
    const base = M.mat[key];
    let mat = base;
    if (!AP_NO_BAKE.has(key)) {
      light.bakeGeometry(g);
      let bm = bakedMats.get(base);
      if (!bm) { bm = bakedMaterial(base); bakedMats.set(base, bm); }
      mat = bm;
    }
    const mesh = new THREE.Mesh(g, mat);
    mesh.name = `AP_${key}`;
    mesh.castShadow = shadows && !AP_NO_CAST.has(key);
    mesh.receiveShadow = shadows && key !== 'glow' && key !== 'screen' && key !== 'reactor' && key !== 'sign' && key !== 'facade';
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    if (key === 'decalPad' || key === 'decalA' || key === 'decalB') mesh.renderOrder = 2;
    if (key === 'reactor') mesh.onBeforeRender = () => M.update((performance.now() - tStart) * 0.001);
    group.add(mesh);
    tris += g.index!.count / 3;
  }
  const tBake = performance.now();

  // langit, awan, menara jauh
  group.add(makeSunsetSky({ sunDir: sunTo }));
  group.add(makeCloudSea(), makeCloudPuffs(48), makeTowers(18));
  // rotor VTOL (0.9 rad/s, dokumen §6.1) & piringan radar ATC (0.6 rad/s)
  const spinMat = gfx.pbr ? new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.6 })
    : new THREE.MeshLambertMaterial({ vertexColors: true });
  const rotor = rotorGeometry(8.2), radar = radarGeometry(), tSpin = performance.now();
  for (const [i, n] of NACELLES.entries()) { const [x, z] = toGame(n.x, n.z); group.add(spinner(rotor, spinMat, x, n.y1 + 0.55, z, i ? -0.9 : 0.9, tSpin)); }
  { const [x, z] = toGame(-36, 46); group.add(spinner(radar, spinMat, x, 16.2, z, 0.6, tSpin)); }
  // uap tipis dari ventilasi reaktor (di atas atap hangar) & kabut tipis di kaki pangkalan (MEDIUM+)
  if (gfx.dust) {
    const smoke: SmokeSource[] = REACTORS.map((r) => { const [x, z] = toGame(r.x, r.z); return { x, y: r.y1 + 0.4, z, n: 18, rise: 4.5, spread: 1.0, size: 1.3, life: 4.5, color: 0xcff4ff, alpha: 0.2 }; });
    group.add(makeSmoke(smoke));
  }

  const L = XCFG.gfx.light;
  const sun = new THREE.DirectionalLight(0xffc48c, preset.sunIntensity * (gfx.pbr ? L.sunMul : 1) * 0.92);
  sun.position.copy(sunTo).multiplyScalar(170);
  sun.target.position.set(0, 0, 0);
  sun.castShadow = shadows;
  if (shadows) {
    sun.shadow.mapSize.set(preset.shadowMap, preset.shadowMap);
    fitShadowY(sun, AP_BOUNDS.x, AP_BOUNDS.z, -6, top);
    sun.shadow.bias = -0.0003; sun.shadow.normalBias = 0.035;
    if (isHigh(presetName)) sun.shadow.radius = 3;
  }
  // langit atas biru-senja & pantulan awan cokelat hangat dari bawah (dokumen §6.2: #87A8D0 / #4D3A2D)
  const hemi = new THREE.HemisphereLight(0x9fb4d8, 0x8a6a52, gfx.pbr ? 1.0 * L.hemi : 1.15);
  group.add(sun, sun.target, hemi);

  const cols = apexColliders();   // TERAKHIR: bila langkah lain gagal tidak ada collider yatim
  scene.add(group);
  console.log(`[apex] material ${(tMat - t0).toFixed(0)} ms, geo ${(tGeo - tMat).toFixed(0)} ms, bake ${(tBake - tGeo).toFixed(0)} ms ` +
    `(medan ${light.ms.toFixed(0)}), ${group.children.length} objek, ${tris} segitiga, ${LAMPS.length} lampu`);
  const extraMats = [...bakedMats.keys(), ...Object.values(M.mat), spinMat];
  return {
    group, sun, hemi, light, shelves: [], dust: null, shafts: null,
    triangles: tris, colliders: cols.length,
    dispose: () => {
      disposeTree(group, extraMats);
      for (const t of M.textures) t.dispose();
      removeColliders(cols);
    },
  };
}
