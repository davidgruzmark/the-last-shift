import * as THREE from 'three';
import type { SurfaceFloorTag } from './CollisionManager';

export type NavNodeKind =
  | 'floor'
  | 'door'
  | 'stair_entry'
  | 'stair_mid'
  | 'stair_exit'
  | 'escalator'
  | 'escalator_approach'
  | 'escalator_exit'
  | 'queue'
  | 'chair_approach'
  | 'chair_seat';

export type NavEdgeKind = 'walk' | 'stair' | 'escalator' | 'door';

export interface NavNode {
  readonly id: string;
  readonly position: THREE.Vector3;
  readonly floor: SurfaceFloorTag;
  readonly kind: NavNodeKind;
  readonly doorId?: string;
  readonly zone?: string;
  readonly staffOnly?: boolean;
  readonly roam?: boolean;
}

export interface NavEdge {
  readonly from: string;
  readonly to: string;
  readonly kind: NavEdgeKind;
  readonly directed?: boolean;
  readonly requiresAuth?: boolean;
  readonly costMultiplier?: number;
}

export interface NavPathOptions {
  authorizedForControlRoom?: boolean;
  startFloorHint?: SurfaceFloorTag;
  goalFloorHint?: SurfaceFloorTag;
  allowedFloors?: readonly SurfaceFloorTag[];
  excludeStaffOnly?: boolean;
  preferEscalator?: boolean;
}

export interface NavRoute {
  nodes: NavNode[];
  edgeKinds: NavEdgeKind[];
}

export const ESCALATOR_RISE_Y = 5.8;
export const ESCALATOR_LANES = {
  up: { x: 21.6, approachZ: 13.6, boardZ: 12.6, exitZ: 1.4, clearZ: 0.4 },
  down: { x: 24.4, approachZ: 0.4, boardZ: 1.4, exitZ: 12.6, clearZ: 13.6 },
} as const;

export function escalatorSurfaceY(z: number): number {
  // Matches the visible step band exactly: flat landing at z>=12,
  // incline z 12..2, flat landing at z<=2. The old 12.6..1.4 ramp put
  // riders up to ~0.25m inside the steps near the top.
  const t = THREE.MathUtils.clamp((12 - z) / 10, 0, 1);
  return t * ESCALATOR_RISE_Y;
}

/**
 * One escalator step on its loop, by distance along the visible path.
 * Steps emerge flat from under the bottom landing plate, climb the
 * incline, flatten at the top landing, then recycle hidden under the
 * truss (visible=false) instead of sinking through the floor.
 */
export interface EscalatorStepPose { y: number; z: number; visible: boolean }
export const ESCALATOR_STEP_FLAT = 0.85;
export const ESCALATOR_STEP_INCLINE = Math.hypot(10, ESCALATOR_RISE_Y);
export const ESCALATOR_STEP_VISIBLE_LEN =
  ESCALATOR_STEP_FLAT * 2 + ESCALATOR_STEP_INCLINE;
export const ESCALATOR_STEP_LOOP_LEN = ESCALATOR_STEP_VISIBLE_LEN + 1.7;

export function escalatorStepPose(distance: number): EscalatorStepPose {
  const d =
    ((distance % ESCALATOR_STEP_LOOP_LEN) + ESCALATOR_STEP_LOOP_LEN) %
    ESCALATOR_STEP_LOOP_LEN;
  if (d < ESCALATOR_STEP_FLAT) {
    // Bottom flat: slides out from under the landing plate.
    return { y: 0, z: 12.85 - d, visible: true };
  }
  if (d < ESCALATOR_STEP_FLAT + ESCALATOR_STEP_INCLINE) {
    const t = (d - ESCALATOR_STEP_FLAT) / ESCALATOR_STEP_INCLINE;
    return { y: t * ESCALATOR_RISE_Y, z: 12 - t * 10, visible: true };
  }
  if (d < ESCALATOR_STEP_VISIBLE_LEN) {
    const flat = d - ESCALATOR_STEP_FLAT - ESCALATOR_STEP_INCLINE;
    return { y: ESCALATOR_RISE_Y, z: 2 - flat, visible: true };
  }
  // Hidden return under the truss/landing plates.
  return { y: -0.6, z: 1.15, visible: false };
}

/**
 * Multi-floor waypoint navigation graph supporting directed escalators,
 * bidirectional stairs, authorization-gated doors, and fast A* routing.
 */
export class NavGraph {
  private readonly nodes = new Map<string, NavNode>();
  private readonly adjacency = new Map<string, NavEdge[]>();

  addNode(node: NavNode): void {
    this.nodes.set(node.id, { ...node, position: node.position.clone() });
    if (!this.adjacency.has(node.id)) this.adjacency.set(node.id, []);
  }

  addEdge(edge: NavEdge): void {
    if (!this.nodes.has(edge.from) || !this.nodes.has(edge.to)) {
      throw new Error(`NavGraph.addEdge: missing node (${edge.from} -> ${edge.to})`);
    }
    this.adjacency.get(edge.from)!.push(edge);
    if (!edge.directed) {
      this.adjacency.get(edge.to)!.push({
        from: edge.to,
        to: edge.from,
        kind: edge.kind,
        directed: true,
        requiresAuth: edge.requiresAuth,
        costMultiplier: edge.costMultiplier,
      });
    }
  }

  getNode(id: string): NavNode | undefined {
    return this.nodes.get(id);
  }

  getNodes(): readonly NavNode[] {
    return Array.from(this.nodes.values());
  }

  getEdgesFrom(id: string): readonly NavEdge[] {
    return this.adjacency.get(id) ?? [];
  }

  getRoamNodes(floors: readonly SurfaceFloorTag[]): NavNode[] {
    return this.getNodes().filter(
      (node) =>
        node.roam === true &&
        node.kind === 'floor' &&
        !node.staffOnly &&
        floors.includes(node.floor),
    );
  }

  getRandomRoamNode(
    floor: SurfaceFloorTag,
    previousId?: string,
    random: () => number = Math.random,
  ): NavNode | null {
    const candidates = this.getNodes().filter(
      (node) => node.floor === floor && node.kind === 'floor' && node.id !== previousId,
    );
    if (candidates.length === 0) return null;
    return candidates[Math.min(candidates.length - 1, Math.floor(random() * candidates.length))];
  }

  clear(): void {
    this.nodes.clear();
    this.adjacency.clear();
  }

  findNearestNode(pos: THREE.Vector3, floorHint?: SurfaceFloorTag): NavNode | null {
    let best: NavNode | null = null;
    let bestScore = Infinity;
    for (const node of this.nodes.values()) {
      const dist3d = pos.distanceTo(node.position);
      const floorPenalty =
        floorHint && node.floor !== floorHint && node.floor !== 'transition' ? 12 : 0;
      const yPenalty = Math.abs(pos.y - node.position.y) * 2.5;
      const score = dist3d + floorPenalty + yPenalty;
      if (score < bestScore) {
        bestScore = score;
        best = node;
      }
    }
    return best;
  }

  findRoute(
    start: string | THREE.Vector3,
    goal: string | THREE.Vector3,
    options: NavPathOptions = {},
  ): NavRoute {
    const startNode =
      typeof start === 'string'
        ? this.nodes.get(start) ?? null
        : this.findNearestNode(start, options.startFloorHint);
    const goalNode =
      typeof goal === 'string'
        ? this.nodes.get(goal) ?? null
        : this.findNearestNode(goal, options.goalFloorHint);
    if (!startNode || !goalNode) return { nodes: [], edgeKinds: [] };
    if (startNode.id === goalNode.id) return { nodes: [startNode], edgeKinds: [] };

    const authorized = options.authorizedForControlRoom ?? false;
    const nodeAllowed = (node: NavNode): boolean => {
      if (options.excludeStaffOnly && node.staffOnly) return false;
      if (
        options.allowedFloors &&
        node.floor !== 'transition' &&
        !options.allowedFloors.includes(node.floor)
      ) {
        return false;
      }
      return true;
    };
    if (!nodeAllowed(startNode) || !nodeAllowed(goalNode)) return { nodes: [], edgeKinds: [] };

    const openSet = new Set<string>([startNode.id]);
    const cameFrom = new Map<string, { from: string; kind: NavEdgeKind }>();
    const gScore = new Map<string, number>([[startNode.id, 0]]);
    const fScore = new Map<string, number>([[startNode.id, this.heuristic(startNode, goalNode)]]);

    while (openSet.size > 0) {
      let currentId = '';
      let lowestF = Infinity;
      for (const id of openSet) {
        const f = fScore.get(id) ?? Infinity;
        if (f < lowestF) {
          lowestF = f;
          currentId = id;
        }
      }
      if (!currentId) break;
      if (currentId === goalNode.id) {
        const nodes: NavNode[] = [];
        const edgeKinds: NavEdgeKind[] = [];
        let trace: string | undefined = currentId;
        while (trace) {
          const n = this.nodes.get(trace);
          if (n) nodes.unshift(n);
          const prev = cameFrom.get(trace);
          if (prev) edgeKinds.unshift(prev.kind);
          trace = prev?.from;
        }
        return { nodes, edgeKinds };
      }
      openSet.delete(currentId);
      const currentNode = this.nodes.get(currentId)!;
      for (const edge of this.adjacency.get(currentId) ?? []) {
        if (edge.requiresAuth && !authorized) continue;
        const neighbor = this.nodes.get(edge.to);
        if (!neighbor || !nodeAllowed(neighbor)) continue;
        const baseDist = currentNode.position.distanceTo(neighbor.position);
        let stepCost = Math.max(0.1, baseDist) * (edge.costMultiplier ?? 1);
        if (options.preferEscalator && edge.kind === 'stair') stepCost *= 2.4;
        if (options.preferEscalator && edge.kind === 'escalator') stepCost *= 0.8;
        const tentativeG = (gScore.get(currentId) ?? Infinity) + stepCost;
        if (tentativeG < (gScore.get(neighbor.id) ?? Infinity)) {
          cameFrom.set(neighbor.id, { from: currentId, kind: edge.kind });
          gScore.set(neighbor.id, tentativeG);
          fScore.set(neighbor.id, tentativeG + this.heuristic(neighbor, goalNode));
          openSet.add(neighbor.id);
        }
      }
    }
    return { nodes: [], edgeKinds: [] };
  }

  findPath(
    start: string | THREE.Vector3,
    goal: string | THREE.Vector3,
    options: NavPathOptions = {},
  ): NavNode[] {
    return this.findRoute(start, goal, options).nodes;
  }

  private heuristic(a: NavNode, b: NavNode): number {
    const floorBonus = a.floor !== b.floor ? 2.0 : 0;
    return a.position.distanceTo(b.position) + floorBonus;
  }
}

let storeGraph: NavGraph | null = null;

export function getStoreNavGraph(): NavGraph {
  if (!storeGraph) storeGraph = createStoreNavGraph();
  return storeGraph;
}

/**
 * Store graph: F1 Market Hall / Warehouse mouth / Checkout (incl.
 * self-service) / entrance / parking, directed escalators with
 * approach+clear staging, wide staircase, F2 Showroom + Restaurant.
 * Deliberately NO nodes in the control room or floor-3 staff corridor.
 */
export function createStoreNavGraph(): NavGraph {
  const g = new NavGraph();
  const node = (
    id: string,
    x: number,
    y: number,
    z: number,
    floor: SurfaceFloorTag,
    kind: NavNodeKind,
    zone: string,
    roam = false,
  ): void => {
    g.addNode({ id, position: new THREE.Vector3(x, y, z), floor, kind, zone, roam });
  };
  const walk = (a: string, b: string): void => g.addEdge({ from: a, to: b, kind: 'walk' });
  const F2 = ESCALATOR_RISE_Y;

  node('f1-ctrl-exit', 9.2, 0, 3.6, 1, 'floor', 'Market Hall');
  node('f1-market-center', 17.5, 0, 4.0, 1, 'floor', 'Market Hall', true);
  node('f1-market-northwest', 16.8, 0, -12.6, 1, 'floor', 'Market Hall', true);
  node('f1-market-northeast', 29.4, 0, -12.6, 1, 'floor', 'Market Hall', true);
  node('f1-market-east', 32.4, 0, 5.2, 1, 'floor', 'Market Hall', true);
  node('f1-market-southeast', 32.4, 0, 13.1, 1, 'floor', 'Market Hall', true);
  node('f1-market-southwest', 17.8, 0, 13.1, 1, 'floor', 'Market Hall', true);
  node('f1-warehouse-mouth', 21.0, 0, -16.5, 1, 'floor', 'Warehouse', true);
  node('f1-atrium-north', 23.0, 0, 0.4, 1, 'floor', 'Market Hall');
  node('f1-atrium-south', 23.0, 0, 15.8, 1, 'floor', 'Checkout');

  node('f1-esc-up-approach', ESCALATOR_LANES.up.x, 0, ESCALATOR_LANES.up.approachZ, 1, 'escalator_approach', 'Market Hall');
  node('f1-esc-up-bottom', ESCALATOR_LANES.up.x, 0, ESCALATOR_LANES.up.boardZ, 1, 'escalator', 'Market Hall');
  node('f1-esc-down-bottom', ESCALATOR_LANES.down.x, 0, ESCALATOR_LANES.down.exitZ, 1, 'escalator', 'Market Hall');
  node('f1-esc-down-clear', ESCALATOR_LANES.down.x, 0, ESCALATOR_LANES.down.clearZ, 1, 'escalator_exit', 'Market Hall');
  node('f1-stairs-bottom', 27.9, 0, 12.6, 1, 'stair_entry', 'Market Hall');
  node('stairs-mid', 27.9, 2.9, 7.0, 'transition', 'stair_mid', 'Market Hall');

  node('f1-checkout-doorway', 21.0, 0, 14.8, 1, 'floor', 'Checkout');
  node('f1-checkout-promenade', 21.0, 0, 20.6, 1, 'floor', 'Checkout', true);
  node('f1-checkout-west', 16.8, 0, 17.8, 1, 'floor', 'Checkout');
  node('f1-self-checkout-queue', 12.2, 0, 14.9, 1, 'queue', 'Checkout');
  node('f1-self-checkout', 12.2, 0, 16.2, 1, 'queue', 'Checkout');
  node('f1-checkout-east', 29.0, 0, 16.2, 1, 'queue', 'Checkout');
  node('f1-checkout-far-east', 38.0, 0, 16.2, 1, 'floor', 'Checkout', true);
  node('f1-entrance', 21.0, 0, 23.0, 1, 'floor', 'Checkout', true);
  node('f1-parking', 18.0, 0, 28.0, 1, 'floor', 'Parking Lot', true);

  node('f2-esc-up-top', ESCALATOR_LANES.up.x, F2, ESCALATOR_LANES.up.exitZ, 2, 'escalator', 'Showroom');
  node('f2-esc-up-clear', ESCALATOR_LANES.up.x, F2, ESCALATOR_LANES.up.clearZ, 2, 'escalator_exit', 'Showroom');
  node('f2-esc-down-approach', ESCALATOR_LANES.down.x, F2, ESCALATOR_LANES.down.approachZ, 2, 'escalator_approach', 'Showroom');
  node('f2-esc-down-top', ESCALATOR_LANES.down.x, F2, ESCALATOR_LANES.down.boardZ, 2, 'escalator', 'Showroom');
  node('f2-stairs-top', 27.9, F2, 1.4, 2, 'stair_exit', 'Showroom');
  node('f2-stair-clear', 27.9, F2, 0.2, 2, 'floor', 'Showroom');
  node('f2-west-north-approach', 18.8, F2, 1.4, 2, 'floor', 'Showroom');

  node('f2-living', 16.4, F2, 8.6, 2, 'floor', 'Showroom', true);
  node('f2-bedrooms', 15.2, F2, 10.2, 2, 'floor', 'Showroom', true);
  node('f2-kitchens', 36.5, F2, 10.5, 2, 'floor', 'Showroom', true);
  node('f2-north-promenade', 32.8, F2, 1.0, 2, 'floor', 'Showroom', true);
  node('f2-northwest', 17.6, F2, 0.2, 2, 'floor', 'Showroom', true);
  node('f2-south-promenade', 32.8, F2, 15.4, 2, 'floor', 'Showroom', true);
  node('f2-southwest', 17.6, F2, 15.4, 2, 'floor', 'Showroom', true);
  node('f2-restaurant', 36.8, F2, -5.5, 2, 'floor', 'Restaurant', true);
  node('f2-restaurant-west', 33.0, F2, -0.5, 2, 'floor', 'Restaurant', true);
  node('f2-cafeteria-queue', 37.5, F2, -10.2, 2, 'queue', 'Restaurant');
  node('f2-cafeteria-seat-approach', 39.6, F2, -10.1, 2, 'chair_approach', 'Restaurant');
  node('f2-cafeteria-seat-approach-2', 41.6, F2, -1.6, 2, 'chair_approach', 'Restaurant');

  walk('f1-ctrl-exit', 'f1-market-center');
  walk('f1-market-center', 'f1-market-northwest');
  walk('f1-market-center', 'f1-market-southwest');
  walk('f1-market-northwest', 'f1-market-northeast');
  walk('f1-market-northwest', 'f1-warehouse-mouth');
  walk('f1-market-northeast', 'f1-warehouse-mouth');
  walk('f1-market-northeast', 'f1-market-east');
  walk('f1-market-east', 'f1-market-southeast');
  walk('f1-market-southeast', 'f1-market-southwest');
  walk('f1-market-northeast', 'f1-atrium-north');
  walk('f1-market-center', 'f1-atrium-north');
  walk('f1-market-southwest', 'f1-esc-up-approach');
  walk('f1-esc-up-approach', 'f1-esc-up-bottom');
  walk('f1-esc-down-bottom', 'f1-esc-down-clear');
  walk('f1-esc-down-clear', 'f1-market-southeast');
  walk('f1-esc-down-clear', 'f1-atrium-south');
  walk('f1-stairs-bottom', 'f1-market-southeast');
  walk('f1-market-southwest', 'f1-checkout-doorway');
  walk('f1-checkout-doorway', 'f1-atrium-south');
  walk('f1-atrium-south', 'f1-checkout-promenade');
  walk('f1-checkout-doorway', 'f1-checkout-west');
  walk('f1-checkout-west', 'f1-self-checkout-queue');
  walk('f1-self-checkout-queue', 'f1-self-checkout');
  walk('f1-checkout-west', 'f1-checkout-promenade');
  walk('f1-checkout-doorway', 'f1-checkout-east');
  walk('f1-checkout-east', 'f1-checkout-far-east');
  walk('f1-checkout-far-east', 'f1-checkout-promenade');
  walk('f1-checkout-promenade', 'f1-entrance');
  walk('f1-entrance', 'f1-parking');

  g.addEdge({ from: 'f1-esc-up-bottom', to: 'f2-esc-up-top', kind: 'escalator', directed: true });
  g.addEdge({ from: 'f2-esc-down-top', to: 'f1-esc-down-bottom', kind: 'escalator', directed: true });
  g.addEdge({ from: 'f1-stairs-bottom', to: 'stairs-mid', kind: 'stair', costMultiplier: 1.6 });
  g.addEdge({ from: 'stairs-mid', to: 'f2-stairs-top', kind: 'stair', costMultiplier: 1.6 });

  walk('f2-esc-up-top', 'f2-esc-up-clear');
  walk('f2-esc-up-clear', 'f2-west-north-approach');
  walk('f2-esc-up-clear', 'f2-esc-down-approach');
  walk('f2-esc-down-approach', 'f2-esc-down-top');
  walk('f2-stairs-top', 'f2-stair-clear');
  walk('f2-stair-clear', 'f2-esc-down-approach');
  walk('f2-stair-clear', 'f2-north-promenade');
  walk('f2-west-north-approach', 'f2-northwest');
  walk('f2-northwest', 'f2-living');
  walk('f2-living', 'f2-bedrooms');
  walk('f2-bedrooms', 'f2-southwest');
  walk('f2-southwest', 'f2-south-promenade');
  walk('f2-south-promenade', 'f2-kitchens');
  walk('f2-kitchens', 'f2-north-promenade');
  walk('f2-north-promenade', 'f2-restaurant-west');
  walk('f2-restaurant-west', 'f2-restaurant');
  walk('f2-restaurant', 'f2-cafeteria-queue');
  walk('f2-cafeteria-queue', 'f2-cafeteria-seat-approach');
  walk('f2-restaurant', 'f2-cafeteria-seat-approach-2');
  return g;
}
