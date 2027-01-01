import { afterEach, describe, expect, it, vi } from 'vitest';
import { simulationAgentsEnabled, simulationEnabled } from './flag';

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

describe('simulationAgentsEnabled', () => {
  it('is off unless both switches are exactly "true"', () => {
    for (const [all, agents, on] of [
      [undefined, 'true', false],
      ['true', undefined, false],
      ['true', '1', false],
      ['false', 'true', false],
      ['true', 'true', true],
    ] as const) {
      vi.stubEnv('SIMULATION_ENABLED', all);
      vi.stubEnv('SIMULATION_AGENTS_ENABLED', agents);
      expect(simulationAgentsEnabled()).toBe(on);
    }
  });
});
