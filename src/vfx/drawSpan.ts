// src/vfx/drawSpan.ts — rentang gambar pool instans efek (Vfx: serpihan, debris, selongsong, tracer).
import type * as THREE from 'three';

/**
 * Rentang gambar pool instans (optimasi O-05, gambar identik): slot mati bermatriks skala NOL (tidak menghasilkan fragmen) →
 * hanya instans [0, hidup tertinggi + 1) yang digambar, pool kosong tidak digambar sama sekali (−1 draw call per pool).
 * Program pool (instancing + warna instans) baru benar-benar disiapkan driver pada GAMBAR pertama (ANGLE/D3D11 menunda kompilasi
 * sampai draw, CLAUDE.md QA #2 STB-05) → sesudah tiap pemanasan shader pool tetap digambar SEKALI (1 instans bermatriks nol)
 * agar efek pertama di tengah match tidak memicu kompilasi tertunda.
 */
export class DrawSpan {
  /** UJI A/B (Vfx.testFullDraw): true = semua instans pool digambar seperti dulu. */
  static full = false;
  /** Indeks instans hidup tertinggi + 1 (0 = pool kosong). */
  live = 0;
  private warm = true;
  constructor(readonly mesh: THREE.InstancedMesh) { mesh.onAfterRender = () => { this.warm = false; }; this.apply(); }
  set(live: number) { this.live = live; this.apply(); }
  /** Pemanasan shader baru (Game.applyVisual): gambar sekali lagi. */
  rewarm() { this.warm = true; this.apply(); }
  apply() {
    const m = this.mesh;
    if (DrawSpan.full) { m.count = m.instanceMatrix.count; m.visible = true; return; }
    m.count = this.live > 0 ? this.live : this.warm ? 1 : 0;
    m.visible = this.live > 0 || this.warm;
  }
}
