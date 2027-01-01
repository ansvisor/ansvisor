import { beforeEach, expect, it, vi } from 'vitest';
import { memoryDb } from './memory-db.test-util.js';

vi.mock('../../config/supabase.js', () => ({ default: {} }));
vi.mock('../logger.js', () => {
  const logger = { warn: vi.fn(), error: vi.fn(), info: vi.fn() };
  return { logger, default: logger };
});
const { resumeSimulations } = await import('./resume.js');

const NOW = Date.parse('2027-01-01T12:00:00Z');
const run = (id, minutes, over = {}) => ({
  id,
  brand_id: id,
  status: 'running',
  attempt: 0,
  in_line: true,
  beat_at: new Date(NOW - minutes * 60_000).toISOString(),
  ...over,
});
let db;
let deps;
beforeEach(() => {
  db = memoryDb({
    simulation_runs: [
      run('alive', 1),
      run('silent', 4),
      run('waited', 5, { status: 'waiting' }),
      run('over', 11),
      run('done', 4, { status: 'done' }),
      run('often', 4, { attempt: 5 }),
    ],
    simulation_agent_runs: [run('agents', 4)],
  });
  deps = {
    db,
    now: NOW,
    people: () => true,
    agents: () => true,
    runPeople: vi.fn(async () => {}),
    runTasks: vi.fn(async () => {}),
  };
});

it('takes up the runs of a stopped server once, and no other', async () => {
  expect(await resumeSimulations(deps)).toBe(3);
  expect(deps.runPeople.mock.calls.map(([r]) => [r.id, r.attempt])).toEqual([
    ['silent', 1],
    ['waited', 1],
  ]);
  expect(deps.runTasks.mock.calls.map(([r]) => r.id)).toEqual(['agents']);
  // The next server finds them alive.
  expect(await resumeSimulations(deps)).toBe(0);
});

it('leaves a side that is off alone', async () => {
  expect(await resumeSimulations({ ...deps, agents: () => false })).toBe(2);
  expect(deps.runTasks).not.toHaveBeenCalled();
});
