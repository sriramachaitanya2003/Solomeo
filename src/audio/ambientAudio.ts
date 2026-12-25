/**
 * Procedural Ambient Soundscape for Solomeo (Web Audio API)
 * Inspired by warm Italian chamber strings, distant Umbrian breeze,
 * and subtle stone-hall resonance — zero external audio dependencies.
 */

export class SolomeoAudio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private droneGain: GainNode | null = null;
  private shimmerGain: GainNode | null = null;
  private breezeGain: GainNode | null = null;
  private breezeFilter: BiquadFilterNode | null = null;
  private enabled = false;
  private initialized = false;
  private oscs: OscillatorNode[] = [];

  public isEnabled(): boolean {
    return this.enabled;
  }

  public init(): void {
    if (this.initialized) return;
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();
    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = 0.0;
    this.masterGain.connect(this.ctx.destination);

    // Subtle warm low-pass master filter for velvet acoustic warmth
    const masterFilter = this.ctx.createBiquadFilter();
    masterFilter.type = 'lowpass';
    masterFilter.frequency.value = 1450;
    masterFilter.Q.value = 0.5;
    masterFilter.connect(this.masterGain);

    // 1. Warm cello/viola fifths pad (D2, A2, D3, F#3 softly detuned)
    this.droneGain = this.ctx.createGain();
    this.droneGain.gain.value = 0.16;
    this.droneGain.connect(masterFilter);

    const freqs = [
      { f: 73.42, type: 'triangle' as OscillatorType, g: 0.30, det: -4 },
      { f: 110.0, type: 'sine' as OscillatorType, g: 0.24, det: 3 },
      { f: 146.83, type: 'triangle' as OscillatorType, g: 0.14, det: -2 },
      { f: 185.0, type: 'sine' as OscillatorType, g: 0.07, det: 5 },
      { f: 220.0, type: 'sine' as OscillatorType, g: 0.06, det: -3 },
    ];

    freqs.forEach((cfg, idx) => {
      if (!this.ctx || !this.droneGain) return;
      const osc = this.ctx.createOscillator();
      osc.type = cfg.type;
      osc.frequency.value = cfg.f;
      osc.detune.value = cfg.det;

      const g = this.ctx.createGain();
      g.gain.value = cfg.g;

      // Gentle breathing LFO
      const lfo = this.ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = 0.06 + idx * 0.017;
      const lfoGain = this.ctx.createGain();
      lfoGain.gain.value = cfg.g * 0.28;
      lfo.connect(lfoGain);
      lfoGain.connect(g.gain);
      lfo.start();

      osc.connect(g);
      g.connect(this.droneGain);
      osc.start();
      this.oscs.push(osc, lfo);
    });

    // 2. Rotunda harmonic shimmer (A4 + E5) faded in near the sanctuary
    this.shimmerGain = this.ctx.createGain();
    this.shimmerGain.gain.value = 0.0;
    this.shimmerGain.connect(masterFilter);
    [440.0, 554.37, 659.25].forEach((f, i) => {
      if (!this.ctx || !this.shimmerGain) return;
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = f;
      const g = this.ctx.createGain();
      g.gain.value = i === 0 ? 0.032 : 0.018;
      osc.connect(g);
      g.connect(this.shimmerGain);
      osc.start();
      this.oscs.push(osc);
    });

    // 3. Soft Umbrian valley breeze & reflecting pool texture (filtered pink-ish noise)
    const bufferSize = this.ctx.sampleRate * 3;
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      data[i] = (lastOut + 0.02 * white) / 1.02;
      lastOut = data[i];
      data[i] *= 2.4;
    }

    const noise = this.ctx.createBufferSource();
    noise.buffer = buffer;
    noise.loop = true;

    this.breezeFilter = this.ctx.createBiquadFilter();
    this.breezeFilter.type = 'bandpass';
    this.breezeFilter.frequency.value = 280;
    this.breezeFilter.Q.value = 1.2;

    this.breezeGain = this.ctx.createGain();
    this.breezeGain.gain.value = 0.055;

    noise.connect(this.breezeFilter);
    this.breezeFilter.connect(this.breezeGain);
    this.breezeGain.connect(this.masterGain);
    noise.start();

    this.initialized = true;
  }

  public toggle(): boolean {
    if (!this.initialized) {
      this.init();
    }
    this.enabled = !this.enabled;
    if (this.ctx && this.masterGain) {
      if (this.enabled && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(this.enabled ? 0.42 : 0.0, now, 0.35);
    }
    return this.enabled;
  }

  public enable(): void {
    if (!this.enabled) {
      this.toggle();
    }
  }

  /** Modulates acoustics smoothly based on journey progress (0..1) */
  public updateSpatial(progress: number, isRotunda: boolean): void {
    if (!this.ctx || !this.shimmerGain || !this.breezeFilter || !this.droneGain || !this.enabled) return;
    const now = this.ctx.currentTime;
    const targetShimmer = isRotunda ? 0.72 : Math.max(0.0, (progress - 0.55) * 0.8);
    const targetFilter = isRotunda ? 420 : 210 + progress * 160;
    this.shimmerGain.gain.setTargetAtTime(targetShimmer, now, 0.6);
    this.breezeFilter.frequency.setTargetAtTime(targetFilter, now, 0.6);
    this.droneGain.gain.setTargetAtTime(isRotunda ? 0.20 : 0.14, now, 0.5);
  }

  /** Delicate acoustic chime when inspecting a garment */
  public playInspectChime(): void {
    if (!this.ctx || !this.masterGain || !this.enabled) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(587.33, now);
    osc.frequency.exponentialRampToValueAtTime(440.0, now + 1.1);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.09, now + 0.03);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 1.3);

    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 1.4);
  }

  public dispose(): void {
    this.oscs.forEach((o) => {
      try {
        o.stop();
      } catch {
        // already stopped
      }
    });
    if (this.ctx) {
      void this.ctx.close();
    }
  }
}
