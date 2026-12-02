// tests/geoCheck.ts — pemeriksa geometri visual map di Node (tanpa GPU), dipakai test per map (apex/arunika/boston/meridian).
// zFights: muka SEBIDANG (jarak bidang ≤ maxSep, normal searah) yang saling menutup dari bucket material ATAU warna verteks berbeda →
// di layar berkedip bergantian (z-fighting; QA 2026-12-02 dengan render GPU: barikade bunker & sayap VTOL Apex, pot zona B & pita relief
// Candi Induk Arunika, nosing tangga Boston, papan barikade & karpet Meridian). Dua segitiga dari bucket & warna sama yang bertumpuk tidak
// terlihat berkedip (piksel sama) → tidak dilaporkan, kecuali UV-nya berbeda di titik itu (tekstur bergeser/serat lain = kedip tekstur).
import type { Geo } from '../src/world/maps/steelyard/visual/geo';
import type { MoveIntent, PlayerController } from '../src/entities/PlayerController';

export interface ZFight { a: string; b: string; at: [number, number, number]; sep: number; area: number }
interface Tri { k: string; p: number[]; n: [number, number, number]; d: number; c: [number, number, number]; ax: number; lo: number[]; hi: number[]; uv: number[] | null }
type Aabb = { min: ArrayLike<number>; max: ArrayLike<number> };

/** Irisan dua segitiga 2D [u0, v0, u1, v1, u2, v2] (Sutherland–Hodgman, klip A dengan tiap sisi B) → luas & titik berat. */
function clip(a: number[], b: number[]): { area: number; cu: number; cv: number } {
  let poly: number[][] = [[a[0], a[1]], [a[2], a[3]], [a[4], a[5]]];
  const sb = (b[2] - b[0]) * (b[5] - b[1]) - (b[3] - b[1]) * (b[4] - b[0]);
  if (Math.abs(sb) < 1e-12) return { area: 0, cu: 0, cv: 0 };
  const B = sb > 0 ? [[b[0], b[1]], [b[2], b[3]], [b[4], b[5]]] : [[b[0], b[1]], [b[4], b[5]], [b[2], b[3]]];
  for (let e = 0; e < 3 && poly.length; e++) {
    const p = B[e], q = B[(e + 1) % 3], side = (x: number[]) => (q[0] - p[0]) * (x[1] - p[1]) - (q[1] - p[1]) * (x[0] - p[0]);
    const out: number[][] = [];
    for (let i = 0; i < poly.length; i++) {
      const s = poly[i], t = poly[(i + 1) % poly.length], ss = side(s), st = side(t);
      if (ss >= 0) out.push(s);
      if ((ss >= 0) !== (st >= 0)) { const k = ss / (ss - st); out.push([s[0] + (t[0] - s[0]) * k, s[1] + (t[1] - s[1]) * k]); }
    }
    poly = out;
  }
  let A = 0, cu = 0, cv = 0;
  for (let i = 0; i < poly.length; i++) {
    const s = poly[i], t = poly[(i + 1) % poly.length], c = s[0] * t[1] - t[0] * s[1];
    A += c; cu += (s[0] + t[0]) * c; cv += (s[1] + t[1]) * c;
  }
  if (Math.abs(A) < 1e-12) return { area: 0, cu: 0, cv: 0 };
  return { area: Math.abs(A) / 2, cu: cu / (3 * A), cv: cv / (3 * A) };
}

/** UV di titik (u, v) segitiga 2D q [u0, v0, u1, v1, u2, v2] (barisentris). */
function uvAt(q: number[], uv: number[], u: number, v: number): [number, number] {
  const det = (q[3] - q[5]) * (q[0] - q[4]) + (q[4] - q[2]) * (q[1] - q[5]);
  if (Math.abs(det) < 1e-12) return [uv[0], uv[1]];
  const w0 = ((q[3] - q[5]) * (u - q[4]) + (q[4] - q[2]) * (v - q[5])) / det, w1 = ((q[5] - q[1]) * (u - q[4]) + (q[0] - q[4]) * (v - q[5])) / det;
  const w2 = 1 - w0 - w1;
  return [w0 * uv[0] + w1 * uv[2] + w2 * uv[4], w0 * uv[1] + w1 * uv[3] + w2 * uv[5]];
}

/**
 * Pasangan segitiga sebidang yang saling menutup dari permukaan berbeda (bucket atau warna) di geometri Geo.
 * boxes: hanya irisan yang titik beratnya di dalam salah satu kotak (± pad); maxSep: jarak bidang maksimum (bawaan 0.008 u — di bawah ini
 * kedalaman 24-bit kamera game (near 0.05) bertabrakan mulai ±60–80 u, QA: 0.002 u sudah berkedip dari 34 u); minArea: luas irisan (u²);
 * free(x, y, z): titik 0.03 u di depan irisan (searah normal) bebas = muka bisa terlihat (false → tersembunyi di dalam benda, dilewati).
 */
export function zFights(g: Geo, o: { boxes?: readonly Aabb[]; pad?: number; maxSep?: number; minArea?: number; skip?: ReadonlySet<string>;
  colorTol?: number; uvTol?: number; free?: (x: number, y: number, z: number) => boolean } = {}): ZFight[] {
  const maxSep = o.maxSep ?? 0.008, minArea = o.minArea ?? 2e-3, tol = o.colorTol ?? 0.02, uvTol = o.uvTol ?? 0.05, pad = o.pad ?? 0.1;
  const tris: Tri[] = [];
  for (const k of g.keys()) {
    if (o.skip?.has(k)) continue;
    const geo = g.geometry(k)!, pos = geo.attributes.position, col = geo.attributes.color, uva = geo.attributes.uv, idx = geo.index;
    const count = idx ? idx.count : pos.count;
    for (let t = 0; t + 2 < count; t += 3) {
      const p: number[] = [], c: [number, number, number] = [0, 0, 0], uv: number[] = [];
      for (let j = 0; j < 3; j++) {
        const i = idx ? idx.getX(t + j) : t + j;
        p.push(pos.getX(i), pos.getY(i), pos.getZ(i));
        if (uva) uv.push(uva.getX(i), uva.getY(i));
        if (col) { c[0] += col.getX(i) / 3; c[1] += col.getY(i) / 3; c[2] += col.getZ(i) / 3; }
      }
      const lo = [Math.min(p[0], p[3], p[6]), Math.min(p[1], p[4], p[7]), Math.min(p[2], p[5], p[8])];
      const hi = [Math.max(p[0], p[3], p[6]), Math.max(p[1], p[4], p[7]), Math.max(p[2], p[5], p[8])];
      if (o.boxes && !o.boxes.some(b => hi[0] >= b.min[0] - pad && lo[0] <= b.max[0] + pad && hi[1] >= b.min[1] - pad && lo[1] <= b.max[1] + pad
        && hi[2] >= b.min[2] - pad && lo[2] <= b.max[2] + pad)) continue;
      const ux = p[3] - p[0], uy = p[4] - p[1], uz = p[5] - p[2], vx = p[6] - p[0], vy = p[7] - p[1], vz = p[8] - p[2];
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const L = Math.hypot(nx, ny, nz);
      if (L < 2e-6) continue;                                      // segitiga degenerate
      nx /= L; ny /= L; nz /= L;
      const ax = Math.abs(nx) >= Math.abs(ny) && Math.abs(nx) >= Math.abs(nz) ? 0 : Math.abs(ny) >= Math.abs(nz) ? 1 : 2;
      tris.push({ k, p, n: [nx, ny, nz], d: nx * p[0] + ny * p[1] + nz * p[2], c: col ? c : [1, 1, 1], ax, lo, hi, uv: uva ? uv : null });
    }
  }
  // hash: normal (dibulatkan 1e-3) | pita jarak bidang | sel 2D 2 u di bidang (sumbu dominan normal dibuang)
  const BIN = Math.max(maxSep * 2, 1e-4), CELL = 2, grid = new Map<string, number[]>();
  const nk = (t: Tri) => `${Math.round(t.n[0] * 1000)},${Math.round(t.n[1] * 1000)},${Math.round(t.n[2] * 1000)}`;
  const uv = (t: Tri) => (t.ax === 0 ? [1, 2] : t.ax === 1 ? [0, 2] : [0, 1]);
  const cells = (t: Tri, f: (key: string) => void, db: number) => {
    const [a, b] = uv(t);
    for (let cu = Math.floor(t.lo[a] / CELL); cu <= Math.floor(t.hi[a] / CELL); cu++)
      for (let cv = Math.floor(t.lo[b] / CELL); cv <= Math.floor(t.hi[b] / CELL); cv++) f(`${nk(t)}|${db}|${cu}|${cv}`);
  };
  tris.forEach((t, i) => cells(t, (key) => { let l = grid.get(key); if (!l) grid.set(key, (l = [])); l.push(i); }, Math.floor(t.d / BIN)));
  const seen = new Int32Array(tris.length).fill(-1), out: ZFight[] = [];
  tris.forEach((A, i) => {
    const db = Math.floor(A.d / BIN);
    for (let dd = -1; dd <= 1; dd++) cells(A, (key) => {
      for (const j of grid.get(key) ?? []) {
        if (j <= i || seen[j] === i) continue;
        seen[j] = i;
        const B = tris[j];
        const same = A.k === B.k && Math.abs(A.c[0] - B.c[0]) <= tol && Math.abs(A.c[1] - B.c[1]) <= tol && Math.abs(A.c[2] - B.c[2]) <= tol;
        if (same && (!A.uv || !B.uv)) continue;
        const sep = Math.abs(A.d - B.d);
        if (sep > maxSep || A.n[0] * B.n[0] + A.n[1] * B.n[1] + A.n[2] * B.n[2] < 0.9999) continue;
        if (A.hi[0] < B.lo[0] || B.hi[0] < A.lo[0] || A.hi[1] < B.lo[1] || B.hi[1] < A.lo[1] || A.hi[2] < B.lo[2] || B.hi[2] < A.lo[2]) {
          // AABB dengan toleransi jarak bidang
          const gap = Math.max(B.lo[0] - A.hi[0], A.lo[0] - B.hi[0], B.lo[1] - A.hi[1], A.lo[1] - B.hi[1], B.lo[2] - A.hi[2], A.lo[2] - B.hi[2]);
          if (gap > maxSep) continue;
        }
        const [a, b] = uv(A), P = (t: Tri) => [t.p[a], t.p[b], t.p[3 + a], t.p[3 + b], t.p[6 + a], t.p[6 + b]];
        const cl = clip(P(A), P(B)), area = cl.area / Math.max(1e-6, Math.abs(A.n[A.ax]));
        if (area < minArea) continue;
        if (same) {                                                // bucket & warna sama: berkedip hanya bila UV di titik itu berbeda
          const ua = uvAt(P(A), A.uv!, cl.cu, cl.cv), ub = uvAt(P(B), B.uv!, cl.cu, cl.cv);
          if (Math.abs(ua[0] - ub[0]) <= uvTol && Math.abs(ua[1] - ub[1]) <= uvTol) continue;
        }
        // titik berat irisan → 3D (koordinat sumbu dominan dari persamaan bidang A)
        const at: [number, number, number] = [0, 0, 0];
        at[a] = cl.cu; at[b] = cl.cv; at[A.ax] = (A.d - A.n[a] * cl.cu - A.n[b] * cl.cv) / A.n[A.ax];
        if (o.boxes && !o.boxes.some(q => at[0] >= q.min[0] - pad && at[0] <= q.max[0] + pad && at[1] >= q.min[1] - pad && at[1] <= q.max[1] + pad
          && at[2] >= q.min[2] - pad && at[2] <= q.max[2] + pad)) continue;
        if (o.free && !o.free(at[0] + A.n[0] * 0.03, at[1] + A.n[1] * 0.03, at[2] + A.n[2] * 0.03)) continue;
        out.push({ a: A.k, b: B.k, at, sep, area });
      }
    }, db + dd);
  });
  return out;
}

/** Ringkas daftar z-fighting untuk pesan test (≤ n baris). */
export function zfText(list: readonly ZFight[], n = 12): string[] {
  return list.slice(0, n).map(z => `${z.a} × ${z.b} @ ${z.at.map(v => v.toFixed(2)).join(',')} jarak ${z.sep.toFixed(4)} luas ${z.area.toFixed(3)}`);
}

/** Kapsul pemain ASLI (PlayerController + KCC Rapier) berjalan lurus dari (ax, ay, az) menuju (bx, bz) tanpa lompat — arah diperbarui
 *  tiap tick seperti setir bot di edge nav. Kembalikan detik sampai (≤ 0.5 u dari tujuan) atau −1 bila tidak sampai dalam maxT. */
export function walkLine(c: PlayerController, ax: number, ay: number, az: number, bx: number, bz: number, maxT: number, sprint = false): number {
  c.teleport(ax, ay + 0.05, az);
  const it: MoveIntent = { ix: 0, iz: 0, yaw: 0, jump: false, sprint, crouch: false, ads: false, cooking: false, wantFire: false, speedMult: 1 };
  for (let i = 0; i < 12; i++) { c.fixedUpdate(1 / 60, it, false); c.syncCollider(); }      // mendarat
  for (let i = 1; i <= Math.round(maxT * 60); i++) {
    const dx = bx - c.pos.x, dz = bz - c.pos.z;
    if (Math.hypot(dx, dz) < 0.5) return i / 60;
    it.yaw = Math.atan2(-dx, -dz); it.iz = 1;
    c.fixedUpdate(1 / 60, it, false); c.syncCollider();
  }
  return -1;
}
