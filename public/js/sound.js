// Sound: no files, everything is synthesised with Web Audio. Off by default; when on, it plays sea ambience and event sounds.
export class Sound {
  constructor() { this.on = false; this.ctx = null; this.last = {}; this.night = 0; }

  ensure() {
    if (this.ctx) return;
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0.55;
    const comp = ctx.createDynamicsCompressor();
    this.master.connect(comp).connect(ctx.destination);
    // brown noise -> sound of waves
    const len = ctx.sampleRate * 4;
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      let last = 0;
      for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; last = (last + 0.02 * w) / 1.02; d[i] = last * 3.2; }
    }
    this.noise = buf;
    const src = ctx.createBufferSource();
    src.buffer = buf; src.loop = true;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 520;
    const sea = ctx.createGain(); sea.gain.value = 0.22;
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.09;
    const lfoGain = ctx.createGain(); lfoGain.gain.value = 0.14;
    lfo.connect(lfoGain).connect(sea.gain);
    src.connect(lp).connect(sea).connect(this.master);
    src.start(); lfo.start();
    this.seaGain = sea;
    this.cricketT = 0;
    this.loop = setInterval(() => this.ambient(), 700);
  }

  async setOn(v) {
    this.on = v;
    if (v) { this.ensure(); await this.ctx.resume(); this.play('select'); }
    else if (this.ctx) await this.ctx.suspend();
  }

  ambient() {
    if (!this.on || !this.ctx || this.night < 0.5 || Math.random() > 0.55) return;
    // cricket: a short, high-pitched triple chirp
    const t = this.ctx.currentTime;
    const f = 4200 + Math.random() * 600;
    for (let i = 0; i < 3; i++) this.tone(f, t + i * 0.07, 0.035, 0.012 * this.night, 'sine');
  }

  tone(freq, at, dur, vol, type = 'sine', to) {
    const ctx = this.ctx;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, at);
    if (to) o.frequency.exponentialRampToValueAtTime(to, at + dur);
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(vol, at + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    o.connect(g).connect(this.master);
    o.start(at); o.stop(at + dur + 0.05);
  }

  noiseBurst(at, dur, vol, freq, q = 1, type = 'bandpass', to) {
    const ctx = this.ctx;
    const s = ctx.createBufferSource(); s.buffer = this.noise;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, at); f.Q.value = q;
    if (to) f.frequency.exponentialRampToValueAtTime(to, at + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, at);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    s.connect(f).connect(g).connect(this.master);
    s.start(at, Math.random() * 3); s.stop(at + dur + 0.05);
  }

  play(kind) {
    if (!this.on || !this.ctx) return;
    const now = performance.now();
    const gap = { tool: 220, splash: 300, pop: 400 }[kind] || 80;
    if (now - (this.last[kind] || 0) < gap) return;
    this.last[kind] = now;
    const t = this.ctx.currentTime + 0.01;
    switch (kind) {
      case 'tool': this.tone(900 + Math.random() * 300, t, 0.07, 0.05, 'triangle', 520); break;
      case 'select': this.tone(660, t, 0.09, 0.06, 'sine', 880); break;
      case 'waiting': this.tone(784, t, 1.1, 0.1); this.tone(1176, t + 0.16, 1.3, 0.08); break;
      case 'done': [523, 659, 784, 1046].forEach((f, i) => this.tone(f, t + i * 0.085, 0.45, 0.07, 'triangle')); break;
      case 'error': this.tone(220, t, 0.5, 0.09, 'sawtooth', 110); this.tone(233, t + 0.02, 0.5, 0.05, 'square', 116); break;
      case 'pop': this.noiseBurst(t, 0.12, 0.25, 2400, 2); break;
      case 'lift': this.tone(300, t, 0.25, 0.05, 'sine', 700); break;
      case 'throw': this.noiseBurst(t, 0.35, 0.35, 600, 1.5, 'bandpass', 2600); break;
      case 'splash': this.noiseBurst(t, 0.6, 0.5, 1400, 0.7, 'lowpass', 300); this.tone(180, t, 0.25, 0.05, 'sine', 70); break;
      case 'arrive': this.tone(392, t, 0.3, 0.05, 'sine'); this.tone(587, t + 0.1, 0.35, 0.05, 'sine'); break;
      default: break;
    }
  }
}
