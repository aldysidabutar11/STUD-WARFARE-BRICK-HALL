// src/entities/reloadPose.ts — pose reload (combat/reloadAnim) dalam RUANG MODEL senjata: titik tangan kiri, benda reload (magazen /
// kotak sabuk / selongsong / klip) & bagian bergerak (slide terkunci, bolt, tutup pengumpan M249, laras patah S686). Satu sumber untuk
// Viewmodel (FPS), BlockyCharacter (TPS R6) & VennyRig (IK tangan kiri) → tangan, benda & senjata selalu sepakat. Tanpa alokasi per frame.
import * as THREE from 'three';
import { XCFG } from '../config/extraConfig';
import type { MovingPart, WeaponModel } from '../combat/modelKit';
import { AN, MS, newSample, sampleTimeline, timelineOf, type ChargeKind, type ReloadSample, type Timeline } from '../combat/reloadAnim';

/** Tuas kokang (ruang model) per jenis: kanan receiver (AK), kiri depan (HK / FAL / SCAR), gagang-T belakang (AR-15), atas (di bawah
 *  gagang angkat). Bolt = kenop bagian bergerak (dihitung dari geometrinya); bullpup: tuas lebih ke depan. */
const CHARGE_AT: Readonly<Record<ChargeKind, readonly [number, number, number]>> = {
  side: [0.15, 0.27, -0.22], left: [-0.15, 0.31, -0.5], rear: [0, 0.37, 0.22], top: [0, 0.38, -0.12],
  bolt: [0.26, 0.28, 0.16], slide: [0, 0.3, 0.05], none: [0, 0.3, -0.2],
};
const BULLPUP_CHARGE_DZ = -0.28;
/** Tepi depan-kiri tutup pengumpan (M249) relatif engselnya, sebelum diputar (tangan di sisi kiri, tidak menutupi layar). */
const COVER_HANDLE = new THREE.Vector3(-0.16, 0.02, -0.7);
const KNOB = new WeakMap<MovingPart, THREE.Vector3>();
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _o = new THREE.Vector3(), _e = new THREE.Euler();

/** Pose bagian bergerak saat reload (p 0..1): slide terkunci di belakang, bolt diangkat lalu ditarik, tutup diangkat, laras dipatahkan. */
export function posePart(o: THREE.Object3D, pt: MovingPart, p: number) {
  o.position.copy(pt.pivot); o.rotation.set(0, 0, 0);
  if (p <= 0) return;
  if (pt.kind === 'slide') o.position.z += pt.travel * p;
  else if (pt.kind === 'bolt') {
    o.rotation.z = XCFG.viewmodel.boltLift * Math.min(1, p / 0.4);
    o.position.z += pt.travel * Math.max(0, (p - 0.4) / 0.6);
  } else if (pt.kind === 'cover') o.rotation.x = pt.travel * p;
  else if (pt.kind === 'break') o.rotation.x = -pt.travel * p;
}

/** Titik pada bagian bergerak (lokal terhadap engsel/pivotnya) setelah pose posePart(p) → ruang model. */
function onPart(pt: MovingPart, p: number, local: THREE.Vector3, out: THREE.Vector3) {
  out.copy(local);
  if (pt.kind === 'bolt') {
    out.applyEuler(_e.set(0, 0, XCFG.viewmodel.boltLift * Math.min(1, p / 0.4)));
    out.z += pt.travel * Math.max(0, (p - 0.4) / 0.6);
  } else if (pt.kind === 'cover') out.applyEuler(_e.set(pt.travel * p, 0, 0));
  else if (pt.kind === 'break') out.applyEuler(_e.set(-pt.travel * p, 0, 0));
  else if (pt.kind === 'slide') out.z += pt.travel * p;
  return out.add(pt.pivot);
}

export class ReloadPose {
  readonly s: ReloadSample = newSample();
  /** Timeline aktif (null = tidak reload). */
  tl: Timeline | null = null;
  active = false;
  /** Titik tangan kiri (ruang model). */
  readonly hand = new THREE.Vector3();
  /** 0 = tangan di pegangan diam (lengan FPS pakai arah diamnya) … 1 = tangan pergi ke jangkar lain (lengan menuju siku maya). */
  away = 0;
  /** Titik pasang benda reload (ruang model) & apakah tampil. */
  readonly item = new THREE.Vector3();
  itemOn = false;
  /** Magazen / kotak sabuk sedang di luar senjata → senjata pakai geometri tanpa magazen. */
  noMag = false;
  /** Bagian bergerak 0..1. */
  p = 0;
  /** solve() sudah dipanggil sejak sample() terakhir. */
  solved = false;

  /** Langkah 1: sampel timeline (gaya & tuas dari model, reload kosong / taktis). false = tidak reload / model tanpa benda reload. */
  sample(m: WeaponModel | null | undefined, u: number, empty: boolean): boolean {
    this.active = !!m && !!m.item && u >= 0;
    this.solved = false;
    if (!this.active) { this.tl = null; this.itemOn = false; this.noMag = false; this.p = 0; this.away = 0; return false; }
    this.tl = timelineOf(m!.style, m!.charge, empty);
    sampleTimeline(this.tl, u, this.s);
    this.p = this.s.p;
    return true;
  }

  /** Langkah 2 (sesudah sample): titik tangan & benda di ruang model. vest = jangkar rompi (ruang model, dari konsumen). */
  solve(m: WeaponModel, vest: THREE.Vector3) {
    const s = this.s, it = m.item!;
    this.solved = true;
    this.anchor(m, s.hA, s.oA, vest, _a); this.anchor(m, s.hB, s.oB, vest, _b);
    this.hand.lerpVectors(_a, _b, s.t);
    const wa = s.hA === AN.REST ? 0 : 1, wb = s.hB === AN.REST ? 0 : 1;
    this.away = wa + (wb - wa) * s.t;
    this.itemOn = s.m !== MS.SEATED && s.m !== MS.GONE;
    this.noMag = it.inGun && s.m !== MS.SEATED;
    if (s.m === MS.HAND_OLD || s.m === MS.HAND_NEW) this.item.copy(this.hand).sub(it.grip);
    else this.item.copy(it.pivot).addScaledVector(it.axis, s.x * it.len);
  }

  /** Titik benda tepat sebelum dilepas (cue DROP): dari tangan (keadaan sebelumnya HAND_OLD) atau dari lubangnya; EJECT = terpasang. */
  dropPoint(m: WeaponModel, fromHand: boolean, eject: boolean, out: THREE.Vector3) {
    const it = m.item!;
    if (eject) return out.copy(it.pivot);
    if (fromHand) return out.copy(this.hand).sub(it.grip);
    return out.copy(it.pivot).addScaledVector(it.axis, this.s.x * it.len);
  }

  private anchor(m: WeaponModel, h: number, o: readonly number[], vest: THREE.Vector3, out: THREE.Vector3) {
    const it = m.item!, s = this.s, pt = m.part;
    if (h === AN.MAG) out.copy(it.pivot).addScaledVector(it.axis, s.x * it.len).add(it.grip);
    else if (h === AN.VEST) out.copy(vest);
    else if (h === AN.CHARGE) {
      if (m.charge === 'bolt' && pt?.kind === 'bolt') {
        let k = KNOB.get(pt);
        if (!k) {
          if (!pt.geometry.boundingBox) pt.geometry.computeBoundingBox();
          k = new THREE.Vector3(pt.geometry.boundingBox!.max.x - 0.04, 0, 0);
          KNOB.set(pt, k);
        }
        onPart(pt, s.p, k, out);
      } else {
        const c = CHARGE_AT[m.charge];
        out.set(c[0], c[1], c[2] + (m.style === 'bullpup' ? BULLPUP_CHARGE_DZ : 0));
      }
    } else if (h === AN.COVER && pt?.kind === 'cover') onPart(pt, s.p, COVER_HANDLE, out);
    else if (pt?.kind === 'break') onPart(pt, s.p, _o.copy(m.leftHand).sub(pt.pivot), out);   // tangan di forend ikut laras
    else out.copy(m.leftHand);
    return out.add(_o.set(o[0], o[1], o[2]));
  }
}
