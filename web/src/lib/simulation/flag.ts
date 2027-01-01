/**
 * Customer simulation behind SIMULATION_ENABLED, while it is built: off unless
 * exactly "true", for everyone on the install or for no one. Production leaves
 * it unset until the owner launches it (2026-12-30: only once it is whole).
 *
 * Read on the server each time it is asked, as ADS_ENABLED is
 * (lib/ads/flag.ts); in the browser it is always off. The API server reads the
 * same variable (server/src/lib/simulation/flag.js): set both alike.
 */
export function simulationEnabled(): boolean {
  return process.env.SIMULATION_ENABLED === 'true';
}

/**
 * Its AI agents side, behind a switch of its own on top of that one, so that
 * the customers can go out first: off unless both are exactly "true". The API
 * server reads both too.
 */
export function simulationAgentsEnabled(): boolean {
  return simulationEnabled() && process.env.SIMULATION_AGENTS_ENABLED === 'true';
}
