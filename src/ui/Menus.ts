// src/ui/Menus.ts — menu utama, atur match, loadout, pengaturan (tab), kontrol + ubah tombol, pause, hasil (GDD §13.1–13.2, §14)
// + navigasi gamepad (D-pad/A/B) untuk semua menu. + multi-map: kartu pilihan map (denah prosedural, ui/MapThumb) di Atur Match
// & setelan host room (Acak = diundi saat match dimulai); nama map di menu utama, layar hasil (dan banner awal match di Game).
import { SKIN_IDS, SKIN_NAME, cleanVariant, type SkinId, type Variant } from '../entities/variants';
import { DEBUG } from '../core/debugGate';

/** Warna titik tombol karakter operator di Loadout (warna khas desainnya). */
const SKIN_DOT: Record<SkinId, string> = {
  pharaoh: '#e0b04a', frost: '#cfe6f6', ignis: '#ff8a3a', ghost09: '#3fe6ff', nova: '#9a5cff', spectre: '#6dff6a', titan: '#e8b92c',
  valkyrie: '#d8323c', valiant: '#4f7bff', reaper: '#5dff4a',
};
import { SCOPES, SCOPE_ORDER, WEAPONS, WEAPON_ORDER, classOf, fitScope, scopeAllowed, type ScopeId, type WeaponClass, type WeaponDef,
  type WeaponId } from '../config/weaponsData';
import { MELEES, MELEE_ORDER, X_ORDER, type MeleeId } from '../config/weaponsExtra';
import type { Loadout } from '../combat/Loadout';
import { falloffOf, moveMultOf, pelletsOf } from '../combat/weaponStats';
import { effectiveZoom } from '../combat/Damage';
import { ACTIONS, DEFAULT_BINDS, PAD, PAD_HELP, isBindable, keyLabel, rebind, type Action } from '../core/Bindings';
import type { PadState } from '../core/Input';
import { FPS_CAPS, RENDER_SCALES, ROUNDS_TO_WIN, SCORE_LIMITS, TIME_LIMITS, XH_COLORS, resetSettings, validate, type Settings } from './Settings';
import { Crosshair, XH_MODES, XH_PRESETS, XH_SHAPES } from './Crosshair';
import { CFG } from '../config/gameConfig';
import { XCFG } from '../config/extraConfig';
import { ctx } from '../game/ctx';
import { cleanName, formatRoomCode, parseRoomCode, type Lobby, type MapChoice, type RoomSettings, type SlotView } from '../game/Lobby';
import { MAPS } from '../world/maps/registry';
import { BOMB_MAP_IDS, MAP_IDS, isBombMap, type MapId } from '../world/maps/types';
import { mapFacts, paintThumbs, thumbHTML } from './MapThumb';
import type { Team } from '../entities/BlockyCharacter';
import type { JoinFail } from '../net/Session';
import { onlineConfigured } from '../net/Signaling';
import { blackbox } from '../core/BlackBox';
import { CharPreview } from './CharPreview';
import { FIXED_WSKIN, WSKIN_NAME, WSKIN_SWATCH, type SkinItem } from '../combat/weaponSkins';
import { templateUsed } from '../core/touchLayout';
import { pickMvp, resultRowsHtml, statN } from './Hud';
import { account, type LbRow } from '../net/Account';
import { BOARDS, NAME_PROBLEM_TEXT, PASSWORD_PROBLEM_TEXT, USERNAME_MAX, formatValue, passwordProblem, usernameProblem, weekResetText,
  type BoardId, type Period } from '../game/Leaderboard';

/** Aksi di layar room (host: langsung; klien: dikirim ke host untuk divalidasi). */
export type RoomAction = { type: 'team'; team: Team } | { type: 'ready'; ready: boolean } | { type: 'kick'; id: string }
  | { type: 'settings'; patch: Partial<RoomSettings> } | { type: 'shuffle' };
/** Status koneksi room online untuk badge. */
export interface NetInfo { role: 'host' | 'client'; state: 'connecting' | 'online' | 'error'; internet: boolean; label: string; peers: number;
  /** Ping tiap teman ke host (ms) menurut id pemain room. */
  pings: Record<string, number> }

export interface MenuApi {
  play(practice?: boolean): void; resume(): void; quitToMenu(): void; replay(): void; fullscreen(): void;
  /** Main Cepat: Team Deathmatch lawan bot di map pilihan (setelan sekarang). */
  quickPlay(): void;
  /** Loadout yang disimpan di tengah match langsung dipakai (Latihan offline) — selain itu berlaku pada spawn berikutnya. */
  loadoutNow?(): boolean;
  /** Mode HP aktif (kontrol sentuh) & info perangkat. */
  mobile(): boolean;
  device(): { ios: boolean; android: boolean; standalone: boolean; vibrate: boolean };
  /** Gyroscope: keadaan (izin/sensor) + laju terakhir (rad/s); mulai/minta izin (dari ketukan); kalibrasi (HP diam ±1 s). */
  gyroInfo(): { state: string; available: boolean; yaw: number; pitch: number; needsPermission: boolean; angle: number; grav: boolean;
    space: string };
  gyroStart(): Promise<void>;
  gyroCalibrate(): Promise<boolean>;
  /** Editor tata letak tombol sentuh; done() setelah disimpan / dibatalkan. */
  /** Editor tata letak + 3 template, dibuka di template `active` (0..2). */
  editTouchLayout(active: number, done: () => void): void;
  settings(): Settings; applySettings(s: Settings): void; setLoadout(lo: Loadout, v: Variant): void; click(): void;
  inMatch(): boolean;
  /** Taksiran refresh layar (Hz) — label pilihan batas FPS. */
  refreshHz(): number;
  // room / lobby: host (room di browser ini) atau klien (gabung lewat kode)
  /** Room aktif + id pemain di perangkat ini; null bila tidak di room. */
  room(): { lobby: Lobby; me: string } | null;
  createRoom(name: string): void; leaveRoom(): void; startRoom(): void; addSimFriend(): void;
  setPlayerName(name: string): void;
  roomAct(a: RoomAction): void;
  joinRoom(code: string, name: string): Promise<{ ok: true } | { ok: false; reason: JoinFail }>;
  netInfo(): NetInfo;
  /** Pilihan map main solo / Latihan (setelan): disimpan & map langsung dimuat di menu ('random' = diundi saat Mulai). */
  selectMap(choice: MapChoice): void;
  /** Pilihan map yang BERLAKU untuk main solo / Latihan (?map= uji menimpa setelan sampai pemain memilih kartu). */
  mapChoice(): MapChoice;
  /** Map yang sedang dimuat (= map match yang sedang / baru saja dimainkan). */
  mapId(): MapId;
  /** Host online: teman tersambung yang bisa menerima serah-terima host (ping terbaik dulu). */
  handoverTargets(): { pid: string; name: string; ping: number | null }[];
  /** Host: serahkan room & match ke teman `pid` lalu keluar (match jalan terus untuk yang lain). */
  handover(pid: string): void;
  /** Host tanpa teman di tengah match: kode room tempat teman-teman melanjutkan (old = host lama yang mungkin masih jalan, setelah
   *  kita naik jadi host tapi tak ada yang menyusul), null = tidak relevan. */
  mergeBackCode(): { code: string; old: boolean } | null;
  mergeBack(): void;
  /** Tiket kembali ke match online (halaman sebelumnya di-refresh / ditutup di room online), null = tidak ada. */
  ticket(): { code: string; match: boolean } | null;
  /** Chat: pasang panel chat (elemen tetap) di placeholder menu; bisukan pemain (pid); teman manusia di room (menu pause). */
  chatAttach(slot: Element): void;
  isMuted(pid: string): boolean;
  toggleMute(pid: string): void;
  chatPeople(): { pid: string; name: string; team: Team }[];
  /** Voice: nyala di pengaturan, status mic, label tombol bicara [tim, semua]; aktifkan mic (izin browser). */
  voiceInfo(): { on: boolean; mic: 'off' | 'asking' | 'ready' | 'error'; err: string; keys: [string, string] };
  voiceMic(): Promise<boolean>;
  /** Tim pemain sekarang (match / room; main solo = Biru) — pakaian awal pratinjau karakter di Loadout. */
  myTeam(): Team;
  /** Gabung lagi dengan slot lama; hasil = pesan gagal (null = berhasil). */
  useTicket(): Promise<string | null>;
  dropTicket(): void;
}

/** "A, B & C" (daftar nama untuk teks menu). */
const listNames = (n: string[]) => n.length < 2 ? n.join('') : `${n.slice(0, -1).join(', ')} & ${n[n.length - 1]}`;
/** Urutan kartu pilihan map: semua map lalu "Acak". */
const MAP_CHOICES: readonly MapChoice[] = [...MAP_IDS, 'random'];
const choiceName = (c: MapChoice) => (c === 'random' ? 'Acak' : MAPS[c].name);
const MODE_NAME: Record<string, string> = { tdm: 'Team Deathmatch', elim: 'Eliminasi', bomb: 'Bomb Mission', practice: 'Latihan' };

/** Escape teks bebas untuk innerHTML (nama sudah dibersihkan cleanName, ini lapisan kedua). */
const esc = (t: string) => t.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const FIXED_KEYS: [string, string][] = [
  ['Klik kiri', 'Tembak / tebas pisau / masak granat → lempar jauh'], ['Klik kanan', 'ADS / tusuk pisau / masak granat → gelinding'],
  ['Scroll', 'Ganti senjata (1 → 5)'], ['Ctrl Kiri (tahan)', 'Jongkok selama ditahan — hanya saat layar penuh'],
  ['Esc', 'Pause'], ['F3', 'Statistik performa (FPS, ping)'],
  // panel debug hanya di dev server / ?debug=1 (core/debugGate)
  ...(DEBUG ? [['` (Backquote)', 'Panel debug'] as [string, string]] : []),
];

const el = (html: string) => { const d = document.createElement('div'); d.innerHTML = html.trim(); return d.firstElementChild as HTMLElement; };
const norm = (v: number, a: number, b: number) => Math.max(0.08, Math.min(1, (v - a) / (b - a)));

/** Tab kelas senjata utama di Loadout (hanya kelas yang punya senjata yang tampil). */
const CLASS_TABS: readonly [WeaponClass, string][] = [['AR', 'Assault Rifle'], ['SMG', 'SMG'], ['SG', 'Shotgun'], ['SR', 'Sniper'],
  ['DMR', 'DMR'], ['LMG', 'LMG']];

/** Bar statistik kartu senjata (skala sama untuk semua kelas → bisa dibandingkan antar-kelas). */
function weaponBars(w: WeaponDef): [string, number][] {
  return [['Damage', norm(w.baseDamage * pelletsOf(w), 20, 150)], ['RPM', norm(w.rpm, 40, 1250)],
    ['Kontrol', norm(5 - w.recoilVert, 0, 4.4)], ['Gerak', norm(moveMultOf(w), 0.82, 1.06)], ['Jarak', norm(falloffOf(w)[0], 8, 90)]];
}
/** Label skin tetap sebuah benda di Loadout (titik warna khas + nama; combat/weaponSkins). Teks dari data tetap (bukan masukan). */
function skinTag(item: SkinItem, label?: string) {
  const s = FIXED_WSKIN[item];
  return `<span class="wskin" style="--sk:${WSKIN_SWATCH[s]}" title="Skin ${WSKIN_NAME[s]} — menempel di benda ini">` +
    `${label ? `<em>${label}</em>` : ''}${WSKIN_NAME[s]}</span>`;
}
const FOCUSABLE = 'button:not(:disabled), select, input[type=range], input.txt:not([readonly]), .wcard, .mode';
/** Kartu div yang berperan sebagai tombol (Enter / Spasi = klik, seperti <button>). */
const CARD_BTN = '.wcard, .mode, [role="button"]';
/** Kolom teks (Esc di dalamnya tidak menutup layar — ketikan tidak hilang tak sengaja). */
const isTextField = (t: EventTarget | null) => t instanceof HTMLTextAreaElement
  || (t instanceof HTMLInputElement && t.type !== 'range' && t.type !== 'checkbox' && t.type !== 'color');
/** Lebar gambar denah kartu map (px CSS, 16:9): besar = Atur Match, kecil = setelan host room. */
const THUMB = { big: 208, small: 132 };

export class Menus {
  private root = document.getElementById('ui') as HTMLDivElement;
  current: string | null = null;
  private wSel: WeaponId = 'm416';
  private sSel: ScopeId = 'reddot';
  private pSel: WeaponId = 'deagle';
  private psSel: ScopeId = 'iron';
  private mSel: MeleeId = 'knife';
  private vSel: Variant = 'm';
  private stopCapture: (() => void) | null = null;
  /** Tab Pengaturan terakhir ('' = belum dibuka: mode HP → Sentuh & Gyro, PC → Mouse & Kontrol). */
  private settingsTab = '';
  // papan peringkat di menu utama (pilihan diingat selama halaman terbuka) & layar Akun
  private lbBoard: BoardId = 'points';
  private lbPeriod: Period = 'week';
  private lbTok = 0;
  private accountBack: (() => void) | null = null;
  private acctSig = '';

  constructor(private api: MenuApi) {
    // keyboard tanpa mouse: Esc = "Kembali" di layar yang punya tombol Kembali (menu pause & layar tanpa Kembali tidak berubah;
    // mouse terkunci = sedang main, Esc milik Game/Chrome; kolom teks = Esc tidak membuang ketikan; ubah tombol memakai Esc = batal)
    window.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || !this.current || this.stopCapture || document.pointerLockElement || isTextField(e.target)) return;
      const b = this.root.querySelector<HTMLButtonElement>('[data-a="back"]');
      if (!b || b.disabled) return;
      e.preventDefault();
      b.click();
    });
  }

  hide() { this.cancelCapture(); this.root.innerHTML = ''; this.current = null; }
  get open() { return this.current !== null; }

  private mount(name: string, html: string) {
    this.cancelCapture();
    this.root.innerHTML = '';
    const m = el(`<div class="menu">${html}</div>`);
    this.root.appendChild(m);
    this.current = name;
    m.querySelectorAll('button').forEach(b => b.addEventListener('click', () => this.api.click()));
    // kartu div (senjata, mode): Enter / Spasi = klik seperti tombol (navigasi keyboard tanpa mouse; kartu dibangun ulang → delegasi)
    m.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const t = e.target instanceof HTMLElement ? e.target : null;
      if (!t || t instanceof HTMLButtonElement || !t.matches(CARD_BTN)) return;
      e.preventDefault();
      t.click();
    });
    return m;
  }

  showMain() {
    const mc = this.api.mapChoice();
    // kotak hitam: sesi halaman sebelumnya berakhir tidak normal (refresh/tutup tab/crash/grafis hilang di tengah match/room online)
    const issue = blackbox.prevIssue();
    const issueHtml = issue ? `<div class="bb-issue"><b>Sesi sebelumnya berakhir tidak normal</b> <span class="bb-when">(${esc(issue.when)})</span>
      <div class="bb-why">${esc(issue.text)}</div>
      <div class="bb-btns"><button data-a="bbcopy">Salin laporan</button><button data-a="bbclose">Tutup</button></div></div>` : '';
    // tiket kembali ke match: halaman sebelumnya hilang di tengah main bareng → teman-teman melanjutkan, slot kita dikembalikan
    const tk = this.api.ticket();
    const tkHtml = tk ? `<div class="bb-issue rejoin"><b>Kembali ke ${tk.match ? 'match' : 'room'} teman-teman?</b>
      <div class="bb-why">Halaman sebelumnya tertutup atau dimuat ulang saat main bareng. Teman-teman tetap ${tk.match ? 'melanjutkan match' : 'di room'}
        (kode ${formatRoomCode(tk.code)}) — ${tk.match ? 'slotmu dimainkan bot sampai kamu kembali' : 'kamu bisa masuk lagi'}.</div>
      <div class="bb-btns"><button class="primary" data-a="tkgo">Kembali ke ${tk.match ? 'match' : 'room'}</button><button data-a="tkno">Abaikan</button></div>
      <div class="bb-why" data-tkmsg></div></div>` : '';
    const m = this.mount('main', `<div class="main-wrap"><div class="card main"><h1>STUD WARFARE</h1>${tkHtml}${issueHtml}
      <div class="ios-hint">Layar penuh di iPhone: ketuk <b>Bagikan</b> → <b>Tambahkan ke Layar Utama</b>, lalu buka game dari ikonnya.</div>
      <div class="btns"><button class="primary quick m-only" data-a="quick">Main Cepat <small class="bsub">· TDM lawan bot</small></button>
      <button class="primary" data-a="play">Main</button><button data-a="room">Main Bareng</button>
      <button data-a="practice">Latihan Menembak <small class="bsub">· ${esc(mc === 'random' ? 'map acak' : MAPS[mc].name)}</small></button>
      <button data-a="loadout">Loadout</button><button data-a="settings">Pengaturan</button><button data-a="controls">Kontrol</button>
      <button data-a="fs" class="fs-btn">Layar Penuh</button></div>
      <button class="bb-link" data-a="bbreport" title="Salin catatan teknis (koneksi, grafis, error) lalu kirim ke pengembang bila ada masalah">Laporkan masalah</button></div>
      ${this.lbCardHtml()}</div>`);
    this.bindLeaderboard(m);
    this.on(m, 'bbcopy', () => this.copyReport(m, m.querySelector('[data-a="bbcopy"]')));
    this.on(m, 'bbreport', () => this.copyReport(m, m.querySelector('[data-a="bbreport"]')));
    this.on(m, 'bbclose', () => { blackbox.dismissPrev(); this.showMain(); });
    this.on(m, 'tkno', () => { this.api.dropTicket(); this.showMain(); });
    this.on(m, 'tkgo', () => {
      const btn = m.querySelector<HTMLButtonElement>('[data-a="tkgo"]')!, msg = m.querySelector<HTMLElement>('[data-tkmsg]')!;
      if (btn.disabled) return;
      btn.disabled = true; btn.textContent = 'Menyambung…'; msg.textContent = '';
      void this.api.useTicket().then((err) => {
        if (!err) return;
        btn.disabled = false; btn.textContent = 'Coba lagi'; msg.textContent = err;
      });
    });
    this.on(m, 'quick', () => this.api.quickPlay());
    this.on(m, 'play', () => this.showMatchSetup(() => this.showMain()));
    this.on(m, 'room', () => (this.api.room() ? this.showRoom() : this.showLobbyHome(() => this.showMain())));
    this.on(m, 'practice', () => this.api.play(true));
    this.on(m, 'loadout', () => this.showLoadout(() => this.showMain()));
    this.on(m, 'settings', () => this.showSettings(() => this.showMain()));
    this.on(m, 'controls', () => (this.api.mobile() ? this.showTouchHint(() => this.showMain()) : this.showControls(() => this.showMain())));
    this.on(m, 'fs', () => this.api.fullscreen());
  }

  // ───────────────────────────── papan peringkat (menu utama) & akun — net/Account (aturan keamanan di supabase/accounts.sql)
  private lbCardHtml(): string {
    const opts = BOARDS.map(b => `<option value="${b.id}"${b.id === this.lbBoard ? ' selected' : ''}>${esc(b.name)}</option>`).join('');
    return `<div class="card lb"><div class="lb-head"><h2>Peringkat</h2><button class="lb-acct" data-a="acct"></button></div>
      <div class="tabs lb-per"><button data-per="week">Minggu ini</button><button data-per="all">Sepanjang masa</button></div>
      <select class="lb-board" data-board aria-label="Jenis peringkat">${opts}</select>
      <div class="lb-desc" data-desc></div>
      <ol class="lb-list" data-list></ol>
      <div class="note lb-foot">Masuk peringkat: punya akun, lalu main <b>online</b> (TDM / Eliminasi / Bomb Mission) bareng minimal 1 teman yang juga punya akun.</div></div>`;
  }

  private bindLeaderboard(m: HTMLElement) {
    const card = m.querySelector('.card.lb') as HTMLElement | null;
    if (!card) return;
    const sel = card.querySelector('[data-board]') as HTMLSelectElement;
    card.querySelectorAll<HTMLButtonElement>('[data-per]').forEach(b => b.addEventListener('click', () => {
      this.lbPeriod = b.dataset.per === 'all' ? 'all' : 'week'; this.renderLbMeta(card); void this.loadLb(card);
    }));
    sel.addEventListener('change', () => { this.lbBoard = BOARDS.find(b => b.id === sel.value)?.id ?? 'points'; this.renderLbMeta(card); void this.loadLb(card); });
    this.on(card, 'acct', () => this.showAccount(() => this.showMain()));
    this.renderLbMeta(card);
    void this.loadLb(card);
    this.acctSig = this.accountSig();
  }

  private renderLbMeta(card: HTMLElement) {
    card.querySelectorAll<HTMLButtonElement>('[data-per]').forEach(b => b.classList.toggle('sel', b.dataset.per === this.lbPeriod));
    const def = BOARDS.find(b => b.id === this.lbBoard)!;
    const reset = weekResetText(new Date());   // "reset Senin …" → kalimat sendiri setelah deskripsi papan (yang berakhir titik)
    (card.querySelector('[data-desc]') as HTMLElement).textContent = def.desc
      + (this.lbPeriod === 'week' ? ` ${reset[0].toUpperCase()}${reset.slice(1)}.` : '');
    const btn = card.querySelector('[data-a="acct"]') as HTMLButtonElement, A = account;
    btn.disabled = !A.available;
    btn.textContent = !A.available ? 'Akun belum aktif' : !A.ready ? 'Akun…' : !A.signedIn ? 'Masuk / Daftar' : !A.profile ? 'Buat username' : A.profile.username;
  }

  private async loadLb(card: HTMLElement, force = false) {
    const list = card.querySelector('[data-list]') as HTMLOListElement, tok = ++this.lbTok;
    const line = (text: string, cls = 'lb-empty') => { const li = document.createElement('li'); li.className = cls; li.textContent = text; return li; };
    if (!account.available) { list.replaceChildren(line('Akun & peringkat belum tersedia saat ini.')); return; }
    list.replaceChildren(line('Memuat…'));
    const r = await account.leaderboard(this.lbBoard, this.lbPeriod, force);
    if (tok !== this.lbTok || !card.isConnected) return;
    if (!r.ok) {
      const li = line(r.error), retry = document.createElement('button');
      retry.textContent = 'Coba lagi'; retry.className = 'lb-retry';
      retry.addEventListener('click', () => { this.api.click(); void this.loadLb(card, true); });
      li.append(' ', retry); list.replaceChildren(li); return;
    }
    if (!r.rows.length) {
      list.replaceChildren(line(this.lbPeriod === 'week' ? 'Belum ada yang masuk peringkat minggu ini — jadilah yang pertama!' : 'Belum ada yang masuk peringkat.'));
      return;
    }
    const items: HTMLLIElement[] = [];
    r.rows.forEach((row: LbRow, i) => {
      if (i > 0 && row.rank > r.rows[i - 1].rank + 1) items.push(line('…', 'lb-gap'));
      const li = document.createElement('li');
      li.className = row.isMe ? 'me' : '';
      const rk = document.createElement('span'), nm = document.createElement('span'), val = document.createElement('span');
      rk.className = 'rk'; nm.className = 'nm'; val.className = 'val';
      rk.textContent = `#${row.rank}`; nm.textContent = row.username + (row.isMe ? ' (kamu)' : ''); val.textContent = formatValue(this.lbBoard, row.value);
      li.title = `${row.matches} match`;
      li.append(rk, nm, val);
      items.push(li);
    });
    list.replaceChildren(...items);
  }

  /** Ringkasan keadaan akun — layar digambar ulang hanya bila ini berubah (bukan tiap token diperbarui → ketikan tidak hilang). */
  private accountSig(): string {
    const A = account;
    return [A.available, A.ready, A.signedIn, A.recovery, A.profile?.username ?? '', A.profile?.banned ?? false, A.profileChecked].join('|');
  }

  /** Dipanggil Game saat keadaan akun berubah. */
  accountChanged() {
    const sig = this.accountSig();
    if (sig === this.acctSig) return;
    this.acctSig = sig;
    if (this.current === 'main') {
      const card = this.root.querySelector('.card.lb') as HTMLElement | null;
      if (card) { this.renderLbMeta(card); void this.loadLb(card); }
    } else if (this.current === 'account' && this.accountBack) this.showAccount(this.accountBack);
  }

  /** Layar hasil: status kiriman hasil ke papan peringkat. */
  setResultNote(text: string, kind: 'info' | 'ok' | 'err') {
    if (this.current !== 'results') return;
    const box = this.root.querySelector('[data-lbres]') as HTMLElement | null;
    if (!box) return;
    box.textContent = text; box.className = `lb-res ${kind}`;
  }

  /** Layar Akun: masuk (Google / email), daftar, lupa password, password baru (dari link), username, keluar, hapus akun. */
  showAccount(back: () => void) {
    this.accountBack = back;
    const A = account;
    const notice = A.notice ? `<div class="acct-notice">${esc(A.notice)}</div>` : '';
    A.notice = '';
    let body: string;
    if (!A.available) body = '<p>Akun belum tersedia saat ini.</p>';
    else if (!A.ready) body = '<p>Memuat akun…</p>';
    else if (A.recovery && A.signedIn) body = `<div class="sec">Buat password baru</div>
      <label class="acct-f">Password baru<input class="txt" type="password" data-pw1 autocomplete="new-password" maxlength="72"></label>
      <label class="acct-f">Ulangi password<input class="txt" type="password" data-pw2 autocomplete="new-password" maxlength="72"></label>
      <div class="note">Minimal 8 karakter, berisi huruf dan angka.</div>
      <div class="row"><button class="primary" data-a="newpw">Simpan password</button></div>`;
    else if (!A.signedIn) body = `<button class="primary acct-google" data-a="google"><span class="g-logo">G</span> Masuk dengan Google</button>
      <div class="acct-or"><span>atau pakai email</span></div>
      <div class="tabs acct-tabs"><button data-t="in" class="sel">Masuk</button><button data-t="up">Daftar</button><button data-t="reset">Lupa password</button></div>
      <div class="acct-form" data-form="in">
        <label class="acct-f">Email<input class="txt" type="email" data-email autocomplete="email" maxlength="254" spellcheck="false"></label>
        <label class="acct-f">Password<input class="txt" type="password" data-pw autocomplete="current-password" maxlength="72"></label>
        <div class="row"><button class="primary" data-a="signin">Masuk</button></div></div>
      <div class="acct-form" data-form="up" hidden>
        <label class="acct-f">Email<input class="txt" type="email" data-email autocomplete="email" maxlength="254" spellcheck="false"></label>
        <label class="acct-f">Password<input class="txt" type="password" data-pw autocomplete="new-password" maxlength="72"></label>
        <label class="acct-f">Ulangi password<input class="txt" type="password" data-pw2 autocomplete="new-password" maxlength="72"></label>
        <div class="note">Minimal 8 karakter, berisi huruf dan angka. Kami kirim link konfirmasi ke email kamu.</div>
        <div class="row"><button class="primary" data-a="signup">Daftar</button></div></div>
      <div class="acct-form" data-form="reset" hidden>
        <label class="acct-f">Email<input class="txt" type="email" data-email autocomplete="email" maxlength="254" spellcheck="false"></label>
        <div class="note">Kami kirim link untuk membuat password baru. Buka link-nya di browser ini.</div>
        <div class="row"><button class="primary" data-a="reset">Kirim link</button></div></div>
      <div class="acct-privacy"><b>Privasi:</b> yang disimpan game hanya username & statistik match online. Email & password diurus
        layanan login terpisah — password disimpan teracak sehingga tidak bisa dilihat siapa pun, termasuk kami. Email tidak pernah
        ditampilkan ke pemain lain. Akun & semua datanya bisa kamu hapus kapan saja.</div>`;
    else {
      const P = A.profile, via = A.provider === 'google' ? 'Google' : 'email';
      const since = P?.createdAt ? new Date(P.createdAt).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
      const cd = A.nameCooldownDays;
      const who = `Masuk via ${via}${A.emailMasked ? ` · ${esc(A.emailMasked)}` : ''}`;
      body = (P ? `<div class="acct-me"><b class="acct-name">${esc(P.username)}</b><span>${who}${since ? ` · bergabung ${esc(since)}` : ''}</span></div>
          ${P.banned ? '<div class="acct-notice">Akun ini diblokir dari papan peringkat.</div>' : ''}
          <div class="sec">Ganti username</div>`
        : `<div class="acct-me"><span>${who}</span></div><div class="sec">Pilih username</div>`)
        + `<div class="acct-row"><input class="txt" data-name maxlength="${USERNAME_MAX}" spellcheck="false" autocomplete="username" value="${esc(P?.username ?? '')}" placeholder="mis. Aldy_11">
          <button class="primary" data-a="setname"${P && cd > 0 ? ' disabled' : ''}>Simpan</button></div>
        <div class="note">3–16 karakter: huruf, angka, garis bawah (_). Username tampil di papan peringkat & jadi nama kamu di room.
          ${P ? (cd > 0 ? `Bisa diganti lagi dalam ${cd} hari.` : 'Setelah diganti, baru bisa diganti lagi 30 hari kemudian.') : ''}</div>
        <div class="row"><button data-a="signout">Keluar dari akun</button></div>
        <details class="acct-danger"><summary>Hapus akun</summary>
          <p>Username & semua hasil match kamu dihapus permanen dan tidak bisa dikembalikan. Ketik <b>${esc(P ? P.username : 'HAPUS')}</b> untuk konfirmasi.</p>
          <div class="acct-row"><input class="txt" data-confirm maxlength="20" spellcheck="false" autocomplete="off"><button class="danger" data-a="delete">Hapus permanen</button></div></details>`;
    }
    const m = this.mount('account', `<div class="card acct"><h2>Akun</h2>${notice}${body}<div class="acct-msg" data-msg role="status"></div>
      <div class="row"><button data-a="back">Kembali</button></div></div>`);
    this.acctSig = this.accountSig();
    const msg = m.querySelector('[data-msg]') as HTMLElement;
    const say = (t: string, ok = false) => { msg.textContent = t; msg.className = t ? `acct-msg ${ok ? 'ok' : 'err'}` : 'acct-msg'; };
    const val = (scope: Element | null, sel: string) => ((scope ?? m).querySelector(sel) as HTMLInputElement | null)?.value ?? '';
    /** Aksi async: tombol dikunci selama proses, hasil (teks ramah dari net/Account) ditampilkan. */
    const run = (btn: string, fn: () => Promise<{ ok: boolean; info?: string; error?: string }>) => {
      const b = m.querySelector(`[data-a="${btn}"]`) as HTMLButtonElement | null;
      if (!b || b.disabled) return;
      b.disabled = true; say('Memproses…', true);
      void fn().then((r) => {
        if (!b.isConnected) return;
        b.disabled = false;
        if (r.ok) say(r.info ?? 'Berhasil.', true); else say(r.error ?? 'Gagal.');
      }).catch(() => { if (b.isConnected) { b.disabled = false; say('Gagal — cek koneksi lalu coba lagi.'); } });
    };
    this.on(m, 'back', () => { this.accountBack = null; back(); });
    if (!A.ready && A.available) void A.init();
    // tamu: tab Masuk / Daftar / Lupa password
    m.querySelectorAll<HTMLButtonElement>('[data-t]').forEach(t => t.addEventListener('click', () => {
      m.querySelectorAll<HTMLButtonElement>('[data-t]').forEach(x => x.classList.toggle('sel', x === t));
      m.querySelectorAll<HTMLElement>('[data-form]').forEach(f => { f.hidden = f.dataset.form !== t.dataset.t; });
      say('');
      (m.querySelector(`[data-form="${t.dataset.t}"] input`) as HTMLInputElement | null)?.focus();
    }));
    const form = (k: string) => m.querySelector(`[data-form="${k}"]`);
    this.on(m, 'google', () => run('google', () => A.signInGoogle()));
    this.on(m, 'signin', () => run('signin', () => A.signIn(val(form('in'), '[data-email]'), val(form('in'), '[data-pw]'))));
    this.on(m, 'signup', () => run('signup', async () => {
      const f = form('up'), pw = val(f, '[data-pw]');
      if (pw !== val(f, '[data-pw2]')) return { ok: false, error: 'Ulangi password tidak sama.' };
      const pp = passwordProblem(pw);
      if (pp) return { ok: false, error: PASSWORD_PROBLEM_TEXT[pp] };
      return A.signUp(val(f, '[data-email]'), pw);
    }));
    this.on(m, 'reset', () => run('reset', () => A.sendReset(val(form('reset'), '[data-email]'))));
    this.on(m, 'newpw', () => run('newpw', async () => {
      const pw = val(null, '[data-pw1]');
      if (pw !== val(null, '[data-pw2]')) return { ok: false, error: 'Ulangi password tidak sama.' };
      return A.setNewPassword(pw);
    }));
    this.on(m, 'setname', () => run('setname', async () => {
      const n = val(null, '[data-name]').trim(), p = usernameProblem(n);
      if (p) return { ok: false, error: NAME_PROBLEM_TEXT[p] };
      return A.setUsername(n);
    }));
    this.on(m, 'signout', () => run('signout', async () => { await A.signOut(); return { ok: true, info: 'Kamu sudah keluar.' }; }));
    this.on(m, 'delete', () => run('delete', () => A.deleteAccount(val(null, '[data-confirm]'))));
    // Enter = tombol utama formulir / baris
    m.querySelectorAll<HTMLInputElement>('input.txt').forEach(inp => inp.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      const scope = inp.closest('[data-form]') ?? inp.closest('.acct-row') ?? m;
      (scope.querySelector('button.primary, button.danger') as HTMLButtonElement | null)?.click();
    }));
  }

  /** Atur match: map, mode (TDM / Eliminasi / Bomb Mission) + aturan + bot. Disimpan ke settings saat Mulai. */
  showMatchSetup(back: () => void) {
    const s = { ...this.api.settings() };
    const opt = (k: keyof Settings, list: readonly number[], fmt: (v: number) => string) =>
      `<select data-k="${k}">${list.map(v => `<option value="${v}" ${s[k] === v ? 'selected' : ''}>${fmt(v)}</option>`).join('')}</select>`;
    // tombol tanam & pegang C4 menurut perangkat (mode HP: tombol layar TANAM / slot C4 diketuk)
    const mob = this.api.mobile(), plantKey = mob ? 'tombol TANAM' : keyLabel(s.binds.pickup), c4Key = mob ? 'ketuk slot C4' : `tombol ${keyLabel(s.binds.bomb)}`;
    const bombMaps = listNames(BOMB_MAP_IDS.map(id => MAPS[id].name));
    const m = this.mount('setup', `<div class="card setup"><h2>Atur Match</h2>
      <div class="sec">Map</div>
      <div class="maps">${MAP_CHOICES.map(c => this.mapCard(c, this.api.mapChoice() === c, 'data-map', true)).join('')}</div>
      <div class="sec">Mode</div>
      <div class="modes">
        <div class="mode" data-m="tdm" tabindex="0" role="button"><b>Team Deathmatch</b><span>Respawn 4 detik. Tim yang lebih dulu mencapai target kill — atau skornya tertinggi saat waktu habis — menang.</span></div>
        <div class="mode" data-m="elim" tabindex="0" role="button"><b>Eliminasi</b><span>Tanpa respawn dalam ronde (2 menit). Habisi tim lawan; yang mati menonton rekan. Tim yang lebih dulu mencapai target ronde menang.</span></div>
        <div class="mode" data-m="bomb" tabindex="0" role="button"><b>Bomb Mission</b><span>1 nyawa per ronde. Merah menyerang: bawa C4 dan tanam di zona A atau B (tahan ${esc(plantKey)}). Biru bertahan dan menjinakkan. Menang 5 ronde lebih dulu. Hanya di ${esc(bombMaps)}.</span></div>
      </div>
      <div class="set-row bomb-only"><span>Aturan</span><span class="bsub">Ronde 2 menit · bom meledak 40 detik setelah ditanam · tanam 4 detik · jinak 5 detik · ${esc(c4Key)} untuk memegang C4</span><span></span></div>
      <div class="set-row tdm-only"><span>Target kill</span>${opt('scoreLimit', SCORE_LIMITS, v => `${v} kill`)}<span></span></div>
      <div class="set-row tdm-only"><span>Batas waktu</span>${opt('timeLimit', TIME_LIMITS, v => `${v} menit`)}<span></span></div>
      <div class="set-row elim-only"><span>Ronde untuk menang</span>${opt('roundsToWin', ROUNDS_TO_WIN, v => `${v} ronde`)}<span></span></div>
      <div class="set-row"><span>Kesulitan bot</span><select data-k="difficulty">${[['easy', 'Mudah'], ['normal', 'Normal'], ['hard', 'Sulit']]
        .map(([v, t]) => `<option value="${v}" ${s.difficulty === v ? 'selected' : ''}>${t}</option>`).join('')}</select><span></span></div>
      <div class="set-row"><span>Bot sekutu</span><input type="range" data-k="allies" min="0" max="4" step="1" value="${s.allies}"><span data-v="allies">${s.allies}</span></div>
      <div class="set-row"><span>Bot musuh</span><input type="range" data-k="enemies" min="1" max="5" step="1" value="${s.enemies}"><span data-v="enemies">${s.enemies}</span></div>
      <div class="row"><button class="primary" data-a="start">Mulai</button><button data-a="back">Kembali</button></div></div>`);
    const setMode = (mode: 'tdm' | 'elim' | 'bomb') => {
      s.mode = mode;
      m.querySelectorAll<HTMLElement>('.mode').forEach(x => x.classList.toggle('sel', x.dataset.m === mode));
      m.querySelectorAll<HTMLElement>('.tdm-only').forEach(x => (x.style.display = mode === 'tdm' ? '' : 'none'));
      m.querySelectorAll<HTMLElement>('.elim-only').forEach(x => (x.style.display = mode === 'elim' ? '' : 'none'));
      m.querySelectorAll<HTMLElement>('.bomb-only').forEach(x => (x.style.display = mode === 'bomb' ? '' : 'none'));
      // Bomb Mission hanya di map berzona bom → map lain otomatis diganti map bom pertama ("Acak" tetap: diundi di antara map bom)
      if (mode === 'bomb' && s.map !== 'random' && !isBombMap(s.map)) {
        const bm = BOMB_MAP_IDS[0];
        s.map = bm;
        m.querySelectorAll<HTMLElement>('[data-map]').forEach(x => x.classList.toggle('sel', x.dataset.map === bm));
        this.api.selectMap(bm);
      }
    };
    m.querySelectorAll<HTMLElement>('.mode').forEach(x => x.addEventListener('click', () => { this.api.click(); setMode(x.dataset.m as 'tdm' | 'elim' | 'bomb'); }));
    setMode(s.mode);
    // map: langsung disimpan & dimuat di menu (latar menu = pratinjau map); "Acak" diundi saat Mulai
    paintThumbs(m);
    m.querySelectorAll<HTMLButtonElement>('[data-map]').forEach(b => b.addEventListener('click', () => {
      const c = b.dataset.map as MapChoice;
      s.map = c;
      m.querySelectorAll<HTMLElement>('[data-map]').forEach(x => x.classList.toggle('sel', x.dataset.map === c));
      this.api.selectMap(c);
      if (s.mode === 'bomb' && c !== 'random' && !isBombMap(c)) setMode('tdm');      // map lain tidak punya zona bom
    }));
    this.bindInputs(m, s);
    this.on(m, 'start', () => { this.api.applySettings(s); this.api.play(false); });
    this.on(m, 'back', back);
  }

  // ───────────────────────────── Main Bareng (room / lobby) — online lewat WebRTC (host = browser pembuat room)
  /** Layar awal Main Bareng: nama, Buat Room, Gabung Room (kode / link). code = kode dari link ?room=; message = info (mis. room ditutup). */
  showLobbyHome(back: () => void, code = '', message = '') {
    const s = this.api.settings(), LB = XCFG.lobby, internet = onlineConfigured();
    const m = this.mount('lobby', `<div class="card lobby-home"><h2>Main Bareng Teman</h2>
      <div class="set-row"><span>Nama kamu</span><input class="txt" data-name maxlength="${LB.nameMax}" value="${esc(account.profile?.username ?? s.playerName)}" placeholder="mis. Aldy"${account.profile ? ' readonly title="Nama dari akun (ganti di menu Akun)"' : ''}><span>${account.profile ? '<small>akun</small>' : ''}</span></div>
      <div class="lh-grid">
        <div class="lh-box"><b>Buat Room</b><span>Kamu jadi host: atur mode & aturan, bagikan kode ke teman. Slot kosong otomatis diisi bot (5 lawan 5).</span>
          <button class="primary" data-a="create">Buat Room</button></div>
        <div class="lh-box"><b>Gabung Room</b><span>Masukkan kode dari host (contoh K7R-B2X) atau tempel link room.</span>
          <input class="txt code" data-code maxlength="80" placeholder="KODE ROOM" value="${esc(code)}">
          <button data-a="join">Gabung</button></div>
      </div>
      <div class="lh-msg" data-msg></div>
      <div class="note">${internet
        ? 'Teman di perangkat & jaringan lain bisa gabung lewat kode. Match berjalan di browser host — host sebaiknya memakai koneksi paling stabil dan tidak menutup tab selama main.'
        : DEBUG ? 'Mode <b>uji lokal</b>: room hanya terlihat dari tab lain di browser ini (server signaling belum dipasang — lihat README "Main online").'
        : 'Main bareng online sedang tidak tersedia — room hanya bisa dibuka dari tab lain di browser ini. Main dengan bot tetap bisa.'}</div>
      <div class="row"><button data-a="back">Kembali</button></div></div>`);
    const nameIn = m.querySelector('[data-name]') as HTMLInputElement, codeIn = m.querySelector('[data-code]') as HTMLInputElement;
    const msg = m.querySelector('[data-msg]') as HTMLElement, joinBtn = m.querySelector('[data-a="join"]') as HTMLButtonElement;
    const name = () => {
      const n = cleanName(nameIn.value);
      if (!n) { msg.textContent = `Isi nama kamu dulu (huruf/angka, maks ${LB.nameMax}).`; nameIn.focus(); return null; }
      nameIn.value = n; this.api.setPlayerName(n);
      return n;
    };
    const fail = (r: JoinFail, c: string): string => ({
      notfound: `Room ${formatRoomCode(c)} tidak ditemukan. Cek kodenya dan pastikan host masih di layar room.`,
      full: 'Room penuh (maks 10 orang).',
      started: 'Match di room itu sedang berjalan — coba lagi setelah match selesai.',
      timeout: 'Host ditemukan, tapi koneksi ke host gagal tersambung — biasanya karena jaringan yang membatasi koneksi langsung (mis. data seluler atau Wi-Fi kantor). Coba lagi atau pakai jaringan lain.',
      failed: 'Gagal terhubung — cek internet lalu coba lagi.',
    } as Record<JoinFail, string>)[r];
    let joining = false;
    this.on(m, 'create', () => { const n = name(); if (n) { this.api.createRoom(n); this.showRoom(); } });
    this.on(m, 'join', () => {
      if (joining || !name()) return;
      const c = parseRoomCode(codeIn.value);
      if (!c) { msg.textContent = 'Kode room tidak valid (6 huruf/angka, contoh K7R-B2X).'; return; }
      joining = true; joinBtn.disabled = true;
      msg.textContent = `Menghubungkan ke room ${formatRoomCode(c)}…`;
      void this.api.joinRoom(c, nameIn.value).then((r) => {
        joining = false;
        if (this.current !== 'lobby') return;
        joinBtn.disabled = false;
        if (r.ok) this.showRoom(); else msg.textContent = fail(r.reason, c);
      });
    });
    nameIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') m.querySelector<HTMLButtonElement>('[data-a="create"]')!.click(); });
    codeIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') joinBtn.click(); });
    const c0 = code ? parseRoomCode(code) : null;
    if (c0) { codeIn.value = formatRoomCode(c0); msg.textContent = `Link room ${formatRoomCode(c0)} — isi nama lalu tekan Gabung.`; }
    if (message) msg.textContent = message;
    this.on(m, 'back', () => { if (joining) this.api.leaveRoom(); back(); });
    if (!s.playerName) nameIn.focus(); else if (c0) joinBtn.focus();
  }

  /** Room: kode + link, 2 tim × 5 slot (pemain / bot pengisi / kosong), pindah tim, siap, setelan host, mulai.
   *  notice = pesan sekali tampil di baris status (mis. "Host mengakhiri match"). */
  showRoom(notice = '') {
    const R = this.api.room();
    if (!R) { this.showMain(); return; }
    const { lobby: L, me } = R, mine = L.find(me);
    if (!mine) { this.showMain(); return; }
    const host = mine.host, st = L.settings, LB = XCFG.lobby, net = this.api.netInfo(), client = net.role === 'client';
    const diff = ({ easy: 'Mudah', normal: 'Normal', hard: 'Sulit' } as const)[st.difficulty];
    const teamName = (t: Team) => (t === 'blue' ? 'Biru' : 'Merah');
    const slotRow = (sv: SlotView) => {
      const p = sv.player;
      if (p) {
        const tag = p.id === me ? ' <small>(kamu)</small>' : p.sim ? ' <small>(simulasi)</small>' : '';
        const state = p.host ? '<span class="st host">HOST</span>' : `<span class="st ${p.ready ? 'ok' : ''}">${p.ready ? 'Siap' : 'Belum siap'}</span>`;
        const kick = host && p.id !== me ? `<button class="x" data-kick="${p.id}" title="Keluarkan dari room">✕</button>` : '';
        const mute = p.id !== me && !p.sim ? this.muteBtn(p.id, '') : '';
        const talk = p.sim ? '' : `<span class="talk" data-talk="${esc(p.id)}" title="Sedang bicara"><i></i><i></i><i></i></span>`;
        const ping = !p.host && !p.sim ? `<span class="ping" data-ping="${p.id}"></span>` : '';
        return `<div class="slot ${p.id === me ? 'me' : ''}"><span class="nm">${esc(p.name)}${p.mobile ? ' <span class="dev-ic" title="Main dari HP">HP</span>' : ''}${tag}</span>${talk}${ping}${state}${mute}${kick}</div>`;
      }
      if (sv.bot) return `<div class="slot bot"><span class="nm">${sv.bot}</span><span class="st">BOT · ${diff}</span></div>`;
      return '<div class="slot empty"><span class="nm">Slot kosong</span></div>';
    };
    const teamCol = (t: Team) => {
      const hs = L.humans(t).length, bots = L.slots(t).filter(s => s.bot).length;
      const move = mine.team === t ? '' : `<button data-move="${t}" ${hs >= LB.teamSize ? 'disabled' : ''}>Pindah ke ${teamName(t)}</button>`;
      return `<div class="tcol ${t}"><h3>${teamName(t).toUpperCase()} <small>${hs} orang${bots ? ` · ${bots} bot` : ''}</small></h3>
        ${L.slots(t).map(slotRow).join('')}${move}</div>`;
    };
    const opt = (k: keyof RoomSettings, list: readonly number[], fmt: (v: number) => string) =>
      `<select data-rk="${k}" ${host ? '' : 'disabled'}>${list.map(v => `<option value="${v}" ${st[k] === v ? 'selected' : ''}>${fmt(v)}</option>`).join('')}</select>`;
    const chk = L.canStart(me);
    const m = this.mount('room', `<div class="card room">
      <div class="room-head"><h2>ROOM <span class="code">${formatRoomCode(L.code)}</span></h2>
        <button data-a="copy">Salin Link</button>${this.netBadge(net)}</div>
      <div class="teams">${teamCol('blue')}${teamCol('red')}</div>
      <div class="room-chat" data-chat></div>${this.voiceBar()}
      <div class="host-set"><h3>Setelan match${host ? '' : ' <small>(diatur host)</small>'}</h3>
        <div class="maps small">${MAP_CHOICES.map(c => this.mapCard(c, st.map === c, 'data-rmap', false, !host)).join('')}
          <div class="map-now"><span>Map</span><b>${esc(choiceName(st.map))}</b><small>${esc(st.map === 'random' ? 'diundi saat match dimulai' : mapFacts(MAPS[st.map]))}</small></div></div>
        <div class="modes">
          <div class="mode ${st.mode === 'tdm' ? 'sel' : ''}" data-m="tdm" tabindex="0" role="button"><b>Team Deathmatch</b><span>Respawn 4 detik. Capai target kill atau skor tertinggi.</span></div>
          <div class="mode ${st.mode === 'elim' ? 'sel' : ''}" data-m="elim" tabindex="0" role="button"><b>Eliminasi</b><span>Tanpa respawn dalam ronde. Capai target ronde lebih dulu.</span></div>
          <div class="mode ${st.mode === 'bomb' ? 'sel' : ''}" data-m="bomb" tabindex="0" role="button"><b>Bomb Mission</b><span>Merah menanam C4, Biru menjinakkan. Menang 5 ronde lebih dulu.</span></div>
        </div>
        <div class="hs-grid">
          ${st.mode === 'tdm'
            ? `<label>Target kill ${opt('scoreLimit', SCORE_LIMITS, v => `${v} kill`)}</label><label>Batas waktu ${opt('timeLimit', TIME_LIMITS, v => `${v} menit`)}</label>`
            : st.mode === 'bomb' ? `<label>Aturan <span class="bsub">Menang 5 ronde · Merah selalu menyerang & membawa C4 · tanam 4 detik · jinak 5 detik</span></label>`
            : `<label>Ronde untuk menang ${opt('roundsToWin', ROUNDS_TO_WIN, v => `${v} ronde`)}</label>`}
          <label>Kesulitan bot <select data-rk="difficulty" ${host ? '' : 'disabled'}>${[['easy', 'Mudah'], ['normal', 'Normal'], ['hard', 'Sulit']]
            .map(([v, t]) => `<option value="${v}" ${st.difficulty === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
          <label>Isi slot kosong dengan bot <select data-rk="fillBots" ${host ? '' : 'disabled'}><option value="true" ${st.fillBots ? 'selected' : ''}>Aktif (5 lawan 5)</option>
            <option value="false" ${st.fillBots ? '' : 'selected'}>Nonaktif (hanya pemain)</option></select></label>
          <label>Chat & voice ke semua saat match <select data-rk="allTalk" ${host ? '' : 'disabled'}><option value="true" ${st.allTalk ? 'selected' : ''}>Aktif (kedua tim)</option>
            <option value="false" ${st.allTalk ? '' : 'selected'}>Nonaktif (hanya tim)</option></select></label>
          ${host ? '<button data-a="shuffle">Acak Tim</button>' : ''}
        </div></div>
      ${host && DEBUG ? `<div class="sim"><button data-a="sim" ${L.full ? 'disabled' : ''}>+ Teman simulasi</button>
        <span>Untuk mencoba tanpa teman: teman simulasi masuk lalu siap sendiri; di match dimainkan bot dengan namanya.</span></div>` : ''}
      <div class="row">${host ? `<button class="primary" data-a="start" ${chk.ok ? '' : 'disabled'}>Mulai</button>` : ''}
        ${host ? '' : `<button class="${mine.ready ? '' : 'primary'}" data-a="ready">${mine.ready ? 'Batal Siap' : 'Siap'}</button>`}
        <button data-a="loadout">Loadout</button><button data-a="leave">Keluar Room</button>
        <span class="room-status">${notice ? `<b>${esc(notice)}</b> · ` : ''}${client ? (mine.ready ? 'Siap — menunggu host memulai' : 'Tekan Siap bila sudah siap main') : chk.ok ? 'Semua siap — tekan Mulai' : chk.reason}</span></div></div>`);
    this.updatePings(net.pings);
    // host: perubahan langsung tampil; klien: tampil setelah host menyiarkan room baru (refreshRoom)
    const act = (a: RoomAction) => { this.api.roomAct(a); if (!client) this.showRoom(); };
    m.querySelectorAll<HTMLElement>('[data-move]').forEach(b => b.addEventListener('click', () => act({ type: 'team', team: b.dataset.move as Team })));
    m.querySelectorAll<HTMLElement>('[data-kick]').forEach(b => b.addEventListener('click', () => act({ type: 'kick', id: b.dataset.kick! })));
    m.querySelectorAll<HTMLElement>('.mode').forEach(x => x.addEventListener('click', () => {
      if (!host) return;
      const mode = x.dataset.m as RoomSettings['mode'];
      const keep = st.map === 'random' || isBombMap(st.map);
      this.api.click(); act({ type: 'settings', patch: mode === 'bomb' && !keep ? { mode, map: BOMB_MAP_IDS[0] } : { mode } });
    }));
    paintThumbs(m);
    m.querySelectorAll<HTMLButtonElement>('[data-rmap]').forEach(b => b.addEventListener('click', () => {
      const c = b.dataset.rmap as MapChoice;
      if (host && c !== st.map) act({ type: 'settings', patch: st.mode === 'bomb' && c !== 'random' && !isBombMap(c) ? { map: c, mode: 'tdm' } : { map: c } });
    }));
    m.querySelectorAll<HTMLSelectElement>('select[data-rk]').forEach(se => se.addEventListener('change', () => {
      const k = se.dataset.rk as keyof RoomSettings, v = se.value;
      act({ type: 'settings', patch: { [k]: v === 'true' ? true : v === 'false' ? false : /^\d+$/.test(v) ? Number(v) : v } as Partial<RoomSettings> });
    }));
    this.on(m, 'shuffle', () => act({ type: 'shuffle' }));
    this.attachChat(m, () => this.showRoom());
    this.on(m, 'sim', () => { this.api.addSimFriend(); this.showRoom(); });
    this.on(m, 'ready', () => act({ type: 'ready', ready: !mine.ready }));
    this.on(m, 'start', () => this.api.startRoom());
    this.on(m, 'loadout', () => this.showLoadout(() => this.showRoom()));
    this.on(m, 'leave', () => { this.api.leaveRoom(); this.showMain(); });
    this.on(m, 'copy', () => {
      const url = `${location.origin}${location.pathname}?room=${L.code}`, b = m.querySelector('[data-a="copy"]') as HTMLButtonElement;
      const done = (ok: boolean) => { b.textContent = ok ? 'Link disalin' : url; };
      if (navigator.clipboard?.writeText) navigator.clipboard.writeText(url).then(() => done(true), () => done(false)); else done(false);
    });
  }

  /** Perbarui tampilan room bila sedang terbuka (teman masuk/keluar/siap, room dari host). Fokus kolom/pilihan dipertahankan. */
  refreshRoom() {
    if (this.current !== 'room') return;
    const f = document.activeElement as HTMLElement | null;
    const key = f?.dataset.rk ?? f?.dataset.a ?? f?.dataset.move ?? f?.dataset.rmap ?? null;
    this.showRoom();
    if (key) (this.root.querySelector(`[data-rk="${key}"],[data-a="${key}"],[data-move="${key}"],[data-rmap="${key}"]`) as HTMLElement | null)?.focus();
  }

  /** Ping teman di layar room (diperbarui di tempat tiap ±2 s, tanpa menggambar ulang room). */
  updatePings(pings: Record<string, number>) {
    if (this.current !== 'room') return;
    const N = XCFG.net;
    this.root.querySelectorAll<HTMLElement>('[data-ping]').forEach((el) => {
      const ms = pings[el.dataset.ping!];
      if (ms === undefined) { el.textContent = ''; el.className = 'ping'; el.title = ''; return; }
      const bad = ms >= N.pingWarn;
      el.textContent = `${ms} ms`;   // ping tinggi = warna merah (+ penjelasan di title)
      el.className = 'ping ' + (ms < N.pingGood ? 'good' : bad ? 'bad' : 'mid');
      el.title = bad ? 'Ping tinggi — bisa terasa delay. Coba jaringan lain atau pilih host yang lebih dekat.' : 'Ping ke host';
    });
  }

  /** Kartu pilihan map: denah prosedural (16:9) + nama; kartu besar juga ringkasan & deskripsi. disabled = klien room (tampil saja). */
  private mapCard(c: MapChoice, sel: boolean, attr: string, big: boolean, disabled = false): string {
    const w = big ? THUMB.big : THUMB.small, h = Math.round((w * 9) / 16), name = choiceName(c);
    const facts = c === 'random' ? `${MAP_IDS.length} map · diundi tiap match` : mapFacts(MAPS[c]);
    const desc = c === 'random' ? 'Map diundi setiap match dimulai. Main Lagi / Ulangi memakai map yang sama.' : MAPS[c].desc;
    return `<button class="mapcard${big ? '' : ' small'}${sel ? ' sel' : ''}" ${attr}="${c}" ${disabled ? 'disabled' : ''} title="${esc(`${name} — ${desc}`)}">` +
      thumbHTML(c, w, h) +
      `<b>${esc(name)}</b>${big ? `<i>${esc(facts)}</i><span>${esc(desc)}</span>` : ''}</button>`;
  }

  private netBadge(n: NetInfo): string {
    if (n.role === 'client') return `<span class="badge on">● Terhubung ke host${n.internet ? '' : ' (uji lokal)'}</span>`;
    if (n.state === 'connecting') return '<span class="badge wait">● Menyiapkan room…</span>';
    if (n.state === 'error') return '<span class="badge local">● Offline — gagal terhubung ke server (tetap bisa main dengan bot)</span>';
    const who = n.peers ? `${n.peers} teman terhubung` : 'menunggu teman';
    return n.internet ? `<span class="badge on">● Online — ${who}</span>` : `<span class="badge local">● Uji lokal (antar-tab) — ${who}</span>`;
  }

  showLoadout(back: () => void, inMatch = false) {
    const s = this.api.settings();
    this.wSel = s.weapon; this.sSel = s.scope; this.pSel = s.pistol; this.psSel = s.pscope; this.mSel = s.melee; this.vSel = s.charVariant;
    let tSel: Team = this.api.myTeam(), cSel: WeaponClass = classOf(WEAPONS[this.wSel]);
    const lnote = !inMatch ? '' : this.api.loadoutNow?.() ? '— langsung dipakai' : '— berlaku saat respawn berikutnya';
    const mob = this.api.mobile(), K = (a: Action) => keyLabel(s.binds[a]);
    const m = this.mount('loadout', `<div class="card loadout"><h2>Loadout ${lnote ? `<small style="font-size:13px;opacity:.7">${lnote}</small>` : ''}</h2>
      <div class="lo-cols">
        <div class="lo-char">
          <div class="lo-prev" data-prev><span class="lo-fail">Pratinjau 3D tidak tersedia di perangkat ini</span></div>
          <div class="charsel"><span>Karakter</span><button data-v="m">Pria</button><button data-v="f">Wanita</button><button data-v="v" class="special" title="Karakter khusus">Venny ★</button>${
            SKIN_IDS.map(id => `<button data-v="${id}" class="op" style="--op:${SKIN_DOT[id]}" title="Karakter operator — ban lengan mengikuti warna timmu">${SKIN_NAME[id]}</button>`).join('')}</div>
          <div class="lo-team"><span>Lihat pakaian</span><button data-tm="blue">Biru</button><button data-tm="red">Merah</button></div>
          <small>Pria & Wanita: pakaian mengikuti timmu (Biru pasukan taktis, Merah gerilyawan). Venny: karakter khusus dengan dua kostum. Operator: tampilan sama di kedua tim, ban lengan berwarna timmu. ${mob ? 'Geser untuk memutar' : 'Seret untuk memutar · gulir atau klik dua kali untuk melihat wajah'}.</small>
        </div>
        <div class="lo-weap">
          <div class="lo-sec">Senjata utama <i>slot 1</i></div>
          <div class="lo-cls"></div><div class="grid"></div><div class="scopes"></div>
          <div class="lo-sec">Pistol <i>slot 2 · cepat dicabut saat magazen utama habis</i></div>
          <div class="grid pgrid"></div><div class="scopes pscopes"></div>
          <div class="lo-sec">Jarak dekat <i>slot 3 · ${mob ? 'TEMBAK ringan, ADS berat' : 'klik kiri ringan, klik kanan berat'} · dari belakang lebih mematikan</i></div>
          <div class="grid mgrid"></div>
          <div class="lo-sec">Granat <i>slot 4 & 5</i></div>
          <div class="lo-nades">${skinTag('frag', 'K-400')}${skinTag('flash', 'Flashbang')}</div>
          <div class="lo-keys">${mob ? '' : `Tombol: ${K('primary')} utama · ${K('pistol')} pistol · ${K('knife')} jarak dekat · ${K('grenade')} K-400 · ${K('flash')} flashbang · ${K('lastWeapon')} senjata sebelumnya. `}Setiap senjata & granat punya skin tetap.</div>
        </div>
      </div>
      <div class="row"><button class="primary" data-a="ok">Simpan</button><button data-a="back">Kembali</button></div></div>`);
    const cls = m.querySelector('.lo-cls')!, grid = m.querySelector('.grid:not(.pgrid)')!, scopes = m.querySelector('.scopes:not(.pscopes)')!;
    const pgrid = m.querySelector('.pgrid')!, pscopes = m.querySelector('.pscopes')!, mgrid = m.querySelector('.mgrid')!;
    // pratinjau karakter 3D (tim, pria/wanita, senjata + optik pilihan) — dirender hanya selama Loadout tampil
    const prev = this.preview ??= new CharPreview(), slot = m.querySelector('[data-prev]')!;
    slot.prepend(prev.el);
    const showPrev = () => prev.set(tSel, this.vSel, this.wSel, this.sSel, FIXED_WSKIN[this.wSel]);
    showPrev();
    if (!prev.start()) slot.classList.add('fail');
    const vBtns = m.querySelectorAll<HTMLButtonElement>('.charsel button'), tBtns = m.querySelectorAll<HTMLButtonElement>('.lo-team button');
    const renderV = () => vBtns.forEach(b => b.classList.toggle('sel', b.dataset.v === this.vSel));
    const renderT = () => tBtns.forEach(b => b.classList.toggle('sel', b.dataset.tm === tSel));
    vBtns.forEach(b => b.addEventListener('click', () => { this.api.click(); this.vSel = cleanVariant(b.dataset.v); renderV(); showPrev(); }));
    tBtns.forEach(b => b.addEventListener('click', () => { this.api.click(); tSel = b.dataset.tm as Team; renderT(); showPrev(); }));
    renderV(); renderT();
    const ALL: readonly WeaponId[] = [...WEAPON_ORDER, ...X_ORDER];
    const primaries = ALL.filter(id => classOf(WEAPONS[id]) !== 'PISTOL'), pistols = ALL.filter(id => classOf(WEAPONS[id]) === 'PISTOL');
    const classes = CLASS_TABS.filter(([c]) => primaries.some(id => classOf(WEAPONS[id]) === c));
    const card = (id: WeaponId, sel: boolean) => {
      const w = WEAPONS[id];
      return `<div class="wcard ${sel ? 'sel' : ''}" data-w="${id}" tabindex="0" role="button"><b>${w.name}</b>${skinTag(id)}<span class="wmeta">${w.caliber} · ` +
        `${w.modes.map(x => x.replace('BURST', 'B')).join('/')} · ${w.magSize} peluru</span>` +
        (w.role ? `<span class="wrole">${w.role}</span>` : '') +
        weaponBars(w).map(([n, v]) => `<div class="stat"><span>${n}</span><i><b style="width:${Math.round(v * 100)}%"></b></i></div>`).join('') + '</div>';
    };
    const scopeBtns = (w: WeaponDef, sel: ScopeId) => SCOPE_ORDER.filter(sid => w.scopes ? w.scopes.includes(sid) : true).map(sid => {
      const sc = SCOPES[sid], ok = scopeAllowed(w, sid);
      return `<button data-s="${sid}" class="${sid === sel ? 'sel' : ''}" ${ok ? '' : `disabled title="Tidak tersedia untuk ${w.name}"`}>${sc.name} · ${effectiveZoom(sc.fov).toFixed(2)}×</button>`;
    }).join('');
    const render = () => {
      cls.innerHTML = classes.map(([c, label]) => `<button data-c="${c}" class="${c === cSel ? 'sel' : ''}">${label}</button>`).join('');
      grid.innerHTML = primaries.filter(id => classOf(WEAPONS[id]) === cSel).map(id => card(id, id === this.wSel)).join('');
      scopes.innerHTML = scopeBtns(WEAPONS[this.wSel], this.sSel);
      pgrid.innerHTML = pistols.map(id => card(id, id === this.pSel)).join('');
      mgrid.innerHTML = MELEE_ORDER.map(id => {
        const d = MELEES[id], bars: [string, number][] = [['Ringan', norm(d.light.damage, 20, 70)], ['Berat', norm(d.heavy.damage, 40, 110)],
          ['Cepat', norm(1.1 - d.light.duration, 0.3, 0.8)], ['Jarak', norm(d.reach, 2.6, 3.9)], ['Lari', norm(d.moveMult, 1.0, 1.12)]];
        return `<div class="wcard ${id === this.mSel ? 'sel' : ''}" data-m="${id}" tabindex="0" role="button"><b>${d.name}</b>${skinTag(id)}` +
          `<span class="wmeta">${d.light.damage} / ${d.heavy.damage} · belakang ${d.heavy.backDamage}</span><span class="wrole">${d.role}</span>` +
          bars.map(([n, v]) => `<div class="stat"><span>${n}</span><i><b style="width:${Math.round(v * 100)}%"></b></i></div>`).join('') + '</div>';
      }).join('');
      pscopes.innerHTML = scopeBtns(WEAPONS[this.pSel], this.psSel);
      showPrev();
      cls.querySelectorAll<HTMLButtonElement>('button').forEach(b => b.addEventListener('click', () => {
        this.api.click(); cSel = b.dataset.c as WeaponClass; render();
        (cls.querySelector(`[data-c="${cSel}"]`) as HTMLElement | null)?.focus();
      }));
      grid.querySelectorAll<HTMLElement>('.wcard').forEach(c => c.addEventListener('click', () => {
        this.api.click(); this.wSel = c.dataset.w as WeaponId; this.sSel = fitScope(WEAPONS[this.wSel], this.sSel);
        render();
        (grid.querySelector(`[data-w="${this.wSel}"]`) as HTMLElement | null)?.focus();
      }));
      scopes.querySelectorAll<HTMLButtonElement>('button').forEach(b => b.addEventListener('click', () => {
        this.api.click(); this.sSel = b.dataset.s as ScopeId; render();
        (scopes.querySelector(`[data-s="${this.sSel}"]`) as HTMLElement | null)?.focus();
      }));
      pgrid.querySelectorAll<HTMLElement>('.wcard').forEach(c => c.addEventListener('click', () => {
        this.api.click(); this.pSel = c.dataset.w as WeaponId; this.psSel = fitScope(WEAPONS[this.pSel], this.psSel); render();
        (pgrid.querySelector(`[data-w="${this.pSel}"]`) as HTMLElement | null)?.focus();
      }));
      mgrid.querySelectorAll<HTMLElement>('.wcard').forEach(c => c.addEventListener('click', () => {
        this.api.click(); this.mSel = c.dataset.m as MeleeId; render();
        (mgrid.querySelector(`[data-m="${this.mSel}"]`) as HTMLElement | null)?.focus();
      }));
      pscopes.querySelectorAll<HTMLButtonElement>('button').forEach(b => b.addEventListener('click', () => {
        this.api.click(); this.psSel = b.dataset.s as ScopeId; render();
        (pscopes.querySelector(`[data-s="${this.psSel}"]`) as HTMLElement | null)?.focus();
      }));
    };
    render();
    this.on(m, 'ok', () => {
      prev.stop();
      this.api.setLoadout({ weapon: this.wSel, scope: this.sSel, pistol: this.pSel, pscope: this.psSel, melee: this.mSel }, this.vSel); back();
    });
    this.on(m, 'back', () => { prev.stop(); back(); });
  }

  /** draft: nilai yang sedang diedit (dipakai saat memilih preset crosshair agar perubahan lain tidak hilang). */
  showSettings(back: () => void, draft?: Settings) {
    const s = draft ?? { ...this.api.settings() };
    const px = (v: number) => v + ' px', pct = (v: number) => Math.round(v * 100) + '%', hz = this.api.refreshHz();
    const fmtOf: Partial<Record<keyof Settings, (v: number) => string>> = {
      fov: v => v + '°', volMaster: v => String(Math.round(v)), volSfx: v => String(Math.round(v)), volUi: v => String(Math.round(v)),
      volVoice: v => String(Math.round(v)),
      shake: v => Math.round(v) + '%', brightness: v => Math.round(v * 100) + '%', xhLen: px, xhThick: px,
      xhGap: v => Math.max(0, XCFG.hud.crosshairBaseGap + v) + ' px', xhAlpha: pct, xhDotSize: px, xhDotAlpha: pct, xhCircleR: px,
      xhCircleThick: px, xhOutlineThick: px, xhOutlineAlpha: pct, xhDynMult: v => '×' + v.toFixed(1),
      touchSens: v => '×' + v.toFixed(2), gyroSens: v => '×' + v.toFixed(2), gyroAdsSens: v => '×' + v.toFixed(2),
      touchOpacity: pct, touchScale: v => '×' + v.toFixed(2),
    };
    const rng = (k: keyof Settings, label: string, min: number, max: number, step: number) =>
      `<div class="set-row"><span>${label}</span><input type="range" data-k="${k}" min="${min}" max="${max}" step="${step}" value="${s[k]}"><span data-v="${k}">${(fmtOf[k] ?? ((v: number) => v.toFixed(2)))(s[k] as number)}</span></div>`;
    const sel = (k: keyof Settings, label: string, opts: [string, string][]) =>
      `<div class="set-row"><span>${label}</span><select data-k="${k}">${opts.map(([v, t]) => `<option value="${v}" ${String(s[k]) === v ? 'selected' : ''}>${t}</option>`).join('')}</select><span></span></div>`;
    const onOff = (k: keyof Settings, label: string) => sel(k, label, [['true', 'Aktif'], ['false', 'Nonaktif']]);
    const grp = (f: string, html: string) => `<div data-for="${f}">${html}</div>`;
    const tabs: [string, string][] = [['mouse', 'Mouse & Kontrol'], ['touch', 'Sentuh & Gyro'], ['xh', 'Crosshair'], ['gfx', 'Grafik'], ['audio', 'Audio'],
      ['hud', 'HUD & Gameplay']];
    const dev = this.api.device();
    const m = this.mount('settings', `<div class="card settings"><h2>Pengaturan</h2>
      <div class="tabs">${tabs.map(([id, t]) => `<button data-tab="${id}">${t}</button>`).join('')}</div>
      <div class="tab" data-t="mouse">
        ${rng('sens', 'Sensitivitas mouse', 0.1, 5, 0.05)}
        ${rng('adsMult', 'Pengali sensitivitas saat ADS', 0.5, 1.5, 0.05)}
        ${rng('fov', 'Bidang pandang (FOV)', 70, 90, 1)}
        ${onOff('invertY', 'Balik arah mouse atas/bawah')}
        ${sel('adsToggle', 'Mode ADS', [['false', 'Tahan'], ['true', 'Tekan sekali']])}
        ${sel('crouchToggle', 'Mode jongkok', [['true', 'Tekan sekali'], ['false', 'Tahan']])}
        ${rng('padSens', 'Sensitivitas stik gamepad', 0.3, 3, 0.05)}
        <div class="note">Ubah tombol keyboard/mouse di menu <b>Kontrol</b>.</div>
      </div>
      <div class="tab" data-t="touch">
        ${sel('mobileMode', 'Mode tampilan', [['auto', 'Otomatis'], ['on', 'HP (kontrol sentuh)'], ['off', 'PC (mouse & keyboard)']])}
        ${rng('touchSens', 'Sensitivitas geser layar', 0.2, 3, 0.05)}
        ${sel('gyroMode', 'Gyro — bidik dengan memutar / memiringkan HP', [['off', 'Nonaktif'], ['ads', 'Hanya saat ADS'], ['always', 'Selalu']])}
        ${sel('gyroSpace', 'Arah putar kiri-kanan', [['player', 'Ikut badan (disarankan) — HP tegak, miring, atau datar'], ['local', 'Ikut sumbu HP']])}
        ${rng('gyroSens', 'Sensitivitas gyro', 0.2, 4, 0.05)}
        ${rng('gyroAdsSens', 'Sensitivitas gyro saat ADS', 0.2, 4, 0.05)}
        ${onOff('gyroInvertX', 'Balik arah gyro kiri/kanan')}
        ${onOff('gyroInvertY', 'Balik arah gyro atas/bawah')}
        <div class="set-row gyro-row"><span>Status gyro</span><span class="gyro-wrap"><span class="gyro-st" data-gyro-st>—</span>
          <button data-a="gstart">Aktifkan gyro</button><button data-a="gcal">Kalibrasi</button></span><span></span></div>
        <div class="gyro-meter" data-gyro-meter><i></i></div>
        <div class="note">Cek arah: putar HP ke kiri → titik bergeser ke kiri; miringkan tepi atas HP ke arahmu → titik naik. Terbalik? Pakai Balik arah.</div>
        ${onOff('aimAssist', 'Aim assist (hanya terhadap bot)')}
        ${onOff('fireLeft', 'Tombol TEMBAK kedua di kiri')}
        ${onOff('tapAds', 'Ketuk dekat crosshair = ADS')}
        ${onOff('doubleTapSwitch', 'Ketuk ganda layar kanan = senjata sebelumnya')}
        ${onOff('sprintLock', 'Kunci lari (dorong joystick terus melewati atas)')}
        ${dev.vibrate ? onOff('haptics', 'Getar saat kena / kill / terkena tembakan') : ''}
        ${sel('touchTemplate', 'Tata letak tombol aktif', s.touchTemplates.map((t, i) =>
          [String(i), `Template ${i + 1}${templateUsed(t) ? (t.fixedStick ? ' · joystick tetap' : '') : ' (bawaan)'}`] as [string, string]))}
        ${rng('touchOpacity', 'Kepekatan tombol', 0.2, 1, 0.05)}
        ${rng('touchScale', 'Ukuran tombol', 0.7, 1.4, 0.05)}
        <div class="row">${this.api.mobile() ? '<button data-a="tlayout">Atur tata letak & template…</button>'
          : '<button data-a="tlayout" disabled title="Editor tata letak tombol sentuh hanya aktif di mode HP">Atur tata letak & template… <small class="bsub">(aktif di mode HP)</small></button>'}<button data-a="thint">Lihat petunjuk kontrol</button></div>
        <div class="note">Kontrol sentuh aktif otomatis bila game dibuka dari HP/tablet. Kiri: joystick (dorong jauh ke atas = lari,
          terus ke atas = kunci lari). Kanan: geser untuk membidik; tahan TEMBAK sambil digeser untuk menembak sambil membidik.
          <b>Atur tata letak</b>: geser & ubah ukuran semua tombol, joystick (mengambang / tetap), slot senjata & radar — 3 template
          bisa disimpan, pilih yang dipakai di <b>Tata letak tombol aktif</b>.
          Gyro di iPhone butuh izin — ketuk <b>Aktifkan gyro</b>${dev.ios ? '' : ' (Android langsung aktif)'}. Kalibrasi: letakkan HP diam ±1 detik.</div>
      </div>
      <div class="tab" data-t="xh">
        <div class="xh-prev"><span class="lbl a">latar gelap</span><span class="lbl b">latar terang</span></div>
        <div class="xh-sim">Coba: <button data-sim="idle">Diam</button><button data-sim="move">Jalan</button><button data-sim="air">Lompat</button>
          <button data-sim="fire">Tembak ×6</button></div>
        <div class="set-row"><span>Preset</span><select data-preset><option value="">— pilih preset —</option>${XH_PRESETS.map(p => `<option value="${p.id}">${p.name}</option>`).join('')}</select><span></span></div>
        ${sel('xhShape', 'Bentuk', XH_SHAPES.map(([v, t]) => [v, t] as [string, string]))}
        ${sel('xhMode', 'Perilaku', XH_MODES.map(([v, t]) => [v, t] as [string, string]))}
        <div class="set-row"><span>Warna</span><div class="xh-swatch">${XH_COLORS.map(([c, t]) => `<button data-c="${c}" title="${t}" style="background:${c}"></button>`).join('')}
          <input type="color" data-color value="${s.xhColor}" title="Warna bebas"></div><span></span></div>
        ${rng('xhAlpha', 'Kepekatan warna', 0.2, 1, 0.05)}
        ${grp('lines', rng('xhLen', 'Panjang garis', 1, 20, 1) + rng('xhThick', 'Ketebalan garis', 1, 6, 1))}
        ${grp('gap', rng('xhGap', 'Celah tengah (dari pusat)', -3, 15, 1))}
        ${grp('dot', rng('xhDotSize', 'Ukuran titik tengah', 1, 10, 1) + rng('xhDotAlpha', 'Kepekatan titik', 0, 1, 0.05))}
        ${grp('circle', rng('xhCircleR', 'Jari-jari lingkaran', 3, 40, 1) + rng('xhCircleThick', 'Tebal lingkaran', 1, 5, 1))}
        ${onOff('xhOutline', 'Garis tepi hitam')}
        ${grp('ol', rng('xhOutlineThick', 'Tebal garis tepi', 1, 3, 1) + rng('xhOutlineAlpha', 'Kepekatan garis tepi', 0.1, 1, 0.05))}
        ${grp('dyn', rng('xhDynMult', 'Pengali dinamis (gerak & tembak)', 0, 3, 0.1))}
        <div class="note">Dinamis: celah mengikuti akurasi senjata (gerak, lompat, jongkok) + mekar sesaat saat menembak.
          Hybrid: garis dalam & titik tetap, garis luar / lingkaran yang mengembang.</div>
      </div>
      <div class="tab" data-t="gfx">
        ${sel('preset', 'Preset kualitas', [['LOW', 'LOW'], ['MEDIUM', 'MEDIUM'], ['HIGH', 'HIGH'], ['ULTRA', 'ULTRA (GPU kuat)']])}
        ${onOff('gfxReflect', 'Pantulan & material realistis (MEDIUM+)')}
        ${onOff('gfxFog', 'Kabut / kedalaman udara')}
        ${onOff('gfxDust', 'Berkas cahaya & debu (MEDIUM+)')}
        ${onOff('gfxBloom', 'Pendar lampu / bloom (HIGH+)')}
        ${onOff('gfxSsao', 'Bayangan sudut / SSAO (ULTRA)')}
        ${sel('renderScale', 'Skala resolusi', RENDER_SCALES.map(v => [String(v), v === 0 ? 'Otomatis (menyesuaikan FPS)' : Math.round(v * 100) + '%'] as [string, string]))}
        ${sel('fpsCap', 'Batas FPS', FPS_CAPS.map(d => [String(d), (d === 1 ? 'Ikut layar' : d === 2 ? '½ layar' : '⅓ layar') + ` (${Math.round(hz / d)} FPS)`] as [string, string]))}
        ${rng('brightness', 'Kecerahan', 0.6, 1.6, 0.05)}
        ${rng('shake', 'Gerak kamera & senjata (ayunan, miring, FOV sprint, guncangan)', 0, 100, 5)}
        ${onOff('showFps', 'Tampilkan FPS')}
        <div class="note">Mengganti preset memuat ulang halaman; di tengah match atau room, preset baru berlaku setelah kembali ke menu utama.
          Batas FPS mengikuti refresh layar (${Math.round(hz)} Hz) agar gerakan tetap mulus — pilih ½ bila FPS tidak stabil.</div>
      </div>
      <div class="tab" data-t="audio">
        ${rng('volMaster', 'Volume master', 0, 100, 1)}
        ${rng('volSfx', 'Volume efek suara', 0, 100, 1)}
        ${rng('volUi', 'Volume menu', 0, 100, 1)}
        ${onOff('voice', this.api.mobile() ? 'Voice chat (tahan MIC = bicara ke tim)'
          : `Voice chat (tahan ${keyLabel(s.binds.voiceTeam)} = tim, ${keyLabel(s.binds.voiceAll)} = semua)`)}
        ${rng('volVoice', 'Volume voice chat', 0, 100, 1)}
      </div>
      <div class="tab" data-t="hud">
        ${onOff('minimap', 'Minimap / radar')}
        ${onOff('nameplates', 'Nama di atas kepala')}
        ${onOff('killcam', 'Killcam (replay dari mata pembunuh)')}
        ${onOff('dmgNumbers', 'Angka damage melayang')}
        ${onOff('nadeArc', 'Garis lintasan & titik jatuh granat / flashbang')}
        ${onOff('killStars', 'Bintang kill di samping HP (bolong = headshot)')}
        ${onOff('chatBots', 'Laporan musuh dari bot di chat tim')}
        ${sel('fullPause', 'Jeda penuh saat pause', [['false', 'Nonaktif (bot tetap jalan)'], ['true', 'Aktif']])}
      </div>
      <div class="row"><button class="primary" data-a="ok">Simpan</button><button data-a="reset" title="Kembalikan pengaturan di layar ini ke bawaan (loadout, karakter, nama, aturan match & template tata letak sentuh tetap)">Reset ke bawaan</button><button data-a="back">Kembali</button></div></div>`);
    const showTab = (id: string) => {
      this.settingsTab = id;
      m.querySelectorAll<HTMLElement>('.tab').forEach(t => (t.style.display = t.dataset.t === id ? '' : 'none'));
      m.querySelectorAll<HTMLElement>('[data-tab]').forEach(b => b.classList.toggle('sel', b.dataset.tab === id));
    };
    m.querySelectorAll<HTMLElement>('[data-tab]').forEach(b => b.addEventListener('click', () => showTab(b.dataset.tab!)));
    showTab(this.settingsTab || (this.api.mobile() ? 'touch' : 'mouse'));
    const preview = this.crosshairPreview(m, s, back);
    this.bindInputs(m, s, fmtOf, preview);
    preview();
    this.bindTouchTab(m, s, back);
    this.on(m, 'ok', () => { this.api.applySettings(s); back(); });
    // reset = pengaturan layar ini saja (data pemain: loadout, karakter, nama, template sentuh, ... tetap — Settings.KEEP_ON_RESET);
    // klik kedua sebagai konfirmasi (semua pengaturan sekaligus hilang)
    const rb = m.querySelector<HTMLButtonElement>('[data-a="reset"]');
    this.on(m, 'reset', () => {
      if (rb && !rb.dataset.sure) { rb.dataset.sure = '1'; rb.textContent = 'Yakin? Klik lagi untuk reset'; return; }
      this.api.applySettings(resetSettings(this.api.settings()));
      this.showSettings(back);
    });
    this.on(m, 'back', back);
  }

  /** Hubungkan input range/select ke objek settings sementara. */
  /**
   * Pratinjau crosshair langsung di tab Pengaturan: memakai kelas Crosshair yang sama dengan HUD (skala piksel asli), separuh latar
   * gelap & separuh terang (uji outline), simulasi spread senjata (Diam / Jalan / Lompat = spread hipfire GDD §7) + tembakan beruntun.
   * Mengembalikan fungsi refresh (dipanggil setiap nilai berubah).
   */
  private crosshairPreview(m: HTMLElement, s: Settings, back: () => void): () => void {
    const box = m.querySelector('.xh-prev') as HTMLElement, xc = new Crosshair();
    box.appendChild(xc.el);
    const S = CFG.combat.spread, simDeg = { idle: S.hip, move: S.hip + S.hipMoveAdd, air: S.hip + S.hipAirAdd };
    let sim: keyof typeof simDeg = 'idle';
    const simBtns = m.querySelectorAll<HTMLButtonElement>('[data-sim]');
    const markSim = () => simBtns.forEach(b => b.classList.toggle('sel', b.dataset.sim === sim));
    simBtns.forEach(b => b.addEventListener('click', () => {
      const k = b.dataset.sim!;
      if (k === 'fire') { for (let i = 0; i < 6; i++) setTimeout(() => xc.kick(), i * 90); return; }
      sim = k as keyof typeof simDeg; markSim();
    }));
    markSim();
    const color = m.querySelector('[data-color]') as HTMLInputElement, swatches = m.querySelectorAll<HTMLButtonElement>('[data-c]');
    const refresh = () => {
      xc.apply(s);
      const shape = s.xhShape, lines = shape !== 'dot' && shape !== 'circle';
      const show: Record<string, boolean> = { lines, gap: lines, dot: shape === 'crossdot' || shape === 'dot' || shape === 'circle',
        circle: shape === 'circle', ol: s.xhOutline, dyn: s.xhMode !== 'static' };
      m.querySelectorAll<HTMLElement>('[data-for]').forEach(el => (el.style.display = show[el.dataset.for!] ? '' : 'none'));
      swatches.forEach(b => b.classList.toggle('sel', b.dataset.c === s.xhColor));
      if (color.value !== s.xhColor) color.value = s.xhColor;
    };
    color.addEventListener('input', () => { s.xhColor = color.value.toLowerCase(); refresh(); });
    swatches.forEach(b => b.addEventListener('click', () => { s.xhColor = b.dataset.c!; refresh(); }));
    const preset = m.querySelector('[data-preset]') as HTMLSelectElement;
    preset.addEventListener('change', () => {
      const p = XH_PRESETS.find(x => x.id === preset.value);
      if (p) this.showSettings(back, validate({ ...s, ...p.v }));   // tampilkan ulang dengan nilai preset (tab tetap Crosshair)
    });
    // animasi pratinjau selama menu terbuka (skala piksel = layar asli, FOV dari setelan)
    let last = performance.now();
    const loop = (t: number) => {
      if (!box.isConnected) return;
      const dt = Math.min(0.1, (t - last) / 1000); last = t;
      const fovV = (s.fov * Math.PI) / 180;
      xc.setSpread((innerHeight / 2) * Math.tan((simDeg[sim] * Math.PI) / 180) / Math.tan(fovV / 2));
      xc.update(dt);
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
    return refresh;
  }

  private bindInputs(m: HTMLElement, s: Settings, fmtOf: Partial<Record<keyof Settings, (v: number) => string>> = {}, onChange?: () => void) {
    const rec = s as unknown as Record<string, unknown>;
    m.querySelectorAll<HTMLInputElement>('input[type=range][data-k]').forEach(inp => inp.addEventListener('input', () => {
      const k = inp.dataset.k as keyof Settings, v = Number(inp.value);
      rec[k] = v;
      const out = m.querySelector(`[data-v="${k}"]`);
      if (out) out.textContent = (fmtOf[k] ?? ((x: number) => (Number.isInteger(x) && inp.step === '1' ? String(x) : x.toFixed(2))))(v);
      onChange?.();
    }));
    m.querySelectorAll<HTMLSelectElement>('select[data-k]').forEach(se => se.addEventListener('change', () => {
      const k = se.dataset.k as keyof Settings, v = se.value;
      rec[k] = v === 'true' ? true : v === 'false' ? false : /^-?\d+(\.\d+)?$/.test(v) ? Number(v) : v;
      onChange?.();
    }));
  }

  /** Tab Sentuh & Gyro: status gyro langsung (izin, sensor, laju), tombol aktifkan/kalibrasi, editor tata letak, petunjuk. */
  private bindTouchTab(m: HTMLElement, s: Settings, back: () => void) {
    const st = m.querySelector<HTMLElement>('[data-gyro-st]'), meter = m.querySelector<HTMLElement>('[data-gyro-meter] i');
    const bStart = m.querySelector<HTMLElement>('[data-a="gstart"]'), bCal = m.querySelector<HTMLElement>('[data-a="gcal"]');
    const NAME: Record<string, string> = { off: 'Nonaktif', 'needs-permission': 'Perlu izin — ketuk Aktifkan gyro', requesting: 'Meminta izin…',
      denied: 'Izin ditolak — izinkan "Gerakan & Orientasi" di pengaturan browser', unsupported: 'Tidak didukung HP / browser ini' };
    let calib = false;
    const paint = () => {
      if (!st || !document.body.contains(m)) return false;
      const g = this.api.gyroInfo();
      // tombol hanya yang berguna: Aktifkan saat belum jalan (& bisa), Kalibrasi saat jalan
      if (bStart) bStart.style.display = g.state === 'on' || g.state === 'unsupported' || g.state === 'requesting' ? 'none' : '';
      if (bCal) bCal.style.display = g.state === 'on' ? '' : 'none';
      if (calib) return true;
      st.textContent = g.state === 'on'
        ? (g.available ? `Aktif${g.space === 'player' ? (g.grav ? ' · ikut badan' : ' · ikut sumbu HP (sensor gravitasi tidak ada)') : ''}`
          : 'Menunggu sensor gyro…')
        : (NAME[g.state] ?? g.state);
      if (meter) meter.style.transform = `translate(${Math.max(-40, Math.min(40, -g.yaw * 25)).toFixed(1)}px, ${Math.max(-12, Math.min(12, -g.pitch * 25)).toFixed(1)}px)`;
      return true;
    };
    paint();
    const iv = window.setInterval(() => { if (!paint()) clearInterval(iv); }, 100);
    this.on(m, 'gstart', () => { void this.api.gyroStart().then(paint); });
    this.on(m, 'gcal', () => {
      if (calib) return;
      calib = true;
      if (st) st.textContent = 'Kalibrasi… letakkan HP diam';
      void this.api.gyroCalibrate().then((ok) => {
        if (st) st.textContent = ok ? 'Kalibrasi selesai' : 'Gagal — aktifkan gyro dulu';
        window.setTimeout(() => { calib = false; }, 1500);   // pesan hasil tampil sebentar sebelum status langsung lagi
      });
    });
    this.on(m, 'tlayout', () => {
      clearInterval(iv);
      this.root.replaceChildren();
      this.api.editTouchLayout(s.touchTemplate, () => {
        const cur = this.api.settings();
        // draf ikut template yang baru disimpan (setelan lain yang belum disimpan tetap)
        s.touchTemplates = cur.touchTemplates; s.touchTemplate = cur.touchTemplate; s.touchOpacity = cur.touchOpacity;
        this.showSettings(back, s);
      });
    });
    this.on(m, 'thint', () => { clearInterval(iv); this.showTouchHint(() => this.showSettings(back, s)); });
  }

  /** Petunjuk kontrol sentuh (pertama kali main di HP, atau dari Pengaturan). */
  showTouchHint(done: () => void) {
    const m = this.mount('touchhint', `<div class="card touch-hint"><h2>Kontrol Sentuh</h2>
      <div class="th-grid">
        <div><b>Kiri — jalan</b>Sentuh & geser di setengah layar kiri. Dorong jauh ke atas = lari; terus melewati atas = <i>kunci lari</i>
          (sentuh joystick lagi untuk berhenti).</div>
        <div><b>Kanan — bidik</b>Geser di setengah layar kanan untuk melihat sekeliling. Ketuk ganda = senjata sebelumnya.</div>
        <div><b>TEMBAK</b>Tahan untuk menembak — sambil ditahan, geser jempol untuk membidik. Tombol TEMBAK kiri untuk gaya 3 jari.</div>
        <div><b>ADS</b>Ketuk = bidik dengan optik (ketuk lagi untuk lepas), atau tahan selama membidik. Granat: ADS = lempar bawah.</div>
        <div><b>Gyro</b>Putar / miringkan HP untuk membidik (bawaan: saat ADS). Atur di Pengaturan → Sentuh & Gyro.</div>
        <div><b>Senjata</b>Ketuk slot senjata di bawah tengah. Tombol AMBIL / TANAM / JINAK muncul saat bisa dipakai.</div>
      </div>
      <div class="row"><button class="primary" data-a="ok">Mengerti</button></div></div>`);
    this.on(m, 'ok', done);
  }

  /** Kontrol: tabel ubah-tombol (klik → tekan tombol baru; Esc batal; bentrok → ditukar) + tata letak gamepad. */
  showControls(back: () => void) {
    const s = this.api.settings();
    const rows = ACTIONS.map(a => `<tr><td>${a.label}</td><td><button class="bind" data-bind="${a.id}">${keyLabel(s.binds[a.id])}</button></td></tr>`).join('');
    const m = this.mount('controls', `<div class="card controls"><h2>Kontrol</h2><div class="cols">
      <div><h3>Keyboard & mouse</h3><table class="keys">${rows}${FIXED_KEYS.map(([k, a]) => `<tr><td>${a}</td><td class="fixed">${k}</td></tr>`).join('')}</table></div>
      <div><h3>Gamepad</h3><table class="keys">${PAD_HELP.map(([k, a]) => `<tr><td class="fixed">${k}</td><td>${a}</td></tr>`).join('')}</table></div></div>
      <div class="note">Klik sebuah tombol lalu tekan tombol keyboard / mouse tengah / samping yang baru (Esc = batal). Tombol yang sudah dipakai aksi lain akan ditukar.</div>
      <div class="row"><button data-a="resetbinds">Reset tombol</button><button data-a="back">Kembali</button></div></div>`);
    m.querySelectorAll<HTMLButtonElement>('[data-bind]').forEach(b => b.addEventListener('click', (ev) => {
      ev.stopPropagation();
      this.capture(b, b.dataset.bind as Action, () => this.showControls(back));
    }));
    this.on(m, 'resetbinds', () => { this.api.applySettings({ ...this.api.settings(), binds: { ...DEFAULT_BINDS } }); this.showControls(back); });
    this.on(m, 'back', back);
  }

  private capture(btn: HTMLButtonElement, action: Action, done: () => void) {
    this.cancelCapture();
    btn.textContent = 'Tekan tombol…'; btn.classList.add('wait');
    const finish = (code: string | null) => {
      this.cancelCapture();
      if (code && isBindable(code)) {
        const s = this.api.settings();
        this.api.applySettings({ ...s, binds: rebind(s.binds, action, code) });
      }
      done();
    };
    const onKey = (e: KeyboardEvent) => { e.preventDefault(); e.stopImmediatePropagation(); finish(e.code === 'Escape' ? null : e.code); };
    const onMouse = (e: MouseEvent) => {
      if (e.button === 1 || e.button === 3 || e.button === 4) { e.preventDefault(); e.stopImmediatePropagation(); finish('Mouse' + e.button); }
      else if (e.button === 0 && e.target !== btn) { e.stopImmediatePropagation(); finish(null); }
    };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('mousedown', onMouse, true);
    this.stopCapture = () => { window.removeEventListener('keydown', onKey, true); window.removeEventListener('mousedown', onMouse, true); };
  }

  /** Pratinjau karakter 3D Loadout (dibuat saat pertama dibuka; berhenti merender saat Loadout ditutup). */
  private preview: CharPreview | null = null;

  private cancelCapture() { this.stopCapture?.(); this.stopCapture = null; }

  showPause(cooldownMs: number) {
    const role = ctx.net.role;
    const quit = role === 'host' ? 'Akhiri Match (semua kembali ke room)' : role === 'client' ? 'Keluar Room' : 'Keluar ke Menu';
    const note = role !== 'offline' ? `Main online: game tetap berjalan saat pause — setelah ${XCFG.net.afkAfter} detik karaktermu dimainkan bot sampai kamu kembali.`
      : this.api.settings().fullPause ? 'Game dijeda.' : 'Bot tetap bergerak saat pause — aktifkan Jeda penuh di Pengaturan → HUD & Gameplay.';
    // host harus pergi → serahkan host ke teman (match jalan terus); host yang tertinggal (teman sudah pindah host) → gabung ke mereka
    const targets = role === 'host' ? this.api.handoverTargets() : [], merge = role === 'host' ? this.api.mergeBackCode() : null;
    const ping = (v: number | null) => (v === null || v < 0 ? '' : ` · ${Math.round(v)} ms`);
    const hand = targets.length ? `<div class="handover"><div class="note">Harus pergi? Serahkan host ke teman — match tetap jalan untuk semua.</div>
      <div class="btns">${targets.map(t => `<button data-h="${esc(t.pid)}">Serahkan host ke ${esc(t.name)}${ping(t.ping)} &amp; keluar</button>`).join('')}</div></div>` : '';
    const mergeBtn = merge ? `<div class="handover"><div class="note">${merge.old
      ? 'Tidak ada teman yang menyambung ke kamu — mungkin host lama masih jalan & teman-teman tetap di sana.'
      : 'Semua teman terputus — kalau internetmu sempat putus, mereka sudah melanjutkan match dengan host baru.'}</div>
      <div class="btns"><button class="primary" data-a="merge">Gabung ke host ${merge.old ? 'lama' : 'baru'} (${formatRoomCode(merge.code)})</button></div></div>` : '';
    const m = this.mount('pause', `<div class="card"><h2>Pause</h2><div class="btns">
      <button class="primary" data-a="resume">Lanjut</button><button data-a="loadout">Loadout</button><button data-a="settings">Pengaturan</button>
      <button data-a="controls">Kontrol</button>${role === 'client' ? '' : '<button data-a="restart">Ulangi match</button>'}<button data-a="quit">${quit}</button></div>
      ${mergeBtn}${hand}${role !== 'offline' ? this.chatBlock() : ''}<div class="note">${note}</div></div>`);
    this.attachChat(m, () => this.showPause(0));
    // serah-terima = keluar dari match → minta klik kedua sebagai konfirmasi
    m.querySelectorAll<HTMLButtonElement>('[data-h]').forEach(b => b.addEventListener('click', () => {
      if (b.dataset.sure) { this.api.handover(b.dataset.h!); return; }
      b.dataset.sure = '1'; b.classList.add('primary'); b.textContent = 'Yakin? Klik lagi untuk menyerahkan host';
    }));
    this.on(m, 'merge', () => this.api.mergeBack());
    const btn = m.querySelector<HTMLButtonElement>('[data-a="resume"]')!;
    if (cooldownMs > 0) { btn.disabled = true; setTimeout(() => (btn.disabled = false), cooldownMs); }
    this.on(m, 'resume', () => this.api.resume());
    m.addEventListener('click', (e) => { if (e.target === m && !btn.disabled) this.api.resume(); }); // klik area gelap = lanjut
    this.on(m, 'loadout', () => this.showLoadout(() => this.showPause(0), true));
    this.on(m, 'settings', () => this.showSettings(() => this.showPause(0)));
    this.on(m, 'controls', () => (this.api.mobile() ? this.showTouchHint(() => this.showPause(0)) : this.showControls(() => this.showPause(0))));
    this.on(m, 'restart', () => this.api.replay());
    this.on(m, 'quit', () => this.api.quitToMenu());
  }

  /** online: 'host' → Main Lagi memulai match baru untuk semua; 'client' → menunggu host (tanpa Main Lagi). */
  showResults(winner: 'blue' | 'red' | 'draw', playerTeam: 'blue' | 'red', fromRoom = false, online: 'host' | 'client' | null = null) {
    const title = winner === 'draw' ? 'SERI' : winner === playerTeam ? 'MENANG' : 'KALAH';
    const color = winner === 'draw' ? '#f5cd30' : winner === playerTeam ? '#7dff9a' : '#ff6b5e';
    const all = ctx.entities.filter(e => !e.dummyAt), bomb = ctx.match.mode === 'bomb';
    // statistik klien online datang dari host → setiap angka lewat statN, nama di-escape (Hud.resultRowsHtml); MVP hanya bila skor > 0
    const mvp = pickMvp(all);
    const rows = (team: 'blue' | 'red') => resultRowsHtml(all, team, mvp, bomb);
    const head = '<tr><th>Nama</th><th>K</th><th>D</th><th>A</th><th>K/D</th><th>Skor</th><th>Akurasi</th><th>% HS</th><th>Damage</th><th>Streak</th>'
      + (bomb ? '<th>Tanam</th><th>Jinak</th>' : '') + '</tr>';
    const unit = ctx.match.mode === 'elim' || bomb ? ' (ronde)' : '';
    const m = this.mount('results', `<div class="card results"><h1 style="color:${color}">${title}</h1>
      <div class="res-map">${esc(MAPS[this.api.mapId()].name)} · ${MODE_NAME[ctx.match.mode] ?? ''}</div>
      <div class="sub">BIRU ${statN(ctx.teams.scores.blue)} — ${statN(ctx.teams.scores.red)} MERAH${unit}</div>
      ${mvp ? `<div class="mvp">★ MVP: <b>${esc(mvp.name)}</b> — ${statN(mvp.stats.score)} poin</div>` : ''}
      <div class="scoreboard on res-board" style="position:static;transform:none;min-width:0;background:none;border:none;padding:0">
      <h3 class="b">BIRU</h3><table>${head}${rows('blue')}</table><h3 class="r">MERAH</h3><table>${head}${rows('red')}</table></div>
      ${online ? '<div class="room-chat" data-chat></div>' : ''}
      <div class="lb-res" data-lbres></div>
      <div class="row">${online === 'client' ? '' : '<button class="primary" data-a="again">Main Lagi</button>'}<button data-a="menu">${fromRoom ? 'Kembali ke Room' : 'Menu Utama'}</button>
        ${online === 'client' ? '<span class="room-status">Menunggu host memulai match berikutnya</span>' : ''}</div></div>`);
    this.attachChat(m, () => {});
    this.on(m, 'again', () => this.api.replay());
    this.on(m, 'menu', () => this.api.quitToMenu());
  }

  showClickToResume() {
    this.mount('resume', `<div class="click-resume">Klik di mana saja untuk lanjut main<small>kursor mouse akan dikunci ke game</small></div>`);
    this.root.querySelector('.menu')!.addEventListener('click', () => this.api.resume());
  }

  /** Navigasi gamepad: D-pad/stik pilih, kiri/kanan ubah nilai, A = klik, B = kembali. */
  padNav(p: PadState) {
    const m = this.root.querySelector('.menu');
    if (!m || this.stopCapture) return;
    const items = [...m.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(x => x.offsetParent !== null);
    if (!items.length) return;
    const cur = document.activeElement as HTMLElement | null;
    let i = cur ? items.indexOf(cur) : -1;
    const go = (d: number) => { i = i < 0 ? 0 : (i + d + items.length) % items.length; items[i].focus(); items[i].scrollIntoView({ block: 'nearest' }); };
    if (p.pressed(PAD.DOWN)) go(1);
    if (p.pressed(PAD.UP)) go(-1);
    const lr = p.pressed(PAD.RIGHT) ? 1 : p.pressed(PAD.LEFT) ? -1 : 0;
    if (lr && i >= 0) {
      const x = items[i];
      // stepUp/stepDown hanya untuk slider (kolom teks nama / kode room: kiri-kanan = pindah item)
      if (x instanceof HTMLInputElement && x.type === 'range') { if (lr > 0) x.stepUp(); else x.stepDown(); x.dispatchEvent(new Event('input')); }
      else if (x instanceof HTMLSelectElement) {
        x.selectedIndex = Math.max(0, Math.min(x.options.length - 1, x.selectedIndex + lr)); x.dispatchEvent(new Event('change'));
      } else go(lr);
    }
    if (p.pressed(PAD.A) && i >= 0) items[i].click();
    if (p.pressed(PAD.B)) {
      // B = kembali; tanpa Kembali: lanjut (pause) / mengerti (petunjuk sentuh); room: B pertama memfokus "Keluar Room", B kedua menekannya
      const b = m.querySelector<HTMLElement>('[data-a="back"],[data-a="resume"]') ?? m.querySelector<HTMLElement>('[data-a="ok"]');
      if (b) b.click();
      else {
        const leave = m.querySelector<HTMLElement>('[data-a="leave"]');
        if (leave && document.activeElement === leave) leave.click();
        else if (leave) { leave.focus(); leave.scrollIntoView({ block: 'nearest' }); }
      }
    }
  }

  private on(m: HTMLElement, action: string, fn: () => void) {
    m.querySelector(`[data-a="${action}"]`)?.addEventListener('click', fn);
  }

  /** Baris voice: tombol bicara, status mic (+ tombol aktifkan mic). */
  private voiceBar(): string {
    const v = this.api.voiceInfo();
    if (!v.on) return '<div class="voice-bar off">Voice chat nonaktif (Pengaturan → Audio)</div>';
    const st = v.mic === 'ready' ? '<b class="ok">mic siap</b>' : v.mic === 'asking' ? 'meminta izin mikrofon…'
      : v.mic === 'error' ? `<span class="bad">${esc(v.err)}</span>` : 'mic belum aktif';
    const btn = v.mic === 'ready' || v.mic === 'asking' ? '' : '<button data-a="mic">Aktifkan mic</button>';
    const how = this.api.mobile() ? 'tahan <b>MIC</b> = bicara ke tim'
      : `tahan <b>${esc(v.keys[0])}</b> = bicara ke tim · <b>${esc(v.keys[1])}</b> = ke semua`;
    return `<div class="voice-bar">Voice: ${how} — ${st}${btn}</div>`;
  }

  /** Ikon "sedang bicara" di baris pemain room (diperbarui di tempat ±10×/detik, tanpa menggambar ulang). */
  updateTalking(on: ReadonlySet<string>) {
    if (this.current !== 'room') return;
    this.root.querySelectorAll<HTMLElement>('[data-talk]').forEach(el => el.classList.toggle('on', on.has(el.dataset.talk!)));
  }

  /** Tombol bisukan chat pemain (ikon speaker CSS; dibisukan = silang merah); label opsional (nama di menu pause). */
  private muteBtn(pid: string, label: string) {
    const on = this.api.isMuted(pid);
    return `<button class="mute${on ? ' on' : ''}" data-mute="${esc(pid)}" title="${on ? 'Aktifkan lagi chat & suara pemain ini' : 'Bisukan chat & suara pemain ini'}"`
      + ` aria-pressed="${on}"><i class="spk"></i>${label ? ' ' + esc(label) : ''}</button>`;
  }

  /** Menu pause online: panel chat + daftar bisukan teman. */
  private chatBlock() {
    const people = this.api.chatPeople();
    return `<div class="room-chat" data-chat></div>${this.voiceBar()}${people.length ? `<div class="mutes"><span>Bisukan:</span>${people.map(p => this.muteBtn(p.pid, p.name)).join('')}</div>` : ''}`;
  }

  /** Pasang panel chat di placeholder (bila ada) + tombol bisukan; redraw = gambar ulang menu setelah bisukan diubah. */
  private attachChat(m: HTMLElement, redraw: () => void) {
    const slot = m.querySelector('[data-chat]');
    if (slot) this.api.chatAttach(slot);
    this.on(m, 'mic', () => { void this.api.voiceMic().then(() => redraw()); redraw(); });
    m.querySelectorAll<HTMLElement>('[data-mute]').forEach(b => b.addEventListener('click', () => { this.api.toggleMute(b.dataset.mute!); redraw(); }));
  }

  /** Salin laporan kotak hitam ke clipboard; gagal (izin/HTTP) → tampilkan teksnya untuk dipilih manual. */
  private copyReport(m: HTMLElement, btn: Element | null) {
    const text = blackbox.report();
    const done = (ok: boolean) => {
      if (btn) btn.textContent = ok ? 'Laporan disalin — tempel & kirim ke pengembang' : 'Salin manual dari kotak di bawah';
      if (ok || m.querySelector('.bb-text')) return;
      const ta = document.createElement('textarea');
      ta.className = 'bb-text'; ta.readOnly = true; ta.value = text;
      m.querySelector('.card')?.appendChild(ta);
      ta.focus(); ta.select();
    };
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(text).then(() => done(true), () => done(false)); else done(false);
  }
}
