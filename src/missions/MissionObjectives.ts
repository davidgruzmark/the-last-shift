import type * as THREE from 'three';
import type { DialogueLine } from '../npcs/DialogueManager';
import type { FloorId } from '../world/CollisionManager';

export type ObjectiveType =
  | 'reach_location'
  | 'interact'
  | 'talk_npc'
  | 'collect'
  | 'inspect_camera'
  | 'activate_switch'
  | 'complete_minigame';

export type DynamicTargetKey =
  | 'm0_suspects'
  | 'm0_perfume'
  | 'm2_cart'
  | 'm2_clipboard'
  | 'm4_forklift'
  | 'm5_suspect'
  | 'm6_ball'
  | 'm8_intruders'
  | 'm8_loot';

export type PerfumeChoice = 'acqua-di-gio' | 'le-male-le-parfum';

export interface InvestigationState {
  spokeTo: ReadonlySet<string>;
  hasSpokenTo: (npcId: string) => boolean;
  /** Scent Kfir picked in the mission-11 drawer scene, if chosen yet. */
  perfumeChoice?: PerfumeChoice | null;
}

export interface MissionObjectiveDef {
  id: string;
  type: ObjectiveType;
  title: string;
  titleKey?: string;
  phaseTitle?: string;
  phaseTitleKey?: string;
  optional?: boolean;
  hideMarker?: boolean;
  requiredCount?: number;
  dynamicTargetKey?: DynamicTargetKey;
  chaseDistance?: number;
  minTravelDistance?: number;
  minPlayerZ?: number;
  maxPlayerZ?: number;
  targetPos?: THREE.Vector3;
  floor?: FloorId;
  radius?: number;
  targetId?: string;
  targetIds?: readonly string[];
  targetCamIndex?: number;
  requiredCamIndices?: readonly number[];
  targetNpcPositions?: Record<string, THREE.Vector3>;
  npcDialogues?: Record<string, DialogueLine[]>;
  npcDialogueResolver?: Record<string, (state: InvestigationState) => DialogueLine[]>;
  onStartEvent?: string;
  onCompleteEvent?: string;
  completionDialogue?: { speaker: string; speakerKey?: string; lines: DialogueLine[] };
}

export interface MissionReward {
  /** Non-cash reward item only (cash bonuses were removed in Part G). */
  itemId?: string;
  itemName?: string;
  itemNameKey?: string;
}

export interface MissionDefinition {
  id: string;
  number: number;
  title: string;
  titleKey?: string;
  description: string;
  descriptionKey?: string;
  openingDialogue?: { title: string; titleKey?: string; lines: DialogueLine[] };
  openingPhoneMessage?: { sender: string; senderKey?: string; text: string; textKey?: string };
  /** Manager briefing delivered as a walkie-talkie dialogue scene, never as a phone text. */
  openingRadioMessage?: { sender: string; senderKey?: string; text: string; textKey?: string };
  objectives: MissionObjectiveDef[];
  reward: MissionReward;
  completionMessage: string;
  completionMessageKey?: string;
}
