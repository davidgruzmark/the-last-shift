import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { MUSIC_PATTERNS, MusicSystem } from '../src/audio/MusicSystem';
import {
  footstepGainForDistance,
  POLICE_SIREN_PROFILE,
  policeSirenDopplerFactor,
  policeSirenGainForDistance,
  SoundEffects,
} from '../src/audio/SoundEffects';
import { AIM_CAMERA, ThirdPersonCamera } from '../src/camera/ThirdPersonCamera';
import {
  computePoliceCameraPose,
  M0_POLICE_RENDEZVOUS,
} from '../src/missions/PolicePickupSystem';
import { CollisionManager } from '../src/world/CollisionManager';

const IDLE = {
  moveX: 0,
  moveZ: 0,
  sprint: false,
  jumpPressed: false,
  lookDeltaX: 0,
  lookDeltaY: 0,
};

/** Project a world point to NDC with the camera's current matrices. */
function project(camera: ThirdPersonCamera, point: THREE.Vector3): THREE.Vector3 {
  camera.camera.updateMatrixWorld();
  return point.clone().project(camera.camera);
}

describe('Part F polish — aim shoulder, police camera, siren, footsteps, music', () => {
  it('aim camera puts Kfir left/down of the crosshair, smoothly in and out', () => {
    const camera = new ThirdPersonCamera(16 / 9, new CollisionManager());
    const player = new THREE.Vector3(0, 0, 0);
    camera.snapBehind(0);
    // Settle hip-fire, then aim.
    for (let i = 0; i < 60; i++) camera.update(1 / 60, player, IDLE, false);
    const hipShoulder = camera.getShoulderOffset();
    expect(hipShoulder).toBeCloseTo(0, 2);

    // One frame of aim must not snap all the way (smooth in).
    camera.update(1 / 60, player, IDLE, true);
    const firstAimShoulder = camera.getShoulderOffset();
    expect(firstAimShoulder).toBeGreaterThan(0);
    expect(firstAimShoulder).toBeLessThan(AIM_CAMERA.shoulderOffset);

    for (let i = 0; i < 90; i++) camera.update(1 / 60, player, IDLE, true);
    expect(camera.getShoulderOffset()).toBeCloseTo(AIM_CAMERA.shoulderOffset, 2);

    // Kfir's head/centre project well left of and below crosshair centre,
    // so neither head nor torso blocks the crosshair.
    const head = project(camera, new THREE.Vector3(0, 1.55, 0));
    const chest = project(camera, new THREE.Vector3(0, 1.15, 0));
    expect(head.x).toBeLessThan(-0.28);
    expect(head.y).toBeLessThan(0);
    expect(chest.x).toBeLessThan(-0.28);
    expect(chest.y).toBeLessThan(head.y);

    // Aim ray is the crosshair (camera-centre) ray: it passes through the
    // pivot point right of Kfir, not through Kfir himself.
    const gaze = camera.getGazeRay();
    const toHead = new THREE.Vector3(0, 1.55, 0).sub(gaze.origin);
    const along = toHead.dot(gaze.direction);
    const closest = gaze.origin.clone().addScaledVector(gaze.direction, along);
    expect(closest.distanceTo(new THREE.Vector3(0, 1.55, 0))).toBeGreaterThan(0.45);

    // Smooth out back to hip-fire framing.
    for (let i = 0; i < 90; i++) camera.update(1 / 60, player, IDLE, false);
    expect(camera.getShoulderOffset()).toBeCloseTo(0, 2);
  });

  it('police camera frames car/officer/thieves from anchors, not Kfir', () => {
    const rendezvous = M0_POLICE_RENDEZVOUS;
    // Boarding: SE vantage on the boarding side, looking at the rendezvous
    // area even if the thieves stopped far west.
    const farThieves = new THREE.Vector3(8, 0, 58);
    const boarding = computePoliceCameraPose('boarding', rendezvous.clone(), farThieves);
    expect(boarding.position.x).toBeGreaterThan(rendezvous.x + 5);
    expect(boarding.position.z).toBeGreaterThan(rendezvous.z + 5);
    expect(boarding.position.y).toBeGreaterThan(3);
    expect(boarding.lookAt.distanceTo(new THREE.Vector3(25.4, 1.05, 48.9))).toBeLessThan(4);
    // Same pose regardless of where thieves stopped (clamped centroid):
    // a wildly different stop point cannot drag the camera off the arrest.
    const other = computePoliceCameraPose(
      'boarding',
      rendezvous.clone(),
      new THREE.Vector3(60, 0, 20),
    );
    expect(other.position.distanceTo(boarding.position)).toBeLessThan(0.01);
    expect(other.lookAt.distanceTo(boarding.lookAt)).toBeLessThan(6);

    // Arriving: camera tracks the car (east on the boulevard) with the
    // rendezvous in the look direction.
    const carFar = new THREE.Vector3(52, 0, 67);
    const arriving = computePoliceCameraPose('arriving', carFar, null);
    expect(arriving.position.distanceTo(carFar)).toBeLessThan(16);
    expect(arriving.lookAt.x).toBeLessThan(carFar.x);
    expect(arriving.lookAt.x).toBeGreaterThan(rendezvous.x);

    // Departing: fixed NW vantage, lookAt follows the car west.
    const departing = computePoliceCameraPose(
      'departing',
      new THREE.Vector3(-10, 0, 67),
      null,
    );
    expect(departing.position.z).toBeLessThan(rendezvous.z);
    expect(departing.lookAt.x).toBeCloseTo(-10, 0);

    // Mouse look offset rotates the look target, clamped.
    const glanced = computePoliceCameraPose('boarding', rendezvous.clone(), null, 0.4, 0.1);
    expect(glanced.position.distanceTo(boarding.position)).toBeLessThan(0.01);
    expect(glanced.lookAt.distanceTo(boarding.lookAt)).toBeGreaterThan(1);
    const clamped = computePoliceCameraPose('boarding', rendezvous.clone(), null, 9, 9);
    const maxGlance = computePoliceCameraPose('boarding', rendezvous.clone(), null, 0.55, 0.3);
    expect(clamped.lookAt.distanceTo(maxGlance.lookAt)).toBeLessThan(0.01);
  });

  it('siren is a soft hi-lo two-tone with distance attenuation and doppler', () => {
    const P = POLICE_SIREN_PROFILE;
    // Classic two-tone: ~650/910Hz alternating about once a second, not a
    // fast yelp; lowpassed and quieter than the old 0.045 triangle.
    expect(P.centerHz - P.depthHz).toBeGreaterThanOrEqual(600);
    expect(P.centerHz + P.depthHz).toBeLessThanOrEqual(960);
    expect(P.cycleHz).toBeLessThan(0.8);
    expect(P.lowpassHz).toBeLessThanOrEqual(1800);
    expect(P.peakGain).toBeLessThan(0.04);
    expect(P.harmonicGain).toBeLessThan(0.25);

    expect(policeSirenGainForDistance(2)).toBe(1);
    expect(policeSirenGainForDistance(20)).toBeLessThan(0.65);
    expect(policeSirenGainForDistance(60)).toBeLessThan(0.3);
    expect(policeSirenGainForDistance(60)).toBeGreaterThan(0);

    expect(policeSirenDopplerFactor(0)).toBe(1);
    expect(policeSirenDopplerFactor(10)).toBeGreaterThan(1.02);
    expect(policeSirenDopplerFactor(-10)).toBeLessThan(0.98);
    expect(policeSirenDopplerFactor(500)).toBeLessThanOrEqual(1.07);
    expect(policeSirenDopplerFactor(-500)).toBeGreaterThanOrEqual(0.93);

    // Headless-safe start/update/stop.
    const sfx = new SoundEffects();
    sfx.startPoliceSiren();
    expect(sfx.isPoliceSirenActive()).toBe(true);
    sfx.updatePoliceSiren(30, 8);
    sfx.updatePoliceSiren(Number.NaN, Number.NaN);
    sfx.stopPoliceSiren();
    expect(sfx.isPoliceSirenActive()).toBe(false);
  });

  it('NPC footsteps attenuate with distance and vanish far away', () => {
    // Capped below the player's own step even point-blank (no double steps).
    expect(footstepGainForDistance(0.5)).toBe(0.55);
    expect(footstepGainForDistance(5)).toBeLessThan(0.45);
    expect(footstepGainForDistance(10)).toBeLessThan(0.15);
    expect(footstepGainForDistance(14)).toBe(0);
    expect(footstepGainForDistance(40)).toBe(0);
  });

  it('tension music is a softer, sparser bed than mission music, respecting settings', () => {
    const tension = MUSIC_PATTERNS.tension;
    const mission = MUSIC_PATTERNS.mission;
    expect(tension.wave).not.toBe('sawtooth');
    expect(tension.tempo).toBeGreaterThan(mission.tempo);
    expect(tension.gainScale).toBeLessThanOrEqual(0.55);
    expect(tension.filterHz).toBeLessThan(mission.filterHz);
    expect(tension.melodyEvery).toBeGreaterThan(1);

    // Volume/mute settings still own the level.
    const music = new MusicSystem();
    music.setVolume(0.3);
    expect(music.getVolume()).toBeCloseTo(0.3);
    music.setMood('tension');
    expect(music.getMood()).toBe('tension');
    music.setMuted(true);
    expect(music.isMuted()).toBe(true);
    music.update(); // headless-safe
  });
});
