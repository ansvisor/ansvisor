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
