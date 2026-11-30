// src/ui/appIcon.ts — ikon "Tambahkan ke Layar Utama" (iPhone/iPad) dilukis PROSEDURAL di kanvas saat boot (aturan proyek: tanpa
// file gambar). iOS membaca <link rel="apple-touch-icon"> ketika pengguna menambahkan game ke Layar Utama; tanpa ikon iOS memakai
// tangkapan layar halaman. Gaya = logo menu: bata emas ber-stud di latar gelap + "SW".
import { canvasFont } from './fonts';

export function installAppIcon(): void {
  if (typeof document === 'undefined' || document.querySelector('link[rel="apple-touch-icon"]')) return;
  const N = 180, c = document.createElement('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d');
  if (!g) return;
  // latar: gradien cokelat gelap (iOS membulatkan sudut sendiri)
  const bg = g.createLinearGradient(0, 0, 0, N);
  bg.addColorStop(0, '#2a1a0c'); bg.addColorStop(1, '#0e0804');
  g.fillStyle = bg; g.fillRect(0, 0, N, N);
  // bata emas 2 × 2 stud
  const bx = 34, by = 70, bw = 112, bh = 70;
  const gold = g.createLinearGradient(0, by, 0, by + bh);
  gold.addColorStop(0, '#ffd84a'); gold.addColorStop(1, '#c8901c');
  g.fillStyle = gold; g.fillRect(bx, by, bw, bh);
  g.fillStyle = 'rgba(0,0,0,0.22)'; g.fillRect(bx, by + bh - 10, bw, 10);            // bayang bawah bata
  for (const sx of [bx + 28, bx + bw - 28]) {
    g.fillStyle = '#e8b52c'; g.fillRect(sx - 17, by - 14, 34, 16);                   // badan stud
    g.beginPath(); g.ellipse(sx, by - 14, 17, 6, 0, 0, Math.PI * 2); g.fillStyle = '#ffe27a'; g.fill();   // tutup stud
  }
  // "SW" di muka bata
  g.fillStyle = '#2a1606';
  g.font = canvasFont(46, 900);
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('SW', N / 2, by + bh / 2);
  const link = document.createElement('link');
  link.rel = 'apple-touch-icon';
  try { link.href = c.toDataURL('image/png'); } catch { return; }
  document.head.appendChild(link);
}
