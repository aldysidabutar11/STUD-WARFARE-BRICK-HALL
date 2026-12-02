// src/world/maps/arunika/colliders.ts — collider statis Candi Arunika (tanpa visual; dipakai build.ts & tests/arunika.test.ts):
// balok denah (STATIC), ramp tangga convexHull (prisma di bawah permukaan miring), bentuk bulat/miring convexHull (genta stupa, atap
// pelana & joglo — titiknya juga dipakai visual), pembatas tak terlihat di atas tanggul sungai (grup BARRIER: menahan karakter/granat/
// benda lepas, peluru & garis pandang tembus).
import { RAPIER, physics } from '../../../physics/Physics';
import { GROUPS } from '../../../physics/groups';
import { addBoxColliders, cuboidCollider, railColliders } from '../shared';
import { stairHullPoints } from '../boston/colliders';
import { AR_BARRIERS, AR_BOXES, AR_HULLS, AR_ROCK_CORE, AR_STAIRS, arColShape, arRockFaces, arRockGrid, type ArRockFace } from './layout';

/** Muka tebing = trimesh STATIC dari grid visual yang sama (nature.ts rockFace). */
export function arRockFaceCollider(f: ArRockFace): RAPIER.Collider {
  const { nu, nv, at } = arRockGrid(f), V = new Float32Array((nu + 1) * (nv + 1) * 3), I: number[] = [];
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) V.set(at(i / nu, j / nv), (j * (nu + 1) + i) * 3);
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    const a = j * (nu + 1) + i, c = a + 1, d = a + nu + 1, g = d + 1;
    I.push(a, c, g, a, g, d);                                             // diagonal sama dengan Geo.grid
  }
  return physics.world.createCollider(RAPIER.ColliderDesc.trimesh(V, new Uint32Array(I)).setCollisionGroups(GROUPS.STATIC));
}
/** Inti STATIC balok tebing di belakang pahatan terdalam (penangkap peluru), puncaknya di bawah takik bibir, sepanjang bentang muka
 *  batunya saja (OUT_S: x −40…40 — pojoknya di belakang BLK_SW/SE). */
export function arRockCore(b: (typeof AR_BOXES)[number]): { min: number[]; max: number[] } {
  const min = [...b.min], max = [...b.max], span: Record<number, [number, number]> = {};
  for (const f of arRockFaces()) if (f.id === b.id) {
    const ax = f.n[0] !== 0 ? 0 : 2, plane = f.o[ax];
    if (f.n[ax] > 0) max[ax] = Math.min(max[ax], plane - AR_ROCK_CORE); else min[ax] = Math.max(min[ax], plane + AR_ROCK_CORE);
    const al = f.u[0] !== 0 ? 0 : 2, e = f.o[al] + f.u[al] * f.L, s = span[al];
    span[al] = [Math.min(s?.[0] ?? Infinity, f.o[al], e), Math.max(s?.[1] ?? -Infinity, f.o[al], e)];
  }
  for (const [ax, [a, c]] of Object.entries(span)) { const k = Number(ax); min[k] = Math.max(min[k], a); max[k] = Math.min(max[k], c); }
  max[1] = b.max[1] - 1.3;
  return { min, max };
}
/** Tebing batas (OUT_W/E/S, BLK_SW/SE): balok utuh BARRIER (gerak & granat seperti dulu) + inti STATIC + muka batu trimesh (= visual) —
 *  pola Lembah Lonceng (keputusan pengguna 2026-12-02). Peluru & garis pandang berhenti di batu yang terlihat. */
export function arCliffColliders(out: RAPIER.Collider[] = []): RAPIER.Collider[] {
  const rockIds = new Set(arRockFaces().map(f => f.id));
  for (const b of AR_BOXES) if (rockIds.has(b.id)) railColliders(b, { boxes: [arRockCore(b)], hulls: [] }, out);
  for (const f of arRockFaces()) out.push(arRockFaceCollider(f));
  return out;
}

export function arunikaColliders(out: RAPIER.Collider[] = []): RAPIER.Collider[] {
  const w = physics.world;
  // properti berbentuk (pohon, batu, tiang, arca, lapak, sumur, gerobak, lentera, …): collider = visual (layout.arColShape), bukan kotak
  // penuh tapak; balok lain tetap kotak
  const special = new Set<string>(arRockFaces().map(f => f.id));
  arCliffColliders(out);
  for (const b of AR_BOXES) {
    if (special.has(b.id)) continue;
    const sh = arColShape(b);
    if (!sh) continue;
    special.add(b.id);
    for (const q of sh.boxes) out.push(cuboidCollider(q.min, q.max));
    for (const pts of sh.hulls) {
      const d = RAPIER.ColliderDesc.convexHull(new Float32Array(pts));
      if (!d) throw new Error(`[arunika] bentuk gagal: ${b.id}`);
      out.push(w.createCollider(d.setCollisionGroups(GROUPS.STATIC)));
    }
  }
  addBoxColliders(AR_BOXES.filter(b => !special.has(b.id)), out);
  for (const s of AR_STAIRS) {
    const d = RAPIER.ColliderDesc.convexHull(stairHullPoints(s));
    if (d) out.push(w.createCollider(d.setCollisionGroups(GROUPS.STATIC)));
  }
  for (const h of AR_HULLS) {
    const d = RAPIER.ColliderDesc.convexHull(new Float32Array(h.pts));
    if (!d) throw new Error(`[arunika] hull gagal: ${h.id}`);
    out.push(w.createCollider(d.setCollisionGroups(GROUPS.STATIC)));
  }
  for (const b of AR_BARRIERS) {
    const hx = (b.max[0] - b.min[0]) / 2, hy = (b.max[1] - b.min[1]) / 2, hz = (b.max[2] - b.min[2]) / 2;
    out.push(w.createCollider(RAPIER.ColliderDesc.cuboid(hx, hy, hz).setTranslation(b.min[0] + hx, b.min[1] + hy, b.min[2] + hz)
      .setCollisionGroups(GROUPS.BARRIER)));
  }
  return out;
}
