import { describe, expect, it } from 'vitest';
import {
  NO_FILTERS,
  defaultPlatforms,
  filterPrompts,
  readyPick,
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

describe('readyPick', () => {
  it('suggests what is closest to a purchase, where the brand is missing first', () => {
    const prompts = [
      prompt('learn', { stage: 'learn' }),
      prompt('compare', { stage: 'compare', standing: missed }),
      prompt('named'),
      prompt('missed', { standing: missed }),
      prompt('unanswered', { standing: {} }),
    ];
    expect(readyPick('suggested', prompts, ALL)).toEqual(['missed', 'named', 'compare']);
  });

  it('lists the missed ones, whatever their stage, on the platforms picked alone', () => {
    const prompts = [
      prompt('gemini', {
        stage: 'learn',
        standing: { 'chatgpt-web': 'named', 'gemini-web': 'missed' },
      }),
      prompt('named'),
    ];
    expect(readyPick('missed', prompts, ALL)).toEqual(['gemini']);
    expect(readyPick('missed', prompts, ['chatgpt-web'])).toEqual([]);
  });

  it('is short, and never over the limit', () => {
    const many = Array.from({ length: 40 }, (_, i) => prompt(`p${i}`));
    expect(readyPick('suggested', many, ALL)).toHaveLength(10);
    expect(readyPick('suggested', many, ALL, 3)).toHaveLength(3);
  });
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
    { tag: 'winter' },
    { opportunity: 'missed' as const },
  ])
    expect(found(over), JSON.stringify(over)).toEqual(['a']);
});
