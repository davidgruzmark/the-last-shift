export type MusicMood = 'menu' | 'mission' | 'tension' | 'minigame' | 'ending';

interface MoodPattern {
  readonly tempo: number;
  readonly notes: readonly number[];
  readonly bass: readonly number[];
  readonly wave: OscillatorType;
}

const PATTERNS: Record<MusicMood, MoodPattern> = {
  menu: { tempo: 0.42, notes: [196, 247, 294, 247], bass: [98, 98, 123, 110], wave: 'sine' },
  mission: { tempo: 0.28, notes: [220, 262, 330, 294, 262, 247], bass: [110, 110, 131, 123], wave: 'triangle' },
  tension: { tempo: 0.22, notes: [185, 196, 175, 165, 185, 208], bass: [82, 87, 78, 73], wave: 'sawtooth' },
  minigame: { tempo: 0.18, notes: [330, 392, 440, 392, 349, 330, 294, 330], bass: [165, 196, 175, 165], wave: 'square' },
  ending: { tempo: 0.5, notes: [262, 330, 392, 330, 294, 262], bass: [131, 147, 165, 147], wave: 'sine' },
};

/**
 * Original procedural soundtrack with separate mission, tension, minigame, and ending moods.
 */
export class MusicSystem {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private mood: MusicMood = 'menu';
  private volume = 0.45;
  private muted = false;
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
  }

  getMood(): MusicMood {
    return this.mood;
  }

  start(): void {
    this.started = true;
    this.ensureContext();
  }

  update(): void {
    if (!this.started) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.master || ctx.state === 'suspended') return;
    const pattern = PATTERNS[this.mood];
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
    this.blip(ctx, note, when, pattern.tempo * 0.82, pattern.wave, 0.14);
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
    const gain = this.muted ? 0 : this.volume * 0.28;
    this.master.gain.setTargetAtTime(gain, this.ctx.currentTime, 0.04);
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
      toneFilter.frequency.value = 4200;
      toneFilter.Q.value = 0.7;
      this.master.connect(toneFilter);
      toneFilter.connect(this.ctx.destination);
      const initialGain = this.muted ? 0 : this.volume * 0.28;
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
