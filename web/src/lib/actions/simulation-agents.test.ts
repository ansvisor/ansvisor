// @vitest-environment node
import { beforeEach, expect, it, vi } from 'vitest';

const [call, basis] = vi.hoisted(() => [vi.fn(), vi.fn()]);
vi.mock('@/lib/simulation/call-api', () => ({ callSimulationApi: call }));
vi.mock('@/lib/actions/simulation', () => ({ getSimulationBasis: basis }));
vi.mock('@/lib/subscription-guard', () => ({ assertWritable: vi.fn() }));
const { getAgentResults, getAgentSetup } = await import('./simulation-agents');

const gsc = { asked: true, source: 'gsc', demand: 'unmeasured' };
beforeEach(() => {
  vi.resetAllMocks();
  basis.mockResolvedValue({ p1: gsc });
});

it('adds what each prompt is based on to the set-up', async () => {
  call.mockResolvedValue({ ok: true, data: { limit: 20, prompts: [{ id: 'p1' }, { id: 'p2' }] } });
  expect(await getAgentSetup('b1')).toEqual({
    ok: true,
    setup: {
      limit: 20,
      prompts: [
        { id: 'p1', basis: gsc },
        { id: 'p2', basis: undefined },
      ],
    },
  });
  call.mockResolvedValue({ ok: false, failure: 'not_open' });
  expect(await getAgentSetup('b1')).toEqual({ ok: false, failure: 'not_open' });
  expect(basis).toHaveBeenCalledExactlyOnceWith('b1', ['p1', 'p2']);
});

it('adds it to the results, and reads nothing before the first', async () => {
  const tasks = [{ promptId: 'p1' }, { promptId: null }];
  call.mockResolvedValue({ ok: true, data: { results: { tasks } } });
  expect(await getAgentResults('b1')).toEqual({ tasks, bases: { p1: gsc } });
  expect(basis).toHaveBeenCalledExactlyOnceWith('b1', ['p1', null]);
  call.mockResolvedValue({ ok: true, data: { results: null } });
  expect(await getAgentResults('b1')).toBeNull();
  expect(basis).toHaveBeenCalledOnce();
});
