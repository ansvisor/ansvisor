import { describe, expect, it } from 'vitest';
import {
  NO_FILTERS,
  defaultPlatforms,
  filterPrompts,
  emptyGroup,
  pickFrom,
  readersOf,
  sourcePrompts,
  standingLine,
  type SimulationPrompt,
} from './setup';

const ALL = ['chatgpt-web', 'gemini-web'];
const prompt = (id: string, over: Partial<SimulationPrompt> = {}): SimulationPrompt => ({
  id,
  text: `Question ${id}`,
  topic: null,
  stage: 'choose',
  regions: [],
  tags: [],
  standing: { 'chatgpt-web': 'named', 'gemini-web': 'named' },
  ...over,
});
const missed = { 'chatgpt-web': 'missed', 'gemini-web': 'missed' } as const;

const ids = (list: { id: string }[]) => list.map((p) => p.id);

describe('sourcePrompts', () => {
  it('suggests what is closest to a purchase, where the brand is missing first', () => {
    const prompts = [
      prompt('learn', { stage: 'learn' }),
      prompt('compare', { stage: 'compare', standing: missed }),
      prompt('named'),
      prompt('missed', { standing: missed }),
      prompt('unanswered', { standing: {} }),
    ];
    expect(ids(sourcePrompts('suggested', prompts, ALL))).toEqual(['missed', 'named', 'compare']);
    const many = Array.from({ length: 40 }, (_, i) => prompt(`p${i}`));
    expect(sourcePrompts('suggested', many, ALL)).toHaveLength(10);
  });

  it('lists the missed ones, whatever their stage, on the platforms picked alone', () => {
    const prompts = [
      prompt('gemini', {
        stage: 'learn',
        standing: { 'chatgpt-web': 'named', 'gemini-web': 'missed' },
      }),
      prompt('named'),
    ];
    expect(ids(sourcePrompts('missed', prompts, ALL))).toEqual(['gemini']);
    expect(sourcePrompts('missed', prompts, ['chatgpt-web'])).toEqual([]);
  });

  it('lists the topics picked, the missed first, then what is asked most', () => {
    const topic = { id: 't1', name: 'Boots' };
    const prompts = [
      prompt('unanswered', { topic, standing: {} }),
      prompt('named', { topic }),
      prompt('asked', { topic, demand: 'high' }),
      prompt('missed', { topic, standing: missed }),
      prompt('elsewhere', { topic: { id: 't2', name: 'Coats' } }),
      prompt('none'),
    ];
    const listed = sourcePrompts('topic', prompts, ALL, ['t1']);
    expect(ids(listed)).toEqual(['missed', 'asked', 'named', 'unanswered']);
    // One without answers has nothing to read: it isn't ticked.
    expect(pickFrom(listed, ALL, 50)).toEqual(['missed', 'asked', 'named']);
    expect(pickFrom(listed, ALL, 1)).toEqual(['missed']);
    expect(sourcePrompts('topic', prompts, ALL)).toEqual([]);
  });
});

it('knows who reads the prompts, and which group has nobody left', () => {
  const topic = { id: 't1', name: 'Boots' };
  const persona = (key: string, own: typeof topic | null) => ({
    key,
    name: key,
    description: '',
    topic: own,
  });
  const all = [persona('general', null), persona('boots', topic)];
  const keys = (picked: SimulationPrompt[]) => readersOf(all, picked).map((p) => p.key);
  expect(keys([])).toEqual(['general', 'boots']);
  expect(keys([prompt('a', { topic })])).toEqual(['boots']);
  // A topic without its own is read by the general ones.
  expect(keys([prompt('a', { topic: { id: 't2', name: 'Coats' } })])).toEqual(['general']);
  expect(emptyGroup(all, new Set())).toBeNull();
  expect(emptyGroup(all, new Set(['general']))).toEqual({ topic: null });
  expect(emptyGroup(all, new Set(['boots']))).toEqual({ topic });
});

it.each([
  [{}, { key: 'none' }],
  [missed, { key: 'missedAll' }],
  [
    { 'chatgpt-web': 'named', 'gemini-web': 'missed' },
    { key: 'missedSome', count: 1, total: 2 },
  ],
  [{ 'chatgpt-web': 'named', 'gemini-web': 'nobody' }, { key: 'namedSome' }],
  [{ 'chatgpt-web': 'named' }, { key: 'named' }],
  [{ 'chatgpt-web': 'nobody' }, { key: 'nobody' }],
] as const)('says how the brand stands: %o', (standing, line) => {
  expect(standingLine(prompt('p', { standing }), ALL)).toEqual(line);
});

it('starts on the three platforms people use most', () => {
  expect(defaultPlatforms(['grok-web', 'google-aio', 'gemini-web', 'chatgpt-web'])).toEqual([
    'chatgpt-web',
    'gemini-web',
    'google-aio',
  ]);
});

it('finds prompts by their words and by every filter', () => {
  const boots = prompt('a', {
    text: 'Warm Boots',
    topic: { id: 't1', name: 'Boots' },
    stage: 'compare',
    regions: ['DE'],
    demand: 'high',
    tags: ['winter'],
    standing: missed,
  });
  const found = (over: Partial<typeof NO_FILTERS>) =>
    filterPrompts([boots, prompt('b')], { ...NO_FILTERS, ...over }, ALL).map((p) => p.id);
  expect(found({})).toEqual(['a', 'b']);
  for (const over of [
    { search: ' boots ' },
    { topic: 't1' },
    { stage: 'compare' },
    { region: 'DE' },
    { demand: 'high' },
    { tag: 'winter' },
    { opportunity: 'missed' as const },
  ])
    expect(found(over), JSON.stringify(over)).toEqual(['a']);
});
