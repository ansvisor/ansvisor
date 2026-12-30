import { afterEach, describe, expect, it, vi } from 'vitest';
import { simulationEnabled } from './flag';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('simulationEnabled', () => {
  it('is off unless SIMULATION_ENABLED is exactly "true"', () => {
    for (const value of [undefined, '', 'false', '1', 'on', 'TRUE', 'true ']) {
      vi.stubEnv('SIMULATION_ENABLED', value);
      expect(simulationEnabled()).toBe(false);
    }
  });

  it('is read when asked', () => {
    vi.stubEnv('SIMULATION_ENABLED', 'true');
    expect(simulationEnabled()).toBe(true);
  });
});
