// Sound: placeholder until the OPL2 synth is in place.
export class Sound {
  constructor(app, instruments) { this.app = app; this.instruments = instruments; this.playing = false; }
  call(addr, arg) { }
  playMusic(name, loop) { this.playing = false; }
  stopMusic() { this.playing = false; }
  pauseMusic(p) { }
  musicPlaying() { return this.playing; }
  speakerOff() { }
  speakerBeep(f) { }
  unlock() { }
}
