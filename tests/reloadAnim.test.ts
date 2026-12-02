// tests/reloadAnim.test.ts — animasi reload realistis (permintaan pengguna 2026-12-02; combat/reloadAnim + entities/reloadPose): tiap
// senjata punya gaya & benda reload, timeline sah (urut, pose awal/akhir = diam, benda baru masuk TEPAT di titik komit 80%, magazen
// lepas = cue DROP), cue dipancarkan tepat sekali walau frame melompat, benda tidak melompat di layar, bagian bergerak (slide terkunci,
// bolt, tutup M249, laras S686), bunyi per cue, WeaponSystem (reload kosong; magazen tanpa event 'reload' lama), jaringan & killcam.
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { WEAPONS, type WeaponId } from '../src/config/weaponsData';
import { CFG } from '../src/config/gameConfig';
import {
  AN, CUE, CUE_COUNT, MS, RELOAD_OF, cuesBetween, decodeReloadP, encodeReload, isCue, itemInGun, newSample, sampleTimeline, timelineFor,
  timelineOf, tpsArm, type ChargeKind, type ReloadCue, type ReloadStyle, type Timeline,
} from '../src/combat/reloadAnim';
import { weaponModel } from '../src/combat/WeaponModels';
import { ReloadPose } from '../src/entities/reloadPose';
import { WeaponSystem, type TriggerInput } from '../src/combat/WeaponSystem';
import { bus } from '../src/core/EventBus';
import { CUE_SOUND } from '../src/audio/Recipes';
import { EF, decodeSnapshot, encodeSnapshot, type EntState, type Snapshot } from '../src/net/protocol';
import { InterpBuffer } from '../src/net/sync';
import { makeRng } from '../src/core/Rng';

const IDS = Object.keys(WEAPONS) as WeaponId[];
const STYLES: ReloadStyle[] = ['rifle', 'bullpup', 'grip', 'pistol', 'top', 'belt', 'tube', 'break', 'clip'];
const CHARGES: ChargeKind[] = ['side', 'left', 'rear', 'top', 'bolt', 'slide', 'none'];
const COMMIT = CFG.combat.reloadCommit;
const VEST = new THREE.Vector3(-1.3, -1.8, 0.9);
const posCount = (g: THREE.BufferGeometry) => g.getAttribute('position').count;
const allTimelines = () => {
  const out: { name: string; style: ReloadStyle; tl: Timeline }[] = [];
  for (const st of STYLES) for (const ch of CHARGES) for (const e of [false, true]) out.push({ name: `${st}/${ch}/${e ? 'kosong' : 'taktis'}`, style: st, tl: timelineOf(st, ch, e) });
  return out;
};

describe('Model senjata: benda reload', () => {
  it('ke-40 senjata (iron & optik) punya gaya reload + benda reload; geometri tanpa magazen = lengkap − magazen; userData bersama', () => {
    for (const id of IDS) for (const iron of [true, false]) {
      const m = weaponModel(id, iron), it = m.item!;
      expect(RELOAD_OF[id], id).toBeDefined();
      expect(it, id).not.toBeNull();
      expect(m.style).toBe(RELOAD_OF[id].style); expect(m.charge).toBe(RELOAD_OF[id].charge);
      expect(it.inGun, id).toBe(itemInGun(m.style));
      expect(it.axis.length()).toBeCloseTo(1, 6);
      expect(it.len).toBeGreaterThan(0.1);
      expect(it.dropN).toBeGreaterThanOrEqual(1);
      for (const g of [m.geometry, m.geometryNoMag, m.vmGeometry, m.vmGeometryNoMag]) {
        expect(g.userData, id).toBe(m.geometry.userData);
        expect(g.userData.model, id).toBe(m);
      }
      if (it.inGun) {
        expect(posCount(m.geometry) - posCount(m.geometryNoMag), id).toBe(posCount(it.geometry));
        expect(posCount(m.vmGeometry) - posCount(m.vmGeometryNoMag), id).toBe(posCount(it.geometry));
        // titik pasang magazen berada di badan senjata (bukan melayang; kotak sabuk M249 menggantung di sisi kiri receiver)
        m.geometryNoMag.computeBoundingBox();
        expect(m.geometryNoMag.boundingBox!.clone().expandByScalar(0.06).containsPoint(it.pivot), id).toBe(true);
      } else expect(m.geometryNoMag, id).toBe(m.geometry);
    }
  });
  it('bagian bergerak baru: tutup pengumpan M249 & laras patah S686 (bagian terpisah di viewmodel/TPS)', () => {
    expect(weaponModel('m249').part?.kind).toBe('cover');
    expect(weaponModel('s686').part?.kind).toBe('break');
    expect(weaponModel('s686').item!.dropN).toBe(2);                                   // dua selongsong terlempar
    const k = weaponModel('kar98k').item!;
    expect(posCount(k.dropGeometry)).toBeLessThan(posCount(k.geometry));               // yang jatuh = klip kosong (tanpa peluru)
  });
});

describe('Timeline reload', () => {
  it('key urut 0 → 1, pose awal & akhir = pegangan diam (magazen terpasang, senjata tanpa offset), tabung = siklus kontinu', () => {
    for (const { name, style, tl } of allTimelines()) {
      const K = tl.keys;
      expect(K[0].u, name).toBe(0); expect(K[K.length - 1].u, name).toBe(1);
      for (let i = 1; i < K.length; i++) expect(K[i].u, name).toBeGreaterThan(K[i - 1].u);
      if (style === 'tube') { expect({ ...K[K.length - 1], u: 0 }, name).toEqual(K[0]); continue; }
      for (const k of [K[0], K[K.length - 1]]) {
        expect(k.h, name).toBe(AN.REST);
        expect(k.g.every(v => v === 0), name).toBe(true);
      }
      // bagian bergerak diam di akhir; awal = diam, kecuali slide pistol kosong yang SUDAH tertahan di belakang (slide lock)
      expect(K[K.length - 1].p, name).toBe(0);
      expect(K[0].p, name).toBe(style === 'pistol' && name.endsWith('kosong') ? 1 : 0);
      expect(K[0].m, name).toBe(MS.SEATED);
      for (let i = 1; i < tl.cues.length; i++) expect(tl.cues[i].u, name).toBeGreaterThanOrEqual(tl.cues[i - 1].u);
      for (const c of tl.cues) { expect(isCue(c.c), name).toBe(true); expect(c.u > 0 && c.u < 1, name).toBe(true); }
    }
  });
  it('komit 80%: benda baru "klik" masuk tepat di titik komit (MAG_IN; sabuk = tutup pengumpan ditutup) — sebelumnya belum terpasang', () => {
    for (const { name, style, tl } of allTimelines()) {
      if (style === 'tube') continue;                                                 // per selongsong: amunisi tiap siklus
      const at = tl.cues.filter(c => c.u === COMMIT).map(c => c.c);
      expect(at, name).toContain(style === 'belt' ? CUE.COVER_CLOSE : CUE.MAG_IN);
      if (itemInGun(style) && style !== 'belt') {
        const s = newSample();
        expect(sampleTimeline(tl, COMMIT - 1e-3, s).m, name).not.toBe(MS.SEATED);
        expect(sampleTimeline(tl, COMMIT, s).m, name).toBe(MS.SEATED);
      }
    }
  });
  it('DROP tepat saat benda lama dilepas (awal keadaan GONE); EJECT hanya laras patah; reload kosong = kokang / bolt / slide', () => {
    for (const { name, style, tl } of allTimelines()) {
      const K = tl.keys, goneAt = K.filter((k, i) => k.m === MS.GONE && (i === 0 || K[i - 1].m !== MS.GONE)).map(k => k.u);
      const drops = tl.cues.filter(c => c.c === CUE.DROP).map(c => c.u);
      expect(drops, name).toEqual(goneAt);
      expect(tl.cues.some(c => c.c === CUE.EJECT), name).toBe(style === 'break');
    }
    const has = (id: WeaponId, c: ReloadCue) => timelineFor(id, true).cues.some(q => q.c === c);
    expect(has('akm', CUE.CHARGE)).toBe(true); expect(timelineFor('akm', false).cues.some(q => q.c === CUE.CHARGE)).toBe(false);
    expect(has('awm', CUE.BOLT_OPEN) && has('awm', CUE.BOLT_CLOSE)).toBe(true);
    expect(has('glock18', CUE.SLIDE)).toBe(true); expect(timelineFor('glock18', false).cues.some(q => q.c === CUE.SLIDE)).toBe(false);
    expect(timelineFor('m416', false).cues.some(q => q.c === CUE.TAP)).toBe(true);    // taktis: tepuk dasar magazen
  });
  it('cue dipancarkan tepat sekali & berurutan walau langkah frame acak (frame macet / snapshot hilang)', () => {
    const rng = makeRng(7), buf: ReloadCue[] = [];
    for (const { name, tl } of allTimelines()) for (let rep = 0; rep < 5; rep++) {
      const got: number[] = [];
      let u0 = -1, u = 0;
      while (u0 < 1) {
        u = Math.min(1, u + 0.001 + rng() * 0.15);
        cuesBetween(tl, u0, u, buf); got.push(...buf);
        u0 = u;
      }
      expect(got, name).toEqual(tl.cues.map(c => c.c));
    }
  });
  it('sampel di luar 0..1 dijepit; bunyi tersedia untuk tiap cue (DROP: bunyi saat menumbuk lantai)', () => {
    const s = newSample(), tl = timelineOf('rifle', 'side', true);
    expect(sampleTimeline(tl, -0.5, s).hA).toBe(AN.REST);
    expect(sampleTimeline(tl, 3, s).m).toBe(MS.SEATED);
    expect(CUE_SOUND).toHaveLength(CUE_COUNT);
    for (let c = 0; c < CUE_COUNT; c++) expect(CUE_SOUND[c] === null, `cue ${c}`).toBe(c === CUE.DROP);
  });
  it('TPS R6: sudut bahu kiri terdefinisi untuk semua gaya / tuas / jangkar', () => {
    for (const st of STYLES) for (const ch of CHARGES) for (let a = 0; a < 5; a++) {
      const t = tpsArm(st, ch, a);
      expect(Number.isFinite(t.x) && Number.isFinite(t.z)).toBe(true);
    }
  });
});

describe('ReloadPose (FPS / TPS / Venny)', () => {
  it('benda reload tidak pernah melompat saat terlihat; tangan & benda selalu finit (40 senjata × taktis/kosong)', () => {
    const rp = new ReloadPose(), prev = new THREE.Vector3();
    for (const id of IDS) for (const empty of [false, true]) {
      const m = weaponModel(id);
      let was = false;
      for (let u = 0; u <= 1.0001; u += 0.002) {
        expect(rp.sample(m, u, empty)).toBe(true);
        rp.solve(m, VEST);
        expect(Number.isFinite(rp.hand.x + rp.hand.y + rp.hand.z + rp.item.x + rp.item.y + rp.item.z), `${id} ${u}`).toBe(true);
        if (rp.itemOn && was) expect(rp.item.distanceTo(prev), `${id} ${empty ? 'kosong' : 'taktis'} u=${u.toFixed(3)}`).toBeLessThan(0.12);
        was = rp.itemOn; prev.copy(rp.item);
        if (m.item!.inGun) expect(rp.noMag, `${id} ${u}`).toBe(rp.s.m !== MS.SEATED);
      }
    }
  });
  it('tangan meninggalkan pegangan & kembali; magazen lepas dipandu sumbunya', () => {
    const rp = new ReloadPose(), m = weaponModel('m416'), it = m.item!;
    rp.sample(m, 0, false); rp.solve(m, VEST);
    expect(rp.hand.distanceTo(m.leftHand)).toBeLessThan(1e-9); expect(rp.away).toBe(0);
    rp.sample(m, 0.2, false); rp.solve(m, VEST);                       // magazen ditarik keluar sepanjang sumbunya
    expect(rp.s.m).toBe(MS.GUIDE_OLD);
    const d = rp.item.clone().sub(it.pivot);
    expect(d.clone().normalize().dot(it.axis)).toBeGreaterThan(0.999);
    expect(rp.away).toBe(1);
    rp.sample(m, 1, false); rp.solve(m, VEST);
    expect(rp.hand.distanceTo(m.leftHand)).toBeLessThan(1e-9); expect(rp.itemOn).toBe(false);
    expect(rp.sample(m, -1, false)).toBe(false);                       // tidak reload
    expect(rp.sample(null, 0.5, false)).toBe(false);
  });
  it('bagian bergerak: slide terkunci (pistol kosong) lalu dilepas, bolt dibuka-ditutup, tutup M249 terbuka, laras S686 patah', () => {
    const rp = new ReloadPose();
    const p = (id: WeaponId, u: number, empty: boolean) => { rp.sample(weaponModel(id), u, empty); return rp.p; };
    expect(p('glock18', 0.5, true)).toBe(1); expect(p('glock18', 0.9, true)).toBe(0); expect(p('glock18', 0.5, false)).toBe(0);
    expect(p('awm', 0.89, true)).toBeCloseTo(1, 6); expect(p('awm', 0.98, true)).toBe(0); expect(p('awm', 0.5, false)).toBe(0);
    expect(p('m249', 0.4, false)).toBe(1); expect(p('m249', COMMIT, false)).toBe(0);
    expect(p('s686', 0.3, false)).toBe(1); expect(p('s686', 0.98, false)).toBeLessThan(0.05);
    expect(p('kar98k', 0.5, false)).toBe(1);                           // bolt terbuka selama klip dimasukkan
  });
});

const trig = (o: Partial<TriggerInput> = {}): TriggerInput => ({ pressed: false, held: false, reload: false, modeSwitch: false, ads: false, sprinting: false, ...o });

describe('WeaponSystem & jaringan', () => {
  it('reload kosong ditandai; magazen tidak memancarkan event bunyi lama (bunyi dari animasi); selongsong tetap per selongsong; komit 80%', () => {
    const ev: number[] = [], off = bus.on('reload', (e) => ev.push(e.stage));
    try {
      const w = new WeaponSystem(1);
      w.setLoadout('m416', 'iron'); w.setPistol('deagle', 'iron'); w.refill();
      let t = 0;
      w.ammo = 12;
      w.update(1 / 60, t += 1 / 60, trig({ reload: true }), () => {});
      expect(w.reloading).toBe(true); expect(w.reloadEmpty).toBe(false);
      for (let i = 0; i < 400 && w.reloading; i++) w.update(1 / 60, t += 1 / 60, trig(), () => {});
      expect(w.ammo).toBe(30); expect(ev).toEqual([]);
      w.ammo = 0;
      w.update(1 / 60, t += 1 / 60, trig({ reload: true }), () => {});
      expect(w.reloadEmpty).toBe(true);
      const T = WEAPONS.m416.reloadTime;
      while (w.reloadProgress < COMMIT - 0.02) w.update(1 / 60, t += 1 / 60, trig(), () => {});
      expect(w.ammo).toBe(0);                                          // belum komit
      for (let i = 0; i < Math.ceil(T * 0.05 * 60) + 1; i++) w.update(1 / 60, t += 1 / 60, trig(), () => {});
      expect(w.ammo).toBe(30);
      for (let i = 0; i < 400 && w.reloading; i++) w.update(1 / 60, t += 1 / 60, trig(), () => {});
      expect(w.reloadEmpty).toBe(false);                               // selesai → tidak lagi reload
      const s = new WeaponSystem(2);
      s.setLoadout('m870', 'iron'); s.setPistol('deagle', 'iron'); s.refill();
      s.ammo = 3;
      s.update(1 / 60, t += 1 / 60, trig({ reload: true }), () => {});
      for (let i = 0; i < 600 && s.reloading; i++) s.update(1 / 60, t += 1 / 60, trig(), () => {});
      expect(ev[0]).toBe(0); expect(ev.filter(x => x === 1)).toHaveLength(WEAPONS.m870.magSize - 3); expect(ev[ev.length - 1]).toBe(2);
    } finally { off(); }
  });
  it('bendera reload kosong lewat snapshot; progres reload boneka diinterpolasi dalam satu reload (tidak melintasi reload baru)', () => {
    const ent = (o: Partial<EntState>): EntState => ({ id: 3, flags: EF.ALIVE | EF.RELOAD, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, vx: 0, vz: 0, hp: 100,
      crouchT: 0, slot: 0, gstate: 0, meleeKind: 0, meleeT: -1, reloadP: 0.3, throwAnimT: -1, stepPhase: 0, ...o });
    const snap: Snapshot = { tick: 1, ack: 0, match: { state: 3, sb: 0, sr: 0, timeLeft: 100, countdown: 0, round: 1 },
      ents: [ent({ flags: EF.ALIVE | EF.RELOAD | EF.RELOAD_EMPTY })], own: null, nades: [], shots: [], fx: [] };
    const back = decodeSnapshot(encodeSnapshot(snap))!;
    expect(back.ents[0].flags & EF.RELOAD_EMPTY).toBe(EF.RELOAD_EMPTY);
    const b = new InterpBuffer(), out = ent({});
    b.push({ ...ent({ reloadP: 0.3 }), tick: 100 }); b.push({ ...ent({ reloadP: 0.4 }), tick: 102 });
    b.sample(101, out); expect(out.reloadP).toBeCloseTo(0.35, 9);
    b.push({ ...ent({ reloadP: 0.05 }), tick: 104 });                  // siklus selongsong / reload baru → tanpa interpolasi mundur
    b.sample(103, out); expect(out.reloadP).toBe(0.4);
    b.push({ ...ent({ reloadP: -1 }), tick: 106 });
    b.sample(105, out); expect(out.reloadP).toBe(0.05);
  });
  it('rekaman killcam: progres + 2 = reload kosong', () => {
    for (const p of [0, 0.37, 1]) {
      expect(decodeReloadP(encodeReload(p, true))).toBeCloseTo(p, 12); expect(encodeReload(p, true)).toBeGreaterThanOrEqual(2);
      expect(decodeReloadP(encodeReload(p, false))).toBe(p);
    }
    expect(encodeReload(-1, true)).toBe(-1);
  });
});
