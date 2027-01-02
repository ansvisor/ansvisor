// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

/** Who looks at the example, and that nothing else is read for them. */
const closed = vi.hoisted(() => vi.fn());
vi.mock('@/lib/simulation/read-access', () => ({
  simulationClosed: closed,
  simulationOpen: async () => false,
}));
vi.mock('next-intl/server', () => ({ getTranslations: async () => (key: string) => key }));
const client = vi.hoisted(() => vi.fn());
vi.mock('@/lib/supabase/server', () => ({ createClient: client }));
vi.mock('@/config/api', () => ({ API_BASE_URL: 'http://api.test' }));
vi.mock('@/lib/subscription-guard', () => ({ assertWritable: vi.fn() }));
vi.mock('@/lib/simulation/read-basis', () => ({ readPromptBasis: vi.fn() }));

const { isEarly } = await import('./read-sample');
const actions = await import('@/lib/actions/simulation');
const map = await import('@/lib/actions/simulation-journey');
const path = await import('@/lib/actions/simulation-path');

const api = vi.fn();
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('fetch', api);
  vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', 'true');
  vi.stubEnv('SIMULATION_ENABLED', '');
});
afterEach(() => vi.unstubAllEnvs());

it('is for everyone on the cloud while it is off, then for those without access', async () => {
  expect(await isEarly()).toBe(true);
  expect(closed).not.toHaveBeenCalled();
  vi.stubEnv('SIMULATION_ENABLED', 'true');
  closed.mockResolvedValueOnce('not_open').mockResolvedValueOnce(null);
  expect(await isEarly()).toBe(true);
  expect(await isEarly()).toBe(false);
  closed.mockResolvedValueOnce('ended');
  expect(await isEarly()).toBe(false);
  vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', 'false');
  expect(await isEarly()).toBe(false);
});

it('fills every screen without asking the API or the database', async () => {
  const setup = await actions.getSimulationSetup('b1');
  expect(setup).toMatchObject({ ok: true, setup: { platforms: expect.any(Array) } });
  const { rows } = await actions.getSimulationResults('b1');
  expect(rows.length).toBeGreaterThan(0);
  expect(await actions.getSimulationPrediction('b1', rows[0].id)).toMatchObject({ ok: true });
  expect(
    await actions.getSimulationWhatIf('b1', rows[0].id, { on: [], price: null }),
  ).not.toBeNull();
  expect(await actions.getSimulationRun('b1')).toBeNull();
  const [first] = await map.getJourneyPrompts('b1');
  expect(await map.getJourney('b1', first.id)).not.toBeNull();
  expect(
    await path.getAnswerPath('b1', first.promptId, {
      region: first.region,
      platforms: [],
      gone: [],
      read: [],
    }),
  ).not.toBeNull();
  expect(api).not.toHaveBeenCalled();
  expect(client).not.toHaveBeenCalled();
});
