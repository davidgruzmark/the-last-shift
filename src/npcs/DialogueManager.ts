import * as THREE from 'three';
import type { EventBus, GameEvents } from '../core/EventBus';
import { i18n } from '../i18n/LocalizationManager';

export interface DialogueChoice {
  id: string;
  text: string;
  textKey?: string;
  /** Lines spliced in right after the choice line once this option is picked. */
  responseLines?: DialogueLine[];
}

export interface DialogueLine {
  speaker: string;
  text: string;
  speakerKey?: string;
  textKey?: string;
  speakerPrefix?: string;
  /** 'radio' = remote voice over Kfir's walkie-talkie, not face-to-face. */
  channel?: 'radio';
  /** When present, the line waits for the player to pick an option (no auto-advance). */
  choices?: DialogueChoice[];
}

export interface SpeakerTarget {
  position: THREE.Vector3;
  facingYaw?: number;
  eyeHeight?: number;
  seated?: boolean;
}

export const DEFAULT_DIALOGUE_CLEARANCE_RADIUS = 1.8;

export interface DialogueClearanceZone {
  readonly floor: number;
  readonly centers: readonly THREE.Vector3[];
  readonly radius: number;
  readonly activeSpeakerId?: string;
  readonly activeSpeakerName?: string;
}

export function computeDialogueClearancePush(
  pos: THREE.Vector3,
  clearance: DialogueClearanceZone,
  extraRadius = 0,
): { inside: boolean; minDist: number; dirX: number; dirZ: number } {
  const effectiveRadius = Math.max(0.1, clearance.radius + extraRadius);
  let minDist = Infinity;
  let pushX = 0;
  let pushZ = 0;
  let insideCount = 0;

  for (const center of clearance.centers) {
    const dx = pos.x - center.x;
    const dz = pos.z - center.z;
    const dist = Math.hypot(dx, dz);
    if (dist < minDist) minDist = dist;
    if (dist < effectiveRadius) {
      insideCount += 1;
      const weight = (effectiveRadius - dist) / effectiveRadius + 0.35;
      if (dist > 1e-4) {
        pushX += (dx / dist) * weight;
        pushZ += (dz / dist) * weight;
      }
    }
  }

  if (insideCount === 0) {
    return { inside: false, minDist, dirX: 0, dirZ: 0 };
  }

  if (clearance.centers.length >= 2) {
    const c0 = clearance.centers[0];
    const c1 = clearance.centers[1];
    const axisX = c1.x - c0.x;
    const axisZ = c1.z - c0.z;
    const axisLen = Math.hypot(axisX, axisZ);
    if (axisLen > 0.1) {
      const t = ((pos.x - c0.x) * axisX + (pos.z - c0.z) * axisZ) / (axisLen * axisLen);
      const pushLen = Math.hypot(pushX, pushZ);
      if ((t >= -0.15 && t <= 1.15) || pushLen < 0.25) {
        const perpX = -axisZ / axisLen;
        const perpZ = axisX / axisLen;
        const perpDot = (pos.x - c0.x) * perpX + (pos.z - c0.z) * perpZ;
        const sideSign = perpDot >= 0 ? 1 : -1;
        const boost = pushLen < 0.25 ? 1.8 : 1.0;
        pushX += perpX * sideSign * boost;
        pushZ += perpZ * sideSign * boost;
      }
    }
  }

  const len = Math.hypot(pushX, pushZ);
  if (len > 1e-4) {
    return { inside: true, minDist, dirX: pushX / len, dirZ: pushZ / len };
  }
  return { inside: true, minDist, dirX: 1, dirZ: 0 };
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
  private onChoiceCallback: ((choiceId: string) => void) | null = null;
  private lastChoiceId: string | null = null;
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

  /** True while the playing scene is a walkie-talkie conversation. */
  hasRadioLines(): boolean {
    return this.active && this.lines.some((line) => line.channel === 'radio');
  }

  getCurrentLine(): DialogueLine | null {
    if (!this.active) return null;
    const raw = this.lines[this.index];
    if (!raw) return null;
    return {
      ...raw,
      speaker: raw.speakerKey ? i18n.t(raw.speakerKey) : raw.speaker,
      text: raw.textKey ? i18n.t(raw.textKey) : raw.text,
      choices: raw.choices?.map((choice) => ({
        ...choice,
        text: choice.textKey ? i18n.t(choice.textKey) : choice.text,
      })),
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
    if (this.getCurrentLine()?.choices?.length) return;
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

  start(
    npcName: string,
    lines: DialogueLine[],
    onClose?: () => void,
    onChoice?: (choiceId: string) => void,
  ): void {
    if (lines.length === 0) return;
    this.active = true;
    this.npcName = npcName;
    this.lines = [...lines];
    this.index = 0;
    this.onCloseCallback = onClose ?? null;
    this.onChoiceCallback = onChoice ?? null;
    this.lastChoiceId = null;
    this.autoAdvanceTimer = 0;
    this.autoAdvanceDuration = this.calculateLineDuration(this.getCurrentLine()?.text ?? '');
    this.emitState();
    this.emitProgress(0);
  }

  /** Picks an option on the current choice line, splices its response lines, and moves on. */
  choose(choiceId: string): boolean {
    if (!this.active) return false;
    const raw = this.lines[this.index];
    const choice = raw?.choices?.find((c) => c.id === choiceId);
    if (!raw || !choice) return false;
    this.lastChoiceId = choiceId;
    const response = choice.responseLines ?? [];
    this.lines = [
      ...this.lines.slice(0, this.index + 1),
      ...response,
      ...this.lines.slice(this.index + 1),
    ];
    this.onChoiceCallback?.(choiceId);
    // Step past the choice line itself (advance() would refuse while choices remain).
    this.autoAdvanceTimer = 0;
    if (this.index + 1 < this.lines.length) {
      this.index += 1;
      this.autoAdvanceDuration = this.calculateLineDuration(this.getCurrentLine()?.text ?? '');
      this.emitState();
      this.emitProgress(0);
    } else {
      this.close();
    }
    return true;
  }

  getLastChoiceId(): string | null {
    return this.lastChoiceId;
  }

  advance(): boolean {
    if (!this.active) return false;
    if (this.lines[this.index]?.choices?.length) return false;
    this.autoAdvanceTimer = 0;
    if (this.index + 1 < this.lines.length) {
      this.index += 1;
      this.autoAdvanceDuration = this.calculateLineDuration(this.getCurrentLine()?.text ?? '');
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
    this.onChoiceCallback = null;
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
      channel: current?.channel,
      choices: current?.choices?.map((choice) => ({ id: choice.id, text: choice.text })),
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
