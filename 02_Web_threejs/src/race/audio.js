// Synthesised bike audio (no sample files): a two-oscillator engine with
// gears and firing pulses, wind and tyre noise per surface, and one-shots.
// The browser only allows sound after a key press or click, so unlock() is
// called from the first input.
export class BikeAudio {
  constructor() { this.ctx = null; this.muted = false; this.gear = 1; this.rpm = 0.2; this.shiftT = 0; }

  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    const c = this.ctx = new AC();
    this.master = c.createGain(); this.master.gain.value = this.muted ? 0 : 0.7;
    const comp = c.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4;
    this.master.connect(comp).connect(c.destination);

    // engine: saw + square an octave down -> waveshaper -> lowpass, amplitude pulsed by an LFO
    this.o1 = c.createOscillator(); this.o1.type = 'sawtooth';
    this.o2 = c.createOscillator(); this.o2.type = 'square';
    const mix = c.createGain(); mix.gain.value = 0.5;
    const o2g = c.createGain(); o2g.gain.value = 0.55;
    this.o1.connect(mix); this.o2.connect(o2g).connect(mix);
    const shaper = c.createWaveShaper(); shaper.curve = this.curve(2.2); shaper.oversample = '2x';
    this.eLP = c.createBiquadFilter(); this.eLP.type = 'lowpass'; this.eLP.Q.value = 2.5;
    this.pulse = c.createGain(); this.pulse.gain.value = 0.6;
    this.lfo = c.createOscillator(); this.lfo.type = 'square';
    const lfoAmt = c.createGain(); lfoAmt.gain.value = 0.35; this.lfo.connect(lfoAmt).connect(this.pulse.gain);
    this.eGain = c.createGain(); this.eGain.gain.value = 0;
    mix.connect(shaper).connect(this.eLP).connect(this.pulse).connect(this.eGain).connect(this.master);
    for (const o of [this.o1, this.o2, this.lfo]) o.start();

    // noise beds: wind (bandpass), surface (filter changes per surface)
    const noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate), d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    this.noise = noise;
    const bed = (type, f, q) => {
      const s = c.createBufferSource(); s.buffer = noise; s.loop = true;
      const fl = c.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q;
      const g = c.createGain(); g.gain.value = 0; s.connect(fl).connect(g).connect(this.master); s.start(); return { fl, g };
    };
    this.wind = bed('bandpass', 700, 0.6);
    this.surf = bed('lowpass', 500, 0.8);
    this.scrape = bed('bandpass', 2600, 3);
  }
  curve(k) { const n = 1024, a = new Float32Array(n); for (let i = 0; i < n; i++) { const x = i / (n - 1) * 2 - 1; a[i] = Math.tanh(k * x); } return a; }
  setMuted(m) { this.muted = m; if (this.master) this.master.gain.setTargetAtTime(m ? 0 : 0.7, this.ctx.currentTime, 0.05); }

  // speed in m/s; throttle 0..1; surface: water|sand|bone|pipe|road|null(air)
  update(dt, { speed, throttle, surface, scrape, running }) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, T = (p, v, k = 0.05) => p.setTargetAtTime(v, t, k);
    // gears: each gear covers a speed band; rpm 0.3..1 inside it
    const bands = [0, 9, 16, 23, 30, 38];
    let g = 1; while (g < bands.length - 1 && speed > bands[g]) g++;
    if (g !== this.gear) { this.shiftT = 0.12; this.gear = g; }
    const lo = bands[g - 1], hi = bands[g] ?? 45;
    let rpm = 0.3 + 0.7 * Math.min(1, Math.max(0, (speed - lo) / (hi - lo)));
    if (speed < 0.5) rpm = 0.18;
    if (this.shiftT > 0) { this.shiftT -= dt; rpm *= 0.78; }
    this.rpm += (rpm - this.rpm) * Math.min(1, dt * 10);
    const f = 34 + this.rpm * 120 + g * 6;
    T(this.o1.frequency, f, 0.02); T(this.o2.frequency, f * 0.5, 0.02); T(this.lfo.frequency, f * 0.25, 0.02);
    T(this.eLP.frequency, 350 + this.rpm * 1700 + throttle * 600, 0.04);
    T(this.eGain.gain, running ? 0.2 + throttle * 0.14 + this.rpm * 0.08 : 0.08, 0.06);
    const w = Math.min(1, speed / 36);
    T(this.wind.g.gain, w * w * 0.32, 0.1); T(this.wind.fl.frequency, 500 + speed * 40, 0.1);
    const SURF = { water: [1800, 0.22], sand: [420, 0.3], bone: [900, 0.12], pipe: [1300, 0.14], road: [2600, 0.07] };
    const s = surface ? SURF[surface] : [300, 0];
    T(this.surf.fl.frequency, s[0], 0.08); T(this.surf.g.gain, s[1] * Math.min(1, speed / 20), 0.08);
    T(this.scrape.g.gain, scrape ? 0.25 : 0, 0.03);
  }

  // one-shots ----------------------------------------------------------------
  env(node, a, peak, d) { const g = this.ctx.createGain(), t = this.ctx.currentTime; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.001, t + a + d); node.connect(g).connect(this.master); return g; }
  noiseShot(type, f0, f1, dur, peak) {
    if (!this.ctx) return; const c = this.ctx, s = c.createBufferSource(); s.buffer = this.noise;
    const fl = c.createBiquadFilter(); fl.type = type; fl.frequency.setValueAtTime(f0, c.currentTime); fl.frequency.exponentialRampToValueAtTime(f1, c.currentTime + dur);
    s.connect(fl); this.env(fl, 0.01, peak, dur); s.start(); s.stop(c.currentTime + dur + 0.1);
  }
  tone(f0, f1, dur, peak, type = 'sine', delay = 0) {
    if (!this.ctx) return; const c = this.ctx, o = c.createOscillator(), t = c.currentTime + delay; o.type = type;
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = c.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(peak, t + 0.01); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(this.master); o.start(t); o.stop(t + dur + 0.05);
  }
  leap() { this.noiseShot('bandpass', 500, 2400, 0.45, 0.5); }
  land(power = 1) { this.tone(120, 40, 0.35, 0.6 * power); this.noiseShot('lowpass', 1200, 200, 0.3, 0.4 * power); }
  hit() { this.tone(90, 30, 0.5, 0.8, 'square'); this.noiseShot('lowpass', 3000, 300, 0.6, 0.7); }
  checkpoint() { this.tone(880, 880, 0.18, 0.18, 'triangle'); this.tone(1320, 1320, 0.3, 0.16, 'triangle', 0.1); }
  beep(hi) { this.tone(hi ? 1180 : 660, hi ? 1180 : 660, hi ? 0.45 : 0.16, 0.2, 'square'); }
  fall() { this.noiseShot('bandpass', 1500, 200, 1.0, 0.35); }
  blast(heavy) { this.tone(heavy ? 70 : 110, 28, heavy ? 0.9 : 0.6, 0.7, 'sawtooth'); this.noiseShot('lowpass', 4000, 120, heavy ? 1.1 : 0.7, 0.8); }
  whoosh() { this.noiseShot('bandpass', 300, 3000, 0.7, 0.45); }
}
