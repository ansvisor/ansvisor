import { expect, it } from 'vitest';
import { NO_AGENT_FILTERS, agentRoom, findPrompts, typedNumber, type AgentPrompt } from './agents';
import { promptBasis } from './basis';

it('reads a typed number', () => {
  expect(typedNumber(' ')).toBeNull();
  expect(typedNumber('12.5')).toBe(12.5);
  for (const wrong of ['0', '-3', 'ten']) expect(typedNumber(wrong)).toBeNaN();
  expect(typedNumber('1.5', { whole: true })).toBeNaN();
});

it('takes a simulation’s limit, or what is left of the month', () => {
  expect(agentRoom({ limit: 20, allowance: null })).toBe(20);
  expect(agentRoom({ limit: 20, allowance: { left: 4 } as never })).toBe(4);
  expect(agentRoom({ limit: 20, allowance: { left: 90 } as never })).toBe(20);
});

it('finds prompts by words, topic and stage together', () => {
  const prompt = (id: string, over: Partial<AgentPrompt> = {}): AgentPrompt => ({
    id,
    text: 'Best boots',
    topic: { id: 't1', name: 'Boots' },
    stage: 'choose',
    kind: 'choose',
    done: null,
    ...over,
  });
  const all = [
    prompt('a'),
    prompt('b', { text: 'Hats' }),
    prompt('c', { topic: null }),
    prompt('d', { stage: 'learn' }),
  ];
  const found = findPrompts(all, { search: ' BOOTS', topic: 't1', stage: 'choose', basis: '' });
  expect(found.map((p) => p.id)).toEqual(['a']);
  // Those with a basis come first, and can be had alone.
  const weighed = [
    prompt('guess', { basis: promptBasis('agents', undefined) }),
    prompt('unread'),
    prompt('asked', { basis: promptBasis('gsc', undefined) }),
  ];
  const ids = (basis: '' | 'asked' | 'guess') =>
    findPrompts(weighed, { ...NO_AGENT_FILTERS, basis }).map((p) => p.id);
  expect(ids('')).toEqual(['asked', 'guess', 'unread']);
  expect([ids('asked'), ids('guess')]).toEqual([['asked'], ['guess']]);
});
