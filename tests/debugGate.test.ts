// tests/debugGate.test.ts — gerbang alat uji & debug (keputusan pengguna 2026-12-02, QA #2 SEC-06-prod: "A saja demi keamanan game"):
// di situs publik panel debug `, window.__game / __ctx, simulator jaringan ?netlag/?netjitter/?netloss, ?autostart & ?signal=local hanya
// aktif dengan ?debug=1 (dev server selalu).
import { describe, expect, it } from 'vitest';
import { debugAllowed } from '../src/core/debugGate';
import MAIN from '../src/main.ts?raw';
import PEER from '../src/net/Peer.ts?raw';
import SIGNALING from '../src/net/Signaling.ts?raw';
import GAME from '../src/game/Game.ts?raw';

const lf = (s: string) => s.replace(/\r\n/g, '\n');

describe('gerbang alat debug', () => {
  it('situs publik: hanya debug=1 yang membuka; link room yang disisipi parameter uji tidak membuka apa pun; dev server selalu', () => {
    expect(debugAllowed('', false)).toBe(false);
    expect(debugAllowed('?room=ABC123&netloss=90&netlag=500&netjitter=200', false)).toBe(false);
    expect(debugAllowed('?autostart=1&signal=local', false)).toBe(false);
    expect(debugAllowed('?debug=0', false)).toBe(false);
    expect(debugAllowed('?debug', false)).toBe(false);
    expect(debugAllowed('?debug=true', false)).toBe(false);
    expect(debugAllowed('?debug=1', false)).toBe(true);
    expect(debugAllowed('?map=apex&debug=1&autostart=practice', false)).toBe(true);
    expect(debugAllowed('', true)).toBe(true);
  });
  it('setiap pintu masuk memakai gerbang (penjaga regresi sumber)', () => {
    expect(lf(MAIN)).toMatch(/if \(DEBUG\) Object\.assign\(window as object, \{ __game: game, __ctx: ctx \}\);/);
    expect(lf(MAIN)).not.toMatch(/^Object\.assign\(window[^\n]*__game/m);
    expect(lf(PEER)).toMatch(/if \(typeof location === 'undefined' \|\| !DEBUG\) return null;/);
    expect(lf(SIGNALING)).toMatch(/const forceLocal = DEBUG && /);
    const game = lf(GAME);
    expect(game).toMatch(/const auto = DEBUG \? new URLSearchParams\(location\.search\)\.get\('autostart'\) : null;/);
    expect(game).toMatch(/if \(code === 'Backquote' && DEBUG\) \{ this\.debugPanel\.toggle\(\);/);
    expect(game.match(/debugPanel\.toggle\(\)/g)).toHaveLength(1);   // tidak ada jalan lain membuka panel
    expect(game).toMatch(/prepass: !\(DEBUG && new URLSearchParams\(location\.search\)\.get\('prepass'\) === '0'\)/);   // ?prepass=0 (O-01)
    expect(game).toMatch(/cull: !\(DEBUG && new URLSearchParams\(location\.search\)\.get\('cull'\) === '0'\)/);   // ?cull=0 (O-10)
    expect(game.match(/get\('(prepass|cull)'\)/g)).toHaveLength(2);   // satu-satunya pembacaan kedua saklar uji
  });
});
