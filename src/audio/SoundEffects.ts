export type FootstepSurface = 'tile' | 'asphalt' | 'grass';

export interface FootstepDspProfile {
  readonly attackSec: number;
  readonly durationSec: number;
  readonly bodyCutoff: number;
  readonly bodyQ: number;
  readonly bodyPeak: number;
  readonly brushCutoff: number;
  readonly brushQ: number;
  readonly brushPeak: number;
}

export function getFootstepDspProfile(surface: FootstepSurface, running = false): FootstepDspProfile {
  const speed = running ? 1.06 : 1;
  if (surface === 'grass') {
    return {
      attackSec: 0.010,
      durationSec: 0.082,
      bodyCutoff: 430,
      bodyQ: 0.65,
      bodyPeak: 0.050 * speed,
      brushCutoff: 980,
      brushQ: 0.62,
      brushPeak: 0.012 * speed,
    };
  }
  if (surface === 'asphalt') {
    return {
      attackSec: 0.009,
      durationSec: 0.072,
      bodyCutoff: 390,
      bodyQ: 0.68,
      bodyPeak: 0.052 * speed,
      brushCutoff: 1080,
      brushQ: 0.65,
      brushPeak: 0.010 * speed,
    };
  }
  return {
    attackSec: 0.010,
    durationSec: 0.068,
    bodyCutoff: 460,
    bodyQ: 0.65,
    bodyPeak: 0.048 * speed,
    brushCutoff: 1180,
    brushQ: 0.62,
    brushPeak: 0.009 * speed,
  };
}

/**
 * Lightweight procedural WebAudio sound effects for physical Control Room key
 * insertion, turning, locking, footsteps, and gameplay interactions.
 * Safely no-ops in headless/Node environments.
 */
export class SoundEffects {
  private ctx: AudioContext | null = null;
  private volume = 0.8;
  private muted = false;
  private footstepParity = 0;
  private engineOsc: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private ambienceSrc: AudioBufferSourceNode | null = null;
  private ambienceGain: GainNode | null = null;
  private ambienceKind: 'none' | 'store' | 'warehouse' | 'stairs' = 'none';
  private sizzleGain: GainNode | null = null;
  private sizzleSrc: AudioBufferSourceNode | null = null;
  private sirenOsc: OscillatorNode | null = null;
  private sirenGain: GainNode | null = null;
  private sirenLfo: OscillatorNode | null = null;
  private sirenActive = false;
  private quickReverbFartBuffer: AudioBuffer | null = null;
  private quickReverbFartLoading: Promise<AudioBuffer | null> | null = null;

  unlock(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    this.applyLoopGains();
    this.preloadQuickReverbFart();
  }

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
    gain.gain.linearRampToValueAtTime(peak, now + 0.012);
    gain.gain.setTargetAtTime(Math.max(0.0001, peak * 0.72), now + 0.012, Math.max(0.018, durationSec * 0.32));
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + durationSec + 0.02);
  }

  playKeyInsert(): void {
    this.playTone(1150, 720, 0.09, 'triangle', 0.16);
    this.playTone(1680, 1220, 0.06, 'sine', 0.1, 0.05);
  }

  playKeyTurn(): void {
    this.playTone(540, 880, 0.12, 'square', 0.11, 0.04);
    this.playTone(960, 460, 0.14, 'triangle', 0.16, 0.16);
  }

  playDoorOpen(): void {
    this.playTone(210, 145, 0.22, 'sine', 0.18);
  }

  playDoorClose(): void {
    this.playTone(165, 95, 0.18, 'triangle', 0.19);
  }

  playDoorLock(): void {
    this.playTone(680, 320, 0.1, 'square', 0.14, 0.05);
    this.playTone(460, 290, 0.11, 'triangle', 0.14, 0.14);
  }

  playGunshot(): void {
    this.playTone(420, 72, 0.085, 'sawtooth', 0.11);
    this.playTone(190, 55, 0.11, 'triangle', 0.09, 0.01);
    this.playNoise(0.06, 0.075, 1200, 'bandpass', 0.7);
  }

  playHolsterClick(): void {
    this.playTone(580, 320, 0.055, 'triangle', 0.14);
  }

  playReloadRack(): void {
    this.playTone(740, 980, 0.06, 'square', 0.11, 0.02);
    this.playTone(920, 540, 0.08, 'triangle', 0.13, 0.18);
  }

  playDryFire(): void {
    this.playTone(1100, 820, 0.035, 'square', 0.11);
  }

  playImpactThud(): void {
    this.playTone(185, 65, 0.075, 'sine', 0.18);
  }

  playSecurityAlert(): void {
    this.playTone(880, 620, 0.14, 'square', 0.13, 0);
    this.playTone(880, 620, 0.14, 'square', 0.13, 0.18);
  }

  /**
   * Looping two-tone police siren (alternating ~660/960 Hz yelp) for the
   * mission-00 police pickup. Idempotent; safely no-ops headless/muted.
   * Always pair with stopPoliceSiren() when the car parks, departs, or the
   * sequence is skipped/reset.
   */
  startPoliceSiren(): void {
    if (this.sirenActive) return;
    this.sirenActive = true;
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (!this.sirenOsc || !this.sirenGain || !this.sirenLfo) {
      this.sirenOsc = ctx.createOscillator();
      this.sirenOsc.type = 'triangle';
      this.sirenOsc.frequency.setValueAtTime(810, ctx.currentTime);
      // Square-wave LFO through a gain scaler flips the carrier between the
      // two siren tones roughly twice a second.
      this.sirenLfo = ctx.createOscillator();
      this.sirenLfo.type = 'square';
      this.sirenLfo.frequency.setValueAtTime(1.9, ctx.currentTime);
      const lfoGain = ctx.createGain();
      lfoGain.gain.setValueAtTime(150, ctx.currentTime);
      this.sirenLfo.connect(lfoGain);
      lfoGain.connect(this.sirenOsc.frequency);
      this.sirenGain = ctx.createGain();
      this.sirenGain.gain.setValueAtTime(0.0001, ctx.currentTime);
      this.sirenOsc.connect(this.sirenGain);
      this.sirenGain.connect(ctx.destination);
      this.sirenOsc.start();
      this.sirenLfo.start();
    }
    const peak = this.muted ? 0.0001 : 0.045 * this.volume;
    this.sirenGain.gain.setTargetAtTime(peak, ctx.currentTime, 0.25);
  }

  stopPoliceSiren(): void {
    this.sirenActive = false;
    if (!this.ctx || !this.sirenGain) return;
    this.sirenGain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.12);
  }

  isPoliceSirenActive(): boolean {
    return this.sirenActive;
  }

  playJammerDisable(): void {
    this.playTone(960, 220, 0.24, 'sawtooth', 0.12, 0);
    this.playTone(420, 140, 0.18, 'triangle', 0.14, 0.12);
  }

  playPhoneRing(): void {
    this.playTone(880, 880, 0.16, 'sine', 0.15);
    this.playTone(740, 740, 0.16, 'sine', 0.14, 0.2);
    this.playTone(880, 880, 0.16, 'sine', 0.15, 0.42);
  }

  playFootstep(surface: FootstepSurface = 'tile', running = false): void {
    this.footstepParity = 1 - this.footstepParity;
    const leftRightVariation = this.footstepParity === 0 ? 0.97 : 1.03;
    const randomVariation = 0.985 + Math.random() * 0.03;
    const pitchScale = leftRightVariation * randomVariation;
    const profile = getFootstepDspProfile(surface, running);
    this.playSoftFootstepNoise(
      profile.durationSec,
      profile.attackSec,
      profile.bodyPeak,
      profile.bodyCutoff * pitchScale,
      'lowpass',
      profile.bodyQ,
    );
    this.playSoftFootstepNoise(
      profile.durationSec * 0.82,
      profile.attackSec + 0.003,
      profile.brushPeak,
      profile.brushCutoff * pitchScale,
      'bandpass',
      profile.brushQ,
    );
  }

  playPickup(): void {
    this.playTone(620, 980, 0.08, 'sine', 0.14);
    this.playTone(980, 1240, 0.07, 'triangle', 0.1, 0.05);
  }

  private getQuickReverbFartUrl(): string {
    const base =
      (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? './';
    const normalized = base.endsWith('/') ? base : `${base}/`;
    return `${normalized}audio/quick-reverb-fart.mp3`;
  }

  preloadQuickReverbFart(): void {
    if (typeof window === 'undefined' || typeof fetch !== 'function') return;
    if (this.quickReverbFartBuffer || this.quickReverbFartLoading) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    void this.loadQuickReverbFart(ctx);
  }

  private loadQuickReverbFart(ctx: AudioContext): Promise<AudioBuffer | null> {
    if (this.quickReverbFartBuffer) return Promise.resolve(this.quickReverbFartBuffer);
    if (this.quickReverbFartLoading) return this.quickReverbFartLoading;
    if (typeof fetch !== 'function') return Promise.resolve(null);

    this.quickReverbFartLoading = fetch(this.getQuickReverbFartUrl())
      .then((res) => (res.ok ? res.arrayBuffer() : null))
      .then((buf) => (buf ? ctx.decodeAudioData(buf.slice(0)) : null))
      .then((decoded) => {
        if (decoded) this.quickReverbFartBuffer = decoded;
        return decoded;
      })
      .catch(() => null)
      .finally(() => {
        this.quickReverbFartLoading = null;
      });
    return this.quickReverbFartLoading;
  }

  private playBufferNow(ctx: AudioContext, buffer: AudioBuffer): void {
    if (this.muted || this.volume <= 0) return;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const gain = ctx.createGain();
    gain.gain.value = Math.min(1, this.volume * 0.95);
    source.connect(gain);
    gain.connect(ctx.destination);
    source.start();
  }

  /** Plays the Quick Reverb Fart MP3 (with HTMLAudio and procedural fallback) on stall entry. */
  playQuickReverbFart(): void {
    if (typeof window === 'undefined' || this.muted || this.volume <= 0) return;
    const ctx = this.ensureContext();
    if (ctx && this.quickReverbFartBuffer) {
      this.playBufferNow(ctx, this.quickReverbFartBuffer);
      return;
    }

    const playFallback = (): void => {
      if (this.muted || this.volume <= 0) return;
      if (typeof Audio !== 'undefined') {
        try {
          const audio = new Audio(this.getQuickReverbFartUrl());
          audio.volume = Math.max(0, Math.min(1, this.volume * 0.95));
          void audio.play().catch(() => {
            this.playTone(135, 58, 0.28, 'sawtooth', 0.08);
            this.playNoise(0.45, 0.05, 320, 'bandpass', 2.4);
          });
          return;
        } catch {
          // Fall through to procedural synthesis
        }
      }
      this.playTone(135, 58, 0.28, 'sawtooth', 0.08);
      this.playNoise(0.45, 0.05, 320, 'bandpass', 2.4);
    };

    if (ctx) {
      void this.loadQuickReverbFart(ctx).then((decoded) => {
        if (decoded) {
          this.playBufferNow(ctx, decoded);
        } else {
          playFallback();
        }
      });
      return;
    }
    playFallback();
  }

  playBallKick(): void {
    this.playTone(160, 70, 0.09, 'triangle', 0.18);
    this.playNoise(0.05, 0.14, 480);
  }

  playRadio(): void {
    this.playTone(740, 740, 0.05, 'square', 0.1);
    this.playTone(980, 620, 0.08, 'square', 0.09, 0.06);
  }

  playCardReader(): void {
    this.playTone(1320, 880, 0.07, 'square', 0.11);
    this.playTone(880, 1180, 0.08, 'sine', 0.1, 0.07);
  }

  playEmergencyDoor(): void {
    this.playTone(140, 90, 0.28, 'sawtooth', 0.14);
    this.playNoise(0.16, 0.12, 260);
  }

  playTireScreech(): void {
    this.playNoise(0.22, 0.14, 1400, 'bandpass', 1.5);
    this.playTone(920, 480, 0.2, 'sawtooth', 0.08);
  }

  playPanSizzle(): void {
    this.playNoise(0.18, 0.025, 2400, 'highpass', 0.7);
  }

  playWaterWash(): void {
    this.playTone(320, 180, 0.25, 'sine', 0.065);
    this.playNoise(0.35, 0.035, 1100, 'bandpass', 0.8);
  }

  /** Signature two-note rising synth arpeggio when the PS5 powers on. */
  playPs5Startup(): void {
    this.playTone(130.81, 261.63, 0.95, 'sawtooth', 0.032, 0);
    this.playTone(392, 523.25, 0.55, 'sine', 0.1, 0);
    this.playTone(523.25, 659.25, 0.55, 'triangle', 0.095, 0.12);
    this.playTone(659.25, 783.99, 0.6, 'triangle', 0.09, 0.24);
    this.playTone(783.99, 1046.5, 0.72, 'sine', 0.085, 0.38);
    this.playTone(1046.5, 1567.98, 0.55, 'sine', 0.06, 0.54);
    this.playNoise(0.5, 0.016, 3400, 'highpass', 0.6);
  }

  /** Soft click when a controller button is pressed. */
  playControllerClick(): void {
    this.playTone(1080, 760, 0.04, 'square', 0.09);
    this.playTone(620, 940, 0.055, 'triangle', 0.085, 0.02);
  }

  setEngine(active: boolean, speed: number): void {
    if (!active && !this.ctx) return;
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
    const peak = this.muted ? 0.0001 : 0.055 * this.volume;
    this.engineGain.gain.setTargetAtTime(peak, ctx.currentTime, 0.08);
  }

  setAmbience(kind: 'none' | 'store' | 'warehouse' | 'stairs'): void {
    const effectiveKind: 'none' | 'store' | 'warehouse' = kind === 'stairs' ? 'none' : kind;
    if (effectiveKind === 'none' && !this.ctx) {
      this.ambienceKind = 'none';
      return;
    }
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
    if (!active && !this.ctx) return;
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
      filter.type = 'bandpass';
      filter.frequency.value = 2600;
      filter.Q.value = 0.7;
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
      const peak = silent ? 0.0001 : 0.055 * this.volume;
      this.engineGain.gain.setTargetAtTime(peak, this.ctx.currentTime, 0.05);
    }
    if (this.ambienceGain) {
      this.ambienceGain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.08);
    }
    if (this.sizzleGain) {
      const peak = silent || !this.sizzleSrc ? 0.0001 : 0.024 * this.volume;
      this.sizzleGain.gain.setTargetAtTime(peak, this.ctx.currentTime, 0.05);
    }
    if (this.sirenGain) {
      const peak = silent || !this.sirenActive ? 0.0001 : 0.045 * this.volume;
      this.sirenGain.gain.setTargetAtTime(peak, this.ctx.currentTime, 0.05);
    }
  }

  private playNoise(
    durationSec: number,
    gainPeak: number,
    cutoff: number,
    filterType: BiquadFilterType = 'lowpass',
    q = 1,
  ): void {
    const ctx = this.ensureContext();
    if (!ctx || this.muted || this.volume <= 0) return;
    const src = ctx.createBufferSource();
    src.buffer = this.makeNoiseBuffer(ctx, durationSec);
    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.value = cutoff;
    if (filter.Q) filter.Q.value = q;
    const gain = ctx.createGain();
    const now = ctx.currentTime;
    const peak = Math.max(0.0002, gainPeak * this.volume);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(peak, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(now);
    src.stop(now + durationSec + 0.02);
  }

  private playSoftFootstepNoise(
    durationSec: number,
    attackSec: number,
    gainPeak: number,
    cutoff: number,
    filterType: BiquadFilterType,
    q: number,
  ): void {
    const ctx = this.ensureContext();
    if (!ctx || this.muted || this.volume <= 0) return;
    const src = ctx.createBufferSource();
    src.buffer = this.makeNoiseBuffer(ctx, durationSec);
    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.value = cutoff;
    filter.Q.value = q;
    const gain = ctx.createGain();
    const now = ctx.currentTime;
    const peak = Math.max(0.0001, gainPeak * this.volume);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(peak, now + attackSec);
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

  playShiftClockIn(): void {
    this.playTone(1240, 820, 0.04, 'square', 0.035, 0);
    this.playTone(1480, 960, 0.04, 'square', 0.035, 0.06);
    this.playTone(523.25, 523.25, 0.16, 'sine', 0.055, 0.14);
    this.playTone(659.25, 659.25, 0.26, 'sine', 0.06, 0.29);
  }

  playUiTick(): void {
    this.playTone(920, 620, 0.024, 'triangle', 0.032);
  }

  playDialogueBlip(isRadio = false): void {
    if (isRadio) {
      this.playTone(1420, 960, 0.035, 'square', 0.025, 0);
      this.playTone(640, 480, 0.04, 'triangle', 0.028, 0.03);
    } else {
      this.playTone(480, 390, 0.032, 'sine', 0.028);
    }
  }

  playPhonePing(): void {
    this.playTone(880, 940, 0.065, 'sine', 0.04, 0);
    this.playTone(1174.66, 1174.66, 0.09, 'sine', 0.042, 0.075);
  }

  playCollectPickup(tier: 'gear' | 'standard' | 'legendary' = 'standard'): void {
    if (tier === 'gear') {
      this.playTone(720, 1080, 0.07, 'square', 0.04, 0);
      this.playTone(1320, 1180, 0.08, 'triangle', 0.045, 0.07);
      return;
    }
    if (tier === 'legendary') {
      this.playTone(523.25, 523.25, 0.12, 'triangle', 0.055, 0);
      this.playTone(659.25, 659.25, 0.12, 'triangle', 0.055, 0.09);
      this.playTone(783.99, 1046.5, 0.24, 'sine', 0.065, 0.18);
      return;
    }
    this.playTone(587.33, 659.25, 0.08, 'sine', 0.048, 0);
    this.playTone(880, 932.33, 0.13, 'sine', 0.05, 0.075);
  }

  playObjectiveComplete(): void {
    this.playTone(523.25, 587.33, 0.09, 'triangle', 0.048, 0);
    this.playTone(659.25, 783.99, 0.14, 'triangle', 0.052, 0.09);
  }

  playMissionComplete(): void {
    this.playTone(440, 440, 0.12, 'triangle', 0.055, 0);
    this.playTone(554.37, 554.37, 0.12, 'triangle', 0.055, 0.11);
    this.playTone(659.25, 659.25, 0.28, 'sine', 0.065, 0.22);
  }

  playJumpLand(): void {
    this.playTone(115, 52, 0.085, 'sine', 0.055);
  }

  playSteakFlip(): void {
    this.playTone(340, 620, 0.08, 'triangle', 0.045, 0);
    this.playTone(220, 120, 0.09, 'sine', 0.048, 0.08);
  }

  playSteakSeason(): void {
    this.playTone(1260, 1680, 0.05, 'sine', 0.036, 0);
    this.playTone(980, 1340, 0.045, 'triangle', 0.03, 0.04);
  }

  playSteakServe(won: boolean): void {
    if (won) {
      this.playMissionComplete();
    } else {
      this.playTone(310, 190, 0.18, 'sawtooth', 0.04, 0);
      this.playTone(210, 130, 0.22, 'triangle', 0.045, 0.14);
    }
  }
}

export const sfx = new SoundEffects();
