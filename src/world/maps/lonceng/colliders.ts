// src/world/maps/lonceng/colliders.ts — collider statis Lembah Lonceng (tanpa visual; dipakai build.ts & tests/lonceng.test.ts):
// balok denah (STATIC), ramp jembatan & tangga convexHull (prisma di bawah permukaan miring), bentuk bulat/miring convexHull (atap,
// pohon, komidi putar, lokomotif, lonceng, gundukan salju — titiknya juga dipakai visual), bola manusia salju (ball = visual), pembatas
// tak terlihat di atas kereta & di atas semua tebing batas sampai Y 40 (grup BARRIER: menahan karakter/granat/benda lepas, peluru & garis
// pandang tembus).
import { RAPIER, physics } from '../../../physics/Physics';
import { GROUPS } from '../../../physics/groups';
import { addBoxColliders, beamCollider, cuboidCollider, railColliders } from '../shared';
import { stairHullPoints } from '../boston/colliders';
import {
  FOUNTAIN_SEG, LC_BARRIERS, LC_BOXES, LC_HORSE_PARTS, LC_HULLS, LC_ROCK_CORE, LC_SNOWMEN, LC_STAIRS, SNOWMAN_BALLS, lcBalusHull, lcBalusParts, lcCathRoofParts,
  lcColShape, lcHorse, lcRockFaces, lcRockGrid, type LcRockFace,
} from './layout';

/** Muka tebing = trimesh STATIC dari grid visual yang sama (nature.ts rockFace). */
export function rockFaceCollider(f: LcRockFace): RAPIER.Collider {
  const { nu, nv, at } = lcRockGrid(f), V = new Float32Array((nu + 1) * (nv + 1) * 3), I: number[] = [];
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) V.set(at(i / nu, j / nv), (j * (nu + 1) + i) * 3);
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    const a = j * (nu + 1) + i, c = a + 1, d = a + nu + 1, g = d + 1;
    I.push(a, c, g, a, g, d);                                             // diagonal sama dengan Geo.grid
  }
  return physics.world.createCollider(RAPIER.ColliderDesc.trimesh(V, new Uint32Array(I)).setCollisionGroups(GROUPS.STATIC));
}
/** Inti STATIC balok tebing di belakang pahatan terdalam (penangkap peluru di celah sudut antar-muka), puncaknya di bawah takik bibir,
 *  sepanjang bentang muka batunya saja (OUT_S: x −40…40 — pojoknya di belakang BLK_SW/SE, di atas blok itu terlihat langit). */
export function rockCore(b: (typeof LC_BOXES)[number]): { min: number[]; max: number[] } {
  const min = [...b.min], max = [...b.max], span: Record<number, [number, number]> = {};
  for (const f of lcRockFaces()) if (f.id === b.id) {
    const ax = f.n[0] !== 0 ? 0 : 2, plane = f.o[ax];
    if (f.n[ax] > 0) max[ax] = Math.min(max[ax], plane - LC_ROCK_CORE); else min[ax] = Math.max(min[ax], plane + LC_ROCK_CORE);
    const al = f.u[0] !== 0 ? 0 : 2, e = f.o[al] + f.u[al] * f.L, s = span[al];
    span[al] = [Math.min(s?.[0] ?? Infinity, f.o[al], e), Math.max(s?.[1] ?? -Infinity, f.o[al], e)];
  }
  for (const [ax, [a, c]] of Object.entries(span)) { const k = Number(ax); min[k] = Math.max(min[k], a); max[k] = Math.min(max[k], c); }
  max[1] = b.max[1] - 1.3;
  return { min, max };
}

/** Tebing batas (OUT_W/E/S, BLK_SW/SE): balok utuh BARRIER (gerak & granat seperti dulu) + inti STATIC + muka batu trimesh (= visual). */
export function cliffColliders(out: RAPIER.Collider[] = []): RAPIER.Collider[] {
  const rockIds = new Set(lcRockFaces().map(f => f.id));
  for (const b of LC_BOXES) if (rockIds.has(b.id)) railColliders(b, { boxes: [rockCore(b)], hulls: [] }, out);
  for (const f of lcRockFaces()) out.push(rockFaceCollider(f));
  return out;
}
/** Hull per pasang cincin profil putar (lathe): tiap pita antar-cincin = kerucut terpancung bersisi seg = muka visual latheGeo persis.
 *  Untuk profil TIDAK cembung (lonceng BELL_PROFILE: satu hull 0.11 u lebih gemuk di pinggang; air mancur FOUNTAIN_JET: 0.085 u). */
export function latheHulls(pts: readonly number[], seg = 16): Float32Array[] {
  const rings = pts.length / 3 / seg, out: Float32Array[] = [];
  for (let r = 0; r + 1 < rings; r++) out.push(new Float32Array(pts.slice(r * seg * 3, (r + 2) * seg * 3)));
  return out;
}
/** Nama lama (lonceng). */
export const bellHulls = latheHulls;

export function loncengColliders(out: RAPIER.Collider[] = []): RAPIER.Collider[] {
  const w = physics.world;
  cliffColliders(out);
  const rockIds = new Set(lcRockFaces().map(f => f.id));
  // langkan sungai (alas / pegangan / tiang / baluster) & properti berbentuk (layout.lcColShape): balok utuh BARRIER + bagian STATIC = visual
  const shaped = new Set<string>(rockIds);
  for (const b of LC_BOXES) {
    if (shaped.has(b.id)) continue;
    let parts: { boxes: { min: ArrayLike<number>; max: ArrayLike<number> }[]; hulls: Float32Array[] } | null = null;
    if (b.style === 'l_balus') { const P = lcBalusParts(b); parts = { boxes: P.boxes, hulls: P.posts.map(lcBalusHull) }; }
    else parts = lcColShape(b);
    if (!parts) continue;
    shaped.add(b.id);
    railColliders(b, parts, out);
  }
  addBoxColliders(LC_BOXES.filter(b => !shaped.has(b.id)), out);
  for (const s of LC_STAIRS) {
    const d = RAPIER.ColliderDesc.convexHull(stairHullPoints(s));
    if (d) out.push(w.createCollider(d.setCollisionGroups(GROUPS.STATIC)));
  }
  // atap katedral: baji atap + ujung pelana + kuda-kuda (= langit-langit kayu visual), bukan hull pejal berdasar rata Y 12
  const cath = lcCathRoofParts();
  for (const pts of cath.hulls) {
    const d = RAPIER.ColliderDesc.convexHull(pts);
    if (!d) throw new Error('[lonceng] atap katedral gagal');
    out.push(w.createCollider(d.setCollisionGroups(GROUPS.STATIC)));
  }
  for (const b of cath.boxes) out.push(cuboidCollider(b.min, b.max));
  for (const m of cath.beams) out.push(beamCollider(m.a, m.b, m.w, m.h));
  for (const h of LC_HULLS) {
    if (h.id === 'CAT_ROOF') continue;
    if (h.style === 'l_bell' || h.id === 'FTN_STATUE') {
      for (const pts of latheHulls(h.pts, h.style === 'l_bell' ? 16 : FOUNTAIN_SEG))
        out.push(w.createCollider(RAPIER.ColliderDesc.convexHull(pts)!.setCollisionGroups(GROUPS.STATIC)));
      continue;
    }
    if (h.id.startsWith('CAR_HORSE_')) {   // kuda: kotak hull = pembatas BARRIER, badan/kepala/kaki/tiang = STATIC (dulu kotak pejal)
      out.push(w.createCollider(RAPIER.ColliderDesc.convexHull(new Float32Array(h.pts))!.setCollisionGroups(GROUPS.BARRIER)));
      const { x, z, yaw } = lcHorse(Number(h.id.slice(10)) - 1), c = Math.cos(yaw), s = Math.sin(yaw);
      for (const [, mn, mx] of LC_HORSE_PARTS) {
        const lx = (mn[0] + mx[0]) / 2, lz = (mn[2] + mx[2]) / 2, hx = (mx[0] - mn[0]) / 2, hy = (mx[1] - mn[1]) / 2, hz = (mx[2] - mn[2]) / 2;
        const wx = x + lx * c + lz * s, wz = z - lx * s + lz * c, cy = (mn[1] + mx[1]) / 2;
        out.push(cuboidCollider([wx - hx, cy - hy, wz - hz], [wx + hx, cy + hy, wz + hz], yaw));
      }
      continue;
    }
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
