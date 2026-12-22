// Ties the pieces together: resources, screen pages, sprites, settings,
// screen transitions and input, as used by the menu shell and the game.

import { Gfx } from './gfx.js';
import { Resources, Picture } from './res.js';
import { Sys } from './sys.js';
import { UI } from './ui.js';
import { Sound } from './sound.js';
import { SCORE_SERVER, PLAYERS, TOP } from './config.js';

class DataSegment {
  constructor(bytes) { this.b = bytes; }
  word(o) { const v = this.b[o] | (this.b[o + 1] << 8); return v & 0x8000 ? v - 0x10000 : v; }
  words(o, n) { const a = []; for (let i = 0; i < n; i++) a.push(this.word(o + i * 2)); return a; }
}

function b64(s) { const bin = atob(s); const a = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i); return a; }

const SAVE_KEY = 'electranoid.dat';

// keep only the family players, with sane values
function cleanBests(b) {
  const out = {};
  if (!b || typeof b !== 'object') return out;
  for (const p of PLAYERS) {
    const e = b[p];
    if (!e) continue;
    const score = Math.max(0, Math.floor(+e.score) || 0), level = Math.floor(+e.level);
    if (score > 0) out[p] = { score, level: level >= 1 && level <= 10 ? level : 0, device: e.device === 'C' || e.device === 'M' ? e.device : '' };
  }
  return out;
}

export class App {
  static async create(canvas, base = './') {
    // ENOID.RES as shipped; some hosts only serve text, so fall back to a base64 copy
    const loadRes = async () => {
      try { const r = await fetch(base + 'data/ENOID.RES'); if (r.ok) return await r.arrayBuffer(); } catch (e) { }
      const j = await fetch(base + 'data/enoid-res.json').then(r => r.json());
      return b64(j.base64).buffer;
    };
    const [resBuf, exe, grabs] = await Promise.all([
      loadRes(),
      fetch(base + 'data/exe.json').then(r => r.json()),
      fetch(base + 'data/sprites.json').then(r => r.json()),
    ]);
    return new App(canvas, resBuf, exe, grabs);
  }

  constructor(canvas, resBuf, exe, grabs) {
    this.gfx = new Gfx();
    this.sys = new Sys(canvas, this.gfx);
    this.res = new Resources(resBuf);
    this.ds = new DataSegment(b64(exe.dataSegment));
    this.fonts = {};
    for (const [k, f] of Object.entries(exe.fonts)) this.fonts[k] = { ...f, glyphs: b64(f.glyphs) };
    this.playGrabs = Object.entries(grabs).map(([id, s]) => ({ id: +id, ...s }));
    this.spr = [];
    this.ballSpr = [];
    this.snd = new Sound(this, exe.sfxInstruments);
    this.ui = new UI(this);
    this.lastPalette = new Uint8Array(768);
    this.mouseX = 160;
    this.vsync = true;
    this.betweenLivesSpeed = 4;   // paddle drop, READY and LEVEL windows run this much faster
    this.enemies = true;
    this.helpLines = this.res.lines('HELP.TXT');
    this.loadSettings();
  }

  // ---- settings and high scores (ENOID.DAT) ------------------------------
  loadSettings() {
    // 0000:000A defaults
    this.soundSource = 1; this.sfxOn = true; this.musicOn = true; this.mouseSens = 1;
    this.names = []; this.scores = []; this.levels = []; this.devices = []; this.bests = {};
    for (let i = 0; i < TOP; i++) { this.names.push('Anonymous'); this.scores.push((10 - i) * 100); this.levels.push(0); this.devices.push(''); }
    try {
      const s = JSON.parse(localStorage.getItem(SAVE_KEY));
      if (s) Object.assign(this, s);
      if (!Array.isArray(this.levels) || this.levels.length < TOP) this.levels = Array(TOP).fill(0);
      if (!Array.isArray(this.devices) || this.devices.length < TOP) this.devices = Array(TOP).fill('');
      for (const k of ['names', 'scores', 'levels', 'devices']) this[k] = this[k].slice(0, TOP);   // saves from the top 10 days
      this.bests = cleanBests(this.bests);
    } catch (e) { /* first run */ }
    this.applySettings();
  }
  saveSettings() {
    const { soundSource, sfxOn, musicOn, mouseSens, names, scores, levels, devices, bests } = this;
    try { localStorage.setItem(SAVE_KEY, JSON.stringify({ soundSource, sfxOn, musicOn, mouseSens, names, scores, levels, devices, bests })); } catch (e) { }
  }
  // ---- name entry on phones -------------------------------------------------
  // The canvas can't raise a phone keyboard, so name entry uses a hidden text
  // field. Phones only open the keyboard from a tap, hence the hint button.
  bindTextField(field, form, hint) {
    this.textField = field; this.textHint = hint;
    form.addEventListener('submit', e => { e.preventDefault(); this.sys.keys.push(13); });
    const focus = () => { if (this.textEntry) field.focus({ preventScroll: true }); };
    hint.addEventListener('click', focus);
    this.sys.onTap = focus;
    const update = () => hint.classList.toggle('show', !!this.textEntry && document.activeElement !== field && matchMedia('(pointer: coarse)').matches);
    field.addEventListener('focus', update); field.addEventListener('blur', update);
    this.updateHint = update;
  }
  beginTextEntry(value) {
    this.textEntry = true;
    const f = this.textField; if (!f) return;
    f.value = value;
    try { f.focus({ preventScroll: true }); } catch (e) { }
    this.updateHint();
  }
  endTextEntry() {
    this.textEntry = false;
    const f = this.textField; if (!f) return;
    f.blur(); f.value = '';
    this.updateHint();
  }

  // ---- shared top 8 (worker/worker.js) ---------------------------------
  setTable(t) {
    if (!t || !Array.isArray(t.names) || !Array.isArray(t.scores) || t.names.length < TOP) return;
    this.names = t.names.slice(0, TOP).map(n => String(n).replace(/[^\x20-\x7e]/g, '').slice(0, 16) || 'Anonymous');
    this.scores = t.scores.slice(0, TOP).map(n => Math.max(0, Math.floor(+n) || 0));
    const lv = Array.isArray(t.levels) ? t.levels : [], dv = Array.isArray(t.devices) ? t.devices : [];
    this.levels = Array.from({ length: TOP }, (_, i) => { const n = Math.floor(+lv[i]); return n >= 1 && n <= 10 ? n : 0; });
    this.devices = Array.from({ length: TOP }, (_, i) => (dv[i] === 'C' || dv[i] === 'M') ? dv[i] : '');
    this.bests = cleanBests(t.bests);
    this.saveSettings();
  }
  async fetchScores() {
    if (!SCORE_SERVER) return false;
    try {
      const r = await fetch(SCORE_SERVER.replace(/\/$/, '') + '/scores', { cache: 'no-store' });
      if (!r.ok) return false;
      this.setTable(await r.json());
      return true;
    } catch (e) { return false; }
  }
  async postScore(name, score, level, device) {
    if (!SCORE_SERVER) return false;
    try {
      const r = await fetch(SCORE_SERVER.replace(/\/$/, '') + '/scores', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, score, level, device }),
      });
      if (!r.ok) return false;
      this.setTable(await r.json());
      return true;
    } catch (e) { return false; }
  }
  // 'M' for phones and tablets, 'C' for computers. iPads report themselves
  // as Macs, so a Mac with a touch screen counts as mobile.
  // record a finished game locally (the server's answer replaces this when
  // it arrives); returns the Top 8 rank or -1
  recordScore(name, score, level, device) {
    const b = this.bests[name];
    if (!b || score > b.score) this.bests[name] = { score, level, device };
    const i = this.scores.findIndex(s => score > s);
    if (i >= 0) {
      this.names.splice(i, 0, name); this.scores.splice(i, 0, score);
      this.levels.splice(i, 0, level); this.devices.splice(i, 0, device);
      this.names.length = this.scores.length = this.levels.length = this.devices.length = TOP;
    }
    this.saveSettings();
    return i;
  }
  deviceType() {
    const ua = navigator.userAgent || '';
    if (/Android|iPhone|iPad|iPod|Mobile/i.test(ua)) return 'M';
    if (/Macintosh/.test(ua) && (navigator.maxTouchPoints || 0) > 1) return 'M';
    return 'C';
  }
  // wait for a promise from game code, without freezing the screen
  *wait(promise, ms = 4000) {
    let done = false;
    promise.then(() => { done = true; }, () => { done = true; });
    const end = this.sys.clock + ms;
    while (!done && this.sys.clock < end) yield this.sys.clock + 20;
  }

  // 0000:0145
  applySettings() {
    this.sys.setSensitivity([0x1e, 0x32, 0x46][this.mouseSens]);
    this.sbSound = this.soundSource === 1;
    if (!this.musicOn && this.snd.musicPlaying()) this.snd.stopMusic();
  }

  // ---- resources --------------------------------------------------------
  openPicture(name) { return new Picture(this.res.file(name)); }
  // 0FDF:0000 decode a picture into a page; its palette goes to [9a32]
  loadSPF(name, page) {
    const p = this.openPicture(name);
    p.decodeInto(this.gfx.pages[page]);
    if (p.palette) this.lastPalette = p.palette.slice();
    if (page === 0) this.gfx.dirty = true;
    return p;
  }
  // 0973:03D9 entries 128-255 become half-bright copies of 0-127 (shadows)
  shadowPalette(pal = this.gfx.palette) {
    for (let i = 0; i < 0x180; i++) pal[0x180 + i] = pal[i] >> 1;
    this.gfx.dirty = true;
  }
  clearSprites() { this.spr.length = 0; }
  grab(id, page, x1, y1, x2, y2) {
    const g = this.gfx, save = g.active;
    g.setPage(page);
    this.spr[id] = g.getImage(x1, y1, x2, y2);
    g.setPage(save);
  }
  loadLevel() { }
  setFont(name) {
    this.gfx.font = this.fonts[name === 'small' ? 'small' : name === 'default' ? 'default' : name === 'wrapper' ? 'wrapper' : 'stop'];
  }
  // help text for button help ids (HELP.TXT, "*n" sections)
  helpText(id) {
    if (typeof id === 'string') return id;
    const L = this.helpLines;
    let i = L.indexOf('*' + id);
    if (i < 0) i = L.indexOf('*0');
    const out = [];
    for (i++; i < L.length && !L[i].startsWith('*'); i++) out.push(L[i]);
    return out.join(' ').trim();
  }

  // ---- screen transitions -------------------------------------------------
  // 0C52:1431 dissolve a page onto the screen in 7 interleaved passes
  *dissolve(page) {
    const g = this.gfx, sys = this.sys;
    const order = this.ds.words(0x10e, 7);
    for (let k = 0; k < 7; k++) {
      while (sys.timer(3) <= 0x32) yield sys.timers[3] + 0x33;
      sys.resetTimer(3);
      const s = g.pages[page], d = g.pages[0];
      for (let i = order[k]; i < 64000; i += 7) d[i] = s[i];
      g.dirty = true;
    }
  }
  // 0C52:135A / 1377 palette fades (one step per retrace)
  *fadeIn() { for (let i = 0; i <= 64; i++) { this.gfx.fade(i); yield* this.sys.retrace(); } }
  *fadeOut() {
    for (let i = 64; i >= 0; i--) { this.gfx.fade(i); yield* this.sys.retrace(); }
    const g = this.gfx; g.setPage(0); g.bg = 0; g.clearPage();
  }
  black() { this.gfx.fade(0); }   // 0C52:13F4
  // 0C52:0C02 set palette (from a 768 byte buffer)
  setPalette(p) { this.gfx.setPalette(p); }

  // 0451:005C diamond wipe of a page onto the screen
  *wipe(page) {
    const g = this.gfx, sys = this.sys;
    const off = new Int32Array(100);
    for (let r = 0; r < 100; r++) off[r] = (Math.abs(0x32 - r) - 0x32) * 2;
    const s = g.pages[page], d = g.pages[0];
    for (let step = 0; step < 0x17b; step++) {
      sys.resetTimer(0);
      let bx = 0;
      for (let r = 0; r < 100; r++) {
        const cx = off[r];
        if (cx >= 0) {
          // like the original, no upper bound: late pixels spill into the next rows
          const p = bx + cx; if (p < 65536) d[p] = s[p];
          const m = bx + 0x27f - cx; if (m >= 0) d[m] = s[m];
        }
        off[r] += 2;
        bx += 0x280;
      }
      g.dirty = true;
      while (sys.timer(0) <= 1) yield sys.timers[0] + 2;
    }
  }

  // ---- input --------------------------------------------------------------
  pollMouse() {
    this.mouseX = Math.round(this.sys.mx);
  }
  get mouseLeft() { return this.sys.btnLeft; }
  takeKey() { if (!this.sys.keyPressed()) return 0; const k = this.sys.readKey(); this.sys.flushKeys(); return k; }
  consumeRightClick() {
    if (this.rightClick || this.sys.btnRight) { this.rightClick = false; return true; }
    return false;
  }
}
