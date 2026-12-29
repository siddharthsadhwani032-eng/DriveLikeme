// Web Audio engine: RPM-driven engine synthesis, tyre squeal, wind, rain, thunder,
// birds and horn. All sounds are synthesized procedurally (no third-party audio assets).
export interface AudioFrame {
  rpm: number;
  throttle: number;
  speedKmh: number;
  slip: number;
  rain: number;
  wind: number;
  storm: number;
  day: number;
  countryside: number;
  horn: boolean;
  braking: number;
  engineOn: boolean;
}

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private noiseBuf!: AudioBuffer;
  private eng!: { o1: OscillatorNode; o2: OscillatorNode; lp: BiquadFilterNode; g: GainNode; intake: BiquadFilterNode; ig: GainNode; src: AudioBufferSourceNode };
  private tire!: { src: AudioBufferSourceNode; bp: BiquadFilterNode; g: GainNode };
  private wind!: { src: AudioBufferSourceNode; lp: BiquadFilterNode; g: GainNode };
  private rain!: { src: AudioBufferSourceNode; hp: BiquadFilterNode; g: GainNode };
  private horn!: { o1: OscillatorNode; o2: OscillatorNode; g: GainNode };
  private nextBird = 0;
  volume = 0.8;
  enabled = true;

  get started(): boolean {
    return this.ctx !== null;
  }

  start(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AC();
    this.ctx = ctx;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 4;
    this.master = ctx.createGain();
    this.master.gain.value = this.volume;
    this.master.connect(comp).connect(ctx.destination);

    // White noise buffer (2 s, looped)
    const len = ctx.sampleRate * 2;
    this.noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    let b = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      b = (b + 0.02 * w) / 1.02; // brown-ish
      d[i] = b * 3.5 * 0.6 + w * 0.15;
    }
    const noise = (): AudioBufferSourceNode => {
      const s = ctx.createBufferSource();
      s.buffer = this.noiseBuf;
      s.loop = true;
      s.start();
      return s;
    };

    // Engine: two detuned sawtooth/square oscillators through a low-pass, plus intake noise
    const o1 = ctx.createOscillator();
    o1.type = 'sawtooth';
    const o2 = ctx.createOscillator();
    o2.type = 'square';
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 500;
    lp.Q.value = 2;
    const g = ctx.createGain();
    g.gain.value = 0;
    o1.connect(lp);
    o2.connect(lp);
    lp.connect(g).connect(this.master);
    const intakeSrc = noise();
    const intake = ctx.createBiquadFilter();
    intake.type = 'bandpass';
    intake.frequency.value = 400;
    intake.Q.value = 1.5;
    const ig = ctx.createGain();
    ig.gain.value = 0;
    intakeSrc.connect(intake).connect(ig).connect(this.master);
    o1.start();
    o2.start();
    this.eng = { o1, o2, lp, g, intake, ig, src: intakeSrc };

    // Tyres
    const tSrc = noise();
    const tbp = ctx.createBiquadFilter();
    tbp.type = 'bandpass';
    tbp.frequency.value = 1400;
    tbp.Q.value = 3;
    const tg = ctx.createGain();
    tg.gain.value = 0;
    tSrc.connect(tbp).connect(tg).connect(this.master);
    this.tire = { src: tSrc, bp: tbp, g: tg };

    // Wind
    const wSrc = noise();
    const wlp = ctx.createBiquadFilter();
    wlp.type = 'lowpass';
    wlp.frequency.value = 700;
    const wg = ctx.createGain();
    wg.gain.value = 0;
    wSrc.connect(wlp).connect(wg).connect(this.master);
    this.wind = { src: wSrc, lp: wlp, g: wg };

    // Rain
    const rSrc = noise();
    const rhp = ctx.createBiquadFilter();
    rhp.type = 'highpass';
    rhp.frequency.value = 1800;
    const rg = ctx.createGain();
    rg.gain.value = 0;
    rSrc.connect(rhp).connect(rg).connect(this.master);
    this.rain = { src: rSrc, hp: rhp, g: rg };

    // Horn
    const h1 = ctx.createOscillator();
    h1.type = 'square';
    h1.frequency.value = 415;
    const h2 = ctx.createOscillator();
    h2.type = 'square';
    h2.frequency.value = 494;
    const hg = ctx.createGain();
    hg.gain.value = 0;
    h1.connect(hg);
    h2.connect(hg);
    hg.connect(this.master);
    h1.start();
    h2.start();
    this.horn = { o1: h1, o2: h2, g: hg };
  }

  setVolume(v: number): void {
    this.volume = v;
    if (this.master) this.master.gain.setTargetAtTime(v, this.ctx!.currentTime, 0.1);
  }

  /** Called every frame with the latest state. */
  update(f: AudioFrame): void {
    if (!this.ctx || !this.enabled) return;
    const t = this.ctx.currentTime;
    const rpmN = Math.min(1, Math.max(0, (f.rpm - 800) / 7000));
    const base = Math.max(25, (f.rpm / 60) * 2);
    this.eng.o1.frequency.setTargetAtTime(base, t, 0.03);
    this.eng.o2.frequency.setTargetAtTime(base * 0.5, t, 0.03);
    this.eng.lp.frequency.setTargetAtTime(350 + rpmN * 1800 + f.throttle * 900, t, 0.05);
    this.eng.g.gain.setTargetAtTime(f.engineOn ? 0.06 + f.throttle * 0.12 + rpmN * 0.05 : 0.0, t, 0.05);
    this.eng.intake.frequency.setTargetAtTime(300 + rpmN * 900, t, 0.05);
    this.eng.ig.gain.setTargetAtTime(0.02 + f.throttle * 0.06, t, 0.05);

    const tireG = Math.min(0.22, Math.max(0, f.slip - 0.25) * 0.35 + f.braking * (f.speedKmh > 20 ? 0.03 : 0));
    this.tire.g.gain.setTargetAtTime(tireG, t, 0.05);
    this.tire.bp.frequency.setTargetAtTime(1100 + f.slip * 600, t, 0.1);

    const windG = Math.min(0.14, (f.speedKmh / 280) * 0.12 * (0.6 + f.wind * 0.6));
    this.wind.g.gain.setTargetAtTime(windG, t, 0.2);
    this.wind.lp.frequency.setTargetAtTime(400 + f.speedKmh * 4, t, 0.2);

    this.rain.g.gain.setTargetAtTime(f.rain * 0.16 + f.storm * 0.05, t, 0.3);

    this.horn.g.gain.setTargetAtTime(f.horn ? 0.13 : 0, t, 0.01);

    // Birds (daytime countryside): occasional chirps
    if (t > this.nextBird && f.day > 0.5 && f.rain < 0.1 && f.countryside > 0.4) {
      this.chirp(t);
      this.nextBird = t + 1.5 + Math.random() * 4.5;
    } else if (t > this.nextBird) {
      this.nextBird = t + 2;
    }
  }

  private chirp(t: number): void {
    const ctx = this.ctx!;
    const n = 2 + Math.floor(Math.random() * 3);
    for (let k = 0; k < n; k++) {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      const st = t + k * (0.12 + Math.random() * 0.08);
      const f0 = 2200 + Math.random() * 1200;
      o.frequency.setValueAtTime(f0, st);
      o.frequency.exponentialRampToValueAtTime(f0 * (1.3 + Math.random() * 0.4), st + 0.07);
      g.gain.setValueAtTime(0, st);
      g.gain.linearRampToValueAtTime(0.02, st + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0005, st + 0.09);
      o.connect(g).connect(this.master);
      o.start(st);
      o.stop(st + 0.12);
    }
  }

  /** Procedural thunder: decaying low-passed noise with a random rumble. */
  thunder(strength: number): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const dur = 4 + Math.random() * 3;
    const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * dur), ctx.sampleRate);
    const d = buf.getChannelData(0);
    let b = 0;
    for (let i = 0; i < d.length; i++) {
      b = (b + 0.04 * (Math.random() * 2 - 1)) / 1.04;
      const tt = i / ctx.sampleRate;
      const env = Math.min(1, tt / 0.04) * Math.exp(-tt * 0.9);
      d[i] = b * 6 * env;
    }
    const s = ctx.createBufferSource();
    s.buffer = buf;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 380;
    const g = ctx.createGain();
    g.gain.value = 0.9 * strength;
    s.connect(lp).connect(g).connect(this.master);
    s.start(ctx.currentTime + 0.05);
  }

  /** Short gear / impact thump for collisions. */
  impact(strength: number): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(120, ctx.currentTime);
    o.frequency.exponentialRampToValueAtTime(40, ctx.currentTime + 0.25);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.5 * strength, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.3);
    o.connect(g).connect(this.master);
    o.start();
    o.stop(ctx.currentTime + 0.32);
  }
}
