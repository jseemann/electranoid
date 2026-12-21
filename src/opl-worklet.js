// AudioWorklet: a small YM3812 (OPL2) synthesizer, the Creative FM driver
// behaviour the game relied on (instrument table, velocity, MIDI notes),
// the .FMF music sequencer from segment 0E89, and the PC speaker.

const OPL_RATE = 49716;
const MULT = [0.5, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 10, 12, 12, 15, 15];
const KSL_DB = [0, 18, 24, 27.75, 30, 32.25, 33.75, 35.25, 36, 37.5, 38.25, 39, 39.75, 40.5, 41.25, 42];
const KSL_SCALE = [0, 0.5, 0.25, 1];
const OP_OFF = [0, 1, 2, 8, 9, 10, 16, 17, 18];
const FNUM = [343, 363, 385, 408, 432, 458, 485, 514, 544, 577, 611, 647];
const TWO_PI = Math.PI * 2;
const FB = [0, Math.PI / 16, Math.PI / 8, Math.PI / 4, Math.PI / 2, Math.PI, Math.PI * 2, Math.PI * 4];
const ATT = new Float32Array(4096);  // dB*16 -> amplitude
for (let i = 0; i < 4096; i++) ATT[i] = Math.pow(10, -(i / 16) / 20);

function rateStep(r) {
  if (r < 4) return 0;
  if (r > 63) r = 63;
  return (1 + (r & 3) * 0.25) * Math.pow(2, (r >> 2) - 13);
}

class Operator {
  constructor() {
    this.reg20 = 0; this.reg40 = 0x3f; this.reg60 = 0; this.reg80 = 0; this.regE0 = 0;
    this.phase = 0; this.env = 511; this.stage = 4; // 0 attack 1 decay 2 sustain 3 release 4 off
    this.out = 0; this.prev = 0;
  }
  keyOn() { this.stage = 0; this.phase = 0; }
  keyOff() { if (this.stage < 4) this.stage = 3; }
}

class Channel {
  constructor() { this.op = [new Operator(), new Operator()]; this.fnum = 0; this.block = 0; this.key = false; this.c0 = 0; }
}

class OPL2 {
  constructor(sampleRate) {
    this.sr = sampleRate;
    this.step = OPL_RATE / sampleRate;   // OPL samples per output sample
    this.ch = []; for (let i = 0; i < 9; i++) this.ch.push(new Channel());
    this.bd = 0; this.t = 0;
  }
  opFor(reg) {
    const slot = reg & 0x1f;
    for (let c = 0; c < 9; c++) {
      if (OP_OFF[c] === slot) return this.ch[c].op[0];
      if (OP_OFF[c] + 3 === slot) return this.ch[c].op[1];
    }
    return null;
  }
  write(reg, val) {
    const hi = reg & 0xe0;
    if (reg === 0xbd) { this.bd = val; return; }
    if (hi === 0x20 || hi === 0x40 || hi === 0x60 || hi === 0x80 || hi === 0xe0) {
      const op = this.opFor(reg); if (!op) return;
      if (hi === 0x20) op.reg20 = val; else if (hi === 0x40) op.reg40 = val;
      else if (hi === 0x60) op.reg60 = val; else if (hi === 0x80) op.reg80 = val; else op.regE0 = val & 3;
      return;
    }
    const c = reg & 0x0f;
    if (c > 8) return;
    const ch = this.ch[c];
    if ((reg & 0xf0) === 0xa0) ch.fnum = (ch.fnum & 0x300) | val;
    else if ((reg & 0xf0) === 0xb0) {
      ch.fnum = (ch.fnum & 0xff) | ((val & 3) << 8);
      ch.block = (val >> 2) & 7;
      const k = !!(val & 0x20);
      if (k && !ch.key) { ch.op[0].keyOn(); ch.op[1].keyOn(); }
      else if (!k && ch.key) { ch.op[0].keyOff(); ch.op[1].keyOff(); }
      ch.key = k;
    } else if ((reg & 0xf0) === 0xc0) ch.c0 = val;
  }
  envelope(op, ch, n) {
    const ksr = (ch.block << 1) | (ch.fnum >> 9);
    const kr = op.reg20 & 0x10 ? ksr : ksr >> 2;
    const sl = (op.reg80 >> 4) === 15 ? 511 : (op.reg80 >> 4) * 16;
    switch (op.stage) {
      case 0: {
        const r = (op.reg60 >> 4) * 4 + kr;
        if ((op.reg60 >> 4) === 0) break;
        if (r >= 60) { op.env = 0; op.stage = 1; break; }
        const s = rateStep(r) * n;
        op.env -= s * (op.env / 8 + 1);
        if (op.env <= 0) { op.env = 0; op.stage = 1; }
        break;
      }
      case 1: {
        const r = (op.reg60 & 15) ? (op.reg60 & 15) * 4 + kr : 0;
        op.env += rateStep(r) * n;
        if (op.env >= sl) { op.env = sl; op.stage = 2; }
        break;
      }
      case 2: {
        if (op.reg20 & 0x20) break;   // sustained tone holds
        const r = (op.reg80 & 15) ? (op.reg80 & 15) * 4 + kr : 0;
        op.env += rateStep(r) * n;
        if (op.env >= 511) { op.env = 511; op.stage = 4; }
        break;
      }
      case 3: {
        const r = (op.reg80 & 15) ? (op.reg80 & 15) * 4 + kr : 0;
        op.env += rateStep(r) * n;
        if (op.env >= 511) { op.env = 511; op.stage = 4; }
        break;
      }
    }
  }
  wave(op, ph) {
    ph -= Math.floor(ph);
    const s = Math.sin(ph * TWO_PI);
    switch (op.regE0) {
      case 0: return s;
      case 1: return s > 0 ? s : 0;
      case 2: return Math.abs(s);
      default: return ((ph * 4) | 0) % 2 === 0 ? Math.abs(s) : 0;
    }
  }
  level(op, ch, am) {
    let db = op.env * 0.1875 + (op.reg40 & 0x3f) * 0.75;
    const ksl = op.reg40 >> 6;
    if (ksl) {
      const k = Math.max(0, KSL_DB[ch.fnum >> 6] - 6 * (7 - ch.block));
      db += k * KSL_SCALE[ksl];
    }
    if (op.reg20 & 0x80) db += am;
    const i = Math.round(db * 16);
    return i >= 4096 ? 0 : ATT[i];
  }
  render(out, start, len) {
    const st = this.step;
    for (let s = start; s < start + len; s++) {
      this.t += 1 / this.sr;
      const amDepth = (this.bd & 0x80) ? 4.8 : 1;
      const am = amDepth * (0.5 + 0.5 * Math.sin(TWO_PI * 3.7 * this.t));
      const vib = ((this.bd & 0x40) ? 0.0081 : 0.0041) * Math.sin(TWO_PI * 6.1 * this.t);
      let mix = 0;
      for (let c = 0; c < 9; c++) {
        const ch = this.ch[c];
        const m = ch.op[0], k = ch.op[1];
        if (m.stage === 4 && k.stage === 4) continue;
        const base = ch.fnum * Math.pow(2, ch.block) * OPL_RATE / 1048576 / this.sr;
        for (const op of ch.op) {
          let inc = base * MULT[op.reg20 & 15];
          if (op.reg20 & 0x40) inc *= 1 + vib;
          op.phase += inc;
          if (op.phase > 1e6) op.phase -= 1e6;
          this.envelope(op, ch, st);
        }
        const fb = FB[(ch.c0 >> 1) & 7];
        const mfb = fb ? (m.out + m.prev) * 0.5 * fb / TWO_PI : 0;
        const mo = this.wave(m, m.phase + mfb) * this.level(m, ch, am);
        m.prev = m.out; m.out = mo;
        let co;
        if (ch.c0 & 1) co = this.wave(k, k.phase) * this.level(k, ch, am) + mo;
        else co = this.wave(k, k.phase + mo * 2) * this.level(k, ch, am);
        mix += co;
      }
      out[s] += mix * 0.24;
    }
  }
}

// The Creative FM driver (segment 0F08) as the game used it.
class Driver {
  constructor(opl) {
    this.opl = opl;
    this.table = []; for (let i = 0; i < 16; i++) this.table.push(new Uint8Array(16));
    this.prog = new Int8Array(16).fill(-1);      // program per channel [421]
    this.loaded = new Int8Array(9).fill(-1);     // program loaded in voice [3a4]
    this.vol = new Uint8Array(9);                // 63-TL of the carrier [3ba]
    this.ksl = new Uint8Array(9);                // KSL bits [3c5]
    this.freq = new Uint16Array(9);              // last A0/B0 word [3d0]
    this.note = new Int16Array(9).fill(-1);
  }
  w(r, v) { this.opl.write(r, v); }
  loadVoice(v, p) {                              // 0F08:073E
    const d = this.table[p], o = OP_OFF[v];
    this.ksl[v] = d[3] & 0xc0;
    this.vol[v] = 0x3f - (d[3] & 0x3f);
    for (let k = 0; k < 4; k++) { this.w(0x20 + k * 0x20 + o, d[k * 2]); this.w(0x23 + k * 0x20 + o, d[k * 2 + 1]); }
    this.w(0xe0 + o, d[8]); this.w(0xe3 + o, d[9]);
    this.w(0xc0 + v, d[10]);
    this.loaded[v] = p;
  }
  program(ch, p) { this.prog[ch] = p; }       // 0F08:02E9
  noteOn(ch, note, vel) {                        // 0F08:0955
    if (vel === 0) return this.noteOff(ch, note);
    const v = ch; if (v > 8) return;
    if (this.loaded[v] !== this.prog[ch] && this.prog[ch] >= 0) this.loadVoice(v, this.prog[ch]);
    const tl = 0x3f - ((this.vol[v] * (vel | 0x80)) >> 8);
    this.w(0x43 + OP_OFF[v], tl | this.ksl[v]);
    const n = note & 0x7f, block = Math.max(0, Math.floor(n / 12) - 1) & 7, f = FNUM[n % 12];
    const word = f | (block << 10);
    this.freq[v] = word; this.note[v] = note;
    this.w(0xa0 + v, word & 0xff);
    this.w(0xb0 + v, (word >> 8) | 0x20);
  }
  noteOff(ch) {                                  // 0F08:08E1
    const v = ch; if (v > 8) return;
    const word = this.freq[v];
    this.w(0xa0 + v, word & 0xff);
    this.w(0xb0 + v, (word >> 8) & 0x1f);
  }
  allOff() { for (let v = 0; v < 9; v++) this.w(0xb0 + v, 0); }
}

class Player extends AudioWorkletProcessor {
  constructor() {
    super();
    this.opl = new OPL2(sampleRate);
    this.drv = new Driver(this.opl);
    this.music = null;
    this.musicVoices = 0;         // [9994]
    this.sfxVoice = new Int16Array(9).fill(-1);   // [99b6] instrument per voice
    this.sfxActive = new Uint8Array(9);           // [9998]
    this.sfxNote = new Uint8Array(9); this.sfxVel = new Uint8Array(9);
    this.rr = 0;                  // [9996]
    this.speakerHz = 0; this.speakerPhase = 0;
    this.tickPos = 0;
    this.port.onmessage = e => this.cmd(e.data);
  }
  cmd(m) {
    const d = this.drv;
    switch (m.op) {
      case 'instr': d.table[m.slot].set(m.data); break;
      case 'music': this.startMusic(m); break;
      case 'stop': this.stopMusic(); break;
      case 'pause': this.paused = m.on; if (m.on) d.allOff(); break;
      case 'sfxOn': this.sfxOn(m.instr, m.note, m.vel); break;
      case 'sfxOff': this.sfxOff(m.instr); break;
      case 'sfxAllOff': for (let i = 0; i < 16; i++) this.sfxOff(i); break;
      case 'speaker': this.speakerHz = m.hz; break;
    }
  }
  // 0E89:00E7 + 0445 load and start an .FMF tune
  startMusic(m) {
    const b = m.data, n = b[0] | (b[1] << 8);
    const mus = { b, n, pc: m.pc, freqs: m.freqs, loop: m.loop, start: [], ptr: [], left: new Int32Array(n), end: 0, loopFlag: false };
    for (let i = 0; i < n; i++) this.drv.table[i].set(b.subarray(2 + i * 16, 18 + i * 16));
    let off = n * 17 + 2;
    for (let i = 0; i < n; i++) {
      mus.start.push(off + 2); mus.ptr.push(off + 2);
      const len = b[off] | (b[off + 1] << 8);
      off += len + 2;
      if (i === 0) mus.end = off;
    }
    mus.endSaved = mus.end;
    this.musicVoices = n;
    if (!m.pc) {
      for (let i = 0; i < n; i++) {
        this.drv.program(i, i);
        this.drv.noteOn(i, 0, b[2 + n * 16 + i]);
        this.drv.noteOff(i, 0);
      }
    }
    this.music = mus;
    this.tickPos = 0;
    this.port.postMessage({ playing: true });
  }
  stopMusic() {
    if (this.music && !this.music.pc) for (let i = 0; i < this.music.n; i++) this.keyOffPrev(i);
    if (this.music && this.music.pc) this.speakerHz = 0;
    this.music = null;
    this.port.postMessage({ playing: false });
  }
  keyOffPrev(i) {
    const m = this.music, b = m.b, si = m.ptr[i];
    const w = b[si - 2] | (b[si - 1] << 8);
    if (w) this.opl.write(0xb0 + i, (w >> 8) & 0x1f);
  }
  // 0E89:02E5 one tick of the music interrupt (18.2 Hz)
  tick() {
    const m = this.music;
    if (m.pc) return this.tickPC();
    m.loopFlag = false;
    if (m.ptr[0] >= m.end) { if (m.ptr[0] === m.end) m.loopFlag = true; else return this.stopMusic(); }
    const b = m.b;
    for (let i = 0; i < m.n; i++) {
      let si = m.ptr[i];
      if (m.left[i] !== 0) {
        if (--m.left[i] !== 0) continue;
        const w = b[si - 2] | (b[si - 1] << 8);
        if (w) this.opl.write(0xb0 + i, (w >> 8) & 0x1f);
        if (m.loopFlag) {
          if (!m.loop) { m.left[i] = b[si]; m.ptr[i] += 4; continue; }
          si = m.start[i]; m.ptr[i] = si;
        }
      }
      const w = b[si + 2] | (b[si + 3] << 8);
      if (w) { this.opl.write(0xa0 + i, w & 0xff); this.opl.write(0xb0 + i, (w >> 8) | 0x20); }
      m.left[i] = b[si];
      m.ptr[i] += 4;
    }
  }
  // 0E89:03C5 PC speaker tune
  tickPC() {
    const m = this.music, b = m.b;
    if (m.ptr[0] >= m.end) {
      if (m.loop) { m.end = m.endSaved; m.ptr[0] = m.start[0]; return; }
      return this.stopMusic();
    }
    const si = m.ptr[0];
    if (m.left[0] !== 0 && --m.left[0] !== 0) return;
    const w = b[si + 2] | (b[si + 3] << 8);
    if (w) this.speakerHz = m.freqs[Math.max(0, b[si + 1] - 0x18)] || 0;
    m.left[0] = b[si];
    m.ptr[0] += 4;
  }
  // 0E89:05DA effect note on (instrument = "voice" number 5..15)
  sfxOn(instr, note, vel) {
    const n = this.musicVoices;
    if (this.rr < n) this.rr = n;
    let v = -1;
    for (let i = n; i <= 8; i++) if (this.sfxVoice[i] === instr) { v = i; break; }
    if (v < 0) {
      for (let i = n; i <= 8; i++) if (!this.sfxActive[i]) { v = i; break; }
      if (v < 0) {
        if (++this.rr > 8) this.rr = n;
        v = this.rr;
        this.drv.noteOff(v, this.sfxNote[v]);
      }
      this.drv.program(v, instr);
    } else if (this.sfxActive[v]) this.drv.noteOff(v, this.sfxNote[v]);
    this.rr = v;
    this.sfxVoice[v] = instr; this.sfxNote[v] = note; this.sfxVel[v] = vel; this.sfxActive[v] = 1;
    this.drv.noteOn(v, note, vel);
  }
  sfxOff(instr) {                                // 0E89:06AE
    for (let i = this.musicVoices; i <= 8; i++) {
      if (this.sfxVoice[i] === instr) { if (this.sfxActive[i]) this.drv.noteOff(i, this.sfxNote[i]); return; }
    }
  }
  process(inputs, outputs) {
    const out = outputs[0][0];
    out.fill(0);
    const tickLen = sampleRate * 65536 / 1193182;   // BIOS timer, 18.2 Hz
    let pos = 0;
    while (pos < out.length) {
      let n = out.length - pos;
      if (this.music && !this.paused) {
        const until = Math.ceil(tickLen - this.tickPos);
        if (until <= 0) { this.tick(); this.tickPos -= tickLen; continue; }
        n = Math.min(n, until);
      }
      this.opl.render(out, pos, n);
      if (this.speakerHz > 0) {
        const inc = this.speakerHz / sampleRate;
        for (let s = pos; s < pos + n; s++) {
          this.speakerPhase += inc; if (this.speakerPhase >= 1) this.speakerPhase -= 1;
          out[s] += this.speakerPhase < 0.5 ? 0.06 : -0.06;
        }
      }
      if (this.music && !this.paused) this.tickPos += n;
      pos += n;
    }
    for (let c = 1; c < outputs[0].length; c++) outputs[0][c].set(out);
    return true;
  }
}

registerProcessor('electranoid-player', Player);
