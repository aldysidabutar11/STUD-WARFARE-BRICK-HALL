// src/entities/Viewmodel.ts — lengan + senjata FPS di scene terpisah (GDD §9.1, §7.4)
import * as THREE from 'three';
import { c4Model } from '../combat/C4Bomb';
import { XCFG } from '../config/extraConfig';
import { SCOPES, type ScopeId, type WeaponId } from '../config/weaponsData';
import { MELEE_SHAPE, PLACEHOLDER_GEO, VM_SCALE, VM_WEAPON_MATERIAL, createOpticMesh, flashbangModel, grenadeModel, knifeModel, meleeModel,
  weaponModel, type WeaponModel } from '../combat/WeaponModels';
import type { MeleeId } from '../config/weaponsExtra';
import { skinMat } from '../combat/skinMaterial';
import type { WeaponSkinId } from '../combat/weaponSkins';
import { TRAIL_WINDOW, VM_SLASH_A, VM_SLASH_B, VM_STAB, sampleKeys } from './knifeAnim';
import type { Held } from '../combat/Slots';
import { CFG } from '../config/gameConfig';
import { Spring, damp, moveFeel } from './moveFeel';
import type { Team } from './BlockyCharacter';
import { sleeveTexture, type Variant } from './CharacterArt';
import { isSkin } from './variants';
import { skinFps } from './skins';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { CUE, MS, cuesBetween, type ReloadCue } from '../combat/reloadAnim';
import { ReloadPose, posePart } from './reloadPose';

/** UV balok diskalakan ke ukuran sisinya (1 ulangan tiap `tile` unit) → tekstur lengan tidak melar di balok panjang.
 *  Urutan sisi BoxGeometry: px, nx (u=z, v=y) · py, ny (u=x, v=z) · pz, nz (u=x, v=y); 4 verteks per sisi. */
function tileUV(geo: THREE.BufferGeometry, sx: number, sy: number, sz: number, tile: number) {
  const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
  const dims: [number, number][] = [[sz, sy], [sz, sy], [sx, sz], [sx, sz], [sx, sy], [sx, sy]];
  for (let f = 0; f < 6; f++) for (let i = 0; i < 4; i++) { const k = f * 4 + i; uv.setXY(k, uv.getX(k) * dims[f][0] / tile, uv.getY(k) * dims[f][1] / tile); }
  return geo;
}

const V = XCFG.viewmodel, FV = XCFG.feel.vm;
const D2R = THREE.MathUtils.degToRad;
const KN = XCFG.knife;
// Pisau FPS: kepalan (tangan + pisau) diposisikan keyframe di ruang pivot (pose pinggul senapan) sehingga selalu tampak di
// layar; lengan bawah = balok yang direntangkan dari pergelangan ke bahu tetap di luar layar (kanan-bawah).
const K_HAND = [-0.05, 0.08, 0.12] as const;                 // genggaman diam (kamera ≈ 0.27, −0.22, −0.50)
const K_DIR = new THREE.Vector3(-0.2, 0.32, -0.92).normalize(); // arah bilah diam: maju, naik, sedikit ke tengah
const K_ROLL = D2R(-35);                                      // putar bilah: sisi tajam ke kiri-bawah, muka bilah terlihat
const K_SHOULDER = new THREE.Vector3(0.13, -0.32, 0.67);      // bahu (kamera ≈ 0.45, −0.62, 0.05)
const K_CUFF = new THREE.Vector3(0.026, -0.03, 0.075);        // pergelangan di belakang kepalan (lokal kepalan)
const _zAx = new THREE.Vector3(0, 0, 1), _qa = new THREE.Quaternion(), _qr = new THREE.Quaternion(), _eu = new THREE.Euler();
const _w = new THREE.Vector3(), _d = new THREE.Vector3(), _h = new THREE.Vector3(), _pv = new THREE.Vector3(), _m4 = new THREE.Matrix4();
const _inv = new THREE.Matrix4(), _e = new THREE.Vector3();
const TR_N = KN.trail.samples;
// reload realistis (combat/reloadAnim + entities/reloadPose): lengan kiri dari tangan menuju siku maya di bawah layar — TETAP di ruang
// kamera (= pose pinggul + VM_ELBOW) walau senjata dimiringkan; lengan kanan menuju siku kanan maya (arah diamnya, juga tetap di ruang
// kamera) → saat senjata diputar, lengan bawah kanan tidak ikut berputar menutupi magazen. Kantong magazen di rompi (ruang model
// senjata: ±(−0.33, −0.45, 0.23) dari genggaman = di bawah-kiri layar), panjang lengan diam
const VM_ELBOW = new THREE.Vector3(-0.25, -0.75, 0.15);
const ELBOW_R = 0.6;
/** Magazen di gagang (pistol, MP7/UZI): siku kanan digeser ke kanan selama reload → lengan bawah tidak menutupi magazen yang keluar. */
const ELBOW_R_GRIP_DX = 0.32;
const VEST_VM = new THREE.Vector3(-1.3, -1.8, 0.9);
const ARM_L_LEN = 0.4;

export interface VmState {
  ads: number;          // 0..1 (easing transisi ADS)
  sprint: boolean; reload: number; // reload progres 0..1 atau −1
  speed: number; stepInterval: number; grounded: boolean;
  mouseDx: number; mouseDy: number;
  held: Held;           // benda di tangan: senapan / pisau / granat / kosong (setelah melempar)
  melee: number;        // progres pukulan popor 0..1, −1 bila tidak
  knife?: number;       // progres serangan pisau 0..1, −1 bila tidak
  knifeStab?: boolean;  // tusuk (false = tebas)
  knifeAlt?: boolean;   // tebasan balik (kiri → kanan)
  equip?: number;       // sisa animasi angkat 1..0
  cooking?: boolean; overhand?: boolean; // granat: sedang memasak (tangan ditarik ke belakang/atas atau ke bawah)
  /** Kokang pompa/bolt setelah tembakan 0..1 (−1 = tidak). shell = reload per selongsong (reload = siklus tiap selongsong). */
  cycle?: number; shell?: boolean;
  /** Reload dimulai dengan magazen kosong → variasi kokang tuas / bolt / lepas slide (combat/reloadAnim). */
  reloadEmpty?: boolean;
  /** Magazen senjata di tangan kosong: slide pistol tertahan di belakang (slide lock) sampai reload melepasnya. */
  magEmpty?: boolean;
  /** Opsional (pemain): kecepatan lokal kamera (kanan, maju, atas) & fase langkah — inersia + bob sinkron langkah. */
  vx?: number; vz?: number; vy?: number; stepPhase?: number;
}

export class Viewmodel {
  readonly root = new THREE.Group();
  private pivot = new THREE.Group();     // offset pose
  private rifle = new THREE.Group();     // senapan + dua lengan + muzzle flash
  private knifeRig = new THREE.Group();  // wadah: kepalan + pisau (keyframe) & lengan bawah (direntang ke bahu)
  private knifeMesh: THREE.Mesh;
  private fist = new THREE.Group();
  private kSleeve: THREE.Mesh;
  private qRest = new THREE.Quaternion();
  private kv = [0, 0, 0, 0, 0, 0];
  // jejak kilatan bilah: cincin sampel ujung & tengah bilah (ruang kamera viewmodel), pita aditif memudar
  private trail: THREE.Mesh;
  private trailPos = new Float32Array(TR_N * 2 * 3);
  private trailCol = new Float32Array(TR_N * 2 * 4);
  private trTip = Array.from({ length: TR_N }, () => new THREE.Vector3());
  private trMid = Array.from({ length: TR_N }, () => new THREE.Vector3());
  private trAge = new Float32Array(TR_N).fill(99);
  private trHead = 0;
  private nadeRig = new THREE.Group();   // granat / flashbang + lengan kanan
  private nadeMesh: THREE.Mesh | null = null;
  private cookW = 0;
  private gun: THREE.Mesh;
  private optic: THREE.Mesh | null = null;
  /** Bagian bergerak senjata aktif (pompa / bolt / slide) & model aktif. */
  private part: THREE.Mesh;
  private model: WeaponModel | null = null;
  private armR!: THREE.Group;
  private armL!: THREE.Group;
  /** Reload realistis: pose (ruang model), benda di tangan / lubangnya (anak senjata), benda yang jatuh keluar layar (ruang root). */
  private readonly rp = new ReloadPose();
  private vmItem: THREE.Mesh;
  private vmFall: THREE.Mesh;
  private readonly fallV = new THREE.Vector3();
  private readonly fallW = new THREE.Vector3();
  private fallT = -1;
  private lastU = -1;
  private lastM: number = MS.SEATED;
  private readonly cueBuf: ReloadCue[] = [];
  private armLSleeve!: THREE.Mesh;
  private slideLocked = false;
  private readonly armLRestQ = new THREE.Quaternion();
  private readonly armLRestDir = new THREE.Vector3(0, 0, 1);
  private readonly armRRestQ = new THREE.Quaternion();
  private readonly armRRestDir = new THREE.Vector3(0, 0, 1);
  private slideT = 0;
  private shellW = 0;
  private flash: THREE.Group;
  private flashT = 0;
  readonly muzzleLocal = new THREE.Vector3();
  private sightH: number = SCOPES.iron.sightHeight;
  private sprintT = 0;
  private bobT = 0;
  private swayX = 0; private swayY = 0;
  private kick = 0;
  /** Pengali bob/sway/inersia dari pengaturan "Gerak kamera" (0..1). */
  bobScale = 1;
  private bobW = 0;                                   // berat bob (memudar halus saat berhenti)
  private lagX = new Spring(FV.omega, FV.zeta);       // inersia: senjata tertinggal saat bergerak/berhenti
  private lagZ = new Spring(FV.omega, FV.zeta);
  private lagR = new Spring(FV.omega, FV.zeta);
  private lagY = new Spring(FV.omega, FV.zeta);
  private landS = new Spring(FV.land.omega, FV.land.zeta);
  private idleT = Math.random() * 10; private idleW = 0;
  // lengan mengikuti kostum tim (CharacterArt): Biru = lengan baju biru + pelindung hitam; Merah = kulit + balutan kain
  private sleeveMat = new THREE.MeshLambertMaterial();
  private cuffMat = new THREE.MeshLambertMaterial();
  private gloveMat = new THREE.MeshLambertMaterial({ color: XCFG.rig.colors.glove });
  private fingerMat = new THREE.MeshLambertMaterial({ color: XCFG.rig.colors.finger });

  /** Bagian lengan FPS (balok) yang dibulatkan saat kostum Venny (model realistis) — geometri asli disimpan untuk kembali. */
  private readonly armParts: { mesh: THREE.Mesh; box: THREE.BufferGeometry; round: THREE.BufferGeometry | null }[] = [];
  private rounded = false;

  constructor(scene: THREE.Scene, team: Team) {
    this.setOutfit(team);
    scene.add(this.root);
    this.root.add(this.pivot);
    this.pivot.add(this.rifle, this.knifeRig, this.nadeRig);
    // Bomb Mission: C4 di tangan (tombol 6 / saat menanam) — senjata disimpan
    const c4 = c4Model().group; c4.scale.setScalar(0.3); c4.position.set(-0.12, 0, 0);
    this.bombRig.add(c4); this.bombRig.visible = false; this.pivot.add(this.bombRig);
    this.gun = new THREE.Mesh(PLACEHOLDER_GEO, VM_WEAPON_MATERIAL);
    this.gun.scale.setScalar(VM_SCALE);
    this.rifle.add(this.gun);
    this.part = new THREE.Mesh(PLACEHOLDER_GEO, VM_WEAPON_MATERIAL);
    this.part.visible = false;
    this.gun.add(this.part);
    this.vmItem = new THREE.Mesh(PLACEHOLDER_GEO, VM_WEAPON_MATERIAL);
    this.vmItem.visible = false; this.gun.add(this.vmItem);
    this.vmFall = new THREE.Mesh(PLACEHOLDER_GEO, VM_WEAPON_MATERIAL);
    this.vmFall.visible = false; this.vmFall.frustumCulled = false; this.root.add(this.vmFall);
    // lengan blocky: sarung tangan (jari kulit di ujung) di grip/handguard, manset/balutan, lengan menjauh ke bawah layar
    const arm = (len: number, hand: THREE.Vector3, dir: THREE.Vector3) => {
      const g = new THREE.Group();
      const glove = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.09, 0.11), this.gloveMat);
      const fingers = new THREE.Mesh(new THREE.BoxGeometry(0.094, 0.06, 0.035), this.fingerMat);
      fingers.position.set(0, -0.012, -0.06);
      const cuff = new THREE.Mesh(new THREE.BoxGeometry(0.112, 0.112, 0.1), this.cuffMat);
      cuff.position.z = 0.11;
      const sleeve = new THREE.Mesh(tileUV(new THREE.BoxGeometry(0.1, 0.1, len), 0.1, 0.1, len, 0.1), this.sleeveMat);
      sleeve.position.z = len / 2 + 0.05;
      g.add(glove, fingers, cuff, sleeve);
      g.position.copy(hand);
      g.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir.normalize());
      return g;
    };
    const armR = this.armR = arm(0.42, new THREE.Vector3(0.0, -0.07, 0.02), new THREE.Vector3(0.22, -0.72, 0.3));
    const armL = this.armL = arm(ARM_L_LEN, new THREE.Vector3(-0.02, -0.03, -0.3), new THREE.Vector3(-0.2, -0.8, 0.18));
    this.armLSleeve = armL.children[3] as THREE.Mesh;   // glove, fingers, cuff, sleeve — lengan direntang saat reload
    this.rifle.add(armR, armL);
    // pisau: kepalan menggenggam gagang — punggung tangan di kanan, 4 jari melingkar di kiri, telapak di bawah, jempol di
    // atas menekan ke pelindung; pommel menyembul di belakang; manset & lengan bawah turun ke siku (kanan-bawah layar)
    this.knifeMesh = new THREE.Mesh(knifeModel(), VM_WEAPON_MATERIAL);
    this.knifeMesh.scale.setScalar(KN.vmScale);
    const fist = this.fist;
    this.qRest.setFromUnitVectors(new THREE.Vector3(0, 0, -1), K_DIR).multiply(new THREE.Quaternion().setFromAxisAngle(_zAx, K_ROLL));
    const B = (w: number, h: number, d: number, x: number, y: number, z: number, m: THREE.Material) => {
      const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); return b;
    };
    fist.add(this.knifeMesh,
      B(0.042, 0.084, 0.088, 0.039, -0.002, -0.008, this.gloveMat),                        // punggung tangan
      B(0.1, 0.022, 0.088, 0.01, -0.044, -0.008, this.gloveMat),                           // telapak di bawah gagang
      ...[-0.042, -0.02, 0.002, 0.024].map(z => B(0.024, 0.046, 0.02, -0.028, -0.014, z, this.fingerMat)), // jari melingkar
      B(0.022, 0.022, 0.052, -0.022, 0.032, -0.046, this.fingerMat),                      // jempol
      B(0.074, 0.088, 0.036, 0.026, -0.03, 0.058, this.cuffMat));                           // manset
    this.kSleeve = B(0.08, 0.08, 1, 0, 0, 0, this.sleeveMat);
    tileUV(this.kSleeve.geometry, 0.08, 0.08, 0.3, 0.1);                             // lengan bawah (panjang diatur tiap frame)
    this.knifeRig.add(fist, this.kSleeve);
    this.animKnife(-1, false, false);
    // jejak kilatan (indeks pita: tiap pasangan sampel → 2 segitiga)
    const tg = new THREE.BufferGeometry();
    tg.setAttribute('position', new THREE.BufferAttribute(this.trailPos, 3).setUsage(THREE.DynamicDrawUsage));
    tg.setAttribute('color', new THREE.BufferAttribute(this.trailCol, 4).setUsage(THREE.DynamicDrawUsage));
    const idx: number[] = [];
    for (let i = 0; i < TR_N - 1; i++) { const a = i * 2, b = a + 2; idx.push(a, a + 1, b, a + 1, b + 1, b); }
    tg.setIndex(idx);
    this.trail = new THREE.Mesh(tg, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false,
      blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
    this.trail.frustumCulled = false; this.trail.visible = false; this.trail.renderOrder = 2;
    this.root.add(this.trail);
    const nade = this.nadeMesh = new THREE.Mesh(grenadeModel(), VM_WEAPON_MATERIAL);
    nade.scale.setScalar(VM_SCALE); nade.position.set(0, 0.03, -0.02);
    this.nadeRig.add(nade, arm(0.44, new THREE.Vector3(0.0, -0.035, 0.03), new THREE.Vector3(0.24, -0.7, 0.32)));
    // semua balok lengan/kepalan (bukan senjata) → daftar yang bisa dibulatkan untuk Venny
    const mats = new Set<THREE.Material>([this.sleeveMat, this.cuffMat, this.gloveMat, this.fingerMat]);
    for (const g of [this.rifle, this.fist, this.nadeRig]) g.traverse(o => {
      if (o instanceof THREE.Mesh && mats.has(o.material as THREE.Material) && o.geometry instanceof THREE.BoxGeometry) {
        this.armParts.push({ mesh: o, box: o.geometry, round: null });
      }
    });
    this.applyRound(this.wantRound);
    this.nadeRig.position.set(-0.04, 0.02, 0.12);
    this.knifeRig.visible = false; this.nadeRig.visible = false;
    // muzzle flash: dua quad silang aditif + balok emissive
    const fm = new THREE.MeshBasicMaterial({ color: 0xffc060, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    this.flash = new THREE.Group();
    const q1 = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.16), fm);
    const q2 = q1.clone(); q2.rotation.y = Math.PI / 2;
    const q3 = new THREE.Mesh(new THREE.PlaneGeometry(0.1, 0.1), fm); q3.rotation.x = Math.PI / 2;
    this.flash.add(q1, q2, q3);
    this.flash.visible = false;
    this.rifle.add(this.flash);
    const hemi = new THREE.HemisphereLight(0xfff1dd, 0x4a2e1c, 1.6);
    const dir = new THREE.DirectionalLight(0xffe0b5, 1.2); dir.position.set(1, 2, 1);
    scene.add(hemi, dir);
    this.root.visible = false;
  }

  /** Kostum lengan FPS = tim + varian (juga dipakai killcam untuk lengan pembunuh): Biru pria baju biru, Biru wanita loreng +
   *  manset rajut navy, Merah kulit + balutan; Venny lengan bawah kulit (kaus lengan pendek) + sarung tangan tanpa jari, manset =
   *  tali pergelangan hitam (Biru) / perban kasa (Merah), jari warna kulitnya. */
  setOutfit(team: Team, variant: Variant = 'm') {
    if (isSkin(variant)) {                     // karakter operator: warna lengan/manset/sarung tangan/jari dari desainnya
      const f = skinFps(variant);
      this.sleeveMat.map = sleeveTexture(false); this.sleeveMat.color.setHex(f.sleeve);
      this.cuffMat.color.setHex(f.cuff); this.gloveMat.color.setHex(f.glove); this.fingerMat.color.setHex(f.finger);
      this.applyRound(false);
      return;
    }
    const C = XCFG.rig.colors, camoOn = team === 'blue' && variant === 'f', venny = variant === 'v';
    this.sleeveMat.map = sleeveTexture(camoOn);
    this.sleeveMat.color.setHex(camoOn ? 0xffffff : venny ? C.venny.skin : team === 'blue' ? C.blue.shirt : C.skin);
    this.cuffMat.color.setHex(camoOn ? C.blueF.knit : venny ? (team === 'blue' ? C.venny.glove : C.venny.bandage)
      : team === 'blue' ? C.blue.gear : C.red.wrap);
    this.gloveMat.color.setHex(venny ? C.venny.glove : C.glove);
    this.fingerMat.color.setHex(venny ? C.venny.finger : C.finger);
    this.applyRound(venny);
  }
  private wantRound = false;

  /** Venny: lengan bawah, manset, kepalan & jari jadi balok membulat (halus, serasi dengan model realistisnya). Lengan Venny
   *  berwarna kulit polos (tanpa loreng) → UV RoundedBoxGeometry bawaan cukup. Dipanggil juga sebelum lengan dibuat (konstruktor). */
  private applyRound(on: boolean) {
    this.wantRound = on;
    if (!this.armParts.length || on === this.rounded) return;
    this.rounded = on;
    for (const p of this.armParts) {
      if (on && !p.round) {
        const q = (p.box as THREE.BoxGeometry).parameters;
        p.round = new RoundedBoxGeometry(q.width, q.height, q.depth, 3, Math.min(q.width, q.height, q.depth) * 0.45);
      }
      p.mesh.geometry = on ? p.round! : p.box;
    }
  }

  private key = '';
  private meleeId: MeleeId = 'knife';
  private meleeSkin: WeaponSkinId | null = null;
  private fragMat: THREE.Material = VM_WEAPON_MATERIAL;
  private flashMat: THREE.Material = VM_WEAPON_MATERIAL;

  /** Senjata jarak dekat di kepalan (model, skala, titik jejak kilatan) + skinnya. */
  setMelee(id: MeleeId, skin: WeaponSkinId | null = null) {
    if (id === this.meleeId && skin === this.meleeSkin) return;
    if (id !== this.meleeId) {
      this.meleeId = id;
      this.knifeMesh.geometry = meleeModel(id);
      this.knifeMesh.scale.setScalar(MELEE_SHAPE[id].vmScale);
    }
    this.meleeSkin = skin;
    this.knifeMesh.material = skinMat(skin, true);
  }

  /** Skin K-400 & flashbang di tangan (dipakai saat benda lempar dipegang). */
  setNadeSkins(frag: WeaponSkinId | null, flash: WeaponSkinId | null) {
    this.fragMat = skinMat(frag, true); this.flashMat = skinMat(flash, true);
  }

  /** Senjata api di tangan (model + optik + skin). No-op bila tidak berubah (dipanggil tiap frame). */
  setWeapon(id: WeaponId, scope: ScopeId, skin: WeaponSkinId | null = null) {
    const key = `${id}|${scope}|${skin ?? ''}`;
    if (this.key === key) return;
    this.key = key;
    const m = this.model = weaponModel(id, scope === 'iron');
    const mat = skinMat(skin, true);
    this.gun.material = mat; this.part.material = mat; this.vmItem.material = mat;
    this.gun.geometry = m.vmGeometry;
    this.vmItem.visible = false;
    if (m.item) this.vmItem.geometry = m.item.geometry;
    this.lastU = -1; this.lastM = MS.SEATED;
    // bagian bergerak (pompa / bolt / slide) = anak senjata di titik putarnya; dianimasikan di update()
    this.part.visible = !!m.part;
    if (m.part) { this.part.geometry = m.part.geometry; this.part.position.copy(m.part.pivot); this.part.rotation.set(0, 0, 0); }
    if (this.optic) { this.gun.remove(this.optic); this.optic = null; }
    this.optic = createOpticMesh(scope, true); // kaca red dot/holo bening → dunia terlihat tembus saat ADS
    const railDy = m.opticMount.y - 0.38;
    if (this.optic) {
      this.optic.position.set(0, railDy, m.opticMount.z);
      this.gun.add(this.optic);
    }
    this.sightH = SCOPES[scope].sightHeight + (scope === 'iron' ? 0 : railDy * VM_SCALE);
    this.muzzleLocal.copy(m.muzzle).multiplyScalar(VM_SCALE);
    this.flash.position.copy(this.muzzleLocal);
    // lengan: senjata panjang = tangan kiri di handguard / pompa model; pistol = dua tangan di gagang, lengan lurus ke depan
    const P = V.pistolArms;
    if (m.pistol) {
      this.place(this.armR, P.right, P.rightDir);
      this.place(this.armL, [m.leftHand.x * VM_SCALE, m.leftHand.y * VM_SCALE, m.leftHand.z * VM_SCALE], P.leftDir);
    } else {
      this.place(this.armR, [0, -0.07, 0.02], [0.22, -0.72, 0.3]);
      this.place(this.armL, [m.leftHand.x * VM_SCALE, (m.leftHand.y + 0.0) * VM_SCALE, m.leftHand.z * VM_SCALE], [-0.2, -0.8, 0.18]);
    }
    this.armLRest.copy(this.armL.position);
    this.armLRestQ.copy(this.armL.quaternion);
    this.armLRestDir.copy(_zAx).applyQuaternion(this.armLRestQ);
    this.armRRestQ.copy(this.armR.quaternion);
    this.armRRestDir.copy(_zAx).applyQuaternion(this.armRRestQ);
  }
  private readonly armLRest = new THREE.Vector3();

  /** Posisikan lengan (tangan di `hand`, lengan menjauh ke arah `dir`). */
  private place(g: THREE.Group, hand: readonly number[], dir: readonly number[]) {
    g.position.set(hand[0], hand[1], hand[2]);
    g.quaternion.setFromUnitVectors(_zAx, _d.set(dir[0], dir[1], dir[2]).normalize());
  }

  /** Senjata terhentak turun saat mendarat (h = tinggi jatuh). */
  land(h: number) {
    const k = this.bobScale * moveFeel.inertia;
    if (k <= 0) return;
    const L = FV.land;
    this.landS.kick(-Math.min(L.max, L.base + L.perUnit * h) * k);
  }

  /** Hapus sisa inersia (respawn / ganti kamera). */
  resetMotion() {
    this.lagX.reset(); this.lagZ.reset(); this.lagR.reset(); this.lagY.reset(); this.landS.reset();
    this.bobW = 0; this.idleW = 0; this.swayX = 0; this.swayY = 0;
  }

  fire() {
    this.kick = 1;
    this.slideT = XCFG.weapons.slideTime;
    this.flashT = XCFG.vfx.muzzleTime;
    this.flash.visible = true;
    this.flash.rotation.z = Math.random() * Math.PI;
  }

  update(dt: number, s: VmState) {
    // benda di tangan (slot 1/2/3) + sprint
    const held = s.held;
    const nadeHeld = held === 'grenade' || held === 'flash', gunHeld = held === 'ar' || held === 'pistol';
    const pistol = gunHeld && !!this.model?.pistol;
    this.rifle.visible = gunHeld && !this.bombOn; this.knifeRig.visible = held === 'knife' && !this.bombOn; this.nadeRig.visible = nadeHeld && !this.bombOn;
    this.bombRig.visible = this.bombOn;
    if (this.bombOn) {                         // dipegang di depan kanan bawah; saat menanam turun ke lantai & miring
      const k = this.bombPlant;
      this.bombRig.position.set(0.08 - k * 0.05, -0.2 - k * 0.2, -0.4 - k * 0.06);
      this.bombRig.rotation.set(0.35 + k * 0.55, -0.45 + k * 0.3, 0.1);
    }
    if (nadeHeld && this.nadeMesh) {
      const g = held === 'flash' ? flashbangModel() : grenadeModel(), mt = held === 'flash' ? this.flashMat : this.fragMat;
      if (this.nadeMesh.geometry !== g) this.nadeMesh.geometry = g;
      if (this.nadeMesh.material !== mt) this.nadeMesh.material = mt;
    }
    this.sprintT = damp(this.sprintT, s.sprint ? 1 : 0, 14, dt);
    // bob mengikuti irama langkah (fase PlayerController bila ada → sinkron suara langkah & ayunan kamera); memudar halus
    const moving = s.grounded && s.speed > 1;
    if (s.stepPhase !== undefined) this.bobT = Math.PI * s.stepPhase;
    else if (moving) this.bobT += dt * Math.PI / s.stepInterval;
    this.bobW = damp(this.bobW, moving ? 1 : 0, 10, dt);
    const bm = (s.sprint ? V.bobSprintMult : 1) * (1 - s.ads * 0.85) * this.bobW * this.bobScale;
    const bobX = V.bobX * Math.sin(this.bobT) * bm, bobY = V.bobY * Math.abs(Math.sin(this.bobT)) * bm;

    // inersia (pegas): strafe → senjata tertinggal ke samping + condong ke arah gerak; maju → tertarik ke belakang & moncong turun;
    // di udara naik/turun berlawanan arah lompat; mendarat → hentakan turun; diam → napas. ADS: sangat dikurangi.
    const k = this.bobScale * moveFeel.inertia, adsK = 1 - (1 - FV.adsMult) * s.ads;
    const vx = s.vx ?? 0, vz = s.vz ?? 0, vy = s.vy ?? 0;
    const strafeRef = CFG.player.speed.strafe * moveFeel.tempo;
    const lx = this.lagX.update(dt, -vx * FV.lagX * k * adsK);
    const lz = this.lagZ.update(dt, vz * FV.lagZ * k * adsK);
    const lr = this.lagR.update(dt, -THREE.MathUtils.clamp(vx / strafeRef, -1, 1) * D2R(FV.rollDeg) * k * adsK);
    const ly = this.lagY.update(dt, s.grounded ? 0 : THREE.MathUtils.clamp(-vy * FV.vyMult, -FV.vyMax, FV.vyMax) * k * (1 - 0.7 * s.ads));
    const land = this.landS.update(dt) * (1 - 0.6 * s.ads);
    const lagYaw = -lx / (FV.lagX * strafeRef) * D2R(FV.lagYawDeg); // moncong tertinggal berlawanan arah strafe
    this.idleT += dt;
    this.idleW = damp(this.idleW, s.grounded && s.speed < 0.5 ? 1 : 0, 3, dt);
    const bw = this.idleW * k * (1 - 0.7 * s.ads), w0 = 2 * Math.PI * FV.breatheHz * this.idleT;
    const brX = FV.breatheX * bw * Math.sin(w0 * 0.5), brY = FV.breatheY * bw * Math.sin(w0);
    // sway: offset = −Δmouse × 0.0004, dibatasi ±0.03, pulih 10/s
    this.swayX = THREE.MathUtils.clamp(this.swayX - s.mouseDx * V.swayMult, -V.swayMax, V.swayMax);
    this.swayY = THREE.MathUtils.clamp(this.swayY + s.mouseDy * V.swayMult, -V.swayMax, V.swayMax);
    this.swayX = damp(this.swayX, 0, V.swayReturn, dt); this.swayY = damp(this.swayY, 0, V.swayReturn, dt);
    // kick: akar z +0.04, pitch +2.5°, pulih 12/s
    this.kick = damp(this.kick, 0, V.kickReturn, dt);

    const a = s.ads, sp = this.sprintT * (1 - a) * (gunHeld ? 1 : 0.4);
    const hip = pistol ? V.pistolHip : V.hip, hx = hip[0], hy = hip[1], hz = hip[2];
    let x = THREE.MathUtils.lerp(hx, 0, a), y = THREE.MathUtils.lerp(hy, -this.sightH, a), z = THREE.MathUtils.lerp(hz, pistol ? V.pistolAdsZ : V.adsZ, a);
    x = THREE.MathUtils.lerp(x, V.sprintPos[0], sp); y = THREE.MathUtils.lerp(y, V.sprintPos[1], sp); z = THREE.MathUtils.lerp(z, V.sprintPos[2], sp);
    let rx = D2R(V.sprintPitchDeg) * sp + D2R(V.kickPitchDeg) * this.kick * (1 - 0.6 * a);
    const ry = D2R(V.sprintYawDeg) * sp;
    let rz = 0;
    // reload realistis (combat/reloadAnim; menggantikan pose GDD §9 "turun 0.15 + roll 25°"): senjata dimiringkan agar lubang magazen
    // menghadap tangan kiri, hentakan saat magazen masuk / kokang; magazen dicabut, dijatuhkan, diganti dari rompi. Shotgun tabung (per
    // selongsong): miring tetap selama reload (shellW), tangan kiri mengambil & mendorong selongsong tiap siklus
    this.shellW = damp(this.shellW, s.shell && s.reload >= 0 ? 1 : 0, 12, dt);
    const rl = this.rp.sample(gunHeld ? this.model : null, s.reload, !!s.reloadEmpty);
    let ryR = 0;
    if (rl) { const g = this.rp.s.g; x += g[0]; y += g[1]; z += g[2]; rx += g[3]; ryR = g[4]; rz += g[5]; }
    const SH = V.shellReload, sw = this.shellW;
    y -= SH.drop * sw; rz += D2R(SH.rollDeg) * sw; rx += D2R(SH.pitchDeg) * sw;
    // kokang pompa / bolt: senjata sedikit miring & turun; bagian bergerak + tangan kiri (pompa) ikut
    const cyc = gunHeld && s.cycle !== undefined && s.cycle >= 0 ? Math.sin(Math.PI * s.cycle) : 0;
    rz += D2R(V.cycleRollDeg) * cyc; y -= V.cycleDrop * cyc;
    const SHx = SH.dx * sw;
    x += SHx; ryR += D2R(SH.yawDeg) * sw;
    this.slideLocked = gunHeld && !!s.magEmpty;
    this.animPart(dt, gunHeld ? s.cycle ?? -1 : -1);
    // angkat senjata setelah ganti slot (naik dari bawah layar)
    const eq = s.equip ?? 0, eqE = eq * eq * (3 - 2 * eq);
    y -= 0.42 * eqE; rx -= D2R(32) * eqE;
    if (held === 'knife') this.animKnife(s.knife ?? -1, !!s.knifeStab, !!s.knifeAlt);
    if (nadeHeld) {
      this.cookW = damp(this.cookW, s.cooking ? 1 : 0, 16, dt);
      const o = s.overhand !== false ? 1 : -1;
      this.nadeRig.position.set(-0.04, 0.02 + 0.07 * o * this.cookW, 0.12 + 0.1 * this.cookW);
      this.nadeRig.rotation.x = D2R(-25) * o * this.cookW;
    }
    // pukulan popor: senjata disodok maju-kiri sambil diputar
    let ry2 = ry;
    if (s.melee >= 0 && gunHeld) {
      const w = Math.sin(Math.PI * Math.min(1, s.melee));
      x -= 0.16 * w; y += 0.06 * w; z -= 0.26 * w;
      rx += D2R(12) * w; ry2 += D2R(38) * w; rz -= D2R(28) * w;
    }
    this.pivot.position.set(x + bobX + this.swayX * (1 - a * 0.7) + lx + brX, y - bobY + this.swayY * (1 - a * 0.7) + ly + land + brY,
      z + V.kickZ * this.kick + lz);
    this.pivot.rotation.set(rx - lz * FV.tiltPerLagZ, ry2 + lagYaw + ryR, rz + lr);
    // reload: tangan (siku tetap di ruang kamera → butuh pose pivot final frame ini), lalu cue (benda jatuh dari pose benda saat ini)
    if (this.model && rl) this.reloadHands(this.model, hx, hy, hz);
    this.reloadCues(rl ? s.reload : -1);
    this.updateFall(dt);

    if (this.flashT > 0) { this.flashT -= dt; if (this.flashT <= 0) this.flash.visible = false; }
    this.updateTrail(dt, held === 'knife' ? s.knife ?? -1 : -1, !!s.knifeStab);
  }

  /** Bagian bergerak: slide pistol menghentak saat menembak, pompa maju-mundur (tangan kiri ikut), bolt diangkat-ditarik-didorong-
   *  dikunci. Saat reload: tangan kiri & benda reload dari ReloadPose, bagian bergerak dari timeline (slide terkunci, bolt, tutup, laras). */
  private animPart(dt: number, cycle: number) {
    const m = this.model, pt = m?.part;
    this.slideT = Math.max(0, this.slideT - dt);
    this.armL.position.copy(this.armLRest); this.armL.quaternion.copy(this.armLRestQ); this.armR.quaternion.copy(this.armRRestQ);
    this.armLSleeve.scale.z = 1; this.armLSleeve.position.z = ARM_L_LEN / 2 + 0.05;
    if (m && !this.rp.active) { if (this.gun.geometry !== m.vmGeometry) this.gun.geometry = m.vmGeometry; this.vmItem.visible = false; }
    if (!m || !pt) return;
    if (this.rp.active && pt.kind !== 'pump') { posePart(this.part, pt, this.rp.p); return; }
    this.part.position.copy(pt.pivot); this.part.rotation.set(0, 0, 0);
    if (pt.kind === 'slide') {
      const k = this.slideT / XCFG.weapons.slideTime;
      if (this.slideLocked) this.part.position.z += pt.travel;          // peluru terakhir: slide tertahan di belakang
      else if (k > 0) this.part.position.z += pt.travel * Math.sin(Math.PI * (1 - k));
    } else if (pt.kind === 'pump' && cycle >= 0) {
      const off = pt.travel * Math.sin(Math.PI * cycle);
      this.part.position.z += off;
      this.armL.position.z += off * VM_SCALE;
    } else if (pt.kind === 'bolt' && cycle >= 0) {
      const lift = cycle < 0.2 ? cycle / 0.2 : cycle > 0.8 ? (1 - cycle) / 0.2 : 1;
      const back = cycle < 0.2 || cycle > 0.8 ? 0 : cycle < 0.5 ? (cycle - 0.2) / 0.3 : (0.8 - cycle) / 0.3;
      this.part.rotation.z = V.boltLift * lift;
      this.part.position.z += pt.travel * back;
    }
  }

  /** Reload: tangan kiri ke jangkar timeline (magazen, rompi, tuas, tutup) — lengan direntang menuju siku maya di bawah layar;
   *  benda reload di tangan / lubangnya; senjata tanpa magazen selama magazen di luar. Tabung: berbaur dari pegangan pompa (shellW). */
  private reloadHands(m: WeaponModel, hx: number, hy: number, hz: number) {
    const rp = this.rp;
    rp.solve(m, VEST_VM);
    const w = m.style === 'tube' ? this.shellW : 1, k = rp.away * w;
    this.pivot.updateMatrix();
    _inv.copy(this.pivot.matrix).invert();                   // ruang kamera (root) → ruang rifle (= lokal pivot)
    // lengan kanan: dari kepalan di gagang menuju siku kanan maya (arah diamnya di pose pinggul, tetap di ruang kamera)
    _e.copy(this.armRRestDir).multiplyScalar(ELBOW_R).add(this.armR.position);
    _e.x += hx + (m.style === 'pistol' || m.style === 'grip' ? ELBOW_R_GRIP_DX : 0); _e.y += hy; _e.z += hz;
    _d.copy(_e.applyMatrix4(_inv)).sub(this.armR.position).normalize().lerp(this.armRRestDir, 1 - w).normalize();
    this.armR.quaternion.setFromUnitVectors(_zAx, _d);
    _h.copy(rp.hand).multiplyScalar(VM_SCALE);              // ruang rifle: senjata di akar rifle dengan skala VM_SCALE
    this.armL.position.lerpVectors(this.armLRest, _h, w);
    _d.set(hx + VM_ELBOW.x, hy + VM_ELBOW.y, hz + VM_ELBOW.z).applyMatrix4(_inv).sub(this.armL.position);
    const len = _d.length();
    _d.divideScalar(len).lerp(this.armLRestDir, 1 - k).normalize();
    this.armL.quaternion.setFromUnitVectors(_zAx, _d);
    const L = THREE.MathUtils.lerp(ARM_L_LEN, Math.max(ARM_L_LEN, len - 0.05), k);
    this.armLSleeve.scale.z = L / ARM_L_LEN; this.armLSleeve.position.z = L / 2 + 0.05;
    this.vmItem.position.copy(rp.item);
    this.vmItem.visible = rp.itemOn && w > 0.5;
    const g = rp.noMag ? m.vmGeometryNoMag : m.vmGeometry;
    if (this.gun.geometry !== g) this.gun.geometry = g;
  }

  /** Cue reload yang dilewati frame ini: DROP / EJECT → benda jatuh keluar layar. Reload baru / mulai di tengah (killcam) disaring. */
  private reloadCues(u: number) {
    const tl = this.rp.tl;
    if (u < 0 || !tl) { this.lastU = -1; this.lastM = MS.SEATED; return; }
    if (this.lastU >= 0 && u < this.lastU - 0.3) this.lastU = -1;          // siklus / reload baru
    if (this.lastU < 0 && u > 0.25) this.lastU = u;                        // mulai di tengah reload: tanpa menjatuhkan apa pun
    else if (cuesBetween(tl, this.lastU, u, this.cueBuf)) {
      for (let i = 0; i < this.cueBuf.length; i++) {
        const c = this.cueBuf[i];
        if (c === CUE.DROP || c === CUE.EJECT) this.spawnFall(c === CUE.EJECT);
      }
    }
    this.lastU = u; this.lastM = this.rp.s.m;
  }

  /** Benda lama dilepas: salinan di ruang root (tidak ikut gerak senjata) jatuh keluar layar dengan gravitasinya sendiri. */
  private spawnFall(eject: boolean) {
    const m = this.model, it = m?.item;
    if (!m || !it) return;
    const F = XCFG.reload.vmFall, fromHand = this.lastM === MS.HAND_OLD;
    this.rp.dropPoint(m, fromHand, eject, _w);
    _pv.copy(this.vmItem.position);
    this.vmItem.position.copy(_w);
    this.root.updateMatrixWorld(true);
    _m4.copy(this.root.matrixWorld).invert().multiply(this.vmItem.matrixWorld);
    this.vmItem.position.copy(_pv);
    _m4.decompose(this.vmFall.position, this.vmFall.quaternion, this.vmFall.scale);
    this.vmFall.geometry = it.dropGeometry; this.vmFall.material = this.gun.material; this.vmFall.visible = true; this.fallT = 0;
    _d.copy(it.axis).transformDirection(_m4);                 // arah keluar benda di ruang root
    if (eject) { this.fallV.copy(_d).multiplyScalar(F.ejectSpeed); this.fallV.y += F.ejectUp; }
    else if (fromHand) this.fallV.set(-0.15, -0.1, 0.05);
    else this.fallV.copy(_d).multiplyScalar(F.slideOut);
    this.fallW.set((Math.random() - 0.5) * 6, (Math.random() - 0.5) * 4, (Math.random() - 0.5) * 6);
  }

  private updateFall(dt: number) {
    if (this.fallT < 0) return;
    const F = XCFG.reload.vmFall;
    this.fallT += dt;
    if (this.fallT > F.life) { this.fallT = -1; this.vmFall.visible = false; return; }
    this.fallV.y -= F.gravity * dt;
    this.vmFall.position.addScaledVector(this.fallV, dt);
    this.vmFall.rotation.set(this.vmFall.rotation.x + this.fallW.x * dt, this.vmFall.rotation.y + this.fallW.y * dt,
      this.vmFall.rotation.z + this.fallW.z * dt);
  }

  /** Pisau: keyframe (knifeAnim) posisi tangan + yaw/pitch bilah (ruang kamera) + puntir; lengan bawah direntang ke bahu. */
  private animKnife(p: number, stab: boolean, alt: boolean) {
    const v = this.kv, f = this.fist;
    if (p >= 0) sampleKeys(stab ? VM_STAB : alt ? VM_SLASH_B : VM_SLASH_A, p, v); else v.fill(0);
    f.position.set(K_HAND[0] + v[0], K_HAND[1] + v[1], K_HAND[2] + v[2]);
    _qa.setFromEuler(_eu.set(v[4], v[3], 0, 'YXZ'));
    f.quaternion.copy(_qa).multiply(this.qRest).multiply(_qr.setFromAxisAngle(_zAx, v[5]));
    _w.copy(K_CUFF).applyQuaternion(f.quaternion).add(f.position);
    _d.copy(K_SHOULDER).sub(_w);
    const len = _d.length();
    this.kSleeve.position.copy(_w).addScaledVector(_d, 0.5);
    this.kSleeve.scale.set(1, 1, len);
    this.kSleeve.quaternion.setFromUnitVectors(_zAx, _d.divideScalar(len));
  }

  /** Jejak kilatan: sampel ujung & tengah bilah selama bilah bergerak cepat; pita memudar dari ujung ke tengah & seiring umur. */
  private updateTrail(dt: number, p: number, stab: boolean) {
    const T = KN.trail, w = stab ? TRAIL_WINDOW.stab : TRAIL_WINDOW.slash;
    for (let i = 0; i < TR_N; i++) this.trAge[i] += dt;
    if (dt > 0 && p >= w[0] && p <= w[1] && this.root.visible) {
      this.root.updateMatrixWorld(true);
      const m = this.knifeMesh.matrixWorld;
      this.trHead = (this.trHead + 1) % TR_N;
      const sh = MELEE_SHAPE[this.meleeId];
      this.root.worldToLocal(this.trTip[this.trHead].copy(sh.tip).applyMatrix4(m));
      this.root.worldToLocal(this.trMid[this.trHead].copy(sh.mid).applyMatrix4(m));
      this.trAge[this.trHead] = 0;
    }
    let any = false;
    for (let k = 0; k < TR_N; k++) {
      const i = (this.trHead - k + TR_N) % TR_N, age = this.trAge[i];
      const a = Math.max(0, 1 - age / T.life) * (1 - k / (TR_N - 1)) * T.alpha;
      if (a > 0.003) any = true;
      const P = this.trailPos, C = this.trailCol, t = this.trTip[i], md = this.trMid[i], o = k * 6, c = k * 8;
      P[o] = t.x; P[o + 1] = t.y; P[o + 2] = t.z; P[o + 3] = md.x; P[o + 4] = md.y; P[o + 5] = md.z;
      C[c] = 0.88; C[c + 1] = 0.94; C[c + 2] = 1; C[c + 3] = a; C[c + 4] = 0.7; C[c + 5] = 0.8; C[c + 6] = 1; C[c + 7] = 0;
    }
    this.trail.visible = any;
    if (any) {
      (this.trail.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      (this.trail.geometry.attributes.color as THREE.BufferAttribute).needsUpdate = true;
    }
  }

  setVisible(v: boolean) { this.root.visible = v; }
  /** Bomb Mission: tampilkan C4 di tangan (plant = 0…1 progres menanam). */
  setBomb(on: boolean, plant = 0) { this.bombOn = on; this.bombPlant = plant; }
  private readonly bombRig = new THREE.Group();
  private bombOn = false;
  private bombPlant = 0;
}
