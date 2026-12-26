import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { AssetManager } from '../src/core/AssetManager';
import { CollisionManager } from '../src/world/CollisionManager';
import { WorldManager } from '../src/world/WorldManager';
import {
  BOULEVARD_EASTBOUND_Z,
  BOULEVARD_WESTBOUND_Z,
  RoadTrafficSystem,
} from '../src/world/RoadTrafficSystem';

function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('RoadTrafficSystem pile-up and deadlock stress test', () => {
  it('times out traffic blocked by a player instead of accumulating a stopped queue', () => {
    const randSpy = vi.spyOn(Math, 'random').mockImplementation(createSeededRandom(314159));
    try {
      const assets = new AssetManager();
      const collision = new CollisionManager();
      const world = new WorldManager(assets, collision, []);
      const traffic = new RoadTrafficSystem(world.palette, collision);
      const blockingPlayer = new THREE.Vector3(26, 0, BOULEVARD_EASTBOUND_Z);
      const dt = 1 / 30;
      const previous = new Map<string, { x: number; z: number }>();
      const stoppedFor = new Map<string, number>();
      let maxStoppedInLane = 0;
      let maxSingleCarStop = 0;

      for (let step = 0; step < 60 * 30; step++) {
        traffic.update(dt, blockingPlayer, 0);
        const states = traffic.getCarStates();
        const activeIds = new Set(states.map((car) => car.id));
        for (const id of previous.keys()) {
          if (!activeIds.has(id)) {
            previous.delete(id);
            stoppedFor.delete(id);
          }
        }

        let stoppedInLane = 0;
        for (const car of states) {
          if (!car.moving) {
            previous.set(car.id, { x: car.position.x, z: car.position.z });
            stoppedFor.delete(car.id);
            continue;
          }

          const prev = previous.get(car.id);
          const moved = prev
            ? Math.hypot(car.position.x - prev.x, car.position.z - prev.z)
            : 1;
          previous.set(car.id, { x: car.position.x, z: car.position.z });

          if (moved / dt < 0.25) {
            const duration = (stoppedFor.get(car.id) ?? 0) + dt;
            stoppedFor.set(car.id, duration);
            maxSingleCarStop = Math.max(maxSingleCarStop, duration);
            if (
              duration >= 0.5 &&
              car.lane === 'boulevard_eastbound' &&
              Math.abs(car.position.z - BOULEVARD_EASTBOUND_Z) < 2
            ) {
              stoppedInLane++;
            }
          } else {
            stoppedFor.set(car.id, 0);
          }
        }
        maxStoppedInLane = Math.max(maxStoppedInLane, stoppedInLane);
      }

      expect(maxSingleCarStop).toBeLessThanOrEqual(5.5);
      expect(maxStoppedInLane).toBeLessThanOrEqual(2);
      expect(traffic.getCarStates().length).toBeLessThanOrEqual(8);
    } finally {
      randSpy.mockRestore();
    }
  }, 15_000);

  it('simulates 180s across multiple seeds without lane pile-ups or frozen main-road cars', () => {
    const farPlayer = new THREE.Vector3(14, 0, 33.5);
    const dt = 1 / 30;
    const totalSeconds = 180;
    const steps = totalSeconds * 30;

    for (const seed of [1, 2, 3, 4, 5, 7, 13, 42, 99, 256, 777]) {
      const randSpy = vi.spyOn(Math, 'random').mockImplementation(createSeededRandom(seed));
      try {
        const assets = new AssetManager();
        const collision = new CollisionManager();
        const world = new WorldManager(assets, collision, []);
        const traffic = new RoadTrafficSystem(world.palette, collision);

        const prevPos = new Map<string, { x: number; z: number }>();
        const stoppedDuration = new Map<string, number>();

        let maxStoppedEast = 0;
        let maxStoppedWest = 0;
        let maxMainRoadStop = 0;
        let maxActiveCars = 0;
        let maxParkedCars = 0;
        let minSameLaneGap = Number.POSITIVE_INFINITY;
        let eastProgressTotal = 0;
        let westProgressTotal = 0;
        let firstIncident = '';

        for (let step = 0; step < steps; step++) {
          traffic.update(dt, farPlayer, 0);
          const states = traffic.getCarStates();
          maxActiveCars = Math.max(maxActiveCars, states.length);
          maxParkedCars = Math.max(
            maxParkedCars,
            states.filter((car) => car.behavior === 'parked').length,
          );
          const activeIds = new Set(states.map((s) => s.id));

          for (const id of prevPos.keys()) {
            if (!activeIds.has(id)) {
              prevPos.delete(id);
              stoppedDuration.delete(id);
            }
          }

          let stoppedEast = 0;
          let stoppedWest = 0;

          for (let i = 0; i < states.length; i++) {
            const car = states[i];
            for (let j = i + 1; j < states.length; j++) {
              const other = states[j];
              if (car.lane !== other.lane) continue;
              const laneZ =
                car.lane === 'boulevard_eastbound'
                  ? BOULEVARD_EASTBOUND_Z
                  : car.lane === 'boulevard_westbound'
                    ? BOULEVARD_WESTBOUND_Z
                    : null;
              if (
                laneZ !== null &&
                Math.abs(car.position.z - laneZ) < 1.3 &&
                Math.abs(other.position.z - laneZ) < 1.3
              ) {
                minSameLaneGap = Math.min(
                  minSameLaneGap,
                  Math.abs(car.position.x - other.position.x),
                );
              }
            }

            if (!car.moving) {
              stoppedDuration.delete(car.id);
              prevPos.set(car.id, { x: car.position.x, z: car.position.z });
              continue;
            }

            const prev = prevPos.get(car.id);
            let moved = 1.0;
            if (prev) {
              const dx = car.position.x - prev.x;
              const dz = car.position.z - prev.z;
              moved = Math.hypot(dx, dz);
              if (moved < 2.0) {
                if (Math.abs(car.position.z - BOULEVARD_EASTBOUND_Z) < 1.8 && dx > 0) {
                  eastProgressTotal += dx;
                } else if (Math.abs(car.position.z - BOULEVARD_WESTBOUND_Z) < 1.8 && dx < 0) {
                  westProgressTotal += -dx;
                }
              }
            }
            prevPos.set(car.id, { x: car.position.x, z: car.position.z });

            const speed = moved / dt;
            const onMainRoad = car.position.z >= 62.2;
            if (speed < 0.25) {
              const dur = (stoppedDuration.get(car.id) ?? 0) + dt;
              stoppedDuration.set(car.id, dur);
              if (onMainRoad && dur > maxMainRoadStop) maxMainRoadStop = dur;

              if (dur >= 0.5 && onMainRoad) {
                if (Math.abs(car.position.z - BOULEVARD_EASTBOUND_Z) < 2.0) {
                  stoppedEast++;
                } else if (Math.abs(car.position.z - BOULEVARD_WESTBOUND_Z) < 2.0) {
                  stoppedWest++;
                }
              }
            } else {
              stoppedDuration.set(car.id, 0);
            }
          }

          if (stoppedEast > maxStoppedEast) maxStoppedEast = stoppedEast;
          if (stoppedWest > maxStoppedWest) maxStoppedWest = stoppedWest;

          if (!firstIncident && (stoppedEast > 2 || stoppedWest > 2 || maxMainRoadStop > 6.0)) {
            const dump = states
              .map(
                (c) =>
                  `${c.id}(${c.behavior},${c.lane},x=${c.position.x.toFixed(1)},z=${c.position.z.toFixed(1)},stop=${(stoppedDuration.get(c.id) ?? 0).toFixed(1)}s)`,
              )
              .join(' | ');
            firstIncident = `seed=${seed} t=${(step * dt).toFixed(1)}s eastStopped=${stoppedEast} westStopped=${stoppedWest} maxStop=${maxMainRoadStop.toFixed(1)}s :: ${dump}`;
          }
        }

        expect(
          maxStoppedEast,
          `seed=${seed}: eastbound pile-up (${maxStoppedEast} stopped). ${firstIncident}`,
        ).toBeLessThanOrEqual(2);
        expect(
          maxStoppedWest,
          `seed=${seed}: westbound pile-up (${maxStoppedWest} stopped). ${firstIncident}`,
        ).toBeLessThanOrEqual(2);
        expect(
          maxMainRoadStop,
          `seed=${seed}: main-road car frozen for ${maxMainRoadStop.toFixed(1)}s. ${firstIncident}`,
        ).toBeLessThan(6.0);
        expect(maxActiveCars, `seed=${seed}: exceeded the traffic pool`).toBeLessThanOrEqual(8);
        expect(maxParkedCars, `seed=${seed}: exceeded parking capacity`).toBeLessThanOrEqual(3);
        expect(
          minSameLaneGap,
          `seed=${seed}: boulevard cars overlapped or lost spacing`,
        ).toBeGreaterThanOrEqual(4.5);
        expect(eastProgressTotal, `seed=${seed}: eastbound flow too low`).toBeGreaterThan(400);
        expect(westProgressTotal, `seed=${seed}: westbound flow too low`).toBeGreaterThan(400);
      } finally {
        randSpy.mockRestore();
      }
    }
  }, 15_000);
});
