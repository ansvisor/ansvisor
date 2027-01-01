/**
 * Customer simulation behind SIMULATION_ENABLED, while it is built: the API
 * server's side of the web's lib/simulation/flag.ts, read the same way. Off
 * unless exactly "true"; production leaves it unset until it is launched.
 *
 * @param {NodeJS.ProcessEnv} [env] the variables to read (tests); the process's by default
 * @returns {boolean}
 */
export function simulationEnabled(env = process.env) {
  return env.SIMULATION_ENABLED === 'true';
}

/**
 * Its AI agents side, behind a switch of its own on top of that one, so that
 * the customers can go out first. Off unless both are exactly "true".
 *
 * @param {NodeJS.ProcessEnv} [env] the variables to read (tests); the process's by default
 * @returns {boolean}
 */
export function simulationAgentsEnabled(env = process.env) {
  return simulationEnabled(env) && env.SIMULATION_AGENTS_ENABLED === 'true';
}
