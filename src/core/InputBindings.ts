import { i18n } from '../i18n/LocalizationManager';
import type { AimControlMode } from '../weapons/WeaponController';

export type ControlContextMode =
  | 'on_foot'
  | 'weapon_drawn'
  | 'driving'
  | 'football'
  | 'computer'
  | 'dialogue'
  | 'steak'
  | 'mission_complete'
  | 'onboarding';

export interface ControlHintChip {
  key: string;
  label: string;
  emphasis?: boolean;
}

export interface ControlReferenceRow {
  keys: string;
  labelKey: string;
  category: 'movement' | 'actions' | 'tools';
}

export const CONTROL_REFERENCE_ROWS: readonly ControlReferenceRow[] = [
  { keys: 'WASD', labelKey: 'controls.ref.move', category: 'movement' },
  { keys: 'Shift', labelKey: 'controls.ref.sprint', category: 'movement' },
  { keys: 'Space', labelKey: 'controls.ref.jump', category: 'movement' },
  { keys: 'E', labelKey: 'controls.ref.interact', category: 'actions' },
  { keys: '1 / Tab', labelKey: 'controls.ref.pistol', category: 'actions' },
  { keys: 'RMB / V', labelKey: 'controls.ref.aim', category: 'actions' },
  { keys: 'X', labelKey: 'controls.ref.shoulder', category: 'actions' },
  { keys: 'LMB / F', labelKey: 'controls.ref.fire', category: 'actions' },
  { keys: 'R', labelKey: 'controls.ref.reload', category: 'actions' },
  { keys: 'Q', labelKey: 'controls.ref.slowmo', category: 'actions' },
  { keys: 'H', labelKey: 'controls.ref.lights', category: 'actions' },
  { keys: '1-6', labelKey: 'controls.ref.cameras', category: 'tools' },
  { keys: 'M', labelKey: 'controls.ref.map', category: 'tools' },
  { keys: 'P', labelKey: 'controls.ref.phone', category: 'tools' },
  { keys: 'C', labelKey: 'controls.ref.collection', category: 'tools' },
  { keys: 'Esc', labelKey: 'controls.ref.settings', category: 'tools' },
  { keys: 'F3', labelKey: 'controls.ref.debug', category: 'tools' },
];

export interface ContextualControlParams {
  mode: ControlContextMode;
  hasInteractPrompt?: boolean;
  weaponHintUnlocked?: boolean;
  slowMoUnlocked?: boolean;
  aimMode?: AimControlMode;
}

/**
 * Returns ONLY the 2–6 controls relevant to the active gameplay state,
 * avoiding a permanent key dump and avoiding duplicating top-right utility shortcuts.
 */
export function getContextualControlHints(params: ContextualControlParams): ControlHintChip[] {
  const { mode, hasInteractPrompt = false, weaponHintUnlocked = false, slowMoUnlocked = false, aimMode = 'toggle' } = params;

  switch (mode) {
    case 'dialogue':
    case 'steak':
    case 'mission_complete':
    case 'onboarding':
      return [];
    case 'computer':
      return [
        { key: '1-6', label: i18n.t('controls.ctx.cameras'), emphasis: true },
        { key: 'Esc', label: i18n.t('controls.ctx.close') },
      ];
    case 'driving':
      return [
        { key: 'W/S', label: i18n.t('hud.controls.gasBrake') },
        { key: 'A/D', label: i18n.t('hud.controls.steer') },
        { key: 'Shift', label: i18n.t('hud.controls.boost') },
        { key: 'Space', label: i18n.t('hud.controls.handbrake') },
        { key: 'H', label: i18n.t('hud.controls.lights') },
        { key: 'E', label: i18n.t('hud.controls.exitCar') },
      ];
    case 'football':
      return [
        { key: 'WASD', label: i18n.t('hud.controls.move') },
        { key: 'Shift', label: i18n.t('hud.controls.runSprint') },
        { key: 'E', label: i18n.t('hud.controls.kick'), emphasis: true },
      ];
    case 'weapon_drawn':
      return [
        {
          key: 'RMB / V',
          label: aimMode === 'hold' ? i18n.t('controls.ctx.aimHold') : i18n.t('controls.ctx.aimToggle'),
        },
        { key: 'LMB / F', label: i18n.t('controls.ctx.fire'), emphasis: true },
        { key: 'R', label: i18n.t('controls.ctx.reload') },
        { key: '1', label: i18n.t('controls.ctx.holster') },
      ];
    case 'on_foot':
    default: {
      const chips: ControlHintChip[] = [
        { key: 'WASD', label: i18n.t('hud.controls.move') },
        { key: 'Shift', label: i18n.t('hud.controls.runSprint') },
        { key: 'E', label: i18n.t('hud.controls.interact'), emphasis: hasInteractPrompt },
      ];
      if (weaponHintUnlocked) {
        chips.push({ key: '1', label: i18n.t('hud.controls.pistol') });
      }
      if (slowMoUnlocked) {
        chips.push({ key: 'Q', label: i18n.t('hud.controls.slowmo') });
      }
      return chips;
    }
  }
}

function escapeHtmlBasic(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Safely escapes HTML and wraps bracketed key tokens (e.g. [E], [Shift], [1])
 * and standalone leading WASD tokens into uniform mechanical <kbd> keycaps.
 */
export function formatKeycapsHtml(rawText: string): string {
  const escaped = escapeHtmlBasic(rawText);
  return escaped
    .replace(
      /\[(WASD|Shift|Space|Esc|Enter|Tab|RMB|LMB|F3|E|Q|R|F|V|X|P|C|H|1|2|3|4|5|6|1-4|1-6|E\s*\/\s*Enter)\]/gi,
      (_match, key: string) => `<kbd class="kbd-cap">${key}</kbd>`,
    )
    .replace(/^WASD\b/, '<kbd class="kbd-cap">WASD</kbd>');
}

export interface ParsedInteractionPrompt {
  key: string | null;
  action: string;
  tone: 'action' | 'warning';
}

/**
 * Splits bilingual interaction prompts like "PRESS E TO OPEN DOOR" or "לחץ E לפתיחת דלת"
 * into a crisp keycap badge plus clean action label, or a warning banner when no key applies.
 */
export function parseInteractionPrompt(rawPrompt: string): ParsedInteractionPrompt {
  const trimmed = rawPrompt.trim();
  const enMatch = /^PRESS\s+([A-Z0-9]+)\s+TO\s+(.+)$/i.exec(trimmed);
  if (enMatch) {
    return {
      key: enMatch[1].toUpperCase(),
      action: enMatch[2].trim(),
      tone: 'action',
    };
  }
  const heMatch = /^לחץ\s+([A-Z0-9]+)\s+(.+)$/.exec(trimmed);
  if (heMatch) {
    return {
      key: heMatch[1].toUpperCase(),
      action: heMatch[2].trim(),
      tone: 'action',
    };
  }
  return {
    key: null,
    action: trimmed,
    tone: 'warning',
  };
}
