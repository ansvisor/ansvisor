import { describe, expect, it } from 'vitest';
import { simulationEnabled } from './flag.js';

describe('simulationEnabled', () => {
  it('is off unless SIMULATION_ENABLED is exactly "true"', () => {
    for (const value of [undefined, '', 'false', '1', 'on', 'TRUE', 'true ']) {
      expect(simulationEnabled({ SIMULATION_ENABLED: value })).toBe(false);
    }
    expect(simulationEnabled({ SIMULATION_ENABLED: 'true' })).toBe(true);
  });
});
