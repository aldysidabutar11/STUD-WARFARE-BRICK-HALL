// src/world/maps/boston/colliders.ts — collider statis Boston (tanpa visual; dipakai build.ts & tests/boston.test.ts):
// balok denah (STATIC), ramp tangga convexHull (prisma di bawah permukaan miring; bawahnya = tinggi kaki tangga), pagar miring
// = balok visualnya (shared.beamCollider), dan pembatas tak terlihat (grup BARRIER: menahan karakter/granat/benda lepas, peluru & garis pandang tembus).
// Panel kaca destruktibel punya collider sendiri (glass.ts) karena bisa dinonaktifkan.
import { RAPIER, physics } from '../../../physics/Physics';
import { GROUPS } from '../../../physics/groups';
import { stairFrame } from '../../MapData';
import { addBoxColliders, beamCollider, cuboidCollider, railColliders } from '../shared';
import { BOS_BARRIERS, BOS_BOXES, BOS_HANDRAIL, BOS_SLOPED_RAILS, BOS_STAIRS, bosColShape } from './layout';

/** Titik prisma ramp (6 titik) untuk convexHull. */
export function stairHullPoints(s: (typeof BOS_STAIRS)[number]): Float32Array {
  const f = stairFrame(s);
  if (f.axis === 'z') {
    const [x0, x1] = f.x;
    return new Float32Array([x0, f.y0, f.foot, x1, f.y0, f.foot, x0, f.y0, f.top, x1, f.y0, f.top, x0, f.y1, f.top, x1, f.y1, f.top]);
  }
  const [z0, z1] = f.z;
  return new Float32Array([f.foot, f.y0, z0, f.foot, f.y0, z1, f.top, f.y0, z0, f.top, f.y0, z1, f.top, f.y1, z0, f.top, f.y1, z1]);
}

export function bostonColliders(out: RAPIER.Collider[] = []): RAPIER.Collider[] {
  const w = physics.world;
  // bentuk = visual (layout.bosColShape): pagar jeruji, sofa, meja, rak TV, H-beam, dinding kaca (balok utuh BARRIER + bagian STATIC),
  // pot tanaman (bagian STATIC); balok lain tetap kotak penuh
  const shaped = new Set<string>();
  for (const b of BOS_BOXES) {
    const s = bosColShape(b);
    if (!s) continue;
    shaped.add(b.id);
    if (s.barrier) railColliders(b, { boxes: s.parts, hulls: [] }, out);
    else for (const p of s.parts) out.push(cuboidCollider(p.min, p.max));
  }
  addBoxColliders(BOS_BOXES.filter(b => !shaped.has(b.id)), out);
  for (const s of BOS_STAIRS) {
    const d = RAPIER.ColliderDesc.convexHull(stairHullPoints(s));
    if (d) out.push(w.createCollider(d.setCollisionGroups(GROUPS.STATIC)));
  }
  for (const r of BOS_SLOPED_RAILS) out.push(beamCollider(r.a, r.b, BOS_HANDRAIL.w, BOS_HANDRAIL.h));   // = beam() visual
  for (const b of BOS_BARRIERS) {
    const hx = (b.max[0] - b.min[0]) / 2, hy = (b.max[1] - b.min[1]) / 2, hz = (b.max[2] - b.min[2]) / 2;
    out.push(w.createCollider(RAPIER.ColliderDesc.cuboid(hx, hy, hz).setTranslation(b.min[0] + hx, b.min[1] + hy, b.min[2] + hz)
      .setCollisionGroups(GROUPS.BARRIER)));
  }
  return out;
}
