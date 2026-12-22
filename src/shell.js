// Port of the main program segment (0000) of ENOID.EXE: start-up, the
// Pixel Painters intro, the title menu and its screens, and the
// ordering information shown when the player quits.

import { Game } from './game.js';
import { Sprite } from './gfx.js';
import { THEME } from './xmas.js';

export class Shell {
  constructor(app, order) {
    this.app = app; this.g = app.gfx; this.sys = app.sys; this.ui = app.ui; this.snd = app.snd;
    this.ds = app.ds;
    this.order = order;
    this.titleRects = [];
    for (let n = 0; n < 9; n++) this.titleRects.push(this.ds.words(n * 8 + 2, 4));
    // menu balls (4 slots of the ball arrays at [1b0a])
    this.mb = { x: [0, 0, 0, 0], y: [0, 0, 0, 0], dx: [0, 0, 0, 0], dy: [0, 0, 0, 0] };
    this.cursorOnTop = true;    // [246]
  }

  // 0000:01E0 start-up
  init() {
    const app = this.app, g = this.g, sys = this.sys;
    sys.randomize();
    for (let i = 0; i < 100; i++) sys.random(100);
    // 0973:00D8 user interface graphics
    app.loadSPF('ICONS.SPF', 2);
    app.setPalette(app.lastPalette);
    this.ui.init();
    this.iconPal = g.palette.slice();
    app.shadowPalette(this.iconPal);
    app.loadSPF('ICONS.SPF', 2);
    g.setPage(2);
    app.ballSpr[0] = g.getImage(0x29, 2, 0x2d, 6);
    g.setPage(0);
    app.loadSPF('TITLENM.SPF', 2); g.store(2, 0xa);
    app.loadSPF('TITLEBK.SPF', 2); g.store(2, 9);
    this.cursorOnTop = true;
  }

  // ---- text helpers (0000:0617 .. 07AC) ---------------------------------
  shadowText(x, y, s, align = 'left', font = 'stop', grad = [0x10, 2]) {
    const g = this.g;
    this.app.setFont(font);
    g.textGradient = false; g.fg = 0xfe;
    const draw = align === 'center' ? g.textCentered.bind(g) : align === 'right' ? g.textRight.bind(g) : g.text.bind(g);
    draw(x + 3, y + 3, s);
    g.setGradient(grad[0], grad[1]);
    draw(x, y, s);
    g.textGradient = false;
  }
  hotGrad() { return [this.ui.hotColor, this.ui.hotStep]; }

  // 0000:0453 screen title from TITLENM.SPF
  header(n) {
    const g = this.g, ball = this.app.ballSpr[0];
    g.restore(0xa, 2);
    g.restore(9, 1);
    g.setPage(2);
    const [x1, y1, x2, y2] = this.titleRects[n];
    const w = x2 - x1 + 1;
    let x = 0xa0 - (w >> 1), xe = x + w;
    g.bg = 0xff;
    if (n === 3 && THEME === 'christmas') {
      // Top 10 screen: "Seemann Christmas Challenge" instead of the TOP 10 picture
      const small = this.titleText('Seemann', 1, [0x10, 2]), big = this.titleText('Christmas Challenge', 2);
      g.setPage(1);
      for (const [sp, y] of [[small, 2], [big, 13]]) {
        const tx = 0xa0 - (sp.w >> 1);
        g.draw(tx + 3, y + 3, sp, 4); g.draw(tx, y, sp, 1);
      }
      x = 0xa0 - (big.w >> 1); xe = x + big.w;
    } else if (n === 0) {
      let s = g.getImage(1, 0x7d, 0x9f, 0x9f);
      g.setPage(1); g.draw(x + 5, 8, s, 4); g.draw(x, 3, s, 1);
      g.setPage(2);
      s = g.getImage(0xa0, 0x7d, 0x136, 0x9f);
      g.setPage(1); g.draw(x + 5 + 0x9f, 8, s, 4); g.draw(x + 0x9f, 3, s, 1);
    } else {
      const s = g.getImage(x1, y1, x2, y2);
      g.setPage(1); g.draw(x + 5, 8, s, 4); g.draw(x, 3, s, 1);
    }
    x -= 8; xe += 3;
    if (n !== 0) {
      for (let k = 0; k <= 0x12; k++) {
        const bx = k * 16 + 0xe;
        if (bx < x || bx > xe) { g.draw(bx + 3, 0x12, ball, 4); g.draw(bx, 0xf, ball, 1); }
      }
    }
  }

  // text in the red title gradient as a sprite, optionally scaled up
  titleText(str, scale, grad = [0x70, 1]) {
    const g = this.g, app = this.app;
    app.setFont('stop');
    const w = g.textWidth(str) + 1, h = app.fonts.stop.height;
    const save = g.active;
    g.setPage(7); g.bg = 0xff; g.fillRect(0, 0, w + 1, h + 1, 0xff);
    g.setGradient(grad[0], grad[1]); g.text(0, 0, str); g.textGradient = false;
    const s1 = g.getImage(0, 0, w, h - 1);
    g.setPage(save);
    if (scale === 1) return s1;
    const out = new Sprite(s1.w * scale, s1.h * scale);
    for (let y = 0; y < out.h; y++) for (let x = 0; x < out.w; x++) out.data[y * out.w + x] = s1.data[Math.floor(y / scale) * s1.w + Math.floor(x / scale)];
    return out;
  }

  // 0000:1E23 four bouncing balls behind the menus
  initBalls() {
    const s = this.sys, b = this.mb;
    for (let i = 0; i < 4; i++) {
      b.x[i] = s.random(0x12c) + 0xa;
      b.y[i] = s.random(0xb4) + 0xa;
      do { b.dx[i] = 2 - s.random(4); b.dy[i] = 2 - s.random(4); } while (b.dx[i] === 0 || b.dy[i] === 0);
      s.random(0x10);
    }
  }
  // 0000:02B2
  drawBalls() {
    const g = this.g, b = this.mb, ball = this.app.ballSpr[0];
    g.setPage(1);
    for (let i = 0; i < 4; i++) { g.draw(b.x[i], b.y[i], ball, 5); g.draw(b.x[i] + 2, b.y[i] + 2, ball, 4); }
  }
  // 0000:0311 idle callback while a menu waits for input
  moveBalls() {
    const g = this.g, sys = this.sys, b = this.mb, ball = this.app.ballSpr[0], ui = this.ui;
    if (sys.timer(0) < 0xf) return;
    if (sys.timer(0) <= 0x14) return;
    sys.resetTimer(0);
    const save = g.active;
    g.setPage(1);
    g.bg = 0xff;
    g.shadowMin = 0x78;
    for (let i = 0; i < 4; i++) {
      const ox = b.x[i], oy = b.y[i];
      b.x[i] += b.dx[i]; b.y[i] += b.dy[i];
      if (b.x[i] < 1) b.dx[i] = -b.dx[i];
      if (b.x[i] > 0x139) b.dx[i] = -b.dx[i];
      if (b.y[i] < 1) b.dy[i] = -b.dy[i];
      if (b.y[i] > 0xc1) b.dy[i] = -b.dy[i];
      g.copyRect(ox, oy, ox + 6, oy + 6, 2, 1);
    }
    for (let i = 0; i < 4; i++) { g.draw(b.x[i], b.y[i], ball, 5); g.draw(b.x[i] + 2, b.y[i] + 2, ball, 4); }
    const cur = this.cursorOnTop && ui.cursorShown && ui.rx1 !== undefined;
    if (cur) ui.cursorOnPage1();
    for (let i = 0; i < 4; i++) g.copyRect(b.x[i] - 2, b.y[i] - 2, b.x[i] + 8, b.y[i] + 8, 1, 0);
    if (cur) ui.cursorOffPage1();
    this.cursorOnTop = true;
    g.setPage(save);
  }

  // ---- 0000:1B8C intro ---------------------------------------------------
  *intro() {
    const app = this.app, g = this.g, sys = this.sys;
    const savedPal = g.palette.slice();
    const ani = app.openPicture('GAMELET.ANI');
    ani.decodeInto(g.pages[1]);
    app.setPalette(ani.palette);
    app.black();
    g.copyPage(1, 0);
    yield* app.fadeIn();
    yield* sys.sleep(0x5dc);
    for (let i = 0; i <= 0x14; i++) {
      sys.resetTimer(0);
      if (!sys.shift) yield* sys.retrace();
      ani.decodeInto(g.pages[0]); g.dirty = true;
      while (sys.timer(0) <= 0x23 && !sys.shift) yield sys.clock + 1;
    }
    yield* sys.delay(0x5dc);
    yield* app.fadeOut();
    g.setPage(0); g.bg = 0; g.clearPage();
    app.setPalette(savedPal);
    app.black();
    this.snd.playMusic('MAIN', true);
    yield* sys.delay(0x3e8);
    g.restore(0xa, 3);
    g.restore(9, 1);
    g.setPage(1);
    this.shadowText(0xa0, 0xbb, 'Copyright (c) 1994,95 Pixel Painters Corp.', 'center');
    g.copyPage(1, 4);
    this.titlePal = app.lastPalette.slice();   // [9a32] holds the TITLEBK palette
    const pal = this.titlePal.slice();
    pal.set(this.iconPal.subarray(0, 0x60), 0);
    app.setPalette(pal);
    app.shadowPalette();
    g.setPage(1);
    // 0C52:14A3 16-level gray map at 0x40
    for (let i = 0; i < 256; i++) {
      const p = g.palette;
      const avg = Math.floor(((p[i * 3] + p[i * 3 + 1] + p[i * 3 + 2]) & 0xff) / 3) >> 1;
      g.grayMap[i] = (0xf - avg + 0x40) & 0xff;
    }
    g.grayRect(0, 0, 0x13f, 0xc7);
    app.black();
    g.copyPage(1, 2);
    g.copyPage(1, 0);
    g.bg = 0xff;
    let ly = 0x56;
    for (let y = 0xc8; ; y--) {
      sys.resetTimer(0);
      g.blit(3, 2, 2, 0xed, 0x1d, 1, 0x2b, ly, true);
      g.copyRect(0, y, 0x13f, y, 4, 1);
      g.copyRect(0, y + 6, 0x13f, y + 6, 4, 1);
      g.setPage(1);
      g.shadowRect(6, y, 0x13f, y);
      if (!sys.shift) yield* sys.retrace();
      g.copyRect(0x2b, ly, 0x115, ly + 0x1c, 1, 0);
      g.copyRect(0, y, 0x13f, y, 1, 0);
      g.copyRect(0, y + 6, 0x13f, y + 6, 1, 0);
      g.copyRect(0x2b, ly, 0x115, ly + 0x1c, 2, 1);
      ly--;
      if (y === 0xc8) {
        yield* app.fadeIn();
        yield* sys.delay(0x5dc);
        this.snd.call(0x146);
      }
      if (y === -0xa) break;
    }
    this.snd.call(0x1fd); this.snd.call(0x135);
    yield* sys.delay(0x5dc);
  }

  // ---- 0000:1F35 main menu -------------------------------------------------
  *menu() {
    const app = this.app, g = this.g, ui = this.ui;
    let back = false, choice = -1, first = true, quit = false;
    this.initBalls();
    this.header(0);
    for (;;) {
      this.header(0);
      if (back) { app.black(); }
      else {
        const pal = this.titlePal.slice();
        pal.set(this.iconPal.subarray(0, 0x60), 0);
        g.palette.set(pal);
        app.shadowPalette();
        if (first) this.menuPal = g.palette.slice();
        first = false;
      }
      do {
        this.header(0);
        this.shadowText(0xa0, 0xbb, 'Copyright (c) 1994,95 Pixel Painters Corp.', 'center');
        ui.clearButtons();
        ui.addButton(0, 0x69, 0x43, 2, '~Instructions', 'I', 1, 1);
        ui.addButton(1, 0x23, 0x6b, 1, '~Play', '\rP', 1, 2);
        ui.addButton(2, 0x7d, 0x6b, 1, '~Top 10', 'T', 1, 3);
        ui.addButton(3, 0xd7, 0x6b, 1, 'Set~up', 'U', 1, 4);
        ui.addButton(4, 0x50, 0x93, 1, '~Demo', 'D', 1, 5);
        ui.addButton(5, 0xaa, 0x93, 1, '~Quit', '\x1bQ', 1, 6);
        ui.hotColor = 0x70; ui.hotStep = 1;
        ui.drawButtons();
        g.copyPage(1, 2);
        if (!back) { this.drawBalls(); yield* app.wipe(1); }
        else {
          back = false;
          g.copyPage(1, 0);
          g.palette.set(this.menuPal);
          yield* app.fadeIn();
          app.setPalette(this.menuPal);
        }
        ui.idle = () => this.moveBalls();
        const r = yield* ui.dialog();
        choice = r;
        if (r === 0) yield* this.instructions();
        else if (r === 1 || r === 4) {
          app.setPalette(this.menuPal);
          yield* app.fadeOut();
          this.snd.stopMusic();
          const game = new Game(app);
          this.lastGame = game;
          yield* game.run(r === 4);
          yield* app.fadeOut();
          back = true;
          this.snd.playMusic('MAIN', true);
          ui.hotColor = 0x70; ui.hotStep = 1;
          g.setPage(0); g.bg = 0; g.clearPage();
          this.initBalls();
          if (choice === 1) { yield* this.gameEnd(game.score, Math.min(game.level + 1, 10)); back = false; }
          break;
        }
        else if (r === 2) yield* this.top10(false);
        else if (r === 3) yield* this.setup();
        else if (r === 5) quit = yield* this.quitConfirm();
      } while (!quit);
      if (quit) return;
    }
  }

  // ---- 0000:0F9F instructions ----------------------------------------------
  *instructions() {
    const app = this.app, g = this.g, ui = this.ui;
    let first = true, page = 0;
    app.loadSPF('INSTRUCT.SPF', 5);
    // Move(palette[255] -> instruct palette[255]); the screen palette is unchanged
    app.lastPalette.set(g.palette.subarray(0x2fd, 0x300), 0x2fd);
    app.clearSprites();
    for (let i = 0; i <= 9; i++) app.grab(i, 5, i * 0x14 + 0x12, 0x18, i * 0x14 + 0x24, 0x1f);
    for (let i = 0; i <= 3; i++) app.grab(i + 0xa, 5, i * 0x14 + 0x12, 0x22, i * 0x14 + 0x24, 0x29);
    for (let i = 0; i <= 0xa; i++) app.grab(i + 0x14, 5, 2, i * 8 + 2, 0x10, i * 8 + 8);
    for (let i = 0; i <= 9; i++) app.grab(i + 0x28, 5, i * 0x15 + 0x12, 2, i * 0x15 + 0x22, 0x12);
    const lines = app.res.lines('INSTRUCT.TXT');
    for (;;) {
      this.header(1);
      g.copyPage(1, 3);
      ui.clearButtons();
      this.instructPage(lines, page, 0x18, 0x28, 0x127, 0x9f);
      ui.addButton(0, 0x55, 0xaf, 0, '~\x1a', '\xcb', page !== 0, 10);
      ui.addButton(1, 0xd7, 0xaf, 0, '~\x1b', '\xcd', page !== 0x11, 11);
      ui.addButton(2, 0x82, 0xaf, 1, 'E~xit', '\x1bX', 1, 12);
      ui.drawButtons();
      g.copyPage(1, 2);
      this.drawBalls();
      yield* app.wipe(1);
      if (first) { app.setPalette(app.lastPalette); first = false; }
      ui.idle = () => this.moveBalls();
      const r = yield* ui.dialog();
      if (r === 0) page--;
      else if (r === 1) page++;
      else if (r === 2) { app.clearSprites(); return; }
    }
  }

  // 0000:0DD1 lay out one instruction page (word wrapped, with pictures)
  instructPage(lines, page, x1, y1, x2, y2) {
    const g = this.g, app = this.app;
    let i = lines.indexOf('*' + page) + 1;
    let width = x2 - x1 + 1, indent = 0, y = y1;
    this.shadowText(x2 + 0x12 - this.measure('Page ' + (page + 1) + ' of 18', 'stop'), y1, 'Page ' + (page + 1) + ' of 18', 'left', 'stop', this.hotGrad());
    let buf = '';
    const flush = () => {
      if (!buf.length) { y += 6; return; }
      let t = buf;
      if (this.lineWidth(t) > width) {
        while (this.lineWidth(t) > width) t = t.slice(0, -1);
        while (t.length && t[t.length - 1] !== ' ') t = t.slice(0, -1);
      }
      const hasPics = /\[\d+\]/.test(t);
      if (t[0] === '>') {
        this.shadowText(x1 - 0x10 + indent, y, t.slice(1), 'left', 'stop', this.hotGrad());
      } else if (t[0] === '^') {
        if (hasPics) this.picLine(x1 + ((x2 - x1 + 1 - this.lineWidth(t)) >> 1), y, t);
        else this.shadowText(0xa0, y, t.slice(1), 'center', 'default');
      } else if (hasPics) this.picLine(x1 + indent, y, t);
      else this.shadowText(x1 + indent, y, t, 'left', 'default');
      buf = buf.slice(t.length);
      y += 0xa;
    };
    for (;;) {
      const line = lines[i] || '';
      if (!line.length || line.startsWith('+(')) { while (buf.length) flush(); }
      if (line.startsWith('+(')) {
        indent = parseInt(line.slice(2), 10) || 0;
        width -= indent;
      } else {
        buf = (buf + ' ' + line).trim();
        flush();
      }
      i++;
      buf = buf.trim();
      if (i >= lines.length || (lines[i] || '').startsWith('*')) break;
    }
    while (buf.length) flush();
  }
  measure(s, font) { this.app.setFont(font); return this.g.textWidth(s); }
  // 0000:0816 width of a line that may contain [n] pictures
  lineWidth(s) {
    const app = this.app, f = app.fonts.default;
    s = s.replace(/\^/g, '');
    let w = 0;
    const re = /\[(\d+)\]|[^\[]/g; let m;
    while ((m = re.exec(s))) {
      if (m[1] !== undefined) { const sp = app.spr[+m[1]]; w += (sp ? sp.w : 0) + 3; }
      else w += f.widths[m[0].charCodeAt(0) & 0x7f] + 1;
    }
    return w - 1;
  }
  // 0000:09C8 draw a line with pictures and '_' tab stops
  picLine(x, y, s) {
    const g = this.g, app = this.app;
    s = s.replace(/\^/g, '');
    app.setFont('default');
    g.bg = 0xff;
    const re = /\[(\d+)\]|_|[^\[_]/g; let m, pos = 0;
    while ((m = re.exec(s))) {
      pos++;
      if (m[1] !== undefined) {
        const sp = app.spr[+m[1]];
        if (!sp) continue;
        // 0000:0AE0 takes the height from sprite #position, not the picture
        const hs = app.spr[pos];
        const yy = y + 4 - ((hs ? hs.h : 0) >> 1);
        g.draw(x + 3, yy + 3, sp, 4);
        g.draw(x, yy, sp, 1);
        x += sp.w + 3;
      } else if (m[0] === '_') {
        x = (x & 0xf0) + 0x10;
      } else {
        g.textGradient = false; g.fg = 0xfe;
        g.text(x + 3, y + 3, m[0]);
        g.setGradient(0x10, 2);
        g.text(x, y, m[0]);
        g.textGradient = false;
        x += g.textWidth(m[0]) + 1;
      }
    }
  }

  // ---- 0000:1202 top 10 ---------------------------------------------------------
  *top10(fromGame, refresh = true) {
    const app = this.app, g = this.g, ui = this.ui;
    if (refresh) yield* app.wait(app.fetchScores(), 2500);
    this.header(3);
    ui.clearButtons();
    ui.addButton(0, 0x6e, 0xaf, 2, '~Continue', '\rC', 1, 0x14);
    ui.drawButtons();
    for (let i = 0; i <= 9; i++) this.shadowText(0x24, i * 0xc + 0x28, (i + 1) + '.', 'left', 'stop');
    for (let i = 0; i <= 9; i++) this.shadowText(0x3c, i * 0xc + 0x28, app.names[i], 'left', 'stop');
    // level reached and device (C computer, M mobile), between name and score
    for (let i = 0; i <= 9; i++) {
      const y = i * 0xc + 0x28;
      if (app.levels[i]) this.shadowText(0xd0, y, 'L' + app.levels[i], 'right', 'stop');
      if (app.devices[i]) this.shadowText(0xd8, y, app.devices[i], 'left', 'stop');
    }
    for (let i = 0; i <= 9; i++) this.shadowText(0x11c, i * 0xc + 0x28, String(app.scores[i]), 'right', 'stop', this.hotGrad());
    g.copyPage(1, 2);
    this.drawBalls();
    if (fromGame) { g.copyPage(1, 0); g.palette.set(this.menuPal); yield* app.fadeIn(); }
    else yield* app.wipe(1);
    ui.idle = () => this.moveBalls();
    yield* ui.dialog();
  }

  // 0000:1764 after a game: high score entry
  *gameEnd(score, level = 0) {
    const app = this.app;
    yield* app.wait(app.fetchScores(), 2500);
    let ranked = false;
    for (let i = 0; i <= 9; i++) {
      if (score > app.scores[i]) { ranked = true; yield* this.enterName(i, score, level); break; }
    }
    yield* this.top10(!ranked, false);
  }
  // 0000:13BD name entry
  *enterName(rank, score, level = 0) {
    const app = this.app, g = this.g, sys = this.sys, ui = this.ui;
    const device = app.deviceType();
    app.names.splice(rank, 0, ''); app.names.length = 10;
    app.scores.splice(rank, 0, score); app.scores.length = 10;
    app.levels.splice(rank, 0, level); app.levels.length = 10;
    app.devices.splice(rank, 0, device); app.devices.length = 10;
    this.header(3);
    ui.clearButtons();
    ui.drawButtons();
    this.shadowText(0xa0, 0x38, 'You ranked #' + (rank + 1) + (THEME === 'christmas' ? ' in the Christmas Challenge!' : ' on the Top 10 list.'), 'center');
    this.shadowText(0xa0, 0x4c, 'Please enter your name:', 'center');
    const x1 = 0x58, x2 = x1 + 0x90, y1 = 0x6c, y2 = 0x84;
    g.setPage(1);
    g.shadowRect(x1 + 3, y1 + 3, x2 + 3, y2 + 3);
    ui.bevel(x1, y1, x2, y2, 0x10, 0x14, 0x18, 1);
    ui.bevel(x1 + 2, y1 + 2, x2 - 2, y2 - 2, 0x18, 0x14, 0x10, 0);
    ui.bevel(x1 + 3, y1 + 3, x2 - 3, y2 - 3, 0x10, 0x14, 0x18, 0);
    ui.bevel(x1 + 4, y1 + 4, x2 - 4, y2 - 4, 0x18, 0x14, 0x10, 0);
    g.copyPage(1, 2);
    this.cursorOnTop = false;
    this.drawBalls();
    g.copyPage(1, 0);
    g.palette.set(this.menuPal);
    yield* app.fadeIn();
    let name = '';
    sys.flushKeys();
    // fits the box the way the original checks it: under 0x7e pixels, 16 chars
    const fit = v => {
      v = v.replace(/[^\x20-\x7e]/g, '');
      app.setFont('stop');
      while (v.length && (v.length > 16 || g.textWidth(v) >= 0x7e)) v = v.slice(0, -1);
      return v;
    };
    const draw = () => {
      g.textGradient = false;
      app.setFont('stop');
      g.bg = 0xff;
      g.setPage(1);
      g.fillRect(x1 + 5, y1 + 5, x2 - 5, y2 - 5, 0x14);
      g.fg = 0x1f; g.text(x1 + 9, y1 + 9, name);
      g.setGradient(this.ui.hotColor, this.ui.hotStep); g.text(x1 + 8, y1 + 8, name); g.textGradient = false;
      const cx = x1 + 8 + g.textWidth(name);
      g.fg = 0x1f;
      g.draw(cx + 2, y1 + 0xa + 1, app.ballSpr[0], 2);
      g.draw(cx + 1, y1 + 0xa, app.ballSpr[0], 1);
      g.copyRect(x1 + 5, y1 + 5, x2 - 5, y2 - 5, 1, 2);
      g.copyRect(x1 + 5, y1 + 5, x2 - 5, y2 - 5, 1, 0);
    };
    const field = app.textField;
    app.beginTextEntry('');
    draw();
    let done = false;
    while (!done) {
      this.cursorOnTop = false;
      this.moveBalls();
      let changed = false;
      if (field && document.activeElement === field) {
        const v = fit(field.value);
        if (v !== field.value) field.value = v;
        if (v !== name) { name = v; changed = true; }
      }
      while (sys.keyPressed()) {
        const k = sys.readKey();
        if (k >= 0x20 && k <= 0x7f && name.length < 16 && g.textWidth(name + String.fromCharCode(k)) < 0x7e) name += String.fromCharCode(k);
        if (k === 8 && name.length) name = name.slice(0, -1);
        if (k === 13) done = true;
        if (field) field.value = name;
        changed = true;
      }
      if (changed) draw();
      if (!done) yield sys.clock + 20;
    }
    app.endTextEntry();
    if (!name.trim().length) name = 'Anonymous';
    app.names[rank] = name.slice(0, 16);
    app.saveSettings();
    yield* app.wait(app.postScore(app.names[rank], score, level, device), 4000);
  }

  // ---- 0000:181E setup -------------------------------------------------------
  *setup() {
    const app = this.app, g = this.g, ui = this.ui;
    const before = { src: app.soundSource, music: app.musicOn };
    this.header(4);
    ui.clearButtons();
    const label = (x, y, s) => this.shadowText(x, y, s, 'left', 'stop', this.hotGrad());
    label(0xc, 0x38, 'Sound Source');
    ui.addRadio(0, 0x78, 0x34, 'PC Speaker', 1, 0x1e);
    ui.addRadio(1, 0xec, 0x34, 'SB Card', 1, 0x1f);
    ui.buttons[0].group = 1; ui.buttons[1].group = 1;
    ui.buttons[app.soundSource].pressed = 1;
    label(0xc, 0x54, 'Sound Effects');
    ui.addRadio(2, 0x78, 0x50, 'Off', 1, 0x20);
    ui.addRadio(3, 0xb2, 0x50, 'On', 1, 0x21);
    ui.buttons[2].group = 2; ui.buttons[3].group = 2;
    ui.buttons[app.sfxOn ? 3 : 2].pressed = 1;
    label(0xc, 0x70, 'Bkgrnd Music');
    ui.addRadio(4, 0x78, 0x6c, 'Off', 1, 0x22);
    ui.addRadio(5, 0xb2, 0x6c, 'On', 1, 0x23);
    ui.buttons[4].group = 3; ui.buttons[5].group = 3;
    ui.buttons[app.musicOn ? 5 : 4].pressed = 1;
    label(0xc, 0x8c, 'Mouse Sens');
    ui.addRadio(6, 0x78, 0x88, 'Low', 1, 0x24);
    ui.addRadio(7, 0xb2, 0x88, 'Med', 1, 0x25);
    ui.addRadio(8, 0xec, 0x88, 'High', 1, 0x26);
    ui.buttons[6].group = 4; ui.buttons[7].group = 4; ui.buttons[8].group = 4;
    ui.buttons[app.mouseSens + 6].pressed = 1;
    ui.addButton(0xa, 0x6e, 0xaf, 2, '~Continue', '\rC', 1, 0x27);
    g.copyPage(1, 2);
    ui.drawButtons();
    g.copyPage(1, 2);
    this.drawBalls();
    yield* app.wipe(1);
    ui.idle = () => this.moveBalls();
    yield* ui.dialog();
    app.soundSource = ui.buttons[0].pressed ? 0 : 1;
    app.sfxOn = !!ui.buttons[3].pressed;
    app.musicOn = !!ui.buttons[5].pressed;
    if (ui.buttons[6].pressed) app.mouseSens = 0;
    if (ui.buttons[7].pressed) app.mouseSens = 1;
    if (ui.buttons[8].pressed) app.mouseSens = 2;
    app.applySettings();
    app.saveSettings();
    if (!app.musicOn && this.snd.musicPlaying()) this.snd.stopMusic();
    if (app.soundSource !== before.src || app.musicOn !== before.music) {
      this.snd.stopMusic();
      this.snd.playMusic('MAIN', true);
    }
  }

  // ---- 0000:1AB8 quit? -------------------------------------------------------------
  *quitConfirm() {
    const app = this.app, g = this.g, ui = this.ui;
    this.header(7);
    this.shadowText(0xa0, 0x55, 'Are you sure you want to quit?', 'center');
    ui.clearButtons();
    ui.addButton(0, 0x41, 0x73, 1, '~Yes', '\rY', 1, 0x28);
    ui.addButton(1, 0xc3, 0x73, 1, '~No', '\x1bN', 1, 0x29);
    ui.drawButtons();
    g.copyPage(1, 2);
    this.drawBalls();
    yield* app.wipe(1);
    ui.idle = () => this.moveBalls();
    const r = yield* ui.dialog();
    app.setPalette(this.titlePalSaved || g.palette);
    return r === 0;
  }

  // ---- 0000:38F1 ordering information ---------------------------------------------
  orderPage(ops) {
    const g = this.g;
    for (const op of ops) {
      switch (op[0]) {
        case 'fg': g.fg = op[1]; break;
        case 'bg': g.bg = op[1]; break;
        case 'center': g.textShadow = true; g.textCentered(op[1], op[2], op[3]); g.textShadow = false; break;
        case 'left': g.textShadow = true; g.text(op[1], op[2], op[3]); g.textShadow = false; break;
        case 'blurb': this.orderPage(this.order['2617']); break;
        case 'pleft': g.text(op[1], op[2], op[3]); break;
        case 'pcenter': g.textCentered(op[1], op[2], op[3]); break;
        case 'pright': g.textRight(op[1], op[2], op[3]); break;
        case 'tblit': g.blit(op[1], op[2], op[3], op[4], op[5], op[6], op[7], op[8], true); break;
        case 'blit': g.blit(op[1], op[2], op[3], op[4], op[5], op[6], op[7], op[8], false); break;
      }
    }
  }
  *orderInfo() {
    const app = this.app, g = this.g, sys = this.sys;
    yield* app.fadeOut();
    g.setPage(0); g.bg = 0; g.clearPage();
    app.setFont('wrapper');
    app.loadSPF('ORDER00.SPF', 1);
    app.loadSPF('CCARDS.SPF', 3);
    const pal = app.lastPalette.slice();
    app.setPalette(pal);
    app.black();
    g.copyPage(1, 2);
    const pages = ['27a2', '298d', '2aff', '2c8a', '2e16', '2f11', '2fda', '3182', '33db', '35a4', '37c2'];
    let page = 1, first = true;
    sys.flushKeys();
    for (;;) {
      g.copyPage(2, 1);
      g.setPage(1);
      g.fg = 0xfe; g.bg = 0;
      app.setFont('wrapper');
      g.textShadow = true;
      g.textCentered(0xa0, 0xb4, 'Page ' + page + ' of ' + 11 + ' - Use PgUp & PgDn for more, ESC quits.');
      g.textShadow = false;
      this.orderPage(this.order[pages[page - 1]]);
      g.copyPage(1, 0);
      if (first) { yield* this.fastFade(true); first = false; }
      const prev = page;
      let k;
      do {
        while (!sys.keyPressed()) { if (sys.btnLeft) { sys.btnLeft = false; sys.keys.push(0xd1); break; } yield sys.clock + 10; }
        k = sys.readKey(); sys.flushKeys();
        if ((k === 0xc8 || k === 0xc9) && page > 1) page--;
        else if ((k === 0xd0 || k === 0xd1) && page < 0xb) page++;
        else if (k === 0xd1 && page === 0xb) k = 27;
      } while (k !== 27 && page === prev);
      if (k === 27) break;
    }
    yield* this.fastFade(false);
    // 0000:2427 bulletin board page
    g.setPage(0); g.bg = 0; g.clearPage();
    app.setPalette(pal);
    g.copyPage(2, 1);
    g.setPage(1);
    this.orderPage(this.order['2427']);
    app.black();
    g.copyPage(1, 0);
    yield* this.fastFade(true);
    sys.flushKeys();
    for (;;) {
      if (sys.keyPressed() && sys.readKey() === 27) break;
      if (sys.btnLeft) { sys.btnLeft = false; break; }
      yield sys.clock + 10;
    }
    yield* this.fastFade(false);
    g.setPage(0); g.bg = 0; g.clearPage();
  }
  // 0C52:13A3 / 13C4 fades in 16 steps
  *fastFade(up) {
    for (let i = 0; i <= 0x10; i++) { this.g.fade((up ? i : 0x10 - i) * 4); yield* this.sys.retrace(); }
  }

  // ---- whole program ----------------------------------------------------------------
  *main() {
    this.init();
    yield* this.intro();
    // show the (shared) top 10 before the menu
    this.initBalls();
    yield* this.top10(false);
    yield* this.menu();
    yield* this.orderInfo();
    this.snd.stopMusic();
    yield* this.dosExit();
  }
  // 0000:3BE9 back at the DOS prompt
  *dosExit() {
    const app = this.app, g = this.g, sys = this.sys;
    const pal = new Uint8Array(768);
    const vga = [0,0,0, 0,0,42, 0,42,0, 0,42,42, 42,0,0, 42,0,42, 42,21,0, 42,42,42, 21,21,21, 21,21,63, 21,63,21, 21,63,63, 63,21,21, 63,21,63, 63,63,21, 63,63,63];
    pal.set(vga);
    app.setPalette(pal);
    g.setPage(0); g.bg = 0; g.clearPage();
    app.setFont('default');
    g.textGradient = false;
    g.fillRect(0, 0, 319, 10, 1);
    g.fg = 15; g.text(4, 2, 'ELECTRANOID V1.11s - Pixel Painters');
    g.fg = 7; g.text(4, 16, 'For detailed ordering information, please run ORDER.EXE');
    g.fg = 7; g.text(4, 40, 'C:\\>');
    g.fg = 8; g.text(4, 180, 'Click or press a key to play again.');
    sys.flushKeys();
    sys.btnLeft = false;
    for (;;) {
      if (sys.keyPressed() || sys.btnLeft) break;
      yield sys.clock + 50;
    }
    sys.btnLeft = false; sys.flushKeys();
    yield* this.main();
  }
}
