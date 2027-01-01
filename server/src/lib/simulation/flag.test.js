import { describe, expect, it } from 'vitest';
import { simulationAgentsEnabled, simulationEnabled } from './flag.js';

describe('simulationEnabled', () => {
  it('is off unless SIMULATION_ENABLED is exactly "true"', () => {
    for (const value of [undefined, '', 'false', '1', 'on', 'TRUE', 'true ']) {
      expect(simulationEnabled({ SIMULATION_ENABLED: value })).toBe(false);
    }
    expect(simulationEnabled({ SIMULATION_ENABLED: 'true' })).toBe(true);
  });
});

describe('simulationAgentsEnabled', () => {
  it('is off unless both switches are exactly "true"', () => {
    for (const [all, agents] of [
      [undefined, 'true'],
      ['true', undefined],
      ['true', '1'],
      ['false', 'true'],
    ]) {
      const env = { SIMULATION_ENABLED: all, SIMULATION_AGENTS_ENABLED: agents };
      expect(simulationAgentsEnabled(env)).toBe(false);
    }
    const env = { SIMULATION_ENABLED: 'true', SIMULATION_AGENTS_ENABLED: 'true' };
    expect(simulationAgentsEnabled(env)).toBe(true);
  });
});
