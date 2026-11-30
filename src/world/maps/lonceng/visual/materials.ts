// src/world/maps/lonceng/visual/materials.ts — set material Lembah Lonceng per preset. MEDIUM+: PBR (MeshStandard) + normal map
// prosedural + pantulan lingkungan; LOW: Lambert. Satu material = satu bucket geometri (Geo) = satu draw call; warna verteks membedakan
// benda dalam satu bucket. UV bucket = koordinat dunia (u) → repeat = 1 / rentang tekstur.
//  • SALJU MENEMPEL (SNOW_INJ, disuntikkan ke material ber-bake di build.ts): muka yang menghadap ke atas (normal dunia — mesh map
//    bertransform identitas) memutih dengan tepi berderau → atap, lis, puncak peti, rok daun pinus, kereta, pagar otomatis bersalju.
//  • LAMPU KELAP-KELIP ('twinkle'): MeshBasic, fase per bola lampu dari uv.x, kecerahan berdenyut dari uTime (update(t) per frame).
import * as THREE from 'three';
import type { GfxProfile } from '../../../../config/presets';
import { cachedTex, type Inject } from '../../steelyard/visual/materials';
import { woodTex } from '../../steelyard/visual/textures';
import { fabricTex, plasterTex, type MapPair } from '../../boston/visual/textures';
import { siteDecalTex } from '../../meridian/visual';
import { brickTex } from '../../arunika/visual/textures';
import * as TX from './textures';

export type LcMat = 'snow' | 'cobble' | 'stone' | 'rock' | 'plaster' | 'timber' | 'wood' | 'roof' | 'brick' | 'log' | 'metal' | 'brass'
  | 'paint' | 'ice' | 'pine' | 'gift' | 'fabric' | 'glow' | 'twinkle' | 'stained' | 'sign' | 'decalA' | 'decalB' | 'bgSnow' | 'bgPine';

export interface LcMaterials {
  mat: Record<LcMat, THREE.Material>;
  textures: THREE.Texture[];
  /** Waktu (detik) untuk lampu kelap-kelip. */
  update(t: number): void;
}

/** Bucket tanpa bake (emisif / decal / papan) & yang tidak melempar bayangan. */
export const LC_NO_BAKE = new Set<LcMat>(['glow', 'twinkle', 'stained', 'sign', 'decalA', 'decalB', 'bgSnow', 'bgPine']);
export const LC_NO_CAST = new Set<LcMat>(['glow', 'twinkle', 'stained', 'sign', 'decalA', 'decalB', 'snow', 'cobble', 'ice', 'bgSnow', 'bgPine']);
/** Bucket yang TIDAK mendapat salju menempel (sudah salju/es, atau emisif). */
export const LC_NO_SNOW = new Set<LcMat>(['snow', 'ice', 'glow', 'twinkle', 'stained', 'sign', 'decalA', 'decalB', 'cobble', 'pine', 'bgSnow', 'bgPine']);

/** Suntikan salju menempel: warna → putih salju di muka atas (ambang berderau), kekasaran → 0.88 di bawah salju. */
export const SNOW_INJ: Inject = {
  key: 'lcsnow1',
  uniforms: { uSnowCol: { value: new THREE.Color(0xeef3fa).convertSRGBToLinear() } },
  fn(sh) {
    Object.assign(sh.uniforms, SNOW_INJ.uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSnN;\nvarying vec3 vSnP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvSnN = normal;\n\tvSnP = position;');
    const pre = `varying vec3 vSnN;\nvarying vec3 vSnP;\nuniform vec3 uSnowCol;
float lcH( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
float lcN( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( lcH( i ), lcH( i + vec2( 1.0, 0.0 ) ), f.x ), mix( lcH( i + vec2( 0.0, 1.0 ) ), lcH( i + vec2( 1.0, 1.0 ) ), f.x ), f.y ); }
float lcSnow;`;
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\n${pre}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
	{
		float nz = lcN( vSnP.xz * 1.7 + vSnP.y * 0.9 ) * 0.6 + lcN( vSnP.xz * 6.0 ) * 0.4;
		lcSnow = smoothstep( 0.38, 0.62, normalize( vSnN ).y + ( nz - 0.5 ) * 0.42 );
		diffuseColor.rgb = mix( diffuseColor.rgb, uSnowCol, lcSnow );
	}`);
    if (sh.fragmentShader.includes('#include <roughnessmap_fragment>'))
      sh.fragmentShader = sh.fragmentShader.replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n\troughnessFactor = mix( roughnessFactor, 0.88, lcSnow );');
  },
};

export function makeLoncengMaterials(gfx: GfxProfile, aniso: number): LcMaterials {
  const pbr = gfx.pbr, nm = gfx.normalMaps;
  const textures: THREE.Texture[] = [];
  const keep = <T extends THREE.Texture | MapPair>(v: T): T => {
    if (v instanceof THREE.Texture) textures.push(v); else textures.push(v.map, v.normal);
    return v;
  };
  const rep = (t: THREE.Texture, span: number, spanV = span) => { const c = t.clone(); c.repeat.set(1 / span, 1 / spanV); textures.push(c); return c; };
  const snow = keep(cachedTex('lc_snow', aniso, () => TX.snowTex(aniso)));
  const cobble = keep(cachedTex('lc_cobble', aniso, () => TX.cobbleTex(aniso)));
  const granite = keep(cachedTex('lc_granite', aniso, () => TX.graniteTex(aniso)));
  const shingle = keep(cachedTex('lc_shingle', aniso, () => TX.shingleTex(aniso)));
  const logT = keep(cachedTex('lc_log', aniso, () => TX.logTex(aniso)));
  const ice = keep(cachedTex('lc_ice', aniso, () => TX.iceTex(aniso)));
  const needle = keep(cachedTex('lc_needle', aniso, () => TX.needleTex(aniso)));
  const gift = keep(cachedTex('lc_gift', aniso, () => TX.giftTex(aniso)));
  const stained = keep(cachedTex('lc_stained', 1, () => TX.stainedTex()));
  const sign = keep(cachedTex('lc_sign', 1, () => TX.signTex()));
  const brick = keep(cachedTex('ar_brick', aniso, () => brickTex(aniso)));
  const rock = keep(cachedTex('lc_rock', aniso, () => TX.snowRockTex(aniso)));
  const plaster = keep(cachedTex('bos_plaster', aniso, () => plasterTex(aniso)));
  const fabric = keep(cachedTex('bos_fabric', aniso, () => fabricTex(aniso)));
  const wood = keep(cachedTex('sy_wood', aniso, () => woodTex(aniso)));
  const decalA = keep(siteDecalTex('A')), decalB = keep(siteDecalTex('B'));

  type Opt = { map?: THREE.Texture | null; normal?: THREE.Texture | null; rough: number; metal?: number; nscale?: number;
    color?: number; env?: number; decal?: boolean; transparent?: boolean };
  const M = (o: Opt): THREE.Material => {
    const common = { color: o.color ?? 0xffffff, map: o.map ?? null, vertexColors: !o.decal, transparent: o.transparent ?? false,
      depthWrite: !o.transparent, polygonOffset: !!o.decal, polygonOffsetFactor: o.decal ? -2 : 0, polygonOffsetUnits: o.decal ? -2 : 0 };
    if (pbr) {
      const m = new THREE.MeshStandardMaterial({ ...common, roughness: o.rough, metalness: o.metal ?? 0, normalMap: nm ? o.normal ?? null : null });
      if (o.nscale !== undefined) m.normalScale.set(o.nscale, o.nscale);
      if (o.env !== undefined) m.envMapIntensity = o.env;
      return m;
    }
    return new THREE.MeshLambertMaterial(common);
  };

  // lampu kelap-kelip: fase per bola dari uv.x (lihat emit), denyut 0.35…1.0 dengan laju berbeda per bola
  const tw = { uTime: { value: 0 } };
  const twinkle = new THREE.MeshBasicMaterial({ vertexColors: true });
  twinkle.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = tw.uTime;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying float vTw;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvTw = uv.x;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vTw;\nuniform float uTime;')
      .replace('vec3 outgoingLight = reflectedLight.indirectDiffuse;',
        'vec3 outgoingLight = reflectedLight.indirectDiffuse * ( 0.68 + 0.32 * sin( uTime * ( 1.3 + fract( vTw * 7.31 ) * 2.4 ) + vTw * 6.2832 ) );');
  };
  twinkle.customProgramCacheKey = () => 'lc-twinkle1';

  const mat: Record<LcMat, THREE.Material> = {
    snow: M({ map: rep(snow.map, 6), normal: rep(snow.normal, 6), rough: 0.86, nscale: 0.6, env: 0.6 }),
    cobble: M({ map: rep(cobble.map, 4), normal: rep(cobble.normal, 4), rough: 0.84, nscale: 0.9, env: 0.5 }),
    stone: M({ map: rep(granite.map, 4), normal: rep(granite.normal, 4), rough: 0.86, nscale: 0.9 }),
    rock: M({ map: rep(rock.map, 6), normal: rep(rock.normal, 6), rough: 0.9, nscale: 1.0 }),
    plaster: M({ map: rep(plaster.map, 4), normal: rep(plaster.normal, 4), rough: 0.86, nscale: 0.5 }),
    timber: M({ map: rep(wood.map, 3), normal: rep(wood.normal, 3), rough: 0.78, nscale: 0.6 }),
    wood: M({ map: rep(wood.map, 4), normal: rep(wood.normal, 4), rough: 0.72, nscale: 0.7 }),
    roof: M({ map: rep(shingle.map, 3), normal: rep(shingle.normal, 3), rough: 0.8, nscale: 1.0 }),
    brick: M({ map: rep(brick.map, 3), normal: rep(brick.normal, 3), rough: 0.86, nscale: 0.8 }),
    log: M({ map: rep(logT.map, 2), normal: rep(logT.normal, 2), rough: 0.84, nscale: 1.0 }),
    metal: M({ rough: 0.42, metal: 0.55, env: 1.0 }),
    brass: M({ rough: 0.3, metal: 0.9, env: 1.3 }),
    paint: M({ rough: 0.55, env: 0.8 }),
    ice: M({ map: rep(ice.map, 8), normal: rep(ice.normal, 8), rough: 0.1, nscale: 0.35, env: 1.7 }),
    pine: M({ map: rep(needle.map, 2), normal: rep(needle.normal, 2), rough: 0.9, nscale: 1.0 }),
    gift: M({ map: rep(gift, 1.2), rough: 0.5, env: 0.8 }),
    fabric: M({ map: rep(fabric.map, 1), normal: rep(fabric.normal, 1), rough: 0.92, nscale: 0.7 }),
    glow: new THREE.MeshBasicMaterial({ vertexColors: true }),
    twinkle,
    stained: new THREE.MeshBasicMaterial({ map: stained, vertexColors: true }),
    sign: new THREE.MeshBasicMaterial({ map: sign, vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
    decalA: M({ map: decalA, rough: 0.8, transparent: true, decal: true }),
    decalB: M({ map: decalB, rough: 0.8, transparent: true, decal: true }),
    bgSnow: M({ map: rep(snow.map, 12), rough: 0.9 }),
    bgPine: M({ map: rep(needle.map, 4), rough: 0.92 }),
  };
  return {
    mat, textures,
    update(t: number) { tw.uTime.value = t; },
  };
}
