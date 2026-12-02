// tests/teamRules.test.ts — aturan damage / kill / skor TeamManager (QA 2026-12-02):
// MODE-06: granat yang meledak SESUDAH match TDM berakhir (ENDED/RESULTS) dulu masih membunuh & menambah skor → layar hasil "SERI"
//          dengan skor 2—0 (pemenang sudah ditetapkan saat ENDED) dan statistik itu ikut ke leaderboard.
// SEC-06b: god mode panel debug dulu juga berlaku untuk HOST online (host kebal → statistik palsu dikonfirmasi teman jujur).
// + klik pisau tersangga dibuang saat mati (SEN-05).
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { ctx, type Ctx } from '../src/game/ctx';
import { bus, type GameEvents, type MatchStateName } from '../src/core/EventBus';
import { TeamManager, matchDecided } from '../src/game/TeamManager';
import { newStats, type Entity } from '../src/entities/Entity';
import type { GameMode } from '../src/game/MatchManager';

const DIR = new THREE.Vector3(0, 0, -1);

function fakeEnt(id: number, team: 'blue' | 'red', o: Record<string, unknown> = {}): Entity {
  const e = {
    id, name: 'E' + id, team, isPlayer: false, alive: true, hp: 100, protectT: 0, respawnT: 0, lastDamageT: -99, lastAttacker: -1,
    stats: newStats(), streak: 0, dmgBy: new Map(), grenadeState: 'NONE', meleeT: -1, meleeQ: null, meleeQAt: -1e9,
    flashedBy: 0, blindX: null, blindAt: -1e9, flashS: 0, pos: new THREE.Vector3(id, 0, 0),
    char: { setVisible: vi.fn() }, ctrl: { setEnabled: vi.fn() },
    ...o,
  };
  return e as unknown as Entity;
}

let tm: TeamManager, a: Entity, v: Entity;
const events: { kill: GameEvents['kill'][]; death: number[]; hit: number } = { kill: [], death: [], hit: 0 };
const setMatch = (state: MatchStateName, mode: GameMode = 'tdm') => { ctx.match = { state, mode } as unknown as Ctx['match']; };

beforeEach(() => {
  tm = new TeamManager();
  a = fakeEnt(1, 'blue'); v = fakeEnt(6, 'red');
  ctx.entities = [a, v]; ctx.byId = new Map([[1, a], [6, v]]);
  ctx.time = 50; ctx.player = null;
  ctx.net.role = 'offline'; ctx.net.predictHit = null;
  ctx.debug = { god: false } as Ctx['debug'];
  ctx.deathFx = { spawn: vi.fn() } as unknown as Ctx['deathFx'];
  setMatch('PLAYING');
  events.kill.length = 0; events.death.length = 0; events.hit = 0;
});
const offs = [bus.on('kill', (k) => events.kill.push(k)), bus.on('death', (d) => events.death.push(d.entityId)), bus.on('hit', () => { events.hit++; })];
void offs;

describe('match sudah diputuskan (ENDED / RESULTS): hasil beku', () => {
  it('matchDecided hanya ENDED & RESULTS (ROUND_END / PLAYING / COUNTDOWN tidak)', () => {
    expect((['MENU', 'LOADOUT', 'COUNTDOWN', 'PLAYING', 'ROUND_END', 'ENDED', 'RESULTS'] as MatchStateName[]).filter(matchDecided))
      .toEqual(['ENDED', 'RESULTS']);
  });

  it('PLAYING: kill granat menambah skor tim & statistik (perilaku normal)', () => {
    tm.applyDamage(v, a, 135, 'upper', 'k400', DIR, true, new THREE.Vector3(0, 3, 0));
    expect(v.alive).toBe(false);
    expect(tm.scores).toEqual({ blue: 1, red: 0 });
    expect([a.stats.kills, a.streak, v.stats.deaths]).toEqual([1, 1, 1]);
    expect(events.kill.length).toBe(1);
  });

  for (const state of ['ENDED', 'RESULTS'] as const) {
    it(`${state}: granat yang meledak sesudah match berakhir tidak melukai, tidak membunuh, skor & statistik tetap`, () => {
      setMatch(state);
      v.hp = 60;
      tm.applyDamage(v, a, 135, 'upper', 'k400', DIR, true, new THREE.Vector3(0, 3, 0));
      tm.applyDamage(v, null, 999, 'lower', 'fall', DIR, false);   // jatuh keluar map sesudah match selesai
      expect([v.alive, v.hp]).toEqual([true, 60]);
      expect(tm.scores).toEqual({ blue: 0, red: 0 });
      expect([a.stats.kills, a.stats.damage, a.stats.score, v.stats.deaths]).toEqual([0, 0, 0, 0]);
      expect([events.kill.length, events.death.length, events.hit]).toEqual([0, 0, 0]);
    });
  }

  it('klien online: serangan sesudah match berakhir tidak memunculkan hitmarker prediksi (host tidak akan mengonfirmasi)', () => {
    ctx.net.role = 'client'; ctx.player = a;
    const pred = vi.fn();
    ctx.net.predictHit = pred;
    tm.applyDamage(v, a, 40, 'upper', 'm416', DIR, false);
    expect(pred).toHaveBeenCalledTimes(1);                         // PLAYING: prediksi seperti biasa
    setMatch('ENDED');
    tm.applyDamage(v, a, 40, 'upper', 'm416', DIR, false);
    expect(pred).toHaveBeenCalledTimes(1);
    ctx.net.predictHit = null;
  });

  it('kill langsung (pertahanan berlapis) saat ENDED: korban mati tanpa mengubah kematian, kill, skor tim, assist & killfeed', () => {
    v.dmgBy.set(a.id, { dmg: 50, t: ctx.time });
    const b = fakeEnt(2, 'blue');
    ctx.entities.push(b); ctx.byId.set(2, b);
    v.dmgBy.set(b.id, { dmg: 30, t: ctx.time });
    setMatch('ENDED');
    tm.kill(v, a, 'm416', true, new THREE.Vector3(), false);
    expect(v.alive).toBe(false);
    expect(tm.scores).toEqual({ blue: 0, red: 0 });
    expect([a.stats.kills, a.stats.hsKills, a.stats.score, a.streak, b.stats.assists, v.stats.deaths]).toEqual([0, 0, 0, 0, 0, 0]);
    expect(events.kill.length).toBe(0);
    expect(events.death).toEqual([v.id]);                          // efek kematian tetap
    expect(v.dmgBy.size).toBe(0);
  });

  it('Eliminasi ROUND_END tidak terpengaruh: damage & statistik individu tetap jalan, skor tim tetap = ronde', () => {
    setMatch('ROUND_END', 'elim');
    tm.applyDamage(v, a, 200, 'head', 'm416', DIR, false);
    expect(v.alive).toBe(false);
    expect([a.stats.kills, a.stats.hsKills, v.stats.deaths]).toEqual([1, 1, 1]);
    expect(tm.scores).toEqual({ blue: 0, red: 0 });                // mode ronde: skor tim = ronde dimenangkan (MatchManager)
  });
});

describe('god mode debug hanya offline', () => {
  it('offline: pemain kebal; host online: pemain tetap terluka (statistik leaderboard jujur)', () => {
    const p = fakeEnt(3, 'blue', { isPlayer: true });
    ctx.entities.push(p); ctx.byId.set(3, p);
    ctx.debug.god = true;
    tm.applyDamage(p, v, 40, 'upper', 'akm', DIR, false);
    expect(p.hp).toBe(100);
    ctx.net.role = 'host';
    tm.applyDamage(p, v, 40, 'upper', 'akm', DIR, false);
    expect(p.hp).toBe(60);
    expect(v.stats.damage).toBe(40);
  });
});

describe('mati membuang serangan jarak dekat yang tersangga', () => {
  it('klik pisau yang belum jadi serangan tidak terbawa ke nyawa berikutnya', () => {
    v.meleeQ = 'slash'; v.meleeQAt = ctx.time;
    tm.applyDamage(v, a, 200, 'upper', 'm416', DIR, false);
    expect(v.alive).toBe(false);
    expect(v.meleeQ).toBe(null);
  });
});
