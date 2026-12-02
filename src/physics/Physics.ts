// src/physics/Physics.ts — world Rapier + helper query (raycast, LOS, sphere cast)
import RAPIER from '@dimforge/rapier3d-compat';
import { CFG } from '../config/gameConfig';
import { XCFG } from '../config/extraConfig';
import { QUERY } from './groups';
// map aktif lewat modul daun `current` (BUKAN registry): registry → builder map → Physics akan membentuk import melingkar
import { currentMap } from '../world/maps/current';
import type { SurfaceMaterial } from '../core/EventBus';

export { RAPIER };

export interface V3 { x: number; y: number; z: number }

/** Langkah world (lihat PhysicsWorld.step). fast = pipeline Rapier tanpa pemetaan ulang O(n); mengembalikan true bila pemetaan penuh
 *  tetap dijalankan (soft body / isi set wasm ≠ peta JS — mestinya tidak pernah di game ini). */
export function stepWorld(w: RAPIER.World, fast: boolean): boolean {
  if (!fast || w.softBodies.len() > 0) { w.step(); return true; }
  w.physicsPipeline.step(w.gravity, w.integrationParameters, w.islands, w.broadPhase, w.narrowPhase, w.bodies, w.colliders,
    w.softBodies, w.impulseJoints, w.multibodyJoints, w.ccdSolver);
  if (w.colliders.raw.len() !== w.colliders.len() || w.bodies.raw.len() !== w.bodies.len()) { w.mapNewSoftBodies(); return true; }
  return false;
}

class PhysicsWorld {
  world!: RAPIER.World;
  /** Collider lantai aula Brick Hall (langkah kaki 'tile'); −1 = tidak ada (map lain memakai surfaceAt map aktif). */
  groundHandle = -1;
  private ray!: RAPIER.Ray;
  private ball!: RAPIER.Ball;
  private rot = { x: 0, y: 0, z: 0, w: 1 };
  private zero = { x: 0, y: 0, z: 0 };

  async init() {
    await RAPIER.init();
    this.world = new RAPIER.World({ x: 0, y: CFG.world.gravity, z: 0 });
    this.world.timestep = CFG.world.fixedStep;
    this.ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
    this.ball = new RAPIER.Ball(CFG.camera.springRadius);
  }

  /** false = selalu world.step() asli (uji A/B; konsol: `physics.fastStep = false`). */
  fastStep = true;

  /**
   * Satu langkah simulasi (fixed step 60 Hz). Hasil simulasi SAMA PERSIS dengan world.step(): World.step Rapier 0.21 = pipeline
   * fisika lalu `mapNewSoftBodies()` — pemetaan ulang pembungkus JS untuk benda yang dibuat/dihapus MESIN sendiri selama langkah
   * (sobekan soft body). Game ini tanpa soft body: semua body/collider dibuat & dihapus lewat API JS yang memperbarui petanya
   * sendiri, jadi pemetaan itu tidak mengubah apa pun — tapi biayanya O(jumlah collider) per langkah (callback wasm→JS per collider
   * + getAll() + contains() per pembungkus; terukur Lembah Lonceng 1373 collider: ±0.29 ms per langkah). Pengaman O(1): jumlah isi
   * set wasm ≠ peta JS (atau ada soft body) → pemetaan penuh Rapier tetap dijalankan.
   */
  step() { stepWorld(this.world, this.fastStep); }

  /** Raycast ke STATIC (atau grup lain). Mengembalikan jarak tumbukan atau -1. */
  raycast(o: V3, d: V3, max: number, groups: number = QUERY.LOS): number {
    const r = this.ray;
    r.origin.x = o.x; r.origin.y = o.y; r.origin.z = o.z;
    r.dir.x = d.x; r.dir.y = d.y; r.dir.z = d.z;
    const hit = this.world.castRay(r, max, true, undefined, groups);
    return hit ? hit.timeOfImpact : -1;
  }

  /** Raycast dengan normal. */
  raycastNormal(o: V3, d: V3, max: number, groups: number) {
    const r = this.ray;
    r.origin.x = o.x; r.origin.y = o.y; r.origin.z = o.z;
    r.dir.x = d.x; r.dir.y = d.y; r.dir.z = d.z;
    return this.world.castRayAndGetNormal(r, max, true, undefined, groups);
  }

  /** true bila garis a→b terhalang STATIC (Q_LOS). */
  losBlocked(ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean {
    const dx = bx - ax, dy = by - ay, dz = bz - az;
    const len = Math.hypot(dx, dy, dz);
    if (len < 1e-4) return false;
    const r = this.ray;
    r.origin.x = ax; r.origin.y = ay; r.origin.z = az;
    r.dir.x = dx / len; r.dir.y = dy / len; r.dir.z = dz / len;
    return this.world.castRay(r, len, true, undefined, QUERY.LOS) !== null;
  }

  /** Sphere cast (spring arm TPS). Mengembalikan jarak atau -1. */
  sphereCast(o: V3, d: V3, radius: number, max: number, groups: number = QUERY.CAMERA): number {
    if (this.ball.radius !== radius) this.ball = new RAPIER.Ball(radius);
    const vel = { x: d.x, y: d.y, z: d.z };
    const hit = this.world.castShape(o, this.rot, vel, this.ball, 0, max, true, undefined, groups);
    return hit ? hit.time_of_impact : -1;
  }

  /**
   * Sapuan bentuk TANPA alokasi hasil (hot loop: pijakan kaki tiap tick, cek jalur lurus bot): `out` dipakai ulang, true = kena
   * (time_of_impact / witness1 / normal1 di `out`, dunia). Lewat broadPhase.castShape agar predikat filter tidak dibuat per panggilan
   * (World.castShape membungkus closure baru tiap kali) dan hasil tidak dibuat baru. exclude = handle collider yang dilewati.
   */
  shapeCastInto(o: V3, rot: RAPIER.Rotation, d: V3, shape: RAPIER.Shape, max: number, groups: number, exclude: number | undefined,
    out: RAPIER.ColliderShapeCastHit, stopAtPenetration = true): boolean {
    const w = this.world;
    return w.broadPhase.castShape(w.narrowPhase, w.bodies, w.colliders, o, rot, d, shape, 0, max, stopAtPenetration, undefined, groups,
      exclude, undefined, undefined, out) !== null;
  }

  private walkCyl: RAPIER.Cylinder | null = null;
  private walkHit: RAPIER.ColliderShapeCastHit | null = null;
  private readonly wo = { x: 0, y: 0, z: 0 };
  private readonly wv = { x: 0, y: 0, z: 0 };

  /**
   * Bot: garis lurus kaki a → kaki b bisa DIJALANI kapsul berdiri. Dulu sinar LOS STATIC setinggi tetap (+1.0 / +2.5 / +4.2 dan dua
   * sinar ±0.8): buta terhadap pagar & langkan BARRIER, pegangan tangga miring (batang tipis +1.2 di atas permukaan ramp) dan tepi
   * bordes → bot menabrak pegangan / melompatinya / jatuh ke es sungai. Kini (angka XCFG.bots.walk): sapuan SILINDER (jari-jari kapsul
   * karakter + margin, dasar datar lift di atas garis — undakan ≤ autostep tidak menghalangi; silinder, bukan kapsul, agar benda rendah
   * di samping garis (bemper mobil 0.76 u) tetap kena seperti bola bawah kapsul asli — sampai ±setinggi kepala) terhadap STATIC &
   * BARRIER (tanpa karakter), lalu tanah tiap ≤ step u: harus ada tanah ≤ drop u di bawah garis (tidak menyeberangi jurang / celah).
   */
  walkLine(ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean {
    const dx = bx - ax, dy = by - ay, dz = bz - az, h = Math.hypot(dx, dz);
    if (h < 1e-3) return true;
    const P = CFG.player, W = XCFG.bots.walk, r = P.capsuleRadius + W.margin, hh = (W.top - W.lift) / 2;
    const cyl = this.walkCyl ??= new RAPIER.Cylinder(hh, r);
    const hit = this.walkHit ??= this.newShapeHit();
    const o = this.wo, v = this.wv;
    o.x = ax; o.y = ay + W.lift + hh; o.z = az;
    v.x = dx; v.y = dy; v.z = dz;
    // mulai menempel dinding (KCC menjaga ±0.82 u) tidak dihitung terhalang selama arah gerak keluar dari tumpang-tindih
    if (this.shapeCastInto(o, this.rot, v, cyl, 1, QUERY.WALK, undefined, hit, false)) return false;
    const n = Math.ceil(h / W.step), ray = this.ray;
    ray.dir.x = 0; ray.dir.y = -1; ray.dir.z = 0;
    for (let i = 1; i < n; i++) {
      const t = i / n;
      ray.origin.x = ax + dx * t; ray.origin.y = ay + dy * t + 0.7; ray.origin.z = az + dz * t;
      if (!this.world.castRay(ray, 0.7 + W.drop, true, undefined, QUERY.LOS)) return false;
    }
    return true;
  }

  /** Titik terdekat pada collider terdekat (padat) — tanpa alokasi hasil (`out` dipakai ulang). true = ada collider. */
  projectPointInto(p: V3, groups: number, exclude: number | undefined, out: RAPIER.PointColliderProjection): boolean {
    const w = this.world;
    return w.broadPhase.projectPoint(w.narrowPhase, w.bodies, w.colliders, p, true, undefined, groups, exclude, undefined, undefined,
      out) !== null;
  }

  /** Wadah hasil proyeksi titik kosong (untuk projectPointInto). */
  newPointProj(): RAPIER.PointColliderProjection {
    return new RAPIER.PointColliderProjection(null as unknown as RAPIER.Collider, { x: 0, y: 0, z: 0 }, false);
  }

  /** Wadah hasil sapuan kosong (untuk shapeCastInto). */
  newShapeHit(): RAPIER.ColliderShapeCastHit {
    return new RAPIER.ColliderShapeCastHit(null as unknown as RAPIER.Collider, 0, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 },
      { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 });
  }

  /** Material permukaan di bawah titik (langkah kaki §10.6). */
  surfaceBelow(x: number, y: number, z: number): SurfaceMaterial {
    const r = this.ray;
    r.origin.x = x; r.origin.y = y + 0.3; r.origin.z = z;
    r.dir.x = 0; r.dir.y = -1; r.dir.z = 0;
    const hit = this.world.castRay(r, 0.8, true, undefined, QUERY.LOS);
    if (hit && hit.collider.handle === this.groundHandle) return 'tile';
    return currentMap().surfaceAt(x, y, z);
  }

  get zeroVec() { return this.zero; }
}

export const physics = new PhysicsWorld();
