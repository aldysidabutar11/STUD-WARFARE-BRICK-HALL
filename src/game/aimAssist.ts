// src/game/aimAssist.ts — aim assist pemain SENTUH, hanya terhadap target bot/dummy (keputusan pengguna 2026-11-30: "aim assist cuma
// lawan bot"). Murni (diuji): pilih target dengan selisih sudut terkecil di dalam kerucut, lalu (1) perlambat bidikan di dalam kerucut
// (makin ke tengah makin lambat → crosshair "lengket" sedikit), (2) tarik pelan ke dada target HANYA saat pemain sedang membidik /
// bergerak (tidak pernah membidik sendiri saat diam). Konvensi game: yaw 0 menghadap −Z, yaw bertambah = menoleh kiri, pitch + = atas.

export interface AssistPick { i: number; off: number; dYaw: number; dPitch: number }

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Target terbaik dari titik-titik (dada) kandidat: selisih sudut terkecil < cone (rad) & jarak ≤ maxDist. null = tidak ada. */
export function assistPick(cx: number, cy: number, cz: number, yaw: number, pitch: number,
  pts: readonly { x: number; y: number; z: number }[], cone: number, maxDist: number, count = pts.length): AssistPick | null {
  let best: AssistPick | null = null;
  for (let i = 0; i < Math.min(count, pts.length); i++) {
    const p = pts[i], dx = p.x - cx, dy = p.y - cy, dz = p.z - cz, hd = Math.hypot(dx, dz);
    if (Math.hypot(hd, dy) > maxDist || hd < 1e-3) continue;
    const oy = wrap(Math.atan2(-dx, -dz) - yaw), op = Math.atan2(dy, hd) - pitch;
    const off = Math.hypot(oy * Math.cos(pitch), op);
    if (off < cone && (!best || off < best.off)) best = { i, off, dYaw: oy, dPitch: op };
  }
  return best;
}

/**
 * Terapkan assist pada gerak bidik pemain frame ini (rad). slowMin = faktor kecepatan di tengah target (0..1), pull = laju tarikan
 * maksimum (rad/s) di tengah, berkurang linear ke 0 di tepi kerucut; tarikan tidak pernah melewati target.
 */
export function assistApply(dYaw: number, dPitch: number, pick: AssistPick | null, cone: number, slowMin: number, pull: number,
  dt: number, aiming: boolean): { yaw: number; pitch: number } {
  if (!pick || !(cone > 0)) return { yaw: dYaw, pitch: dPitch };
  const w = Math.max(0, Math.min(1, 1 - pick.off / cone));
  const slow = 1 - (1 - slowMin) * w;
  let y = dYaw * slow, p = dPitch * slow;
  if (aiming && pull > 0) {
    const len = Math.hypot(pick.dYaw, pick.dPitch);
    if (len > 1e-6) { const k = Math.min(1, (pull * w * dt) / len); y += pick.dYaw * k; p += pick.dPitch * k; }
  }
  return { yaw: y, pitch: p };
}
