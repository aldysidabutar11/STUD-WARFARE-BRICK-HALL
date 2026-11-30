// src/world/maps/lonceng/build.ts — visual + collider + lampu + bake cahaya OUTDOOR MALAM Lembah Lonceng. Geometri dari visual/emit.ts
// (bangunan, kereta, hiasan) & visual/nature.ts (tanah, sungai beku, tebing, pinus, latar) dalam koordinat dunia, digabung per material
// (Geo → 1 mesh per bucket = 1 draw call), lalu di-bake LightField mode luar ruang: AO + langit terbuka (biru malam) + LAMPU (jendela,
// lentera, tiang lampu, pohon Natal, api unggun — kanal pantul hangat; bulan tidak memantul). Salju menempel = suntikan shader di
// material ber-bake. Langit malam 1 draw call (bintang, bulan, aurora, Alpen), salju turun + asap cerobong/lokomotif/api unggun.
import * as THREE from 'three';
import type { Preset, PresetName } from '../../../config/gameConfig';
import { XCFG } from '../../../config/extraConfig';
import { gfxOf, isHigh } from '../../../config/presets';
import { LightField, bakedMaterial } from '../../LightBake';
import type { Box } from '../../MapData';
import { disposeTree, removeColliders } from '../shared';
import type { Atmosphere, BuiltMap } from '../types';
import { Geo } from '../steelyard/visual/geo';
import { chainInject } from '../steelyard/visual/materials';
import { fitShadow } from '../steelyard/build';
import { makeSmoke, type SmokeSource } from '../arunika/visual/smoke';
import { CAROUSEL, LC_BOUNDS, LC_BOXES, LC_PINES, LC_STAIRS, TREE_C, TREE_TIERS, pineTiers } from './layout';
import { loncengColliders } from './colliders';
import { LC_NO_BAKE, LC_NO_CAST, LC_NO_SNOW, SNOW_INJ, makeLoncengMaterials, type LcMat } from './visual/materials';
import { LAMPS, emitArchitecture } from './visual/emit';
import { emitBackdrop, emitChimneys, emitCliffs, emitDecals, emitGround, emitPines, emitRiver, emitSigns, emitSnowbanks, emitSnowmen, emitTracks } from './visual/nature';
import { makeNightSky } from './visual/sky';
import { makeSnowfall, type SnowCover } from './visual/snow';
import { makeRng } from '../../../core/Rng';

/** Kabut malam biru kelabu (= cakrawala langit → latar jauh menyatu). Bloom HIGH+ ambang rendah: lampu, jendela, bintang berpendar. */
export const LC_ATMOSPHERE: Atmosphere = { outdoor: true, fogColor: 0x26324c, fogDensity: 0.0042, background: 0x26324c,
  bloom: { threshold: 0.9, strength: 0.62 } };

/** Warna lembah bersalju jauh di langit (sRGB). */
const FAR_GROUND = 0x7d8aa2;

/** Bulan purnama TEPAT di Timur (z = 0 → bayangan sejajar sumbu X: tidak ada tim yang menghadap cahaya di sumbu Utara–Selatan),
 *  elevasi ±40°. Sinar dingin kebiruan, jauh lebih redup dari matahari; lampu-lampu hangat memberi kontras. */
const MOON_POS = new THREE.Vector3(70, 59, 0);

/** Ruang beratap tanpa salju turun. */
const SNOW_COVERS: SnowCover[] = [
  { min: [-58.5, -1, -58.5], max: [-39.5, 13, -37.5] },     // katedral
  { min: [-36, -1, 62], max: [36, 7.2, 67.5] },             // kanopi peron
  { min: [-16, -1, 54], max: [-8, 7, 62] }, { min: [8, -1, 54], max: [16, 7, 62] },   // lorong tiket
  { min: [44, 2.4, 3.5], max: [52, 9, 16.5] },              // jembatan kayu beratap
  { min: [33, 1.4, -53], max: [51, 8.1, -39] },             // atap panggung B
  { min: [-20, -1, -50], max: [20, 6.6, -44] },             // Gang Roti Jahe + kanopi kios
  { min: [-48, -1, 66], max: [-40, 7, 70] }, { min: [40, -1, 66], max: [48, 7, 70] },   // lengkung gerbang samping stasiun
];

/** Balok tambahan khusus bake (penghalang cahaya dari bentuk hull: atap pelana, pohon Natal, pinus, atap kereta, kanopi komidi putar). */
function bakeOccluders(): Box[] {
  const bx = (id: string, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): Box =>
    ({ id, cat: 'wall', style: 'hidden', min: [x0, y0, z0], max: [x1, y1, z1] });
  const out: Box[] = [];
  const roofZ = (x0: number, x1: number, z0: number, z1: number, ye: number, yr: number) =>
    out.push(bx('rz1', x0 - 0.5, ye, z0, x1 + 0.5, ye + (yr - ye) * 0.5, z1), bx('rz2', x0 + (x1 - x0) * 0.25, ye + (yr - ye) * 0.5, z0, x1 - (x1 - x0) * 0.25, yr - 0.4, z1));
  for (const [x0, x1, z0, z1, ye, yr] of [[-38, -28, 40, 54, 7, 11.5], [-38, -28, 16, 34, 7, 11.5], [28, 38, 40, 54, 7, 11.5], [28, 38, 16, 34, 7, 11.5],
    [-38, -28, -8, 4, 8, 12], [-38, -28, -22, -8, 9.5, 13.5], [-38, -28, -36, -22, 7.5, 11.5], [28, 38, -10, 4, 9, 13], [28, 38, -22, -10, 7.5, 11.5],
    [28, 38, -36, -22, 8.5, 12.5], [-20, -5, -44, -30, 9, 13], [-20, -5, -64, -50, 9, 13], [5, 20, -44, -30, 9, 13], [5, 20, -64, -50, 9, 13],
    [-60, -38, -60, -36, 12, 20], [54, 60, -64, -50, 10, 13]] as const) roofZ(x0, x1, z0, z1, ye, yr);
  out.push(bx('st1', -40, 9, 53.5, 40, 11, 62.5), bx('st2', -40, 11, 56, 40, 12.6, 60));
  out.push(bx('bs1', 33, 8.6, -51, 51, 10, -41), bx('be1', 43.5, 9, 4, 52.5, 10.6, 16));
  for (const [x0, x1] of [[-55, -45], [-43.5, -23.5], [-22, -2], [-0.5, 19.5]] as const) out.push(bx('tr', x0, 6.2, 75.3, x1, 7.0, 79.7));
  out.push(bx('boil', 36, 2.5, 76, 47.4, 5.7, 79));
  for (const [y0, y1, r0, r1] of TREE_TIERS) { const r = (r0 + r1) * 0.5 * 0.75; out.push(bx('xt', TREE_C[0] - r, y0, TREE_C[1] - r, TREE_C[0] + r, y1, TREE_C[1] + r)); }
  for (const [, x, z, h] of LC_PINES) for (const [y0, y1, r0, r1] of pineTiers(h)) { const r = (r0 + r1) * 0.5 * 0.7; out.push(bx('pn', x - r, y0, z - r, x + r, y1, z + r)); }
  out.push(bx('car', CAROUSEL.x - CAROUSEL.r, 7.2, CAROUSEL.z - CAROUSEL.r, CAROUSEL.x + CAROUSEL.r, 8.6, CAROUSEL.z + CAROUSEL.r));
  return out;
}

export function buildLonceng(scene: THREE.Scene, preset: Preset, presetName: PresetName, aniso: number): BuiltMap {
  const t0 = performance.now();
  const gfx = gfxOf(presetName), shadows = preset.shadowMap > 0;
  const group = new THREE.Group();
  group.name = 'LembahLonceng';
  const M = makeLoncengMaterials(gfx, aniso);
  const tMat = performance.now();

  const geo = new Geo();
  const rng = makeRng(1224);
  emitGround(geo, LC_BOXES);
  emitRiver(geo, rng);
  emitArchitecture(geo, LC_BOXES);
  emitCliffs(geo, LC_BOXES);
  emitPines(geo);
  emitSnowbanks(geo);
  emitSnowmen(geo);
  emitTracks(geo);
  const chimneySmoke = emitChimneys(geo, LC_BOXES);
  emitSigns(geo, rng);
  emitDecals(geo);
  emitBackdrop(geo);
  const tGeo = performance.now();

  const moonTo = MOON_POS.clone().normalize(), moonDir = moonTo.clone().negate();
  let top = 10;
  for (const b of LC_BOXES) if (b.style !== 'hidden') top = Math.max(top, b.max[1]);
  const light = new LightField({
    min: [LC_BOUNDS.x[0] - 5, -4.5, LC_BOUNDS.z[0] - 5], max: [LC_BOUNDS.x[1] + 5, top + 2, LC_BOUNDS.z[1] + 5],
    boxes: [...LC_BOXES, ...bakeOccluders()], stairs: LC_STAIRS,
    sunDir: [moonDir.x * 100, moonDir.y * 100, moonDir.z * 100],
    outdoor: { bounce: 0, openDist: 24, openElevDeg: 34, openMin: 0.42, lamps: LAMPS },
  });
  const bakedMats = new Map<THREE.Material, THREE.Material>();
  let tris = 0;
  const tStart = performance.now();
  for (const key of geo.keys() as LcMat[]) {
    const g = geo.geometry(key);
    if (!g) continue;
    const base = M.mat[key];
    let mat = base;
    if (!LC_NO_BAKE.has(key)) {
      light.bakeGeometry(g);
      let bm = bakedMats.get(base);
      if (!bm) {
        bm = bakedMaterial(base);
        if (!LC_NO_SNOW.has(key)) chainInject(bm, SNOW_INJ, 'baked-v1');
        bakedMats.set(base, bm);
      }
      mat = bm;
    }
    const mesh = new THREE.Mesh(g, mat);
    mesh.name = `LC_${key}`;
    mesh.castShadow = shadows && !LC_NO_CAST.has(key);
    mesh.receiveShadow = shadows && key !== 'glow' && key !== 'twinkle' && key !== 'stained' && key !== 'sign';
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    if (key === 'decalA' || key === 'decalB') mesh.renderOrder = 2;
    if (key === 'twinkle') mesh.onBeforeRender = () => M.update((performance.now() - tStart) * 0.001);
    group.add(mesh);
    tris += g.index!.count / 3;
  }
  const tBake = performance.now();

  const sky = makeNightSky({ moonDir: moonTo, fogColor: LC_ATMOSPHERE.fogColor, fogDensity: LC_ATMOSPHERE.fogDensity, ground: FAR_GROUND });
  group.add(sky);
  // salju turun (semua preset; LOW lebih jarang) + asap cerobong, lokomotif & api unggun (MEDIUM+)
  group.add(makeSnowfall(gfx.dust ? 3400 : 1400, 0.09, 0.85, SNOW_COVERS));
  if (gfx.dust) {
    const smoke: SmokeSource[] = [
      ...chimneySmoke,
      { x: 45, y: 9.6, z: 77.5, n: 40, rise: 7, spread: 1.6, size: 1.6, life: 5, color: 0xd8dce4, alpha: 0.32 },
      { x: 56.5, y: 15.8, z: -57, n: 18, rise: 6, spread: 1.2, size: 1.2, life: 6.5, color: 0xc8ccd4, alpha: 0.22 },
      { x: 9, y: 11.3, z: -79.2, n: 16, rise: 5, spread: 1.0, size: 1.0, life: 6, color: 0xc8ccd4, alpha: 0.22 },
      { x: -5.5, y: 0.8, z: -75, n: 22, rise: 3.2, spread: 0.6, size: 0.6, life: 3.4, color: 0xffb070, alpha: 0.18 },
    ];
    group.add(makeSmoke(smoke));
  }

  const L = XCFG.gfx.light;
  const moon = new THREE.DirectionalLight(0xbcccf4, preset.sunIntensity * (gfx.pbr ? L.sunMul : 1) * 0.42);
  moon.position.copy(moonTo).multiplyScalar(160);
  moon.target.position.set(0, 0, 0);
  moon.castShadow = shadows;
  if (shadows) {
    moon.shadow.mapSize.set(preset.shadowMap, preset.shadowMap);
    fitShadow(moon, LC_BOUNDS.x, LC_BOUNDS.z, top);
    moon.shadow.bias = -0.0003; moon.shadow.normalBias = 0.035;
    if (isHigh(presetName)) moon.shadow.radius = 3;
  }
  // langit malam biru + pantul salju terang dari bawah
  const hemi = new THREE.HemisphereLight(0x5b6f9f, 0xc8d4e8, gfx.pbr ? 1.1 * L.hemi : 1.2);
  group.add(moon, moon.target, hemi);

  const cols = loncengColliders();   // TERAKHIR: bila langkah lain gagal tidak ada collider yatim
  scene.add(group);
  console.log(`[lonceng] material ${(tMat - t0).toFixed(0)} ms, geo ${(tGeo - tMat).toFixed(0)} ms, bake ${(tBake - tGeo).toFixed(0)} ms ` +
    `(medan ${light.ms.toFixed(0)}), ${group.children.length} objek, ${tris} segitiga, ${LAMPS.length} lampu`);
  const extraMats = [...bakedMats.keys(), ...Object.values(M.mat)];
  return {
    group, sun: moon, hemi, light, shelves: [], dust: null, shafts: null,
    triangles: tris, colliders: cols.length,
    dispose: () => {
      disposeTree(group, extraMats);
      for (const t of M.textures) t.dispose();
      removeColliders(cols);
    },
  };
}
