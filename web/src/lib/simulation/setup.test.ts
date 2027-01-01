import { describe, expect, it } from 'vitest';
import { promptBasis } from './basis';
import {
  NO_FILTERS,
  byPrompt,
  canPick,
  defaultPlatforms,
  byDone,
  fillWith,
  filterPrompts,
  firstPick,
  emptyGroup,
  pickFrom,
  readablePlatforms,
  readersOf,
  sourcePrompts,
  standingLine,
  type SimulationPrompt,
} from './setup';

const ALL = ['chatgpt-web', 'gemini-web'];
const prompt = (id: string, over: Partial<SimulationPrompt> = {}): SimulationPrompt => ({
  id,
  promptId: id,
  region: '',
  main: true,
  text: `Question ${id}`,
  topic: null,
  stage: 'choose',
  tags: [],
  standing: { 'chatgpt-web': 'named', 'gemini-web': 'named' },
  done: null,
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

  it('puts prompts with a basis first in every list, and still fills up with guesses', () => {
    const topic = { id: 't1', name: 'Boots' };
    const basis = promptBasis('gsc', undefined);
    const guess = promptBasis('agents', undefined);
    const prompts = [
      prompt('guess', { topic, standing: missed, basis: guess }),
      prompt('asked', { topic, stage: 'compare', basis }),
      prompt('silent', { topic, standing: {}, basis }),
    ];
    expect(ids(sourcePrompts('suggested', prompts, ALL))).toEqual(['asked', 'guess']);
    expect(ids(sourcePrompts('topic', prompts, ALL, ['t1']))).toEqual(['asked', 'guess', 'silent']);
    const by = (one: 'asked' | 'guess') =>
      ids(filterPrompts([...prompts, prompt('unread')], { ...NO_FILTERS, basis: one }, ALL));
    expect(by('asked')).toEqual(['asked', 'silent']);
    expect(by('guess')).toEqual(['guess']);
  });
});

describe('prompts with a result', () => {
  const prompts = [prompt('old', { done: '2026-12-20' }), prompt('new'), prompt('newer')];
  const setup = (over = {}) => ({
    limit: 2,
    platforms: ALL,
    prompts,
    chosen: null,
    personas: [],
    ...over,
  });
  const chosen = { platforms: ALL, customers: 100, prompts: ['old', 'new'], personasOff: [] };

  it('are never ticked by themselves', () => {
    expect(pickFrom(prompts, ALL, 5)).toEqual(['new', 'newer']);
    expect(firstPick(setup(), ALL, false)).toEqual(['new', 'newer']);
    expect(firstPick(setup({ chosen }), ALL, false)).toEqual(['new']);
    // After a run that failed, the same ones are tried again.
    expect(firstPick(setup({ chosen }), ALL, true)).toEqual(['old', 'new']);
  });

  it('come last when all are picked', () => {
    expect([...fillWith(new Set(), prompts, ALL, 2)]).toEqual(['new', 'newer']);
    expect(fillWith(new Set(['old']), prompts, ALL, 5).size).toBe(3);
  });

  it('are never ticked without an answer to read, not even again after a run', () => {
    const silent = prompt('silent', { standing: {} });
    const elsewhere = prompt('elsewhere', { standing: { 'grok-web': 'named' } });
    const all = [...prompts, silent, elsewhere];
    const before = { ...chosen, prompts: ids(all) };
    const open = (again: boolean) => firstPick(setup({ prompts: all, chosen: before }), ALL, again);
    expect(open(false)).toEqual(['new', 'newer']);
    expect(open(true)).toEqual(['old', 'new', 'newer']);
    expect([...fillWith(new Set(), all, ALL, 50)]).toEqual(['new', 'newer', 'old']);
    expect([silent, elsewhere].map(canPick)).toEqual([false, true]);
    expect(readablePlatforms(['chatgpt-web', 'google-aio', 'grok-web'], all)).toEqual([
      'chatgpt-web',
      'grok-web',
    ]);
  });

  it('can be listed alone', () => {
    expect(ids(byDone(prompts, 'done'))).toEqual(['old']);
    expect(byDone(prompts, 'notDone')).toHaveLength(2);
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
    region: 'DE',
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

describe('a prompt in several countries', () => {
  const at = (region: string, main: boolean, over: Partial<SimulationPrompt> = {}) =>
    prompt(`a@${region}`, { promptId: 'a', text: 'Boots', region, main, ...over });
  const de = at('DE', false, { standing: missed });
  const tr = at('TR', true);
  const other = prompt('b@FR', { promptId: 'b', region: 'FR' });
  const all = [de, tr, other];

  it('is ticked in its main one alone, and a ready list holds the others to tick', () => {
    const listed = sourcePrompts('suggested', all, ALL);
    expect(ids(listed)).toEqual(['a@DE', 'a@TR', 'b@FR']);
    expect(pickFrom(listed, ALL, 50)).toEqual(['a@TR', 'b@FR']);
    expect(pickFrom(sourcePrompts('missed', all, ALL), ALL, 50)).toEqual([]);
  });

  it('counts once in a ready list, however many it has', () => {
    const many = Array.from({ length: 12 }, (_, i) => [
      prompt(`p${i}@TR`, { promptId: `p${i}`, region: 'TR' }),
      prompt(`p${i}@DE`, { promptId: `p${i}`, region: 'DE', main: false }),
    ]).flat();
    expect(sourcePrompts('suggested', many, ALL)).toHaveLength(20);
  });

  it('is picked once by “all”: the country the list is narrowed to, else the main one', () => {
    expect([...fillWith(new Set(), all, ALL, 50)]).toEqual(['a@TR', 'b@FR']);
    const germany = filterPrompts(all, { ...NO_FILTERS, region: 'DE' }, ALL);
    expect([...fillWith(new Set(), germany, ALL, 50)]).toEqual(['a@DE']);
  });

  it('is one line of the list, the main country first', () => {
    expect(byPrompt(all).map(ids)).toEqual([['a@TR', 'a@DE'], ['b@FR']]);
  });
});
