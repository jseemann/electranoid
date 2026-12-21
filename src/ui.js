// Port of the button/dialog library in segment 0973 of ENOID.EXE:
// text buttons framed with ICONS.SPF pieces, radio buttons, keyboard
// hotkeys, mouse cursor, right-click help popups and the palette cycling
// that animates the button borders.

export class UI {
  constructor(app) {
    this.app = app; this.g = app.gfx; this.sys = app.sys;
    this.buttons = [];
    for (let i = 0; i < 16; i++) this.buttons.push(null);
    this.cursorShown = false;   // [156e]
    this.cursorId = 0;          // [155e]
    this.idle = null;           // [15ea] idle callback (generator-free)
    this.helpShown = -1;        // [16ee]
    this.hotColor = 0x70; this.hotStep = 1;  // [15e6],[15e8]
  }

  // 0973:00D8 cut cursors and button frames out of ICONS.SPF (page 2)
  init() {
    const g = this.g, app = this.app;
    g.setPage(2);
    const grab = (x1, y1, x2, y2) => g.getImage(x1, y1, x2, y2);
    this.cursors = [
      { s: grab(0x33, 2, 0x3c, 0xd), hx: 1, hy: 1 },
      { s: grab(0x3e, 2, 0x48, 0xe), hx: 5, hy: 6 },
      { s: grab(0x4a, 2, 0x54, 0xc), hx: 5, hy: 5 },
    ];
    // frames[size][variant][style]
    this.frames = [[], [], []];
    for (let size = 0; size < 3; size++) for (let k = 0; k < 4; k++) this.frames[size].push([null, null]);
    for (let s = 0; s <= 1; s++) {
      let y = 0x62 - s * 0x50;
      for (let k = 0; k <= 1; k++) this.frames[0][k][s] = grab(k * 0x1f + 2, y, k * 0x1f + 0x1f, y + 0x18);
      this.frames[0][2][s] = this.frames[0][0][s];
      this.frames[0][3][s] = this.frames[0][1][s];
      y += 0x1a;
      for (let k = 0; k <= 3; k++) this.frames[1][k][s] = grab(k * 0x47 + 2, y, k * 0x47 + 0x47, y + 0x18);
      y += 0x1a;
      const big = grab(2, y, 0x6f, y + 0x18);
      for (let k = 0; k <= 3; k++) this.frames[2][k][s] = big;
    }
    this.radio = [grab(0xc0, 2, 0xd0, 0x12), grab(0xd4, 2, 0xe4, 0x12)];
    this.bigButton = [grab(0x56, 0x16, 0x9b, 0x28), grab(0x9e, 0x16, 0xe3, 0x28)];
  }

  clearButtons() { for (let i = 0; i < 16; i++) this.buttons[i] = null; }   // 04EE
  setHotkeys(id, keys) { this.buttons[id].hot = keys.toUpperCase(); }

  // 0973:0504 text button
  addButton(id, x, y, size, label, hot, enabled, help) {
    this.app.setFont('stop');
    const w = size * 0x28 + 0x13;
    const plain = label.replace(/~/g, '');
    this.buttons[id] = {
      type: 1, x1: x, y1: y, x2: x + w, y2: y + 0xe, size, label: label.slice(0, 0x18),
      tx: (w - this.g.textWidth(plain) + 1) >> 1, ty: 3, hot: hot.slice(0, 4).toUpperCase(),
      enabled: enabled ? 1 : 0, pressed: 0, help, group: 0,
    };
  }
  // 0973:0624 radio button
  addRadio(id, x, y, label, enabled, help) {
    this.app.setFont('stop');
    const plain = label.replace(/~/g, '');
    this.buttons[id] = {
      type: 2, x1: x, y1: y, x2: x + 0x10, y2: y + 0x10, label: label.slice(0, 0x18), tx: 0x14, ty: 4,
      textEnd: x + 0xf + this.g.textWidth(plain) + 1, hot: '', enabled: enabled ? 1 : 0, pressed: 0, help, group: 0,
    };
  }
  // 0973:0703 big rounded button (pause window)
  addSmallButton(id, x, y, label, help) {
    this.app.setFont('stop');
    const plain = label.replace(/~/g, '');
    this.buttons[id] = {
      type: 3, x1: x, y1: y, x2: x + 0x45, y2: y + 0x12, label: label.slice(0, 0x18),
      tx: (0x45 - this.g.textWidth(plain)) >> 1, ty: 5, hot: '', enabled: 1, pressed: 0, help, group: 0,
    };
  }

  // 0973:07D5 text with a highlighted hotkey letter after '~'
  hotText(x, y, s) {
    const g = this.g;
    for (let i = 0; i < s.length; i++) {
      if (s[i] === '~') {
        g.setGradient(this.hotColor, this.hotStep);
        i++;
        x = g.text(x, y, s[i]);
        g.setGradient(0x10, 2);
      } else x = g.text(x, y, s[i]);
    }
  }

  // 0973:125B bevel box
  bevel(x1, y1, x2, y2, c1, c2, c3, fill) {
    const g = this.g;
    g.hline(x1, y1, x2 - 1, c1); g.vline(x1, y1, y2 - 1, c1);
    g.hline(x1 + 1, y2, x2, c3); g.vline(x2, y1 + 1, y2, c3);
    g.fg = c2; g.pset(x1, y2); g.pset(x2, y1);
    if (fill) g.fillRect(x1 + 1, y1 + 1, x2 - 1, y2 - 1, c2);
  }

  // 0973:08B9 draw a button onto page 1
  drawButton(id) {
    const b = this.buttons[id], g = this.g;
    if (!b) return;
    g.setPage(1);
    g.bg = 0xff;
    g.textGradient = false;
    if (b.type === 1) {
      const fr = this.frames[b.size][id & 3][b.enabled];
      g.draw(b.x1 - 2, b.y1 - 2, fr, 4);
      g.draw(b.x1 - 5, b.y1 - 5, fr, 1);
      this.app.setFont('stop');
      const plain = b.label.replace(/~/g, '');
      if (b.enabled) {
        if (b.pressed) this.bevel(b.x1, b.y1, b.x2, b.y2, 5, 6, 7, 0);
        else this.bevel(b.x1, b.y1, b.x2, b.y2, 7, 6, 5, 0);
        g.fg = 0;
        g.text(b.x1 + b.tx + b.pressed + 1, b.y1 + b.ty + b.pressed + 1, plain);
        g.setGradient(0x10, 2);
        this.hotText(b.x1 + b.tx, b.y1 + b.ty, b.label);
      } else {
        g.fg = 0;
        g.text(b.x1 + b.tx + b.pressed + 1, b.y1 + b.ty + b.pressed + 1, plain);
        g.setGradient(0x14, 2);
        g.text(b.x1 + b.tx, b.y1 + b.ty, plain);
      }
      g.textGradient = false;
    } else if (b.type === 2) {
      g.copyRect(b.x1, b.y1, b.x2, b.y2, 2, 1);
      const s = this.radio[b.pressed];
      g.draw(b.x1 + 3, b.y1 + 3, s, 4);
      g.draw(b.x1, b.y1, s, 1);
      this.app.setFont('stop');
      g.fg = 0;
      g.text(b.x1 + b.tx + 3, b.y1 + b.ty + 3, b.label.replace(/~/g, ''));
      g.setGradient(0x10, 2);
      this.hotText(b.x1 + b.tx, b.y1 + b.ty, b.label);
      g.textGradient = false;
      g.copyRect(b.x1, b.y1, b.x2, b.y2, 1, 2);
    } else if (b.type === 3) {
      const sc = this.hotColor, ss = this.hotStep;
      this.hotColor = 0x20; this.hotStep = 1;
      g.draw(b.x1, b.y1, this.bigButton[b.pressed], 1);
      this.app.setFont('stop');
      g.fg = 0;
      g.text(b.x1 + b.tx + 1 + b.pressed, b.y1 + b.ty + 1 + b.pressed, b.label.replace(/~/g, ''));
      g.setGradient(0x10, 2);
      this.hotText(b.x1 + b.tx, b.y1 + b.ty, b.label);
      g.textGradient = false;
      this.hotColor = sc; this.hotStep = ss;
    }
  }
  drawButtons() { for (let i = 0; i < 16; i++) this.drawButton(i); }        // 0CAB
  // 0973:0CC8 copy a button from page 1 to the screen
  showButton(id) {
    const b = this.buttons[id]; if (!b) return;
    let x2 = b.x2;
    if (b.type === 2) x2 += b.textEnd - b.x1;
    this.g.copyRect(b.x1, b.y1, x2, b.y2, 1, 0);
  }

  // ---- mouse cursor -------------------------------------------------------
  // 0973:0D03 draw cursor straight onto the screen
  showCursor() {
    if (this.cursorShown) return;
    const g = this.g, sys = this.sys;
    this.cursorShown = true;
    g.bg = 0xff;
    const c = this.cursors[this.cursorId];
    this.curId = this.cursorId;
    this.cx = sys.mx; this.cy = sys.my;
    this.rx1 = sys.mx - c.hx; this.ry1 = sys.my - c.hy;
    this.rx2 = this.rx1 + c.s.w + 2; this.ry2 = this.ry1 + c.s.h + 2;
    const save = g.active; g.setPage(0);
    g.draw(this.rx1 + 3, this.ry1 + 3, c.s, 4);
    g.draw(this.rx1, this.ry1, c.s, 1);
    g.setPage(save);
  }
  // 0973:0DA6 move the cursor (page 1 holds the clean screen)
  moveCursor() {
    if (!this.cursorShown) { this.showCursor(); return; }
    const g = this.g, sys = this.sys;
    if (sys.mx === this.cx && sys.my === this.cy && this.cursorId === this.curId) return;
    const c = this.cursors[this.cursorId];
    const x1 = sys.mx - c.hx, y1 = sys.my - c.hy, x2 = x1 + c.s.w + 2, y2 = y1 + c.s.h + 2;
    const save = g.active;
    g.setPage(1);
    g.bg = 0xff;
    const under = g.getImage(x1, y1, x2, y2);
    g.draw(x1 + 3, y1 + 3, c.s, 4);
    g.draw(x1, y1, c.s, 1);
    g.copyRect(this.rx1, this.ry1, this.rx2, this.ry2, 1, 0);
    g.copyRect(x1, y1, x2, y2, 1, 0);
    this.rx1 = x1; this.ry1 = y1; this.rx2 = x2; this.ry2 = y2;
    this.curId = this.cursorId; this.cx = sys.mx; this.cy = sys.my;
    g.draw(x1, y1, under, 0);
    g.setPage(save);
  }
  // 0973:0ED0
  hideCursor() {
    this.cursorShown = false;
    if (this.rx1 !== undefined) this.g.copyRect(this.rx1, this.ry1, this.rx2, this.ry2, 1, 0);
  }
  // 0973:0EEF / 0F5C draw the cursor into page 1 temporarily
  cursorOnPage1() {
    const g = this.g, save = g.active;
    g.setPage(1); g.bg = 0xff;
    this.saved = g.getImage(this.rx1, this.ry1, this.rx2, this.ry2);
    const c = this.cursors[this.curId || 0];
    g.draw(this.rx1 + 3, this.ry1 + 3, c.s, 4);
    g.draw(this.rx1, this.ry1, c.s, 1);
    g.setPage(save);
  }
  cursorOffPage1() {
    const g = this.g, save = g.active;
    g.setPage(1);
    g.draw(this.rx1, this.ry1, this.saved, 0);
    g.setPage(save);
  }

  // 0973:14A3 animate the button borders by rotating palette entries
  cycle() {
    const sys = this.sys, g = this.g;
    if (sys.timer(7) <= 0x32) return;
    sys.resetTimer(7);
    rotate(g.palette, 1, 4);
    if (this.hasTextButtons) rotate(g.palette, 8, 0xe);
    g.dirty = true;
  }

  buttonAt(x, y) {                                                          // 14E1
    for (let i = 0; i < 16; i++) {
      const b = this.buttons[i];
      if (b && b.enabled && x >= b.x1 && y >= b.y1 && x <= b.x2 && y <= b.y2) return i;
    }
    return -1;
  }
  hotkeyButton(k) {                                                         // 152B
    if (!k) return -1;
    for (let i = 0; i < 16; i++) {
      const b = this.buttons[i];
      if (b && b.enabled && b.hot.includes(k)) return i;
    }
    return -1;
  }

  runIdle() { if (this.idle) this.idle(); }

  // ---- help popups (right mouse button) ------------------------------------
  // 0973:10C1
  showHelp(id) {
    if (id === this.helpShown) return;
    if (this.helpShown >= 0) this.removeHelp();
    this.helpShown = id;
    if (id < 0) return;
    const g = this.g, b = this.buttons[id];
    this.app.setFont('default');
    const text = this.app.helpText(b.help);
    const lines = [];
    let rest = text;
    while (rest.length) {
      if (g.textWidth(rest) < 0x94) { lines.push(rest); break; }
      let n = 1;
      while (n < rest.length && g.textWidth(rest.slice(0, n)) < 0x94) n++;
      while (n > 0 && rest[n] !== ' ') n--;
      if (n <= 0) n = rest.length;
      lines.push(rest.slice(0, n));
      rest = rest.slice(n).trim();
    }
    let w = 0; for (const l of lines) w = Math.max(w, g.textWidth(l));
    w += 0xb;
    const h = lines.length * 0xa + 0xb;
    let x1 = (b.x1 + b.x2 + 1) >> 1, y1 = (b.y1 + b.y2 + 1) >> 1, x2, y2;
    if (x1 < 0xa0) x2 = x1 + w; else { x2 = x1; x1 = x2 - w; }
    if (y1 < 0x64) y2 = y1 + h; else { y2 = y1; y1 = y2 - h; }
    this.help = [x1, y1, x2, y2];
    this.removeHelpCursor();
    g.setPage(0);
    g.rect(b.x1, b.y1, b.x2, b.y2, 0x10);
    g.resetClip();
    g.rect(x1, y1, x2, y2, 0);
    g.fillRect(x1 + 4, y1 + 4, x2 - 4, y2 - 4, 0x1f);
    this.bevel(x1 + 1, y1 + 1, x2 - 1, y2 - 1, 0x1a, 0x1c, 0x1e, 0);
    g.rect(x1 + 2, y1 + 2, x2 - 2, y2 - 2, 0x1c);
    this.bevel(x1 + 3, y1 + 3, x2 - 3, y2 - 3, 0x1e, 0x1c, 0x1a, 0);
    let y = y1 + 7;
    for (const l of lines) {
      g.textGradient = false; g.fg = 0;
      g.text(x1 + 7, y + 1, l);
      g.setGradient(0x10, 2);
      g.text(x1 + 6, y, l);
      g.textGradient = false;
      y += 0xa;
    }
    this.drawHelpCursor();
  }
  removeHelp() {                                                            // 105C
    if (this.helpShown < 0) return;
    const g = this.g;
    this.removeHelpCursor();
    const [x1, y1, x2, y2] = this.help;
    g.copyRect(x1, y1, x2, y2, 1, 0);
    const b = this.buttons[this.helpShown];
    if (b) {
      g.copyRect(b.x1, b.y1, b.x2, b.y1, 1, 0); g.copyRect(b.x1, b.y2, b.x2, b.y2, 1, 0);
      g.copyRect(b.x1, b.y1, b.x1, b.y2, 1, 0); g.copyRect(b.x2, b.y1, b.x2, b.y2, 1, 0);
    }
    this.drawHelpCursor();
    this.helpShown = -1;
  }
  // 0973:0F7C / 0FFA help cursor ("?") drawn without a shadow
  drawHelpCursor() {
    const g = this.g, sys = this.sys, c = this.cursors[2];
    const hx = c.s.w >> 1, hy = c.s.h >> 1;
    const save = g.active; g.setPage(0); g.bg = 0xff;
    this.hcx = sys.mx - hx; this.hcy = sys.my - hy;
    this.hcUnder = g.getImage(this.hcx, this.hcy, this.hcx + c.s.w, this.hcy + c.s.h);
    g.draw(this.hcx, this.hcy, c.s, 1);
    this.hcPos = [sys.mx, sys.my];
    this.cursorShown = true;
    g.setPage(save);
  }
  removeHelpCursor() {
    if (!this.hcUnder) return;
    const g = this.g, save = g.active;
    this.cursorShown = false;
    g.setPage(0);
    g.draw(this.hcx, this.hcy, this.hcUnder, 0);
    this.hcUnder = null;
    g.setPage(save);
  }

  // 0973:1570 right button held: help mode
  *helpMode() {
    const sys = this.sys;
    this.hideCursor();
    sys.flushKeys();
    let last = -2;
    this.drawHelpCursor();
    for (;;) {
      const id = this.buttonAt(sys.mx, sys.my);
      if (this.hcPos[0] !== sys.mx || this.hcPos[1] !== sys.my) { this.removeHelpCursor(); this.drawHelpCursor(); }
      if (id !== last) { last = id; this.showHelp(id); }
      if (!sys.btnRight) break;
      yield sys.clock + 10;
    }
    this.removeHelp();
    this.removeHelpCursor();
  }

  // 0973:15BD wait for a click or a hotkey
  *waitInput() {
    const sys = this.sys;
    this.cursorId = 0;
    this.showCursor();
    for (;;) {
      this.cycle();
      this.moveCursor();
      this.runIdle();
      if (sys.keyPressed()) {
        let k = sys.readKey();
        let ch = k < 0x80 ? String.fromCharCode(k).toUpperCase() : String.fromCharCode(k);
        this.result = this.hotkeyButton(ch);
        sys.flushKeys();
      }
      if (sys.btnLeft || sys.btnRight || this.result >= 0) return;
      yield sys.clock + 5;
    }
  }

  // 0973:1609 left button held on a button
  *track(id) {
    const sys = this.sys, g = this.g;
    if (id < 0) {
      while (sys.btnLeft) { this.moveCursor(); this.cycle(); this.runIdle(); yield sys.clock + 5; }
      return;
    }
    const b = this.buttons[id];
    for (;;) {
      const over = this.buttonAt(sys.mx, sys.my);
      this.cycle(); this.moveCursor(); this.runIdle();
      const inside = over === id ? 1 : 0;
      if (inside !== b.pressed) {
        b.pressed = b.pressed ? 0 : 1;
        this.drawButton(id);
        g.copyRect(b.x1, b.y1, b.x2, b.y2, 1, 2);
        this.cursorOnPage1();
        this.showButton(id);
        this.cursorOffPage1();
      }
      if (!(sys.btnLeft || sys.btnRight)) break;
      yield sys.clock + 5;
    }
    if (this.buttonAt(sys.mx, sys.my) === id) this.result = id;
  }

  // 0973:16D0 select a radio button and release the others in its group
  selectRadio(id) {
    const grp = this.buttons[id].group;
    for (let i = 0; i < 16; i++) {
      const b = this.buttons[i];
      if (b && b.group === grp && b.pressed && i !== id) { b.pressed = 0; this.drawButton(i); this.showButton(i); }
    }
    this.buttons[id].pressed = 1;
    this.drawButton(id); this.showButton(id);
  }

  // 0973:1745 modal dialog; returns the chosen button id
  *dialog() {
    const sys = this.sys, g = this.g;
    this.result = -1;
    sys.flushKeys();
    this.hasTextButtons = this.buttons.some(b => b && b.type === 1);
    for (;;) {
      yield* this.waitInput();
      this.runIdle();
      this.cycle();
      if (this.result >= 0) {
        this.hideCursor();
        const id = this.result, b = this.buttons[id];
        b.pressed = 1;
        this.drawButton(id); this.showButton(id);
        g.copyRect(b.x1, b.y1, b.x2, b.y2, 1, 2);
        this.cursorId = 1;
        this.showCursor();
        sys.resetTimer(6);
        while (sys.timer(6) <= 0x96) { this.runIdle(); this.cycle(); yield sys.clock + 5; }
      } else {
        let id = this.buttonAt(sys.mx, sys.my);
        if (id >= 0 && this.buttons[id].pressed) id = -1;
        if (sys.btnLeft) yield* this.track(id);
        else yield* this.helpMode();
      }
      if (this.result >= 0 && this.buttons[this.result].group > 0) {
        this.hideCursor();
        this.selectRadio(this.result);
        this.result = -1;
      }
      if (this.result >= 0) break;
    }
    this.hideCursor();
    const b = this.buttons[this.result];
    b.pressed = 0;
    this.drawButton(this.result); this.showButton(this.result);
    sys.flushKeys();
    g.textGradient = false;
    this.idle = null;
    return this.result;
  }
}

function rotate(pal, a, b) {
  // 0C52:0CBB move entry a to b, shifting the rest down
  const r = pal[a * 3], gg = pal[a * 3 + 1], bb = pal[a * 3 + 2];
  for (let i = a; i < b; i++) { pal[i * 3] = pal[i * 3 + 3]; pal[i * 3 + 1] = pal[i * 3 + 4]; pal[i * 3 + 2] = pal[i * 3 + 5]; }
  pal[b * 3] = r; pal[b * 3 + 1] = gg; pal[b * 3 + 2] = bb;
}
