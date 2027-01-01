// @vitest-environment node
import { beforeEach, expect, it, vi } from 'vitest';

const [origins, demand] = vi.hoisted(() => [vi.fn(), vi.fn()]);
vi.mock('@/lib/prompt-origin-read', () => ({ readBrandPromptOrigins: origins }));
vi.mock('@/lib/action-center/prompt-demand', () => ({ readPromptDemandDetails: demand }));
const { readPromptBasis } = await import('./read-basis');

const read = (ids: (string | null)[]) => readPromptBasis({} as never, 'b1', ids);
beforeEach(() => {
  vi.resetAllMocks();
  demand.mockResolvedValue(new Map());
});

it('leaves out a prompt that isn’t the brand’s', async () => {
  origins.mockResolvedValue({ a: { source: 'gsc' } });
  expect(await read(['a', 'a', 'other', null])).toEqual({
    a: { asked: true, source: 'gsc', demand: 'unmeasured' },
  });
  expect(demand).toHaveBeenCalledWith({}, 'b1', ['a', 'other']);
});

it('says the source isn’t recorded where sources can’t be read', async () => {
  origins.mockResolvedValue(null);
  expect((await read(['a'])).a.source).toBe('unknown');
  expect(await read([null])).toEqual({});
  expect(origins).toHaveBeenCalledTimes(1);
});
