// tests/lobby.test.ts — room / lobby main bareng (permintaan pengguna): 5v5, slot kosong diisi bot, pindah tim, siap, setelan host,
// kode room & link, nama aman, roster match, pilihan map (multi-map: map tertentu / Acak). Logika murni game/Lobby.ts.
import { describe, expect, it } from 'vitest';
import {
  Lobby, cleanName, cleanRoomSettings, formatRoomCode, isMapChoice, makeRoomCode, parseRoomCode, pickMap, validRoomPatch, type RoomSettings,
} from '../src/game/Lobby';
import { MAP_IDS } from '../src/world/maps/types';
import { XCFG } from '../src/config/extraConfig';
import { makeRng } from '../src/core/Rng';
import { validate } from '../src/ui/Settings';

const S = (): RoomSettings => ({ mode: 'tdm', scoreLimit: 50, timeLimit: 10, roundsToWin: 5, difficulty: 'normal', fillBots: true, map: 'brickhall', allTalk: true });
/** Room dengan host + n teman (teman masuk bergantian ke tim yang lebih sedikit). */
function room(n: number) {
  const L = new Lobby('K7RB2X', S());
  const host = L.join('Aldy', { local: true })!;
  const friends = Array.from({ length: n }, (_, i) => L.join('Teman' + i)!);
  return { L, host, friends };
}

describe('Kode room & nama', () => {
  it('kode 6 karakter dari alfabet tanpa I/O/0/1; tampil "XXX-XXX"', () => {
    const rng = makeRng(7);
    for (let i = 0; i < 200; i++) {
      const c = makeRoomCode(rng);
      expect(c).toHaveLength(XCFG.lobby.codeLen);
      expect([...c].every(ch => XCFG.lobby.codeAlphabet.includes(ch))).toBe(true);
    }
    expect(formatRoomCode('K7RB2X')).toBe('K7R-B2X');
  });
  it('kode dari ketikan bebas atau link room', () => {
    expect(parseRoomCode('k7r-b2x')).toBe('K7RB2X');
    expect(parseRoomCode(' K7R B2X ')).toBe('K7RB2X');
    expect(parseRoomCode('https://contoh.id/game/?room=K7RB2X')).toBe('K7RB2X');
    expect(parseRoomCode('K7RB2')).toBeNull();          // terlalu pendek
    expect(parseRoomCode('K7RB2O')).toBeNull();         // O tidak ada di alfabet
  });
  it('nama aman untuk HTML: tanpa < > & tanda kutip, maks 16, spasi dirapikan', () => {
    expect(cleanName('  <b>Aldy</b>  "x"  ')).toBe('bAldyb x');
    expect(cleanName('Raka_99.id-ok')).toBe('Raka_99.id-ok');
    expect(cleanName('Ayu Putri Lestari Sekali')).toHaveLength(XCFG.lobby.nameMax);
    expect(validate({ playerName: '<script>' } as never).playerName).toBe('script');
  });
});

describe('Room: 5v5, slot kosong diisi bot', () => {
  it('6 orang → 3 lawan 3 manusia + 4 bot pengisi (2 per tim), selalu 5v5', () => {
    const { L } = room(5);
    expect(L.humans('blue')).toHaveLength(3);
    expect(L.humans('red')).toHaveLength(3);
    expect(L.size('blue')).toBe(5); expect(L.size('red')).toBe(5);
    const bots = [...L.slots('blue'), ...L.slots('red')].filter(s => s.bot).length;
    expect(bots).toBe(4);
  });
  it('isi bot mati → hanya manusia; tim kosong tidak bisa mulai', () => {
    const { L, host } = room(0);
    L.setSettings(host.id, { fillBots: false });
    expect(L.size('red')).toBe(0);
    const c = L.canStart(host.id);
    expect(c.ok).toBe(false);
  });
  it('nama bot tetap per posisi slot: Biru 5 nama pertama, Merah 5 berikutnya', () => {
    const { L } = room(0);
    const names = XCFG.bots.names;
    expect(L.slots('blue').slice(1).map(s => s.bot)).toEqual(names.slice(1, 5));
    expect(L.slots('red').map(s => s.bot)).toEqual(names.slice(5, 10));
  });
  it('room penuh di 10 orang; pemain keluar → slotnya kembali bot; host keluar → host pindah', () => {
    const { L, host, friends } = room(9);
    expect(L.full).toBe(true);
    expect(L.join('Kesebelas')).toBeNull();
    L.leave(friends[0].id);
    expect(L.players).toHaveLength(9);
    expect(L.size(friends[0].team)).toBe(5);                 // slot kosong diisi bot lagi
    L.leave(host.id);
    expect(L.host?.id).toBe(friends[1].id);
    expect(L.host?.ready).toBe(true);
  });
});

describe('Room: tim, siap, host', () => {
  it('pindah tim hanya bila ada slot; status siap direset', () => {
    const { L, friends } = room(4);
    const f = friends[0];
    L.setReady(f.id, true);
    const to = f.team === 'blue' ? 'red' : 'blue';
    expect(L.switchTeam(f.id, to)).toBe(true);
    expect(f.ready).toBe(false);
    const full = room(9);
    const p = full.friends[0];
    expect(full.L.switchTeam(p.id, p.team === 'blue' ? 'red' : 'blue')).toBe(false);   // tim tujuan sudah 5 orang
  });
  it('mulai: hanya host, setelah semua teman siap', () => {
    const { L, host, friends } = room(2);
    expect(L.canStart(friends[0].id).ok).toBe(false);
    const c = L.canStart(host.id);
    expect(c.ok).toBe(false);
    if (!c.ok) expect(c.reason).toMatch(/2 pemain siap/);
    for (const f of friends) L.setReady(f.id, true);
    expect(L.canStart(host.id).ok).toBe(true);
    L.resetReady();
    expect(L.canStart(host.id).ok).toBe(false);              // setelah match: siap lagi
  });
  it('setelan & acak tim & keluarkan pemain hanya oleh host; acak tim seimbang', () => {
    const { L, host, friends } = room(6);
    expect(L.setSettings(friends[0].id, { mode: 'elim' })).toBe(false);
    expect(L.setSettings(host.id, { mode: 'elim', difficulty: 'hard' })).toBe(true);
    expect(L.settings.mode).toBe('elim');
    expect(L.shuffle(friends[0].id, makeRng(1))).toBe(false);
    expect(L.shuffle(host.id, makeRng(3))).toBe(true);
    expect(Math.abs(L.humans('blue').length - L.humans('red').length)).toBeLessThanOrEqual(1);
    expect(L.kick(friends[1].id, friends[2].id)).toBe(false);
    expect(L.kick(host.id, friends[2].id)).toBe(true);
    expect(L.players).toHaveLength(6);
  });
  it('roster match: tim pemain lokal, urutan slot, jenis kamu / teman / bot', () => {
    const { L, host, friends } = room(3);
    L.switchTeam(host.id, 'red');
    const r = L.roster(host.id);
    expect(r.playerTeam).toBe('red');
    expect(r.blue).toHaveLength(5); expect(r.red).toHaveLength(5);
    const all = [...r.blue, ...r.red];
    expect(all.filter(e => e.kind === 'you')).toHaveLength(1);
    expect(all.filter(e => e.kind === 'friend')).toHaveLength(friends.length);
    expect(all.filter(e => e.kind === 'bot')).toHaveLength(10 - 1 - friends.length);
    expect(r.red.find(e => e.kind === 'you')?.name).toBe('Aldy');
  });
});

describe('Pilihan map (multi-map): room & setelan', () => {
  it('host memilih map (tertentu / Acak); pemain lain tidak bisa; nilai tak dikenal ditolak utuh', () => {
    const { L, host, friends } = room(2);
    expect(L.settings.map).toBe('brickhall');
    expect(L.setSettings(friends[0].id, { map: 'steelyard' })).toBe(false);               // bukan host
    expect(L.settings.map).toBe('brickhall');
    expect(L.setSettings(host.id, { map: 'steelyard' })).toBe(true);
    expect(L.settings.map).toBe('steelyard');
    expect(L.setSettings(host.id, { map: 'random' })).toBe(true);
    expect(L.settings.map).toBe('random');
    for (const bad of ['atlantis', 'Steelyard', '', 42, null, { id: 'brickhall' }])
      expect(L.setSettings(host.id, { map: bad } as never)).toBe(false);
    expect(L.setSettings(host.id, { mode: 'elim', map: 'nuketown' } as never)).toBe(false);  // satu nilai salah → patch ditolak utuh
    expect(L.settings).toMatchObject({ map: 'random', mode: 'tdm' });
    expect(L.setSettings(host.id, { hack: true } as never)).toBe(false);                    // kunci tak dikenal
    expect(validRoomPatch({ scoreLimit: 75, fillBots: false, map: 'brickhall' })).toBe(true);
    expect(validRoomPatch({ scoreLimit: 2.5 })).toBe(false);
    expect(validRoomPatch({ difficulty: 'insane' })).toBe(false);
  });
  it('map ikut toState → JSON → fromState (cermin klien); data rusak dari jaringan → bawaan aman', () => {
    const { L, host } = room(1);
    L.setSettings(host.id, { map: 'steelyard', mode: 'elim' });
    const C = Lobby.fromState(JSON.parse(JSON.stringify(L.toState())), L.players[1].id);
    expect(C.settings).toEqual(L.settings);
    L.setSettings(host.id, { map: 'random' });
    expect(Lobby.fromState(JSON.parse(JSON.stringify(L.toState())), host.id).settings.map).toBe('random');
    const st = JSON.parse(JSON.stringify(L.toState()));
    st.settings.map = 'atlantis'; st.settings.mode = 'ctf'; st.settings.scoreLimit = -3; st.settings.fillBots = 'ya';
    st.code = '<img src=x>'; st.players.push({ id: '"><b>', name: 'X' }, { id: 'p1', name: 'dobel' });
    const bad = Lobby.fromState(st, host.id);
    expect(bad.settings).toMatchObject({ map: 'brickhall', mode: 'tdm', scoreLimit: 50, fillBots: true, roundsToWin: 5, difficulty: 'normal' });
    expect(bad.code).toBe('');                                                               // bukan kode room sah
    expect(bad.players.map(p => p.id)).toEqual(['p1', 'p2']);                                // id aneh & ganda dibuang
    expect(cleanRoomSettings(undefined)).toMatchObject({ map: 'brickhall', mode: 'tdm' });
  });
  it('Acak diundi seragam dari semua map; map tertentu tetap; setelan lokal menerima Acak', () => {
    const rng = makeRng(11), seen = new Map<string, number>();
    for (let i = 0; i < 700; i++) { const m = pickMap('random', rng); seen.set(m, (seen.get(m) ?? 0) + 1); }
    expect([...seen.keys()].sort()).toEqual([...MAP_IDS].sort());                            // hanya id konkret, semua muncul
    for (const n of seen.values()) expect(n).toBeGreaterThan(700 / MAP_IDS.length * 0.7);
    expect(pickMap('random', () => 0.999999)).toBe(MAP_IDS[MAP_IDS.length - 1]);
    expect(pickMap('steelyard', () => 0)).toBe('steelyard');
    expect([isMapChoice('random'), isMapChoice('brickhall'), isMapChoice('atlantis'), isMapChoice(undefined)]).toEqual([true, true, false, false]);
    expect(validate({ map: 'random' } as never).map).toBe('random');
    expect(validate({ map: 'steelyard' } as never).map).toBe('steelyard');
    expect(validate({ map: 'atlantis' } as never).map).toBe('brickhall');
  });
});

// ───────────────────────────── QA 2026-12-02 (ONL-05, SEC-10a, SEC-11, SEC-07b)
const ch = (...cps: number[]) => String.fromCodePoint(...cps);
/** Ada surrogate UTF-16 tunggal (potongan emoji / huruf matematika)? Dicek per unit kode (tanpa escape di sumber). */
function loneSurrogate(s: string): boolean {
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff) { const n = s.charCodeAt(i + 1); if (!(n >= 0xdc00 && n <= 0xdfff)) return true; i++; }
    else if (c >= 0xdc00 && c <= 0xdfff) return true;
  }
  return false;
}

describe('Teman simulasi tetap siap (ONL-05)', () => {
  it('Acak Tim / pindah tim tidak mereset siap teman simulasi (dulu Mulai terkunci "Menunggu N pemain siap"); manusia tetap direset', () => {
    const L = new Lobby('K7RB2X', S());
    const host = L.join('Host', { local: true })!;
    const sims = Array.from({ length: 5 }, (_, i) => { const p = L.join('Sim' + i, { sim: true })!; L.setReady(p.id, true); return p; });
    const human = L.join('Manusia')!;
    const rng = makeRng(3);
    let humanMoved = 0;
    for (let k = 0; k < 8; k++) {
      L.setReady(human.id, true);
      const before = human.team;
      expect(L.shuffle(host.id, rng)).toBe(true);
      if (human.team !== before) { humanMoved++; expect(human.ready).toBe(false); } else expect(human.ready).toBe(true);
      expect(sims.every(p => p.ready)).toBe(true);
    }
    expect(humanMoved).toBeGreaterThan(0);
    L.setReady(human.id, true);
    expect(L.canStart(host.id)).toEqual({ ok: true });
    const s0 = sims[0];
    expect(L.switchTeam(s0.id, s0.team === 'blue' ? 'red' : 'blue')).toBe(true);
    expect(s0.ready).toBe(true);
    expect(L.canStart(host.id)).toEqual({ ok: true });
  });
  it('setReady: true hanya bila berubah (host tidak menyiarkan ulang room untuk aksi yang sama); host selalu siap', () => {
    const { L, host, friends } = room(1);
    expect(L.setReady(friends[0].id, true)).toBe(true);
    expect(L.setReady(friends[0].id, true)).toBe(false);
    expect(L.setReady(host.id, false)).toBe(false);
    expect(host.ready).toBe(true);
    expect(L.setReady('p99', true)).toBe(false);
  });
});

describe('Nama aman dari karakter tak terlihat (SEC-10a)', () => {
  it('pengisi Hangul & karakter tak terlihat dibuang; nama yang tampak kosong → "" (pemanggil memakai nama bawaan)', () => {
    for (const cp of [0x3164, 0x115f, 0x1160, 0xffa0]) {
      expect(cleanName(ch(cp).repeat(3)), cp.toString(16)).toBe('');
      expect(cleanName('A' + ch(cp) + 'B'), cp.toString(16)).toBe('AB');
    }
    for (const cp of [0x200b, 0x200d, 0x2060, 0xfeff, 0xad, 0x34f, 0x61c, 0x180e, 0x17b4, 0x17b5, 0xfe0f, 0xe0041, 0x1d173, 0x206a, 0x2800, 0x3000])
      expect(cleanName('A' + ch(cp) + 'B'), cp.toString(16)).toBe('AB');
    expect(cleanName(ch(0x200b).repeat(5))).toBe('');
    expect(cleanName(' _ . - ')).toBe('');                       // tanpa huruf / angka
    expect(new Lobby('K7RB2X', S()).join(ch(0x3164, 0x3164))!.name).toBe('Pemain');
  });
  it('dipotong per huruf (tanpa surrogate tunggal), NFC; nama biasa utuh; bukan string → "" tanpa melempar', () => {
    const s = cleanName('A'.repeat(15) + ch(0x1d400, 0x1d401));   // huruf matematika tebal = 2 unit UTF-16 per huruf
    expect(Array.from(s)).toHaveLength(XCFG.lobby.nameMax);
    expect(loneSurrogate(s)).toBe(false);
    expect(cleanName('Jose' + ch(0x301))).toBe('Jos' + ch(0xe9));    // é terurai → satu huruf
    for (const n of ['Budi', 'Siti_2', 'Ayu Putri', 'R' + ch(0xe9) + 'ka', ch(0x5c71, 0x7530)]) expect(cleanName(n)).toBe(n);
    for (const v of [5, null, undefined, { toString: 1, valueOf: 1 }, ['Budi']]) expect(cleanName(v)).toBe('');
    expect(cleanName('A'.repeat(1_000_000))).toBe('A'.repeat(XCFG.lobby.nameMax));
  });
});

describe('Kode room dari link rusak (SEC-11)', () => {
  it('%-escape rusak → null (dulu URIError tak tertangkap: boot berhenti & tombol Gabung diam); bukan string → null', () => {
    expect(parseRoomCode('https://x/?room=%E0%A4%A')).toBeNull();
    expect(parseRoomCode('https://x/?room=https%3A%2F%2Fx%2F%3Froom%3D%25E0%25A4%25A')).toBeNull();
    expect(parseRoomCode('https://stud.example/?room=K7R%E0B2X')).toBeNull();
    expect(parseRoomCode('https://stud.example/?room=K7R%2DB2X')).toBe('K7RB2X');   // %2D = '-'
    for (const v of [5, null, undefined, { toString: 1, valueOf: 1 }]) expect(parseRoomCode(v)).toBeNull();
  });
});

describe('Cermin room dari host yang bisa palsu (SEC-07b)', () => {
  it('maks 2 × teamSize pemain & tepat satu host (yang pertama); state normal tidak berubah', () => {
    const players = Array.from({ length: 5000 }, (_, i) => ({ id: 'p' + (i + 1), name: 'X' + i, team: i % 2 ? 'red' : 'blue', ready: true, host: i % 3 === 0 }));
    const L = Lobby.fromState({ code: 'K7RB2X', settings: S(), nextId: 9999, players } as never, 'p2');
    expect(L.players).toHaveLength(2 * XCFG.lobby.teamSize);
    expect(L.players.filter(p => p.host).map(p => p.id)).toEqual(['p1']);
    const many = Lobby.fromState({ code: 'K7RB2X', settings: S(), nextId: 4, players: [
      { id: 'p1', name: 'A', team: 'blue', ready: true, host: false }, { id: 'p2', name: 'B', team: 'red', ready: true, host: true },
      { id: 'p3', name: 'C', team: 'red', ready: true, host: true }] } as never, 'p1');
    expect(many.players.filter(p => p.host).map(p => p.id)).toEqual(['p2']);
    const { L: L0 } = room(5);
    const back = Lobby.fromState(JSON.parse(JSON.stringify(L0.toState())), 'p3');
    const row = (x: Lobby) => x.players.map(p => [p.id, p.name, p.team, p.ready, p.host]);
    expect(row(back)).toEqual(row(L0));
    expect(back.players.find(p => p.id === 'p3')!.local).toBe(true);
  });
});
