// src/vfx/MagDrops.ts — benda reload yang dilepas (magazen lama, kotak sabuk M249, selongsong S686, klip Kar98k) jatuh ke lantai sebagai
// benda fisika (permintaan pengguna 2026-12-02: "magazen jatuh, hilang ±10 detik, terlihat pemain lain juga").
// Dibuat dari bus 'mag:drop' yang dipancarkan rig karakter TPS saat animasi reload melewati cue DROP / EJECT (combat/reloadAnim) — di
// online tiap klien membuatnya sendiri dari animasi boneka (sinkron dengan tangan yang melepasnya, tanpa paket tambahan). Kosmetik:
// grup DEBRIS (tidak menahan karakter / peluru / garis pandang), maks XCFG.reload.dropMax (yang tertua dibuang), hilang setelah
// dropLife s (menyusut dropShrink s terakhir). Tumbukan pertama (≤ maxLandSounds) → bus 'mag:land' (bunyi).
import * as THREE from 'three';
import { RAPIER, physics } from '../physics/Physics';
import { GROUPS } from '../physics/groups';
import { XCFG } from '../config/extraConfig';
import { bus, type GameEvents } from '../core/EventBus';
import { BodyLerp } from '../core/BodyLerp';
import { WEAPON_MATERIAL } from '../combat/WeaponModels';
import { ctx } from '../game/ctx';

const RC = XCFG.reload;
/** Topeng layer bawaan (layer 0). */
const DEFAULT_MASK = new THREE.Layers().mask;

interface MagDrop {
  readonly body: RAPIER.RigidBody; readonly mesh: THREE.Mesh; readonly lerp: BodyLerp; readonly scale: number; readonly shell: boolean;
  age: number; lands: number; vy: number;
  /** Sisa waktu di layer pemilik (pemain lokal FPS: tersembunyi selama viewmodel menampilkan salinannya jatuh). */
  ownT: number;
}

/** Geometri benda berpusat di kotak pembatasnya (akar body Rapier = pusat kotak) + setengah ukurannya — sekali per geometri sumber. */
interface Centered { geo: THREE.BufferGeometry; c: THREE.Vector3; h: THREE.Vector3 }
const CENTERED = new WeakMap<THREE.BufferGeometry, Centered>();
function centered(g: THREE.BufferGeometry): Centered {
  let r = CENTERED.get(g);
  if (!r) {
    if (!g.boundingBox) g.computeBoundingBox();
    const bb = g.boundingBox!, c = bb.getCenter(new THREE.Vector3()), h = bb.getSize(new THREE.Vector3()).multiplyScalar(0.5);
    const geo = g.clone(); geo.translate(-c.x, -c.y, -c.z); geo.computeBoundingSphere();
    r = { geo, c, h };
    CENTERED.set(g, r);
  }
  return r;
}

const _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _c = new THREE.Vector3(), _v = new THREE.Vector3();
const _r = new THREE.Vector3(), _st = new THREE.Vector3(), _lp = new THREE.Vector3();

export class MagDrops {
  readonly list: MagDrop[] = [];

  constructor(private readonly scene: THREE.Scene, private readonly castShadow: boolean) {
    bus.on('mag:drop', (e) => this.spawn(e));
  }

  /** Benda dilepas dari pose dunia titik pasangnya (matrix) — kecepatan awal ikut gerak pemiliknya + dorongan menurut jenisnya. */
  spawn(e: GameEvents['mag:drop']) {
    if (!ctx.map) return;
    const cg = centered(e.geometry);
    e.matrix.decompose(_p, _q, _s);
    const sc = _s.x, ent = ctx.byId.get(e.entityId), ev = ent?.ctrl.vel;
    _r.setFromMatrixColumn(e.matrix, 0).normalize();                     // kanan senjata (dunia)
    for (let i = 0; i < Math.max(1, e.count); i++) {
      // titik pasang (+ langkah antar-salinan, mis. selongsong laras bawah) → pusat kotak benda di dunia
      _st.copy(e.step).multiplyScalar(i).applyMatrix4(e.matrix);
      _c.copy(cg.c).multiplyScalar(sc).applyQuaternion(_q).add(_st);
      _v.set(ev ? ev.x * 0.6 : 0, 0, ev ? ev.z * 0.6 : 0);
      if (e.kind === 'eject') { _v.addScaledVector(e.axis, RC.ejectSpeed * (1 - 0.15 * i)); _v.y += RC.ejectUp; }
      else if (e.kind === 'clip') { _v.addScaledVector(e.axis, RC.slideOut * 1.5).addScaledVector(_r, RC.clipSide); }
      else if (e.kind === 'slide') _v.addScaledVector(e.axis, RC.slideOut);
      else _v.y -= 0.3;                                                  // dilepas dari tangan: jatuh bebas
      const body = physics.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(_c.x, _c.y, _c.z)
        .setRotation({ x: _q.x, y: _q.y, z: _q.z, w: _q.w }).setLinvel(_v.x, _v.y, _v.z)
        .setAngvel({ x: (Math.random() - 0.5) * 6, y: (Math.random() - 0.5) * 4, z: (Math.random() - 0.5) * 6 })
        .setCcdEnabled(true).setLinearDamping(RC.linDamp).setAngularDamping(RC.angDamp));
      physics.world.createCollider(RAPIER.ColliderDesc.cuboid(Math.max(0.02, cg.h.x * sc), Math.max(0.02, cg.h.y * sc), Math.max(0.02, cg.h.z * sc))
        .setDensity(RC.density).setFriction(RC.friction).setRestitution(RC.restitution).setCollisionGroups(GROUPS.DEBRIS), body);
      const mesh = new THREE.Mesh(cg.geo, e.material ?? WEAPON_MATERIAL);
      mesh.castShadow = this.castShadow; mesh.receiveShadow = false;
      const own = e.layers !== DEFAULT_MASK;
      if (own) mesh.layers.mask = e.layers;
      mesh.position.copy(_c); mesh.quaternion.copy(_q); mesh.scale.setScalar(sc);
      this.scene.add(mesh);
      this.list.push({ body, mesh, lerp: new BodyLerp().snap(body), scale: sc, shell: e.kind === 'eject', age: 0, lands: 0, vy: _v.y,
        ownT: own ? RC.ownHide : 0 });
    }
    while (this.list.length > RC.dropMax) this.remove(0);
  }

  /** Setelah world.step(): pose untuk interpolasi + deteksi tumbukan (kecepatan jatuh berbalik / hilang) → bunyi. */
  postStep() {
    for (const d of this.list) {
      d.lerp.step(d.body);
      if (d.lands >= RC.maxLandSounds) continue;
      const vy = d.body.linvel().y;
      if (d.vy < -RC.landSpeed && vy > d.vy * 0.4) {
        d.lands++;
        _lp.copy(d.lerp.pos);
        bus.emit('mag:land', { position: _lp, speed: -d.vy, material: physics.surfaceBelow(_lp.x, _lp.y + 0.3, _lp.z), shell: d.shell });
      }
      d.vy = vy;
    }
  }

  /** Per frame: umur (menyusut lalu hilang), mesh di antara dua step fisika (alpha). */
  update(dt: number, alpha: number) {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const d = this.list[i];
      d.age += dt;
      if (d.age > RC.dropLife || d.lerp.pos.y < -60) { this.remove(i); continue; }
      d.lerp.apply(d.mesh, alpha);
      if (d.ownT > 0 && (d.ownT -= dt) <= 0) d.mesh.layers.set(0);
      const k = (RC.dropLife - d.age) / RC.dropShrink;
      d.mesh.scale.setScalar(d.scale * Math.min(1, Math.max(0.01, k)));
    }
  }

  clear() { for (let i = this.list.length - 1; i >= 0; i--) this.remove(i); }

  private remove(i: number) {
    if (i < 0 || i >= this.list.length) return;
    const d = this.list[i];
    physics.world.removeRigidBody(d.body);
    this.scene.remove(d.mesh);
    this.list.splice(i, 1);
  }
}
