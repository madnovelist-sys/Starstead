// A small original Web Audio synth: ambience, generative music and tactile effects.
// Nothing is downloaded; everything is synthesised.

const PENTA = [0, 2, 4, 7, 9];

export class Audio {
  constructor() {
    this.ctx = null;
    this.enabled = localStorage.getItem("starstead.sound") !== "off";
    this.scrubGain = null;
    this.amb = null;
    this.musicT = 0;
    this.scene = null;
  }

  start() {
    if (this.ctx) { this.ctx.resume?.(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    this.master = ctx.createGain(); this.master.gain.value = this.enabled ? 0.55 : 0; this.master.connect(ctx.destination);
    this.sfx = ctx.createGain(); this.sfx.gain.value = 0.8; this.sfx.connect(this.master);
    this.musicBus = ctx.createGain(); this.musicBus.gain.value = 0.22; this.musicBus.connect(this.master);
    this.ambBus = ctx.createGain(); this.ambBus.gain.value = 0.5; this.ambBus.connect(this.master);
    // shared noise buffer
    const len = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    let b = 0;
    for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; b = 0.97 * b + 0.03 * w; d[i] = w * 0.5 + b * 2.2; }
    // simple reverb
    this.verb = ctx.createConvolver();
    const ir = ctx.createBuffer(2, ctx.sampleRate * 2.2, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const dd = ir.getChannelData(ch); for (let i = 0; i < dd.length; i++) dd[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / dd.length, 3); }
    this.verb.buffer = ir;
    this.verbGain = ctx.createGain(); this.verbGain.gain.value = 0.35;
    this.verb.connect(this.verbGain); this.verbGain.connect(this.master);
    // continuous scrub voice
    const src = ctx.createBufferSource(); src.buffer = this.noise; src.loop = true;
    this.scrubFilter = ctx.createBiquadFilter(); this.scrubFilter.type = "bandpass"; this.scrubFilter.frequency.value = 1800; this.scrubFilter.Q.value = 1.4;
    this.scrubGain = ctx.createGain(); this.scrubGain.gain.value = 0;
    src.connect(this.scrubFilter); this.scrubFilter.connect(this.scrubGain); this.scrubGain.connect(this.sfx); src.start();
    // squeak voice for glass
    this.squeak = ctx.createOscillator(); this.squeak.type = "triangle"; this.squeak.frequency.value = 1400;
    this.squeakGain = ctx.createGain(); this.squeakGain.gain.value = 0;
    this.squeak.connect(this.squeakGain); this.squeakGain.connect(this.sfx); this.squeak.start();
    this.setScene(this.scene || "homestead", false, false);
  }

  toggle(on) {
    this.enabled = on ?? !this.enabled;
    localStorage.setItem("starstead.sound", this.enabled ? "on" : "off");
    if (this.master) this.master.gain.setTargetAtTime(this.enabled ? 0.55 : 0, this.ctx.currentTime, 0.1);
    return this.enabled;
  }

  stop() {
    if (this.ctx) { this.ctx.suspend?.(); }
  }

  now() { return this.ctx ? this.ctx.currentTime : 0; }

  tone(freq, dur, { type = "sine", vol = 0.2, attack = 0.005, at = 0, bus = this.sfx, verb = 0.2, slide = 0, detune = 0 } = {}) {
    if (!this.ctx || !this.enabled) return;
    const t = this.now() + at;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t); o.detune.value = detune;
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq * slide), t + dur);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(bus);
    if (verb) { const v = this.ctx.createGain(); v.gain.value = verb; g.connect(v); v.connect(this.verb); }
    o.start(t); o.stop(t + dur + 0.05);
  }

  burst(dur, { freq = 1200, q = 1, vol = 0.2, type = "bandpass", at = 0, slide = 0 } = {}) {
    if (!this.ctx || !this.enabled) return;
    const t = this.now() + at;
    const s = this.ctx.createBufferSource(); s.buffer = this.noise;
    const f = this.ctx.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
    if (slide) f.frequency.exponentialRampToValueAtTime(freq * slide, t + dur);
    const g = this.ctx.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(this.sfx);
    s.start(t, Math.random() * 1.5); s.stop(t + dur + 0.05);
  }

  // ------------------------------------------------------------------ effects
  step(ground, left) {
    if (ground === "wood") this.burst(0.07, { freq: left ? 380 : 330, q: 3, vol: 0.22, type: "bandpass" });
    else this.burst(0.09, { freq: left ? 900 : 760, q: 0.8, vol: 0.06, type: "lowpass" });
  }
  scrub(tool, intensity) {
    if (!this.ctx) return;
    const t = this.now();
    const f = { broom: 3200, scrub: 1500, cloth: 2400, scraper: 4200, finish: 1100 }[tool] || 2000;
    this.scrubFilter.frequency.setTargetAtTime(f * (0.85 + intensity * 0.3), t, 0.05);
    this.scrubGain.gain.setTargetAtTime(this.enabled ? Math.min(0.35, intensity * 0.32) : 0, t, 0.04);
    const sq = tool === "cloth" && intensity > 0.55 ? (intensity - 0.55) * 0.06 : 0;
    this.squeak.frequency.setTargetAtTime(1300 + intensity * 600 + Math.sin(t * 40) * 80, t, 0.02);
    this.squeakGain.gain.setTargetAtTime(this.enabled ? sq : 0, t, 0.05);
  }
  pickup() { this.tone(660, 0.18, { type: "triangle", vol: 0.16 }); this.tone(990, 0.22, { type: "triangle", vol: 0.12, at: 0.07 }); }
  click() { this.tone(520, 0.06, { type: "square", vol: 0.04, verb: 0 }); }
  deny() { this.tone(220, 0.16, { type: "triangle", vol: 0.12, slide: 0.8 }); }
  sparkle() {
    [0, 4, 7, 12, 16].forEach((n, i) => this.tone(880 * Math.pow(2, n / 12), 0.5, { type: "sine", vol: 0.09, at: i * 0.06, verb: 0.5 }));
  }
  complete() {
    [0, 7, 12, 16, 19, 24].forEach((n, i) => this.tone(523 * Math.pow(2, n / 12), 1.2, { type: "triangle", vol: 0.1, at: i * 0.09, verb: 0.6 }));
  }
  discovery() {
    [0, 4, 7, 11, 14].forEach((n, i) => this.tone(392 * Math.pow(2, n / 12), 1.6, { type: "sine", vol: 0.1, at: i * 0.14, verb: 0.7 }));
  }
  craft() { for (let i = 0; i < 3; i++) this.burst(0.08, { freq: 2400, q: 6, vol: 0.25, at: i * 0.16 }); this.tone(784, 0.4, { at: 0.5, vol: 0.1 }); }
  hammer() { this.burst(0.05, { freq: 950, q: 3, vol: 0.28 }); this.tone(170, 0.09, { type: "triangle", vol: 0.1, verb: 0.1 }); }
  door() { this.burst(0.35, { freq: 300, q: 2, vol: 0.18, slide: 0.6 }); this.tone(140, 0.25, { type: "triangle", vol: 0.08, at: 0.2 }); }
  splash() { this.burst(0.6, { freq: 1800, q: 0.6, vol: 0.18, slide: 0.5 }); }
  creature(kind) {
    if (kind === "curious") { this.tone(520, 0.25, { type: "sine", vol: 0.12, slide: 1.5 }); this.tone(780, 0.2, { type: "sine", vol: 0.08, at: 0.18, slide: 1.3 }); }
    else if (kind === "alarmed") { this.tone(700, 0.18, { type: "sawtooth", vol: 0.06, slide: 0.6 }); this.tone(600, 0.2, { type: "sawtooth", vol: 0.05, at: 0.12, slide: 0.6 }); }
    else if (kind === "happy") { for (let i = 0; i < 6; i++) this.tone(180 + (i % 2) * 8, 0.12, { type: "triangle", vol: 0.1, at: i * 0.09, verb: 0.1 }); this.tone(660, 0.4, { vol: 0.07, at: 0.5, slide: 1.2 }); }
    else if (kind === "eat") { for (let i = 0; i < 3; i++) this.burst(0.05, { freq: 900, q: 3, vol: 0.12, at: i * 0.18 }); }
    else this.tone(440, 0.3, { type: "sine", vol: 0.08, slide: 1.2 });
  }
  bond() {
    [0, 4, 7, 12, 7, 12, 16, 19].forEach((n, i) => this.tone(440 * Math.pow(2, n / 12), 0.9, { type: "triangle", vol: 0.09, at: i * 0.12, verb: 0.6 }));
  }

  // ------------------------------------------------------------------ ambience & music
  setScene(scene, night, rain) {
    this.scene = scene;
    if (!this.ctx) return;
    const key = `${scene}:${night}:${rain}`;
    if (this.ambKey === key) return;
    this.ambKey = key;
    const t = this.now();
    if (this.amb) { const old = this.amb; old.g.gain.setTargetAtTime(0, t, 0.6); setTimeout(() => { try { old.s.stop(); } catch (e) {} }, 2500); }
    const s = this.ctx.createBufferSource(); s.buffer = this.noise; s.loop = true;
    const f = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain(); g.gain.value = 0;
    if (scene === "interior") { f.type = "lowpass"; f.frequency.value = 260; }
    else if (rain) { f.type = "highpass"; f.frequency.value = 1400; }
    else { f.type = "bandpass"; f.frequency.value = scene === "fernwild" ? 700 : 500; f.Q.value = 0.5; }
    s.connect(f); f.connect(g); g.connect(this.ambBus); s.start(0, Math.random());
    const vol = scene === "interior" ? 0.12 : rain ? 0.34 : 0.16;
    g.gain.setTargetAtTime(vol, t, 1.2);
    this.amb = { s, g, f };
    this.night = night; this.rain = rain;
  }

  tick(dt) {
    if (!this.ctx || !this.enabled) return;
    // wind swells
    if (this.amb && this.scene !== "interior") {
      const w = 0.5 + 0.5 * Math.sin(this.now() * 0.21) * Math.sin(this.now() * 0.13);
      this.amb.f.frequency.setTargetAtTime((this.scene === "fernwild" ? 600 : 420) + w * 500, this.now(), 0.5);
    }
    // creature-of-the-planet calls: birds by day, crickets at night
    this.critterT = (this.critterT ?? 2) - dt;
    if (this.critterT <= 0 && this.scene !== "interior") {
      if (this.night) {
        for (let i = 0; i < 4; i++) this.tone(4200 + Math.random() * 200, 0.04, { type: "sine", vol: 0.025, at: i * 0.07, verb: 0.1, bus: this.ambBus });
        this.critterT = 0.8 + Math.random() * 1.6;
      } else if (!this.rain) {
        const base = 1800 + Math.random() * 1600;
        const n = 2 + ((Math.random() * 4) | 0);
        for (let i = 0; i < n; i++) this.tone(base * (1 + (i % 2) * 0.18), 0.09, { type: "sine", vol: 0.035, at: i * 0.11, slide: 1.25, bus: this.ambBus, verb: 0.3 });
        this.critterT = 2 + Math.random() * 5;
      } else this.critterT = 3;
    }
    // generative music: soft pentatonic plucks
    this.musicT -= dt;
    if (this.musicT <= 0) {
      const root = { homestead: 262, fernwild: 220, interior: 294, workshop: 294 }[this.scene] || 262;
      const n = 1 + ((Math.random() * 3) | 0);
      for (let i = 0; i < n; i++) {
        const deg = PENTA[(Math.random() * PENTA.length) | 0] + (Math.random() < 0.3 ? 12 : 0);
        this.tone(root * Math.pow(2, deg / 12), 2.4, { type: "triangle", vol: this.night ? 0.07 : 0.1, at: i * 0.42, attack: 0.02, bus: this.musicBus, verb: 0.8 });
      }
      if (Math.random() < 0.35) this.tone(root / 2, 4, { type: "sine", vol: 0.09, bus: this.musicBus, attack: 0.6, verb: 0.5 });
      this.musicT = 3.5 + Math.random() * 5;
    }
  }
}
