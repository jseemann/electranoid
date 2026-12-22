// Runtime that lets the original's blocking DOS control flow run in a
// browser. Game code is written as generator functions; `yield t` hands
// control back until the virtual clock reaches time t (milliseconds).
// The original programs the PIT to ~1 kHz and syncs drawing to the VGA
// retrace (70 Hz), so both are modeled here.

export const RETRACE_MS = 1000 / 70;

export class Sys {
  constructor(canvas, gfx) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.image = this.ctx.createImageData(320, 200);
    this.gfx = gfx;
    this.clock = 0;          // virtual ms
    this.timers = new Float64Array(8);
    this.seed = 0;           // Turbo Pascal RandSeed
    this.main = null;
    this.realStart = 0;
    this.lastReal = 0;
    // input state
    this.mx = 160; this.my = 100;
    this.btnLeft = false; this.btnRight = false;
    this.shift = false;
    this.keys = [];          // BIOS keyboard buffer: codes (ascii or 0x80|scan)
    this.locked = false;
    this.sensitivity = 50;
    this.mouseMoved = false;
    this.onPresent = null;
    this._bindInput();
  }

  // ---- random numbers: Turbo Pascal 7 Random() ---------------------------
  randomize() { this.seed = (Date.now() * 1193 + performance.now() * 1000) >>> 0; }
  random(n) {
    this.seed = (Math.imul(this.seed, 0x08088405) + 1) >>> 0;
    return Math.floor((this.seed * n) / 4294967296);
  }

  // ---- timers (segment 1045) ------------------------------------------
  resetTimer(n) { this.timers[n] = this.clock; }
  // the small epsilon keeps float rounding from turning an elapsed 2 ms into
  // 1.999... ms, which used to stall a wait forever (seen near clock = 16384)
  timer(n) { return Math.floor(this.clock - this.timers[n] + 1e-6) & 0x7fff; }

  // ---- waiting helpers --------------------------------------------------
  *sleep(ms) { const t = this.clock + ms; while (this.clock < t) yield t; }
  *retrace() { const t = (Math.floor(this.clock / RETRACE_MS) + 1) * RETRACE_MS; while (this.clock < t) yield t; }
  // Busy-wait loop on a timer that a held Shift key can cut short (the
  // original lets Shift speed up animations).
  *waitTimer(n, ms, shiftSkips = true) {
    while (this.timer(n) <= ms) {
      if (shiftSkips && this.shift) return;
      yield Math.min(this.timers[n] + ms + 1, this.clock + 16);
    }
  }
  // 0451:001B delay(ms) in 16 ms steps, Shift breaks it
  *delay(ms) {
    const n = ms >> 4;
    for (let i = 1; i <= n; i++) {
      if (this.shift) return;
      yield* this.sleep(16);
    }
  }
  // generic "yield once" for polling loops
  *tick() { yield this.clock + 1; }

  // ---- keyboard (BIOS buffer) ------------------------------------------
  keyPressed() { return this.keys.length > 0; }
  readKey() { return this.keys.length ? this.keys.shift() : 0; }
  flushKeys() { this.keys.length = 0; }

  // ---- mouse (int 33h) --------------------------------------------------
  setMouse(x, y) {
    if (this.locked || this.touchRelative) { this.mx = clamp(x, 0, 319); this.my = clamp(y, 0, 199); }
    else { this.mouseOffsetX = 0; }
  }
  setSensitivity(n) { this.sensitivity = n; }

  _bindInput() {
    const c = this.canvas;
    const toScreen = e => {
      const r = c.getBoundingClientRect();
      return [Math.floor((e.clientX - r.left) * 320 / r.width), Math.floor((e.clientY - r.top) * 200 / r.height)];
    };
    c.addEventListener('mousemove', e => {
      if (e.movementX || e.movementY) this.touchActive = false;
      if (this.locked) {
        const k = this.sensitivity / 50;
        this.mx = clamp(this.mx + e.movementX * k * 0.5, 0, 319);
        this.my = clamp(this.my + e.movementY * k * 0.5, 0, 199);
      } else {
        const [x, y] = toScreen(e);
        this.mx = clamp(x, 0, 319); this.my = clamp(y, 0, 199);
      }
      this.mouseMoved = true;
    });
    c.addEventListener('mousedown', e => {
      e.preventDefault();
      if (!this.locked) { const [x, y] = toScreen(e); this.mx = clamp(x, 0, 319); this.my = clamp(y, 0, 199); }
      if (e.button === 0) this.btnLeft = true;
      if (e.button === 2) this.btnRight = true;
      if (this.onUserGesture) this.onUserGesture();
    });
    window.addEventListener('mouseup', e => {
      if (e.button === 0) this.btnLeft = false;
      if (e.button === 2) this.btnRight = false;
    });
    c.addEventListener('contextmenu', e => e.preventDefault());
    // Touch. In menus a tap clicks where you touch. During play (touchRelative)
    // dragging anywhere moves the paddle by the drag distance, like the
    // original's relative mouse, and only a quick tap counts as a click, so a
    // finger resting on the screen doesn't keep launching the ball.
    const tap = { x: 0, y: 0, t: 0, lx: 0, moved: false, fingers: 0 };
    // the canvas and the finger area below it (#pad) take touches; buttons
    // and other page elements keep their normal taps
    const ours = e => e.target === c || (e.target.closest && e.target.closest('#pad'));
    const pulse = which => {
      if (which === 'right') { this.btnRight = true; setTimeout(() => { this.btnRight = false; }, 120); }
      else { this.btnLeft = true; setTimeout(() => { this.btnLeft = false; }, 120); }
    };
    document.addEventListener('touchstart', e => {
      if (!ours(e)) return;
      e.preventDefault();
      const t = e.touches[0], r = c.getBoundingClientRect();
      tap.fingers = Math.max(tap.fingers, e.touches.length);
      this.touchActive = true;
      tap.onCanvas = e.target === c;
      if (e.touches.length === 1) {
        tap.x = t.clientX; tap.y = t.clientY; tap.lx = t.clientX; tap.t = performance.now(); tap.moved = false;
        if (!this.touchRelative && tap.onCanvas) {
          const [x, y] = toScreen(t);
          this.mx = clamp(x, 0, 319); this.my = clamp(y, 0, 199);
        }
      }
      tap.scale = 320 / r.width;
      if (this.onUserGesture) this.onUserGesture();
    }, { passive: false });
    document.addEventListener('touchmove', e => {
      if (!ours(e)) return;
      e.preventDefault();
      const t = e.touches[0];
      if (Math.hypot(t.clientX - tap.x, t.clientY - tap.y) > 12) tap.moved = true;
      if (this.touchRelative) {
        this.mx = clamp(this.mx + (t.clientX - tap.lx) * tap.scale, 0, 319);
        tap.lx = t.clientX;
      } else if (tap.onCanvas) {
        const [x, y] = toScreen(t);
        this.mx = clamp(x, 0, 319); this.my = clamp(y, 0, 199);
      }
    }, { passive: false });
    document.addEventListener('touchend', e => {
      if (!ours(e)) return;
      e.preventDefault();
      if (e.touches.length) return;
      const quick = performance.now() - tap.t < 350 && !tap.moved;
      if (tap.fingers >= 2) pulse('right');
      else if (quick && (tap.onCanvas || this.touchRelative)) pulse('left');
      tap.fingers = 0;
      if (this.onTap) this.onTap();
      if (this.onUserGesture) this.onUserGesture();
    }, { passive: false });
    document.addEventListener('pointerlockchange', () => { this.locked = document.pointerLockElement === c; });
    window.addEventListener('keydown', e => {
      if (e.target && e.target.tagName === 'INPUT') return;
      if (e.key === 'Shift') this.shift = true;
      if (e.key === ' ') { this.space = true; e.preventDefault(); if (this.spaceIsFire) return; }
      const code = keyCode(e);
      if (code !== null) { this.keys.push(code); if (this.keys.length > 16) this.keys.shift(); e.preventDefault(); }
      if (this.onUserGesture) this.onUserGesture();
    });
    window.addEventListener('keyup', e => { if (e.key === 'Shift') this.shift = false; if (e.key === ' ') this.space = false; });
    window.addEventListener('blur', () => { this.shift = this.space = false; this.btnLeft = this.btnRight = false; });
  }

  // ---- main loop ----------------------------------------------------------
  run(genFn) {
    this.main = genFn();
    this.waitUntil = 0;
    // timeScale > 1 runs the virtual clock faster than real time; used to
    // hurry the sequences between lives without touching play speed
    this.timeScale = 1;
    let target = this.clock, last = performance.now(), stall = 0;
    const frame = now => {
      // don't try to catch up more than 250 ms (tab was hidden etc.)
      target += Math.min(now - last, 250) * this.timeScale;
      last = now;
      let guard = 0;
      while (this.main && this.waitUntil <= target && guard++ < 100000) {
        if (this.waitUntil > this.clock) this.clock = this.waitUntil;
        let r;
        try { r = this.main.next(); }
        catch (e) { console.error('Electranoid stopped:', e); this.main = null; break; }
        if (r.done) { this.main = null; break; }
        let t = typeof r.value === 'number' ? r.value : this.clock + 1;
        // safety net: a wait that keeps asking for a time already passed
        // would spin forever with the clock stopped, so nudge the clock on
        if (t <= this.clock) { if (++stall > 1000) { t = this.clock + 1; stall = 0; } }
        else stall = 0;
        this.waitUntil = t;
      }
      if (this.clock < target && (!this.main || this.waitUntil > target)) this.clock = Math.min(target, this.waitUntil);
      if (target - this.clock > 250 * this.timeScale) target = this.clock;
      this.present();
      if (this.main) requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }

  present() {
    const g = this.gfx;
    if (!g.dirty) return;
    g.dirty = false;
    const src = g.pages[0], pal = g.palette, out = this.image.data, f = g.fadeLevel;
    const lut = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let r = pal[i * 3], gg = pal[i * 3 + 1], b = pal[i * 3 + 2];
      if (f < 64) { r = (r * f) >> 6; gg = (gg * f) >> 6; b = (b * f) >> 6; }
      r = (r << 2) | (r >> 4); gg = (gg << 2) | (gg >> 4); b = (b << 2) | (b >> 4);
      lut[i] = 0xff000000 | (b << 16) | (gg << 8) | r;
    }
    const o32 = new Uint32Array(out.buffer);
    for (let i = 0; i < 64000; i++) o32[i] = lut[src[i]];
    this.ctx.putImageData(this.image, 0, 0);
    if (this.onPresent) this.onPresent();
  }
}

export function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

// Map browser keys to what the original reads from the BIOS buffer:
// ASCII codes, or 0x80|scancode for extended keys (segment 0C4B:000B).
function keyCode(e) {
  const ext = { ArrowUp: 0x48, ArrowDown: 0x50, ArrowLeft: 0x4b, ArrowRight: 0x4d, PageUp: 0x49, PageDown: 0x51, Home: 0x47, End: 0x4f, Delete: 0x53, Insert: 0x52, F1: 0x3b };
  if (e.key in ext) return 0x80 | ext[e.key];
  if (e.key === 'Escape') return 27;
  if (e.key === 'Enter') return 13;
  if (e.key === 'Backspace') return 8;
  if (e.key === 'Tab') return 9;
  if (e.key.length === 1 && !e.ctrlKey && !e.metaKey) {
    const c = e.key.charCodeAt(0);
    if (c >= 32 && c < 127) return c;
  }
  return null;
}
