// src/combat/skinMaterial.ts — material skin senjata (combat/weaponSkins): 24 pola (combat/skinArt) dalam SATU DataArrayTexture
// (2 lapis per skin: warna + menyala, logam + kilap + derau) + satu shader "uber" yang disuntik ke MeshStandardMaterial senjata
// (onBeforeCompile, kunci program sama → SEMUA skin berbagi satu program per scene; beda skin = uniform per material).
// Pola dipetakan TRIPLANAR di ruang model senjata (atribut posisi, tanpa UV): muka balok sejajar sumbu memakai satu proyeksi tajam,
// bentuk lengkung (pisau, granat) dicampur halus. Kelas cat per verteks (atribut skinC dari modelKit / WeaponModels.tint): logam
// (laras, rel, detail kecil = warna logam skin), cat utama (pola penuh), cat kedua (bagian gelap: gagang, magazen). Efek: garis tepi
// balok (list emas / garis neon menyala) dari atribut skinF, tepi aus (cat terkelupas memperlihatkan logam), iridesen menurut sudut
// pandang, bagian menyala (emissive → ikut bloom HIGH+) dengan denyut / kilat petir / kerlip bintang dari jam bersama (skinClock).
// Pola dilukis SEKALI (±0.25 s total di Iris Xe) — disiapkan bertahap saat menu idle (paintNextSkin), sisanya sinkron saat tekstur pertama
// dibutuhkan → tekstur diunggah sekali, tidak pernah diperbarui sebagian (aman untuk dua renderer: game + pratinjau Loadout).
import * as THREE from 'three';
import { SKIN_LOOK, SKIN_TEX, paintSkin } from './skinArt';
import { WSKIN_IDS, type WeaponSkinId } from './weaponSkins';
import { VM_WEAPON_MATERIAL, WEAPON_MATERIAL } from './WeaponModels';

const LAYER = SKIN_TEX * SKIN_TEX * 4;
/** Data mentah semua lapis (dibuat saat lukisan pertama; dipegang tekstur untuk unggah ulang saat konteks WebGL pulih). */
let data: Uint8Array | null = null;
const painted = new Set<WeaponSkinId>();
let tex: THREE.DataArrayTexture | null = null;
const U_TEX: { value: THREE.DataArrayTexture | null } = { value: null };
const U_TIME = { value: 0 };

const canPaint = () => typeof document !== 'undefined';

/** Lukis satu skin ke data (tanpa unggah). Uji tanpa DOM (vitest node): dilewati — lapis tetap nol, material tetap jalan. */
function paintInto(id: WeaponSkinId) {
  if (painted.has(id)) return;
  painted.add(id);
  if (!canPaint()) return;
  data ??= new Uint8Array(LAYER * WSKIN_IDS.length * 2);
  const i = WSKIN_IDS.indexOf(id), { col, aux } = paintSkin(id);
  data.set(col, 2 * i * LAYER); data.set(aux, (2 * i + 1) * LAYER);
}

/** Antrean menu idle: lukis satu skin yang belum (±5–40 ms). false = semua sudah (atau tekstur sudah dibuat). */
export function paintNextSkin(): boolean {
  if (tex) return false;
  const id = WSKIN_IDS.find(s => !painted.has(s));
  if (!id) return false;
  paintInto(id);
  return true;
}

/** Tekstur semua skin; pemanggilan pertama melukis sisa skin yang belum (sinkron) lalu mengunggah sekali. */
export function skinTexture(): THREE.DataArrayTexture {
  if (tex) return tex;
  for (const id of WSKIN_IDS) paintInto(id);
  data ??= new Uint8Array(LAYER * WSKIN_IDS.length * 2);
  const t = new THREE.DataArrayTexture(data, SKIN_TEX, SKIN_TEX, WSKIN_IDS.length * 2);
  t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType; t.colorSpace = THREE.NoColorSpace; // warna: dekode sRGB di shader
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  U_TEX.value = tex = t;
  return t;
}

/** Jam bersama efek menyala (detik; dibungkus 1000 s agar presisi sin() di shader tetap baik). Dipanggil tiap frame render. */
export function skinClock(seconds: number) { U_TIME.value = seconds % 1000; }

const VERT_PARS = /* glsl */`
attribute vec4 skinF;
attribute vec2 skinC;
varying vec3 vSkP;
varying vec3 vSkN;
varying vec4 vSkF;
flat varying vec2 vSkC;
`;
const VERT_MAIN = /* glsl */`
	vSkP = position; vSkN = normal; vSkF = skinF; vSkC = skinC;
`;
const FRAG_PARS = /* glsl */`
uniform highp sampler2DArray uSkTex;
uniform float uSkTime;
uniform vec4 uSkA;    // lapis warna, ubin (unit model), campuran pola cat kedua, cat kedua boleh menyala
uniform vec3 uSkSec;  // warna cat kedua (linear)
uniform vec4 uSkMet;  // warna logam (linear), metalness logam
uniform vec4 uSkB;    // roughness logam, aus, iridesen, lebar garis tepi
uniform vec4 uSkEdge; // warna garis tepi (linear), garis tepi menyala
uniform vec4 uSkC;    // garis tepi di (1 utama | 2 kedua | 4 logam), kekuatan menyala, denyut Hz, besar denyut
uniform vec4 uSkD;    // kilat petir, kerlip, batas dua warna (y model; di bawahnya cat utama = cat kedua)
varying vec3 vSkP;
varying vec3 vSkN;
varying vec4 vSkF;
flat varying vec2 vSkC;
float skHash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
`;
// Sampel tekstur & turunan (fwidth) di LUAR percabangan (turunan di alur kendali tak seragam tidak terdefinisi); percabangan hanya
// memilih nilai. Kelas 0 (tanpa skin: optik, atribut tidak ada) → material asli tak tersentuh.
const FRAG_MAIN = /* glsl */`
	{
		float skCls = floor(vSkC.x + 0.5);
		skCls += float(abs(skCls - 2.0) < 0.5 && vSkP.y < uSkD.z);   // dua warna: bagian bawah (magazen, gagang, rangka) = cat kedua
		vec3 skW = abs(normalize(vSkN)); skW *= skW; skW *= skW;
		skW /= max(skW.x + skW.y + skW.z, 1e-6);
		vec3 skP = vSkP / uSkA.y;
		float skL = uSkA.x;
		vec4 skCol = texture(uSkTex, vec3(skP.zy, skL)) * skW.x + texture(uSkTex, vec3(skP.xz, skL)) * skW.y
			+ texture(uSkTex, vec3(skP.xy, skL)) * skW.z;
		vec4 skAux = texture(uSkTex, vec3(skP.zy, skL + 1.0)) * skW.x + texture(uSkTex, vec3(skP.xz, skL + 1.0)) * skW.y
			+ texture(uSkTex, vec3(skP.xy, skL + 1.0)) * skW.z;
		vec2 skUv = skW.x > max(skW.y, skW.z) ? skP.zy : (skW.y > skW.z ? skP.xz : skP.xy);
		vec2 skEd = min(vSkF.xy, vSkF.zw - vSkF.xy);
		float skDE = min(skEd.x, skEd.y);
		float skAA = fwidth(skDE) + 1e-4;
		if (skCls > 0.5) {
			vec3 skPc = sRGBTransferEOTF(vec4(skCol.rgb, 1.0)).rgb;
			float skGl = skCol.a, skMt = skAux.r, skNs = skAux.b;
			float skPr = mix(0.82, 0.16, skAux.g);
			vec3 c; float met; float rgh; float glw = 0.0;
			if (skCls < 1.5) {                          // logam
				c = uSkMet.rgb; met = uSkMet.a; rgh = uSkB.x;
			} else if (skCls < 2.5) {                   // cat utama
				c = skPc; met = mix(0.08, 1.0, skMt); rgh = mix(skPr, 0.28, skMt); glw = skGl;
			} else {                                    // cat kedua
				float k = uSkA.z;
				glw = skGl * uSkA.w;                    // motif menyala (sirkuit, lava, petir) tetap utuh di cat kedua
				c = mix(mix(uSkSec, skPc, k), skPc, glw); met = mix(0.12, 1.0, skMt * k); rgh = mix(0.72, mix(skPr, 0.28, skMt), k);
			}
			if (uSkB.z > 0.0 && skCls > 1.5) {          // iridesen: warna bergeser menurut sudut pandang (fresnel)
				float fr = 1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0); fr *= fr;
				vec3 iri = 0.5 + 0.5 * cos(6.2831853 * (vec3(0.0, 0.33, 0.67) + fr * 1.3 + skNs * 0.6));
				c = mix(c, iri * iri, uSkB.z * clamp(0.2 + fr * 1.5, 0.0, 1.0));
			}
			if (uSkB.y > 0.0 && skCls > 1.5) {          // tepi aus: cat terkelupas di dekat tepi balok + bercak acak
				float nearE = 1.0 - smoothstep(0.0, 0.07, skDE);
				float wr = uSkB.y * smoothstep(0.66, 0.72, skNs + nearE * 0.12);
				c = mix(c, uSkMet.rgb * 1.25 + 0.04, wr); met = mix(met, 0.9, wr); rgh = mix(rgh, 0.38, wr); glw *= 1.0 - wr;
			}
			float bit = skCls < 1.5 ? 4.0 : (skCls < 2.5 ? 1.0 : 2.0);
			float eW = uSkB.w;
			float eM = mod(floor(uSkC.x / bit + 0.001), 2.0) * (1.0 - smoothstep(eW - skAA, eW + skAA, skDE))
				* step(3.0 * eW, min(vSkF.z, vSkF.w));
			c = mix(c, uSkEdge.rgb, eM);
			met = mix(met, uSkEdge.a > 0.5 ? 0.0 : 0.95, eM); rgh = mix(rgh, 0.3, eM);
			float pl = 1.0 - uSkC.w * (0.5 + 0.5 * sin(6.2831853 * uSkC.z * uSkTime));
			if (uSkD.x > 0.0) {                          // kilat petir: menyala redup, sesekali menyambar
				float sl = floor(uSkTime * 7.0);
				float fl = step(0.86, skHash(vec2(sl, 3.7))) * (0.6 + 0.4 * skHash(vec2(sl, 9.1)));
				pl *= mix(1.0, 0.3 + 2.2 * fl, uSkD.x);
			}
			if (uSkD.y > 0.0) {                          // kerlip bintang: fase per petak 4 texel
				float ph = skHash(floor(skUv * 64.0));
				pl *= mix(1.0, 0.45 + 0.55 * (0.5 + 0.5 * sin(uSkTime * 2.7 + ph * 6.2831853)), uSkD.y);
			}
			diffuseColor.rgb = c;
			roughnessFactor = clamp(rgh, 0.04, 1.0);
			metalnessFactor = clamp(met * (1.0 - glw), 0.0, 1.0);
			totalEmissiveRadiance += (skPc * glw + uSkEdge.rgb * eM * uSkEdge.a) * uSkC.y * pl;
		}
	}
`;

const linear = (hex: number) => new THREE.Color().setHex(hex, THREE.SRGBColorSpace);

/** Material skin dari material dasar senjata (salinan: roughness, metalness, peta lingkungan, …) + suntikan shader. Tekstur lewat
 *  uniform bersama (null sampai skinTexture() dibuat → three memakai tekstur kosong; cukup untuk pemanasan shader). */
function makeSkinMaterial(base: THREE.MeshStandardMaterial, id: WeaponSkinId): THREE.MeshStandardMaterial {
  const L = SKIN_LOOK[id], i = WSKIN_IDS.indexOf(id), met = linear(L.metal), edge = linear(L.edge);
  const u = {
    uSkTex: U_TEX, uSkTime: U_TIME,
    uSkA: { value: new THREE.Vector4(2 * i, L.tile, L.secMix, L.secGlow) },
    uSkSec: { value: linear(L.sec) },
    uSkMet: { value: new THREE.Vector4(met.r, met.g, met.b, L.metalness) },
    uSkB: { value: new THREE.Vector4(L.metalRough, L.wear, L.irid, L.edgeW) },
    uSkEdge: { value: new THREE.Vector4(edge.r, edge.g, edge.b, L.edgeGlow) },
    uSkC: { value: new THREE.Vector4(L.edgeOn, L.glow, L.pulseHz, L.pulse) },
    uSkD: { value: new THREE.Vector4(L.flicker, L.twinkle, L.lower, 0) },
  };
  const m = base.clone();
  m.name = `wskin-${id}`;
  m.userData.skin = id;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\n${VERT_PARS}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${VERT_MAIN}`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\n${FRAG_PARS}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${FRAG_MAIN}`);
  };
  m.customProgramCacheKey = () => 'wskin1';
  return m;
}

/** Kumpulan material skin dari satu material dasar (dunia / viewmodel / pratinjau Loadout); dibuat saat pertama diminta. */
export class SkinMaterials {
  private readonly map = new Map<WeaponSkinId, THREE.MeshStandardMaterial>();
  constructor(readonly base: THREE.MeshStandardMaterial) {}
  /** Material untuk skin (null/undefined = material dasar tanpa skin). */
  get(id: WeaponSkinId | null | undefined): THREE.MeshStandardMaterial {
    if (!id) return this.base;
    let m = this.map.get(id);
    if (!m) { skinTexture(); m = makeSkinMaterial(this.base, id); this.map.set(id, m); }
    return m;
  }
  /** Material yang sudah dibuat (mis. memasang peta lingkungan pratinjau). */
  forEach(fn: (m: THREE.MeshStandardMaterial, id: WeaponSkinId) => void) { this.map.forEach(fn); }
  dispose() { this.map.forEach(m => m.dispose()); this.map.clear(); }
}

/** Material skin senjata dunia (karakter, senjata dibuang, magazen jatuh, granat dilempar, ghost killcam). */
export const WORLD_SKINS = new SkinMaterials(WEAPON_MATERIAL);
/** Material skin scene viewmodel (salinan terpisah: satu material di dua scene = program diganti tiap frame). */
export const VM_SKINS = new SkinMaterials(VM_WEAPON_MATERIAL);
/** Material skin (dunia / viewmodel). */
export const skinMat = (id: WeaponSkinId | null | undefined, vm = false) => (vm ? VM_SKINS : WORLD_SKINS).get(id);
let warm: { world: THREE.Material; vm: THREE.Material } | null = null;
/** Contoh material skin untuk pemanasan shader (satu per scene cukup: semua skin berbagi program) — TANPA melukis pola (program
 *  tidak bergantung isi tekstur), jadi aman dipanggil saat boot sebelum antrean idle selesai melukis. */
export function skinWarmMaterials() {
  warm ??= { world: makeSkinMaterial(WEAPON_MATERIAL, WSKIN_IDS[0]), vm: makeSkinMaterial(VM_WEAPON_MATERIAL, WSKIN_IDS[0]) };
  return warm;
}
