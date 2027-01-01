export type FootstepSurface = 'tile' | 'asphalt' | 'grass' | 'metal';

export interface FootstepDspProfile {
  readonly attackSec: number;
  readonly durationSec: number;
  /** Single lowpass cutoff for the one noise source (see playFootstep). */
  readonly cutoff: number;
  readonly q: number;
  readonly peak: number;
}

/**
 * One coherent footstep per stride. This used to layer two noise sources
 * (a lowpassed "body" thud plus a bandpassed "brush" hiss offset by 3ms),
 * which read as two different footsteps at once — most obvious in the
 * quiet Security Breach mission. A single noise burst through one lowpass
 * with a soft attack is one sound; surface only shifts its cutoff/level.
 */
export function getFootstepDspProfile(surface: FootstepSurface, running = false): FootstepDspProfile {
  const speed = running ? 1.08 : 1;
  if (surface === 'grass') {
    return { attackSec: 0.011, durationSec: 0.085, cutoff: 520, q: 0.6, peak: 0.042 * speed };
  }
  if (surface === 'metal') {
    // Galvanized stair treads/landings: a touch brighter than tile but
    // still one soft lowpassed burst — no resonant clang layer.
    return { attackSec: 0.008, durationSec: 0.062, cutoff: 860, q: 0.75, peak: 0.036 * speed };
  }
  if (surface === 'asphalt') {
    return { attackSec: 0.009, durationSec: 0.072, cutoff: 560, q: 0.62, peak: 0.045 * speed };
  }
  return { attackSec: 0.010, durationSec: 0.068, cutoff: 620, q: 0.6, peak: 0.041 * speed };
}

/**
 * Distance attenuation for NPC footsteps (and any positional step): full
 * level up close, smoothly inaudible past ~14m so a patrolling intruder is
 * a soft cue, never a second full-volume footstep track.
 */
export function footstepGainForDistance(distanceM: number): number {
  // Capped at 0.55 even point-blank: an intruder beside Kfir must never
  // match the player's own full-volume step (that read as double steps
  // in Security Breach). Continuous with the falloff below at 1.5m.
  if (!Number.isFinite(distanceM) || distanceM <= 1.5) return 0.55;
  if (distanceM >= 14) return 0;
  const t = (distanceM - 1.5) / 12.5;
  return (1 - t) * (1 - t) * 0.55;
}

/**
 * Footstep surface for the surface Kfir is standing on *right now*.
 * Pure and stateless on purpose: the metal-stair sound exists only while
 * the supporting surface id is a stair tread/landing, and the very next
 * step after leaving the stairs resolves back to the floor surface —
 * there is no latched surface state that can leak off the stairs.
 */
export function resolveFootstepSurface(input: {
  supportingSurfaceId: string | null;
  zone: string;
  footballActive: boolean;
}): FootstepSurface {
  const id = input.supportingSurfaceId ?? '';
  if (id.includes('stair')) return 'metal';
  if (input.footballActive || input.zone === 'Residential') return 'grass';
  if (input.zone === 'Parking Lot' || input.zone === 'Road') return 'asphalt';
  return 'tile';
}

/** Steak-pan sizzle loop: soft hiss that fades in, never a sharp onset. */
export const SIZZLE_PROFILE = {
  peakGain: 0.013,
  filterHz: 1700,
  q: 0.5,
  fadeInTimeConstantSec: 0.55,
  fadeOutTimeConstantSec: 0.3,
} as const;

/**
 * Israeli police צ'קלקה (hi-lo two-tone) profile. The classic two-tone
 * alternates two pitches roughly once a second with a short glide between
 * them — not the fast 1.9Hz square-flipped triangle yelp this replaced,
 * whose hard transitions and triangle harmonics were piercing. A sine
 * carrier plus a quiet octave through a lowpass keeps the body of the
 * sound without the harsh top end.
 */
export const POLICE_SIREN_PROFILE = {
  /** Centre frequency; tones are centre ± depth (650 / 910 Hz). */
  centerHz: 780,
  depthHz: 130,
  /** Full hi-lo cycle rate: each tone lasts ~0.9s. */
  cycleHz: 0.55,
  /** Lowpass smoothing the square LFO into gliding tone transitions. */
  glideFilterHz: 3.2,
  /** Output lowpass: rolls off piercing harmonics. */
  lowpassHz: 1500,
  /** Octave harmonic level relative to the fundamental. */
  harmonicGain: 0.16,
  /** Peak gain at reference distance, before SFX volume / attenuation. */
  peakGain: 0.034,
  /** Distance (m) at which attenuation reaches ~half level. */
  referenceDistanceM: 16,
} as const;

/** Siren level vs listener distance: near-full in the lot, fading down the boulevard. */
export function policeSirenGainForDistance(distanceM: number): number {
  if (!Number.isFinite(distanceM) || distanceM <= 4) return 1;
  const d = distanceM - 4;
  return 1 / (1 + d / POLICE_SIREN_PROFILE.referenceDistanceM);
}

/**
 * Doppler-ish pitch factor from radial velocity (positive = approaching).
 * Clamped to a subtle ±7% so arrival/departure bend the tone without
 * turning it into a cartoon slide.
 */
export function policeSirenDopplerFactor(radialVelocityMps: number): number {
  if (!Number.isFinite(radialVelocityMps)) return 1;
  const clamped = Math.max(-24, Math.min(24, radialVelocityMps));
  return Math.max(0.93, Math.min(1.07, 1 + clamped / 343));
}

/**
 * Lightweight procedural WebAudio sound effects for physical Control Room key
 * insertion, turning, locking, footsteps, and gameplay interactions.
 * Safely no-ops in headless/Node environments.
 */
export const FART_ECHO_GAIN = 0.32;
export const FART_ECHO_LOWPASS_HZ = 650;
export const FART_ECHO_TAPS: ReadonlyArray<readonly [number, number]> = [
  [0.22, 0.35],
  [0.46, 0.18],
];

export class SoundEffects {
  private ctx: AudioContext | null = null;
  private volume = 0.8;
  private muted = false;
  private footstepParity = 0;
  private engineActive = false;
  private sizzleActive = false;
  private engineOsc: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private ambienceSrc: AudioBufferSourceNode | null = null;
  private ambienceGain: GainNode | null = null;
  private sizzleGain: GainNode | null = null;
  private sizzleSrc: AudioBufferSourceNode | null = null;
  private sirenOsc: OscillatorNode | null = null;
  private sirenHarmonicOsc: OscillatorNode | null = null;
  private sirenGain: GainNode | null = null;
  private sirenLfo: OscillatorNode | null = null;
  private sirenNodes: AudioNode[] = [];
  private sirenActive = false;
  private sirenDistanceM = 10;
  private sirenDoppler = 1;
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

  /** CCTV tape rewind: fast descending chirps under a soft hiss. */
  playCctvRewind(): void {
    for (let i = 0; i < 6; i++) {
      this.playTone(1900 - i * 220, 900 - i * 110, 0.16, 'sawtooth', 0.035, i * 0.22);
    }
    this.playNoise(1.4, 0.02, 2600, 'highpass');
  }

  /** Car window smash on the replay feed (muffled, through the terminal). */
  playGlassSmash(): void {
    this.playNoise(0.16, 0.14, 3400, 'highpass');
    this.playTone(2400, 1500, 0.1, 'triangle', 0.06, 0.02);
    this.playTone(3100, 2100, 0.14, 'sine', 0.045, 0.07);
    this.playImpactThud();
  }

  /**
   * Looping Israeli hi-lo police siren (צ'קלקה) for the mission-00 police
   * pickup. Idempotent; safely no-ops headless/muted. Pair with
   * stopPoliceSiren() and feed updatePoliceSiren() the car-to-listener
   * distance/radial velocity for attenuation + doppler while it drives.
   */
  startPoliceSiren(): void {
    if (this.sirenActive) return;
    this.sirenActive = true;
    this.sirenDistanceM = 26;
    this.sirenDoppler = 1;
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (!this.sirenOsc || !this.sirenGain || !this.sirenLfo) {
      const P = POLICE_SIREN_PROFILE;
      // Sine carrier: fundamental only, no piercing triangle/square harmonics.
      this.sirenOsc = ctx.createOscillator();
      this.sirenOsc.type = 'sine';
      this.sirenOsc.frequency.setValueAtTime(P.centerHz, ctx.currentTime);
      // Quiet octave for body, through the same output lowpass.
      this.sirenHarmonicOsc = ctx.createOscillator();
      this.sirenHarmonicOsc.type = 'sine';
      this.sirenHarmonicOsc.frequency.setValueAtTime(P.centerHz * 2, ctx.currentTime);
      const harmonicGain = ctx.createGain();
      harmonicGain.gain.setValueAtTime(P.harmonicGain, ctx.currentTime);
      // Square LFO through a lowpass control filter: the two tones glide
      // into each other over ~0.15s instead of flipping instantly.
      this.sirenLfo = ctx.createOscillator();
      this.sirenLfo.type = 'square';
      this.sirenLfo.frequency.setValueAtTime(P.cycleHz, ctx.currentTime);
      const lfoGain = ctx.createGain();
      lfoGain.gain.setValueAtTime(P.depthHz, ctx.currentTime);
      const glide = ctx.createBiquadFilter();
      glide.type = 'lowpass';
      glide.frequency.setValueAtTime(P.glideFilterHz, ctx.currentTime);
      glide.Q.setValueAtTime(0.5, ctx.currentTime);
      this.sirenLfo.connect(lfoGain);
      lfoGain.connect(glide);
      glide.connect(this.sirenOsc.frequency);
      const harmonicLfoGain = ctx.createGain();
      harmonicLfoGain.gain.setValueAtTime(P.depthHz * 2, ctx.currentTime);
      glide.connect(harmonicLfoGain);
      harmonicLfoGain.connect(this.sirenHarmonicOsc.frequency);
      const lowpass = ctx.createBiquadFilter();
      lowpass.type = 'lowpass';
      lowpass.frequency.setValueAtTime(P.lowpassHz, ctx.currentTime);
      lowpass.Q.setValueAtTime(0.5, ctx.currentTime);
      this.sirenGain = ctx.createGain();
      this.sirenGain.gain.setValueAtTime(0.0001, ctx.currentTime);
      this.sirenOsc.connect(lowpass);
      this.sirenHarmonicOsc.connect(harmonicGain);
      harmonicGain.connect(lowpass);
      lowpass.connect(this.sirenGain);
      this.sirenGain.connect(ctx.destination);
      this.sirenOsc.start();
      this.sirenHarmonicOsc.start();
      this.sirenLfo.start();
      this.sirenNodes = [
        this.sirenOsc,
        this.sirenHarmonicOsc,
        this.sirenLfo,
        lfoGain,
        glide,
        harmonicLfoGain,
        harmonicGain,
        lowpass,
        this.sirenGain,
      ];
    }
    this.applySirenGain(0.4);
  }

  /**
   * Positional siren update while the car drives: distance attenuation and
   * a doppler-ish pitch bend (approaching = sharper, leaving = flatter).
   * Safe to call every frame; no-ops when the siren is off/headless.
   */
  updatePoliceSiren(distanceM: number, radialVelocityMps = 0): void {
    if (Number.isFinite(distanceM)) this.sirenDistanceM = Math.max(0, distanceM);
    this.sirenDoppler = policeSirenDopplerFactor(radialVelocityMps);
    if (!this.sirenActive || !this.ctx) return;
    if (this.sirenOsc) {
      this.sirenOsc.detune.setTargetAtTime(
        1200 * Math.log2(this.sirenDoppler),
        this.ctx.currentTime,
        0.18,
      );
    }
    if (this.sirenHarmonicOsc) {
      this.sirenHarmonicOsc.detune.setTargetAtTime(
        1200 * Math.log2(this.sirenDoppler),
        this.ctx.currentTime,
        0.18,
      );
    }
    this.applySirenGain(0.18);
  }

  private applySirenGain(timeConstant: number): void {
    if (!this.ctx || !this.sirenGain) return;
    const silent = this.muted || this.volume <= 0 || !this.sirenActive;
    const peak = silent
      ? 0.0001
      : POLICE_SIREN_PROFILE.peakGain *
        this.volume *
        policeSirenGainForDistance(this.sirenDistanceM);
    this.sirenGain.gain.setTargetAtTime(Math.max(0.0001, peak), this.ctx.currentTime, timeConstant);
  }

  stopPoliceSiren(): void {
    this.sirenActive = false;
    if (!this.ctx || !this.sirenGain) return;
    // Fade, then actually stop + disconnect every siren node. The old
    // version only faded the gain to 0.0001 and left the hi-lo
    // oscillators running forever, so any later gain re-apply
    // (unlock/volume/mute) could resurrect a faint rising/falling
    // siren in a later mission. Nodes are rebuilt on next start.
    const gain = this.sirenGain;
    const nodes = this.sirenNodes;
    const oscs = [this.sirenOsc, this.sirenHarmonicOsc, this.sirenLfo];
    this.sirenGain = null;
    this.sirenOsc = null;
    this.sirenHarmonicOsc = null;
    this.sirenLfo = null;
    this.sirenNodes = [];
    gain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.12);
    const stopAt = this.ctx.currentTime + 0.6;
    for (const osc of oscs) {
      try { osc?.stop(stopAt); } catch { /* already stopped */ }
    }
    const disconnect = () => { for (const n of nodes) { try { n.disconnect(); } catch { /* noop */ } } };
    if (typeof setTimeout === 'function') setTimeout(disconnect, 700);
    else disconnect();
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

  /**
   * One footstep = one noise source through one lowpass. `gainScale`
   * attenuates positional NPC steps (see footstepGainForDistance); the
   * player's own steps use the default full level.
   */
  playFootstep(surface: FootstepSurface = 'tile', running = false, gainScale = 1): void {
    const scale = Math.max(0, Math.min(1, gainScale));
    if (scale <= 0.001) return;
    this.footstepParity = 1 - this.footstepParity;
    const leftRightVariation = this.footstepParity === 0 ? 0.97 : 1.03;
    const randomVariation = 0.985 + Math.random() * 0.03;
    const pitchScale = leftRightVariation * randomVariation;
    const profile = getFootstepDspProfile(surface, running);
    this.playSoftFootstepNoise(
      profile.durationSec,
      profile.attackSec,
      profile.peak * scale,
      profile.cutoff * pitchScale,
      'lowpass',
      profile.q,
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

  /**
   * The same fart heard again from the store POV: quieter, low-passed
   * (muffled through walls/distance) with two soft delay taps so it
   * reads as an echo across the store. One-shot, no loop.
   */
  playDistantFartEcho(): void {
    if (typeof window === 'undefined' || this.muted || this.volume <= 0) return;
    const ctx = this.ensureContext();
    const playThrough = (buffer: AudioBuffer): void => {
      if (!ctx || this.muted || this.volume <= 0) return;
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      const lowpass = ctx.createBiquadFilter();
      lowpass.type = 'lowpass';
      lowpass.frequency.value = FART_ECHO_LOWPASS_HZ;
      const gain = ctx.createGain();
      gain.gain.value = Math.min(1, this.volume * FART_ECHO_GAIN);
      source.connect(lowpass);
      lowpass.connect(gain);
      gain.connect(ctx.destination);
      // Echo taps: delayed, quieter repeats off the store walls.
      for (const [delaySec, tapGain] of FART_ECHO_TAPS) {
        const delay = ctx.createDelay(1);
        delay.delayTime.value = delaySec;
        const tap = ctx.createGain();
        tap.gain.value = tapGain;
        lowpass.connect(delay);
        delay.connect(tap);
        tap.connect(gain);
      }
      source.start();
    };
    if (ctx && this.quickReverbFartBuffer) {
      playThrough(this.quickReverbFartBuffer);
      return;
    }
    if (ctx) {
      void this.loadQuickReverbFart(ctx).then((decoded) => {
        if (decoded) playThrough(decoded);
        else this.playTone(110, 52, 0.3, 'sawtooth', 0.035);
      });
      return;
    }
    this.playTone(110, 52, 0.3, 'sawtooth', 0.035);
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

  /**
   * One aerosol "pssh" per press of the perfume bottle. The spray scene
   * presses twice and calls this on each press, synced to the mist puff.
   */
  playPerfumeSpray(): void {
    this.playNoise(0.24, 0.085, 5200, 'highpass', 0.7);
    this.playNoise(0.18, 0.05, 3400, 'bandpass', 0.9);
  }

  /** Espresso pour + first sip for the staff break-room black coffee. */
  playCoffeePour(): void {
    this.playNoise(0.7, 0.03, 900, 'bandpass', 0.8);
    this.playTone(320, 210, 0.5, 'sine', 0.03, 0.05);
  }

  playCoffeeSip(): void {
    this.playNoise(0.22, 0.035, 1400, 'bandpass', 1.2);
    this.playTone(520, 760, 0.16, 'sine', 0.035, 0.24);
  }

  /** Fridge door seal + bottle clink when an item goes in / comes out. */
  playFridgeItem(): void {
    this.playTone(1180, 840, 0.09, 'sine', 0.06);
    this.playTone(1560, 1180, 0.07, 'triangle', 0.045, 0.07);
    this.playNoise(0.12, 0.025, 500, 'lowpass', 0.7);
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
    this.engineActive = active;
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

  /**
   * Zone ambience is intentionally silent (no white-noise bed anywhere),
   * so this never starts a loop at all — the old version started a
   * looping silent buffer for store/warehouse, an orphan source that ran
   * forever. Any legacy source is stopped; kind is accepted for API
   * compatibility with zone-transition callers.
   */
  setAmbience(_kind: 'none' | 'store' | 'warehouse' | 'stairs'): void {
    if (this.ambienceSrc) {
      try {
        this.ambienceSrc.stop();
      } catch {
        // Already stopped.
      }
      this.ambienceSrc.disconnect();
      this.ambienceSrc = null;
    }
    if (this.ctx && this.ambienceGain) {
      this.ambienceGain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.08);
    }
  }

  isAmbienceActive(): boolean {
    return this.ambienceSrc !== null;
  }

  isEngineActive(): boolean {
    return this.engineActive;
  }

  isSizzleActive(): boolean {
    return this.sizzleActive;
  }

  /**
   * Fade out every looping source (engine, sizzle, ambience, siren).
   * Called on menu/ending/session transitions so no loop can orphan
   * into a scene it does not belong to. Never creates an AudioContext.
   */
  stopAllLoops(): void {
    this.engineActive = false;
    this.sizzleActive = false;
    this.setAmbience('none');
    this.stopPoliceSiren();
    if (!this.ctx) return;
    if (this.engineGain) {
      this.engineGain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.08);
    }
    if (this.sizzleGain) {
      this.sizzleGain.gain.setTargetAtTime(
        0.0001,
        this.ctx.currentTime,
        SIZZLE_PROFILE.fadeOutTimeConstantSec,
      );
    }
  }

  setSizzle(active: boolean): void {
    const wasActive = this.sizzleActive;
    this.sizzleActive = active;
    // GameEngine re-asserts this every frame; only transitions (and
    // volume/mute changes via applyLoopGains) may touch the gain, or
    // the per-frame call would cancel the slow fade-in below.
    if (active && wasActive && this.sizzleSrc) return;
    if (!active && !this.ctx) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (!active) {
      if (this.sizzleGain) {
        this.sizzleGain.gain.setTargetAtTime(
          0.0001,
          ctx.currentTime,
          SIZZLE_PROFILE.fadeOutTimeConstantSec,
        );
      }
      return;
    }
    if (!this.sizzleGain) {
      this.sizzleGain = ctx.createGain();
      this.sizzleGain.gain.setValueAtTime(0.0001, ctx.currentTime);
      this.sizzleGain.connect(ctx.destination);
    }
    if (!this.sizzleSrc) {
      const src = ctx.createBufferSource();
      src.buffer = this.makeNoiseBuffer(ctx, 0.8);
      src.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = SIZZLE_PROFILE.filterHz;
      filter.Q.value = SIZZLE_PROFILE.q;
      src.connect(filter);
      filter.connect(this.sizzleGain);
      src.start();
      this.sizzleSrc = src;
    }
    // Slow fade-in only on the off->on transition (steak session start):
    // the hiss swells in over ~1.5s instead of hitting as a sharp,
    // scary burst the instant the minigame opens. Per-frame repeat
    // calls while already active keep the fast time constant so they
    // do not restart the swell.
    this.applyLoopGains(SIZZLE_PROFILE.fadeInTimeConstantSec);
  }

  private applyLoopGains(sizzleTimeConstantSec = 0.05): void {
    if (!this.ctx) return;
    const silent = this.muted || this.volume <= 0;
    // Loop gains follow the explicit active flags, NOT mere node
    // existence. unlock()/setVolume()/setMuted() call this on every
    // keydown/click (audio-unlock listeners) and settings change; the
    // old node-existence check resurrected a stopped engine/sizzle loop
    // as an audible blip on every key press (key-repeat while walking
    // made it a continuous hiss/hum layered over footsteps, worst after
    // the steak mission created the sizzle source).
    if (this.engineGain && this.engineOsc) {
      const peak = silent || !this.engineActive ? 0.0001 : 0.055 * this.volume;
      this.engineGain.gain.setTargetAtTime(peak, this.ctx.currentTime, 0.05);
    }
    if (this.ambienceGain) {
      this.ambienceGain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.08);
    }
    if (this.sizzleGain) {
      const peak =
        silent || !this.sizzleSrc || !this.sizzleActive
          ? 0.0001
          : SIZZLE_PROFILE.peakGain * this.volume;
      this.sizzleGain.gain.setTargetAtTime(peak, this.ctx.currentTime, sizzleTimeConstantSec);
    }
    if (this.sirenGain) {
      this.applySirenGain(0.05);
    }
  }

  private playNoise(
    durationSec: number,
    gainPeak: number,
    cutoff: number,
    filterType: BiquadFilterType = 'lowpass',
    q = 1,
    delaySec = 0,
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
    const now = ctx.currentTime + delaySec;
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
