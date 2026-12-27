import { VehicleTelemetry } from '../types';

/**
 * Lightweight Web Audio synthesizer for 1.5L Inline-4 (1NZ-FE) engine,
 * optional turbo spool + blow-off valve, and tire screech based on slip.
 */
export class EngineAudio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private oscMain: OscillatorNode | null = null;
  private oscSub: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;

  private turboOsc: OscillatorNode | null = null;
  private turboGain: GainNode | null = null;

  private skidGain: GainNode | null = null;
  private skidFilter: BiquadFilterNode | null = null;

  public enabled = false;

  public toggle(): boolean {
    if (!this.ctx) {
      this.init();
    }
    this.enabled = !this.enabled;
    if (this.ctx && this.masterGain) {
      if (this.enabled && this.ctx.state === 'suspended') {
        this.ctx.resume();
      }
      this.masterGain.gain.setTargetAtTime(this.enabled ? 0.28 : 0.0, this.ctx.currentTime, 0.05);
    }
    return this.enabled;
  }

  private init(): void {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    this.ctx = ctx;

    const master = ctx.createGain();
    master.gain.value = 0;
    master.connect(ctx.destination);
    this.masterGain = master;

    // 4-cylinder firing frequency: (RPM / 60) * 2
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 260;
    filter.Q.value = 2.4;

    const engGain = ctx.createGain();
    engGain.gain.value = 0.22;

    const osc1 = ctx.createOscillator();
    osc1.type = 'sawtooth';
    osc1.frequency.value = 55;

    const osc2 = ctx.createOscillator();
    osc2.type = 'triangle';
    osc2.frequency.value = 27.5;

    osc1.connect(filter);
    osc2.connect(filter);
    filter.connect(engGain);
    engGain.connect(master);

    osc1.start();
    osc2.start();

    this.oscMain = osc1;
    this.oscSub = osc2;
    this.engineFilter = filter;
    this.engineGain = engGain;

    // Turbo whistle oscillator
    const turboOsc = ctx.createOscillator();
    turboOsc.type = 'sine';
    turboOsc.frequency.value = 1800;
    const turboGain = ctx.createGain();
    turboGain.gain.value = 0;
    turboOsc.connect(turboGain);
    turboGain.connect(master);
    turboOsc.start();
    this.turboOsc = turboOsc;
    this.turboGain = turboGain;

    // Tire screech noise
    const bufSize = ctx.sampleRate * 1.5;
    const noiseBuf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
    const data = noiseBuf.getChannelData(0);
    for (let i = 0; i < bufSize; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    const noiseSrc = ctx.createBufferSource();
    noiseSrc.buffer = noiseBuf;
    noiseSrc.loop = true;

    const skidFilter = ctx.createBiquadFilter();
    skidFilter.type = 'bandpass';
    skidFilter.frequency.value = 1250;
    skidFilter.Q.value = 4.5;

    const skidGain = ctx.createGain();
    skidGain.gain.value = 0;

    noiseSrc.connect(skidFilter);
    skidFilter.connect(skidGain);
    skidGain.connect(master);
    noiseSrc.start();

    this.skidFilter = skidFilter;
    this.skidGain = skidGain;
  }

  public update(tel: VehicleTelemetry): void {
    if (!this.enabled || !this.ctx || !this.oscMain || !this.oscSub || !this.engineFilter || !this.engineGain) {
      return;
    }
    const now = this.ctx.currentTime;
    const firingHz = Math.max(24, (tel.rpm / 60) * 2.0);
    this.oscMain.frequency.setTargetAtTime(firingHz, now, 0.03);
    this.oscSub.frequency.setTargetAtTime(firingHz * 0.5, now, 0.03);

    const load = 0.25 + tel.throttle * 0.75;
    this.engineFilter.frequency.setTargetAtTime(160 + firingHz * 2.6 * load, now, 0.04);
    this.engineGain.gain.setTargetAtTime(0.16 + load * 0.20, now, 0.04);

    if (this.turboOsc && this.turboGain) {
      const boostNorm = Math.min(1, tel.boostBar / 1.0);
      this.turboOsc.frequency.setTargetAtTime(1600 + boostNorm * 2800, now, 0.05);
      this.turboGain.gain.setTargetAtTime(boostNorm * 0.06, now, 0.05);
    }

    if (this.skidGain && this.skidFilter) {
      let maxSkid = 0;
      for (let i = 0; i < 4; i++) {
        if (tel.wheels[i].skidIntensity > maxSkid) maxSkid = tel.wheels[i].skidIntensity;
      }
      const isDirt = tel.surface === 'gravel' || tel.surface === 'offroad';
      this.skidFilter.frequency.setTargetAtTime(isDirt ? 520 : 1350, now, 0.05);
      this.skidFilter.Q.setTargetAtTime(isDirt ? 1.2 : 5.5, now, 0.05);
      this.skidGain.gain.setTargetAtTime(maxSkid * (isDirt ? 0.16 : 0.24), now, 0.04);
    }
  }
}
