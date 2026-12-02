// tests/climb.test.ts — QA 2026-12-02 (MAPGERAK-01): pemain/bot memanjat permukaan hampir tegak dengan lompat berulang → keluar map
// (Candi Arunika: kamboja/beringin 0 → 8–9 u, tebing; Lembah Lonceng: tebing, cerobong, atap katedral). Akar: Rapier menganggap kontak
// APA PUN yang normalnya sedikit ke atas (≥ 0.001) = menapak → melayang tanpa gravitasi + coyote terisi → lompat lagi, tanpa batas.
// PlayerController kini: coyote & lompat hanya dari PIJAKAN (footing: lantai/lereng ≤ 45° atau tepi yang muka atasnya landai),
// melayang tanpa pijakan dibatasi (muka curam steepHoverMax, merayap naik tepi peti/meja ledgeHoverMax), proyeksi lereng hanya ≤ 45°,
// jatuh lebih cepat dari kecepatan lompat tidak "tertangkap" muka curam. Tinggi yang bisa dinaiki TIDAK berubah (undakan, peti, meja).
// PlayerController asli + KCC Rapier asli, geometri sintetis (tidak bergantung denah map yang bisa berubah).
import { beforeAll, describe, expect, it } from 'vitest';
import '../src/world/maps/registry';
import { RAPIER, physics } from '../src/physics/Physics';
import { GROUPS } from '../src/physics/groups';
import { cuboidCollider } from '../src/world/maps/shared';
import { PlayerController, type MoveIntent } from '../src/entities/PlayerController';
import { CFG } from '../src/config/gameConfig';
import { XCFG } from '../src/config/extraConfig';

const DT = CFG.world.fixedStep, R = CFG.player.capsuleRadius;
const intent = (yaw: number, iz: number, jump: boolean, sprint = false): MoveIntent => ({ ix: 0, iz, yaw, jump, sprint, crouch: false,
  ads: false, cooking: false, wantFire: false, speedMult: 1 });
const hull = (pts: number[]) => physics.world.createCollider(RAPIER.ColliderDesc.convexHull(new Float32Array(pts))!.setCollisionGroups(GROUPS.STATIC));
const box = (min: number[], max: number[], groups: number) => {
  const hx = (max[0] - min[0]) / 2, hy = (max[1] - min[1]) / 2, hz = (max[2] - min[2]) / 2;
  physics.world.createCollider(RAPIER.ColliderDesc.cuboid(hx, hy, hz).setTranslation(min[0] + hx, min[1] + hy, min[2] + hz).setCollisionGroups(groups));
};
const make = (x: number, y: number, z: number) => { const c = new PlayerController(970, x, y, z); c.quiet = true; c.teleport(x, y, z); return c; };
const free = (c: PlayerController) => { c.dispose(); physics.world.step(); };
const yawTo = (dx: number, dz: number) => Math.atan2(-dx, -dz);

/** Muka miring di x0 (dasar) … x0 + lean (puncak 8 u), z ±4, menghadap −X; lean > 0 = normal sedikit ke atas. */
const leanWall = (x0: number, z: number, lean: number) =>
  hull([x0, 0, z - 4, x0, 0, z + 4, x0 + 4, 0, z - 4, x0 + 4, 0, z + 4, x0 + lean, 8, z - 4, x0 + lean, 8, z + 4, x0 + 4, 8, z - 4, x0 + 4, 8, z + 4]);
/** Lereng `deg` derajat naik ke +X dari x0 sampai tinggi 8. */
const slope = (x0: number, z: number, deg: number) => {
  const L = 8 / Math.tan(deg * Math.PI / 180);
  hull([x0, 0, z - 4, x0, 0, z + 4, x0 + L + 2, 0, z - 4, x0 + L + 2, 0, z + 4, x0 + L, 8, z - 4, x0 + L, 8, z + 4, x0 + L + 2, 8, z - 4, x0 + L + 2, 8, z + 4]);
};

/** Berdiri 1.5 u di depan muka (x0), tahan W ke +X `secs` detik, Spasi tiap `every` tick (0 = sekali di tick 30). */
function climb(x0: number, z: number, secs = 6, every = 40) {
  const c = make(x0 - 1.5, 0, z);
  let maxG = 0, run = 0, maxRun = 0;
  for (let i = 1; i <= secs * 60; i++) {
    c.fixedUpdate(DT, intent(-Math.PI / 2, 1, every ? i % every === 0 : i === 30), false);
    physics.world.step();
    if (c.grounded) maxG = Math.max(maxG, c.pos.y);
    // menapak di udara (di atas lantai) = melayang
    if (c.grounded && c.pos.y > 0.3) { run++; maxRun = Math.max(maxRun, run); } else run = 0;
  }
  const r = { maxG, maxRun, endY: c.pos.y };
  free(c);
  return r;
}

/** Naik ke balok/meja (tapak [x0, x1] × [z0, z1]) dari `side` (arah keluar muka), lompat saat muka ≤ jd u (jd < 0 = tanpa lompat). */
function mount(x0: number, x1: number, z0: number, z1: number, side: [number, number], jd: number, sprint: boolean) {
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, sx = cx + side[0] * 6.5, sz = cz + side[1] * 6.5;
  const c = make(sx, 0.02, sz);
  let jumped = false, minCoyote = 1;
  for (let i = 0; i < 240; i++) {
    const fx = Math.max(x0 - c.pos.x, 0, c.pos.x - x1), fz = Math.max(z0 - c.pos.z, 0, c.pos.z - z1);
    const j = !jumped && Math.hypot(fx, fz) - R <= jd;
    if (j) jumped = true;
    c.fixedUpdate(DT, intent(yawTo(cx - c.pos.x, cz - c.pos.z), 1, j, sprint), false);
    physics.world.step();
    minCoyote = Math.min(minCoyote, c.getState().coyote);
  }
  const r = { y: c.pos.y, hover: -minCoyote };   // coyote negatif = lama melayang tanpa pijakan
  free(c);
  return r;
}

beforeAll(async () => {
  await physics.init();
  cuboidCollider([-300, -1, -300], [300, 0, 300]);                  // lantai datar
  leanWall(0, 0, 0.25);                                              // muka 88° (normal.y 0.031): batang pohon meruncing, tebing
  leanWall(0, 20, 1);                                                // muka 83° (normal.y 0.124)
  slope(0, 40, 50);                                                  // lereng 50° (> maxSlopeClimb 45°)
  slope(0, 60, 63);                                                  // lereng 63° (QA: dipanjat sampai 7.14)
  { const p: number[] = [];                                          // batang segi-12 meruncing r 1.2 → 0.7, tinggi 8 (kamboja/beringin)
    for (let k = 0; k < 12; k++) { const a = k / 12 * Math.PI * 2; p.push(1.2 + 1.2 * Math.cos(a), 0, 80 + 1.2 * Math.sin(a), 1.2 + 0.7 * Math.cos(a), 8, 80 + 0.7 * Math.sin(a)); }
    hull(p); }
  cuboidCollider([0, 0, 98.5], [3, 1, 101.5]);                       // lentera: balok 1.0 + atap limas sampai 4.0
  hull([0, 1, 98.5, 0, 1, 101.5, 3, 1, 98.5, 3, 1, 101.5, 1.5, 4, 100]);
  // benda yang HARUS tetap bisa dinaiki (x 100 …)
  cuboidCollider([100, 0, -2], [104, 0.4, 2]);                       // undakan 0.4 (autostep, tanpa lompat)
  cuboidCollider([100, 0, -22], [104, 1.2, -18]);                    // peti 1.2
  cuboidCollider([100, 0, -42], [104, 2.0, -38]);                    // peti 2.0
  cuboidCollider([100, 0, -62], [104, 2.1, -58]);                    // balok 2.1 (merayap naik tepi > steepHoverMax)
  box([100, 0, -82], [104, 2.1, -78], GROUPS.BARRIER);               // meja marmer Boston 2.1: balok utuh BARRIER + kaki panel + daun
  box([100.3, 0, -81.7], [103.7, 1.95, -78.3], GROUPS.STATIC);
  box([100, 1.95, -82], [104, 2.1, -78], GROUPS.STATIC);
  cuboidCollider([140, 0, -10], [150, 1.2, 10]);                     // tepi peti (berdiri menggantung, jalan keluar tepi)
  physics.world.step();
});

describe('anti panjat: muka curam tidak bisa dipanjat dengan lompat berulang (dulu sampai puncak 8 u)', () => {
  it.each([
    ['muka 88° (normal.y 0.031)', 0],
    ['muka 83° (normal.y 0.124)', 20],
    ['lereng 50° (> 45°, dulu didaki lewat proyeksi lereng)', 40],
    ['lereng 63°', 60],
    ['batang segi-12 meruncing', 80],
    ['atap limas lentera', 100],
  ])('%s', (_name, z) => {
    const r = climb(0, z);
    expect(r.maxG).toBeLessThan(1.6);                                // paling tinggi = satu lompatan (1.383) + rayap kecil
    expect(r.maxRun).toBeLessThanOrEqual(Math.ceil(XCFG.player.steepHoverMax * 60) + 2);   // melayang di muka curam dibatasi
  });

  it('sekali lompat ke muka curam sambil terus mendorong: melayang dibatasi lalu turun ke lantai (dulu menempel selamanya)', () => {
    const r = climb(0, 0, 3, 0);
    expect(r.maxRun).toBeLessThanOrEqual(Math.ceil(XCFG.player.steepHoverMax * 60) + 2);
    expect(r.endY).toBeLessThan(0.1);
  });

  it('jatuh dari tinggi lalu menyerempet muka curam: tidak tertangkap di udara (fall damage utuh)', () => {
    const c = make(-3, 7, 20);
    c.grounded = false; c.vel.set(6, 0, 0);                          // mulai di udara, melayang ke arah muka (tanpa masukan)
    let caught = 0, t = 0, touchY = -1;
    for (; t < 120 && c.pos.y > 0.05; t++) {
      c.fixedUpdate(DT, intent(-Math.PI / 2, 0, false), false);
      physics.world.step();
      if (touchY < 0 && c.pos.x > -0.95) touchY = c.pos.y;           // sisi kapsul sampai di muka
      if (c.grounded && c.pos.y > 0.5) caught++;
    }
    expect(touchY).toBeGreaterThan(2);                                // menyerempet muka jauh di atas lantai
    expect(caught).toBe(0);
    expect(t).toBeLessThan(45);                                      // ±jatuh bebas 7 u (dulu berhenti di muka)
    free(c);
  });
});

describe('tinggi yang bisa dinaiki tidak berubah', () => {
  it('undakan 0.4 tanpa lompat (autostep), peti 1.2 & 2.0 dengan lompat', () => {
    const step = mount(100, 104, -2, 2, [-1, 0], -1, false);
    expect(step.y).toBeGreaterThan(0.38);
    for (const [z0, top] of [[-22, 1.2], [-42, 2.0]] as const) for (const sprint of [false, true]) for (const jd of [0.3, 0.8, 1.5]) {
      expect(mount(100, 104, z0, z0 + 4, [-1, 0], jd, sprint).y, `${top} ${sprint} ${jd}`).toBeGreaterThan(top - 0.1);
    }
  });

  it('balok 2.1 & meja marmer 2.1: merayap naik tepi lebih lama dari steepHoverMax tetap berhasil (pengecualian tepi)', () => {
    let longest = 0;
    for (const z0 of [-62, -82]) for (const side of [[-1, 0], [0, -1]] as [number, number][]) for (const jd of [0.3, 0.8]) {
      const r = mount(100, 104, z0, z0 + 4, side, jd, false);
      expect(r.y, `${z0} ${side} ${jd}`).toBeGreaterThan(2.0);
      longest = Math.max(longest, r.hover);
    }
    expect(longest).toBeGreaterThan(XCFG.player.steepHoverMax);   // tepi benar-benar memakai pengecualian (bukan kebetulan cepat)
    expect(longest).toBeLessThan(XCFG.player.ledgeHoverMax);
  });
});

describe('tepi peti: lompat tetap terasa normal', () => {
  it('berdiri dengan pusat menggantung ≤ 0.7 u dari tepi: tetap bisa lompat', () => {
    for (const d of [0.2, 0.5, 0.7]) {
      const c = make(150 + d, 1.22, 0);
      for (let i = 0; i < 40; i++) { c.fixedUpdate(DT, intent(0, 0, false), false); physics.world.step(); }
      c.fixedUpdate(DT, intent(0, 0, true), false); physics.world.step();
      expect(c.velY, `d ${d}`).toBeGreaterThan(0);
      free(c);
    }
  });

  it('jalan / lari keluar tepi lalu lompat dalam waktu coyote', () => {
    for (const [sprint, off] of [[false, 0.85], [false, 1.3], [true, 1.3], [true, 1.8]] as const) {
      const c = make(147, 1.22, 5);
      let jumped = false;
      for (let i = 0; i < 120 && !jumped; i++) {
        const j = c.pos.x >= 150 + off;
        c.fixedUpdate(DT, intent(-Math.PI / 2, 1, j, sprint), false); physics.world.step();
        if (j) { expect(c.velY, `${sprint} ${off}`).toBeGreaterThan(0); jumped = true; }
      }
      expect(jumped).toBe(true);
      free(c);
    }
  });
});

describe('prediksi online: tanpa keadaan tersembunyi', () => {
  it('getState di tengah melayang → setState + putar ulang = lintasan identik (hitungan melayang ada di coyote)', () => {
    const a = make(-1.5, 0, 0), b = make(-1.5, 0, 0);
    const it_ = (i: number) => intent(-Math.PI / 2, 1, i === 30, false);
    let saved = a.getState(), path: number[] = [];
    for (let i = 1; i <= 120; i++) {
      a.fixedUpdate(DT, it_(i), false); a.syncCollider();
      if (i === 52) saved = a.getState();                            // ±0.3 s setelah menempel muka (coyote negatif)
      if (i > 52) path.push(a.pos.x, a.pos.y, a.pos.z);
    }
    expect(saved.coyote).toBeLessThan(0);
    a.setEnabled(false);
    b.setState(saved);
    const replay: number[] = [];
    for (let i = 53; i <= 120; i++) { b.fixedUpdate(DT, it_(i), false); b.syncCollider(); replay.push(b.pos.x, b.pos.y, b.pos.z); }
    expect(replay).toEqual(path);
    path = [];
    free(a); free(b);
  });
});
