/**
 * Lightweight procedural WebAudio sound effects for physical Control Room key
 * insertion, turning, locking, and door movement. Safely no-ops in headless/Node environments.
 */
export class SoundEffects {
  private ctx: AudioContext | null = null;
  private volume = 0.8;
  private muted = false;
  private engineOsc: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private ambienceSrc: AudioBufferSourceNode | null = null;
  private ambienceGain: GainNode | null = null;
  private ambienceKind: 'none' | 'store' | 'warehouse' | 'stairs' = 'none';
  private sizzleGain: GainNode | null = null;
  private sizzleSrc: AudioBufferSourceNode | null = null;

  setVolume(volume: number): void {
    this.volume = Math.max(0, Math.min(1, volume));
    this.applyLoopGains();
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.applyLoopGains();
  }

  getVolume(): number {
    return this.volume;
  }

  isMuted(): boolean {
    return this.muted;
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private playTone(
    freqStart: number,
    freqEnd: number,
    durationSec: number,
    type: OscillatorType = 'triangle',
    gainPeak = 0.08,
    delaySec = 0,
  ): void {
    const ctx = this.ensureContext();
    if (!ctx || this.muted || this.volume <= 0) return;

    const now = ctx.currentTime + delaySec;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const peak = gainPeak * this.volume;
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), now + durationSec);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(peak, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + durationSec + 0.02);
  }

  playKeyInsert(): void {
    this.playTone(1150, 720, 0.09, 'triangle', 0.07);
    this.playTone(1680, 1220, 0.06, 'sine', 0.04, 0.05);
  }

  playKeyTurn(): void {
    this.playTone(540, 880, 0.12, 'square', 0.05, 0.04);
    this.playTone(960, 460, 0.14, 'triangle', 0.07, 0.16);
  }

  playDoorOpen(): void {
    this.playTone(210, 145, 0.22, 'sine', 0.075);
  }

  playDoorClose(): void {
    this.playTone(165, 95, 0.18, 'triangle', 0.08);
  }

  playDoorLock(): void {
    this.playTone(680, 320, 0.1, 'square', 0.06, 0.05);
    this.playTone(460, 290, 0.11, 'triangle', 0.06, 0.14);
  }

  playGunshot(): void {
    this.playTone(420, 72, 0.085, 'sawtooth', 0.11);
    this.playTone(190, 55, 0.11, 'triangle', 0.09, 0.01);
  }

  playHolsterClick(): void {
    this.playTone(580, 320, 0.055, 'triangle', 0.06);
  }

  playReloadRack(): void {
    this.playTone(740, 980, 0.06, 'square', 0.045, 0.02);
    this.playTone(920, 540, 0.08, 'triangle', 0.05, 0.18);
  }

  playDryFire(): void {
    this.playTone(1100, 820, 0.035, 'square', 0.04);
  }

  playImpactThud(): void {
    this.playTone(185, 65, 0.075, 'sine', 0.07);
  }

  playSecurityAlert(): void {
    this.playTone(880, 620, 0.14, 'square', 0.055, 0);
    this.playTone(880, 620, 0.14, 'square', 0.055, 0.18);
  }

  playJammerDisable(): void {
    this.playTone(960, 220, 0.24, 'sawtooth', 0.05, 0);
    this.playTone(420, 140, 0.18, 'triangle', 0.06, 0.12);
  }

  playPhoneRing(): void {
    this.playTone(880, 880, 0.16, 'sine', 0.06);
    this.playTone(740, 740, 0.16, 'sine', 0.055, 0.2);
    this.playTone(880, 880, 0.16, 'sine', 0.06, 0.42);
  }

  playFootstep(): void {
    this.playNoise(0.045, 0.035, 280);
  }

  playPickup(): void {
    this.playTone(620, 980, 0.08, 'sine', 0.05);
    this.playTone(980, 1240, 0.07, 'triangle', 0.035, 0.05);
  }

  playBallKick(): void {
    this.playTone(160, 70, 0.09, 'triangle', 0.07);
    this.playNoise(0.05, 0.04, 420);
  }

  playRadio(): void {
    this.playTone(740, 740, 0.05, 'square', 0.035);
    this.playTone(980, 620, 0.08, 'square', 0.03, 0.06);
  }

  playCardReader(): void {
    this.playTone(1320, 880, 0.07, 'square', 0.04);
    this.playTone(880, 1180, 0.08, 'sine', 0.035, 0.07);
  }

  playEmergencyDoor(): void {
    this.playTone(140, 90, 0.28, 'sawtooth', 0.05);
    this.playNoise(0.16, 0.04, 180);
  }

  playTireScreech(): void {
    this.playNoise(0.22, 0.055, 1400);
    this.playTone(920, 480, 0.2, 'sawtooth', 0.03);
  }

  playPanSizzle(): void {
    this.playNoise(0.18, 0.04, 2200);
  }

  playWaterWash(): void {
    this.playTone(320, 180, 0.25, 'sine', 0.05);
    this.playNoise(0.35, 0.035, 800);
  }

  setEngine(active: boolean, speed: number): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (!active) {
      if (this.engineGain) this.engineGain.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.05);
      return;
    }
    if (!this.engineOsc || !this.engineGain || !this.engineFilter) {
      this.engineOsc = ctx.createOscillator();
      this.engineGain = ctx.createGain();
      this.engineFilter = ctx.createBiquadFilter();
      this.engineOsc.type = 'triangle';
      this.engineOsc.frequency.setValueAtTime(48, ctx.currentTime);
      this.engineFilter.type = 'lowpass';
      this.engineFilter.frequency.setValueAtTime(220, ctx.currentTime);
      this.engineFilter.Q.setValueAtTime(0.7, ctx.currentTime);
      this.engineGain.gain.setValueAtTime(0.0001, ctx.currentTime);
      this.engineOsc.connect(this.engineFilter);
      this.engineFilter.connect(this.engineGain);
      this.engineGain.connect(ctx.destination);
      this.engineOsc.start();
    }
    const freq = 46 + Math.min(38, Math.abs(speed) * 1.8);
    this.engineOsc.frequency.setTargetAtTime(freq, ctx.currentTime, 0.12);
    this.engineFilter.frequency.setTargetAtTime(180 + Math.min(90, Math.abs(speed) * 4), ctx.currentTime, 0.12);
    const peak = this.muted ? 0.0001 : 0.016 * this.volume;
    this.engineGain.gain.setTargetAtTime(peak, ctx.currentTime, 0.08);
  }

  setAmbience(kind: 'none' | 'store' | 'warehouse' | 'stairs'): void {
    const effectiveKind: 'none' | 'store' | 'warehouse' = kind === 'stairs' ? 'none' : kind;
    const ctx = this.ensureContext();
    if (!ctx) {
      this.ambienceKind = effectiveKind;
      return;
    }
    if (effectiveKind === this.ambienceKind && (effectiveKind === 'none' || this.ambienceSrc)) {
      this.applyLoopGains();
      return;
    }
    this.ambienceKind = effectiveKind;
    if (this.ambienceSrc) {
      try {
        this.ambienceSrc.stop();
      } catch {
        // Already stopped.
      }
      this.ambienceSrc.disconnect();
      this.ambienceSrc = null;
    }
    if (effectiveKind === 'none') {
      if (this.ambienceGain) this.ambienceGain.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.08);
      return;
    }
    if (!this.ambienceGain) {
      this.ambienceGain = ctx.createGain();
      this.ambienceGain.connect(ctx.destination);
    }
    // Ambience noise is silenced so there is NO harsh/static white noise anywhere on the map
    const buffer = ctx.createBuffer(1, Math.max(1, Math.floor(ctx.sampleRate * 1.6)), ctx.sampleRate);
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = effectiveKind === 'warehouse' ? 420 : 680;
    src.connect(filter);
    filter.connect(this.ambienceGain);
    src.start();
    this.ambienceSrc = src;
    this.applyLoopGains();
  }

  setSizzle(active: boolean): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (!active) {
      if (this.sizzleGain) this.sizzleGain.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.05);
      return;
    }
    if (!this.sizzleGain) {
      this.sizzleGain = ctx.createGain();
      this.sizzleGain.connect(ctx.destination);
    }
    if (!this.sizzleSrc) {
      const src = ctx.createBufferSource();
      src.buffer = this.makeNoiseBuffer(ctx, 0.8);
      src.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = 'highpass';
      filter.frequency.value = 1800;
      src.connect(filter);
      filter.connect(this.sizzleGain);
      src.start();
      this.sizzleSrc = src;
    }
    this.applyLoopGains();
  }

  private applyLoopGains(): void {
    if (!this.ctx) return;
    const silent = this.muted || this.volume <= 0;
    if (this.engineGain && this.engineOsc) {
      const peak = silent ? 0.0001 : 0.016 * this.volume;
      this.engineGain.gain.setTargetAtTime(peak, this.ctx.currentTime, 0.05);
    }
    if (this.ambienceGain) {
      this.ambienceGain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.08);
    }
    if (this.sizzleGain) {
      const peak = silent || !this.sizzleSrc ? 0.0001 : 0.03 * this.volume;
      this.sizzleGain.gain.setTargetAtTime(peak, this.ctx.currentTime, 0.05);
    }
  }

  private playNoise(durationSec: number, gainPeak: number, cutoff: number): void {
    const ctx = this.ensureContext();
    if (!ctx || this.muted || this.volume <= 0) return;
    const src = ctx.createBufferSource();
    src.buffer = this.makeNoiseBuffer(ctx, durationSec);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = cutoff;
    const gain = ctx.createGain();
    const now = ctx.currentTime;
    gain.gain.setValueAtTime(gainPeak * this.volume, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(now);
    src.stop(now + durationSec + 0.02);
  }

  private makeNoiseBuffer(ctx: AudioContext, durationSec: number): AudioBuffer {
    const length = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
    return buffer;
  }
}

export const sfx = new SoundEffects();
