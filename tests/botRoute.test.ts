// tests/botRoute.test.ts — rute patroli bot DILANJUTKAN dari posisi bot (QA 2026-11-30, Lembah Lonceng: bot di ujung spawn berjalan
// mundur ke node pertama rute lalu balik lagi; bot yang selesai investigasi kembali ke awal rute di spawn → bolak-balik ±10–18 u).
import { describe, expect, it } from 'vitest';
import { routeEntry } from '../src/entities/routeEntry';
import { LC_LANES, LC_NAV } from '../src/world/maps/lonceng/nav';

const P = (x: number, z: number, y = 0) => ({ x, y, z });

describe('titik masuk rute patroli', () => {
  it('rute Merah "mid" RS_C → RS_E → RS_SEC: bot di ujung TIMUR spawn tidak berjalan dulu ke RS_C (x 0) lalu balik', () => {
    const route = [P(0, 73), P(18, 73), P(23, 63.5), P(12, 63.5), P(12, 51)];       // RS_C, RS_E, RS_SEC, RS_GE_IN, RS_GE_OUT
    const i = routeEntry(route, P(19.4, 70.8));
    expect(i).toBe(2);                                    // lanjut ke RS_SEC (gerbang), bukan RS_C / RS_E
    expect(routeEntry(route, P(-5, 73))).toBe(0);         // bot di barat RS_C: RS_C ada DI DEPAN (searah rute) → mulai dari RS_C
    expect(routeEntry(route, P(9, 72))).toBe(1);          // di tengah ruas RS_C→RS_E: RS_C sudah terlewati → RS_E
  });

  it('bot setengah jalan (selesai investigasi) melanjutkan dari ruas terdekat, bukan kembali ke spawn', () => {
    const route = [P(-18, 73), P(-30, 73), P(-38.5, 73.3), P(-38.5, 68), P(-51, 68), P(-51, 61), P(-50, 54), P(-50, 40)];
    expect(routeEntry(route, P(-49.8, 58.3))).toBe(6);    // di ruas (-51,61)→(-50,54) → lanjut ke (-50,54)
    expect(routeEntry(route, P(-50, 30))).toBe(7);        // sudah melewati semua → node terakhir
  });

  it('bot di awal (sebelum node pertama) tetap mulai dari node pertama; tinggi ikut dihitung', () => {
    const route = [P(0, 0), P(10, 0), P(20, 0)];
    expect(routeEntry(route, P(-5, 0))).toBe(0);
    expect(routeEntry(route, P(5, 0))).toBe(1);
    // ruas di lantai atas (y 10) tidak dianggap dekat dengan bot di lantai bawah
    const floors = [P(0, 0, 0), P(10, 0, 0), P(10, 5, 10), P(0, 5, 10)];
    expect(routeEntry(floors, P(4, 5, 0))).toBe(1);
    expect(routeEntry(floors, P(4, 5, 10))).toBe(3);
  });

  it('rute pendek / kosong aman', () => {
    expect(routeEntry([], P(0, 0))).toBe(0);
    expect(routeEntry([P(3, 3)], P(0, 0))).toBe(0);
  });

  it('semua rute jalur Lembah Lonceng: node ada di graf & titik masuk dari tiap node rute tidak pernah mundur', () => {
    const nodes = new Map(LC_NAV.nodes.map(([id, x, z, y]) => [id, P(x, z, y)]));
    for (const lane of LC_LANES) for (const own of ['S', 'N'] as const) for (let k = 0; k < 6; k++) {
      const ids = lane.route(own);
      const pts = ids.map(id => { const p = nodes.get(id); expect(p, `${lane.id}/${own} ${id}`).toBeTruthy(); return p!; });
      // berdiri tepat di node ke-i → lanjut dari i atau sesudahnya (tidak pernah ke node sebelum i)
      pts.forEach((p, i) => expect(routeEntry(pts, p), `${lane.id}/${own} di ${ids[i]}`).toBeGreaterThanOrEqual(i));
    }
  });
});
