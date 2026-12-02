// tests/uiQa.test.ts — QA menyeluruh UI 2026-12-02 (grup G4: menu, HUD, chat, kontrol keyboard/sentuh & CSS). Logika murni + aturan CSS
// yang menjaga temuan QA: label & angka dari host tidak menyisipkan HTML (SEC-01b), cincin masak flashbang (SEN-04), prompt per
// perangkat (UX-07a), toast bertumpuk & lama tampil menurut panjang (UX-08), tata letak HUD jendela kecil & mode HP (UX-09/10/14a),
// "Reset ke bawaan" hanya pengaturan (UX-05), tombol sentuh dijepit di dalam layar (UX-12), medali streak = Entity.streak (MODE-05),
// ketukan menu pesan cepat tanpa event mouse tiruan (UX-01), pemanasan efek bintang kill (STB-07).
import { describe, expect, it, vi } from 'vitest';
import CSS from '../src/ui/hud.css?raw';
import { CFG } from '../src/config/gameConfig';
import { XCFG } from '../src/config/extraConfig';
import { DEFAULT_BINDS } from '../src/core/Bindings';
import {
  actionPrompt, boardRowsHtml, cookRing, escHtml, pickMvp, promptDev, resultRowsHtml, statN, toastDuration, ToastStack, weaponLabel,
  type BoardEnt,
} from '../src/ui/Hud';
import { DEFAULTS, KEEP_ON_RESET, RESET_KEYS, resetSettings, validate, type Settings } from '../src/ui/Settings';
import { TOUCH_DEFAULTS, TOUCH_IDS, clampCenter, clampPos, hudCenter, hudStyle } from '../src/core/touchLayout';
import { nextMedal, syncStreak, type KillTrack } from '../src/ui/Announcer';
import { onTap } from '../src/ui/Chat';

/** Hapus komentar CSS (aturan dicari tanpa tersangkut teks penjelas). */
const css = CSS.replace(/\/\*[\s\S]*?\*\//g, '');
/** Isi blok aturan untuk selektor persis (pertama yang cocok). */
const rule = (sel: string) => {
  const i = css.indexOf(sel + ' {');
  return i < 0 ? '' : css.slice(i, css.indexOf('}', i));
};

describe('SEC-01b: label senjata & statistik dari host tidak pernah masuk innerHTML mentah', () => {
  it('weaponLabel: id dikenal → nama; id asing / HTML → "?" (tidak pernah input mentah)', () => {
    expect(weaponLabel('m416')).toBe('M416');
    expect(weaponLabel('k400')).toBe('K-400');
    expect(weaponLabel('knife')).toBe('Pisau');
    for (const bad of ['<img src=x onerror=alert(1)>', 'constructor', '__proto__', 'toString', '', 42, null] as unknown[]) {
      expect(weaponLabel(bad as never)).toBe('?');
    }
  });

  it('escHtml & statN: teks → entitas HTML; angka rusak / string / objek → bilangan bulat ≥ 0', () => {
    expect(escHtml('<b a="1">&\'')).toBe('&lt;b a=&quot;1&quot;&gt;&amp;&#39;');
    expect(escHtml(undefined)).toBe('');
    expect(statN(7.6)).toBe(8); expect(statN('12')).toBe(12); expect(statN(-5)).toBe(0);
    for (const v of ['<img>', NaN, Infinity, {}, [], null, undefined, '1e999']) expect(statN(v)).toBe(0);
  });

  const ent = (o: Omit<Partial<BoardEnt>, 'stats'> & { stats?: Partial<BoardEnt['stats']> }): BoardEnt => ({
    team: 'blue', name: 'A', isPlayer: false, alive: true, ping: -1, ...o,
    stats: { kills: 0, deaths: 0, assists: 0, score: 0, shots: 0, hits: 0, hsHits: 0, damage: 0, bestStreak: 0, plants: 0, defuses: 0, ...o.stats },
  });
  const inject = '<img src=x onerror=alert(1)>';
  const evil = ent({
    name: `<script>x</script>`,
    stats: { kills: inject, deaths: '<b>', assists: { a: 1 }, score: '<svg/onload=1>', shots: 'x', hits: inject, hsHits: [], damage: inject,
      bestStreak: inject, plants: inject, defuses: inject },
  });

  it('papan skor HUD & tabel hasil: statistik berupa string/objek tidak melempar & tidak menyisipkan elemen', () => {
    const rows = boardRowsHtml([evil, ent({ name: 'B', stats: { kills: 3, deaths: 1, score: 300, shots: 10, hits: 5, hsHits: 1 } })], 'blue', true);
    const rows2 = resultRowsHtml([evil], 'blue', null, true);
    for (const html of [rows, rows2]) {
      expect(html).not.toMatch(/<(img|script|svg|b)[\s>/]/);
      expect(html).toContain('&lt;script&gt;');
    }
    expect(rows).toContain('<td>3</td><td>1</td>');            // angka sah tetap tampil (K 3, D 1)
    expect(rows).toContain('<td>50%</td><td>20%</td>');        // akurasi 5/10, % HS 1/5
    expect(rows2).toContain('<td>0.00</td>');                  // K/D dari angka yang sudah dijepit (dulu .toFixed pada string = error)
  });

  it('MVP layar hasil hanya bila skor tertinggi > 0 (dulu "Kamu — 0 poin")', () => {
    expect(pickMvp([ent({ name: 'A' }), ent({ name: 'B', isPlayer: true })])).toBeNull();
    const b = ent({ name: 'B', stats: { score: 250 } });
    expect(pickMvp([ent({ name: 'A', stats: { score: 100 } }), b, ent({ name: 'C', stats: { score: '9999<x>' } })])).toBe(b);
  });
});

describe('SEN-04: cincin hitung mundur granat yang dimasak = sumbu JENISNYA', () => {
  it('flashbang 1.6 s: sisa 69/37/12 % di 0.5/1.0/1.4 s, merah di 0.5 s terakhir; K-400 3.5 s tidak berubah', () => {
    const F = XCFG.flash.fuse, G = CFG.grenade.fuse;
    for (const t of [0.5, 1.0, 1.4]) expect(cookRing('flash', t).k).toBeCloseTo((F - t) / F, 6);
    expect(cookRing('flash', 1.0).red).toBe(false);
    expect(cookRing('flash', F - 0.4).red).toBe(true);
    expect(cookRing('flash', 5).k).toBe(0);
    expect(cookRing('frag', 1).k).toBeCloseTo((G - 1) / G, 6);
    expect(cookRing('frag', G - 1.2).red).toBe(false);
    expect(cookRing('frag', G - 0.8).red).toBe(true);
    const out = { k: 0, red: false };
    expect(cookRing('flash', 0.2, out)).toBe(out);             // tanpa alokasi per frame
  });
});

describe('UX-07a: prompt HUD menyebut tombol perangkat yang dipakai', () => {
  const b = { ...DEFAULT_BINDS };
  it('keyboard = tombol terpetakan; gamepad = X (tahan) / R3 / Y; HP = nama tombol layar, tanpa [E]/[R]/[F]', () => {
    expect(promptDev(true, true)).toBe('touch'); expect(promptDev(false, true)).toBe('pad'); expect(promptDev(false, false)).toBe('kb');
    expect(actionPrompt('kb', b, 'plant', 'A')).toMatch(/^Tahan \[E\] untuk menanam bom di A \(4 detik\)$/);
    expect(actionPrompt('pad', b, 'plant', 'A')).toMatch(/^Tahan \[X\]/);
    expect(actionPrompt('pad', b, 'defuse')).toMatch(/^Tahan \[X\]/);
    expect(actionPrompt('pad', b, 'reload')).toBe('[X] Reload');
    expect(actionPrompt('pad', b, 'empty')).toBe('Amunisi habis — [Y] pistol · [R3] pukul');
    for (const k of ['plant', 'defuse', 'pickup', 'empty', 'emptyMelee', 'reload'] as const) {
      const t = actionPrompt('touch', b, k, k === 'plant' ? 'B' : 'ambil M416 (30/90)');
      expect(t, k).not.toMatch(/\[[A-Z0-9]+\]/);
    }
    expect(actionPrompt('touch', b, 'plant', 'B')).toContain('TANAM');
    expect(actionPrompt('touch', b, 'defuse')).toContain('JINAK');
    expect(actionPrompt('touch', b, 'empty')).toContain('PUKUL');
  });
});

describe('UX-08: toast bertumpuk, lama tampil menurut panjang teks', () => {
  const LONG = 'Semua teman terputus. Kalau internetmu sempat putus, buka menu (Esc) → "Gabung ke host baru"';
  it('pesan pendek = toastTime (1.6 s); 92 karakter ≥ 5 s; maks 6 s', () => {
    expect(toastDuration('Hanya senjata utama yang bisa dibuang')).toBeCloseTo(Math.max(XCFG.drop.toastTime, 37 * 0.06), 6);
    expect(toastDuration('ok')).toBe(XCFG.drop.toastTime);
    expect(toastDuration(LONG)).toBeGreaterThanOrEqual(5);
    expect(toastDuration('x'.repeat(500))).toBe(6);
  });
  it('tidak menimpa: maks 3 tampil (terlama dibuang), pesan sama dipindah ke bawah, habis waktu → hilang', () => {
    const s = new ToastStack();
    s.push('a'); s.push(LONG); s.push('b');
    expect(s.items.map(x => x.text)).toEqual(['a', LONG, 'b']);
    s.push('a');                                                 // sama → ke bawah, waktunya diperbarui
    expect(s.items.map(x => x.text)).toEqual([LONG, 'b', 'a']);
    s.push('c');
    expect(s.items.map(x => x.text)).toEqual(['b', 'a', 'c']);   // penuh → terlama dibuang
    s.push('   '); s.push('');
    expect(s.items).toHaveLength(3);
    expect(s.tick(XCFG.drop.toastTime + 0.01)).toBe(true);
    expect(s.items).toHaveLength(0);
    s.push(LONG);
    expect(s.tick(4.9)).toBe(false);                             // instruksi panjang masih terbaca setelah 4.9 s
    expect(s.items).toHaveLength(1);
  });
});

describe('UX-05: "Reset ke bawaan" hanya mengembalikan PENGATURAN', () => {
  it('setiap kunci Settings diklasifikasikan TEPAT satu kali (direset / dipertahankan) — kunci baru wajib diklasifikasikan', () => {
    const keep = new Set<string>(KEEP_ON_RESET), reset = new Set<string>(RESET_KEYS);
    for (const k of Object.keys(DEFAULTS)) expect(keep.has(k) !== reset.has(k), `kunci "${k}"`).toBe(true);
    for (const k of [...keep, ...reset]) expect(k in DEFAULTS, `kunci asing "${k}"`).toBe(true);
    expect(keep.size + reset.size).toBe(Object.keys(DEFAULTS).length);
  });

  it('karakter, loadout (pistol + optik, jarak dekat), nama, 3 template sentuh & template aktif, petunjuk tetap; sensitivitas dll. kembali', () => {
    const tpl = [{ layout: { fire: { x: 0.3, y: 0.4, s: 90 } }, fixedStick: true }, { layout: {}, fixedStick: false },
      { layout: { jump: { x: 0.9, y: 0.9, s: 70 } }, fixedStick: false }];
    const cur: Settings = validate({ ...DEFAULTS, charVariant: 'v', weapon: 'akm', scope: 'x4', pistol: 'glock18', pscope: 'reddot',
      melee: 'kukri', playerName: 'Budi', touchTemplates: tpl, touchTemplate: 2, touchHintSeen: true, map: 'steelyard', mode: 'bomb',
      preset: 'HIGH', sens: 2.5, volMaster: 10, fov: 90, xhColor: '#00ff00', touchSens: 2, gyroMode: 'always', killStars: false } as unknown as Partial<Settings>);
    expect([cur.charVariant, cur.weapon, cur.scope, cur.pistol, cur.pscope, cur.melee, cur.playerName])
      .toEqual(['v', 'akm', 'x4', 'glock18', 'reddot', 'kukri', 'Budi']);   // bukan bawaan (m416 / reddot / deagle / iron / knife)
    const r = resetSettings(cur);
    expect([r.charVariant, r.weapon, r.scope, r.pistol, r.pscope, r.melee, r.playerName])
      .toEqual([cur.charVariant, cur.weapon, cur.scope, cur.pistol, cur.pscope, cur.melee, 'Budi']);
    expect(r.touchTemplates).toEqual(cur.touchTemplates);
    expect([r.touchTemplate, r.touchHintSeen, r.map, r.mode, r.preset]).toEqual([2, true, 'steelyard', 'bomb', 'HIGH']);
    for (const k of RESET_KEYS) expect(r[k], k).toEqual(DEFAULTS[k]);
    expect(r.touchTemplates).not.toBe(cur.touchTemplates);      // salinan bersih (validate), bukan referensi bersama
  });
});

describe('UX-12: tombol sentuh, joystick tetap, radar & bar slot selalu di dalam area aman', () => {
  it('clampCenter: pusat dijepit setengah ukuran dari tepi; sama dengan CSS clampPos', () => {
    expect(clampCenter(0.5, 60, 667)).toBeCloseTo(333.5, 6);
    expect(clampCenter(0.99, 160, 932)).toBe(932 - 80);          // LOMPAT 160 px di pojok kanan bawah (laporan QA: 71 px keluar)
    expect(clampCenter(0.01, 38, 375)).toBe(19);
    expect(clampCenter(0.5, 500, 400)).toBe(250);                 // lebih besar dari area: tepi kiri di 0 (= CSS clamp)
    expect(clampPos(0.25, 58)).toBe('clamp(29px, 25.00%, calc(100% - 29px))');
  });

  it('template dari HP besar dipakai di HP kecil: setiap tombol 100% di dalam layar; posisi bawaan TIDAK berubah', () => {
    const big = { w: 932, h: 430 }, small = [[667, 375], [740, 360], [844, 390], [932, 430]];
    for (const id of TOUCH_IDS) {
      const s = 160, p = { x: 0.99, y: 0.99 };                    // posisi ekstrem dari editor lama (pusat 0.01–0.99)
      for (const [w, h] of small) {
        const cx = clampCenter(p.x, s, w), cy = clampCenter(p.y, s, h);
        expect(cx - s / 2).toBeGreaterThanOrEqual(0); expect(cx + s / 2).toBeLessThanOrEqual(w);
        expect(cy - s / 2).toBeGreaterThanOrEqual(0); expect(cy + s / 2).toBeLessThanOrEqual(h);
      }
      const d = TOUCH_DEFAULTS[id];
      for (const [w, h] of [...small, [big.w, big.h]]) {
        expect(clampCenter(d.x, d.s, w), id).toBeCloseTo(d.x * w, 6);
        expect(clampCenter(d.y, d.s, h), id).toBeCloseTo(d.y * h, 6);
      }
    }
  });

  it('hudStyle dengan id: pusat radar / bar slot dijepit (CSS clamp, ikut area aman); tanpa id = perilaku lama', () => {
    const st = hudStyle({ x: 0.99, y: 0.02, s: 100 }, 'slots')!;
    expect(st.left).toMatch(/^clamp\(calc\(env\(safe-area-inset-left, 0px\) \+ 170px\), calc\(.*\* 0\.99\), calc\(100% - env\(safe-area-inset-right, 0px\) - 170px\)\)$/);
    expect(st.top).toMatch(/^clamp\(calc\(env\(safe-area-inset-top, 0px\) \+ 18px\), /);
    const mm = hudStyle({ x: 0.5, y: 0.5, s: 150 }, 'minimap')!;
    expect(mm.left).toContain('+ 81px)');                                                 // 108 × 1.5 / 2
    expect(mm.top).toMatch(/\+ 81px\), .* - 120px\)\)$/);                                // kotak 54 ke atas, 80 (+ nama area) ke bawah × 1.5
    expect(hudStyle({ x: 0.25, y: 0.8, s: 120 })!.left.startsWith('calc(')).toBe(true);
  });

  it('hudCenter (editor) = jepit hudStyle: radar di pojok kanan bawah → kotak + nama area 2 baris tetap di layar', () => {
    const c = hudCenter('minimap', 0.99, 0.99, 1, 932, 430);
    expect(c).toEqual({ x: 932 - 54, y: 430 - 80 });
    expect(hudCenter('minimap', 0.01, 0.01, 1, 667, 375)).toEqual({ x: 54, y: 54 });
    expect(hudCenter('slots', 0.5, 0.95, 1, 667, 375, 360).x).toBeCloseTo(333.5, 6);   // lebar terukur bar slot dipakai bila ada
    expect(hudCenter('slots', 0.99, 0.5, 1, 667, 375, 360).x).toBe(667 - 180);
  });
});

describe('MODE-05: medali streak mengikuti Entity.streak (sumber bintang kill & papan "Streak Terpanjang")', () => {
  /** Simulasi Announcer: entitas menaikkan streak SEBELUM event kill; ronde baru (SpawnSystem.applySpawn) menolkannya. */
  const run = (rounds: number[]) => {
    const st: KillTrack = { multi: 0, lastT: -99, streak: 0 };
    const medals: (string | null)[] = [];
    let entStreak = 0, t = 0;
    for (const kills of rounds) {
      entStreak = 0;                                               // ronde baru: Entity.streak = 0, pelacak medali TIDAK direset (Game)
      for (let i = 0; i < kills; i++) {
        t += 5.2;                                                  // jeda > jendela multi-kill
        entStreak++;
        syncStreak(st, entStreak);
        medals.push(nextMedal(st, t, { headshot: false, firstBlood: false, weapon: 'm416' }).medal);
      }
    }
    return medals;
  };
  it('Eliminasi/Bomb: 3 kill ronde 1 + 2 kill ronde 2 → tanpa KILLING SPREE (dulu muncul di kill ke-2 ronde 2)', () => {
    expect(run([3, 2])).not.toContain('KILLING SPREE');
  });
  it('TDM / satu nyawa: 5 kill beruntun → KILLING SPREE tepat di kill ke-5; 10 → RAMPAGE', () => {
    const m = run([10]);
    expect(m.indexOf('KILLING SPREE')).toBe(4);
    expect(m[9]).toBe('RAMPAGE');
  });
  it('nilai rusak → 0', () => {
    const st: KillTrack = { multi: 0, lastT: -99, streak: 9 };
    syncStreak(st, NaN); expect(st.streak).toBe(0);
    syncStreak(st, 0); expect(st.streak).toBe(0);
  });
});

describe('UX-01: menu pesan cepat mode HP — ketukan tanpa event mouse tiruan', () => {
  const fakeRow = () => new EventTarget() as unknown as HTMLElement;
  const touchEnd = (cancelable = true) => new Event('touchend', { cancelable });
  const ptr = (pointerType: string) => Object.assign(new Event('pointerup', { cancelable: true }), { pointerType });

  it('touchend: aksi + preventDefault (browser tidak membuat mousedown/klik tiruan yang mem-blur kotak ketik)', () => {
    const r = fakeRow(), fn = vi.fn();
    onTap(r, fn);
    const e = touchEnd();
    r.dispatchEvent(e);
    expect(fn).toHaveBeenCalledTimes(1);
    expect(e.defaultPrevented).toBe(true);
    r.dispatchEvent(ptr('touch'));                               // pointerup sentuhan yang sama tidak menjalankan aksi kedua kali
    expect(fn).toHaveBeenCalledTimes(1);
  });
  it('jari menggeser (touchend tak bisa dibatalkan) = bukan ketukan; mouse / pena tetap lewat pointerup', () => {
    const r = fakeRow(), fn = vi.fn();
    onTap(r, fn);
    r.dispatchEvent(touchEnd(false));
    expect(fn).not.toHaveBeenCalled();
    r.dispatchEvent(ptr('mouse')); r.dispatchEvent(ptr('pen'));
    expect(fn).toHaveBeenCalledTimes(2);
  });
});

describe('CSS HUD: jendela kecil (UX-09), mode HP (UX-10/14a), pemanasan bintang (STB-07)', () => {
  it('chat HUD: tinggi maks + overflow (tidak keluar layar atas / menutup radar), baris terbaru tetap terlihat, maks 2 baris per pesan', () => {
    const f = rule('.chat-feed'), l = rule('.chat-line');
    expect(f).toMatch(/max-height:\s*calc\(100% - 96px - 300px\)/);
    expect(f).toMatch(/overflow:\s*hidden/); expect(f).toMatch(/justify-content:\s*flex-end/);
    expect(l).toMatch(/-webkit-line-clamp:\s*2/); expect(l).toMatch(/overflow:\s*hidden/); expect(l).toMatch(/flex-shrink:\s*0/);
    expect(rule('body.mobile .chat-feed')).toMatch(/max-height:\s*calc\(100% - 188px - 80px/);
  });
  it('killfeed: lebar maks sebelum kotak skor (desktop) / tombol K-400 (HP), nama dipotong "…"; prompt membungkus', () => {
    expect(rule('.killfeed')).toMatch(/max-width:\s*calc\(50vw - 215px\)/);
    expect(rule('body.mobile .killfeed')).toMatch(/max-width:\s*calc\(33vw - 52px\)/);
    expect(rule('.killfeed .n')).toMatch(/text-overflow:\s*ellipsis/);
    expect(rule('.prompt')).not.toMatch(/nowrap/);
    expect(rule('.cue')).toMatch(/max-width:\s*calc\(100vw - 2 \* \(32px \+ var\(--chat-w\)\)\)/);
    expect(rule('body.mobile .cue')).toMatch(/max-width:\s*min\(calc\(53vw - 70px\), calc\(100vw - 2 \* \(14px \+ var\(--mchat-w\)/);
    expect(rule('body.mobile .cue.use')).toMatch(/max-width:\s*min\(calc\(32vw - 72px\), /);
  });
  it('mode HP: select setinggi tombol (40 px), hasil match satu tingkat gulir, nama area radar 2 baris', () => {
    expect(css).toMatch(/body\.mobile \.menu button, body\.mobile \.menu select \{ min-height: 40px; \}/);
    expect(rule('body.mobile .menu .scoreboard.res-board')).toMatch(/max-height:\s*none/);
    expect(rule('body.mobile .minimap .zone')).toMatch(/-webkit-line-clamp:\s*2/);
  });
  it('pemanasan efek bintang: tak terlihat & tak menerima sentuhan', () => {
    const w = rule('.ks-warm');
    expect(w).toMatch(/opacity:\s*0\.01/); expect(w).toMatch(/pointer-events:\s*none/); expect(w).toMatch(/position:\s*absolute/);
  });
});
