import { describe, expect, it, vi } from 'vitest';
import { MusicSystem } from '../src/audio/MusicSystem';
import {
  getFootstepDspProfile,
  SoundEffects,
  type FootstepSurface,
} from '../src/audio/SoundEffects';

interface RecordedGainOp {
  method: 'setValueAtTime' | 'linearRampToValueAtTime' | 'exponentialRampToValueAtTime' | 'setTargetAtTime';
  value: number;
}

function createMockAudioEnv(initialState: AudioContextState = 'running') {
  const resumeSpy = vi.fn().mockImplementation(async () => {
    mockCtx.state = 'running';
  });
  const oscStarts: Array<{ type: OscillatorType; startFreq: number }> = [];
  const bufferSourceStarts: Array<{ loop: boolean; maxSample: number; filterType?: BiquadFilterType }> = [];
  const gainOps: RecordedGainOp[] = [];
  let ctxCreatedCount = 0;

  const mockCtx = {
    state: initialState as AudioContextState,
    currentTime: 1,
    sampleRate: 44100,
    destination: {},
    resume: resumeSpy,
    createOscillator: vi.fn(() => {
      const entry = { type: 'sine' as OscillatorType, startFreq: 0 };
      const osc = {
        get type() {
          return entry.type;
        },
        set type(v: OscillatorType) {
          entry.type = v;
        },
        frequency: {
          setValueAtTime: vi.fn((val: number) => {
            entry.startFreq = val;
          }),
          exponentialRampToValueAtTime: vi.fn(),
          setTargetAtTime: vi.fn(),
        },
        connect: vi.fn(),
        start: vi.fn(() => {
          oscStarts.push({ ...entry });
        }),
        stop: vi.fn(),
      };
      return osc;
    }),
    createGain: vi.fn(() => ({
      gain: {
        value: 1,
        setValueAtTime: vi.fn((value: number) => {
          gainOps.push({ method: 'setValueAtTime', value });
        }),
        linearRampToValueAtTime: vi.fn((value: number) => {
          gainOps.push({ method: 'linearRampToValueAtTime', value });
        }),
        exponentialRampToValueAtTime: vi.fn((value: number) => {
          gainOps.push({ method: 'exponentialRampToValueAtTime', value });
        }),
        setTargetAtTime: vi.fn((value: number) => {
          gainOps.push({ method: 'setTargetAtTime', value });
        }),
      },
      connect: vi.fn(),
    })),
    createBiquadFilter: vi.fn(() => {
      const filter = {
        type: 'lowpass' as BiquadFilterType,
        frequency: { value: 0, setValueAtTime: vi.fn(), setTargetAtTime: vi.fn() },
        Q: { value: 1, setValueAtTime: vi.fn() },
        connect: vi.fn(),
      };
      return filter;
    }),
    createBuffer: vi.fn((_channels: number, length: number) => {
      const data = new Float32Array(length);
      return {
        getChannelData: () => data,
      };
    }),
    createBufferSource: vi.fn(() => {
      let connectedFilter: { type: BiquadFilterType } | null = null;
      const src = {
        buffer: null as { getChannelData: (ch: number) => Float32Array } | null,
        loop: false,
        connect: vi.fn((dest: { type?: BiquadFilterType }) => {
          if (dest && typeof dest.type === 'string') {
            connectedFilter = dest as { type: BiquadFilterType };
          }
        }),
        start: vi.fn(() => {
          const data = src.buffer?.getChannelData(0);
          const maxSample = data
            ? data.reduce((m, val) => Math.max(m, Math.abs(val)), 0)
            : 0;
          bufferSourceStarts.push({
            loop: src.loop,
            maxSample,
            filterType: connectedFilter?.type,
          });
        }),
        stop: vi.fn(),
        disconnect: vi.fn(),
      };
      return src;
    }),
  };

  const AudioContextCtor = vi.fn(() => {
    ctxCreatedCount += 1;
    return mockCtx;
  });

  return {
    AudioContextCtor,
    mockCtx,
    resumeSpy,
    oscStarts,
    bufferSourceStarts,
    gainOps,
    getCtxCreatedCount: () => ctxCreatedCount,
  };
}

function withMockWindowAudio<T>(
  AudioContextCtor: unknown,
  fn: () => T,
): T {
  const prevWindow = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: unknown }).window = { AudioContext: AudioContextCtor };
  try {
    return fn();
  } finally {
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  }
}

describe('Audio & Footsteps Audit', () => {
  it('does not create a premature suspended AudioContext for inactive loops, and resumes on unlock()', () => {
    const env = createMockAudioEnv('suspended');
    withMockWindowAudio(env.AudioContextCtor, () => {
      const sfx = new SoundEffects();
      // Frame-1 inactive setters must not construct a suspended AudioContext before user gesture
      sfx.setEngine(false, 0);
      sfx.setAmbience('none');
      sfx.setAmbience('stairs');
      sfx.setSizzle(false);
      expect(env.getCtxCreatedCount()).toBe(0);

      // User gesture calls unlock() -> creates context and calls resume()
      sfx.unlock();
      expect(env.getCtxCreatedCount()).toBe(1);
      expect(env.resumeSpy).toHaveBeenCalledTimes(1);
    });
  });

  it('plays soft, quiet footsteps across tile, asphalt, and grass surfaces', () => {
    const surfaces: FootstepSurface[] = ['tile', 'asphalt', 'grass'];
    for (const surface of surfaces) {
      const env = createMockAudioEnv('running');
      withMockWindowAudio(env.AudioContextCtor, () => {
        const sfx = new SoundEffects();
        sfx.unlock();
        sfx.playFootstep(surface, false);

        expect(env.oscStarts.length).toBe(0);
        expect(env.bufferSourceStarts.length).toBe(2);
        expect(env.bufferSourceStarts[0]?.loop).toBe(false);
        expect(env.bufferSourceStarts[0]?.filterType).toBe('lowpass');
        expect(env.bufferSourceStarts[1]?.filterType).toBe('bandpass');
        expect(env.bufferSourceStarts[0]?.maxSample).toBeGreaterThan(0);

        const maxPeakGain = env.gainOps.reduce((m, op) => Math.max(m, op.value), 0);
        expect(maxPeakGain).toBeGreaterThan(0);
        expect(maxPeakGain).toBeLessThan(0.1);

        const profile = getFootstepDspProfile(surface, false);
        expect(profile.attackSec).toBeGreaterThanOrEqual(0.008);
        expect(profile.attackSec).toBeLessThanOrEqual(0.012);
        expect(profile.durationSec).toBeGreaterThanOrEqual(0.055);
        expect(profile.durationSec).toBeLessThanOrEqual(0.085);
        expect(profile.bodyCutoff).toBeGreaterThanOrEqual(350);
        expect(profile.bodyCutoff).toBeLessThanOrEqual(550);
        expect(profile.bodyQ).toBeLessThanOrEqual(0.7);
        expect(profile.brushCutoff).toBeGreaterThanOrEqual(900);
        expect(profile.brushCutoff).toBeLessThanOrEqual(1300);
        expect(profile.brushQ).toBeLessThanOrEqual(0.8);
      });
    }
  });

  it('boosts footstep gain slightly when running and respects mute / zero volume', () => {
    const walkEnv = createMockAudioEnv('running');
    const runEnv = createMockAudioEnv('running');

    const walkPeak = withMockWindowAudio(walkEnv.AudioContextCtor, () => {
      const sfx = new SoundEffects();
      sfx.unlock();
      sfx.playFootstep('tile', false);
      return walkEnv.gainOps.reduce((m, op) => Math.max(m, op.value), 0);
    });

    const runPeak = withMockWindowAudio(runEnv.AudioContextCtor, () => {
      const sfx = new SoundEffects();
      sfx.unlock();
      sfx.playFootstep('tile', true);
      return runEnv.gainOps.reduce((m, op) => Math.max(m, op.value), 0);
    });

    expect(runPeak).toBeGreaterThan(walkPeak);

    const mutedEnv = createMockAudioEnv('running');
    withMockWindowAudio(mutedEnv.AudioContextCtor, () => {
      const sfx = new SoundEffects();
      sfx.unlock();
      sfx.setMuted(true);
      sfx.playFootstep('tile', false);
      expect(mutedEnv.oscStarts.length).toBe(0);
      expect(mutedEnv.bufferSourceStarts.length).toBe(0);
    });
  });

  it('triggers key gameplay SFX with audible non-zero gain when unlocked', () => {
    const env = createMockAudioEnv('running');
    withMockWindowAudio(env.AudioContextCtor, () => {
      const sfx = new SoundEffects();
      sfx.unlock();
      sfx.playDoorOpen();
      sfx.playKeyInsert();
      sfx.playPickup();
      sfx.playWaterWash();
      sfx.playPanSizzle();
      sfx.playGunshot();
      sfx.setEngine(true, 10);
      sfx.setSizzle(true);

      expect(env.oscStarts.length).toBeGreaterThanOrEqual(7);
      expect(env.bufferSourceStarts.length).toBeGreaterThanOrEqual(4);
      const audiblePeaks = env.gainOps.filter((op) => op.value >= 0.04);
      expect(audiblePeaks.length).toBeGreaterThanOrEqual(6);
    });
  });

  it('keeps setAmbience completely silent with zero white noise', () => {
    const env = createMockAudioEnv('running');
    withMockWindowAudio(env.AudioContextCtor, () => {
      const sfx = new SoundEffects();
      sfx.unlock();
      sfx.setAmbience('store');
      sfx.setAmbience('warehouse');

      // Every ambience loop buffer must be all zeros, and every gain target must be 0.0001
      for (const started of env.bufferSourceStarts) {
        expect(started.maxSample).toBe(0);
      }
      const targetOps = env.gainOps.filter((op) => op.method === 'setTargetAtTime');
      expect(targetOps.length).toBeGreaterThan(0);
      for (const op of targetOps) {
        expect(op.value).toBe(0.0001);
      }
    });
  });

  it('schedules audible music notes once AudioContext is running and skips while suspended', () => {
    const env = createMockAudioEnv('suspended');
    // Simulate browser autoplay block where resume() inside rAF keeps state suspended
    env.resumeSpy.mockImplementation(async () => {});
    withMockWindowAudio(env.AudioContextCtor, () => {
      const music = new MusicSystem();
      music.start();
      // While still suspended, update() must not queue stale notes
      env.mockCtx.state = 'suspended';
      music.update();
      expect(env.oscStarts.length).toBe(0);

      // Once running, update() schedules melody + bass with audible gain
      env.mockCtx.state = 'running';
      music.update();
      expect(env.oscStarts.length).toBeGreaterThanOrEqual(2);
      const maxGain = env.gainOps.reduce((m, op) => Math.max(m, op.value), 0);
      expect(maxGain).toBeGreaterThanOrEqual(0.14);
    });
  });
});
