// src/core/Touch.ts — kontrol sentuh mode HP (permintaan pengguna 2026-11-30). Lapisan DOM di atas kanvas; menghasilkan keadaan yang
// dibaca Input seperti keyboard/mouse/gamepad: sumbu gerak, delta bidik (px), tombol mouse virtual (tembak = kiri, ADS = kanan),
// aksi ditahan/ditekan (lompat, jongkok, reload, granat, ...). Pointer Events multi-sentuh (iOS 13+/Android), satu pointer = satu jari.
//  - Joystick MENGAMBANG di zona kiri (muncul di titik sentuh) atau TETAP (posisi dari template; disentuh dekat alasnya). Didorong
//    jauh ke depan = sprint; terus melewati tepi atas = KUNCI sprint (lari maju tanpa ditahan; sentuh joystick lagi untuk melepas).
//  - Geser di area lain = bidik. Tombol TEMBAK: tahan = tembak, digeser sambil ditahan = bidik (gaya FPS mobile). TEMBAK kiri opsional.
//  - ADS: ketuk = toggle (senjata api), tahan = ADS selama ditahan; saat memegang granat/pisau = tombol kanan sesaat (lempar bawah/tusuk).
//  - Ketuk ganda area bidik = senjata sebelumnya; ketuk dekat crosshair = toggle ADS (opsional). Mati: ketuk di mana saja = lompat
//    (lewati killcam / ganti rekan yang ditonton).
//  - Editor tata letak (permintaan pengguna 2026-11-30: "semua tombol bisa diganti posisinya + 3 template"): SEMUA item bisa digeser &
//    diubah ukurannya — 15 tombol, joystick (mengambang/tetap), bar slot senjata & radar (elemen HUD, dipratinjau langsung lewat
//    hooks.onPreview) — di 3 tab template; Simpan = simpan ketiga template & pakai template yang sedang dibuka.
import { XCFG } from '../config/extraConfig';
import type { Action } from './Bindings';
import { stickAxes, stickGrab, stickLock, stickSprint } from './touchMath';
import {
  HUD_BASE, TEMPLATE_COUNT, TOUCH_IDS, TOUCH_LABEL, clampCenter, clampPos, emptyTemplate, hudCenter, itemName, itemSizeRange, touchPos,
  type TouchBtnId, type TouchHudId, type TouchItemId, type TouchLayout, type TouchTemplate,
} from './touchLayout';

export interface TouchOpts {
  layout: TouchLayout; fixedStick: boolean; opacity: number; scale: number;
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

export interface TouchHooks {
  onPause(): void; onChat(): void;
  /** Kotak elemen HUD sekarang (px layar) untuk pegangan editor; null / 0×0 = belum tampil (dibuka dari menu utama). */
  hudRect?(id: TouchHudId): DOMRect | null;
  /** Pratinjau langsung posisi elemen HUD (radar, bar slot) selama mengedit. */
  onPreview?(layout: TouchLayout): void;
}

/** Hasil editor: ketiga template, template yang dipakai, kepekatan tombol. */
export interface TouchEditResult { templates: TouchTemplate[]; active: number; opacity: number }

interface Ptr { kind: 'stick' | 'look' | 'btn' | 'tap' | 'drag'; btn?: TouchItemId; x0: number; y0: number; x: number; y: number; t0: number; moved: number }

interface EditState {
  drafts: TouchTemplate[]; dirty: boolean[]; tpl: number; sel: TouchItemId | null; bar: HTMLDivElement;
  done: (r: TouchEditResult | null) => void;
}

const ACTION_OF: Partial<Record<TouchBtnId, Action>> = {
  jump: 'jump', crouch: 'crouch', reload: 'reload', nade: 'grenade', flash: 'flash', melee: 'melee', use: 'pickup', view: 'view',
  score: 'scoreboard', voice: 'voiceTeam',
};
const SYSTEM: ReadonlySet<TouchItemId> = new Set(['pause', 'chat', 'score', 'voice']);
const T = XCFG.touch;
const BIG: ReadonlySet<TouchItemId> = new Set(['fire', 'fireL', 'use', 'ads']);

const PAUSE_SVG = '<svg viewBox="0 0 20 20" width="42%" height="42%"><rect x="4" y="3" width="4" height="14" rx="1" fill="currentColor"/><rect x="12" y="3" width="4" height="14" rx="1" fill="currentColor"/></svg>';
const FIRE_SVG = '<svg viewBox="-12 -12 24 24" width="46%" height="46%"><circle r="7.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M0 -11v6M0 5v6M-11 0h6M5 0h6" stroke="currentColor" stroke-width="2"/><circle r="1.6" fill="currentColor"/></svg>';

export class TouchControls {
  readonly root = document.createElement('div');
  private readonly area = document.createElement('div');
  private readonly stickBase = document.createElement('div');
  private readonly stickKnob = document.createElement('div');
  private readonly lockPill = document.createElement('div');
  private readonly btns = new Map<TouchBtnId, HTMLDivElement>();
  /** Pegangan editor untuk item non-tombol (joystick, bar slot, radar) — hanya tampil saat mengedit. */
  private readonly handles = new Map<'stick' | TouchHudId, HTMLDivElement>();
  private readonly ptrs = new Map<number, Ptr>();
  private opts: TouchOpts;
  private view: TouchView = { alive: true, gun: true, held: 'gun', nade: true, flash: true, use: null, voice: false };
  private viewKey = '';
  /** Menerima input game (match berjalan, tidak pause). */
  active = false;
  private editing: EditState | null = null;
  moveX = 0; moveZ = 0;
  private stickPtr = -1;
  /** Jari-jari joystick (px) dari tata letak 'stick' × skala. */
  private stickR: number = T.stick.radius;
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
    this.lockPill.className = 'tlock'; this.lockPill.textContent = 'LARI TERKUNCI';
    this.area.append(this.stickBase, this.lockPill);
    for (const id of TOUCH_IDS) {
      const b = document.createElement('div');
      b.className = `tb tb-${id}`; b.dataset.id = id;
      b.innerHTML = id === 'fire' || id === 'fireL' ? FIRE_SVG : id === 'pause' ? PAUSE_SVG : `<span>${TOUCH_LABEL[id]}</span>`;
      this.btns.set(id, b); this.area.appendChild(b);
    }
    for (const id of ['stick', 'slots', 'minimap'] as const) {
      const h = document.createElement('div');
      h.className = `tb th th-${id}${id === 'stick' ? '' : ' th-hud'}`; h.dataset.id = id;
      h.innerHTML = `<span>${TOUCH_LABEL[id]}</span>`;
      this.handles.set(id, h); this.area.appendChild(h);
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

  /** Tata letak yang sedang berlaku (draf template saat mengedit). */
  private get layout(): TouchLayout { return this.editing ? this.editing.drafts[this.editing.tpl].layout : this.opts.layout; }
  private get fixedStick(): boolean { return this.editing ? this.editing.drafts[this.editing.tpl].fixedStick : this.opts.fixedStick; }

  setOptions(o: TouchOpts) {
    this.opts = o;
    this.root.style.setProperty('--t-op', String(o.opacity));
    this.placeAll();
    this.viewKey = '';
    this.applyView();
  }

  private placeAll() {
    for (const id of TOUCH_IDS) this.place(id);
    this.place('stick');
    if (this.editing) { this.hooks.onPreview?.(this.layout); this.place('slots'); this.place('minimap'); }
    this.applyStick();
  }

  /** Diameter tombol / pegangan joystick di layar (px) = ukuran tata letak × skala "Ukuran tombol". */
  private sizePx(id: TouchBtnId | 'stick', s: number) { return Math.round(s * (BIG.has(id) ? this.opts.scale : Math.min(1.2, this.opts.scale))); }

  private place(id: TouchItemId) {
    if (id === 'slots' || id === 'minimap') { this.placeHud(id); return; }
    const p = touchPos(this.layout, id), el = id === 'stick' ? this.handles.get('stick')! : this.btns.get(id)!;
    const s = this.sizePx(id, p.s);
    // pusat dijepit (CSS clamp) → seluruh tombol selalu di dalam area aman, juga template dari HP lain / setelah layar berubah
    el.style.left = clampPos(p.x, s); el.style.top = clampPos(p.y, s);
    el.style.width = s + 'px'; el.style.height = s + 'px'; el.style.fontSize = Math.max(8, Math.round(s * 0.2)) + 'px';
    if (id === 'stick') el.style.fontSize = '11px';
  }

  /** Pusat joystick TETAP (px area) — dijepit sama seperti alasnya (clampPos di applyStick). */
  private stickCenter(w: number, h: number) {
    const p = touchPos(this.layout, 'stick'), d = 2 * this.stickR;
    return { x: clampCenter(p.x, d, w), y: clampCenter(p.y, d, h) };
  }

  /** Pegangan editor bar slot / radar: ukuran = elemen HUD sungguhan (sesudah pratinjau) atau ukuran dasar × skala bila belum tampil. */
  private placeHud(id: TouchHudId) {
    const h = this.handles.get(id)!, p = this.layout[id], a = this.area.getBoundingClientRect();
    const r = this.hooks.hudRect?.(id) ?? null, seen = !!r && r.width > 1 && r.height > 1;
    const k = (p?.s ?? 100) / 100, w = seen ? r!.width : HUD_BASE[id].w * k, hh = seen ? r!.height : HUD_BASE[id].h * k;
    let cx: number, cy: number;
    if (p) { const c = hudCenter(id, p.x, p.y, k, a.width, a.height, w); cx = c.x; cy = c.y; }   // = jepit hudStyle(p, id) saat dipakai
    else if (seen) { cx = r!.left + r!.width / 2 - a.left; cy = r!.top + r!.height / 2 - a.top; }
    else if (id === 'slots') { cx = a.width / 2; cy = a.height - 34 - hh / 2; }        // posisi CSS bawaan mode HP
    else { cx = 8 + w / 2; cy = 50 + hh / 2; }
    h.style.left = cx.toFixed(1) + 'px'; h.style.top = cy.toFixed(1) + 'px';
    h.style.width = Math.round(w) + 'px'; h.style.height = Math.round(hh) + 'px';
  }

  /** Joystick: ukuran alas dari tata letak; TETAP = alas selalu tampil di posisinya. */
  private applyStick() {
    const p = touchPos(this.layout, 'stick'), R = Math.max(20, Math.round((p.s * Math.min(1.2, this.opts.scale)) / 2));
    this.stickR = R;
    const b = this.stickBase.style, kn = this.stickKnob.style, knob = Math.round(R * 0.86);
    b.width = 2 * R + 'px'; b.height = 2 * R + 'px'; b.margin = `${-R}px 0 0 ${-R}px`;
    kn.width = knob + 'px'; kn.height = knob + 'px';
    const fixed = this.fixedStick && !this.editing;
    this.stickBase.classList.toggle('fixed', fixed);
    if (fixed && this.stickPtr < 0) {
      b.left = clampPos(p.x, 2 * R); b.top = clampPos(p.y, 2 * R);
      kn.transform = 'translate(-50%, -50%)';
    }
    this.handles.get('stick')!.classList.toggle('float', !this.fixedStick);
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
    this.stickKnob.style.transform = 'translate(-50%, -50%)';
    for (const b of this.btns.values()) b.classList.remove('down');
    this.applyStick();
  }

  // ── pointer
  private pos(e: PointerEvent) { const r = this.area.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top, w: r.width, h: r.height }; }

  /** Sentuhan memegang joystick? Tetap: dekat alasnya; mengambang: di zona kiri. */
  private stickHit(x: number, y: number, w: number, h: number): boolean {
    if (this.fixedStick) {
      const c = this.stickCenter(w, h);
      return stickGrab(x - c.x, y - c.y, this.stickR, T.stick.fixedGrab);
    }
    return x < w * T.stick.zone && y > h * T.stick.top;
  }

  private down(e: PointerEvent) {
    if (!this.active && !this.editing) return;
    e.preventDefault();
    const { x, y, w, h } = this.pos(e);
    const el = (e.target as HTMLElement).closest('.tb') as HTMLElement | null;
    const id = (el?.dataset.id ?? null) as TouchItemId | null;
    try { this.area.setPointerCapture(e.pointerId); } catch { /* jari sudah lepas */ }
    const p: Ptr = { kind: 'look', x0: x, y0: y, x, y, t0: performance.now(), moved: 0 };
    if (this.editing) {
      if (!id) return;
      p.kind = 'drag'; p.btn = id; this.editSelect(id);
      this.ptrs.set(e.pointerId, p);
      return;
    }
    if (!this.view.alive && !(id && SYSTEM.has(id))) { p.kind = 'tap'; this.ptrs.set(e.pointerId, p); return; }
    if (id && this.btns.has(id as TouchBtnId)) {
      p.kind = 'btn'; p.btn = id;
      this.btnDown(id as TouchBtnId);
      this.btns.get(id as TouchBtnId)!.classList.add('down');
    } else if (this.stickPtr < 0 && this.stickHit(x, y, w, h)) {
      p.kind = 'stick';
      this.stickPtr = e.pointerId;
      if (this.sprintLocked) { this.sprintLocked = false; this.lockPill.classList.remove('on'); }
      if (this.fixedStick) { const c = this.stickCenter(w, h); p.x0 = c.x; p.y0 = c.y; }
      else { this.stickBase.style.left = x + 'px'; this.stickBase.style.top = y + 'px'; }
      this.stickKnob.style.transform = 'translate(-50%, -50%)';
      this.stickBase.classList.add('on');
      this.setStick(x - p.x0, y - p.y0);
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
    if (p.kind === 'drag' && this.editing && p.btn) { this.editDrag(p.btn, x / w, y / h); return; }
    if (!this.active) return;
    if (p.kind === 'stick') { this.setStick(x - p.x0, y - p.y0); return; }
    // area bidik & tombol TEMBAK yang digeser = bidik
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
      this.stickKnob.style.transform = 'translate(-50%, -50%)';
      if (this.sprintLocked) { this.moveX = 0; this.moveZ = 1; this.held.add('sprint'); this.lockPill.classList.add('on'); }
      else { this.moveX = 0; this.moveZ = 0; this.held.delete('sprint'); }
      return;
    }
    if (p.kind === 'btn' && p.btn) { this.btnUp(p.btn as TouchBtnId, quick); this.btns.get(p.btn as TouchBtnId)!.classList.remove('down'); return; }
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
    const S = T.stick, r = this.stickR;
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

  // ── editor tata letak + 3 template
  /**
   * Mode edit: semua item tampil & bisa digeser (tombol, joystick, bar slot senjata, radar). Bilah: tab Template 1–3 (• = berubah),
   * joystick mengambang/tetap, pindah bilah atas/bawah, ukuran item terpilih, kepekatan, reset template ini, batal, simpan.
   * Simpan = ketiga template disimpan & template yang sedang dibuka dipakai.
   */
  editLayout(templates: readonly TouchTemplate[], active: number, done: (r: TouchEditResult | null) => void) {
    this.reset();
    const drafts: TouchTemplate[] = [];
    for (let i = 0; i < TEMPLATE_COUNT; i++) {
      const t = templates[i] ?? emptyTemplate();
      drafts.push({ layout: JSON.parse(JSON.stringify(t.layout)) as TouchLayout, fixedStick: t.fixedStick });
    }
    const bar = document.createElement('div');
    bar.className = 'tedit';
    bar.innerHTML = `<div class="te-row">${drafts.map((_, i) => `<button data-t="${i}"></button>`).join('')}
        <button data-k="stick" class="te-stick"></button><button data-k="flip" title="Pindahkan bilah ini ke atas/bawah">⇅</button></div>
      <div class="te-row"><span class="tedit-sel">Ketuk & geser item</span>
        <label>Ukuran <input type="range" data-k="size" min="24" max="160" step="2"></label>
        <label>Kepekatan <input type="range" data-k="op" min="0.2" max="1" step="0.05" value="${this.opts.opacity}"></label>
        <button data-k="reset">Reset</button><button data-k="cancel">Batal</button><button class="primary" data-k="ok">Simpan</button></div>`;
    this.root.appendChild(bar);
    this.editing = { drafts, dirty: drafts.map(() => false), tpl: Math.max(0, Math.min(TEMPLATE_COUNT - 1, active | 0)), sel: null, bar, done };
    this.root.classList.add('editing');
    this.setVisible(true);
    this.viewKey = ''; this.applyView();
    this.placeAll();
    this.editBar();
    const q = <E extends HTMLElement>(sel: string) => bar.querySelector<E>(sel)!;
    const size = q<HTMLInputElement>('[data-k="size"]'), op = q<HTMLInputElement>('[data-k="op"]');
    size.disabled = true;
    size.addEventListener('input', () => {
      const ed = this.editing; if (!ed || !ed.sel) return;
      const L = ed.drafts[ed.tpl].layout, id = ed.sel, cur = this.posOf(id);
      L[id] = { ...cur, s: Number(size.value) };
      this.touched(id);
    });
    op.addEventListener('input', () => { this.opts = { ...this.opts, opacity: Number(op.value) }; this.root.style.setProperty('--t-op', op.value); });
    bar.querySelectorAll<HTMLButtonElement>('[data-t]').forEach(b => b.addEventListener('click', () => {
      const ed = this.editing; if (!ed) return;
      ed.tpl = Number(b.dataset.t); ed.sel = null;
      for (const el of this.items()) el.classList.remove('sel');
      size.disabled = true;
      q('.tedit-sel').textContent = 'Ketuk & geser item';
      this.placeAll(); this.editBar();
    }));
    q('[data-k="stick"]').addEventListener('click', () => {
      const ed = this.editing; if (!ed) return;
      const t = ed.drafts[ed.tpl];
      t.fixedStick = !t.fixedStick; ed.dirty[ed.tpl] = true;
      this.applyStick(); this.editBar();
    });
    q('[data-k="flip"]').addEventListener('click', () => bar.classList.toggle('bottom'));
    q('[data-k="reset"]').addEventListener('click', () => {
      const ed = this.editing; if (!ed) return;
      ed.drafts[ed.tpl] = emptyTemplate(); ed.dirty[ed.tpl] = true;
      this.placeAll(); this.editBar(); this.editSync();
    });
    const finish = (ok: boolean) => {
      const ed = this.editing; if (!ed) return;
      this.editing = null; bar.remove(); this.root.classList.remove('editing');
      for (const el of this.items()) el.classList.remove('sel');
      ed.done(ok ? { templates: ed.drafts, active: ed.tpl, opacity: this.opts.opacity } : null);
      this.setVisible(this.active);
    };
    q('[data-k="ok"]').addEventListener('click', () => finish(true));
    q('[data-k="cancel"]').addEventListener('click', () => finish(false));
    // slider ukuran ikut item terpilih (rentang per jenis item)
    this.editSync = () => {
      const ed = this.editing; if (!ed || !ed.sel) return;
      const [lo, hi] = itemSizeRange(ed.sel);
      size.min = String(lo); size.max = String(hi); size.step = ed.sel === 'slots' || ed.sel === 'minimap' ? '5' : '2';
      size.disabled = false; size.value = String(this.posOf(ed.sel).s);
    };
  }

  get isEditing() { return !!this.editing; }
  /** Opasitas yang dipilih di editor (disimpan bersama tata letak). */
  get opacity() { return this.opts.opacity; }

  private items(): HTMLDivElement[] { return [...this.btns.values(), ...this.handles.values()]; }
  private itemEl(id: TouchItemId): HTMLDivElement { return (this.btns.get(id as TouchBtnId) ?? this.handles.get(id as 'stick' | TouchHudId))!; }

  /** Posisi & ukuran item di draf (HUD tanpa entri = posisi pegangannya sekarang, skala 100%). */
  private posOf(id: TouchItemId): { x: number; y: number; s: number } {
    if (id !== 'slots' && id !== 'minimap') return touchPos(this.layout, id);
    const p = this.layout[id];
    if (p) return p;
    const a = this.area.getBoundingClientRect(), h = this.handles.get(id)!;
    return { x: parseFloat(h.style.left) / Math.max(1, a.width), y: parseFloat(h.style.top) / Math.max(1, a.height), s: 100 };
  }

  /** Digeser di editor: pusat mengikuti jari tetapi dijepit agar SELURUH item (ukurannya di layar ini) tetap di dalam area aman
   *  (dulu hanya pusat 0.01–0.99 → setengah tombol bisa keluar layar). */
  private editDrag(id: TouchItemId, fx: number, fy: number) {
    const ed = this.editing; if (!ed) return;
    const cur = this.posOf(id), a = this.area.getBoundingClientRect(), W = Math.max(1, a.width), H = Math.max(1, a.height);
    let x: number, y: number;
    if (id === 'slots' || id === 'minimap') {
      // radar & bar slot: lebar terukur pegangannya (bar slot melebar mengikuti nama senjata), tinggi + nama area radar dari HUD_BASE
      const c = hudCenter(id, fx, fy, cur.s / 100, W, H, parseFloat(this.handles.get(id)!.style.width) || undefined);
      x = c.x / W; y = c.y / H;
    } else {
      const s = id === 'stick' ? 2 * Math.max(20, Math.round(this.sizePx('stick', cur.s) / 2)) : this.sizePx(id, cur.s);
      x = clampCenter(fx, s, W) / W; y = clampCenter(fy, s, H) / H;
    }
    ed.drafts[ed.tpl].layout[id] = { x: Math.min(1, Math.max(0, x)), y: Math.min(1, Math.max(0, y)), s: cur.s };
    this.touched(id);
  }

  /** Item di draf berubah: tandai template, gambar ulang item (HUD: pratinjau elemen sungguhan dulu, lalu ukur). */
  private touched(id: TouchItemId) {
    const ed = this.editing; if (!ed) return;
    if (!ed.dirty[ed.tpl]) { ed.dirty[ed.tpl] = true; this.editBar(); }
    if (id === 'slots' || id === 'minimap') this.hooks.onPreview?.(this.layout);
    this.place(id);
    if (id === 'stick') this.applyStick();
  }

  /** Teks tab template & tombol joystick. */
  private editBar() {
    const ed = this.editing; if (!ed) return;
    ed.bar.querySelectorAll<HTMLButtonElement>('[data-t]').forEach(b => {
      const i = Number(b.dataset.t);
      b.textContent = `Template ${i + 1}${ed.dirty[i] ? ' •' : ''}`;
      b.classList.toggle('on', i === ed.tpl);
    });
    const st = ed.bar.querySelector('[data-k="stick"]');
    if (st) st.textContent = ed.drafts[ed.tpl].fixedStick ? 'Joystick: Tetap' : 'Joystick: Mengambang';
    const sh = this.handles.get('stick')!.firstElementChild as HTMLElement;
    sh.textContent = ed.drafts[ed.tpl].fixedStick ? 'JOYSTICK' : 'JOYSTICK (mengambang)';
  }

  private editSync: () => void = () => {};
  private editSelect(id: TouchItemId) {
    const ed = this.editing; if (!ed) return;
    ed.sel = id;
    for (const el of this.items()) el.classList.toggle('sel', el === this.itemEl(id));
    const lbl = ed.bar.querySelector('.tedit-sel'); if (lbl) lbl.textContent = itemName(id);
    this.editSync();
  }
}
