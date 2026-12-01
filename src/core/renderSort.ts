// src/core/renderSort.ts — urutan gambar objek OPAQUE: painterSortStable three.js r186 persis (groupOrder → renderOrder →
// id material → varian material (instanced/skinned) → z → id objek), kecuali kunci material boleh "virtual": mesh dengan
// userData.sortMatId diurutkan seolah memakai material ber-id itu. Dipasang lewat renderer.setOpaqueSort (Engine, CharPreview).
// Alasan: bagian tubuh karakter balok kini berbagi SATU material (BlockyCharacter.shared — hemat pergantian material). Tanpa kunci
// virtual, bagian-bagian se-material diurutkan menurut jarak (z) → urutan antar bagian ikut berubah mengikuti kamera → piksel yang
// kedalamannya kembar (muka koplanar antar bagian; depth buffer 24 bit) dimenangkan bagian lain & bisa berkedip (terukur A/B: puluhan
// sampai ratusan byte beda per frame). sortMatId = id material per bagian yang dulu dipakai → urutan gambar SAMA PERSIS dengan dulu.

/** Bagian render item three (WebGLRenderLists) yang dibaca pembanding. */
export interface SortItem {
  id: number;
  object: { userData: Record<string, unknown> };
  material: { id: number };
  materialVariant: number;
  groupOrder: number;
  renderOrder: number;
  z: number;
}

function matKey(it: SortItem): number {
  const v = it.object.userData.sortMatId;
  return typeof v === 'number' ? v : it.material.id;
}

export function opaqueSort(a: SortItem, b: SortItem): number {
  if (a.groupOrder !== b.groupOrder) return a.groupOrder - b.groupOrder;
  if (a.renderOrder !== b.renderOrder) return a.renderOrder - b.renderOrder;
  const ma = matKey(a), mb = matKey(b);
  if (ma !== mb) return ma - mb;
  if (a.materialVariant !== b.materialVariant) return a.materialVariant - b.materialVariant;
  if (a.z !== b.z) return a.z - b.z;
  return a.id - b.id;
}
