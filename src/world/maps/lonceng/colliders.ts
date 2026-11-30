// src/world/maps/lonceng/colliders.ts — collider statis Lembah Lonceng (tanpa visual; dipakai build.ts & tests/lonceng.test.ts):
// balok denah (STATIC), ramp jembatan & tangga convexHull (prisma di bawah permukaan miring), bentuk bulat/miring convexHull (atap,
// pohon, komidi putar, lokomotif, lonceng, gundukan salju — titiknya juga dipakai visual), bola manusia salju (ball = visual), pembatas
// tak terlihat di atas kereta (grup BARRIER: menahan karakter/granat/benda lepas, peluru & garis pandang tembus).
import { RAPIER, physics } from '../../../physics/Physics';
import { GROUPS } from '../../../physics/groups';
import { addBoxColliders } from '../shared';
import { stairHullPoints } from '../boston/colliders';
import { LC_BARRIERS, LC_BOXES, LC_HULLS, LC_SNOWMEN, LC_STAIRS, SNOWMAN_BALLS } from './layout';

export function loncengColliders(out: RAPIER.Collider[] = []): RAPIER.Collider[] {
  const w = physics.world;
  addBoxColliders(LC_BOXES, out);
  for (const s of LC_STAIRS) {
    const d = RAPIER.ColliderDesc.convexHull(stairHullPoints(s));
    if (d) out.push(w.createCollider(d.setCollisionGroups(GROUPS.STATIC)));
  }
  for (const h of LC_HULLS) {
    const d = RAPIER.ColliderDesc.convexHull(new Float32Array(h.pts));
    if (!d) throw new Error(`[lonceng] hull gagal: ${h.id}`);
    out.push(w.createCollider(d.setCollisionGroups(GROUPS.STATIC)));
  }
  for (const [, x, z] of LC_SNOWMEN) for (const [y, r] of SNOWMAN_BALLS)
    out.push(w.createCollider(RAPIER.ColliderDesc.ball(r).setTranslation(x, y, z).setCollisionGroups(GROUPS.STATIC)));
  for (const b of LC_BARRIERS) {
    const hx = (b.max[0] - b.min[0]) / 2, hy = (b.max[1] - b.min[1]) / 2, hz = (b.max[2] - b.min[2]) / 2;
    out.push(w.createCollider(RAPIER.ColliderDesc.cuboid(hx, hy, hz).setTranslation(b.min[0] + hx, b.min[1] + hy, b.min[2] + hz)
      .setCollisionGroups(GROUPS.BARRIER)));
  }
  return out;
}
