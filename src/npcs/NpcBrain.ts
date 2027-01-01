/**
 * Scaled-down version of how large games drive ambient NPCs:
 *
 * - An explicit finite-state brain. Every ambient state has a maximum
 *   duration, so nothing can wait forever.
 * - A scheduler / utility pick for the next activity, weighted by role,
 *   time of day and personality, avoiding immediate repeats.
 * - Point-of-interest reservations with capacity, so two NPCs never
 *   target the same chair / queue slot / chat spot.
 * - Interruptions (player dialogue, cutscene, reaction) preempt the
 *   ambient state and always release partners and reservations.
 * - A watchdog: no net progress toward a goal means replan, then pick
 *   a different goal. No teleport recovery in view of the player.
 *
 * This module is pure logic (seeded RNG injectable) so the behaviour is
 * simulation-testable without a scene. NPCInteraction / CustomerAI own
 * movement and animation; they consult this brain for state lifetime,
 * next-activity choice and reservations.
 */

export type NpcBrainState =
  | 'idle-at-poi'
  | 'walk-to'
  | 'browse'
  | 'queue'
  | 'sit-eat'
  | 'chat'
  | 'react'
  | 'scripted'
  | 'dialogue-with-player'
  | 'escalator-transit';

export type NpcRole = 'customer' | 'friend' | 'staff';

export const NPC_STATE_MAX_SEC: Record<NpcBrainState, number> = {
  'idle-at-poi': 14,
  'walk-to': 75,
  browse: 18,
  queue: 45,
  'sit-eat': 60,
  chat: 8,
  react: 6,
  scripted: Number.POSITIVE_INFINITY,
  'dialogue-with-player': Number.POSITIVE_INFINITY,
  'escalator-transit': 25,
};

export interface NpcActivity {
  state: NpcBrainState;
  poiId: string;
  weight: number;
}

/** Deterministic RNG (mulberry32) for tests and stable ambient life. */
export function seededRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class PoiReservations {
  private readonly holders = new Map<string, Set<string>>();
  private readonly byNpc = new Map<string, string>();

  constructor(private readonly capacities: ReadonlyMap<string, number> = new Map()) {}

  capacityOf(poiId: string): number {
    return this.capacities.get(poiId) ?? 1;
  }

  tryReserve(npcId: string, poiId: string): boolean {
    const current = this.byNpc.get(npcId);
    if (current === poiId) return true;
    const set = this.holders.get(poiId) ?? new Set<string>();
    if (set.size >= this.capacityOf(poiId)) return false;
    if (current) this.release(npcId);
    set.add(npcId);
    this.holders.set(poiId, set);
    this.byNpc.set(npcId, poiId);
    return true;
  }

  release(npcId: string): void {
    const poiId = this.byNpc.get(npcId);
    if (!poiId) return;
    this.holders.get(poiId)?.delete(npcId);
    this.byNpc.delete(npcId);
  }

  holderCount(poiId: string): number {
    return this.holders.get(poiId)?.size ?? 0;
  }

  reservedPoi(npcId: string): string | null {
    return this.byNpc.get(npcId) ?? null;
  }
}

/** Shared reservation table for roam goals / seats / queue slots. */
export const sharedPoiReservations = new PoiReservations(
  new Map([
    ['f2-cafeteria-queue', 3],
    ['f1-self-checkout-queue', 3],
    ['f1-checkout-east', 2],
  ]),
);

const ROLE_ACTIVITIES: Record<NpcRole, NpcActivity[]> = {
  customer: [
    { state: 'browse', poiId: 'showroom', weight: 5 },
    { state: 'walk-to', poiId: 'market-hall', weight: 4 },
    { state: 'queue', poiId: 'checkout', weight: 2 },
    { state: 'sit-eat', poiId: 'cafeteria', weight: 1.5 },
    { state: 'idle-at-poi', poiId: 'atrium', weight: 1 },
  ],
  friend: [
    { state: 'walk-to', poiId: 'roam-floors', weight: 5 },
    { state: 'chat', poiId: 'meet-friend', weight: 2.5 },
    { state: 'browse', poiId: 'showroom', weight: 2 },
    { state: 'queue', poiId: 'cafeteria-queue', weight: 1.2 },
    { state: 'idle-at-poi', poiId: 'hall', weight: 1 },
  ],
  staff: [
    { state: 'idle-at-poi', poiId: 'post', weight: 4 },
    { state: 'walk-to', poiId: 'patrol', weight: 4 },
    { state: 'browse', poiId: 'department', weight: 1 },
  ],
};

export function pickNextActivity(
  role: NpcRole,
  hour: number,
  lastPoiId: string | null,
  rng: () => number,
  personality = 0.5,
): NpcActivity {
  const lunchBoost = hour >= 11.5 && hour <= 13.5 ? 2.2 : 1;
  const candidates = ROLE_ACTIVITIES[role]
    .filter((a) => a.poiId !== lastPoiId)
    .map((a) => ({
      ...a,
      weight:
        a.weight *
        (a.poiId.includes('cafeteria') || a.state === 'sit-eat' ? lunchBoost : 1) *
        (a.state === 'chat' ? 0.6 + personality : 1),
    }));
  const total = candidates.reduce((sum, a) => sum + a.weight, 0);
  let roll = rng() * total;
  for (const candidate of candidates) {
    roll -= candidate.weight;
    if (roll <= 0) return candidate;
  }
  return candidates[candidates.length - 1];
}

export class NpcBrain {
  state: NpcBrainState = 'idle-at-poi';
  stateElapsed = 0;
  partnerId: string | null = null;
  lastPoiId: string | null = null;
  private progressAnchor: { x: number; z: number } | null = null;
  private progressTimer = 0;
  replans = 0;

  constructor(
    readonly npcId: string,
    readonly role: NpcRole,
    private readonly reservations: PoiReservations = sharedPoiReservations,
  ) {}

  enter(state: NpcBrainState, poiId?: string): boolean {
    if (poiId && !this.reservations.tryReserve(this.npcId, poiId)) return false;
    this.state = state;
    this.stateElapsed = 0;
    if (poiId) this.lastPoiId = poiId;
    this.progressAnchor = null;
    this.progressTimer = 0;
    return true;
  }

  /** Returns true when the state has outlived its maximum duration. */
  tick(dt: number): boolean {
    this.stateElapsed += dt;
    return this.stateElapsed >= NPC_STATE_MAX_SEC[this.state];
  }

  /**
   * Interruptions preempt ambient life and ALWAYS release the partner
   * and reservation, so a chatting group can never be left frozen when
   * the player talks to one member and walks away with them.
   */
  interrupt(next: NpcBrainState, releasePartner?: (partnerId: string) => void): void {
    if (this.partnerId) releasePartner?.(this.partnerId);
    this.partnerId = null;
    this.reservations.release(this.npcId);
    this.state = next;
    this.stateElapsed = 0;
    this.progressAnchor = null;
    this.progressTimer = 0;
  }

  releaseToScheduler(releasePartner?: (partnerId: string) => void): void {
    this.interrupt('idle-at-poi', releasePartner);
  }

  /**
   * Watchdog: call with the NPC position while walking. Returns
   * 'replan' once after `stallSec` without net progress, then resets
   * the window; callers pick a new goal on the second stall.
   */
  watchdog(x: number, z: number, dt: number, stallSec = 3.2): 'ok' | 'replan' {
    if (!this.progressAnchor) {
      this.progressAnchor = { x, z };
      this.progressTimer = 0;
      return 'ok';
    }
    if (Math.hypot(x - this.progressAnchor.x, z - this.progressAnchor.z) > 0.45) {
      this.progressAnchor = { x, z };
      this.progressTimer = 0;
      return 'ok';
    }
    this.progressTimer += dt;
    if (this.progressTimer < stallSec) return 'ok';
    this.progressAnchor = { x, z };
    this.progressTimer = 0;
    this.replans += 1;
    return 'replan';
  }
}
