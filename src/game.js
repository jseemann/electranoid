// Port of the gameplay code segment (0451) of ENOID.EXE.
// Function and variable comments give the original addresses so the
// port can be checked against the disassembly line by line.

import { Sprite } from './gfx.js';
import { Picture } from './res.js';
import { themeLevel } from './xmas.js';

// new-life launch: the ball starts at this fraction of its speed and ramps
// back to normal over this many frames (about 70 a second)
const RAMP_START = 0.5;
const RAMP_FRAMES = 250;

const pad3 = n => String(n).padStart(3, '0');

export class Game {
  constructor(app) {
    this.app = app; this.g = app.gfx; this.sys = app.sys; this.res = app.res; this.snd = app.snd;
    this.ds = app.ds;
    this.spr = app.spr;              // sprite table [0x58e]
    this.ballSpr = app.ballSpr;      // [0x17de + 32*i]
    this.powerSpr = [];              // [0x193e + 32*i]
    const ds = this.ds;
    this.tblXPer = ds.words(0x4a, 10); this.tblYPer = ds.words(0x5e, 10); this.tblXDir = ds.words(0x72, 10);
    this.digitRects = []; for (let i = 0; i < 10; i++) this.digitRects.push(ds.words(0x86 + i * 8, 4));
    this.doorX = ds.words(0xd6, 4); this.doorX2 = ds.words(0xde, 4); this.enemyH = ds.words(0xe6, 20);
    // balls (6 slots: 0..2 player, 3..5 enemy shots)
    const a6 = () => new Int32Array(6);
    this.bActive = a6(); this.bStuck = a6(); this.bx = a6(); this.by = a6(); this.bdx = a6(); this.bdy = a6();
    this.bxc = a6(); this.byc = a6(); this.bxp = a6(); this.byp = a6(); this.bSpd = a6(); this.bAng = a6();
    this.bOff = a6(); this.bType = a6(); this.bOx = a6(); this.bOy = a6(); this.bPass = a6();
    // enemies (4 slots, two used)
    const a4 = () => new Int32Array(4);
    this.eActive = a4(); this.eType = a4(); this.ex = a4(); this.ey = a4(); this.eState = a4(); this.eMc = a4(); this.eMp = a4();
    this.eDx = a4(); this.eXc = a4(); this.eXp = a4(); this.eYc = a4(); this.eYp = a4(); this.eDying = a4(); this.eFrame = a4();
    this.eFc = a4(); this.eFp = a4(); this.eHits = a4(); this.ePts = a4(); this.eWas = a4();
    // smoke puffs (7 slots)
    const a7 = () => new Int32Array(7);
    this.sActive = a7(); this.sFrame = a7(); this.sCnt = a7(); this.sx = a7(); this.sy = a7();
    this.map = new Uint8Array(238);   // [1ba6] block ids, column*17+row
    this.hits = new Uint8Array(238);  // [1c94]
    this.score = 0; this.level = 0; this.lives = 3; this.livesShown = 0;
    this.demo = false;
  }

  random(n) { return this.sys.random(n); }
  sfx(addr, arg) { this.snd.call(addr, arg); }
  get mouseX() { return this.app.mouseX; }
  set mouseX(v) { this.app.mouseX = v; }

  // ---------------------------------------------------------------------
  // 0451:0E77 load play graphics and cut sprites
  loadPlaySprites() {
    const g = this.g, app = this.app;
    app.loadLevel(this.level);
    app.loadSPF('PLAYWIN.SPF', 3);
    g.store(3, 1);
    const drop = app.openPicture('PLAYDROP.MPF');
    drop.decodeInto(g.pages[3]); g.store(3, 2);
    drop.decodeInto(g.pages[3]); g.store(3, 3);
    app.loadSPF('PLAYPCS.SPF', 3);
    g.setPalette(app.lastPalette);
    app.shadowPalette();
    g.buildGrayMap(0x94);
    app.clearSprites();
    for (const s of app.playGrabs) {
      if (s.src === 'PLAYPCS2.SPF') continue;
      if (s.src === 'PLAYPCS.SPF') app.grab(s.id, 3, s.x, s.y, s.x + s.w - 1, s.y + s.h - 1);
    }
    // 0451:11E8 power ball frames, captured with getImage
    g.setPage(3);
    this.powerSpr = [];
    for (let i = 0; i <= 13; i++) this.powerSpr.push(g.getImage(199, i * 8 + 22, 203, i * 8 + 26));
    app.loadSPF('PLAYPCS2.SPF', 3);
    for (const s of app.playGrabs) if (s.src === 'PLAYPCS2.SPF') app.grab(s.id, 3, s.x, s.y, s.x + s.w - 1, s.y + s.h - 1);
    g.setPage(3);
    for (let i = 0; i <= 9; i++) this.ballSpr[i + 1] = g.getImage(i * 6 + 0xe6, 1, i * 6 + 0xea, 5);
    for (let i = 0; i <= 9; i++) app.grab(0x128 + i, 3, 0xa9, i * 12 + 0x2b, 0xc5, i * 12 + 0x35);
    this.paddleSprite = 0x1e;
    app.loadSPF('PLAYFRM.SPF', 1);
    g.setPage(1);
    g.shadowRect(4, 0x7c, 0x3a, 0x80);
    g.shadowRect(4, 0x7c, 9, 0xc3);
    g.shadowRect(4, 4, 7, 0x77);
    g.shadowRect(4, 4, 0x3a, 7);
    app.grab(0x0b, 1, 4, 0x7c, 0x3a, 0xc3);
    this.panel(0, 0);
    g.store(1, 0);
    this.g.shadowMin = 0x78;
  }

  // 0451:0106 read LEVELnnn.RMP
  readLevel(n) { this.map.set(themeLevel(n, this.res.level(n))); }

  // 0451:0552 bottom-left panel with the paddle drop tube
  panel(a, b) {
    const g = this.g, spr = this.spr;
    g.bg = 0xff;
    g.setClip(4, 0x7c, 0x3a, 0xc3);
    g.draw(4, 0x7c, spr[11], 0);
    g.draw(0x22, a + 0x6d + 3, spr[0], 3);
    g.draw(0x31, a + 0x6d + 3, spr[0], 3);
    g.draw(b - 0x1c + 3, 0xba, spr[1], 3);
    const n = this.livesShown - 1;
    for (let i = 0; i <= n; i++) {
      const off = (i === 0 && b > 0xc && a > 0) ? b - 0xc : 0;
      g.draw(off + 0x1d, 0xc3 - i * 9 - 0x13 + a + 3, spr[this.paddleSprite], 3);
    }
    g.draw(0x1f, a + 0x6d, spr[0], 0);
    g.draw(0x2e, a + 0x6d, spr[0], 0);
    g.shadowRect(0x18, 0x7c, 0x32, 0x7e);
    for (let i = 0; i <= n; i++) {
      const off = (i === 0 && b > 0xc && a > 0) ? b - 0xc : 0;
      g.draw(off + 0x1a, 0xc3 - i * 9 - 0x13 + a, spr[this.paddleSprite], 1);
    }
    g.draw(b - 0x1c, 0xb7, spr[1], 1);
    g.resetClip();
  }

  // 0451:177C draw the play screen for the current level
  *drawPlayScreen() {
    const g = this.g, app = this.app;
    this.readLevel(this.level);
    g.restore(0, 1);
    g.setPage(1);
    this.panel(0, 0);
    app.loadSPF('BACK' + pad3(this.level % 10) + '.SPF', 2, false);
    g.copyRect(0x3f, 4, 0x13b, 0xc7, 2, 1);
    g.setPage(1);
    g.bg = 0xff;
    g.shadowRect(0x3f, 4, 0x42, 0xc7);
    g.shadowRect(0x3f, 4, 0x13b, 7);
    g.textGradient = false;
    app.setFont('stop');
    g.fg = 0;
    g.textCentered(0x21, 0x0e, 'Score'); g.textCentered(0x21, 0x2e, 'Level'); g.textCentered(0x21, 0x4e, 'Paddles');
    g.setGradient(0x0e, -1);
    g.textCentered(0x1f, 0x0c, 'Score'); g.textCentered(0x1f, 0x2c, 'Level'); g.textCentered(0x1f, 0x4c, 'Paddles');
    g.textGradient = false;
    g.copyRect(4, 4, 0x3a, 0x77, 1, 5);
    this.numberFont();
    this.drawLevelNo(false);
    this.drawScore(false);
    this.drawPaddles(false, false);
    g.copyPage(1, 3);
    g.grayRect(4, 0x7c, 0x3a, 0xc3);
    if (!this.firstShown) {
      g.grayRect(4, 4, 0x3a, 0x77);
      g.draw(0x1a, 9, this.spr[0xc2], 1);
    }
  }

  // 0451:147F
  numberFont() { this.app.setFont('stop'); this.g.setGradient(0x10, 2); this.g.textGradient = false; }

  // 0451:1497 score display
  drawScore(show) {
    const g = this.g;
    const save = [g.cx1, g.cy1, g.cx2, g.cy2];
    g.setClip(0, 0, 319, 199);
    g.setPage(1);
    g.copyRectW(4, 0x1a, 0x39, 0x23, 5, 1);
    const s = String(this.score);
    g.fg = 0; g.textGradient = false;
    g.textCentered(0x21, 0x1c, s);
    g.textGradient = true;
    g.textCentered(0x1f, 0x1a, s);
    if (show) g.copyRectW(4, 0x1a, 0x39, 0x23, 1, 0);
    g.setClip(...save);
  }
  // 0451:1556 level display
  drawLevelNo(show) {
    const g = this.g;
    const save = [g.cx1, g.cy1, g.cx2, g.cy2];
    g.setClip(0, 0, 319, 199);
    g.setPage(1);
    g.copyRectW(4, 0x3a, 0x39, 0x43, 5, 1);
    const s = String(this.level + 1);
    g.fg = 0; g.textGradient = false;
    g.textCentered(0x21, 0x3c, s);
    g.textGradient = true;
    g.textCentered(0x1f, 0x3a, s);
    if (show) g.copyRectW(4, 0x3a, 0x39, 0x43, 1, 0);
    g.setClip(...save);
  }
  // 0451:161C paddles left display
  drawPaddles(extra, show) {
    const g = this.g;
    const save = [g.cx1, g.cy1, g.cx2, g.cy2];
    g.setClip(0, 0, 319, 199);
    g.setPage(1);
    g.bg = 0xff;
    g.copyRectW(4, 0x5b, 0x39, 0x71, 5, 1);
    const n = this.lives + (extra ? 1 : 0);
    let x = 0x3a - 0x14, y = 0x6b;
    for (let i = 1; i <= n; i++) {
      g.draw(x + 2, y + 2, this.spr[0x19], 3);
      y -= 8; if (y < 0x5b) { y = 0x6b; x = 8; }
    }
    x = 0x26; y = 0x6b;
    for (let i = 1; i <= n; i++) {
      g.draw(x, y, this.spr[0x19], 1);
      y -= 8; if (y < 0x5b) { y = 0x6b; x = 8; }
    }
    if (show) g.copyRectW(4, 0x5b, 0x39, 0x71, 1, 0);
    g.setClip(...save);
  }

  // 0451:0CB0 draw the blocks of the level
  drawBlocks() {
    const g = this.g;
    this.hits.fill(1);
    g.setPage(2);
    g.bg = 0xff;
    g.clearPage();
    g.setClip(0x3f, 4, 0x13b, 0xc7);
    let y = 0xd;
    for (let row = 0; row <= 0x10; row++) {
      let x = 0x40;
      for (let col = 0; col <= 0xd; col++) {
        const i = col * 17 + row, v = this.map[i];
        if (v > 0) {
          const id = v === 0xe ? 0x132 : v + 0xc - 1;
          g.setPage(2);
          g.fillRect(x, y, x + 0x10, y + 6, i);
          g.setPage(1);
          g.draw(x + 3, y + 3, this.spr[id], 3);
          g.draw(x, y, this.spr[id], 0);
        }
        if (v === 0xb) this.hits[i] = 2;
        else if (v === 0xc) this.hits[i] = 3;
        else if (v === 0xd) this.hits[i] = 0xff;
        x += 0x12;
      }
      y += 8;
    }
    g.resetClip();
    g.copyRect(0x3a, 0, 0x13f, 0xc7, 1, 5);
  }

  // ---------------------------------------------------------------------
  // 0451:0161 window slide-open effect (used for the level panel)
  *slideOpen(x1, y1, x2, y2, speed) {
    const g = this.g, sys = this.sys;
    g.setClip(x1, y1, x2, y2);
    g.setPage(1);
    this.snd.call(0x146);
    for (let y = y2; y >= y1 - 5; y--) {
      sys.resetTimer(0);
      g.copyRect(x1, y, x2, y + 5, 3, 1);
      g.shadowRect(x1 + 5, y, x2, y + 4);
      g.copyRect(x1, y, x2, y + 5, 1, 0);
      while (sys.timer(0) < speed && !sys.shift) yield sys.clock + 1;
    }
    this.snd.call(0x135); this.snd.call(0x1fd);
    yield* sys.delay(0xfa);
    g.resetClip();
  }
  // 0451:0239 slide-close
  *slideClose(x1, y1, x2, y2, speed) {
    const g = this.g, sys = this.sys;
    g.setClip(x1, y1, x2, y2);
    g.setPage(1);
    this.snd.call(0x146);
    for (let y = y1 - 5; y <= y2; y++) {
      sys.resetTimer(0);
      g.copyRect(x1, y, x2, y, 3, 1);
      g.grayRect(x1, y, x2, y);
      g.shadowRect(x1 + 5, y + 1, x2, y + 4);
      g.copyRect(x1, y, x2, y + 5, 1, 0);
      while (sys.timer(0) < speed && !sys.shift) yield sys.clock + 1;
    }
    this.snd.call(0x135); this.snd.call(0x1fd);
    yield* sys.delay(0xfa);
    g.resetClip();
  }
  // 0451:031D / 03C7 drop-tube shutter animation (sprites 2..9)
  *tubeOpen() {
    const g = this.g, sys = this.sys;
    this.snd.call(0x157);
    for (let i = 0; i <= 7; i++) {
      sys.resetTimer(0);
      for (const p of [0, 3, 1]) { g.setPage(p); g.draw(0x3b, 0xb6, this.spr[i + 2], 0); }
      while (sys.timer(0) <= 0x32) yield sys.clock + 1;
    }
    this.snd.call(0x221); this.snd.call(0x135);
  }
  *tubeClose() {
    const g = this.g, sys = this.sys;
    this.snd.call(0x157);
    for (let i = 7; i >= 0; i--) {
      sys.resetTimer(0);
      for (const p of [0, 3, 1]) { g.setPage(p); g.draw(0x3b, 0xb6, this.spr[i + 2], 0); }
      while (sys.timer(0) <= 0x32) yield sys.clock + 1;
    }
    this.snd.call(0x221); this.snd.call(0x135);
  }

  // 0451:0471 the "ELECTRANOID" banner slides out of the score panel
  *bannerSlide() {
    const g = this.g, sys = this.sys;
    g.setClip(4, 4, 0x3a, 0x77);
    g.setPage(1);
    g.bg = 0xff;
    this.snd.call(0x146);
    for (let y = 0x3a; y >= 0; y--) {
      sys.resetTimer(1);
      g.copyRect(4, 4, 0x3a, 0x77, 3, 1);
      g.grayRect(3, 4, y, 0x77);
      g.shadowRect(y + 1, 4, y + 3, 0x77);
      g.draw(y - 0x20, 9, this.spr[0xc2], 1);
      g.copyRect(4, 4, 0x3a, 0x77, 1, 0);
      while (sys.timer(1) <= 0x28 && !sys.shift) yield sys.clock + 1;
    }
    this.snd.call(0x1fd); this.snd.call(0x135);
    g.copyRect(4, 4, 0x3a, 0x77, 1, 0);
    g.copyRect(4, 4, 0x3a, 0x77, 1, 3);
    g.resetClip();
  }

  // 0451:070E a paddle drops down the tube (stack shuffles)
  *paddleDrop(n) {
    const g = this.g, sys = this.sys;
    this.snd.call(0x168);
    g.bg = 0xff;
    g.setPage(1);
    const y1 = 0xc3 - n * 9 - 0x13 - 3, y2 = y1 + 0xf;
    g.setClip(4, y1, 0x3a, y2);
    for (let k = -0x30; k <= 0; k++) {
      sys.resetTimer(0);
      g.copyRect(4, y1, 0x3a, y2, 3, 1);
      const f = k > -9 ? (k + 9) >> 1 : 0;
      g.draw(k + 0x1d, y1 + 6, this.spr[this.paddleSprite], 3);
      g.draw(k + 4 - 1, y1 + 3, this.spr[f + 0x128], 3);
      g.cy1 += 4; g.cy2 -= 4;
      g.draw(0x1f, 0x6d, this.spr[0], 0);
      g.draw(0x2e, 0x6d, this.spr[0], 0);
      g.cy1 -= 4; g.cy2 += 4;
      g.draw(k + 0x1a, y1 + 3, this.spr[this.paddleSprite], 1);
      g.draw(k + 4 - 4, y1, this.spr[f + 0x128], 1);
      g.copyRect(4, y1, 0x3a, y2, 1, 0);
      while (sys.timer(0) <= 0x19 && !sys.shift) yield sys.clock + 1;
    }
    g.copyRect(4, y1, 0x3a, y2, 3, 1);
    g.draw(0x1d, y1 + 6, this.spr[this.paddleSprite], 3);
    g.cy1 += 4; g.cy2 -= 4;
    g.draw(0x1f, 0x6d, this.spr[0], 0); g.draw(0x2e, 0x6d, this.spr[0], 0);
    g.cy1 -= 4; g.cy2 += 4;
    g.draw(0x1a, y1 + 3, this.spr[this.paddleSprite], 1);
    g.copyRect(4, y1, 0x3a, y2, 1, 3);
    this.snd.call(0x209); this.snd.call(0x135);
    yield* sys.delay(0x15e);
    this.snd.call(0x168);
    for (let k = 0; k >= -0x30; k--) {
      sys.resetTimer(0);
      g.copyRect(4, y1, 0x3a, y2, 3, 1);
      const f = k > -9 ? (k + 9) >> 1 : 0;
      g.draw(k + 4 - 1, y1 + 3, this.spr[f + 0x12d], 3);
      g.draw(k + 4 - 4, y1, this.spr[f + 0x12d], 1);
      g.copyRect(4, y1, 0x3a, y2, 1, 0);
      while (sys.timer(0) <= 0x19 && !sys.shift) yield sys.clock + 1;
    }
    g.copyRect(4, y1, 0x3a, y2, 1, 3);
    g.resetClip();
    this.snd.call(0x209);
    yield* sys.delay(0x15e);
  }

  // 0451:0A31 put the next paddle into play
  *serve() {
    const g = this.g, sys = this.sys;
    this.paddleSprite = 0x1e;
    yield* this.slideOpen(4, 0x7c, 0x3a, 0xc3, 0x19);
    g.setPage(1);
    while (this.livesShown < this.lives) { yield* this.paddleDrop(this.livesShown); this.livesShown++; }
    this.snd.call(0x179);
    for (let i = 1; i <= 9; i++) {
      sys.resetTimer(0);
      g.setPage(1);
      this.panel(i, 0);
      g.copyRect(4, 0x7c, 0x3a, 0xc3, 1, 0);
      while (sys.timer(0) <= 0x32 && !sys.shift) yield sys.clock + 1;
    }
    this.snd.call(0x215);
    yield* sys.delay(0xfa);
    yield* this.tubeOpen();
    yield* sys.delay(0xfa);
    this.snd.call(0x135);
    for (let i = 1; i <= 0x13; i++) {
      sys.resetTimer(0);
      g.setPage(1);
      this.panel(9, i);
      if (i < 0x13) {
        g.copyRect(4, 0x7c, 0x3a, 0xc3, 1, 0);
        while (sys.timer(0) <= (0x13 - i) * 2 && !sys.shift) yield sys.clock + 1;
      }
    }
    this.snd.call(0xe0);
    g.setPage(1);
    for (let i = 0; i <= 0x8e; i++) {
      sys.resetTimer(0);
      g.copyRect(i + 0x3a - 0x1a, 0xb9, i + 0x3a + 4, 0xc3, 3, 1);
      g.draw(i + 0x3a - 0x19 + 3, 0xbc, this.spr[this.paddleSprite], 3);
      g.draw(i + 0x3a - 0x19, 0xb9, this.spr[this.paddleSprite], 1);
      g.copyRect(i + 0x3a - 0x1a, 0xb9, i + 0x3a + 4, 0xc3, 1, 0);
      while (sys.timer(0) <= (i >> 3) && !sys.shift) yield sys.clock + 1;
    }
    this.px = 0xaf; this.pxPrev = this.px;
    this.lives--;
    this.livesShown = this.lives;
    for (let i = 0x12; i >= 1; i--) {
      sys.resetTimer(0);
      this.panel(0, i);
      g.copyRect(4, 0x7c, 0x3a, 0xc3, 1, 0);
      while (sys.timer(0) <= (0x12 - i) * 2 && !sys.shift) yield sys.clock + 1;
    }
    g.copyRect(4, 0x7c, 0x3a, 0xc3, 1, 3);
    yield* this.tubeClose();
    yield* this.slideClose(4, 0x7c, 0x3a, 0xc3, 0x19);
    g.copyRect(4, 0x7c, 0x3a, 0xc3, 0, 5);
  }

  // ---------------------------------------------------------------------
  // 0451:1903 paddle width/height from its sprite
  paddleSize() {
    const s = this.spr[this.paddleSprite];
    this.pw = s ? s.w : 27; this.ph = s ? s.h : 5;
  }

  // 0451:1936 set ball angle
  setAngle(i, a) {
    this.bAng[i] = a;
    this.bxp[i] = this.tblXPer[a]; this.byp[i] = this.tblYPer[a]; this.bdx[i] = this.tblXDir[a]; this.bdy[i] = -1;
  }
  bounceSame(i) { this.setAngle(i, this.bAng[i]); }                                  // 196B
  sliceLeft(i) { let a = this.bAng[i]; if (a < 5) a = 9 - a; this.setAngle(i, a); }    // 1979
  sliceRight(i) { let a = this.bAng[i]; if (a > 4) a = 9 - a; this.setAngle(i, a); }   // 1993
  // 19AD / 19DE nudge the angle by one step at random
  nudge(i) {
    const r = this.random(2);
    let a = this.bAng[i];
    if (r !== 0 && a !== 9) a++;
    else if (a === 0) a++;
    else a--;
    this.setAngle(i, a);
  }
  playerBalls() { return (this.bActive[0] ? 1 : 0) + (this.bActive[1] ? 1 : 0) + (this.bActive[2] ? 1 : 0); } // 1A0F

  // 0451:1A2A maybe release a pellet from a destroyed block
  dropPellet(x, y) {
    if (this.pellet || this.morphing) return;
    for (let tries = 1; tries <= 3; tries++) {
      const r = this.random(100);
      let t;
      if (r <= 9) t = 0; else if (r <= 0x16) t = 1; else if (r <= 0x19) t = 2; else if (r <= 0x24) t = 3;
      else if (r <= 0x27) t = 4; else if (r <= 0x30) t = 5; else if (r <= 0x3a) t = 6; else if (r <= 0x45) t = 7;
      else if (r <= 0x4e) t = 8; else if (r <= 0x56) t = 9; else t = 10;
      this.pelletType = t;
      const ps = this.paddleSprite;
      let skip = false;
      switch (t) {
        case 0: skip = ps === 0xaf || ps === 0xb0; break;
        case 1: skip = this.bSpd[0] === 1; break;
        case 2: skip = this.lives >= 5; break;
        case 3: skip = ps === 0x92; break;
        case 4: skip = this.exitOpen || this.exitAnim; break;
        case 5: skip = this.power; break;
        case 6: skip = this.playerBalls() > 1; break;
        case 7: skip = ps === 0x23; break;
        case 8: skip = ps === 0xa0 || ps === 0xa1; break;
        case 9: skip = this.bSpd[0] === 3; break;
        case 10: skip = ps === 0x19; break;
      }
      if (skip) continue;
      if (t === this.pelletLast) continue;
      this.pellet = true; this.pelletLast = t;
      this.pelX = x + 2; this.pelY = y + 2;
      this.pelBase = t * 10; this.pelFrame = 0; this.pelCnt = 1; this.pelPer = 2;
      return;
    }
  }

  // 0451:1C3C start a smoke puff
  puff(x, y) {
    for (let i = 0; i < 7; i++) if (!this.sActive[i]) {
      this.sActive[i] = 1; this.sFrame[i] = 0; this.sx[i] = x; this.sy[i] = y; this.sCnt[i] = 1; return;
    }
  }

  // 0451:1C7A re-cast block shadows into a cleared rectangle
  recastShadows(x1, y1, x2, y2) {
    const g = this.g;
    if (x1 < g.cx1) x1 = g.cx1; if (y1 < g.cy1) y1 = g.cy1;
    if (x2 > g.cx2) x2 = g.cx2; if (y2 > g.cy2) y2 = g.cy2;
    if (x1 > x2 || y1 > y2) return;
    const b = g.buf, sm = g.shadowMin;
    for (let y = y1; y <= y2 - 3; y++) for (let x = x1; x <= x2 - 3; x++) {
      const i = y * 320 + x;
      if (b[i] < sm) b[i + 0x3c3] |= 0x80;
    }
  }

  // 0451:1CE3 an enemy ball recolors a block
  recolor(id, kind) {
    const col = Math.floor(id / 17), row = id % 17;
    const v = kind + 0xb;
    if (this.map[id] === v || this.map[id] === 0xd) return;
    this.map[id] = v;
    this.hits[id] = (kind + 2) & 3;
    const sid = kind === 3 ? 0x132 : 0xc + v - 1;
    const x = col * 0x12 + 0x40, y = row * 8 + 0xd;
    for (const p of [0, 5, 1]) { this.g.setPage(p); this.g.draw(x, y, this.spr[sid], 0); }
  }

  // 0451:1DB7 a ball (or laser/missile) hits block `id`
  hitBlock(id) {
    const g = this.g;
    this.fDestroyed = false;
    const t = this.collType;
    if (t !== 0 && t !== 2) {
      if (t === 3) { this.recolor(id, 3); this.fBlockHit = true; }
      else if (t === 4) { this.recolor(id, 0); this.fBlockHit = true; }
      else if (t === 5) { this.recolor(id, 1); this.fBlockHit = true; }
      else this.fWall = true;
      return;
    }
    const col = Math.floor(id / 17), row = id % 17;
    if (this.map[id] === 0xe) {
      if (t !== 2) { this.fBlockHit = true; return; }
    } else if (t === 2) { this.fWall = true; return; }
    if (this.hits[id] === 0xff) { this.fBlockHit = true; return; }
    this.hits[id] = (this.hits[id] - 1) & 0xff;
    if (this.hits[id] !== 0) {
      if (!this.power && !this.fPierce) { this.fBlockHit = true; return; }
      this.hits[id] = 0;
    }
    this.fBreak = true;
    const x = col * 0x12 + 0x40, y = row * 8 + 0xd;
    g.setPage(2);
    g.fillRect(x, y, x + 0x10, y + 6, 0xff);
    g.copyRect(x, y, x + 0x10, y + 6, 3, 1);
    g.setPage(1);
    g.unshadowRect(x + 3, y + 3, x + 0x13, y + 9);
    this.recastShadows(x - 3, y - 3, x + 0x10, y + 6);
    g.copyRect(x, y, x + 0x13, y + 9, 1, 5);
    g.copyRect(x, y, x + 0x13, y + 9, 1, 0);
    g.setPage(1);
    const v = this.map[id];
    this.score += v === 0xb ? 0x32 : v === 0xc ? 0x4b : 0x19;
    this.map[id] = 0;
    if (v < 0xb) this.dropPellet(x, y);
    this.fDestroyed = true;
  }

  // 0451:1F4F ball/block collision using the collision page
  ballBlocks(i) {
    this.collType = this.bType[i];
    let hit = false;
    const pg = this.g.pages[2];
    let top = false, left = false, right = false, bottom = false;
    for (;;) {
      const di = this.by[i] * 320 + this.bx[i];
      const t = this.collType;
      const keepDir = () => t !== 2 && this.power && this.fDestroyed;
      let c;
      if (!top) {
        top = true;
        if ((c = pg[di + 1]) < 0xee || (c = pg[di + 2]) < 0xee || (c = pg[di + 3]) < 0xee) {
          this.hitBlock(c); hit = true; if (!keepDir() && this.bdy[i] < 0) this.bdy[i] = -this.bdy[i]; continue;
        }
      }
      if (!left) {
        left = true;
        if ((c = pg[di + 0x140]) < 0xee || (c = pg[di + 0x280]) < 0xee || (c = pg[di + 0x3c0]) < 0xee) {
          this.hitBlock(c); hit = true;
          if (!keepDir() && this.bdx[i] < 0) { this.bdx[i] = -this.bdx[i]; this.bAng[i] = 9 - this.bAng[i]; }
          continue;
        }
      }
      if (!right) {
        right = true;
        if ((c = pg[di + 0x144]) < 0xee || (c = pg[di + 0x284]) < 0xee || (c = pg[di + 0x3c4]) < 0xee) {
          this.hitBlock(c); hit = true;
          if (!keepDir() && this.bdx[i] >= 0) { this.bdx[i] = -this.bdx[i]; this.bAng[i] = 9 - this.bAng[i]; }
          continue;
        }
      }
      if (!bottom) {
        bottom = true;
        if ((c = pg[di + 0x501]) < 0xee || (c = pg[di + 0x502]) < 0xee || (c = pg[di + 0x503]) < 0xee) {
          this.hitBlock(c); hit = true; if (!keepDir() && this.bdy[i] >= 0) this.bdy[i] = -this.bdy[i]; continue;
        }
      }
      break;
    }
    if (hit) { this.bxc[i] = 1; this.byc[i] = 1; }
    this.collType = 0;
  }

  // 0451:2114 does point (x,y) hit an enemy?
  hitEnemy(x, y) {
    this.fEnemyHit = false;
    for (let e = 0; e < 2; e++) {
      if (!this.eActive[e] || this.eDying[e]) continue;
      const h = this.enemyH[this.eType[e]];
      if (x >= this.ex[e] && x <= this.ex[e] + 0x10 && y >= this.ey[e] && y <= this.ey[e] + h) {
        this.fEnemyHit = true; this.fEnemySfx = true;
        if (this.fPierce || --this.eHits[e] === 0) {
          this.eDying[e] = 1;
          if (this.hitByType === 0) this.score += this.ePts[e];
        } else this.puff(this.ex[e] + 4, this.ey[e] + 3);
      }
    }
    this.hitByType = 0;
  }

  // 0451:2219 laser shots vs blocks and enemies
  laserHits() {
    const pg = this.g.pages[2];
    for (const side of [0, 1]) {
      if (!(side ? this.laserR : this.laserL)) continue;
      const x = side ? this.laserXR : this.laserXL;
      let di = this.laserY * 320 + x;
      let c = pg[di];
      if (c === 0xff) { c = pg[++di]; if (c === 0xff) c = pg[++di]; }
      if (c !== 0xff) { this.hitBlock(c); if (side) this.laserR = 0; else this.laserL = 0; }
    }
    if (this.laserL) { this.hitEnemy(this.laserXL + 1, this.laserY + 1); if (this.fEnemyHit) this.laserL = 0; }
    if (this.laserR) { this.hitEnemy(this.laserXR + 1, this.laserY + 1); if (this.fEnemyHit) this.laserR = 0; }
  }

  // 0451:22CA missile vs blocks and enemies
  missileHits() {
    this.fPierce = true;
    this.fMissileDone = false;
    const pg = this.g.pages[2];
    let di = this.misY * 320 + this.misX + 2;
    let c = pg[di];
    if (c !== 0xff) { this.hitBlock(c); if (!this.fDestroyed) this.fMissileDone = true; }
    di += 2;
    c = pg[di];
    if (c !== 0xff) { this.hitBlock(c); if (!this.fDestroyed) this.fMissileDone = true; }
    if (!this.fMissileDone) { this.hitEnemy(this.misX + 3, this.misY); if (this.fEnemyHit) this.fMissileDone = true; }
    this.fPierce = false;
  }

  // ----- pellet effects (234E..253B) ----------------------------------------
  pelFast() { this.paddleSprite = 0x1e; for (let i = 0; i < 3; i++) if (this.bSpd[i] !== 1) this.bSpd[i]--; }
  pelSlow() { this.paddleSprite = 0x1e; for (let i = 0; i < 3; i++) if (this.bSpd[i] !== 3) this.bSpd[i]++; }
  resetSpeed() { for (let i = 0; i < 3; i++) this.bSpd[i] = 2; }
  pelCatch() { this.paddleSprite = 0x92; }
  pelPlus() {
    this.morphing = true; this.morphSpr = 1; this.morphX = -1;
    if (this.paddleSprite === 0x19) this.morphTarget = 0x1e;
    else { this.paddleSprite = 0x1e; this.morphTarget = 0x23; }
  }
  pelMinus() {
    this.morphing = true; this.morphSpr = -1; this.morphX = 1;
    if (this.paddleSprite === 0x23) this.morphTarget = 0x1e;
    else { this.paddleSprite = 0x1e; this.morphTarget = 0x19; }
  }
  toMissile() { this.morphing = true; this.morphSpr = 1; this.paddleSprite = 0x93; this.morphX = 0; this.morphTarget = 0xa0; }
  toLaser() { this.morphing = true; this.morphSpr = 1; this.paddleSprite = 0xa2; this.morphX = 0; this.morphTarget = 0xaf; }
  fromMissile() { this.morphing = true; this.morphSpr = -1; this.paddleSprite = 0xa0; this.morphX = 0; this.morphTarget = 0x93; }
  fromLaser() { this.morphing = true; this.morphSpr = -1; this.paddleSprite = 0xaf; this.morphX = 0; this.morphTarget = 0xa2; }
  pelDivide() {
    this.paddleSprite = 0x1e;
    this.bActive[0] = this.bActive[1] = this.bActive[2] = 1;
    this.bStuck[1] = 0;
    this.bx[1] = this.bx[2] = this.bx[0]; this.by[1] = this.by[2] = this.by[0];
    for (const i of [0, 1, 2]) { this.bxc[i] = 1; this.byc[i] = 1; this.bPass[i] = 1; }
    this.bSpd[1] = this.bSpd[2] = this.bSpd[0];
    const a = this.bAng[0];
    let up = a + 1, dn = a - 1;
    if (up >= 10) up = 7;
    if (dn < 0) dn = 2;
    this.setAngle(1, up); this.setAngle(2, dn);
    this.bdy[1] = this.bdy[2] = this.bdy[0];
  }
  pelPower() {
    this.paddleSprite = 0x1e; this.fPierceAll = true;
    this.power = true; this.powerFrame = 0; this.powerPer = 1; this.powerCnt = 1;
  }
  releaseStuck() { for (let i = 0; i < 6; i++) this.bStuck[i] = 0; }   // 253C
  openExit() {                                                            // 2550
    this.exitAnim = true; this.exitOpen = false; this.exitFrame = 2; this.exitTarget = 9;
    this.snd.call(0x157);
    this.sys.resetTimer(4);
  }

  // 0451:2573 apply a pellet (or 0x63 = turn back into the plain paddle)
  applyPellet(t) {
    this.paddleVisible = 1;
    this.sys.resetTimer(2);
    if (t < 0) {
      if (![0x19, 0x23, 0xaf, 0xa0, 0xb0, 0xa1].includes(this.paddleSprite)) this.paddleSprite = 0x1e;
      return;
    }
    this.power = false; this.fPierceAll = false;
    this.releaseStuck();
    const ps = this.paddleSprite;
    if (ps === 0x19) { this.pelPlus(); this.morphPellet = t; return; }
    if (ps === 0x23) { this.pelMinus(); this.morphPellet = t; return; }
    if (ps === 0xaf || ps === 0xb0) { this.fromLaser(); this.morphPellet = t; return; }
    if (ps === 0xa0 || ps === 0xa1) { this.fromMissile(); this.morphPellet = t; return; }
    if (ps === 0x92) this.paddleSprite = 0x1e;
    this.morphPellet = -1;
    switch (t) {
      case 0: this.toLaser(); break;
      case 1: this.pelFast(); break;
      case 2: this.lives++; this.drawPaddles(true, true); this.paddleSprite = 0x1e; break;
      case 3: this.pelCatch(); break;
      case 4: this.openExit(); break;
      case 5: this.pelPower(); break;
      case 6: this.pelDivide(); break;
      case 7: this.pelPlus(); break;
      case 8: this.toMissile(); break;
      case 9: this.pelSlow(); break;
      case 10: this.pelMinus(); break;
      case 0x63: this.paddleSprite = 0x1e; break;
    }
  }

  // 0451:26C4 an enemy comes out of the hatch
  spawnEnemy() {
    let e, other;
    if (!this.eActive[0]) { e = 0; other = 1; this.eActive[0] = 1; }
    else if (!this.eActive[1]) { e = 1; other = 0; this.eActive[1] = 1; }
    else return;
    if (this.random(10) <= this.level && !this.demo) this.eType[e] = this.random(10) + 10;
    else this.eType[e] = this.random(6) + 10;
    if (this.eType[e] === 0xc) {
      if (this.demo || (this.bActive[3] && this.bType[3] === 3) || (this.bActive[4] && this.bType[4] === 3) ||
          (this.eActive[other] && this.eType[other] === 0xc)) this.eType[e] = 0xd;
    }
    const r2 = this.random(2), r3 = this.random(3);
    this.eDying[e] = 0; this.eFrame[e] = 0; this.eFc[e] = 4; this.eFp[e] = 4; this.eHits[e] = 3;
    this.eDx[e] = r2 === 0 ? -1 : r2; this.ePts[e] = 0xfa;
    this.ex[e] = this.doorL + 1; this.ey[e] = -0x19; this.eState[e] = 0; this.eMc[e] = 1;
    let mp = 2;
    if (this.eType[e] >= 0x10) { this.ePts[e] = 0x1f4; mp = 1; }
    this.eMp[e] = mp; this.eXc[e] = 1; this.eYc[e] = 1;
    if (r3 === 0) { this.eXp[e] = 1; this.eYp[e] = 3; }
    else if (r3 === 1) { this.eXp[e] = 1; this.eYp[e] = 1; }
    else { this.eXp[e] = 1; this.eYp[e] = 2; }
  }

  // 0451:284C hatch animation (drawn straight to the screen)
  hatchAnim() {
    const g = this.g;
    g.cy1 = 0;
    let f = this.doorFrame;
    if (!this.doorOpening) {
      if (--this.doorCnt === 0) {
        this.doorCnt = this.doorPer;
        f += this.doorStep; this.doorFrame = f;
        if (f === this.doorTarget) {
          if (this.doorFrame === 0) { this.door = false; this.snd.call(0x221); g.cy1 = 4; return; }
          this.doorOpening = true; this.doorFrame = 0; this.doorTarget = 9;
          this.spawnEnemy();
          this.snd.call(0x221);
        }
      }
      g.draw(this.doorL, 0, this.spr[f + 0xc3], 0);
    } else {
      if (--this.doorCnt === 0) {
        this.doorCnt = this.doorPer;
        this.doorFrame++;
        if (this.doorFrame > this.doorTarget) this.doorFrame = 0;
      }
      g.draw(this.doorL, 0, this.spr[this.doorFrame + 0xe7], 0);
    }
    g.cy1 = 4;
  }
  // 0451:290E
  hatchCopy() { const g = this.g; g.cy1 = 0; g.copyRectW(this.doorL, 0, this.doorR, 3, 1, 0); g.cy1 = 4; }
  // 0451:2934 close the hatch
  hatchClose() {
    this.doorOpening = false; this.doorFrame = 0x23; this.doorTarget = 0; this.doorStep = -1;
    this.snd.call(0x157);
  }

  // 0451:2953 draw one enemy (and its explosion)
  drawEnemy(e) {
    const g = this.g;
    if (this.eFrame[e] < 0xa) g.draw(this.ex[e], this.ey[e], this.spr[this.eType[e] + 0xf1], 6);
    if (this.eDying[e]) g.draw(this.ex[e], this.ey[e], this.spr[(this.eFrame[e] & 0xf) + 0x105], 1);
  }

  // 0451:29B4 an enemy above the paddle lets go of its ball
  enemyShoot(e) {
    const cx = this.ex[e] + 7, cy = this.ey[e] + 0xd;
    const pg = this.g.pages[2];
    const b = cy * 320 + cx;
    const w = o => pg[b + o] | (pg[b + o + 1] << 8);
    if (w(0) !== 0xffff || w(3) !== 0xffff || w(0x500) !== 0xffff || w(0x503) !== 0xffff) return;
    if (this.bActive[3] && this.bActive[4]) return;
    this.eType[e] -= 0xa;
    const type = this.eType[e] + 1;
    const i = this.bActive[3] ? 4 : 3;
    this.bType[i] = type; this.bActive[i] = 1; this.bStuck[i] = 0;
    this.bx[i] = cx; this.by[i] = cy; this.bxc[i] = 1; this.byc[i] = 1; this.bPass[i] = 1; this.bSpd[i] = 2;
    let a;
    if (this.eXp[e] === this.eYp[e]) a = 3; else a = 2;
    this.setAngle(i, a);
    this.bdy[i] = 1;
    if (this.eDx[e] < 0) { this.bAng[i] = 10 - this.bAng[i]; this.bdx[i] = -this.bdx[i]; }
  }

  // 0451:2A96 move and draw enemies
  enemies() {
    const g = this.g;
    g.cy1 = 0;
    for (let e = 0; e < 4; e++) {
      if (!this.eActive[e]) continue;
      let gone = false;
      if (--this.eMc[e] === 0) {
        this.eMc[e] = this.eMp[e];
        if (this.eState[e] === 0) {
          this.ey[e]++;
          if (this.ey[e] > 4) { this.eState[e] = 1; this.hatchClose(); }
        } else {
          if (--this.eXc[e] === 0) { this.ex[e] += this.eDx[e]; this.eXc[e] = this.eXp[e]; }
          if (--this.eYc[e] === 0) { this.ey[e]++; this.eYc[e] = this.eYp[e]; }
          if (this.ex[e] <= 0x3f || this.ex[e] >= 0x12a) { this.eDx[e] = -this.eDx[e]; this.eXc[e] = 1; }
          if (this.ey[e] > 0xca) { this.eActive[e] = 0; gone = true; }
        }
      }
      if (gone) continue;
      if (this.eDying[e] && --this.eFc[e] === 0) {
        this.eFc[e] = this.eFp[e];
        this.eFrame[e]++;
        this.eMp[e] = 2;
        if (this.eFrame[e] === 0xf) {
          this.eActive[e] = 0;
          if (this.eState[e] === 0 && this.doorOpening) this.hatchClose();
          continue;
        }
      }
      this.drawEnemy(e);
      if (!this.eActive[e] || this.eDying[e]) continue;
      if (this.eType[e] >= 0xa && this.ey[e] > 0x14 && this.ex[e] >= this.px - 0x11 && this.ex[e] <= this.px + this.pw) this.enemyShoot(e);
    }
    g.cy1 = 4;
  }

  // 0451:2BB3 copy enemies to screen
  enemiesToScreen() {
    const g = this.g; g.cy1 = 0;
    for (let e = 0; e < 4; e++) if (this.eWas[e]) g.copyRectW(this.ex[e] - 1, this.ey[e] - 1, this.ex[e] + 0x14, this.ey[e] + 0x13, 1, 0);
    g.cy1 = 4;
  }
  // 0451:2BF7 smoke puffs
  smoke() {
    for (let i = 0; i < 7; i++) {
      if (!this.sActive[i]) continue;
      if (--this.sCnt[i] === 0) {
        this.sFrame[i]++; this.sCnt[i] = 4;
        if (this.sFrame[i] === 8) { this.sActive[i] = 0; continue; }
      }
      this.g.draw(this.sx[i], this.sy[i], this.spr[this.sFrame[i] + 0x116], 1);
    }
  }
  smokeToScreen() {
    for (let i = 0; i < 7; i++) if (this.sActive[i]) this.g.copyRectW(this.sx[i], this.sy[i], this.sx[i] + 0xa, this.sy[i] + 8, 1, 0);
  }
  // 0451:2C8D the paddle itself rams enemies (no points)
  paddleRam() {
    this.fPierce = true;
    const save = this.score;
    this.hitEnemy(this.px, 0xb9);
    this.hitEnemy(this.px + this.pw, 0xb9);
    this.hitEnemy(this.px + (this.pw >> 1), 0xbb);
    this.hitEnemy(this.px, 0xbd);
    this.hitEnemy(this.px + this.pw, 0xbd);
    this.score = save;
    this.fPierce = false;
  }
  // 0451:2CEA keep slot 0 as the live player ball
  promoteBall() {
    if (this.bActive[0]) return;
    let j = this.bActive[1] ? 1 : this.bActive[2] ? 2 : 0;
    if (!j) return;
    this.bActive[j] = 0; this.bActive[0] = 1;
    for (const k of ['bStuck', 'bx', 'by', 'bdx', 'bdy', 'bxc', 'byc', 'bxp', 'byp', 'bPass', 'bSpd', 'bAng', 'bOff', 'bType', 'bOx', 'bOy']) this[k][0] = this[k][j];
  }

  // ---------------------------------------------------------------------
  // 0451:2D8E one frame of play
  *frame() {
    const g = this.g, sys = this.sys, spr = this.spr;
    const scoreBefore = this.score;
    this.frameNo++;
    if (this.power && --this.powerCnt === 0) {
      this.powerCnt = this.powerPer;
      if (++this.powerFrame >= 0xe) this.powerFrame = 0;
    }
    for (let e = 0; e < 4; e++) this.eWas[e] = this.eActive[e];
    const doorWas = this.door, explWas = this.expl, misWas = this.missile, morphWas = this.morphing;
    const lasL = this.laserL, lasR = this.laserR, anyLaser = lasL || lasR;
    this.fPaddle = this.fWall = this.fBlockHit = this.fBreak = this.fEnemySfx = false;
    this.pmove = this.px - this.pxPrev;
    this.pmoveAbs = Math.abs(this.pmove);
    // erase
    g.setPage(1);
    g.bg = 0xff;
    for (let i = 0; i < 6; i++) if (this.bActive[i]) {
      this.bOx[i] = this.bx[i]; this.bOy[i] = this.by[i];
      g.copyRectW(this.bx[i], this.by[i], this.bx[i] + 7, this.by[i] + 7, 5, 1);
    }
    if (this.pellet) g.copyRectW(this.pelX, this.pelY, this.pelX + 0x11, this.pelY + 7, 5, 1);
    if (this.laserL) g.copyRectW(this.laserXL, this.laserY, this.laserXL + 6, this.laserY + 6, 5, 1);
    if (this.laserR) g.copyRectW(this.laserXR, this.laserY, this.laserXR + 6, this.laserY + 6, 5, 1);
    if (this.missile) g.copyRectW(this.misX, this.misY, this.misX + 9, this.misY + 0xb, 5, 1);
    if (this.expl) g.copyRectW(this.explX, this.explY, this.explX + 0x10, this.explY + 7, 5, 1);
    g.setPage(2);
    g.cy1 = 0;
    for (let e = 0; e < 4; e++) if (this.eActive[e]) g.copyRectW(this.ex[e], this.ey[e], this.ex[e] + 0x13, this.ey[e] + 0x13, 5, 1);
    g.setPage(1);
    g.cy1 = 4;
    if (this.door) this.hatchAnim();
    for (let i = 0; i < 7; i++) if (this.sActive[i]) g.copyRectW(this.sx[i], this.sy[i], this.sx[i] + 0xa, this.sy[i] + 8, 5, 1);

    // move balls: faster speeds run more passes per frame; enemy shots move once
    let ballPasses = 4 - this.bSpd[0];
    if (this.rampLeft > 0) {
      // after a new life's launch the player's balls run at RAMP_START of their
      // speed, rising evenly to full speed; enemy shots are not slowed
      const f = 1 - (1 - RAMP_START) * this.rampLeft / RAMP_FRAMES;
      this.rampLeft--;
      this.passAcc += ballPasses * f;
      ballPasses = Math.floor(this.passAcc);
      this.passAcc -= ballPasses;
    }
    let passes = Math.max(1, ballPasses);
    for (; passes > 0; passes--) {
      for (let i = 0; i < 6; i++) {
        if (passes !== 1 && i > 2) continue;
        if (i <= 2 && ballPasses === 0) continue;
        if (!this.bActive[i]) continue;
        if (this.bStuck[i]) { this.bx[i] = this.px + this.bOff[i]; continue; }
        let movedX = false, movedY = false;
        this.bPass[i] = this.bSpd[i];
        if (--this.bxc[i] === 0) { this.bx[i] += this.bdx[i]; this.bxc[i] = this.bxp[i]; movedX = true; }
        if (--this.byc[i] === 0) { this.by[i] += this.bdy[i]; this.byc[i] = this.byp[i]; movedY = true; }
        if (movedX) {
          if (this.bx[i] <= 0x3f) {
            if (this.bdx[i] < 0) { this.bdx[i] = -this.bdx[i]; this.bAng[i] = 9 - this.bAng[i]; this.fWall = true; }
          } else if (this.bx[i] >= 0x136 && this.bdx[i] >= 0) {
            this.bdx[i] = -this.bdx[i]; this.bAng[i] = 9 - this.bAng[i]; this.fWall = true;
          }
        }
        if (movedY) {
          if (this.by[i] <= 4 && this.bdy[i] < 0) { this.bdy[i] = -this.bdy[i]; this.fWall = true; }
          const y = this.by[i];
          if (y >= 0xb4 && y <= 0xbd && this.bdy[i] >= 0 && this.px - 4 <= this.bx[i] && this.px + this.pw - 1 >= this.bx[i]) {
            // the ball reached the paddle
            this.fPaddle = true;
            const t = this.bType[i];
            if (t !== 0) {
              if (t === 1) this.paddleVisible = 0;
              else if (t >= 7) this.paddleKilled = true;
            }
            if (y !== 0xb4) {
              let k = (0xbd - y) >> 1;
              if (this.bx[i] <= this.px + (this.pw >> 1) - 2) k = 9 - k;
              this.setAngle(i, k);
            } else if (this.bx[i] - 2 <= this.px) this.sliceLeft(i);
            else if (this.bx[i] > this.px + this.pw - 9) this.sliceRight(i);
            else if (this.paddleSprite === 0x92) {
              this.bStuck[i] = 1; this.bOff[i] = this.bx[i] - this.px; this.bounceSame(i);
              continue;
            } else this.bounceSame(i);
          }
        }
        {
          if (this.by[i] < 0xaf) this.ballBlocks(i);
          this.fPierce = true;
          this.hitByType = this.bType[i];
          this.hitEnemy(this.bx[i] + 2, this.by[i] + 2);
          if (this.fEnemyHit) {
            if (this.bType[i] === 0 && this.power) {
              // power ball keeps going (19DE) with a random nudge
              const dy = this.bdy[i]; this.nudge(i); this.bdy[i] = dy;
            } else {
              const dy = this.bdy[i]; this.nudge(i); this.bdy[i] = -dy;
            }
          }
          this.fPierce = false;
        }
      }
    }
    for (let i = 0; i < 6; i++) {
      if (this.bActive[i] && this.by[i] >= 0xcc) { this.bActive[i] = 0; if (i === 0) this.promoteBall(); }
    }

    // lasers
    if (anyLaser) {
      for (let k = 2; k > 0; k--) {
        this.laserY -= 4;
        if (this.paddleSprite === 0xb0 && this.laserY < 0x64) { this.paddleSprite = 0xaf; this.snd.call(0x1e5); }
        if (this.laserY < 4) { this.laserL = 0; this.laserR = 0; break; }
        this.laserHits();
      }
    }
    // missile
    if (this.missile) {
      if (--this.misMc === 0) {
        this.misMc = this.misMp >> 1;
        this.misY -= 3;
        this.smokeCnt = (this.smokeCnt + 1) & 3;
        if (this.smokeCnt === 0) this.puff(this.misX - 1, this.misY + 8);
        if (this.misMp !== 2) this.misMp--;
      }
      if (this.paddleSprite === 0xa1 && this.misY < 0x96) { this.paddleSprite = 0xa0; this.snd.call(0x1f1); }
      let boom = this.misY < 4;
      if (!boom) { this.missileHits(); boom = this.fMissileDone; }
      if (boom) {
        this.missile = 0; this.expl = 1; this.fEnemySfx = true;
        this.explX = this.misX - 5; this.explY = this.misY + 1; this.explFrame = 0; this.explCnt = 3; this.explPer = 3;
      }
    }
    if (this.expl && --this.explCnt === 0) {
      this.explCnt = this.explPer;
      if (++this.explFrame === 0xc) this.expl = 0;
    }
    this.paddleRam();
    this.enemies();
    this.smoke();
    if (doorWas) this.hatchCopy();

    // shadows
    for (let i = 0; i < 6; i++) if (this.bActive[i]) g.draw(this.bx[i] + 3, this.by[i] + 3, this.ballSpr[0], 4);
    if (!this.paddleDead) g.draw(this.px + 3, 0xbc, spr[this.paddleSprite], 4);
    if (this.missile) {
      if (--this.misFc === 0) { this.misFc = 2; this.misFrame = (this.misFrame + 1) & 3; }
      g.draw(this.misX + 3, this.misY + 3, spr[0xb2 + this.misFrame], 4);
    }
    if (this.pellet) {
      if (--this.pelCnt === 0) {
        this.pelCnt = this.pelPer; this.pelY++;
        if (++this.pelFrame >= 0xa) this.pelFrame = 0;
      }
      g.draw(this.pelX + 3, this.pelY + 3, spr[0x24], 4);
    }
    // sprites
    for (let i = 0; i < 6; i++) if (this.bActive[i]) {
      let s = this.power ? this.powerSpr[this.powerFrame] : this.playerBall();
      if (i > 2) s = this.ballSpr[this.bType[i]];
      g.draw(this.bx[i], this.by[i], s, 1);
    }
    if (!this.paddleDead && this.paddleVisible) g.draw(this.px, 0xb9, spr[this.paddleSprite], 1);
    if (this.pellet) g.draw(this.pelX, this.pelY, spr[0x24 + this.pelBase + this.pelFrame], 1);

    // frame pacing: 8 ms then retrace (or 15 ms without retrace sync)
    if (this.app.vsync) {
      while (sys.timer(1) < 8) yield sys.timers[1] + 8;
      sys.resetTimer(1);
      yield* sys.retrace();
    } else {
      while (sys.timer(1) < 0xf) yield sys.timers[1] + 0xf;
      sys.resetTimer(1);
    }

    // copy to the screen
    for (let i = 0; i < 6; i++) if (this.bActive[i]) g.copyRectW(this.bOx[i], this.bOy[i], this.bOx[i] + 7, this.bOy[i] + 7, 1, 0);
    for (let i = 0; i < 6; i++) if (this.bActive[i]) g.copyRectW(this.bx[i], this.by[i], this.bx[i] + 7, this.by[i] + 7, 1, 0);
    g.copyRectW(this.pelX, this.pelY - 1, this.pelX + 0x11, this.pelY + 7, 1, 0);
    this.enemiesToScreen();
    this.smokeToScreen();
    if (explWas) {
      if (this.expl) g.draw(this.explX, this.explY, spr[this.explFrame + 0xb6], 1);
      g.copyRectW(this.explX, this.explY, this.explX + 0x10, this.explY + 7, 1, 0);
    }
    if (misWas) {
      if (this.missile) g.draw(this.misX, this.misY, spr[this.misFrame + 0xb2], 1);
      g.copyRectW(this.misX, this.misY, this.misX + 9, this.misY + 0xe, 1, 0);
    }
    if (lasL) {
      if (this.laserL) g.draw(this.laserXL, this.laserY, spr[0xb1 - 0], 1);
      g.copyRectW(this.laserXL, this.laserY, this.laserXL + 6, this.laserY + 0xe, 1, 0);
    }
    if (lasR) {
      if (this.laserR) g.draw(this.laserXR, this.laserY, spr[0xb1], 1);
      g.copyRectW(this.laserXR, this.laserY, this.laserXR + 6, this.laserY + 0xe, 1, 0);
    }
    // pellet caught?
    if (this.pellet && this.pelY > 0xb4) {
      const inRect = this.pelX >= this.px - 0xd && this.pelX <= this.px + this.pw && this.pelY >= 0xb4 && this.pelY <= this.ph + 0xb9;
      if (inRect && !this.morphing) {
        this.resetSpeed();
        this.applyPellet(this.pelletType);
        g.copyRectW(this.pelX, this.pelY, this.pelX + 0x11, this.pelY + 7, 5, 1);
        g.draw(this.app.mouseX + 3, 0xbc, spr[this.paddleSprite], 4);
        if (this.paddleVisible) g.draw(this.app.mouseX, 0xb9, spr[this.paddleSprite], 1);
        g.copyRectW(this.pelX, this.pelY, this.pelX + 0x11, this.pelY + 7, 1, 0);
        this.pellet = false;
        this.jingle = 0; this.jingleCnt = 1;
      }
      if (this.pelY > 0xc7) this.pellet = false;
    }
    if (this.score !== scoreBefore) this.drawScore(true);
    if (this.morphing !== morphWas) this.snd.call(this.morphing ? 0x18a : 0x22d);
    // sound effects
    if (this.app.sfxOn) {
      if (this.app.sbSound) {
        if (this.fWall) this.snd.call(0xcf);
        if (this.fPaddle) this.snd.call(0xbe);
        if (this.fBlockHit) this.snd.call(0xe0);
        if (this.fBreak) this.snd.call(0xf1);
        if (this.fEnemySfx) this.snd.call(0x124);
        if (this.jingle >= 0 && --this.jingleCnt === 0) {
          if (this.jingle < 3) this.snd.call(0x19b, this.jingle);
          this.jingleCnt = 10;
          if (++this.jingle === 5) { this.jingle = -1; this.snd.call(0x239); }
        }
      } else {
        this.snd.speakerOff();
        const f = this.fWall ? 0x210 : this.fBlockHit ? 0x840 : this.fPaddle ? 0x108 : this.fBreak ? 0x420 : 0;
        if (f) this.snd.speakerBeep(f);
      }
    }
  }

  // ---------------------------------------------------------------------
  // 0451:3927 fire lasers
  fireLaser() {
    if (this.laserL || this.laserR) return;
    this.laserL = 1; this.laserR = 1;
    this.laserXL = this.px + 2; this.laserXR = this.px + 0x16; this.laserY = 0xb4;
    this.paddleSprite = 0xb0;
    this.snd.call(0x102);
  }
  // 0451:3968 fire a missile
  fireMissile() {
    if (this.missile || this.expl) return;
    this.missile = 1; this.misX = this.px + 0xa; this.misY = 0xb1;
    this.misFrame = 0; this.misFc = 2; this.misMp = 8; this.misMc = 1;
    this.paddleSprite = 0xa1;
    this.snd.call(0x113);
  }
  // 0451:39B3 open an enemy hatch
  openHatch() {
    if (this.door || this.enemyCount() === 2 || this.exitOpen) return;
    this.door = true; this.doorOpening = false;
    this.doorIdx = this.random(4);
    this.doorL = this.doorX[this.doorIdx]; this.doorR = this.doorX2[this.doorIdx];
    this.doorFrame = 0; this.doorTarget = 0x23; this.doorStep = 1; this.doorCnt = 1; this.doorPer = 2;
    this.snd.call(0x157);
  }
  enemyCount() { return this.eActive[0] + this.eActive[1] + this.eActive[2] + this.eActive[3]; } // 3904

  // 0451:3A20 clear everything when the round ends
  clearField() {
    const g = this.g;
    if (this.cleared) return;
    this.cleared = true;
    if (this.eActive[0]) this.eDying[0] = 1;
    if (this.eActive[1]) this.eDying[1] = 1;
    for (let i = 0; i <= 5; i++) {
      if (!this.bActive[i]) continue;
      this.bActive[i] = 0;
      g.copyRect(this.bx[i], this.by[i], this.bx[i] + 7, this.by[i] + 7, 5, 1);
      g.copyRect(this.bx[i], this.by[i], this.bx[i] + 7, this.by[i] + 7, 1, 0);
    }
    if (this.pellet) {
      this.pellet = false;
      this.puff(this.pelX, this.pelY - 3);
      g.copyRect(this.pelX, this.pelY, this.pelX + 0xf, this.pelY + 7, 5, 1);
      g.copyRect(this.pelX, this.pelY, this.pelX + 0xf, this.pelY + 7, 1, 0);
    }
    if (this.door && this.doorStep >= 0) this.hatchClose();
  }

  // 0451:3B47 exit door animation on the right wall
  exitDoor() {
    const g = this.g, sys = this.sys;
    if (!this.exitAnim) return;
    if (sys.timer(4) < 0x32) return;
    sys.resetTimer(4);
    this.exitFrame++;
    g.cx2 = 0x13f;
    g.setPage(0);
    g.draw(0x13c, 0xb6, this.spr[this.exitFrame], 0);
    g.copyRect(0x13c, 0xb6, 0x13f, 0xc0, 0, 1);
    g.copyRect(0x13c, 0xb6, 0x13f, 0xc0, 0, 3);
    g.cx2 = 0x13b;
    if (this.exitFrame === this.exitTarget) {
      this.snd.call(0x221);
      this.exitOpen = true; this.exitAnim = false;
      this.clearField();
      this.snd.call(0x135);
    }
  }
  // 0451:3BE1 paddle has left; close the exit door
  *exitClose() {
    const g = this.g, sys = this.sys;
    for (;;) {
      yield* this.frame();
      if (!this.eActive[0] && !this.eActive[1] && !this.door) break;
    }
    g.resetClip();
    g.setPage(1);
    this.snd.call(0x157);
    for (let f = 9; f >= 2; f--) {
      sys.resetTimer(0);
      g.setPage(0);
      g.draw(0x13c, 0xb6, this.spr[f], 0);
      g.copyRect(0x13c, 0xb6, 0x13f, 0xc0, 0, 1);
      g.copyRect(0x13c, 0xb6, 0x13f, 0xc0, 0, 3);
      while (sys.timer(0) < 0x32) yield sys.timers[0] + 0x32;
    }
    this.snd.call(0x221); this.snd.call(0x135);
    g.setClip(0x3f, 4, 0x13b, 0xc7);
  }

  // 0451:3C9F the paddle blows up
  explodePaddle() {
    const g = this.g;
    const half = this.pw >> 1, q = half >> 1;
    this.clearField();
    this.puff(this.px - 2, 0xb9 - this.random(4));
    this.puff(this.px + this.pw - 2, 0xb9 - this.random(4));
    this.puff(this.px + half - 2, 0xb9 - this.random(4));
    this.puff(this.px + q - 2, 0xb9 - this.random(4));
    this.puff(this.px + half + q - 2, 0xb9 - this.random(4));
    this.paddleDead = true;
    g.copyRect(this.px - 1, 0xb9, this.px + this.pw + 1, 0xc7, 3, 1);
    g.copyRect(this.px - 1, 0xb9, this.px + this.pw + 1, 0xc7, 1, 0);
    this.snd.call(0x124);
  }

  // 0451:3D89 GAME OVER window
  *gameOver() {
    const g = this.g, app = this.app;
    g.resetClip();
    g.store(1, 4); g.store(3, 6); g.restore(1, 3);
    const x1 = 0xbd - 0x71, y1 = 0x66 - 0x17, x2 = x1 + 0xe1, y2 = y1 + 0x2d;
    g.setPage(1);
    g.shadowRect(x1 + 3, y2, x2 + 3, y2 + 3);
    g.shadowRect(x2, y1 + 3, x2 + 3, y2);
    g.blit(3, 0, 0x4a, 0xe1, 0x77, 1, x1, y1);
    yield* app.dissolve(1);
    this.snd.stopMusic();
    // the original held this until the OVER tune ended (3+ s); now the tune
    // keeps playing while the game moves on
    if (app.musicOn) this.snd.playMusic('OVER', false);
    yield* this.sys.delay(0x5dc);
    g.restore(4, 1); g.restore(6, 3);
    yield* app.dissolve(1);
  }

  // 0451:3E8D "LEVEL n" window
  *levelWindow() {
    const g = this.g, app = this.app;
    g.resetClip();
    g.store(1, 4); g.store(3, 6); g.restore(1, 3);
    const x1 = 0xbd - 0x4d, y1 = 0x66 - 0x26, x2 = x1 + 0x99, y2 = y1 + 0x4b;
    g.setPage(1);
    g.shadowRect(x1 + 3, y2, x2 + 3, y2 + 3);
    g.shadowRect(x2, y1 + 3, x2 + 3, y2);
    g.blit(3, 0, 0x78, 0x99, 0xc3, 1, x1, y1);
    const widths = this.digitRects.map(r => r[2] - r[0]);
    const s = String(this.level + 1);
    let total = 0;
    for (const ch of s) total += widths[+ch] + 2;
    total -= 2;
    let x = 0xbd - (total >> 1);
    const y = y2 - 0x23;
    g.fg = 0x1f; g.bg = 0xff;
    for (const ch of s) {
      const d = +ch, r = this.digitRects[d];
      g.setPage(3);
      const sp = g.getImage(r[0], r[1], r[2], r[3]);
      g.setPage(1);
      g.draw(x + 3, y + 3, sp, 2);
      g.draw(x, y, sp, 1);
      x += widths[d] + 2;
    }
    yield* app.dissolve(1);
    yield* this.sys.delay(0x7d0);
    g.restore(4, 1); g.restore(6, 3);
    yield* app.dissolve(1);
  }

  // 0451:40E9 new paddle: ball sits on it, wait for the player
  *ready() {
    const g = this.g, app = this.app, sys = this.sys;
    g.resetClip();
    g.store(1, 4); g.store(2, 5); g.store(3, 6); g.store(4, 7);
    g.restore(1, 3); g.restore(2, 2); g.restore(3, 4);
    const x1 = 0xbd - 0x45, y1 = 0x66 - 0x25, x2 = x1 + 0x88, y2 = y1 + 0x48;
    g.setPage(1);
    g.shadowRect(x1 + 3, y2, x2 + 3, y2 + 3);
    g.shadowRect(x2, y1 + 3, x2 + 3, y2);
    g.blit(3, 0, 0, 0x88, 0x48, 1, x1, y1);
    g.copyPage(1, 3);
    g.grayRect(x1 + 0x1f, y1 + 0x2d, x1 + 0x69, y1 + 0x44);
    yield* app.dissolve(1);
    yield* sys.delay(0xfa);
    yield* this.slideOpen(x1 + 0x1f, y1 + 0x2d, x1 + 0x69, y1 + 0x44, 0x19);
    let page = 2, sx = 1, sy = 1;
    this.snd.call(0x168);
    for (let i = 0; i <= 0x26; i++) {
      sys.resetTimer(0);
      g.blit(page, sx, sy, sx + 0x4a, sy + 0x1b, 0, x1 + 0x1f, y1 + 0x2d);
      sy += 0x1d;
      if (sy > 0x96) { sy = 1; sx += 0x4c; if (sx > 0xff) { sx = 1; page = 4; } }
      if (i === 3) this.snd.call(0x157);
      else if (i === 0x11) this.snd.call(0xe0);
      else if (i === 0x13) { this.snd.call(0x221); this.snd.call(0x135); }
      else if (i === 0x16) this.snd.call(0x179);
      else if (i === 0x1e) this.snd.call(0x215);
      else if (i === 0x21) { this.snd.call(0x209); this.snd.call(0x135); }
      while (sys.timer(0) <= 0x32 && !sys.shift) yield sys.clock + 1;
    }
    g.blit(page, sx, sy, sx + 0x4a, sy + 0x1b, 1, x1 + 0x1f, y1 + 0x2d);
    g.copyRect(0xba, 0x82, 0xc2, 0xc7, 1, 2);
    g.setPage(1);
    g.bg = 0xff;
    for (let y = 0x82; y <= 0xb4; y++) {
      sys.resetTimer(0);
      g.copyRect(0xba, y - 1, 0xc2, y + 7, 2, 1);
      g.draw(0xbd, y + 3, this.ballSpr[0], 4);
      g.draw(0xba, y, this.ballSpr[0], 1);
      yield* sys.retrace();
      if (y === 0x82) g.copyRect(x1 + 0x1f, y1 + 0x2d, x1 + 0x69, y1 + 0x44, 1, 0);
      g.copyRect(0xba, y - 1, 0xc2, y + 7, 1, 0);
      while (sys.timer(0) <= 0x14 && !sys.shift) yield sys.clock + 1;
      sys.resetTimer(0);
    }
    this.snd.call(0xbe);
    g.restore(4, 1); g.restore(5, 2); g.restore(6, 3); g.restore(7, 4);
    g.copyRect(0x3f, 0xb4, 0x13b, 0xc7, 0, 1);
    yield* app.dissolve(1);
  }

  // the player's ball, drawn a few shades brighter than the original grey
  // so it stands out from enemy balls
  playerBall() {
    const src = this.ballSpr[0];
    if (this._bright && this._brightSrc === src) return this._bright;
    const lift = { 21: 15, 23: 16, 24: 17, 25: 18, 26: 19, 27: 21, 28: 23, 29: 24 };
    const out = Object.create(Object.getPrototypeOf(src));
    Object.assign(out, src);
    out.data = src.data.map(v => lift[v] ?? v);
    this._bright = out; this._brightSrc = src;
    return out;
  }

  // 0451:4463 pause window (Play / Quit)
  *pause() {
    const g = this.g, app = this.app, sys = this.sys, ui = app.ui;
    const mx = sys.mx, my = sys.my;
    g.resetClip();
    g.store(1, 4); g.store(2, 5); g.store(3, 6);
    g.restore(1, 3);
    const x1 = 0xbd - 0x53, y1 = 0x66 - 0x23, x2 = x1 + 0xa7, y2 = y1 + 0x45;
    g.setPage(1);
    g.shadowRect(x1 + 3, y2, x2 + 3, y2 + 3);
    g.shadowRect(x2, y1 + 3, x2 + 3, y2);
    g.blit(3, 0x89, 0, 0x130, 0x45, 1, x1, y1);
    g.copyPage(1, 3);
    ui.clearButtons();
    ui.addSmallButton(0, x1 + 0xc, y2 - 0x1b, '~Play', 0x32);
    ui.addSmallButton(1, x2 - 0xc - 0x44, y2 - 0x1b, '~Quit', 0x33);
    ui.setHotkeys(0, '\r\x1b P'); ui.setHotkeys(1, 'Q');
    ui.drawButtons();
    this.snd.pauseMusic(true);
    yield* app.dissolve(1);
    sys.flushKeys();
    const r = yield* ui.dialog();
    g.restore(4, 1); g.restore(5, 2); g.restore(6, 3);
    yield* app.dissolve(1);
    sys.setMouse(mx, my);
    this.app.mouseX = mx;
    if (r === 0) this.snd.pauseMusic(false);
    else this.quit = true;
    sys.btnRight = false; sys.btnLeft = false;
  }

  // 0451:45F3 anything still moving?
  busy() {
    for (let e = 0; e < 4; e++) if (this.eActive[e]) return true;
    for (let i = 0; i < 7; i++) if (this.sActive[i]) return true;
    for (let i = 0; i < 6; i++) if (this.bActive[i]) return true;
    return !!(this.pellet || this.missile || this.laserL || this.laserR || this.door);
  }
  // 0451:46F5 only gold blocks (or nothing) left?
  levelCleared() {
    for (let i = 0; i < 238; i++) { const v = this.map[i]; if (v !== 0 && v !== 0xd) return false; }
    return true;
  }

  // 0451:4713 play one paddle's worth of a level
  *play() {
    const g = this.g, sys = this.sys, spr = this.spr;
    this.paddleSprite = 0x1e;
    this.paddleSize();
    g.setPage(1);
    g.bg = 0xff;
    this.app.mouseX = this.px;
    sys.setMouse(this.px, 0xb9);
    g.setClip(0x3f, 4, 0x13b, 0xc7);
    this.eActive.fill(0); this.sActive.fill(0); this.bActive.fill(0); this.eDying.fill(0);
    this.frameNo = 0;
    this.door = false; this.doorOpening = false; this.power = false; this.fPierceAll = false;
    this.laserL = 0; this.laserR = 0; this.missile = 0; this.expl = 0; this.fPierce = false;
    this.pellet = false; this.morphing = false; this.morphPellet = -1; this.jingle = -1;
    this.releaseStuck();
    this.bActive[0] = 1; this.bStuck[0] = 1;
    this.bOff[0] = 0xba - this.px;
    this.bx[0] = 0xba; this.by[0] = 0xb4;
    this.setAngle(0, 2);
    this.bxc[0] = 1; this.byc[0] = 1; this.bPass[0] = 1; this.bSpd[0] = 2;
    this.serveRamp = true; this.rampLeft = 0; this.passAcc = 0;
    this.bType.fill(0);
    this.exitOpen = false; this.exitAnim = false;
    this.pelletLast = -1;
    this.levelDone = false;
    this.paddleVisible = 1; this.ballLost = false; this.paddleDead = false;
    this.collType = 0; this.hitByType = 0; this.paddleKilled = false; this.cleared = false;
    this.bLastActive = null;
    yield* this.ready();
    g.setClip(0x3f, 4, 0x13b, 0xc7);
    sys.touchRelative = true; sys.spaceIsFire = true;
    sys.timeScale = 1;
    this.app.mouseX = this.px;
    sys.setMouse(this.px, 0xb9);
    yield* sys.retrace();
    sys.resetTimer(1);
    let prevSprite = 0;
    for (;;) {
      const visBefore = this.paddleVisible;
      sys.btnLeft = sys.btnLeft; // read mouse
      if (this.app.enemies && !this.door && this.random(1) === 0 && !this.exitAnim && !this.exitOpen &&
          this.random(200) <= this.level) this.openHatch();
      if (this.paddleSprite === 0xa1 && !this.missile) this.paddleSprite = 0xa0;
      if (this.paddleSprite === 0xb0 && !this.laserL && !this.laserR) this.paddleSprite = 0xaf;
      yield* this.frame();
      this.px = this.app.mouseX;
      this.app.pollMouse();
      if (this.morphing && sys.timer(2) >= 0x3c) {
        sys.resetTimer(2);
        this.paddleSprite += this.morphSpr;
        this.app.mouseX += this.morphX;
        if (this.paddleSprite === this.morphTarget) {
          if (this.paddleSprite === 0x92 || this.paddleSprite === 0x93 || this.paddleSprite === 0xa2) this.paddleSprite = 0x1e;
          this.morphing = false;
          this.applyPellet(this.morphPellet);
        }
      }
      let launch = this.app.mouseLeft || sys.space;
      // on touch screens lasers and missiles fire by themselves
      if (sys.touchActive && (this.paddleSprite === 0xaf || this.paddleSprite === 0xa0)) launch = true;
      if (this.demo) {
        this.app.mouseX = this.bx[0] + 2 - (this.pw >> 1);
        launch = true;
      }
      const oldX = this.px;
      if (prevSprite !== this.paddleSprite) this.paddleSize();
      if (this.app.mouseX < 0x3f) this.app.mouseX = 0x3f;
      else if (this.app.mouseX + this.pw >= 0x13b) this.app.mouseX = 0x13b - this.pw + 1;
      if (!this.morphing && !this.exitOpen && !this.exitAnim && this.levelCleared()) {
        if (this.paddleSprite === 0x1e) this.openExit(); else this.applyPellet(0x63);
      }
      this.exitDoor();
      if (!this.morphing && this.exitOpen) {
        this.app.mouseX = oldX + 1;
        if (this.app.mouseX > 0x140) this.levelDone = true;
      }
      if (this.app.mouseX !== this.px || this.paddleSprite !== prevSprite || visBefore !== this.paddleVisible) {
        if (this.exitOpen) { g.cx2 = 0x13f; this.paddleSprite = 0x1e; }
        g.copyRectW(this.px - 1, 0xb9, this.px + this.pw + 4, 0xb9 + this.ph + 2, 3, 1);
        g.setPage(1);
        g.draw(this.app.mouseX + 3, 0xbc, spr[this.paddleSprite], 3);
        if (this.paddleVisible) g.draw(this.app.mouseX, 0xb9, spr[this.paddleSprite], 1);
        g.copyRectW(this.app.mouseX - 1, 0xb9, this.app.mouseX + this.pw + 4, 0xb9 + this.ph + 2, 1, 0);
        g.copyRectW(this.px - 1, 0xb9, this.px + this.pw + 4, 0xb9 + this.ph + 2, 1, 0);
        this.pxPrev = this.px;
        this.px = this.app.mouseX;
        prevSprite = this.paddleSprite;
        if (prevSprite !== this.paddleSprite) this.paddleSize();
        this.paddleSize();
        g.cx2 = 0x13b;
      } else this.pxPrev = this.px;
      if (launch) {
        if (this.paddleSprite === 0xaf) this.fireLaser();
        else if (this.paddleSprite === 0xa0) this.fireMissile();
        else {
          // first launch of a new life: start slow and ramp up (see RAMP_FRAMES)
          if (this.serveRamp && this.bStuck[0]) { this.serveRamp = false; this.rampLeft = RAMP_FRAMES; this.passAcc = 0; }
          this.releaseStuck();
        }
      }
      if (this.app.takeKey() === 27) this.app.rightClick = true;
      if ((this.playerBallsGone() && !this.exitOpen) || this.paddleKilled) {
        if (this.paddleSprite === 0x1e) this.explodePaddle();
        else if (!this.ballLost) {
          this.clearField();
          if (!this.morphing) { this.applyPellet(0x63); this.ballLost = true; this.paddleVisible = 1; }
        }
      }
      if (this.app.consumeRightClick() && !this.exitOpen && !this.exitAnim) {
        sys.touchRelative = false; sys.spaceIsFire = false;
        yield* this.pause();
        sys.touchRelative = true; sys.spaceIsFire = true;
        sys.setMouse(this.app.mouseX, 0xb9);
      }
      if (this.paddleDead || this.quit || this.levelDone) break;
    }
    sys.touchRelative = false; sys.spaceIsFire = false;
    if (this.paddleDead || this.levelDone) {
      this.cleared = this.busy();
      this.clearField();
      if (this.paddleDead) {
        // Move on as soon as the paddle's explosion has played, instead of
        // waiting for enemies or a missile to leave the screen (not original)
        for (let n = 0; n < 36 && this.busy(); n++) yield* this.frame();
        this.wipeField();
        sys.timeScale = this.app.betweenLivesSpeed;
      } else {
        do { yield* this.frame(); } while (this.busy());
      }
    }
    if (this.levelDone) { yield* this.exitClose(); yield* sys.delay(0xfa); }
    g.resetClip();
    this.snd.call(0x245);
  }
  // drop everything still moving and restore the field from the clean pages
  wipeField() {
    const g = this.g;
    this.eActive.fill(0); this.sActive.fill(0); this.bActive.fill(0); this.eDying.fill(0);
    this.missile = 0; this.expl = 0; this.laserL = 0; this.laserR = 0; this.pellet = false;
    this.door = false; this.doorOpening = false;
    g.resetClip();
    // page 5 holds the field with its blocks and nothing moving
    g.copyRect(0x3f, 0, 0x13b, 0xc7, 5, 1);
    g.copyRect(0x3f, 0, 0x13b, 0xc7, 1, 0);
  }
  playerBallsGone() { return !this.bActive[0] && !this.bActive[1] && !this.bActive[2]; } // 38EA

  // 0451:4BF1 a whole game
  *run(demo) {
    const g = this.g, sys = this.sys, app = this.app;
    this.demo = demo;
    for (;;) {
      this.score = 0; this.level = 0; this.lives = 3; this.livesShown = 0;
      this.firstShown = false;
      let first = true;
      this.quit = false;
      yield* sys.delay(0xfa);
      this.loadPlaySprites();
      // PC speaker can't play music and effects together, so effects win
      if (app.soundSource !== 0 || !app.musicOn || !app.sfxOn) this.snd.playMusic('PLAY0', true);
      yield* this.drawPlayScreen();
      let newLevel = true, over = false;
      for (;;) {
        if (newLevel) yield* this.drawPlayScreen();
        g.setPage(1);
        this.drawBlocks();
        if (first) {
          g.fade(0);
          g.copyPage(1, 0);
          yield* app.fadeIn();
          first = false;
          yield* sys.delay(0x3e8);
          yield* this.bannerSlide();
          this.firstShown = true;
          yield* sys.delay(0x1f4);
        } else yield* app.dissolve(1);
        if (newLevel) yield* this.levelWindow();
        newLevel = false;
        sys.timeScale = this.app.betweenLivesSpeed;
        yield* this.serve();
        yield* sys.delay(0x1f4);
        yield* this.play();
        if (!this.quit) sys.timeScale = app.betweenLivesSpeed;
        if (this.levelDone) { this.level++; this.lives++; newLevel = true; }
        if (!this.quit) {
          g.setPage(1);
          this.drawPaddles(false, true);
          g.copyRect(4, 4, 0x3a, 0x77, 1, 3);
        }
        if (this.lives === 0 && !this.quit) { sys.timeScale = 1.5; yield* this.gameOver(); over = true; }
        if (this.quit || over || this.level === 10) break;
      }
      sys.timeScale = 1;
      if (!over) this.snd.stopMusic();
      g.shadowMin = 0x70;
      if (demo && !this.quit) { yield* app.fadeOut(); continue; }
      return;
    }
  }
}
