// Sound front end: maps the original's sound calls (segment 0928 effects,
// segment 0E89 music) onto the AudioWorklet synthesizer.

// 0928:xxxx -> [instrument/voice, MIDI note, velocity] or note off
const SFX = {
  0xbe: [5, 0x48, 0xff], 0xcf: [6, 0x30, 0xff], 0xe0: [7, 0x40, 0xcc], 0xf1: [8, 0x32, 0xff],
  0x102: [9, 0x30, 0xff], 0x113: [9, 0x24, 0xff], 0x124: [10, 0x18, 0xff], 0x135: [10, 0x18, 0xcc],
  0x146: [11, 0x18, 0xaa], 0x157: [11, 0x24, 0xaa], 0x168: [12, 0x30, 0xff], 0x179: [13, 0x24, 0xbb],
  0x18a: [14, 0x24, 0xff],
};
const OFF = { 0x1e5: 9, 0x1f1: 9, 0x1fd: 11, 0x209: 12, 0x215: 13, 0x221: 11, 0x22d: 14, 0x239: 15 };

export class Sound {
  constructor(app, instruments) {
    this.app = app;
    this.instruments = instruments;
    this.node = null; this.ctx = null;
    this.playing = false;
    this.pending = [];
    this.pcFreqs = app.ds.words(0x11c, 100);
  }
  async unlock() {
    if (this.ctx) { if (this.ctx.state !== 'running') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      this.ctx = new AC();
      await this.ctx.audioWorklet.addModule(new URL('./opl-worklet.js', import.meta.url));
      this.node = new AudioWorkletNode(this.ctx, 'electranoid-player', { outputChannelCount: [2] });
      const gain = this.ctx.createGain(); gain.gain.value = 0.8;
      this.node.connect(gain).connect(this.ctx.destination);
      this.node.port.onmessage = e => { if ('playing' in e.data) this.playing = e.data.playing; };
      // 0928:0000 effect instruments go to slots 5..15
      this.instruments.forEach((d, i) => this.post({ op: 'instr', slot: i + 5, data: new Uint8Array(d) }));
      for (const m of this.pending) this.post(m);
      this.pending = [];
    } catch (e) { console.warn('audio unavailable', e); this.ctx = null; }
  }
  post(m) {
    if (this.node) { this.node.port.postMessage(m); return; }
    // before audio is unlocked only the current tune matters
    if (m.op === 'music') this.pending = [m];
    else if (m.op === 'stop') this.pending = [];
  }

  get sb() { return this.app.soundSource === 1; }
  // 0928 effect entry points
  call(addr, arg) {
    const a = this.app;
    if (!a.sfxOn || !this.sb) return;
    if (addr === 0x19b) {
      if (arg < 3) this.post({ op: 'sfxOn', instr: 15, note: [0x48, 0x4d, 0x54][arg], vel: 0xff });
      else this.post({ op: 'sfxOff', instr: 15 });
      return;
    }
    if (addr === 0x245) { this.post({ op: 'sfxAllOff' }); return; }
    if (SFX[addr]) { const [i, n, v] = SFX[addr]; this.post({ op: 'sfxOn', instr: i, note: n, vel: v }); return; }
    if (OFF[addr] !== undefined) this.post({ op: 'sfxOff', instr: OFF[addr] });
  }
  // 0E89:00E7 + 0445
  playMusic(name, loop) {
    const a = this.app;
    if (!a.musicOn) return;
    const file = (this.sb ? 'SB_' : 'PC_') + name + '.FMF';
    if (!a.res.has(file)) return;
    const data = a.res.file(file).slice();
    this.playing = true;
    this.post({ op: 'music', data, loop, pc: !this.sb, freqs: this.pcFreqs });
  }
  stopMusic() { this.playing = false; this.post({ op: 'stop' }); }   // 0E89:050D
  pauseMusic() { }                     // 0E89:0050 is an empty routine in v1.11s
  musicPlaying() { return !!this.node && this.playing; }
  // PC speaker (Turbo Pascal Sound/NoSound)
  speakerOff() { if (this.speakerOn) { this.speakerOn = false; this.post({ op: 'speaker', hz: 0 }); } }
  speakerBeep(hz) { this.speakerOn = true; this.post({ op: 'speaker', hz }); }
}
