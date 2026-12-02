// tests/gameLoop.test.ts — ketahanan loop game (QA 2026-12-02, STB-02): satu exception di loop (hook update / fixedUpdate / render,
// handler event bus, AudioParam NaN) dulu membekukan game SELAMANYA tanpa pesan — GameLoop.frame menjadwalkan requestAnimationFrame
// berikutnya SESUDAH step, EventBus.emit tanpa isolasi per handler, audio menulis AudioParam tanpa cek finit. Di host online snapshot
// berhenti → semua teman masuk alur pindah host. requestAnimationFrame & AudioContext tiruan (node).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { GameLoop, type LoopHooks, type LoopPhase } from '../src/core/GameLoop';
import { EventBus, caught } from '../src/core/EventBus';
import { SpatialSynthAudio } from '../src/audio/SpatialSynthAudio';
import { VoicePlayer } from '../src/audio/VoicePlayer';
import { CFG } from '../src/config/gameConfig';

const STEP_MS = CFG.world.fixedStep * 1000;
let rafQ: ((t: number) => void)[] = [];
let now = 1000;

beforeEach(() => {
  rafQ = []; now = 1000;
  vi.stubGlobal('requestAnimationFrame', (cb: (t: number) => void) => { rafQ.push(cb); return rafQ.length; });
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

/** Jalankan satu callback rAF yang tertunda (frame browser berikutnya) pada waktu `now` + dt ms. */
function tick(dtMs = STEP_MS) {
  now += dtMs;
  const q = rafQ; rafQ = [];
  expect(q.length).toBe(1);                         // tepat satu frame berikutnya terjadwal (rantai tidak putus, tidak ganda)
  q[0](now);
}

function hooks(failAt: Partial<Record<LoopPhase, number>>) {
  const n = { beginFrame: 0, fixedUpdate: 0, update: 0, render: 0, endFrame: 0 };
  const h: LoopHooks = {
    beginFrame: () => { if (++n.beginFrame === failAt.beginFrame) throw new Error('beginFrame gagal'); },
    fixedUpdate: () => { if (++n.fixedUpdate === failAt.fixedUpdate) throw new Error('fixedUpdate gagal'); },
    update: () => { if (++n.update === failAt.update) throw new Error('update gagal'); },
    render: () => { if (++n.render === failAt.render) throw new Error('render gagal'); },
    endFrame: () => { if (++n.endFrame === failAt.endFrame) throw new Error('endFrame gagal'); },
  };
  return { h, n };
}

describe('GameLoop: exception di hook tidak membekukan game', () => {
  for (const phase of ['beginFrame', 'fixedUpdate', 'update', 'render', 'endFrame'] as LoopPhase[]) {
    it(`${phase} melempar sekali → frame berikutnya tetap terjadwal & berjalan; fase lain di frame itu tetap jalan`, () => {
      const { h, n } = hooks({ [phase]: 3 });
      const loop = new GameLoop(h);
      const seen: LoopPhase[] = [];
      loop.onError = (_e, p) => seen.push(p);
      loop.start();
      for (let i = 0; i < 10; i++) tick();
      expect(loop.errors).toBe(1);
      expect(seen).toEqual([phase]);
      // semua fase dipanggil tiap frame (10 frame), termasuk frame yang gagal; fixed step tetap maju (tanpa "mengejar" sisa)
      expect([n.beginFrame, n.update, n.render, n.endFrame]).toEqual([10, 10, 10, 10]);
      expect(n.fixedUpdate).toBeGreaterThanOrEqual(8);
      expect(n.fixedUpdate).toBeLessThanOrEqual(10);
      loop.stop();
    });
  }

  it('exception berulang tiap frame: loop tetap jalan, laporan konsol dibatasi (maks ±1×/s per fase)', () => {
    const errs = vi.mocked(console.error);
    errs.mockClear();
    const h: LoopHooks = { beginFrame() {}, fixedUpdate() {}, update() { throw new Error('rusak terus'); }, render() {}, endFrame() {} };
    const loop = new GameLoop(h);
    const t0 = Date.now();
    loop.start();
    for (let i = 0; i < 120; i++) tick();
    expect(loop.errors).toBe(120);
    expect(errs.mock.calls.length).toBeLessThanOrEqual(1 + Math.ceil((Date.now() - t0) / 1000));
    loop.stop();
    tick();                                          // frame yang sudah terjadwal saat stop: tidak menjadwalkan lagi
    expect(rafQ.length).toBe(0);
  });

  it('jalur normal tidak berubah: akumulator fixed step 60 Hz & batas substep (spiral-of-death) tetap', () => {
    const { h, n } = hooks({});
    const loop = new GameLoop(h);
    loop.start();
    tick(STEP_MS * 2.5);                             // 2 step, sisa 0.5
    expect(n.fixedUpdate).toBe(2);
    tick(STEP_MS * 0.5 + 0.01);                      // sisa genap → 1 step
    expect(n.fixedUpdate).toBe(3);
    loop.stop();
  });
});

describe('EventBus: satu handler gagal tidak membatalkan yang lain', () => {
  it('handler pertama melempar → handler kedua tetap dipanggil, emit tidak melempar, error dihitung & dilaporkan', () => {
    const b = new EventBus(), got: number[] = [];
    const c0 = caught.count;
    b.on('dryfire', () => { throw new Error('handler rusak'); });
    b.on('dryfire', (e) => got.push(e.entityId));
    expect(() => b.emit('dryfire', { entityId: 7 })).not.toThrow();
    expect(() => b.emit('dryfire', { entityId: 8 })).not.toThrow();
    expect(got).toEqual([7, 8]);
    expect(caught.count - c0).toBe(2);
    expect(vi.mocked(console.error)).toHaveBeenCalled();
  });
  it('handler yang melepas dirinya sendiri saat emit: perilaku lama tetap (tanpa exception)', () => {
    const b = new EventBus(), got: string[] = [];
    const off = b.on('pin', () => { got.push('a'); off(); });
    b.on('pin', () => got.push('b'));
    b.emit('pin', { entityId: 1 });
    b.emit('pin', { entityId: 1 });
    expect(got).toEqual(['a', 'b']);   // daftar disusutkan saat emit: handler berikutnya dilewati sekali (perilaku lama)
  });
});

/** AudioParam tiruan seperti Chrome: nilai tak-finit → TypeError. */
function param() {
  const chk = (v: number) => { if (!Number.isFinite(v)) throw new TypeError('The provided float value is non-finite.'); };
  let val = 0;
  return {
    get value() { return val; }, set value(v: number) { chk(v); val = v; },
    setValueAtTime: vi.fn((v: number, t: number) => { chk(v); chk(t); }),
    setTargetAtTime: vi.fn((v: number, t: number, k: number) => { chk(v); chk(t); chk(k); }),
    cancelScheduledValues: vi.fn(), exponentialRampToValueAtTime: vi.fn((v: number, t: number) => { chk(v); chk(t); }),
  };
}
const node = () => ({ connect(n: unknown) { return n; }, disconnect() {}, gain: param(), frequency: param(), positionX: param(),
  positionY: param(), positionZ: param(), type: '', panningModel: '', distanceModel: '', rolloffFactor: 1, refDistance: 1, maxDistance: 1 });

describe('audio: posisi / nilai NaN tidak melempar dari loop game', () => {
  it('SpatialSynthAudio: suara berposisi NaN / gain NaN dilewati; listener dengan kamera NaN tidak disentuh', () => {
    const a = new SpatialSynthAudio();
    const L = { positionX: param(), positionY: param(), positionZ: param(), forwardX: param(), forwardY: param(), forwardZ: param(),
      upX: param(), upY: param(), upZ: param() };
    const ac = { state: 'running', currentTime: 1, listener: L, createGain: vi.fn(node), createBiquadFilter: vi.fn(node), createPanner: vi.fn(node) };
    (a as unknown as { ac: unknown }).ac = ac;
    (a as unknown as { tinnitusLp: unknown }).tinnitusLp = node();
    const recipe = vi.fn(() => 0.1);
    expect(() => a.play(recipe, 'shot', new THREE.Vector3(NaN, 0, 0), 1)).not.toThrow();
    expect(() => a.play(recipe, 'impact', new THREE.Vector3(0, Infinity, 0), 1)).not.toThrow();
    expect(() => a.play(recipe, 'own', null, 1, NaN)).not.toThrow();
    expect(ac.createGain).not.toHaveBeenCalled();
    expect(recipe).not.toHaveBeenCalled();
    const cam = new THREE.PerspectiveCamera();
    cam.position.set(NaN, 4, 0);
    expect(() => a.updateListener(cam)).not.toThrow();
    expect(L.positionX.setValueAtTime).not.toHaveBeenCalled();
    cam.position.set(1, 4, 2); cam.updateMatrixWorld();
    expect(() => a.updateListener(cam)).not.toThrow();
    expect(L.positionX.setValueAtTime).toHaveBeenCalledWith(1, 1);   // nilai berhingga tetap dikirim
    expect(() => a.tinnitus(NaN)).not.toThrow();
  });

  it('VoicePlayer.mix: nilai tak-finit dilewati (campuran terakhir tetap), nilai berhingga diterapkan', () => {
    const ac = { currentTime: 2, createGain: node, createBiquadFilter: node, createPanner: node };
    const vp = new VoicePlayer(ac as unknown as AudioContext, node() as unknown as AudioNode);
    expect(() => vp.mix(0.5, 8000, 1, 2, 3)).not.toThrow();
    expect(vp.gain).toBe(0.5);
    expect(() => vp.mix(NaN, 8000, 1, 2, 3)).not.toThrow();
    expect(() => vp.mix(0.4, 8000, NaN, 2, 3)).not.toThrow();
    expect(() => vp.mix(0.4, Infinity, 1, 2, 3)).not.toThrow();
    expect(vp.gain).toBe(0.5);
  });
});
