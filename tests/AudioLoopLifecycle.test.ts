import { describe, expect, it, vi } from 'vitest';
import { MUSIC_PATTERNS, MusicSystem } from '../src/audio/MusicSystem';
import {
  footstepGainForDistance,
  getFootstepDspProfile,
  resolveFootstepSurface,
  SIZZLE_PROFILE,
  SoundEffects,
} from '../src/audio/SoundEffects';

interface GainTarget {
  value: number;
  timeConstant: number;
}

/** Minimal WebAudio mock recording every gain setTargetAtTime call. */
function createMockEnv() {
  const gainTargets: GainTarget[] = [];
  const bufferStarts: Array<{ loop: boolean }> = [];
  const mockCtx = {
    state: 'running' as AudioContextState,
    currentTime: 1,
    sampleRate: 44100,
    destination: {},
    resume: vi.fn(async () => {}),
    createOscillator: vi.fn(() => ({
      type: 'sine' as OscillatorType,
      frequency: {
        setValueAtTime: vi.fn(),
        exponentialRampToValueAtTime: vi.fn(),
        setTargetAtTime: vi.fn(),
      },
      detune: { setTargetAtTime: vi.fn() },
      connect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
    })),
    createGain: vi.fn(() => ({
      gain: {
        value: 1,
        setValueAtTime: vi.fn(),
        linearRampToValueAtTime: vi.fn(),
        exponentialRampToValueAtTime: vi.fn(),
        setTargetAtTime: vi.fn((value: number, _when: number, timeConstant: number) => {
          gainTargets.push({ value, timeConstant });
        }),
      },
      connect: vi.fn(),
    })),
    createBiquadFilter: vi.fn(() => ({
      type: 'lowpass' as BiquadFilterType,
      frequency: { value: 0, setValueAtTime: vi.fn(), setTargetAtTime: vi.fn() },
      Q: { value: 1, setValueAtTime: vi.fn() },
      connect: vi.fn(),
    })),
    createBuffer: vi.fn((_channels: number, length: number) => {
      const data = new Float32Array(length);
      return { getChannelData: () => data };
    }),
    createBufferSource: vi.fn(() => {
      const src = {
        buffer: null as { getChannelData: (ch: number) => Float32Array } | null,
        loop: false,
        connect: vi.fn(),
        start: vi.fn(() => bufferStarts.push({ loop: src.loop })),
        stop: vi.fn(),
        disconnect: vi.fn(),
      };
      return src;
    }),
  };
  return { mockCtx, gainTargets, bufferStarts, Ctor: vi.fn(() => mockCtx) };
}

function withMock<T>(env: ReturnType<typeof createMockEnv>, fn: () => T): T {
  const prev = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: unknown }).window = { AudioContext: env.Ctor };
  try {
    return fn();
  } finally {
    if (prev === undefined) delete (globalThis as { window?: unknown }).window;
    else (globalThis as { window?: unknown }).window = prev;
  }
}

describe('audio loop lifecycle', () => {
  it('unlock/volume/mute never resurrect a stopped engine or sizzle loop', () => {
    const env = createMockEnv();
    withMock(env, () => {
      const sfx = new SoundEffects();
      sfx.unlock();
      sfx.setEngine(true, 8);
      sfx.setSizzle(true);
      expect(sfx.isEngineActive()).toBe(true);
      expect(sfx.isSizzleActive()).toBe(true);
      sfx.setEngine(false, 0);
      sfx.setSizzle(false);
      expect(sfx.isEngineActive()).toBe(false);
      expect(sfx.isSizzleActive()).toBe(false);

      // The audio-unlock listeners fire unlock() on EVERY keydown/click
      // (key-repeat while walking included) and settings fire volume /
      // mute. None may raise a stopped loop again — that was the
      // hiss/hum blip layered over footsteps at irrelevant times.
      env.gainTargets.length = 0;
      sfx.unlock();
      sfx.setVolume(0.5);
      sfx.setMuted(true);
      sfx.setMuted(false);
      sfx.setVolume(0.9);
      sfx.unlock();
      expect(env.gainTargets.length).toBeGreaterThan(0);
      for (const target of env.gainTargets) {
        expect(target.value).toBeLessThanOrEqual(0.0001);
      }
    });
  });

  it('active loops still follow volume/mute, and stopAllLoops silences siren too', () => {
    const env = createMockEnv();
    withMock(env, () => {
      const sfx = new SoundEffects();
      sfx.unlock();
      sfx.setEngine(true, 8);
      sfx.startPoliceSiren();
      expect(sfx.isPoliceSirenActive()).toBe(true);

      env.gainTargets.length = 0;
      sfx.setVolume(1);
      expect(env.gainTargets.some((t) => t.value > 0.01)).toBe(true);

      sfx.stopAllLoops();
      expect(sfx.isEngineActive()).toBe(false);
      expect(sfx.isSizzleActive()).toBe(false);
      expect(sfx.isPoliceSirenActive()).toBe(false);
      expect(sfx.isAmbienceActive()).toBe(false);

      env.gainTargets.length = 0;
      sfx.unlock();
      sfx.setVolume(1);
      for (const target of env.gainTargets) {
        expect(target.value).toBeLessThanOrEqual(0.0001);
      }
    });
  });

  it('steak sizzle fades in slowly at a soft level; per-frame re-assert does not restart it', () => {
    const env = createMockEnv();
    withMock(env, () => {
      const sfx = new SoundEffects();
      sfx.unlock();
      env.gainTargets.length = 0;
      sfx.setSizzle(true);
      const fadeIn = env.gainTargets.filter((t) => t.value > 0.0001);
      expect(fadeIn.length).toBeGreaterThan(0);
      for (const target of fadeIn) {
        expect(target.value).toBeLessThanOrEqual(SIZZLE_PROFILE.peakGain);
        expect(target.timeConstant).toBeGreaterThanOrEqual(0.4);
      }
      expect(SIZZLE_PROFILE.peakGain).toBeLessThanOrEqual(0.016);
      expect(SIZZLE_PROFILE.filterHz).toBeLessThanOrEqual(2000);

      // GameEngine calls setSizzle(isActive) every frame.
      env.gainTargets.length = 0;
      for (let i = 0; i < 30; i++) sfx.setSizzle(true);
      expect(env.gainTargets.length).toBe(0);
      // Exactly one looping sizzle source, never duplicates.
      expect(env.bufferStarts.filter((b) => b.loop).length).toBe(1);
    });
  });

  it('minigame music is soft (no sharp square buzz at steak start) and ducking lowers the bed', () => {
    expect(MUSIC_PATTERNS.minigame.wave).not.toBe('square');
    expect(MUSIC_PATTERNS.minigame.gainScale).toBeLessThan(1);

    const env = createMockEnv();
    withMock(env, () => {
      const music = new MusicSystem();
      music.start();
      music.setMood('mission');
      env.gainTargets.length = 0;
      music.setDucked(true);
      const ducked = env.gainTargets.at(-1)?.value ?? 0;
      music.setDucked(false);
      const full = env.gainTargets.at(-1)?.value ?? 0;
      expect(ducked).toBeGreaterThan(0);
      expect(ducked).toBeLessThan(full * 0.5);
      music.stop();
      music.update();
    });
  });
});

describe('footstep surface + layering', () => {
  it('metal only on stair surfaces; resets to floor immediately after leaving', () => {
    const base = { zone: 'Showroom', footballActive: false };
    expect(resolveFootstepSurface({ ...base, supportingSurfaceId: 'stair-flight-1a' })).toBe('metal');
    expect(resolveFootstepSurface({ ...base, supportingSurfaceId: 'stair-landing-2' })).toBe('metal');
    expect(resolveFootstepSurface({ ...base, supportingSurfaceId: 'atrium-wide-stairs' })).toBe('metal');
    // First step off the stairs: floor surface again, no latch.
    expect(resolveFootstepSurface({ ...base, supportingSurfaceId: 'showroom-floor' })).toBe('tile');
    expect(resolveFootstepSurface({ ...base, supportingSurfaceId: null })).toBe('tile');
    expect(
      resolveFootstepSurface({ supportingSurfaceId: 'parking-asphalt', zone: 'Parking Lot', footballActive: false }),
    ).toBe('asphalt');
    expect(
      resolveFootstepSurface({ supportingSurfaceId: null, zone: 'Residential', footballActive: false }),
    ).toBe('grass');
  });

  it('metal step is one soft source, quieter than tile', () => {
    const metal = getFootstepDspProfile('metal', false);
    const tile = getFootstepDspProfile('tile', false);
    expect(metal.peak).toBeLessThan(tile.peak);
    expect(metal.cutoff).toBeLessThan(1000);

    const env = createMockEnv();
    withMock(env, () => {
      const sfx = new SoundEffects();
      sfx.unlock();
      sfx.playFootstep('metal', false);
      expect(env.bufferStarts.length).toBe(1);
      expect(env.bufferStarts[0]?.loop).toBe(false);
    });
  });

  it('intruder steps are capped below player level at any distance', () => {
    expect(footstepGainForDistance(0)).toBeLessThanOrEqual(0.55);
    expect(footstepGainForDistance(1.5)).toBeLessThanOrEqual(0.55);
    expect(footstepGainForDistance(3)).toBeLessThan(footstepGainForDistance(1.5));
    expect(footstepGainForDistance(14)).toBe(0);
  });
});
