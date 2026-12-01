// src/world/maps/apex/colliders.ts — collider statis Apex Skyport (tanpa visual; dipakai build.ts & tests/apex.test.ts): balok denah
// (STATIC), ramp & tangga convexHull (prisma di bawah permukaan miring), bentuk cembung (pilar reaktor oktagon, nacelle & hidung VTOL —
// titiknya juga dipakai visual), pagar miring tipis di sisi terbuka tangga, dinding keliling tak terlihat (grup BARRIER: menahan
// karakter/granat/C4/benda lepas, peluru & garis pandang tembus). Panel kaca destruktibel dibangun runtime world/Breakables.ts.
import { RAPIER, physics } from '../../../physics/Physics';
import { GROUPS } from '../../../physics/groups';
import { addBoxColliders, beamCollider, cuboidCollider, railColliders } from '../shared';
import { stairHullPoints } from '../boston/colliders';
import { AP_BARRIERS, AP_BOXES, AP_D2, AP_HULLS, AP_SHAPE, AP_SLOPED_RAILS, AP_STAIRS, apColShape, apRailParts } from './layout';

export function apexColliders(out: RAPIER.Collider[] = []): RAPIER.Collider[] {
  const w = physics.world;
  // bentuk khusus (barrier jersey, truk tangki, konsol miring, meja): collider = visual, dari angka yang sama (layout.apColShape)
  const special = new Set<string>();
  for (const b of AP_D2) {
    const sh = apColShape(b);
    if (!sh) continue;
    special.add(b.id);
    for (const pts of sh.hulls) {
      const d = RAPIER.ColliderDesc.convexHull(pts);
      if (!d) throw new Error(`[apex] bentuk gagal: ${b.id}`);
      out.push(w.createCollider(d.setCollisionGroups(GROUPS.STATIC)));
    }
    for (const q of sh.boxes) out.push(cuboidCollider(q.min, q.max));
  }
  // pagar kuning: balok utuh BARRIER + tiang / rel STATIC → peluru lewat celah (D2 → game: min [z0, y0, −x1], max [z1, y1, −x0])
  const g = (x: [number, number], y: [number, number], z: [number, number]) => ({ min: [z[0], y[0], -x[1]], max: [z[1], y[1], -x[0]] });
  for (const b of AP_D2) if (b.style === 'x_rail') {
    special.add(b.id);
    railColliders(g(b.x, b.y, b.z), { boxes: apRailParts(b).map(p => g(p.x, p.y, p.z)), hulls: [] }, out);
  }
  addBoxColliders(AP_BOXES.filter(b => !special.has(b.id)), out);
  for (const s of AP_STAIRS) {
    const d = RAPIER.ColliderDesc.convexHull(stairHullPoints(s));
    if (!d) throw new Error(`[apex] ramp gagal: ${s.id}`);
    out.push(w.createCollider(d.setCollisionGroups(GROUPS.STATIC)));
  }
  for (const h of AP_HULLS) {
    const d = RAPIER.ColliderDesc.convexHull(new Float32Array(h.pts));
    if (!d) throw new Error(`[apex] hull gagal: ${h.id}`);
    out.push(w.createCollider(d.setCollisionGroups(GROUPS.STATIC)));
  }
  for (const r of AP_SLOPED_RAILS) out.push(beamCollider(r.a, r.b, AP_SHAPE.handrail, AP_SHAPE.handrail));   // = pegangan kuning visual
  for (const b of AP_BARRIERS) {
    const hx = (b.max[0] - b.min[0]) / 2, hy = (b.max[1] - b.min[1]) / 2, hz = (b.max[2] - b.min[2]) / 2;
    out.push(w.createCollider(RAPIER.ColliderDesc.cuboid(hx, hy, hz).setTranslation(b.min[0] + hx, b.min[1] + hy, b.min[2] + hz)
      .setCollisionGroups(GROUPS.BARRIER)));
  }
  return out;
}
