// Watermark langit "SIDABUTAR™" (src/world/SkyMark.ts): arah & bidang tulisan, penempatan per map, jalur pandang lewat skylight map dalam
// ruang, jarak Boston di depan silinder panorama, material kedalaman far (langit skylight Meridian).
import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { XCFG } from '../src/config/extraConfig';
import { CFG } from '../src/config/gameConfig';
import { physics, type RAPIER } from '../src/physics/Physics';
import { farDepth, skyMarkBasis, skyMarkCorners, skyMarkPlace, SKY_MARK_ORDER, type V3 } from '../src/world/SkyMark';
import { MAPS } from '../src/world/maps/registry';
import { NavGraph } from '../src/world/NavGraph';
import { BOXES, SKYLIGHTS } from '../src/world/MapData';
import { addBoxColliders, removeColliders } from '../src/world/maps/shared';
import { MV_CEIL, MV_SKYLIGHTS } from '../src/world/maps/meridian/layout';
import { meridianColliders } from '../src/world/maps/meridian/colliders';
import { BOS_PANORAMA } from '../src/world/maps/boston/visual/emit';

beforeAll(async () => { await physics.init(); });

const D2R = Math.PI / 180;
const dot = (a: readonly number[], b: readonly number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (a: readonly number[]) => Math.sqrt(dot(a, a));
const cross = (a: readonly number[], b: readonly number[]): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const corners = (c: number[]) => [0, 1, 2, 3].map(i => c.slice(i * 3, i * 3 + 3) as V3);
const ASPECT = XCFG.skyMark.tex.h / XCFG.skyMark.tex.w;
const EYE = CFG.camera.fpsOffset[1];

describe('watermark langit: arah & bidang', () => {
  it('basis ortonormal, kanan selalu mendatar, atas tegak ke atas (juga di zenit)', () => {
    for (const az of [-180, -90, -37, 0, 12, 90, 135]) {
      for (const el of [0, 18, 58, 75, 89, 90]) {
        const { d, r, u } = skyMarkBasis(az, el);
        for (const v of [d, r, u]) expect(len(v)).toBeCloseTo(1, 12);
        expect(dot(d, r)).toBeCloseTo(0, 12); expect(dot(d, u)).toBeCloseTo(0, 12); expect(dot(r, u)).toBeCloseTo(0, 12);
        expect(r[1]).toBe(0);                                   // tulisan tidak miring saat dilihat lurus
        if (el < 90) expect(u[1]).toBeGreaterThan(0);           // tidak terbalik
        const n = cross(r, u);                                  // muka depan menghadap kamera (normal = −d)
        for (let k = 0; k < 3; k++) expect(n[k]).toBeCloseTo(-d[k], 12);
      }
    }
    // di zenit: pemain yang menghadap az lalu menengadah melihat atas tulisan ke arah balik az (terbaca kiri → kanan)
    const z = skyMarkBasis(0, 90);
    expect(z.u[0]).toBeCloseTo(0, 12); expect(z.u[2]).toBeCloseTo(-1, 12);
  });

  it('kanan tulisan = kanan kamera pemain yang menghadapnya (konvensi yaw game: maju = (−sin, 0, −cos))', () => {
    for (const az of [-90, 0, 30, 90, 180]) {
      const { d, r } = skyMarkBasis(az, 40), yaw = az * D2R + Math.PI;
      const fwd = [-Math.sin(yaw), 0, -Math.cos(yaw)], right = [Math.cos(yaw), 0, -Math.sin(yaw)];
      const h = Math.hypot(d[0], d[2]);
      expect(fwd[0]).toBeCloseTo(d[0] / h, 12); expect(fwd[2]).toBeCloseTo(d[2] / h, 12);
      for (let k = 0; k < 3; k++) expect(r[k]).toBeCloseTo(right[k], 12);
    }
  });

  it('lebar sudut TULISAN = width, piksel tekstur persegi, urutan muka menghadap kamera', () => {
    for (const p of [skyMarkPlace(), skyMarkPlace({ az: -90, el: 18, width: 40, dist: 130 }), skyMarkPlace({ width: 20 })]) {
      const R = p.dist ?? 100, c = corners(skyMarkCorners(p, ASPECT, R)), { d, r, u } = skyMarkBasis(p.az, p.el);
      const hw = dot([c[1][0] - c[0][0], c[1][1] - c[0][1], c[1][2] - c[0][2]], r) / 2;
      const hh = dot([c[2][0] - c[0][0], c[2][1] - c[0][1], c[2][2] - c[0][2]], u) / 2;
      expect(hh / hw).toBeCloseTo(ASPECT, 12);
      const text = 2 * Math.atan(hw * XCFG.skyMark.tex.fill / R) / D2R;
      expect(text).toBeCloseTo(p.width, 9);
      // pusat bidang tepat di arah d pada jarak R
      for (let k = 0; k < 3; k++) expect((c[0][k] + c[3][k]) / 2).toBeCloseTo(d[k] * R, 9);
      const n = cross([c[1][0] - c[0][0], c[1][1] - c[0][1], c[1][2] - c[0][2]], [c[2][0] - c[0][0], c[2][1] - c[0][1], c[2][2] - c[0][2]]);
      expect(dot(n, d)).toBeLessThan(0);                        // indeks (0, 1, 2) berlawanan jarum jam dilihat dari kamera
    }
    expect(SKY_MARK_ORDER).toBeLessThan(0);                     // paling awal di antara benda transparan (kaca, salju, debu di depannya)
  });
});

describe('watermark langit: penempatan per map', () => {
  it('semua map: sudut sah; di tak hingga kecuali Boston; ujung bidang di dalam jarak far kamera', () => {
    for (const def of Object.values(MAPS)) {
      const p = skyMarkPlace(def.skyMark);
      expect(p.el, def.id).toBeGreaterThan(0); expect(p.el, def.id).toBeLessThanOrEqual(90);
      expect(p.width, def.id).toBeGreaterThan(5); expect(p.width, def.id).toBeLessThan(90);
      if (p.dist !== null) {
        for (const c of corners(skyMarkCorners(p, ASPECT, p.dist))) expect(len(c), def.id).toBeLessThan(CFG.camera.far * 0.8);
      }
      expect(p.dist === null, def.id).toBe(def.id !== 'boston');
    }
  });

  it('map luar ruang: bidang tulisan seluruhnya di langit Utara, ≥ 15° dari lingkaran Timur–Barat tempat matahari / bulan (z = 0)', () => {
    const outdoor = Object.values(MAPS).filter(m => m.atmosphere.outdoor);
    expect(outdoor.map(m => m.id).sort()).toEqual(['apex', 'arunika', 'lonceng', 'steelyard']);
    for (const def of outdoor) {
      const p = skyMarkPlace(def.skyMark);
      expect([p.az, p.el, p.width], def.id).toEqual([XCFG.skyMark.az, XCFG.skyMark.el, XCFG.skyMark.width]);   // satu arah di semua map luar
      for (const c of corners(skyMarkCorners(p, ASPECT, 100))) {
        expect(Math.asin(c[2] / len(c)) / D2R, def.id).toBeGreaterThan(15);
        expect(c[1], def.id).toBeGreaterThan(0);
      }
    }
  });

  /** Titik jalan bot yang dari mata (lantai + 4.4) melihat PUSAT tulisan lewat bukaan skylight: titik tembus bidang plafon ≥ 0.5 u dari
   *  tepi bukaan & sinar Rapier (collider map, grup garis pandang) tidak terhalang sampai 0.1 u di bawah plafon (jembatan, balkon, rak). */
  const throughSkylight = (id: 'brickhall' | 'meridian', ceil: number, lights: { x: number; z: number; size: number }[], build: () => RAPIER.Collider[]) => {
    const def = MAPS[id], p = skyMarkPlace(def.skyMark), { d } = skyMarkBasis(p.az, p.el);
    const cols = build();
    physics.world.step();
    try {
      const nav = new NavGraph(def.nav), lit = new Set<number>(), nodes: string[] = [];
      for (const n of nav.nodes) {
        const y = n.y + EYE, t = (ceil - y) / d[1];
        if (t <= 0) continue;
        const x = n.x + d[0] * t, z = n.z + d[2] * t;
        const i = lights.findIndex(s => Math.abs(x - s.x) < s.size / 2 - 0.5 && Math.abs(z - s.z) < s.size / 2 - 0.5);
        if (i < 0 || physics.raycast({ x: n.x, y, z: n.z }, { x: d[0], y: d[1], z: d[2] }, t - 0.1 / d[1]) >= 0) continue;
        lit.add(i); nodes.push(n.id);
      }
      return { skylights: lit.size, nodes };
    } finally { removeColliders(cols); physics.world.step(); }
  };
  // terukur 2026-12-02: BH 4 skylight dari 6 titik (kedua jembatan + lantai bawah rotunda), Meridian 5 skylight dari 6 titik, 0 terhalang
  it('Brick Hall & Meridian Vault: tulisan terlihat lewat beberapa skylight dari titik jalan bot (garis pandang Rapier)', () => {
    const bh = throughSkylight('brickhall', 28, SKYLIGHTS, () => addBoxColliders(BOXES));
    const mv = throughSkylight('meridian', MV_CEIL.y0, MV_SKYLIGHTS, () => meridianColliders());
    expect(bh.skylights, bh.nodes.join(' ')).toBeGreaterThanOrEqual(3);
    expect(mv.skylights, mv.nodes.join(' ')).toBeGreaterThanOrEqual(4);
  });

  it('Boston: bidang tulisan selalu di depan silinder panorama kota (dari tiap sudut batas map) dan di atas cakrawala', () => {
    const def = MAPS.boston, p = skyMarkPlace(def.skyMark);
    expect(p.dist).not.toBeNull();
    const inner = BOS_PANORAMA.r * Math.cos(Math.PI / BOS_PANORAMA.sides);   // jari-jari dalam poligon silinder
    for (const cx of def.bounds.x) for (const cz of def.bounds.z) {
      for (const c of corners(skyMarkCorners(p, ASPECT, p.dist!))) {
        expect(Math.hypot(cx + c[0], cz + c[2])).toBeLessThan(inner - 10);
        expect(c[1]).toBeGreaterThan(0);
      }
    }
  });
});

describe('watermark langit: material kedalaman far', () => {
  it('farDepth menaruh verteks di bidang far & kunci program sendiri', () => {
    const m = farDepth(new THREE.MeshBasicMaterial(), 'uji');
    const sh = { vertexShader: 'void main() {\n#include <project_vertex>\n#include <fog_vertex>\n}' } as unknown as THREE.WebGLProgramParametersWithUniforms;
    m.onBeforeCompile(sh, undefined as unknown as THREE.WebGLRenderer);
    expect(sh.vertexShader).toContain('#include <project_vertex>\n  gl_Position.z = gl_Position.w;');
    expect(m.customProgramCacheKey()).toBe('uji');
  });
});
