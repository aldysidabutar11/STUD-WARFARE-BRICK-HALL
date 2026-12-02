// tests/weaponSkins.test.ts — skin senjata (permintaan pengguna 2026-12-02): 24 skin (10 desain pengguna + 14 Claude), skin TETAP per
// benda untuk manusia, ACAK deterministik untuk bot (seed match + id → host & klien sepakat tanpa paket baru), semua benda kebagian
// (40 senjata api, 4 jarak dekat, K-400, flashbang), atribut model untuk shader (kelas cat + koordinat muka), suntikan shader.
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { WEAPONS, WEAPON_ORDER, classOf, type WeaponId } from '../src/config/weaponsData';
import { MELEE_ORDER, X_ORDER } from '../src/config/weaponsExtra';
import {
  FIXED_WSKIN, SKIN_ITEMS, WSKIN_BY_USER, WSKIN_IDS, WSKIN_NAME, WSKIN_SWATCH, botWeaponSkin, isWeaponSkinId, skinsFor, type SkinItem,
  type WeaponSkinId,
} from '../src/combat/weaponSkins';
import { SKIN_LOOK } from '../src/combat/skinArt';
import { SkinMaterials, VM_SKINS, WORLD_SKINS, skinMat, skinWarmMaterials } from '../src/combat/skinMaterial';
import { VM_WEAPON_MATERIAL, WEAPON_MATERIAL, flashbangModel, grenadeModel, meleeModel, opticModel, weaponModel } from '../src/combat/WeaponModels';
import { Builder, PAINT, isMetalBox, paintClassifier } from '../src/combat/modelKit';
import { DEFAULT_LOADOUT } from '../src/combat/Loadout';

const GUNS: readonly WeaponId[] = [...WEAPON_ORDER, ...X_ORDER];

/** Luas permukaan per kelas cat (indeks segitiga = kelas verteks pertama; kelas seragam per balok). */
function classArea(g: THREE.BufferGeometry): number[] {
  const p = g.getAttribute('position'), c = g.getAttribute('skinC'), idx = g.getIndex(), out = [0, 0, 0, 0];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), d = new THREE.Vector3();
  const n = idx ? idx.count : p.count;
  for (let i = 0; i < n; i += 3) {
    const i0 = idx ? idx.getX(i) : i, i1 = idx ? idx.getX(i + 1) : i + 1, i2 = idx ? idx.getX(i + 2) : i + 2;
    a.fromBufferAttribute(p, i0); b.fromBufferAttribute(p, i1).sub(a); d.fromBufferAttribute(p, i2).sub(a);
    out[Math.round(c.getX(i2))] += b.cross(d).length() / 2;   // verteks terakhir = verteks provoking (flat varying)
  }
  return out;
}

describe('data skin', () => {
  it('24 skin unik bernama & berwarna; 10 desain pengguna; semua punya tampilan shader', () => {
    expect(WSKIN_IDS.length).toBe(24);
    expect(new Set(WSKIN_IDS).size).toBe(24);
    expect(WSKIN_BY_USER.size).toBe(10);
    expect(new Set(Object.values(WSKIN_NAME)).size).toBe(24);
    for (const id of WSKIN_IDS) {
      expect(WSKIN_NAME[id].length).toBeGreaterThan(2);
      expect(WSKIN_SWATCH[id]).toMatch(/^#[0-9a-f]{6}$/);
      const L = SKIN_LOOK[id];
      expect(L, id).toBeTruthy();
      expect(L.tile).toBeGreaterThan(0.3);
      expect(L.edgeOn).toBeGreaterThanOrEqual(0); expect(L.edgeOn).toBeLessThanOrEqual(7);
      for (const v of [L.secMix, L.wear, L.irid, L.pulse, L.flicker, L.twinkle, L.metalness]) { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(1); }
      expect(L.glow).toBeGreaterThanOrEqual(0);
    }
    expect(Object.keys(SKIN_LOOK).sort()).toEqual([...WSKIN_IDS].sort());
    expect(isWeaponSkinId('obsidian')).toBe(true);
    expect(isWeaponSkinId('nope')).toBe(false);
    expect(isWeaponSkinId(3)).toBe(false);
  });

  it('SEMUA benda punya skin tetap: 40 senjata api + 4 jarak dekat + K-400 + flashbang; tiap skin dipakai; satu kelas tanpa kembar', () => {
    expect(SKIN_ITEMS.length).toBe(46);
    expect(new Set(SKIN_ITEMS).size).toBe(46);
    for (const it of SKIN_ITEMS) expect(isWeaponSkinId(FIXED_WSKIN[it]), it).toBe(true);
    expect(Object.keys(FIXED_WSKIN).sort()).toEqual([...SKIN_ITEMS].sort());
    const used = new Map<WeaponSkinId, number>();
    for (const it of SKIN_ITEMS) used.set(FIXED_WSKIN[it], (used.get(FIXED_WSKIN[it]) ?? 0) + 1);
    expect(used.size).toBe(24);
    for (const n of used.values()) expect(n).toBeLessThanOrEqual(2);   // ±2 benda per skin
    // satu kelas senjata (AR, SMG, shotgun, sniper, DMR, LMG, pistol) tidak memakai skin yang sama dua kali
    const byClass = new Map<string, WeaponSkinId[]>();
    for (const id of GUNS) { const c = classOf(WEAPONS[id]); byClass.set(c, [...(byClass.get(c) ?? []), FIXED_WSKIN[id]]); }
    for (const [c, list] of byClass) expect(new Set(list).size, c).toBe(list.length);
  });

  it('desain pengguna menempel di senjata yang digambar di acuannya', () => {
    const want: Partial<Record<SkinItem, WeaponSkinId>> = {
      m416: 'obsidian', aug: 'prism', p90: 'venom', awm: 'arctic', akm: 'ronin', vector: 'cyber', scarl: 'tiger', spas12: 'hazard',
      beryl: 'molten', deagle: 'synthwave',
    };
    for (const [it, s] of Object.entries(want)) expect(FIXED_WSKIN[it as SkinItem], it).toBe(s);
    expect(new Set(Object.values(want))).toEqual(WSKIN_BY_USER);
  });
});

describe('skin manusia & bot', () => {
  it('manusia = skin tetap (tidak bergantung seed / id); bot = acak deterministik per (seed, id, benda)', () => {
    const lo = { weapon: 'akm' as WeaponId, pistol: 'glock18' as WeaponId, melee: 'kukri' as const };
    const h1 = skinsFor(lo, false, 1, 3), h2 = skinsFor(lo, false, 99999, 8);
    expect(h1).toEqual(h2);
    expect(h1).toEqual({ primary: FIXED_WSKIN.akm, pistol: FIXED_WSKIN.glock18, melee: FIXED_WSKIN.kukri, frag: FIXED_WSKIN.frag, flash: FIXED_WSKIN.flash });
    const b1 = skinsFor(lo, true, 4242, 7), b2 = skinsFor(lo, true, 4242, 7);
    expect(b1).toEqual(b2);                                  // host & klien menghitung sama
    expect(b1.primary).toBe(botWeaponSkin(4242, 7, 'akm'));
    expect(b1.frag).toBe(botWeaponSkin(4242, 7, 'frag'));
    // sebaran: banyak bot × semua benda → hampir semua skin muncul; seed lain → undian lain
    const seen = new Set<WeaponSkinId>();
    let diffSeed = 0;
    for (let id = 1; id <= 10; id++) for (const it of SKIN_ITEMS) {
      const s = botWeaponSkin(1234, id, it);
      expect(isWeaponSkinId(s)).toBe(true);
      seen.add(s);
      if (botWeaponSkin(5678, id, it) !== s) diffSeed++;
    }
    expect(seen.size).toBe(24);
    expect(diffSeed).toBeGreaterThan(300);                   // 460 undian, kebetulan sama ±1/24
  });

  it('senjata pungutan membawa skin pemilik lamanya hanya untuk jenis senjata itu', () => {
    const lo = { ...DEFAULT_LOADOUT, weapon: 'm416' as WeaponId };
    expect(skinsFor(lo, false, 1, 1, { weapon: 'm416', skin: 'galaxy' }).primary).toBe('galaxy');
    expect(skinsFor(lo, false, 1, 1, { weapon: 'akm', skin: 'galaxy' }).primary).toBe(FIXED_WSKIN.m416);
    expect(skinsFor(lo, false, 1, 1, { weapon: 'm416', skin: 'galaxy' }).pistol).toBe(FIXED_WSKIN[lo.pistol]);
  });
});

describe('atribut model untuk shader skin', () => {
  it('40 senjata × iron/optik: semua geometri ber-kelas cat & koordinat muka; logam (laras) + cat utama selalu ada', () => {
    const bad: string[] = [];                                // per verteks tanpa expect() (±200 ribu panggilan = lambat)
    for (const id of GUNS) for (const iron of [true, false]) {
      const m = weaponModel(id, iron);
      const geos = [m.geometry, m.vmGeometry, m.geometryNoMag, m.vmGeometryNoMag, m.item?.geometry, m.item?.dropGeometry, m.part?.geometry]
        .filter((g): g is THREE.BufferGeometry => !!g);
      for (const g of geos) {
        const n = g.getAttribute('position').count, c = g.getAttribute('skinC'), f = g.getAttribute('skinF');
        expect(c?.count, `${id} skinC`).toBe(n);
        expect(f?.count, `${id} skinF`).toBe(n);
        for (let i = 0; i < n; i++) {
          const k = c.getX(i);
          if (k !== PAINT.METAL && k !== PAINT.MAIN && k !== PAINT.SEC) bad.push(`${id} kelas ${k}`);
          // ukuran muka ≥ 0 (balok setebal nol — mis. punggung receiver MP5/Vector & tutup M249 di RAIL_Y − 0.03 = 0.35 — punya muka
          // samping seluas nol: tak tergambar, tanpa garis tepi di shader), koordinat di dalam muka
          if (!(f.getZ(i) >= 0 && f.getW(i) >= 0 && f.getZ(i) + f.getW(i) > 0 && f.getX(i) >= -1e-6 && f.getY(i) >= -1e-6
            && f.getX(i) <= f.getZ(i) + 1e-6 && f.getY(i) <= f.getW(i) + 1e-6)) bad.push(`${id} muka ${i}`);
        }
      }
      const area = classArea(m.geometry), tot = area[1] + area[2] + area[3];
      expect(area[PAINT.METAL], `${id} logam`).toBeGreaterThan(0);
      // pola terlihat di bagian besar senjata (terendah M200 ±0.24; shotgun banyak tabung/laras logam: SPAS-12 logam ±0.59)
      expect(area[PAINT.MAIN] / tot, `${id} cat utama`).toBeGreaterThan(0.2);
      expect(area[PAINT.METAL] / tot, `${id} logam`).toBeLessThan(0.62);
    }
    expect(bad.slice(0, 10)).toEqual([]);
  }, 30000);

  it('jarak dekat, K-400 & flashbang: cat utama + logam (+ gagang cat kedua); optik tanpa skin', () => {
    for (const id of MELEE_ORDER) {
      const a = classArea(meleeModel(id));
      expect(a[PAINT.MAIN], id).toBeGreaterThan(0); expect(a[PAINT.METAL], id).toBeGreaterThan(0); expect(a[PAINT.SEC], id).toBeGreaterThan(0);
    }
    for (const g of [grenadeModel(), flashbangModel()]) {
      const a = classArea(g);
      expect(a[PAINT.MAIN]).toBeGreaterThan(0); expect(a[PAINT.METAL]).toBeGreaterThan(0);
    }
    for (const s of ['reddot', 'holo', 'x2', 'x4', 'x6'] as const) {
      const o = opticModel(s)!, c = o.body.getAttribute('skinC');
      for (let i = 0; i < c.count; i++) expect(c.getX(i)).toBe(PAINT.NONE);
    }
  });

  it('klasifikasi: laras/batang = logam, detail kecil = logam, receiver = cat; warna jauh lebih gelap = cat kedua', () => {
    expect(isMetalBox({ color: 0, size: [0.08, 0.08, 1.2], cls: null })).toBe(true);    // laras
    expect(isMetalBox({ color: 0, size: [0.05, 0.06, 0.08], cls: null })).toBe(true);   // sekrup / tiang bidik
    expect(isMetalBox({ color: 0, size: [0.3, 0.35, 1.4], cls: null })).toBe(false);    // receiver
    expect(isMetalBox({ color: 0, size: [0.12, 0.6, 0.12], cls: null })).toBe(false);   // batang TEGAK (gagang) bukan laras
    const b = new Builder();
    b.box(-0.15, 0, -0.7, 0.15, 0.3, 0.7, 0x8a6a40);   // receiver kayu (dominan)
    b.box(-0.1, -0.5, 0, 0.1, 0, 0.15, 0x1a1a1a);      // gagang hitam
    b.box(-0.04, 0.1, -1.6, 0.04, 0.18, -0.7, 0x333333); // laras
    const cls = paintClassifier([b]);
    expect(b.meta.map(m => cls(m))).toEqual([PAINT.MAIN, PAINT.SEC, PAINT.METAL]);
  });
});

describe('material & shader skin', () => {
  const sh = () => ({ uniforms: {} as Record<string, { value: unknown }>, vertexShader: THREE.ShaderLib.standard.vertexShader,
    fragmentShader: THREE.ShaderLib.standard.fragmentShader });
  type Sh = ReturnType<typeof sh>;
  const compile = (m: THREE.Material) => { const s = sh(); m.onBeforeCompile(s as unknown as THREE.WebGLProgramParametersWithUniforms, null as unknown as THREE.WebGLRenderer); return s as Sh; };

  it('satu program untuk semua skin (kunci sama), uniform per skin; material dunia & viewmodel terpisah; null = material dasar', () => {
    expect(skinMat(null)).toBe(WEAPON_MATERIAL);
    expect(skinMat(null, true)).toBe(VM_WEAPON_MATERIAL);
    const a = WORLD_SKINS.get('obsidian'), b = WORLD_SKINS.get('molten'), v = VM_SKINS.get('obsidian');
    expect(WORLD_SKINS.get('obsidian')).toBe(a);              // cache
    expect(a).not.toBe(v);
    expect(a.customProgramCacheKey()).toBe(b.customProgramCacheKey());
    expect(a.vertexColors).toBe(true);
    expect(a.roughness).toBe(WEAPON_MATERIAL.roughness);
    const sa = compile(a), sb = compile(b);
    expect(sa.uniforms.uSkTex).toBe(sb.uniforms.uSkTex);    // tekstur & jam bersama
    expect(sa.uniforms.uSkTime).toBe(sb.uniforms.uSkTime);
    expect((sa.uniforms.uSkTex.value as THREE.DataArrayTexture).isDataArrayTexture).toBe(true);
    const la = (sa.uniforms.uSkA.value as THREE.Vector4).x, lb = (sb.uniforms.uSkA.value as THREE.Vector4).x;
    expect(la).toBe(2 * WSKIN_IDS.indexOf('obsidian'));
    expect(lb).toBe(2 * WSKIN_IDS.indexOf('molten'));
    const tex = sa.uniforms.uSkTex.value as THREE.DataArrayTexture;
    expect([tex.image.width, tex.image.height, tex.image.depth]).toEqual([256, 256, 48]);
    expect(tex.wrapS).toBe(THREE.RepeatWrapping);
    expect(tex.generateMipmaps).toBe(true);
  });

  it('suntikan shader: deklarasi sekali, kode skin sesudah emissivemap & sebelum lampu, tanpa pow() (NaN), turunan di luar cabang', () => {
    const s = compile(WORLD_SKINS.get('venom'));
    const f = s.fragmentShader, v = s.vertexShader;
    const once = (src: string, x: string) => src.split(x).length - 1;
    expect(once(f, 'uniform highp sampler2DArray uSkTex;')).toBe(1);
    expect(once(v, 'attribute vec4 skinF;')).toBe(1);
    expect(once(v, 'vSkP = position;')).toBe(1);
    expect(v.indexOf('vSkP = position;')).toBeGreaterThan(v.indexOf('#include <begin_vertex>'));
    const main = f.indexOf('float skCls'), emis = f.indexOf('#include <emissivemap_fragment>'), lights = f.indexOf('#include <lights_physical_fragment>');
    expect(main).toBeGreaterThan(emis);
    expect(main).toBeLessThan(lights);
    const code = f.slice(main, lights);
    expect(code).not.toMatch(/\bpow\s*\(/);
    // texture() & fwidth() dihitung sebelum percabangan kelas
    const branch = code.indexOf('if (skCls > 0.5)');
    expect(code.lastIndexOf('texture(')).toBeLessThan(branch);
    expect(code.lastIndexOf('fwidth(')).toBeLessThan(branch);
    expect(code).toMatch(/diffuseColor\.rgb = c;/);
    expect(code).toMatch(/totalEmissiveRadiance \+=/);
  });

  it('material pemanasan: dunia + viewmodel, berbagi program dengan skin sungguhan', () => {
    const w = skinWarmMaterials();
    expect(w.world).not.toBe(w.vm);
    expect(w.world.customProgramCacheKey()).toBe(WORLD_SKINS.get('cyber').customProgramCacheKey());
    expect(skinWarmMaterials()).toBe(w);
  });

  it('kumpulan material pratinjau: turunan material dasarnya (pantulan sendiri)', () => {
    const base = WEAPON_MATERIAL.clone();
    base.envMapIntensity = 0.77;
    const set = new SkinMaterials(base), m = set.get('gold');
    expect(m.envMapIntensity).toBe(0.77);
    let n = 0; set.forEach(() => n++);
    expect(n).toBe(1);
    set.dispose();
  });
});
