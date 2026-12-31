export type MusicMood = 'menu' | 'mission' | 'tension' | 'minigame' | 'ending';

export interface MoodPattern {
  readonly tempo: number;
  readonly notes: readonly number[];
  readonly bass: readonly number[];
  readonly wave: OscillatorType;
  /** Per-mood level multiplier on top of the user's music volume setting. */
  readonly gainScale: number;
  /** Master lowpass cutoff for this mood (lower = softer/darker bed). */
  readonly filterHz: number;
  /** Schedule the melody only every Nth step (1 = every step). */
  readonly melodyEvery: number;
}

export const MUSIC_PATTERNS: Record<MusicMood, MoodPattern> = {
  menu: { tempo: 0.42, notes: [196, 247, 294, 247], bass: [98, 98, 123, 110], wave: 'sine', gainScale: 1, filterHz: 4200, melodyEvery: 1 },
  mission: { tempo: 0.28, notes: [220, 262, 330, 294, 262, 247], bass: [110, 110, 131, 123], wave: 'triangle', gainScale: 1, filterHz: 4200, melodyEvery: 1 },
  // Security Breach ONLY tension bed, deliberately subtler than
  // the old sawtooth loop (0.22s steps at full gain through a 4.2kHz
  // filter read as an annoying alarm): slower pulse, soft triangle, sparse
  // melody over a low bass, darker filter, ~half level. Still scaled by
  // the user's music volume/mute settings via the master gain.
  tension: { tempo: 0.38, notes: [185, 175, 165, 175], bass: [82, 82, 78, 73], wave: 'triangle', gainScale: 0.5, filterHz: 1600, melodyEvery: 2 },
  // Soft triangle at reduced level: the old square wave at full gain
  // made the steak minigame start with a sharp, alarming buzz.
  minigame: { tempo: 0.2, notes: [330, 392, 440, 392, 349, 330, 294, 330], bass: [165, 196, 175, 165], wave: 'triangle', gainScale: 0.7, filterHz: 2600, melodyEvery: 1 },
  ending: { tempo: 0.5, notes: [262, 330, 392, 330, 294, 262], bass: [131, 147, 165, 147], wave: 'sine', gainScale: 1, filterHz: 4200, melodyEvery: 1 },
};

/**
 * Mission -> music mood for story missions. Only Security Breach
 * (mission-08) gets the tension bed: its slow descending/ascending
 * 185->175->165->175Hz triangle loop read as a faint constant
 * whistle/alarm when it also ran through the whole final mission
 * (mission-09, player-facing Mission 6), which is a calm clock-out
 * and drive home, so the finale uses the regular mission bed.
 */
export function musicMoodForMission(missionId: string | null | undefined): MusicMood {
  return missionId === 'mission-08' ? 'tension' : 'mission';
}

/**
 * Original procedural soundtrack with separate mission, tension, minigame, and ending moods.
 */
export class MusicSystem {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private toneFilter: BiquadFilterNode | null = null;
  private mood: MusicMood = 'menu';
  private volume = 0.45;
  private muted = false;
  private ducked = false;
  private step = 0;
  private nextNoteAt = 0;
  private started = false;

  setVolume(volume: number): void {
    this.volume = Math.max(0, Math.min(1, volume));
    this.applyGain();
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.applyGain();
  }

  getVolume(): number {
    return this.volume;
  }

  isMuted(): boolean {
    return this.muted;
  }

  setMood(mood: MusicMood): void {
    if (this.mood === mood) return;
    this.mood = mood;
    this.step = 0;
    this.applyMoodTone();
  }

  /** Per-mood level/filter, always under the user's volume/mute settings. */
  private applyMoodTone(): void {
    if (!this.ctx) return;
    const pattern = MUSIC_PATTERNS[this.mood];
    if (this.toneFilter) {
      this.toneFilter.frequency.setTargetAtTime(pattern.filterHz, this.ctx.currentTime, 0.25);
    }
    this.applyGain();
  }

  /** Duck under dialogue/cinematics/pause instead of competing with them. */
  setDucked(ducked: boolean): void {
    if (this.ducked === ducked) return;
    this.ducked = ducked;
    this.applyGain();
  }

  isDucked(): boolean {
    return this.ducked;
  }

  /** Stop scheduling and fade the bed out (session teardown). */
  stop(): void {
    this.started = false;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.15);
    }
  }

  getMood(): MusicMood {
    return this.mood;
  }

  start(): void {
    this.started = true;
    this.ensureContext();
    this.applyGain();
  }

  update(): void {
    if (!this.started) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.master || ctx.state === 'suspended') return;
    const pattern = MUSIC_PATTERNS[this.mood];
    const now = ctx.currentTime;
    if (this.nextNoteAt < now) this.nextNoteAt = now + 0.02;
    while (this.nextNoteAt < now + 0.18) {
      this.scheduleNote(ctx, pattern, this.nextNoteAt);
      this.nextNoteAt += pattern.tempo;
      this.step += 1;
    }
  }

  private scheduleNote(ctx: AudioContext, pattern: MoodPattern, when: number): void {
    if (!this.master) return;
    const note = pattern.notes[this.step % pattern.notes.length] ?? 220;
    const bass = pattern.bass[this.step % pattern.bass.length] ?? 110;
    if (this.step % pattern.melodyEvery === 0) {
      this.blip(ctx, note, when, pattern.tempo * 0.82, pattern.wave, 0.14);
    }
    if (this.step % 2 === 0) {
      this.blip(ctx, bass, when, pattern.tempo * 1.4, 'sine', 0.16);
    }
  }

  private blip(
    ctx: AudioContext,
    freq: number,
    when: number,
    duration: number,
    type: OscillatorType,
    gainPeak: number,
  ): void {
    if (!this.master) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, when);
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.linearRampToValueAtTime(gainPeak, when + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + duration);
    osc.connect(gain);
    gain.connect(this.master);
    osc.start(when);
    osc.stop(when + duration + 0.03);
  }

  private applyGain(): void {
    if (!this.master || !this.ctx) return;
    const gain =
      (this.muted ? 0 : this.volume * 0.28 * MUSIC_PATTERNS[this.mood].gainScale) *
      (this.ducked ? 0.32 : 1);
    this.master.gain.setTargetAtTime(gain, this.ctx.currentTime, 0.25);
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
      this.master = this.ctx.createGain();
      const toneFilter = this.ctx.createBiquadFilter();
      toneFilter.type = 'lowpass';
      toneFilter.frequency.value = MUSIC_PATTERNS[this.mood].filterHz;
      toneFilter.Q.value = 0.7;
      this.toneFilter = toneFilter;
      this.master.connect(toneFilter);
      toneFilter.connect(this.ctx.destination);
      const initialGain =
        this.muted ? 0 : this.volume * 0.28 * MUSIC_PATTERNS[this.mood].gainScale;
      this.master.gain.setValueAtTime?.(initialGain, this.ctx.currentTime);
      this.applyGain();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }
}

export const music = new MusicSystem();
