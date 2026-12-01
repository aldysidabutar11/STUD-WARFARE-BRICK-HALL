// src/world/maps/meridian/colliders.ts — collider statis Meridian Vault (tanpa visual; dipakai build.ts & tests/meridian.test.ts):
// balok denah (STATIC) + ramp tangga convexHull (prisma di bawah permukaan miring; bawahnya = tinggi kaki tangga).
import { RAPIER, physics } from '../../../physics/Physics';
import { GROUPS } from '../../../physics/groups';
import { addBoxColliders, cuboidCollider, railColliders } from '../shared';
import { stairHullPoints } from '../boston/colliders';
import { MV_BOXES, MV_STAIRS, mvCeilParts, mvColShape, mvRailParts } from './layout';

export function meridianColliders(out: RAPIER.Collider[] = []): RAPIER.Collider[] {
  const w = physics.world;
  // pagar balkon (alas / pegangan / lis / baluster), pilar, meja, pintu brankas, barikade papan: balok utuh BARRIER + bagian STATIC = visual
  const shaped = new Set<string>();
  for (const b of MV_BOXES) {
    if (b.style === 'm_ceil') {   // plafon berlubang di skylight + kaca, kisi & bingkai (= visual) — tanpa pembatas: granat naik sampai kaca
      shaped.add(b.id);
      for (const p of mvCeilParts()) out.push(cuboidCollider(p.min, p.max));
      continue;
    }
    const parts = b.style === 'm_rail' ? { boxes: mvRailParts(b), hulls: [] } : mvColShape(b);
    if (!parts) continue;
    shaped.add(b.id);
    railColliders(b, parts, out);
  }
  addBoxColliders(MV_BOXES.filter(b => !shaped.has(b.id)), out);
  for (const s of MV_STAIRS) {
    const d = RAPIER.ColliderDesc.convexHull(stairHullPoints(s));
    if (d) out.push(w.createCollider(d.setCollisionGroups(GROUPS.STATIC)));
  }
  return out;
}
