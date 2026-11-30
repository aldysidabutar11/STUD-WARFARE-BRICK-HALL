// src/world/maps/apex/visual/materials.ts — set material Apex Skyport per preset. MEDIUM+: PBR (MeshStandard) + normal map prosedural +
// pantulan lingkungan; LOW: Lambert. Satu material = satu bucket geometri (Geo) = satu draw call; warna verteks membedakan benda dalam
// satu bucket. UV bucket = koordinat dunia D2 (u) → repeat = 1 / rentang tekstur.
//  • INTI REAKTOR ('reactor'): MeshBasic bertekstur tabung energi cyan, berdenyut sinus lambat 0.65 Hz (dokumen §6.1: emisif #38E8FF,
//    intensitas 1.6) tanpa PointLight — uTime diperbarui update(t) per frame (onBeforeRender mesh).
import * as THREE from 'three';
import type { GfxProfile } from '../../../../config/presets';
import { cachedTex } from '../../steelyard/visual/materials';
import { woodTex } from '../../steelyard/visual/textures';
import type { MapPair } from '../../boston/visual/textures';
import { siteDecalTex } from '../../meridian/visual';
import * as TX from './textures';

export type ApMat = 'pad' | 'deck' | 'grate' | 'conc' | 'steel' | 'metal' | 'cont' | 'wood' | 'vtol' | 'paint' | 'hazard' | 'facade'
  | 'glass' | 'glow' | 'screen' | 'reactor' | 'sign' | 'decalPad' | 'decalA' | 'decalB';

export interface ApMaterials {
  mat: Record<ApMat, THREE.Material>;
  textures: THREE.Texture[];
  /** Waktu (detik) untuk denyut inti reaktor. */
  update(t: number): void;
}

/** Bucket tanpa bake (emisif / transparan / decal / papan) & yang tidak melempar bayangan. */
export const AP_NO_BAKE = new Set<ApMat>(['glass', 'glow', 'screen', 'reactor', 'sign', 'decalPad', 'decalA', 'decalB']);
export const AP_NO_CAST = new Set<ApMat>(['glass', 'glow', 'screen', 'reactor', 'sign', 'decalPad', 'decalA', 'decalB', 'pad', 'deck', 'grate',
  'hazard', 'facade']);

/** Warna (sRGB) — dokumen §6.2: aspal #4A525C, baja #6E7884, kuning pengaman #E5A823, reaktor #38E8FF, kontainer #2A5C8A / #C45B2C,
 *  grating #3B424A. */
export const C = {
  asphalt: 0x4a525c, steel: 0x6e7884, steelDark: 0x3f464f, steelLight: 0x9aa3ae, yellow: 0xe5a823, reactor: 0x38e8ff,
  contBlue: 0x2a5c8a, contOrange: 0xc45b2c, grate: 0x3b424a, cage: 0x2d3640, conc: 0xa9a49a, concDark: 0x7d7a74, olive: 0x5a6340,
  crate: 0xb08a58, white: 0xe8eaec, black: 0x1c1e22, red: 0xd8342a, blue: 0x2f7dff, warm: 0xffd8a0, amber: 0xffa830, cyan: 0x5fe0ff,
  vtol: 0x6b7380, vtolDark: 0x4a505a, deck: 0x7a828c, deckDark: 0x5d646d, glassTint: 0x9fc6d8, tower: 0xc9ced4,
} as const;

export function makeApexMaterials(gfx: GfxProfile, aniso: number): ApMaterials {
  const pbr = gfx.pbr, nm = gfx.normalMaps;
  const textures: THREE.Texture[] = [];
  const keep = <T extends THREE.Texture | MapPair>(v: T): T => {
    if (v instanceof THREE.Texture) textures.push(v); else textures.push(v.map, v.normal);
    return v;
  };
  const rep = (t: THREE.Texture, span: number, spanV = span) => { const c = t.clone(); c.repeat.set(1 / span, 1 / spanV); textures.push(c); return c; };
  const asphalt = keep(cachedTex('ap_asphalt', aniso, () => TX.asphaltTex(aniso)));
  const deck = keep(cachedTex('ap_deck', aniso, () => TX.deckTex(aniso)));
  const grate = keep(cachedTex('ap_grate', aniso, () => TX.grateTex(aniso)));
  const panel = keep(cachedTex('ap_panel', aniso, () => TX.panelTex(aniso)));
  const corrug = keep(cachedTex('ap_corrug', aniso, () => TX.corrugTex(aniso)));
  const facade = keep(cachedTex('ap_facade', aniso, () => TX.facadeTex(aniso)));
  const hazard = keep(cachedTex('ap_hazard', aniso, () => TX.hazardTex(aniso)));
  const padDecal = keep(cachedTex('ap_paddecal', 1, () => TX.padDecalTex()));
  const screen = keep(cachedTex('ap_screen', 1, () => TX.screenTex()));
  const reactorT = keep(cachedTex('ap_reactor', 1, () => TX.reactorTex()));
  const sign = keep(cachedTex('ap_sign', 1, () => TX.signTex()));
  const wood = keep(cachedTex('sy_wood', aniso, () => woodTex(aniso)));
  const conc = keep(cachedTex('ap_castconc', aniso, () => TX.castConcreteTex(aniso)));
  const decalA = keep(siteDecalTex('A')), decalB = keep(siteDecalTex('B'));

  type Opt = { map?: THREE.Texture | null; normal?: THREE.Texture | null; rough: number; metal?: number; nscale?: number;
    env?: number; decal?: boolean; transparent?: boolean; opacity?: number; vc?: boolean };
  const M = (o: Opt): THREE.Material => {
    const common = { color: 0xffffff, map: o.map ?? null, vertexColors: o.vc ?? !o.decal, transparent: o.transparent ?? false,
      opacity: o.opacity ?? 1, depthWrite: !o.transparent, polygonOffset: !!o.decal, polygonOffsetFactor: o.decal ? -2 : 0,
      polygonOffsetUnits: o.decal ? -2 : 0 };
    if (pbr) {
      const m = new THREE.MeshStandardMaterial({ ...common, roughness: o.rough, metalness: o.metal ?? 0, normalMap: nm ? o.normal ?? null : null });
      if (o.nscale !== undefined) m.normalScale.set(o.nscale, o.nscale);
      if (o.env !== undefined) m.envMapIntensity = o.env;
      return m;
    }
    return new THREE.MeshLambertMaterial(common);
  };

  // inti reaktor: denyut 0.65 Hz (ω = 2π · 0.65 = 4.084), kecerahan ×1.25…1.6 (HDR → bloom HIGH+)
  const rc = { uTime: { value: 0 } };
  const reactor = new THREE.MeshBasicMaterial({ map: reactorT, vertexColors: true });
  reactor.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = rc.uTime;
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace('vec3 outgoingLight = reflectedLight.indirectDiffuse;',
        'vec3 outgoingLight = reflectedLight.indirectDiffuse * ( 1.42 + 0.18 * sin( uTime * 4.084 ) );');
  };
  reactor.customProgramCacheKey = () => 'ap-reactor1';

  const mat: Record<ApMat, THREE.Material> = {
    pad: M({ map: rep(asphalt.map, 6), normal: rep(asphalt.normal, 6), rough: 0.88, nscale: 0.8, env: 0.5 }),
    deck: M({ map: rep(deck.map, 4), normal: rep(deck.normal, 4), rough: 0.58, metal: 0.4, nscale: 0.9, env: 0.9 }),
    grate: M({ map: rep(grate.map, 2), normal: rep(grate.normal, 2), rough: 0.5, metal: 0.6, nscale: 1.0, env: 0.9 }),
    conc: M({ map: rep(conc.map, 4), normal: rep(conc.normal, 4), rough: 0.88, nscale: 0.6 }),
    steel: M({ map: rep(panel.map, 4), normal: rep(panel.normal, 4), rough: 0.55, metal: 0.35, nscale: 0.8, env: 0.9 }),
    metal: M({ rough: 0.34, metal: 0.8, env: 1.1 }),
    cont: M({ map: rep(corrug.map, 4), normal: rep(corrug.normal, 4), rough: 0.6, metal: 0.25, nscale: 1.0, env: 0.8 }),
    wood: M({ map: rep(wood.map, 4), normal: rep(wood.normal, 4), rough: 0.78, nscale: 0.7 }),
    vtol: M({ map: rep(panel.map, 6), normal: rep(panel.normal, 6), rough: 0.5, metal: 0.45, nscale: 0.35, env: 1.0 }),
    paint: M({ rough: 0.55, metal: 0.1, env: 0.8 }),
    hazard: M({ map: rep(hazard, 2), rough: 0.6, env: 0.6 }),
    facade: M({ map: rep(facade.map, 8), normal: rep(facade.normal, 8), rough: 0.12, metal: 0.55, nscale: 0.5, env: 1.6 }),
    glass: M({ rough: 0.05, metal: 0.1, env: 1.8, transparent: true, opacity: 0.26 }),
    glow: new THREE.MeshBasicMaterial({ vertexColors: true }),
    screen: new THREE.MeshBasicMaterial({ map: screen, vertexColors: true }),
    reactor,
    sign: new THREE.MeshBasicMaterial({ map: sign, vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
    decalPad: M({ map: padDecal, rough: 0.75, transparent: true, decal: true }),
    decalA: M({ map: decalA, rough: 0.8, transparent: true, decal: true }),
    decalB: M({ map: decalB, rough: 0.8, transparent: true, decal: true }),
  };
  return {
    mat, textures,
    update(t: number) { rc.uTime.value = t; },
  };
}
