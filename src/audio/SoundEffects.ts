/**
 * Lightweight procedural WebAudio sound effects for physical Control Room key
 * insertion, turning, locking, and door movement. Safely no-ops in headless/Node environments.
 */
export class SoundEffects {
  private ctx: AudioContext | null = null;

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
    if (!ctx) return;

    const now = ctx.currentTime + delaySec;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), now + durationSec);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(gainPeak, now + 0.015);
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
