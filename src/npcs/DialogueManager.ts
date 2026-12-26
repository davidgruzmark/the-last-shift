import * as THREE from 'three';
import type { EventBus, GameEvents } from '../core/EventBus';
import { i18n } from '../i18n/LocalizationManager';

export interface DialogueLine {
  speaker: string;
  text: string;
  speakerKey?: string;
  textKey?: string;
  speakerPrefix?: string;
}

export interface SpeakerTarget {
  position: THREE.Vector3;
  facingYaw?: number;
  eyeHeight?: number;
  seated?: boolean;
}

/**
 * Manages active NPC and scripted story conversations, line advancement,
 * auto-advance timer, speaker targets for camera framing, optional close
 * callbacks (used by MissionManager), and clean exit.
 */
export class DialogueManager {
  private active = false;
  private npcName = '';
  private lines: DialogueLine[] = [];
  private index = 0;
  private onCloseCallback: (() => void) | null = null;
  private readonly eventBus?: EventBus<GameEvents>;

  // Auto-advance timer (base 4.5s, scaled 3.5s - 6.5s by text length)
  private autoAdvanceEnabled = true;
  private autoAdvanceTimer = 0;
  private autoAdvanceDuration = 4.5;

  // World speaker targets for per-speaker camera framing
  private readonly speakerTargets = new Map<string, SpeakerTarget>();

  constructor(eventBus?: EventBus<GameEvents>) {
    this.eventBus = eventBus;
  }

  refreshLocale(): void {
    if (this.active) {
      this.emitState();
      this.autoAdvanceDuration = this.calculateLineDuration(this.getCurrentLine()?.text ?? '');
    }
  }

  isActive(): boolean {
    return this.active;
  }

  getCurrentLine(): DialogueLine | null {
    if (!this.active) return null;
    const raw = this.lines[this.index];
    if (!raw) return null;
    return {
      ...raw,
      speaker: raw.speakerKey ? i18n.t(raw.speakerKey) : raw.speaker,
      text: raw.textKey ? i18n.t(raw.textKey) : raw.text,
    };
  }

  getState(): { active: boolean; npcName: string; index: number; total: number } {
    return {
      active: this.active,
      npcName: this.npcName,
      index: this.index,
      total: this.lines.length,
    };
  }

  // --- Auto-advance configuration & state ---

  calculateLineDuration(text: string): number {
    const len = text.trim().length;
    // Scales smoothly from ~3.5s for short lines to ~6.5s for long lines, centered around ~4.5s
    return Math.min(6.5, Math.max(3.5, 3.2 + len * 0.045));
  }

  setAutoAdvanceEnabled(enabled: boolean): void {
    this.autoAdvanceEnabled = enabled;
  }

  isAutoAdvanceEnabled(): boolean {
    return this.autoAdvanceEnabled;
  }

  getAutoAdvanceProgress(): number {
    if (!this.active || this.autoAdvanceDuration <= 0) return 0;
    return Math.min(1, Math.max(0, this.autoAdvanceTimer / this.autoAdvanceDuration));
  }

  getAutoAdvanceTimer(): number {
    return this.autoAdvanceTimer;
  }

  getAutoAdvanceDuration(): number {
    return this.autoAdvanceDuration;
  }

  resetAutoAdvanceTimer(): void {
    this.autoAdvanceTimer = 0;
    const line = this.getCurrentLine();
    this.autoAdvanceDuration = this.calculateLineDuration(line?.text ?? '');
    this.emitProgress(0);
  }

  update(dt: number): void {
    if (!this.active || !this.autoAdvanceEnabled) return;
    this.autoAdvanceTimer += Math.max(0, dt);
    const progress = this.getAutoAdvanceProgress();
    this.emitProgress(progress);
    if (this.autoAdvanceTimer >= this.autoAdvanceDuration) {
      this.advance();
    }
  }

  // --- Speaker targets registration for cinematic camera framing ---

  registerSpeaker(
    speaker: string,
    position: THREE.Vector3,
    facingYaw = 0,
    eyeHeight = 1.6,
    seated = false,
  ): void {
    this.speakerTargets.set(speaker.toUpperCase(), {
      position: position.clone(),
      facingYaw,
      eyeHeight,
      seated,
    });
  }

  setSpeakerTarget(speaker: string, target: SpeakerTarget): void {
    this.speakerTargets.set(speaker.toUpperCase(), {
      position: target.position.clone(),
      facingYaw: target.facingYaw ?? 0,
      eyeHeight: target.eyeHeight ?? 1.6,
      seated: target.seated ?? false,
    });
  }

  getSpeakerTarget(speaker: string): SpeakerTarget | null {
    return this.speakerTargets.get(speaker.toUpperCase()) ?? null;
  }

  getSpeakerTargets(): ReadonlyMap<string, SpeakerTarget> {
    return this.speakerTargets;
  }

  clearSpeakers(): void {
    this.speakerTargets.clear();
  }

  // --- Conversation flow ---

  start(npcName: string, lines: DialogueLine[], onClose?: () => void): void {
    if (lines.length === 0) return;
    this.active = true;
    this.npcName = npcName;
    this.lines = lines;
    this.index = 0;
    this.onCloseCallback = onClose ?? null;
    this.autoAdvanceTimer = 0;
    this.autoAdvanceDuration = this.calculateLineDuration(lines[0]?.text ?? '');
    this.emitState();
    this.emitProgress(0);
  }

  advance(): boolean {
    if (!this.active) return false;
    this.autoAdvanceTimer = 0;
    if (this.index + 1 < this.lines.length) {
      this.index += 1;
      this.autoAdvanceDuration = this.calculateLineDuration(this.lines[this.index]?.text ?? '');
      this.emitState();
      this.emitProgress(0);
      return true;
    }
    this.close();
    return false;
  }

  close(): void {
    if (!this.active) return;
    const cb = this.onCloseCallback;
    this.active = false;
    this.npcName = '';
    this.lines = [];
    this.index = 0;
    this.onCloseCallback = null;
    this.autoAdvanceTimer = 0;
    this.emitState();
    this.emitProgress(0);
    cb?.();
  }

  private emitState(): void {
    const current = this.getCurrentLine();
    this.eventBus?.emit('dialogue:changed', {
      active: this.active,
      npcName: this.npcName,
      speaker: current?.speaker ?? '',
      text: current?.text ?? '',
      index: this.index,
      total: this.lines.length,
    });
  }

  private emitProgress(progress: number): void {
    this.eventBus?.emit('dialogue:progress', {
      progress,
      remainingSec: Math.max(0, this.autoAdvanceDuration - this.autoAdvanceTimer),
      durationSec: this.autoAdvanceDuration,
    });
  }
}
