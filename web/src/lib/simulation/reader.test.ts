import { expect, it } from 'vitest';
import {
  estimateOf,
  isBroken,
  promptToTry,
  startOf,
  testModel,
  type SimulationReader,
} from './reader';
import type { SimulationPrompt } from './setup';

const prompt = (id: string, platforms: string[], topic: string | null = null) =>
  ({
    id,
    topic: topic && { id: topic, name: topic },
    standing: Object.fromEntries(platforms.map((p) => [p, 'named'])),
  }) as unknown as SimulationPrompt;
const reader = (over: Partial<SimulationReader> = {}) =>
  ({
    own: true,
    provider: 'openai',
    keys: [],
    last: null,
    measured: null,
    toRead: null,
    ...over,
  }) as SimulationReader;
const last = { runId: 'r', unit: 'a', answers: 1, tokens: 1, usd: 1 };

it('tries one prompt first, then runs the rest without counting it twice', () => {
  const all = new Set(['a', 'b', 'c']);
  expect(startOf(null, all)).toEqual({ kind: 'all', count: 3 });
  expect(startOf(reader({ own: false }), all).kind).toBe('all');
  expect(startOf(reader(), all)).toEqual({ kind: 'try', count: 1 });
  expect(startOf(reader(), new Set(['a'])).kind).toBe('all');
  expect(startOf(reader({ last }), all)).toEqual({ kind: 'rest', count: 2 });
  expect(startOf(reader({ last }), new Set(['b', 'c'])).kind).toBe('all');
  expect(startOf(reader({ last: { ...last, unit: null } }), all).kind).toBe('all');
});

it('tries the prompt with answers from the most platforms picked', () => {
  const list = [prompt('a', ['x']), prompt('b', ['x', 'y']), prompt('c', ['z', 'q', 'w'])];
  expect(promptToTry(list, ['x', 'y'])!.id).toBe('b');
});

it('estimates from what was measured, with the topics that need personas', () => {
  const list = [prompt('a', ['x', 'y']), prompt('b', ['x', 'y'], 't'), prompt('c', ['x'])];
  const measured = { perAnswerUsd: 0.5, perResultUsd: 1, perTopicUsd: 2 };
  const toRead = { a: { x: 0, y: 0 } };
  const general = [{ key: 'k', name: 'k', description: '', topic: null }];
  expect(estimateOf(reader(), list, ['x', 'y'], general)).toBeNull();
  const of = (over: Partial<SimulationReader>, picked = list) => {
    const found = estimateOf(reader({ last, ...over }), picked, ['x', 'y'], general);
    return found && [found.from, found.to].map((n) => n.toFixed(2));
  };
  // b on two platforms, c on one, and t's personas; a is read.
  expect(of({ measured, toRead })).toEqual(['4.00', '6.00']);
  // One new answer to a, and c read too.
  expect(of({ measured, toRead: { a: { x: 1, y: 0 }, c: { x: 0 } } })).toEqual(['3.60', '5.40']);
  // Everything read: nothing, even where no run says what an answer costs.
  expect(of({ measured: null, toRead }, [list[0]])).toEqual(['0.00', '0.00']);
  expect(of({ measured: null, toRead })).toBeNull();
  expect(of({ measured, toRead }, [prompt('d', [])])).toBeNull();
  // A manager sees no amounts.
  expect(of({ measured: null, toRead: null })).toBeNull();
});

it('knows a key it can’t run on', () => {
  const key = { provider: 'openai' as const, last4: '1', chat: false, checkedAt: null };
  expect(isBroken(reader())).toBe(true);
  expect(isBroken(reader({ keys: [{ ...key, failure: 'invalid' }] }))).toBe(true);
  expect(isBroken(reader({ keys: [{ ...key, failure: null }] }))).toBe(false);
  expect(isBroken(reader({ own: false }))).toBe(false);
});

it('names a model as OpenRouter does', () => {
  expect(testModel('openrouter', 'anthropic/claude-opus-5-6')).toBe('anthropic/claude-opus-5.6');
  expect(testModel('openrouter', 'openai/gpt-6.1-sol')).toBe('openai/gpt-6.1-sol');
  expect(testModel('openai', 'openai/gpt-6.1-sol')).toBeUndefined();
});
