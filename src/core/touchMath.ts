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

/** Kunci sprint: jari melewati tepi atas joystick sejauh `extra` px (dan tidak melenceng jauh ke samping). */
export function stickLock(dx: number, dy: number, radius: number, extra: number): boolean {
  return -dy >= radius + extra && Math.abs(dx) <= radius;
}

/** Sudut orientasi layar → 0 / 90 / 180 / 270 (screen.orientation.angle; iOS lama: window.orientation −90/0/90/180). */
export function normAngle(a: number): number {
  const r = ((Math.round(a / 90) * 90) % 360 + 360) % 360;
  return Number.isFinite(r) ? r : 0;
}

/**
 * Gyro → kecepatan bidik (rad/s). rotationRate (derajat/detik, sumbu perangkat potret): beta = sumbu X (kanan), gamma = sumbu Y
 * (atas), alpha = sumbu Z (keluar layar). Layar diputar `angle` derajat berlawanan jarum jam (screen.orientation.angle):
 * sumbu kanan-layar = (cos θ, −sin θ), atas-layar = (sin θ, cos θ) dalam koordinat perangkat.
 *  - yaw  = putaran pada sumbu ATAS layar (HP diputar ke kiri seperti memutar kamera → pandangan ke kiri = yaw positif, sama dengan
 *           konvensi game: yaw bertambah = menoleh kiri);
 *  - pitch = putaran pada sumbu KANAN layar (tepi atas HP dimiringkan ke arah pemain = kamera menengadah = pitch positif).
 */
export function gyroToLook(alphaDeg: number, betaDeg: number, gammaDeg: number, angleDeg: number): { yaw: number; pitch: number } {
  void alphaDeg;
  const th = normAngle(angleDeg) * D2R, c = Math.cos(th), s = Math.sin(th);
  const right = betaDeg * c - gammaDeg * s, up = betaDeg * s + gammaDeg * c;
  return { yaw: up * D2R, pitch: right * D2R };
}

/** Zona mati lembut untuk kecepatan sudut (rad/s): di bawah `dead` = 0, lalu naik mulus (tanpa lompatan di tepi zona). */
export function softDead(v: number, dead: number): number {
  const a = Math.abs(v);
  if (a <= dead) return 0;
  return Math.sign(v) * (a - dead);
}
