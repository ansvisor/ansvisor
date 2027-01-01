import supabaseAdmin from '../../config/supabase.js';
import { logger } from '../logger.js';
import { AGENT_RUN_COLUMNS, runAgents } from './agents/run.js';
import { simulationAgentsEnabled, simulationEnabled } from './flag.js';
import { RUN_COLUMNS, runSimulation } from './run.js';

/**
 * Takes up the runs whose server stopped, waiting for their turn or in the
 * middle (00838). A run under way beats every minute: one silent for three is
 * another server's to go on with. After ten its hold on the allowance counts
 * no more (00823), so it is over then, and the person starts it again.
 *
 * What was read is kept, so going on pays for nothing twice, and the run's
 * hold stays the one it had: its prompts are counted once.
 */

const SILENT_MS = 3 * 60_000;
const OVER_MS = 10 * 60_000;
/** Times one run is taken up: one that brings its server down isn't tried for ever. */
const MOST_ATTEMPTS = 5;

/**
 * Takes one run, if no other server did first: the attempt is counted in the
 * same step, and a server that lost the run stops at its next save.
 */
async function claim(db, table, columns, { id, attempt }, now) {
  const { data, error } = await db
    .from(table)
    .update({ attempt: attempt + 1, in_line: false, beat_at: new Date(now).toISOString() })
    .eq('id', id)
    .eq('attempt', attempt)
    .in('status', ['waiting', 'running'])
    .lt('beat_at', new Date(now - SILENT_MS).toISOString())
    .select(columns);
  if (error) throw new Error(`simulation: run not taken up: ${error.message}`);
  return data[0] ?? null;
}

/** Runs of both sides taken up; they go on by themselves. Never rejects. */
export async function resumeSimulations({
  db = supabaseAdmin,
  now = Date.now(),
  people = simulationEnabled,
  agents = simulationAgentsEnabled,
  runPeople = runSimulation,
  runTasks = runAgents,
} = {}) {
  const sides = [
    people() && ['simulation_runs', RUN_COLUMNS, runPeople],
    agents() && ['simulation_agent_runs', AGENT_RUN_COLUMNS, runTasks],
  ].filter(Boolean);
  let taken = 0;
  for (const [table, columns, go] of sides) {
    try {
      const { data, error } = await db
        .from(table)
        .select('id, attempt')
        .in('status', ['waiting', 'running'])
        .lt('attempt', MOST_ATTEMPTS)
        .lt('beat_at', new Date(now - SILENT_MS).toISOString())
        .gt('beat_at', new Date(now - OVER_MS).toISOString());
      if (error) throw new Error(`simulation: silent runs not read: ${error.message}`);
      for (const found of data) {
        const run = await claim(db, table, columns, found, now);
        if (!run) continue;
        taken += 1;
        logger.info({ runId: run.id, attempt: run.attempt }, 'simulation: run taken up again');
        go(run, { db }).catch((err) => logger.error({ err, runId: run.id }, 'resumed run error'));
      }
    } catch (err) {
      logger.warn({ err, table }, 'simulation: silent runs not taken up');
    }
  }
  return taken;
}
