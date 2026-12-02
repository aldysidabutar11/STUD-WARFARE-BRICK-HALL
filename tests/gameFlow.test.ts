// tests/gameFlow.test.ts — alur aplikasi Game.ts (QA 2026-12-02, grup G3): aturan murni src/game/gameFlow.ts + material karakter
// dilepas. UX-02 kunci mouse ditolak terus → menu pause (bukan layar klik tanpa akhir), UX-03 HP diputar ke potret → pause, UX-04
// tombol "pakai" gamepad di Bomb Mission, UX-06 preset grafis ditunda selama match / room, ONL-06 syarat Main Lagi / Ulangi room
// dicek SEBELUM match diakhiri, SEN-03 spread crosshair = spread senjata di tangan, UX-07 petunjuk tombol menu per input, SEC-02
// kode room dari RNG kripto, STB-04 BlockyCharacter.dispose (klon MeshDepthMaterial three dilepas lewat event 'dispose').
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import {
  LOCK_FAILS_MAX, crosshairSpread, cryptoRandom, lockFallback, menuKeyHint, padBombUse, pauseOnPortrait, presetPlan, presetReloadDue,
  restartCheck,
} from '../src/game/gameFlow';
import { Lobby, makeRoomCode, parseRoomCode, type RoomSettings } from '../src/game/Lobby';
import { spreadDeg } from '../src/combat/Ballistics';
import { WEAPONS, type WeaponId } from '../src/config/weaponsData';
import { CFG } from '../src/config/gameConfig';
import { XCFG } from '../src/config/extraConfig';
import { makeRng } from '../src/core/Rng';
import { BlockyCharacter, PART_KEYS } from '../src/entities/BlockyCharacter';
import { WEAPON_MATERIAL } from '../src/combat/WeaponModels';

// atlas karakter = kanvas 2D (tidak ada di Node) → tiruan seperti tests/cpuFrame.test.ts: tekstur & geometri kosong, cukup untuk material
vi.mock('../src/entities/CharacterArt', () => {
  const tex = new THREE.Texture();
  const g = () => new THREE.BoxGeometry(1, 1, 1);
  const parts = { head: g(), upper: g(), lower: g(), armR: g(), armL: g(), legR: g(), legL: g() };
  const chip = { head: 1, upper: 2, lower: 3, armR: 4, armL: 5, legR: 6, legL: 7 };
  const art = { texture: tex, parts, chip, glow: null, debrisMat: new THREE.MeshLambertMaterial() };
  return { characterArt: () => art };
});

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

// ───────────────────────────────── UX-02 kunci mouse
describe('kunci mouse ditolak (UX-02)', () => {
  it('ditolak terus (HP dengan "Mode tampilan: PC"): maksimal LOCK_FAILS_MAX − 1 layar klik, lalu menu pause — tidak berputar', () => {
    let fails = 0;
    const seq = Array.from({ length: 6 }, () => lockFallback(++fails, true));
    expect(seq.filter(r => r === 'click')).toHaveLength(LOCK_FAILS_MAX - 1);
    expect(seq.slice(LOCK_FAILS_MAX - 1).every(r => r === 'pause')).toBe(true);
    expect(seq).toEqual(['click', 'pause', 'pause', 'pause', 'pause', 'pause']);
  });
  it('browser tanpa Pointer Lock (Safari iPhone): langsung menu pause', () => {
    expect(lockFallback(1, false)).toBe('pause');
  });
  it('desktop: penolakan pertama (jeda Chrome setelah Esc) tetap layar "Klik untuk lanjut"; berhasil → hitungan mulai dari nol', () => {
    let fails = 0;
    expect(lockFallback(++fails, true)).toBe('click');
    fails = 0;                                     // terkunci (onLockChange / unpause / match baru)
    expect(lockFallback(++fails, true)).toBe('click');
  });
});

// ───────────────────────────────── UX-03 mode HP: potret
describe('HP diputar ke potret di tengah match (UX-03)', () => {
  it('mode sentuh, match berjalan → pause', () => {
    expect(pauseOnPortrait(true, true, true, false, 'PLAYING')).toBe(true);
    expect(pauseOnPortrait(true, true, true, false, 'COUNTDOWN')).toBe(true);
    expect(pauseOnPortrait(true, true, true, false, 'ROUND_END')).toBe(true);
  });
  it('bukan potret / mode PC / di menu / sudah pause / layar hasil → tidak; kembali landscape tidak otomatis lanjut', () => {
    expect(pauseOnPortrait(false, true, true, false, 'PLAYING')).toBe(false);   // landscape: pemain mengetuk Lanjut sendiri
    expect(pauseOnPortrait(true, false, true, false, 'PLAYING')).toBe(false);   // mode PC tidak terpengaruh
    expect(pauseOnPortrait(true, true, false, false, 'MENU')).toBe(false);
    expect(pauseOnPortrait(true, true, true, true, 'PLAYING')).toBe(false);
    expect(pauseOnPortrait(true, true, true, false, 'RESULTS')).toBe(false);
  });
});

// ───────────────────────────────── UX-04 gamepad: tanam / jinak C4
describe('gamepad di Bomb Mission: X ditahan = pakai (UX-04)', () => {
  it('X ditahan di zona (pembawa) / dekat C4 (bertahan) / sedang menanam / menjinakkan → pakai', () => {
    expect(padBombUse(true, true, true, true, false, false, false)).toBe(true);    // bisa menanam
    expect(padBombUse(true, true, true, false, true, false, false)).toBe(true);    // bisa menjinakkan
    expect(padBombUse(true, true, true, false, false, true, false)).toBe(true);    // sedang menanam (zona sudah dicek BombSystem)
    expect(padBombUse(true, true, true, false, false, false, true)).toBe(true);    // sedang menjinakkan
  });
  it('di luar zona X tetap reload; tanpa X / tanpa gamepad aktif / mode lain → bukan pakai', () => {
    expect(padBombUse(true, true, true, false, false, false, false)).toBe(false);
    expect(padBombUse(true, true, false, true, true, true, true)).toBe(false);
    expect(padBombUse(true, false, true, true, true, true, true)).toBe(false);
    expect(padBombUse(false, true, true, true, true, true, true)).toBe(false);
  });
});

// ───────────────────────────────── UX-06 preset grafis
describe('preset grafis diganti selama match / room (UX-06)', () => {
  it('menu (tanpa match & room) → muat ulang langsung; match / room → ditunda; preset sama / kembali ke preset aktif → batal', () => {
    expect(presetPlan('LOW', 'MEDIUM', false)).toBe('reload');
    expect(presetPlan('LOW', 'MEDIUM', true)).toBe('defer');
    expect(presetPlan('HIGH', 'ULTRA', true)).toBe('defer');
    expect(presetPlan('MEDIUM', 'MEDIUM', true)).toBe('none');
    expect(presetPlan('MEDIUM', 'MEDIUM', false)).toBe('none');
  });
  it('urutan Game.applySettings: pilih HIGH saat match → tertunda; pilih lagi preset aktif → batal; setelan lain tidak menghapusnya', () => {
    const active = 'MEDIUM';
    let pending: string | null = null;
    const apply = (want: string, live: boolean) => { const plan = presetPlan(active, want, live); pending = plan === 'defer' ? want : null; return plan; };
    expect(apply('HIGH', true)).toBe('defer'); expect(pending).toBe('HIGH');
    expect(apply('HIGH', true)).toBe('defer'); expect(pending).toBe('HIGH');   // Simpan setelan lain: layar Pengaturan menampilkan HIGH
    expect(apply('MEDIUM', true)).toBe('none'); expect(pending).toBeNull();
  });
  it('dimuat ulang hanya di menu utama tanpa match & tanpa room', () => {
    expect(presetReloadDue(true, false, false, 'main')).toBe(true);
    expect(presetReloadDue(false, false, false, 'main')).toBe(false);
    expect(presetReloadDue(true, true, false, 'main')).toBe(false);
    expect(presetReloadDue(true, false, true, 'main')).toBe(false);       // masih di room
    for (const scr of ['room', 'pause', 'results', 'lobby', 'account', 'settings', null]) expect(presetReloadDue(true, false, false, scr)).toBe(false);
  });
});

// ───────────────────────────────── ONL-06 Main Lagi / Ulangi room
const S = (fillBots: boolean): RoomSettings => ({ mode: 'tdm', scoreLimit: 50, timeLimit: 10, roundsToWin: 5, difficulty: 'normal', fillBots,
  map: 'brickhall', allTalk: true });
/** Host (Biru) + A (Merah) + B (Biru), semua siap — susunan repro QA. */
function room(fillBots: boolean) {
  const L = new Lobby('K7RB2X', S(fillBots));
  const host = L.join('Host', { local: true })!, a = L.join('A')!, b = L.join('B')!;
  L.setReady(a.id, true); L.setReady(b.id, true);
  return { L, host, a, b };
}
/** Cermin NetHost.prune (net/Session.ts): pemain bukan lokal / simulasi yang tidak tersambung dikeluarkan. */
function pruned(L: Lobby, meId: string, connected: ReadonlySet<string>) {
  const C = Lobby.fromState(L.toState(), meId);
  for (const p of [...C.players]) if (!p.local && !p.sim && !connected.has(p.id)) C.leave(p.id);
  return C.canStart(meId);
}

describe('Main Lagi / Ulangi match di room (ONL-06)', () => {
  it('isi bot OFF, satu-satunya Merah terputus → ditolak SEBELUM match diakhiri; room asli tidak diubah (teman bisa bergabung ulang)', () => {
    const { L, host, a, b } = room(false);
    expect(host.team).toBe('blue'); expect(a.team).toBe('red'); expect(b.team).toBe('blue');
    expect(L.canStart(host.id).ok).toBe(true);              // dulu: dicek setelah prune di startRoom — match host sudah diakhiri
    const chk = restartCheck(L, host.id, new Set([b.id]));
    expect(chk.ok).toBe(false);
    if (!chk.ok) expect(chk.reason).toMatch(/Merah kosong/);
    expect(L.players.map(p => p.id)).toEqual([host.id, a.id, b.id]);
  });
  it('semua tersambung, atau isi bot ON → boleh', () => {
    const r1 = room(false);
    expect(restartCheck(r1.L, r1.host.id, new Set([r1.a.id, r1.b.id])).ok).toBe(true);
    const r2 = room(true);
    expect(restartCheck(r2.L, r2.host.id, new Set([r2.b.id])).ok).toBe(true);   // slot A diisi bot
  });
  it('teman simulasi tidak pernah dianggap terputus; tanpa NetHost = canStart biasa', () => {
    const L = new Lobby('K7RB2X', S(false));
    const host = L.join('Host', { local: true })!, sim = L.join('Sim', { sim: true })!;
    L.setReady(sim.id, true);
    expect(sim.team).toBe('red');
    expect(restartCheck(L, host.id, new Set()).ok).toBe(true);
    expect(restartCheck(L, host.id, null)).toEqual(L.canStart(host.id));
  });
  it('sama persis dengan NetHost.prune() + canStart (acak)', () => {
    const rng = makeRng(42);
    for (let n = 0; n < 300; n++) {
      const L = new Lobby('K7RB2X', S(rng() < 0.5));
      const host = L.join('Host', { local: true })!;
      const others = Array.from({ length: Math.floor(rng() * 9) }, (_, i) => L.join('T' + i, { sim: rng() < 0.2 })!).filter(Boolean);
      for (const p of others) if (rng() < 0.8) L.setReady(p.id, true);
      if (rng() < 0.3 && others.length) L.switchTeam(others[0].id, others[0].team === 'blue' ? 'red' : 'blue');
      const conn = new Set(others.filter(() => rng() < 0.6).map(p => p.id));
      expect(restartCheck(L, host.id, conn)).toEqual(pruned(L, host.id, conn));
    }
  });
});

// ───────────────────────────────── UX-07 petunjuk tombol menu
describe('petunjuk tombol menu pause per input (UX-07)', () => {
  it('HP = tombol II, gamepad = Menu (Start), keyboard = Esc', () => {
    expect(menuKeyHint(true, false)).toBe('tombol II (pause)');
    expect(menuKeyHint(true, true)).toBe('tombol II (pause)');
    expect(menuKeyHint(false, true)).toBe('Menu (Start)');
    expect(menuKeyHint(false, false)).toBe('Esc');
  });
});

// ───────────────────────────────── SEN-03 crosshair
describe('crosshair dinamis = spread senjata di tangan (SEN-03)', () => {
  const view = (id: WeaponId, o: Partial<{ holdingGun: boolean; adsActive: boolean; adsP: number }> = {}) =>
    ({ holdingGun: true, adsActive: false, adsP: 0, ...o, def: WEAPONS[id] });
  const STANCES: [boolean, boolean, boolean][] = [[false, false, false], [false, true, false], [true, false, false], [false, false, true], [false, true, true]];

  it('semua senjata api × sikap × ADS: sama persis dengan kerucut peluru (Ballistics.fireOne: def + progres optik)', () => {
    for (const id of Object.keys(WEAPONS) as WeaponId[]) for (const [air, mov, cr] of STANCES) for (const [ads, p] of [[false, 0], [true, 0.4], [true, 1]] as [boolean, number][]) {
      expect(crosshairSpread(view(id, { adsActive: ads, adsP: p }), air, mov, cr)).toBe(spreadDeg(ads, air, mov, cr, WEAPONS[id], p));
    }
  });
  it('nilai QA (hipfire diam): AWM / M870 / UZI / M249 ≠ AR GDD 2.2° — dulu semuanya 2.2°', () => {
    const hip = (id: WeaponId) => crosshairSpread(view(id), false, false, false);
    expect(hip('m416')).toBe(CFG.combat.spread.hip);
    for (const id of ['awm', 'm870', 'uzi', 'm249'] as WeaponId[]) {
      expect(hip(id)).toBe(WEAPONS[id].spreadHip);
      expect(hip(id)).not.toBe(spreadDeg(false, false, false, false));   // jalur lama (tanpa def)
    }
    expect(hip('awm')).toBeGreaterThan(hip('m416'));
    expect(hip('m870')).toBeGreaterThan(hip('m416'));
    expect(hip('uzi')).toBeLessThan(hip('m416'));
  });
  it('sniper: crosshair menyempit mengikuti optik yang terbuka (quickscope), bukan langsung ke spread ADS', () => {
    const half = crosshairSpread(view('awm', { adsActive: true, adsP: 0.5 }), false, false, false);
    const full = crosshairSpread(view('awm', { adsActive: true, adsP: 1 }), false, false, false);
    const hip = crosshairSpread(view('awm'), false, false, false);
    expect(half).toBeLessThan(hip); expect(half).toBeGreaterThan(full);
  });
  it('pisau / granat / C4 (bukan senjata api): spread dasar GDD seperti dulu', () => {
    for (const [air, mov, cr] of STANCES)
      expect(crosshairSpread(view('awm', { holdingGun: false }), air, mov, cr)).toBe(spreadDeg(false, air, mov, cr));
  });
});

// ───────────────────────────────── SEC-02 kode room
describe('kode room dari RNG kripto (SEC-02)', () => {
  it('cryptoRandom memakai crypto.getRandomValues; hasil di [0, 1)', () => {
    const spy = vi.spyOn(globalThis.crypto, 'getRandomValues');
    for (let i = 0; i < 500; i++) { const v = cryptoRandom(); expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThan(1); }
    expect(spy).toHaveBeenCalledTimes(500);
  });
  it('ujung rentang: 0 → 0, 0xffffffff → < 1 (indeks alfabet tidak pernah keluar)', () => {
    const fake = (n: number) => ({ getRandomValues: (a: Uint32Array) => { a[0] = n; return a; } });
    vi.stubGlobal('crypto', fake(0)); expect(cryptoRandom()).toBe(0);
    vi.stubGlobal('crypto', fake(0xffffffff)); expect(cryptoRandom()).toBeLessThan(1);
    const code = makeRoomCode(cryptoRandom);
    expect(code).toBe(XCFG.lobby.codeAlphabet.slice(-1).repeat(XCFG.lobby.codeLen));
  });
  it('tanpa Web Crypto → cadangan Math.random', () => {
    vi.stubGlobal('crypto', undefined);
    const spy = vi.spyOn(Math, 'random').mockReturnValue(0.25);
    expect(cryptoRandom()).toBe(0.25);
    expect(spy).toHaveBeenCalled();
  });
  it('kode room dari acak kripto selalu sah (alfabet & panjang room)', () => {
    for (let i = 0; i < 300; i++) { const c = makeRoomCode(cryptoRandom); expect(parseRoomCode(c)).toBe(c); }
  });
});

// ───────────────────────────────── STB-04 material karakter
describe('BlockyCharacter.dispose — material per karakter dilepas (STB-04)', () => {
  /** Material yang dilepas (event 'dispose' = pemicu WebGLShadowMap three melepas klon MeshDepthMaterial-nya). */
  function watch(list: Iterable<THREE.Material | THREE.Texture | THREE.BufferGeometry>) {
    const out = new Set<unknown>();
    for (const o of list) o.addEventListener('dispose', () => out.add(o));
    return out;
  }
  function materialsOf(c: BlockyCharacter) {
    const s = new Set<THREE.Material>();
    c.root.traverse(o => { const m = (o as THREE.Mesh).material; if (m) for (const x of Array.isArray(m) ? m : [m]) s.add(x); });
    for (const k of PART_KEYS) s.add(c.mats[k]);
    return s;
  }

  it('material bersama + 7 material bagian dilepas; cache bersama (atlas, geometri, hitbox, senjata, serpihan) TIDAK', () => {
    const c = new BlockyCharacter(1, 'blue', true, 'm');
    const own = materialsOf(c);
    const shared = c.visuals.head.material as THREE.Material;
    const hitbox = c.parts.head.material as THREE.Material;
    const gone = watch(own);
    const keep = watch([c.mats.head.map!, c.visuals.head.geometry, c.debrisMaterial, hitbox, WEAPON_MATERIAL]);
    expect(typeof c.dispose).toBe('function');   // dulu tidak ada: entitas dibuang hanya dilepas dari scene
    c.dispose();
    expect(gone.has(shared)).toBe(true);
    for (const k of PART_KEYS) expect(gone.has(c.mats[k])).toBe(true);
    expect(gone.size).toBe(1 + PART_KEYS.length);   // tepat material milik karakter ini
    expect(keep.size).toBe(0);
  });

  it('karakter lain (atlas & material bersama yang sama) tidak ikut terlepas', () => {
    const a = new BlockyCharacter(2, 'red', true, 'm'), b = new BlockyCharacter(3, 'red', true, 'm');
    const gone = watch([...materialsOf(b), b.mats.head.map!, b.debrisMaterial]);
    a.dispose();
    expect(gone.size).toBe(0);
  });
});
