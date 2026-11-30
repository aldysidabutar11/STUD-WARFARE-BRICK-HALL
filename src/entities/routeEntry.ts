// src/entities/routeEntry.ts — titik masuk rute patroli bot (murni, diuji). Rute jalur map ditulis dari node di DALAM ruang spawn
// dengan urutan tetap (mis. Lembah Lonceng Merah 'mid': RS_C x 0 → RS_E x 18 → RS_SEC → gerbang), dan rute dimulai ulang setiap bot
// kembali patroli (selesai investigasi / berlindung / reload). Dulu selalu dari node PERTAMA → bot di ujung spawn atau yang sudah
// setengah jalan berjalan MUNDUR ke awal rute lalu balik lagi (QA 2026-11-30, Lembah Lonceng: bolak-balik ±10–18 u, terlihat "bego").
// Kini rute DILANJUTKAN dari posisi bot: ruas (node i → i+1) terdekat dengan bot, mulai dari node sesudah titik proyeksinya.
// Jalur (lane) tetap sama; tanpa Math.random → undian jalur tidak berubah.

export interface P3 { x: number; y: number; z: number }

/** Indeks node rute tempat bot melanjutkan (0 = awal rute). */
export function routeEntry(nodes: readonly P3[], pos: P3): number {
  if (nodes.length < 2) return 0;
  let best = 0, bestD = Infinity;
  for (let i = 0; i + 1 < nodes.length; i++) {
    const a = nodes[i], b = nodes[i + 1];
    const abx = b.x - a.x, abz = b.z - a.z, aby = b.y - a.y, len2 = abx * abx + abz * abz + aby * aby;
    const t = len2 > 1e-9 ? Math.max(0, Math.min(1, ((pos.x - a.x) * abx + (pos.z - a.z) * abz + (pos.y - a.y) * aby) / len2)) : 0;
    const d = Math.hypot(a.x + abx * t - pos.x, a.z + abz * t - pos.z, a.y + aby * t - pos.y);
    // seri (mis. tepat di node sambungan) → ruas yang lebih jauh di rute (sudah maju)
    if (d < bestD - 1e-6 || Math.abs(d - bestD) <= 1e-6) { bestD = d; best = t <= 1e-3 ? i : i + 1; }
  }
  return best;
}
