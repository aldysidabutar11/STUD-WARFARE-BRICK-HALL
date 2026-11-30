// src/core/Touch.ts — kontrol sentuh mode HP (permintaan pengguna 2026-11-30). Lapisan DOM di atas kanvas; menghasilkan keadaan yang
// dibaca Input seperti keyboard/mouse/gamepad: sumbu gerak, delta bidik (px), tombol mouse virtual (tembak = kiri, ADS = kanan),
// aksi ditahan/ditekan (lompat, jongkok, reload, granat, ...). Pointer Events multi-sentuh (iOS 13+/Android), satu pointer = satu jari.
//  - Joystick mengambang di zona kiri: muncul di titik sentuh; didorong jauh ke depan = sprint; terus melewati tepi atas = KUNCI
//    sprint (lari maju tanpa ditahan; sentuh joystick lagi untuk melepas).
//  - Geser di area kanan = bidik. Tombol TEMBAK: tahan = tembak, digeser sambil ditahan = bidik (gaya FPS mobile). TEMBAK kiri opsional.
//  - ADS: ketuk = toggle (senjata api), tahan = ADS selama ditahan; saat memegang granat/pisau = tombol kanan sesaat (lempar bawah/tusuk).
//  - Ketuk ganda area kanan = senjata sebelumnya; ketuk dekat crosshair = toggle ADS (opsional). Mati: ketuk di mana saja = lompat
//    (lewati killcam / ganti rekan yang ditonton).
//  - Editor tata letak: geser tombol, ukuran per tombol, transparansi; disimpan di settings (touchLayout).
import { XCFG } from '../config/extraConfig';
import type { Action } from './Bindings';
import { stickAxes, stickLock, stickSprint } from './touchMath';
import { TOUCH_DEFAULTS, TOUCH_IDS, TOUCH_LABEL, touchPos, type TouchBtnId, type TouchLayout } from './touchLayout';

export interface TouchOpts {
  layout: TouchLayout; opacity: number; scale: number;
  fireLeft: boolean; tapAds: boolean; doubleTapSwitch: boolean; sprintLock: boolean;
}

/** Keadaan game yang menentukan tombol tampil (diisi Game tiap frame). */
export interface TouchView {
  alive: boolean;
  /** Memegang senjata api (ADS toggle berlaku). */
  gun: boolean;
  /** Memegang granat/flash (ADS = lempar bawah) / pisau (ADS = tusuk). */
  held: 'gun' | 'throw' | 'knife' | 'other';
  nade: boolean; flash: boolean;
  /** Label tombol pakai kontekstual (AMBIL / TANAM / JINAK), null = sembunyi. */
  use: string | null;
  voice: boolean;
}

export interface TouchHooks { onPause(): void; onChat(): void }

interface Ptr { kind: 'stick' | 'look' | 'btn' | 'tap' | 'drag'; btn?: TouchBtnId; x0: number; y0: number; x: number; y: number; t0: number; moved: number }

const ACTION_OF: Partial<Record<TouchBtnId, Action>> = {
  jump: 'jump', crouch: 'crouch', reload: 'reload', nade: 'grenade', flash: 'flash', melee: 'melee', use: 'pickup', view: 'view',
  score: 'scoreboard', voice: 'voiceTeam',
};
const SYSTEM: ReadonlySet<TouchBtnId> = new Set(['pause', 'chat', 'score', 'voice']);
const T = XCFG.touch;

const PAUSE_SVG = '<svg viewBox="0 0 20 20" width="42%" height="42%"><rect x="4" y="3" width="4" height="14" rx="1" fill="currentColor"/><rect x="12" y="3" width="4" height="14" rx="1" fill="currentColor"/></svg>';
const FIRE_SVG = '<svg viewBox="-12 -12 24 24" width="46%" height="46%"><circle r="7.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M0 -11v6M0 5v6M-11 0h6M5 0h6" stroke="currentColor" stroke-width="2"/><circle r="1.6" fill="currentColor"/></svg>';

export class TouchControls {
  readonly root = document.createElement('div');
  private readonly area = document.createElement('div');
  private readonly stickBase = document.createElement('div');
  private readonly stickKnob = document.createElement('div');
  private readonly lockPill = document.createElement('div');
  private readonly btns = new Map<TouchBtnId, HTMLDivElement>();
  private readonly ptrs = new Map<number, Ptr>();
  private opts: TouchOpts;
  private view: TouchView = { alive: true, gun: true, held: 'gun', nade: true, flash: true, use: null, voice: false };
  private viewKey = '';
  /** Menerima input game (match berjalan, tidak pause). */
  active = false;
  private editing: { layout: TouchLayout; sel: TouchBtnId | null; bar: HTMLDivElement; done: (l: TouchLayout | null) => void } | null = null;
  moveX = 0; moveZ = 0;
  private stickPtr = -1;
  private sprintLocked = false;
  private fireCount = 0;
  private adsLatch = false; private adsHeld = false;
  private lookX = 0; private lookY = 0;
  /** Aksi sedang ditahan / baru ditekan frame ini (dibaca Input.actDown/actPressed). */
  readonly held = new Set<Action>();
  readonly pressed = new Set<Action>();
  private lastTap = { t: -1e9, x: 0, y: 0 };

  constructor(private readonly hooks: TouchHooks, opts: TouchOpts) {
    this.opts = opts;
    this.root.id = 'touch';
    this.area.className = 'touch-area';
    this.stickBase.className = 'tstick'; this.stickKnob.className = 'tknob';
    this.stickBase.appendChild(this.stickKnob);
    this.lockPill.className = 'tlock'; this.lockPill.textContent = '🔒 LARI';
    this.area.append(this.stickBase, this.lockPill);
    for (const id of TOUCH_IDS) {
      const b = document.createElement('div');
      b.className = `tb tb-${id}`; b.dataset.id = id;
      b.innerHTML = id === 'fire' || id === 'fireL' ? FIRE_SVG : id === 'pause' ? PAUSE_SVG : `<span>${TOUCH_LABEL[id]}</span>`;
      this.btns.set(id, b); this.area.appendChild(b);
    }
    this.root.appendChild(this.area);
    const opt = { passive: false } as AddEventListenerOptions;
    this.area.addEventListener('pointerdown', (e) => this.down(e), opt);
    this.area.addEventListener('pointermove', (e) => this.move(e), opt);
    this.area.addEventListener('pointerup', (e) => this.up(e, false), opt);
    this.area.addEventListener('pointercancel', (e) => this.up(e, true), opt);
    this.area.addEventListener('contextmenu', (e) => e.preventDefault());
    // tanpa "klik" sintetis & emulasi mouse setelah sentuhan: tombol pause memunculkan menu tepat di bawah jari → klik tiruan
    // mengenai area gelap menu = "Lanjut" (terukur: pause langsung batal). Pointer event tetap berjalan (dikirim lebih dulu).
    this.area.addEventListener('touchstart', (e) => e.preventDefault(), opt);
    this.area.addEventListener('touchend', (e) => e.preventDefault(), opt);
    this.setOptions(opts);
    this.setVisible(false);
  }

  setVisible(v: boolean) { this.root.style.display = v || this.editing ? '' : 'none'; if (!v && !this.editing) this.reset(); }

  setOptions(o: TouchOpts) {
    this.opts = o;
    this.root.style.setProperty('--t-op', String(o.opacity));
    for (const id of TOUCH_IDS) this.place(id, touchPos(this.editing?.layout ?? o.layout, id));
    this.viewKey = '';
    this.applyView();
  }

  private place(id: TouchBtnId, p: { x: number; y: number; s: number }) {
    const b = this.btns.get(id)!, s = Math.round(p.s * (id === 'fire' || id === 'fireL' || id === 'use' || id === 'ads' ? this.opts.scale : Math.min(1.2, this.opts.scale)));
    b.style.left = (p.x * 100).toFixed(2) + '%'; b.style.top = (p.y * 100).toFixed(2) + '%';
    b.style.width = s + 'px'; b.style.height = s + 'px'; b.style.fontSize = Math.max(8, Math.round(s * 0.2)) + 'px';
  }

  /** Keadaan game → tombol yang tampil (hanya menyentuh DOM bila berubah). */
  setView(v: TouchView) {
    if (!v.gun) this.adsLatch = false;               // ganti ke pisau/granat → optik dilepas (seperti FPS mobile)
    if (!v.alive && this.view.alive) this.reset();
    this.view = v;
    this.applyView();
  }

  private applyView() {
    const v = this.view, ed = !!this.editing;
    const key = `${v.alive}|${v.held}|${v.nade}|${v.flash}|${v.use}|${v.voice}|${this.opts.fireLeft}|${ed}`;
    if (key === this.viewKey) return;
    this.viewKey = key;
    for (const [id, b] of this.btns) {
      let show = ed || SYSTEM.has(id) || v.alive;
      if (!ed) {
        if (id === 'fireL') show = show && this.opts.fireLeft;
        if (id === 'use') show = show && v.use !== null;
        if (id === 'voice') show = v.voice;
      }
      b.style.display = show ? '' : 'none';
      if (id === 'nade') b.classList.toggle('dim', !v.nade);
      if (id === 'flash') b.classList.toggle('dim', !v.flash);
    }
    const use = this.btns.get('use')!.firstElementChild as HTMLElement;
    use.textContent = ed ? 'AMBIL' : v.use ?? '';
    const ads = this.btns.get('ads')!.firstElementChild as HTMLElement;
    ads.textContent = v.held === 'throw' ? 'BAWAH' : v.held === 'knife' ? 'TUSUK' : 'ADS';
    this.root.classList.toggle('dead', !v.alive && !ed);
  }

  // ── keadaan untuk Input
  /** Tombol mouse kiri virtual (tembak). */
  get fire() { return this.fireCount > 0; }
  /** Tombol mouse kanan virtual: ADS (toggle/tahan) untuk senjata api, sesaat untuk granat/pisau. */
  get ads() { return this.view.gun ? this.adsLatch || this.adsHeld : this.adsHeld; }
  get sprint() { return this.held.has('sprint'); }
  takeLook(out: { x: number; y: number }) { out.x = this.lookX; out.y = this.lookY; this.lookX = 0; this.lookY = 0; return out; }
  /** Tombol slot senjata di HUD diketuk → aksi ditekan. */
  press(a: Action) { if (this.active) this.pressed.add(a); }
  endFrame() { this.pressed.clear(); }

  /** Lepas semua (pause, mati, keluar match). */
  reset() {
    for (const [id] of this.ptrs) { try { this.area.releasePointerCapture(id); } catch { /* sudah lepas */ } }
    this.ptrs.clear(); this.held.clear(); this.pressed.clear();
    this.moveX = 0; this.moveZ = 0; this.stickPtr = -1; this.sprintLocked = false; this.fireCount = 0;
    this.adsLatch = false; this.adsHeld = false; this.lookX = 0; this.lookY = 0;
    this.stickBase.classList.remove('on'); this.lockPill.classList.remove('on');
    for (const b of this.btns.values()) b.classList.remove('down');
  }

  // ── pointer
  private pos(e: PointerEvent) { const r = this.area.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top, w: r.width, h: r.height }; }

  private down(e: PointerEvent) {
    if (!this.active && !this.editing) return;
    e.preventDefault();
    const { x, y, w, h } = this.pos(e);
    const el = (e.target as HTMLElement).closest('.tb') as HTMLElement | null;
    const id = (el?.dataset.id ?? null) as TouchBtnId | null;
    try { this.area.setPointerCapture(e.pointerId); } catch { /* jari sudah lepas */ }
    const p: Ptr = { kind: 'look', x0: x, y0: y, x, y, t0: performance.now(), moved: 0 };
    if (this.editing) {
      if (!id) return;
      p.kind = 'drag'; p.btn = id; this.editSelect(id);
      this.ptrs.set(e.pointerId, p);
      return;
    }
    if (!this.view.alive && !(id && SYSTEM.has(id))) { p.kind = 'tap'; this.ptrs.set(e.pointerId, p); return; }
    if (id) {
      p.kind = 'btn'; p.btn = id;
      this.btnDown(id);
      this.btns.get(id)!.classList.add('down');
    } else if (x < w * T.stick.zone && y > h * T.stick.top && this.stickPtr < 0) {
      p.kind = 'stick';
      this.stickPtr = e.pointerId;
      if (this.sprintLocked) { this.sprintLocked = false; this.lockPill.classList.remove('on'); }
      this.stickBase.style.left = x + 'px'; this.stickBase.style.top = y + 'px';
      this.stickKnob.style.transform = 'translate(-50%, -50%)';
      this.stickBase.classList.add('on');
      this.setStick(0, 0);
    }
    this.ptrs.set(e.pointerId, p);
  }

  private move(e: PointerEvent) {
    const p = this.ptrs.get(e.pointerId);
    if (!p) return;
    e.preventDefault();
    const { x, y, w, h } = this.pos(e);
    const dx = x - p.x, dy = y - p.y;
    p.x = x; p.y = y; p.moved += Math.abs(dx) + Math.abs(dy);
    if (p.kind === 'drag' && this.editing && p.btn) {
      const L = this.editing.layout, cur = touchPos(L, p.btn);
      L[p.btn] = { x: Math.min(0.99, Math.max(0.01, x / w)), y: Math.min(0.99, Math.max(0.01, y / h)), s: cur.s };
      this.place(p.btn, L[p.btn]!);
      return;
    }
    if (!this.active) return;
    if (p.kind === 'stick') { this.setStick(x - p.x0, y - p.y0); return; }
    // area kanan & tombol TEMBAK yang digeser = bidik
    if (p.kind === 'look' || (p.kind === 'btn' && (p.btn === 'fire' || p.btn === 'fireL'))) { this.lookX += dx; this.lookY += dy; }
  }

  private up(e: PointerEvent, cancel: boolean) {
    const p = this.ptrs.get(e.pointerId);
    if (!p) return;
    e.preventDefault();
    this.ptrs.delete(e.pointerId);
    try { this.area.releasePointerCapture(e.pointerId); } catch { /* sudah lepas */ }
    if (p.kind === 'drag') return;
    const now = performance.now(), quick = !cancel && now - p.t0 <= T.tapMs && p.moved <= T.tapMovePx;
    if (p.kind === 'tap') { if (quick && this.active) this.pressed.add('jump'); return; }
    if (p.kind === 'stick') {
      this.stickPtr = -1;
      this.stickBase.classList.remove('on');
      if (this.sprintLocked) { this.moveX = 0; this.moveZ = 1; this.held.add('sprint'); this.lockPill.classList.add('on'); }
      else { this.moveX = 0; this.moveZ = 0; this.held.delete('sprint'); }
      return;
    }
    if (p.kind === 'btn' && p.btn) { this.btnUp(p.btn, quick); this.btns.get(p.btn)!.classList.remove('down'); return; }
    if (p.kind === 'look' && quick && this.active) {
      const { w, h } = this.pos(e);
      if (this.opts.doubleTapSwitch && now - this.lastTap.t <= T.doubleTapMs && Math.hypot(p.x - this.lastTap.x, p.y - this.lastTap.y) < 60) {
        this.pressed.add('lastWeapon'); this.lastTap.t = -1e9; return;
      }
      this.lastTap = { t: now, x: p.x, y: p.y };
      if (this.opts.tapAds && this.view.gun && Math.hypot(p.x - w / 2, p.y - h / 2) <= T.tapAdsPx) this.adsLatch = !this.adsLatch;
    }
  }

  private setStick(dx: number, dy: number) {
    const S = T.stick, r = S.radius;
    const a = stickAxes(dx, dy, r, S.dead);
    const len = Math.hypot(dx, dy), k = len > r ? r / len : 1;
    this.stickKnob.style.transform = `translate(calc(-50% + ${(dx * k).toFixed(1)}px), calc(-50% + ${(dy * k).toFixed(1)}px))`;
    const lock = this.opts.sprintLock && stickLock(dx, dy, r, S.lockExtra);
    if (lock !== this.sprintLocked) { this.sprintLocked = lock; this.lockPill.classList.toggle('on', lock); }
    const sprint = lock || stickSprint(dx, dy, r, S.sprintAt, S.sprintHalfDeg);
    if (sprint) { this.held.add('sprint'); this.adsLatch = false; } else this.held.delete('sprint');
    this.moveX = a.x; this.moveZ = a.z;
    this.lockPill.style.left = this.stickBase.style.left;
    this.lockPill.style.top = `calc(${this.stickBase.style.top} - ${r + S.lockExtra}px)`;
  }

  private btnDown(id: TouchBtnId) {
    if (id === 'fire' || id === 'fireL') { this.fireCount++; return; }
    if (id === 'ads') { this.adsHeld = true; return; }
    if (id === 'pause') { this.hooks.onPause(); return; }
    if (id === 'chat') { this.hooks.onChat(); return; }
    const a = ACTION_OF[id];
    if (a) { this.held.add(a); this.pressed.add(a); }
  }

  private btnUp(id: TouchBtnId, quick: boolean) {
    if (id === 'fire' || id === 'fireL') { this.fireCount = Math.max(0, this.fireCount - 1); return; }
    if (id === 'ads') { this.adsHeld = false; if (quick && this.view.gun) this.adsLatch = !this.adsLatch; return; }
    const a = ACTION_OF[id];
    if (a) this.held.delete(a);
  }

  // ── editor tata letak
  /** Mode edit: semua tombol tampil & bisa digeser; bilah atas = ukuran tombol terpilih, transparansi, reset, selesai. */
  editLayout(done: (layout: TouchLayout | null) => void) {
    this.reset();
    const bar = document.createElement('div');
    bar.className = 'tedit';
    bar.innerHTML = `<b>Atur tombol</b><span class="tedit-sel">Ketuk & geser tombol</span>
      <label>Ukuran <input type="range" data-k="size" min="24" max="160" step="2"></label>
      <label>Transparan <input type="range" data-k="op" min="0.2" max="1" step="0.05" value="${this.opts.opacity}"></label>
      <button data-k="reset">Reset</button><button data-k="cancel">Batal</button><button class="primary" data-k="ok">Simpan</button>`;
    this.root.appendChild(bar);
    this.editing = { layout: { ...this.opts.layout }, sel: null, bar, done };
    this.root.classList.add('editing');
    this.setVisible(true);
    this.viewKey = ''; this.applyView();
    const size = bar.querySelector<HTMLInputElement>('[data-k="size"]')!, op = bar.querySelector<HTMLInputElement>('[data-k="op"]')!;
    size.disabled = true;
    size.addEventListener('input', () => {
      const ed = this.editing; if (!ed || !ed.sel) return;
      const cur = touchPos(ed.layout, ed.sel);
      ed.layout[ed.sel] = { ...cur, s: Number(size.value) };
      this.place(ed.sel, ed.layout[ed.sel]!);
    });
    op.addEventListener('input', () => { this.opts = { ...this.opts, opacity: Number(op.value) }; this.root.style.setProperty('--t-op', op.value); });
    const finish = (ok: boolean) => {
      const ed = this.editing; if (!ed) return;
      this.editing = null; bar.remove(); this.root.classList.remove('editing');
      for (const b of this.btns.values()) b.classList.remove('sel');
      ed.done(ok ? ed.layout : null);
      this.setOptions(this.opts);
      this.setVisible(this.active);
    };
    bar.querySelector('[data-k="ok"]')!.addEventListener('click', () => finish(true));
    bar.querySelector('[data-k="cancel"]')!.addEventListener('click', () => finish(false));
    bar.querySelector('[data-k="reset"]')!.addEventListener('click', () => {
      const ed = this.editing; if (!ed) return;
      ed.layout = {};
      for (const id of TOUCH_IDS) this.place(id, TOUCH_DEFAULTS[id]);
    });
    // ukuran ikut tombol terpilih
    this.editSync = () => { const ed = this.editing; if (!ed || !ed.sel) return; size.disabled = false; size.value = String(touchPos(ed.layout, ed.sel).s); };
  }

  get isEditing() { return !!this.editing; }
  /** Opasitas yang dipilih di editor (disimpan bersama tata letak). */
  get opacity() { return this.opts.opacity; }

  private editSync: () => void = () => {};
  private editSelect(id: TouchBtnId) {
    const ed = this.editing; if (!ed) return;
    ed.sel = id;
    for (const [k, b] of this.btns) b.classList.toggle('sel', k === id);
    const lbl = ed.bar.querySelector('.tedit-sel'); if (lbl) lbl.textContent = TOUCH_LABEL[id];
    this.editSync();
  }
}
