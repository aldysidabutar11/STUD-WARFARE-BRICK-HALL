// src/core/glCheck.ts — pemeriksaan kecil keadaan GL yang dipakai beberapa modul render (ShadowCache, PostFX).
import type * as THREE from 'three';

/** Framebuffer target render ini lengkap (bisa digambar) di perangkat ini? Target harus sudah diinisialisasi (initRenderTarget /
 *  setRenderTarget). Binding lewat state three → pelacakan binding framebuffer three tetap konsisten. */
export function rtComplete(r: THREE.WebGLRenderer, rt: THREE.WebGLRenderTarget): boolean {
  const gl = r.getContext() as WebGL2RenderingContext;
  const fb = (r.properties.get(rt) as { __webglFramebuffer?: WebGLFramebuffer }).__webglFramebuffer;
  if (!fb) return false;
  r.state.bindFramebuffer(gl.FRAMEBUFFER, fb);
  const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
  r.state.bindFramebuffer(gl.FRAMEBUFFER, null);
  return ok;
}

/** Isi dua target HalfFloat/Float berukuran sama identik BIT PER BIT? Dibaca RGBA/FLOAT (selalu sah untuk buffer warna float;
 *  fp16 → fp32 eksak) per pita `rows` baris → memori kecil. Penyangga diisi penanda berbeda sebelum tiap baca → baca yang gagal
 *  pasti terhitung beda (bukan dua nol yang kebetulan sama). nanEq: dua NaN dianggap sama walau muatannya beda (operasi IEEE tidak
 *  bercabang menurut muatan NaN; penanda lalu angka hingga yang mustahil dari fp16 agar tetap terdeteksi). */
export function sameFloatPixels(r: THREE.WebGLRenderer, a: THREE.WebGLRenderTarget, b: THREE.WebGLRenderTarget, rows = 64,
  nanEq = false): boolean {
  const gl = r.getContext() as WebGL2RenderingContext, w = a.width, h = a.height;
  if (b.width !== w || b.height !== h || w < 1 || h < 1) return false;
  const fa = new Float32Array(w * rows * 4), fb = new Float32Array(w * rows * 4);
  const ua = new Uint32Array(fa.buffer), ub = new Uint32Array(fb.buffer);
  const isNaN32 = (u: number) => (u & 0x7f800000) === 0x7f800000 && (u & 0x7fffff) !== 0;
  for (let y = 0; y < h; y += rows) {
    const n = Math.min(rows, h - y), len = w * n * 4;
    if (nanEq) { ua.fill(0x7f7fffff); ub.fill(0x7f7ffffe); } else { ua.fill(0x7fc00001); ub.fill(0x7fc00002); }
    r.setRenderTarget(a); gl.readPixels(0, y, w, n, gl.RGBA, gl.FLOAT, fa);
    r.setRenderTarget(b); gl.readPixels(0, y, w, n, gl.RGBA, gl.FLOAT, fb);
    for (let i = 0; i < len; i++) if (ua[i] !== ub[i] && !(nanEq && isNaN32(ua[i]) && isNaN32(ub[i]))) return false;
  }
  return true;
}
