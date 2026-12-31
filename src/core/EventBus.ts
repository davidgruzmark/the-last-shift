import type { GraphicsQuality } from '../config/graphicsPresets';
import type { SteakSnapshot } from '../minigames/SteakMiniGame';

export type PlayerAnimState = 'idle' | 'walk' | 'run' | 'sprint' | 'jump' | 'sit' | 'eat';

export interface GameEvents {
  'player:stateChanged': { state: PlayerAnimState; grounded: boolean };
  'graphics:changed': { quality: GraphicsQuality };
  'debug:toggled': { visible: boolean };
  'pointerlock:changed': { locked: boolean };
  'input:interact': Record<string, never>;
  'input:phone': Record<string, never>;
  'input:phoneAnswer': Record<string, never>;
  'input:phoneDecline': Record<string, never>;
  'input:collection': Record<string, never>;
  'input:settings': Record<string, never>;
  'input:slowmo': Record<string, never>;
  'input:headlights': Record<string, never>;
  'input:cancel': Record<string, never>;
  'input:map': Record<string, never>;
  'input:inventory': Record<string, never>;
  'input:pause': Record<string, never>;
  'achievement:unlocked': { id: string; title: string; description: string };
  'input:weaponToggle': Record<string, never>;
  'input:aimToggle': Record<string, never>;
  'input:shoulderSwap': Record<string, never>;
  'input:reload': Record<string, never>;
  'input:fire': Record<string, never>;
  'input:confirm': Record<string, never>;
  'input:cameraDigit': { index: number };
  'input:cctvZoomIn': Record<string, never>;
  'input:cctvZoomOut': Record<string, never>;
  'input:steakKey': { code: string };
  'aimMode:changed': { mode: 'toggle' | 'hold' };
  'save:reset': Record<string, never>;
  'audio:changed': { musicVolume: number; sfxVolume: number; musicMuted: boolean; sfxMuted: boolean };
  'steak:stateChanged': SteakSnapshot;
  'weapon:stateChanged': {
    drawn: boolean;
    state: 'holstered' | 'drawing' | 'ready' | 'aiming' | 'firing' | 'reloading' | 'holstering';
    ammo: number;
    magSize: number;
    reloading: boolean;
    aiming: boolean;
    hitMarker: boolean;
  };
  'football:stateChanged': {
    visible: boolean;
    phase: 'idle' | 'choosing' | 'active' | 'goal_pause' | 'ended';
    opponentId: 'yossi' | 'david' | 'mor' | 'lior';
    mode: 'none' | 'match' | 'freeplay';
    kfirScore: number;
    opponentScore: number;
    timeRemaining: number;
    winner: 'kfir' | 'opponent' | 'draw' | null;
    lastScorer: 'kfir' | 'opponent' | null;
    ballInRange: boolean;
  };
  'collection:changed': { category?: 'perfumes' | 'watches' | 'beers'; collected: number; total: number };
  'language:changed': { lang: 'en' | 'he'; dir: 'ltr' | 'rtl' };
  'phone:callChanged': { active: boolean };
  'slowmo:changed': {
    unlocked: boolean;
    active: boolean;
    remainingSec: number;
    cooldownSec: number;
    notice?: string;
  };
  'vehicle:stateChanged': {
    inVehicle: boolean;
    vehicleName: string | null;
    speedKmh: number;
    gear: 'P' | 'D' | 'R';
    handbrake: boolean;
    headlights: boolean;
    statusToast?: string;
  };
  'interaction:promptChanged': { prompt: string | null; targetId: string | null };
  'dialogue:changed': {
    active: boolean;
    npcName: string;
    speaker: string;
    text: string;
    index: number;
    total: number;
    channel?: 'radio';
    choices?: Array<{ id: string; text: string }>;
  };
  'dialogue:progress': {
    progress: number;
    remainingSec: number;
    durationSec: number;
  };
  'cinematic:stateChanged': {
    active: boolean;
    mode?: string;
  };
  'cinematic:fadeChanged': {
    opacity: number;
    durationSec: number;
    phase: 'idle' | 'fading_in' | 'holding' | 'fading_out';
  };
  'collectible:collected': {
    id: string;
    name: string;
    collectedCount: number;
    totalCount: number;
  };
  'computer:changed': {
    open: boolean;
    activeCam: number;
    zoom: number;
    reason: 'open' | 'camera' | 'zoom' | 'close';
  };
  'phone:changed': {
    open: boolean;
    unreadCount: number;
    latestNotification: { sender: string; text: string } | null;
  };
  'mission:stateChanged': {
    missionId: string | null;
    missionNumber: number;
    campaignOrdinal: number | null;
    title: string;
    objectiveTitle: string;
    progressText: string;
    status: 'idle' | 'active' | 'completed_screen' | 'campaign_complete' | 'ending';
    completedMissions: string[];
    testingMode: boolean;
    testingActivityId: string | null;
  };
  'debug:startMission': { missionId: string };
  'debug:skipMission': Record<string, never>;
  'debug:restartMission': Record<string, never>;
  'debug:exitTestingMode': Record<string, never>;
  'mission:notification': {
    kind: 'started' | 'objective_done' | 'new_objective' | 'completed' | 'failed';
    missionId?: string;
    title: string;
    subtitle: string;
    subtitleKey?: string;
    subtitleParams?: Record<string, string | number>;
  };
  'mission:completionModal': {
    open: boolean;
    missionId?: string | null;
    title: string;
    message: string;
    itemReward?: string;
    isCampaignEnd: boolean;
  };
  'mission:scriptEvent': { eventId: string };
  'restroom:stallEntered': Record<string, never>;
  /** The stall fart carries across the store; customers react in shock. */
  'restroom:fartHeard': Record<string, never>;
  'restroom:stallClosed': Record<string, never>;
  'restroom:stallExited': Record<string, never>;
  'restroom:autoWashHands': Record<string, never>;
  'restroom:postExitFresheningComplete': Record<string, never>;
}

type Listener<T> = (payload: T) => void;

/** Lightweight typed event bus decoupling engine, gameplay, and UI. */
export class EventBus<TEvents extends object> {
  private listeners = new Map<keyof TEvents, Set<Listener<never>>>();

  on<K extends keyof TEvents>(event: K, listener: Listener<TEvents[K]>): () => void {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(listener as Listener<never>);
    return () => this.off(event, listener);
  }

  off<K extends keyof TEvents>(event: K, listener: Listener<TEvents[K]>): void {
    this.listeners.get(event)?.delete(listener as Listener<never>);
  }

  emit<K extends keyof TEvents>(event: K, payload: TEvents[K]): void {
    const set = this.listeners.get(event);
    if (!set) return;
    for (const listener of set) {
      (listener as Listener<TEvents[K]>)(payload);
    }
  }

  clear(): void {
    this.listeners.clear();
  }
}
