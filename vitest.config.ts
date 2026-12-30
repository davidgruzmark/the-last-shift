import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Several tests simulate minutes of NPC/world behaviour tick by tick.
    // They legitimately take a few seconds each, and under parallel load on
    // slower CI runners they exceed Vitest's 5s default and flake with
    // "Test timed out in 5000ms" even though the simulation is correct.
    testTimeout: 30_000,
  },
});
