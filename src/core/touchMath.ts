// src/core/touchMath.ts — matematika kontrol sentuh & gyroscope (murni, diuji tanpa DOM/sensor). Dipakai core/Touch.ts & core/Gyro.ts.

const D2R = Math.PI / 180;

/**
 * Joystick: geser jari (dx, dy px layar, y ke bawah) dari pusat → sumbu gerak (x kanan, z maju) −1..1.
 * m = defleksi 0..1 (dijepit di radius); zona mati `dead` dibuang lalu sisanya direntang lagi ke 0..1 (gerak halus dari tepi zona mati).
 */
export function stickAxes(dx: number, dy: number, radius: number, dead: number): { x: number; z: number; m: number } {
  const len = Math.hypot(dx, dy);
  if (!(len > 1e-6) || !(radius > 0)) return { x: 0, z: 0, m: 0 };
  const m = Math.min(1, len / radius);
  const k = m <= dead ? 0 : (m - dead) / (1 - dead);
  return { x: (dx / len) * k, z: (-dy / len) * k, m };
}

/** Sprint dari joystick: didorong ≥ `at` (pecahan radius) ke arah depan, dalam ±halfDeg dari lurus ke atas. */
export function stickSprint(dx: number, dy: number, radius: number, at: number, halfDeg: number): boolean {
  if (Math.hypot(dx, dy) < radius * at) return false;
  return Math.abs(Math.atan2(dx, -dy)) <= halfDeg * D2R;
}

/** Joystick TETAP: sentuhan dalam `factor` × radius dari pusat alas memegang joystick (sedikit di luar alas tetap kena). */
export function stickGrab(dx: number, dy: number, radius: number, factor: number): boolean {
  return Math.hypot(dx, dy) <= radius * factor;
}

/** Kunci sprint: jari melewati tepi atas joystick sejauh `extra` px (dan tidak melenceng jauh ke samping). */
export function stickLock(dx: number, dy: number, radius: number, extra: number): boolean {
  return -dy >= radius + extra && Math.abs(dx) <= radius;
}

/** Sudut orientasi layar → 0 / 90 / 180 / 270 (screen.orientation.angle; iOS lama: window.orientation −90/0/90/180). */
export function normAngle(a: number): number {
  const r = ((Math.round(a / 90) * 90) % 360 + 360) % 360;
  return Number.isFinite(r) ? r : 0;
}

const Q0 = { c: 1, s: 0 }, Q90 = { c: 0, s: 1 }, Q180 = { c: -1, s: 0 }, Q270 = { c: 0, s: -1 };
/** cos/sin TEPAT untuk sudut layar kelipatan 90° (tanpa sisa 6e-17 dari Math.cos(π/2)). */
function quarter(angleDeg: number): { c: number; s: number } {
  switch (normAngle(angleDeg)) { case 90: return Q90; case 180: return Q180; case 270: return Q270; default: return Q0; }
}

export interface Look { yaw: number; pitch: number }

/**
 * Gyro → kecepatan bidik (rad/s), sumbu LOKAL HP. rotationRate (°/s) dalam koordinat perangkat potret (X kanan, Y atas, Z keluar
 * layar) menurut spesifikasi W3C yang berlaku DAN implementasi Safari/Chrome: alpha = sumbu X, beta = sumbu Y, gamma = sumbu Z.
 * Deskripsi lama (MDN: alpha = Z, beta = X, gamma = Y) SALAH untuk browser sekarang — laporan pengguna 2026-11-30 (video iPhone):
 * HP dimiringkan atas-bawah → pandangan kiri-kanan, HP diputar kiri-kanan → diam.
 * Layar diputar `angle`° berlawanan jarum jam (window.orientation 90 = HP diputar ke kiri): atas-layar = (sin θ, cos θ),
 * kanan-layar = (cos θ, −sin θ) dalam X/Y perangkat.
 *  - yaw   = putaran pada sumbu ATAS layar (aturan tangan kanan: HP diputar ke kiri = positif = menoleh kiri, konvensi game);
 *  - pitch = putaran pada sumbu KANAN layar (tepi atas HP dimiringkan ke arah pemain = menengadah = positif);
 *  - gamma (diputar seperti setir) tidak dipakai di mode lokal.
 */
export function gyroToLook(alphaDeg: number, betaDeg: number, gammaDeg: number, angleDeg: number, out: Look = { yaw: 0, pitch: 0 }): Look {
  void gammaDeg;
  const q = quarter(angleDeg);
  out.yaw = (alphaDeg * q.s + betaDeg * q.c) * D2R;
  out.pitch = (alphaDeg * q.c - betaDeg * q.s) * D2R;
  return out;
}

/**
 * Gyro "ruang pemain" (player space — GyroWiki / JoyShockMapper): kiri-kanan = putaran terhadap sumbu TEGAK dunia (dari gravitasi),
 * diambil dari gabungan sumbu atas-layar & sumbu keluar-layar → HP boleh dipegang tegak, miring ke belakang, atau hampir datar, dan
 * memutar badan/HP tetap memutar pandangan penuh (360°). Besarnya = putaran lokal yaw+roll, dibatasi `relax` × komponen dunia
 * (≈ √2: putaran yang sedikit miring tetap penuh); atas-bawah = putaran sumbu kanan-layar (lokal).
 * upX/upY/upZ = arah ATAS dunia dalam koordinat perangkat (vektor satuan, tanda sudah benar — lihat Gyro.upSign).
 */
export function gyroPlayerLook(alphaDeg: number, betaDeg: number, gammaDeg: number, upX: number, upY: number, upZ: number,
  angleDeg: number, relax: number, out: Look = { yaw: 0, pitch: 0 }): Look {
  const q = quarter(angleDeg);
  const wU = alphaDeg * q.s + betaDeg * q.c, wR = alphaDeg * q.c - betaDeg * q.s;
  const world = wU * (upX * q.s + upY * q.c) + gammaDeg * upZ;
  out.yaw = Math.sign(world) * Math.min(Math.abs(world) * relax, Math.hypot(wU, gammaDeg)) * D2R;
  out.pitch = wR * D2R;
  return out;
}

/**
 * Komponen vektor gravitasi satuan (nx, ny) pada sumbu ATAS layar. OS memutar layar mengikuti HP, jadi selama HP tidak datar sumbu
 * atas-layar selalu condong ke ATAS dunia → tanda komponen ini = konvensi tanda `accelerationIncludingGravity` browser itu
 * (spesifikasi: menunjuk ke atas saat diam; sebagian browser terbalik). Dipakai Gyro untuk mempelajari tanda gravitasi.
 */
export function upAlongScreen(nx: number, ny: number, angleDeg: number): number {
  const q = quarter(angleDeg);
  return nx * q.s + ny * q.c;
}

/** Zona mati lembut untuk kecepatan sudut (rad/s): di bawah `dead` = 0, lalu naik mulus (tanpa lompatan di tepi zona). */
export function softDead(v: number, dead: number): number {
  const a = Math.abs(v);
  if (a <= dead) return 0;
  return Math.sign(v) * (a - dead);
}
