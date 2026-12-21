// Indexed-color graphics engine modeled on the original's VGA mode 13h
// library (segment 0C52 of ENOID.EXE). Everything draws into 320x200
// byte "pages"; page 0 is the visible screen. Palette effects (shadows,
// fades, grayscale) work on palette indices exactly like the original.

export const W = 320, H = 200, SIZE = W * H;

export class Sprite {
  constructor(w, h, data) { this.w = w; this.h = h; this.data = data || new Uint8Array(w * h); }
}

export class Gfx {
  constructor() {
    this.pages = [];
    for (let i = 0; i < 8; i++) this.pages.push(new Uint8Array(65536)); // decoder may overrun 64000
    this.slots = new Map();      // XMS/EMS page storage (segment 1006)
    this.active = 0;             // [21c4]
    this.fg = 0x0f;              // [27d8] draw color
    this.bg = 0;                 // [27d9] transparent / clear color
    this.shadowMin = 0x70;       // [28fa]
    this.resetClip();
    this.palette = new Uint8Array(768);   // [21d8] 6-bit VGA palette
    this.fadeLevel = 64;                  // last value given to fade()
    this.font = null;
    this.textGradient = false;   // [27e8]
    this.gradient = new Uint8Array(32); // [28ba..]
    this.textOutline = false;    // [27e6]
    this.textShadow = false;     // [27e7]
    this.grayMap = new Uint8Array(256);   // [308e]
    this.dirty = true;
  }

  // --- pages -----------------------------------------------------------
  setPage(n) { this.active = n & 7; }
  get buf() { return this.pages[this.active]; }
  clearPage() { this.buf.fill(this.bg, 0, SIZE); if (this.active === 0) this.dirty = true; }
  copyPage(src, dst) { this.pages[dst].set(this.pages[src]); if (dst === 0) this.dirty = true; }
  store(page, slot) { this.slots.set(slot, this.pages[page].slice()); }
  restore(slot, page) {
    const s = this.slots.get(slot);
    if (s) this.pages[page].set(s);
    if (page === 0) this.dirty = true;
  }

  resetClip() {
    this.ox = 0; this.oy = 0;              // [27e2],[27e4]
    this.cx1 = 0; this.cy1 = 0; this.cx2 = 319; this.cy2 = 199;
  }
  setClip(x1, y1, x2, y2) {
    if (x1 > x2) [x1, x2] = [x2, x1];
    if (y1 > y2) [y1, y2] = [y2, y1];
    this.cx1 = x1; this.cy1 = y1; this.cx2 = x2; this.cy2 = y2;
  }

  _clip(x1, y1, x2, y2) {
    x1 += this.ox; y1 += this.oy; x2 += this.ox; y2 += this.oy;
    if (x1 > x2) [x1, x2] = [x2, x1];
    if (y1 > y2) [y1, y2] = [y2, y1];
    if (x1 < this.cx1) x1 = this.cx1;
    if (y1 < this.cy1) y1 = this.cy1;
    if (x2 > this.cx2) x2 = this.cx2;
    if (y2 > this.cy2) y2 = this.cy2;
    if (x1 > x2 || y1 > y2) return null;
    return [x1, y1, x2, y2];
  }
  _touch(page) { if (page === 0) this.dirty = true; }

  // 0x701 putpixel with fg
  pset(x, y) {
    x += this.ox; y += this.oy;
    if (x < this.cx1 || y < this.cy1 || x > this.cx2 || y > this.cy2) return;
    this.buf[y * W + x] = this.fg; this._touch(this.active);
  }
  // 0x7ee filled rectangle with fg on the active page
  fillRect(x1, y1, x2, y2, color = this.fg) {
    const r = this._clip(x1, y1, x2, y2); if (!r) return;
    const b = this.buf;
    for (let y = r[1]; y <= r[3]; y++) b.fill(color, y * W + r[0], y * W + r[2] + 1);
    this._touch(this.active);
  }
  hline(x1, y, x2, color = this.fg) { this.fillRect(x1, y, x2, y, color); }
  vline(x, y1, y2, color = this.fg) { this.fillRect(x, y1, x, y2, color); }
  // 0x7d1 rectangle outline
  rect(x1, y1, x2, y2, color = this.fg) {
    this.hline(x1, y1, x2, color); this.hline(x1, y2, x2, color);
    this.vline(x1, y1, y2, color); this.vline(x2, y1, y2, color);
  }
  // 0x999 darken rectangle (index | 0x80)
  shadowRect(x1, y1, x2, y2) {
    const r = this._clip(x1, y1, x2, y2); if (!r) return;
    const b = this.buf;
    for (let y = r[1]; y <= r[3]; y++) for (let i = y * W + r[0], e = y * W + r[2]; i <= e; i++) b[i] |= 0x80;
    this._touch(this.active);
  }
  // 0xa0a undo darkening
  unshadowRect(x1, y1, x2, y2) {
    const r = this._clip(x1, y1, x2, y2); if (!r) return;
    const b = this.buf;
    for (let y = r[1]; y <= r[3]; y++) for (let i = y * W + r[0], e = y * W + r[2]; i <= e; i++) b[i] &= 0x7f;
    this._touch(this.active);
  }
  // 0x927 copy the same rectangle from one page to another
  copyRect(x1, y1, x2, y2, src, dst) {
    const r = this._clip(x1, y1, x2, y2); if (!r) return;
    const s = this.pages[src & 7], d = this.pages[dst & 7];
    for (let y = r[1]; y <= r[3]; y++) d.set(s.subarray(y * W + r[0], y * W + r[2] + 1), y * W + r[0]);
    this._touch(dst & 7);
  }
  // 0xa7b word-aligned variant (copies whole 2-pixel words)
  copyRectW(x1, y1, x2, y2, src, dst) {
    // no origin offset in this routine
    if (x1 > x2) [x1, x2] = [x2, x1];
    if (y1 > y2) [y1, y2] = [y2, y1];
    if (x1 < this.cx1) x1 = this.cx1;
    if (y1 < this.cy1) y1 = this.cy1;
    if (x2 > this.cx2) x2 = this.cx2;
    if (y2 > this.cy2) y2 = this.cy2;
    if (x1 > x2 || y1 > y2) return;
    x1 &= ~1; x2 &= ~1;
    const s = this.pages[src & 7], d = this.pages[dst & 7];
    const n = (x2 - x1) + 2;
    for (let y = y1; y <= y2; y++) {
      const o = y * W + x1; d.set(s.subarray(o, Math.min(o + n, SIZE)), o);
    }
    this._touch(dst & 7);
  }
  // 0x486 / 0x5c0: copy src rect to (dx,dy) on another page
  blit(src, sx1, sy1, sx2, sy2, dst, dx, dy, transparent = false) {
    let r = this._clip(sx1, sy1, sx2, sy2); if (!r) return;
    let [ax, ay, bx, by] = r;
    let w = bx - ax + 1, h = by - ay + 1;
    dx += this.ox; dy += this.oy;
    if (dx < this.cx1) { const k = this.cx1 - dx; ax += k; dx += k; w -= k; }
    if (dy < this.cy1) { const k = this.cy1 - dy; ay += k; dy += k; h -= k; }
    if (dx + w - 1 > this.cx2) w -= dx + w - 1 - this.cx2;
    if (dy + h - 1 > this.cy2) h -= dy + h - 1 - this.cy2;
    if (w <= 0 || h <= 0) return;
    const s = this.pages[src & 7], d = this.pages[dst & 7];
    for (let y = 0; y < h; y++) {
      const so = (ay + y) * W + ax, dof = (dy + y) * W + dx;
      if (!transparent) d.set(s.subarray(so, so + w), dof);
      else for (let x = 0; x < w; x++) { const c = s[so + x]; if (c !== this.bg) d[dof + x] = c; }
    }
    this._touch(dst & 7);
  }
  // 0xd23 get image from active page
  getImage(x1, y1, x2, y2) {
    if (x1 > x2) [x1, x2] = [x2, x1];
    if (y1 > y2) [y1, y2] = [y2, y1];
    x1 += this.ox; y1 += this.oy; x2 += this.ox; y2 += this.oy;
    const w = x2 - x1 + 1, h = y2 - y1 + 1;
    const sp = new Sprite(w, h);
    const b = this.buf;
    for (let y = 0; y < h; y++) {
      const yy = y1 + y;
      for (let x = 0; x < w; x++) {
        const xx = x1 + x;
        sp.data[y * w + x] = (xx >= this.cx1 && xx <= this.cx2 && yy >= this.cy1 && yy <= this.cy2) ? b[yy * W + xx] : this.bg;
      }
    }
    return sp;
  }
  // 0xea5 draw sprite, modes 0..7 (see segment 0C52:0EAC..1041)
  draw(x, y, sp, mode = 1) {
    if (!sp) return;
    x += this.ox; y += this.oy;
    let w = sp.w, h = sp.h, sx = 0, sy = 0;
    if (x > this.cx2 || y > this.cy2 || x + w < this.cx1 || y + h < this.cy1) return;
    if (x < this.cx1) { sx = this.cx1 - x; }
    if (y < this.cy1) { sy = this.cy1 - y; }
    let ex = Math.min(w, this.cx2 - x + 1), ey = Math.min(h, this.cy2 - y + 1);
    if (ex <= sx || ey <= sy) return;
    const b = this.buf, s = sp.data, t = this.bg, fg = this.fg, sm = this.shadowMin;
    for (let j = sy; j < ey; j++) {
      let di = (y + j) * W + x + sx, si = j * w + sx;
      for (let i = sx; i < ex; i++, di++, si++) {
        const c = s[si];
        switch (mode) {
          case 0: b[di] = c; break;
          case 1: if (c !== t) b[di] = c; break;
          case 2: if (c !== t) b[di] = fg; break;
          case 3: if (c !== t) b[di] |= 0x80; break;
          case 4: if (c !== t && b[di] >= sm) b[di] |= 0x80; break;
          case 5: if (c !== t) { const d = b[di] & 0x7f; if (d >= sm && d < sm + 0x10) b[di] = c; } break;
          case 6: if (c < 0xfe) b[di] = c; else if (c === 0xfe && b[di] >= sm) b[di] |= 0x80; break;
          case 7: if (c < 0xfe) b[di] = fg; break;
        }
      }
    }
    this._touch(this.active);
  }

  // --- text (fonts embedded in ENOID.EXE) ---------------------------------
  // 0x410: gradient colors for text rows
  setGradient(base, step) {
    const g = this.gradient; let a = base & 0xff;
    g[4] = a; a = (a + step) & 0xff; g[3] = g[5] = a; a = (a + step) & 0xff; g[2] = g[6] = a;
    a = (a + step) & 0xff; g[1] = g[7] = a; a = (a + step) & 0xff; g[0] = g[8] = a;
    a = (a + step) & 0xff; g[9] = g[10] = a;
    this.textGradient = true;
  }
  textWidth(str) {
    const f = this.font; let n = 0;
    for (let i = 0; i < str.length; i++) n += f.widths[str.charCodeAt(i) & 0x7f] + 1;
    return n ? n - 1 : 0;
  }
  _glyph(code, x, y, colorFn) {
    const f = this.font, bpr = f.bytesPerRow, h = f.height;
    const base = (code & 0x7f) * bpr * h;
    for (let r = 0; r < h; r++) {
      const color = colorFn(r);
      for (let bi = 0; bi < bpr; bi++) {
        const byte = f.glyphs[base + r * bpr + bi];
        if (!byte) continue;
        for (let bit = 0; bit < 8; bit++) if (byte & (0x80 >> bit)) {
          const save = this.fg; this.fg = color; this.pset(x + bi * 8 + bit, y + r); this.fg = save;
        }
      }
    }
    return f.widths[code & 0x7f] + 1;
  }
  // 0xb06 draw text at x,y
  text(x, y, str) {
    const grad = this.textGradient ? this.gradient.slice() : null;
    const fg = this.fg;
    const colorFn = r => grad ? grad[r] : fg;
    for (let i = 0; i < str.length; i++) {
      const c = str.charCodeAt(i);
      if (this.textShadow) {
        const save = this.fg; this.fg = this.bg;
        this._glyph(c, x + 1, y + 1, () => this.bg); this.fg = save;
      }
      x += this._glyph(c, x, y, colorFn);
    }
    return x;
  }
  textCentered(x, y, str) { return this.text(x - (this.textWidth(str) >> 1), y, str); }
  textRight(x, y, str) { return this.text(x - this.textWidth(str), y, str); }

  // --- palette ---------------------------------------------------------------
  setPalette(pal) { this.palette.set(pal.subarray ? pal.subarray(0, 768) : pal); this.fadeLevel = 64; this.dirty = true; }
  fade(level) { this.fadeLevel = level; this.dirty = true; }
  // 0x146d: build grayscale map into palette range base..base+7
  buildGrayMap(base) {
    const p = this.palette;
    for (let i = 0; i < 256; i++) {
      let avg = Math.floor(((p[i * 3] + p[i * 3 + 1] + p[i * 3 + 2]) & 0xff) / 3) >> 3;
      this.grayMap[i] = ((7 - avg) + base) & 0xff;
    }
  }
  // 0x14d8: remap a rectangle through the gray map
  grayRect(x1, y1, x2, y2) {
    if (x1 < this.cx1) x1 = this.cx1; if (y1 < this.cy1) y1 = this.cy1;
    if (x2 > this.cx2) x2 = this.cx2; if (y2 > this.cy2) y2 = this.cy2;
    if (x1 > x2 || y1 > y2) return;
    const b = this.buf, m = this.grayMap;
    for (let y = y1; y <= y2; y++) for (let i = y * W + x1, e = y * W + x2; i <= e; i++) b[i] = m[b[i]];
    this._touch(this.active);
  }
}
