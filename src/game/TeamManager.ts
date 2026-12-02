// src/game/TeamManager.ts — damage, kill, skor tim & individu (GDD §3.8, §12)
// + assist, kredit kill untuk korban yang jatuh/bunuh diri setelah ditembak, streak (pasca-MVP).
import { isRoundMode } from './MatchManager';
import * as THREE from 'three';
import { CFG } from '../config/gameConfig';
import { XCFG } from '../config/extraConfig';
import { bus, type HitPart, type KillWeapon, type MatchStateName } from '../core/EventBus';
import { ctx } from './ctx';
import type { Entity } from '../entities/Entity';
import type { Team } from '../entities/BlockyCharacter';
import { flashWhite } from '../combat/Flash';

const _imp = new THREE.Vector3();
const XA = XCFG.announce;

/** Hasil match sudah diputuskan (ENDED / RESULTS): damage, kematian, skor & statistik tidak berubah lagi. Dulu granat yang masih
 *  terbang / bersumbu saat waktu habis meledak SESUDAH pemenang ditetapkan → layar hasil "SERI" dengan skor 2—0, statistik itu ikut
 *  dikirim ke leaderboard (QA 2026-12-02, MODE-06). Mode ronde (ROUND_END) tidak terpengaruh. */
export const matchDecided = (s: MatchStateName) => s === 'ENDED' || s === 'RESULTS';

export class TeamManager {
  scores: Record<Team, number> = { blue: 0, red: 0 };

  reset() { this.scores.blue = 0; this.scores.red = 0; }

  /** dir = arah datang (peluru) atau dorongan ledakan; grenadeImpulse diisi untuk kematian akibat granat. */
  applyDamage(victim: Entity, attacker: Entity | null, dmg: number, part: HitPart, weapon: KillWeapon,
    dir: THREE.Vector3, grenade: boolean, grenadeImpulse?: THREE.Vector3) {
    if (matchDecided(ctx.match.state)) return;                              // match selesai: hasil beku (juga tanpa prediksi kena)
    if (ctx.net.role === 'client') {                                       // online: damage hanya dihitung host
      // serangan sendiri yang kena → hitmarker & suara instan (prediksi; host mengonfirmasi ±1 ping kemudian)
      if (attacker && attacker === ctx.player && victim !== attacker && victim.alive && dmg > 0 && victim.protectT <= 0
        && (victim.team !== attacker.team || CFG.combat.friendlyFire)) ctx.net.predictHit?.(victim, attacker, dmg, part);
      return;
    }
    if (!victim.alive || dmg <= 0) return;
    if (victim.protectT > 0) return;                                        // perlindungan spawn: kebal
    // god mode (panel debug) hanya main offline: host online yang kebal = statistik palsu yang dikonfirmasi teman jujur di leaderboard
    if (victim.isPlayer && ctx.debug.god && ctx.net.role === 'offline') return;
    if (attacker && attacker !== victim && attacker.team === victim.team && !CFG.combat.friendlyFire) return;
    const before = victim.hp;
    victim.hp = Math.max(0, victim.hp - dmg);
    victim.lastDamageT = ctx.time;
    if (attacker) victim.lastAttacker = attacker.id;
    if (attacker && attacker !== victim) {
      attacker.stats.damage += before - victim.hp;
      if (attacker.team !== victim.team) {
        const rec = victim.dmgBy.get(attacker.id);
        if (rec) { rec.dmg += before - victim.hp; rec.t = ctx.time; } else victim.dmgBy.set(attacker.id, { dmg: before - victim.hp, t: ctx.time });
      }
    }
    const from = attacker ?? victim;
    bus.emit('hit', { attackerId: attacker ? attacker.id : -1, victimId: victim.id, part, damage: dmg, headshot: part === 'head',
      dist: attacker ? attacker.pos.distanceTo(victim.pos) : 0, fromX: from.pos.x, fromZ: from.pos.z });
    if (victim.hp <= 0) {
      if (grenade && grenadeImpulse) _imp.copy(grenadeImpulse);
      else _imp.copy(dir).multiplyScalar(XCFG.death.bulletImpulse);
      this.kill(victim, attacker, weapon, part === 'head' && !grenade, _imp, grenade);
    }
  }

  kill(victim: Entity, attacker: Entity | null, weapon: KillWeapon, headshot: boolean, impulse: THREE.Vector3, grenade: boolean) {
    victim.alive = false; victim.hp = 0;
    victim.respawnT = ctx.match.mode === 'practice' && !victim.isPlayer ? XCFG.practice.dummyRespawn : CFG.player.respawnDelay;
    victim.grenadeState = 'NONE';
    victim.meleeT = -1; victim.meleeQ = null;
    victim.streak = 0;
    ctx.deathFx.spawn(victim, impulse);
    victim.char.setVisible(false);
    victim.ctrl.setEnabled(false);
    // match sudah diputuskan (pertahanan berlapis — applyDamage sudah menolak): mati tanpa mengubah kematian, kill, skor tim,
    // streak, assist, maupun killfeed
    if (matchDecided(ctx.match.state)) {
      bus.emit('death', { entityId: victim.id, impulse, grenade });
      victim.dmgBy.clear(); victim.flashedBy = 0;
      return;
    }
    victim.stats.deaths++;
    // jatuh / granat sendiri setelah ditembak musuh (≤ 5 s): kill dikreditkan ke penyerang musuh terakhir
    let killer = attacker;
    if ((!killer || killer === victim) && weapon !== 'c4') {   // ledakan C4 (Bomb Mission): tanpa kredit kill (keputusan pengguna)
      let best: Entity | null = null, bestT = -Infinity;
      for (const [id, r] of victim.dmgBy) {
        const a = ctx.byId.get(id);
        if (a && a.team !== victim.team && ctx.time - r.t <= XA.killCreditWindow && r.t > bestT) { best = a; bestT = r.t; }
      }
      if (best) killer = best;
    }
    const scored = !!killer && killer !== victim && killer.team !== victim.team;
    if (scored && killer) {
      killer.stats.kills++;
      killer.stats.score += XCFG.scoring.kill + (headshot ? XCFG.scoring.headshotBonus : 0);
      if (headshot) killer.stats.hsKills++;
      killer.streak++;
      killer.stats.bestStreak = Math.max(killer.stats.bestStreak, killer.streak);
      if (!isRoundMode(ctx.match.mode)) this.scores[killer.team]++;   // Eliminasi / Bomb Mission: skor tim = ronde yang dimenangkan
    }
    // bunuh diri / jatuh tanpa penyerang: tercatat sebagai kematian tanpa poin
    bus.emit('death', { entityId: victim.id, impulse, grenade });
    bus.emit('kill', { killerId: scored && killer ? killer.id : victim.id, victimId: victim.id, weaponId: weapon, headshot });
    // assist: musuh lain yang memberi damage ≤ 10 s terakhir
    const helped = new Set<number>();
    for (const [id, r] of victim.dmgBy) {
      if (scored && killer && id === killer.id) continue;
      const a = ctx.byId.get(id);
      if (!a || a.team === victim.team || ctx.time - r.t > XA.assistWindow) continue;
      a.stats.assists++;
      a.stats.score += XA.assistScore;
      helped.add(a.id);
      bus.emit('assist', { entityId: a.id, victimId: victim.id });
    }
    // assist flash: musuh korban yang membutakannya (cukup kuat) ≤ assistWindow s sebelum mati / masih silau (bila belum dapat assist)
    const FX = XCFG.flash, fa = victim.flashedBy ? ctx.byId.get(victim.flashedBy) : undefined;
    if (fa && fa.team !== victim.team && !helped.has(fa.id) && !(scored && killer && fa.id === killer.id) && victim.blindX
      && victim.flashS >= FX.assistMin && (ctx.time - victim.blindAt <= FX.assistWindow || flashWhite(victim.blindX, ctx.time - victim.blindAt) > 0.3)) {
      fa.stats.assists++;
      fa.stats.score += XA.assistScore;
      bus.emit('assist', { entityId: fa.id, victimId: victim.id, flash: true });
    }
    victim.dmgBy.clear(); victim.flashedBy = 0;
  }

  teamOf(e: Entity) { return ctx.entities.filter(o => o.team === e.team); }
}
