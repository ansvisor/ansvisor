// @vitest-environment node
import { createTranslator } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import {
  readAllParts,
  simulationReport,
  simulationWorkbook,
  type DownloadRow,
  type DownloadSource,
} from './download';
import type { FileWords } from './prompt-table';
import type { ResultRow, ResultStage } from './results';
import type { SimulationText } from './words';

const t = createTranslator({ locale: 'en', messages, namespace: 'simulation' }) as SimulationText;
const words: FileWords = {
  t,
  percent: (n) => `${Math.round(n)}%`,
  number: String,
  country: (region) => (region === 'US' ? 'United States' : region),
  demand: (level) => level,
  source: (source) => source,
};
const outcomes = { own: 20, rival: 60, asked: 0, kept_looking: 0, nobody: 20 };

const pair = (
  id: string,
  {
    stage = 'bofu' as ResultStage,
    share = 20,
    text = `Question ${id}`,
    tries = 0,
    region = 'US',
  } = {},
): [ResultRow, DownloadRow] => {
  const common = { id, text, platform: 'chatgpt-web', stage, share, low: 10, high: 30.04 };
  return [
    {
      ...common,
      promptKey: `${id}@${region}`,
      promptId: id,
      region,
      topic: { id: 't1', name: 'Shoes' },
      regions: [region],
      tags: ['winter'],
      rival: { name: 'Rival Inc', share: 60 },
      reason: null,
      otherMoney: null,
      page: {
        pages: [],
        answers: 7,
        named: 0,
        tell: null,
        said: [],
        unmet: [],
        unsaid: [],
        best: share,
      },
    },
    {
      ...common,
      customers: 2,
      outcomes,
      answers: 7,
      needs: [
        { id: 'n1', label: 'Waterproof', kind: null, currency: null, period: null },
        { id: 'n2', label: 'Price', kind: 'price', currency: 'EUR', period: null },
      ],
      brands: [
        { id: 'b1', name: 'Our Shop', own: true, share, facts: null },
        {
          id: 'c1',
          name: 'Rival Inc',
          own: false,
          share: 60,
          facts: {
            answers: 6,
            tell: 'best',
            place: 1,
            price: 90,
            otherMoney: false,
            link: true,
            needs: { n1: true, n2: null },
          },
        },
      ],
      why: {
        missed: 4,
        reasons: [
          { key: 'unsaid', needId: 'n1', count: 3 },
          { key: 'absent', count: 1 },
        ],
      },
      personas: [{ name: 'Careful Carla', description: 'Compares everything', share: 100 }],
      decisions: [
        { persona: 0, outcome: 'own', brands: ['b1'], reason: null },
        { persona: 0, outcome: 'rival', brands: ['c1'], reason: { key: 'unsaid', needId: 'n1' } },
      ],
      tries: Array.from({ length: tries }, (_, i) => ({
        id: `t${i}`,
        on: ['recommend', 'need:n1'],
        price: 80,
        after: { share: 55, low: 45, high: 62, outcomes },
      })),
    },
  ];
};
const source = (...pairs: [ResultRow, DownloadRow][]): DownloadSource => ({
  brand: 'Our Shop',
  run: { id: 'r1', fromDay: '2026-12-24', toDay: '2026-12-30', finishedAt: 'x', customers: 2 },
  rows: pairs.map((p) => p[0]),
  details: pairs.map((p) => p[1]).reverse(),
  stages: [
    {
      stage: 'bofu',
      region: 'US',
      agents: 100,
      prompts: 2,
      platforms: 1,
      decisions: 200,
      own: 50,
      ownAgents: 38,
      rival: { name: 'Rival Inc', times: 120 },
      rivals: [{ name: 'Rival Inc', times: 120 }],
      others: 0,
      nobody: 30,
      missed: 150,
      reasons: [],
    },
  ],
  personas: [
    {
      id: 'p1',
      name: 'Careful Carla',
      stage: 'bofu',
      region: 'US',
      platforms: { 'chatgpt-web': 25 },
      reason: { key: 'unsaid', needId: 'n1', need: 'Waterproof' },
    },
  ],
  bases: { a: { asked: true, source: 'gsc', demand: { level: 'low', bars: 1 } } },
});

const cells = (from: DownloadSource): Record<string, unknown[][]> =>
  Object.fromEntries(
    simulationWorkbook(from, words).map((s) => [
      s.sheet,
      (s.data as unknown[][]).map((row) =>
        row.map((c) => (c && typeof c === 'object' ? (c as { value: unknown }).value : c)),
      ),
    ]),
  );

it('reads every part, one after the other', async () => {
  const [a, b] = [pair('a')[1], pair('b')[1]];
  const read = vi.fn(async (from: number) =>
    from ? { rows: [b], next: null } : { rows: [a], next: 25 },
  );
  expect(await readAllParts(read)).toEqual([a, b]);
  expect(read.mock.calls).toEqual([[0], [25]]);
});

describe('the workbook', () => {
  it('has a sheet for each thing to look up, every heading over a column', () => {
    const all = cells(source(pair('a', { tries: 1 })));
    expect(Object.keys(all)).toEqual([
      'About',
      'Results',
      'Brands',
      'Reasons',
      'Agents',
      'Decisions',
      'Saved tries',
    ]);
    for (const [name, [head, ...rows]] of Object.entries(all).slice(1))
      for (const row of rows) expect(row, name).toHaveLength(head.length);
    expect(all.About.flat()).toContain('This is a simulation, not a sales forecast.');
    expect(all.Results[1].slice(0, 18)).toEqual([
      'Shoes',
      'Question a',
      'United States',
      'Choose (BOFU)',
      'ChatGPT',
      'winter',
      'low',
      'gsc',
      'Has a basis',
      null,
      null,
      20,
      'chose you',
      10,
      30,
      'Rival Inc',
      60,
      "Waterproof: the answer doesn't say it about you",
    ]);
    expect(all.Brands[2].slice(4)).toEqual([
      'Rival Inc',
      60,
      6,
      'The best choice',
      1,
      90,
      'EUR',
      'Waterproof',
      '',
      '',
    ]);
    expect(all.Decisions.slice(1).map((r) => r.slice(4))).toEqual([
      [1, 'Careful Carla', 'Chose you', 'Our Shop', null],
      [
        2,
        'Careful Carla',
        'Chose a competitor',
        'Rival Inc',
        "Waterproof: the answer doesn't say it about you",
      ],
    ]);
    expect(all['Saved tries'][1].slice(4)).toEqual([
      'The AI recommends you; The answers say this of you: Waterproof',
      80,
      20,
      55,
      45,
      62,
    ]);
  });

  it('lists the same customers once, and leaves out a sheet with nothing in it', () => {
    const all = cells(source(pair('a'), pair('b')));
    expect(all.Agents).toHaveLength(2);
    expect(all).not.toHaveProperty('Saved tries');
  });

  it("says no purchase of a stage that has none, and copes with older rules' runs", () => {
    const [row, detail] = pair('a', { stage: 'tofu' });
    const all = cells(source([row, { ...detail, why: null }]));
    expect(all.Results[1].slice(17, 23)).toEqual([null, null, null, null, null, null]);
    expect(all.Decisions[1][6]).toBeNull();
    expect(cells(source([row, { ...detail, why: null, decisions: null }]))).not.toHaveProperty(
      'Decisions',
    );
  });
});

it('has no country column where there is one country alone', () => {
  const [row, detail] = pair('a');
  const all = cells(source([{ ...row, regions: [] }, detail]));
  for (const [name, [head]] of Object.entries(all).slice(1))
    expect(head, name).not.toContain('Country');
});

it('gives each country a part of its own in the report, never one average', () => {
  const both = source(pair('a', { share: 40 }), pair('b', { share: 10, region: 'DE' }));
  const { sections } = simulationReport(both, words, { days: '', detailed: false });
  expect(sections.map((s) => s.heading)).toEqual([
    'DE · Choose (BOFU)',
    'United States · Choose (BOFU)',
  ]);
  expect(sections.map((s) => s.brands.find((b) => b.own)?.value)).toEqual(['10%', '40%']);
  expect(sections.map((s) => s.headline)).toEqual([
    expect.anything(),
    'You were chosen in 50 of 200 decisions.',
  ]);
});

describe('the report', () => {
  const report = (from: DownloadSource, detailed = false) =>
    simulationReport(from, words, { days: 'Answers of a – b.', detailed });
  const three = source(
    pair('a', { share: 40 }),
    pair('b', { share: 10, tries: 1 }),
    pair('c', { stage: 'tofu' }),
  );

  it('says first what was simulated', () => {
    expect(report(three).scope).toEqual([
      { label: 'Prompts', value: '3' },
      { label: 'Countries', value: 'United States (3)' },
      { label: 'Topics', value: 'Shoes (3)' },
      { label: 'Stages', value: 'Choose (BOFU) (2), Learn (TOFU) (1)' },
      { label: 'AI platforms', value: 'ChatGPT' },
      { label: 'Agents', value: '2 agents, 1 persona' },
    ]);
  });

  it('opens a stage with counts, its weakest prompt first', () => {
    const { sections, tries, all, how } = report(three);
    expect(sections.map((s) => s.heading)).toEqual(['Choose (BOFU)', 'Learn (TOFU)']);
    const [choose] = sections;
    expect(choose.headline).toBe('You were chosen in 50 of 200 decisions.');
    expect(choose.detail).toBe(
      '100 agents read 2 prompts on 1 AI platform. Those decisions came from 38 different agents. Strongest competitor: Rival Inc, 120 times.',
    );
    expect(choose.brandsNote).toContain('2 results');
    expect(choose.brands.map((b) => [b.label, b.value, b.own])).toEqual([
      ['Rival Inc', '60%', false],
      ['Our Shop', '25%', true],
    ]);
    expect(choose.reasons.map((r) => [r.value, r.length])).toEqual([
      // On the brands' scale: of all, not of the most common one.
      ['75%', 75],
      ['25%', 25],
    ]);
    const [weakest] = choose.tables;
    expect(weakest.heading).toBe('Your prompts, weakest first');
    expect(weakest.groups[0].lines).toEqual([
      {
        text: 'Question b',
        scope: 'Shoes · United States · Tag: winter',
        cells: [{ value: '10%', share: 10 }],
        last: 'Rival Inc, 60% on ChatGPT',
      },
      {
        text: 'Question a',
        scope: 'Shoes · United States · Has a basis · Demand: low · Tag: winter',
        cells: [{ value: '40%', share: 40 }],
        last: 'Rival Inc, 60% on ChatGPT',
      },
    ]);
    expect([all, how]).toEqual([null, null]);
    expect(tries).toEqual([
      {
        question: 'Question b · United States · ChatGPT',
        changes: 'The AI recommends you · The answers say this of you: Waterproof · Price: 80 EUR',
        result: '10% → 55%',
        verdict: 'The difference is clear.',
      },
    ]);
  });

  it('has topics, personas and every prompt by stage when it is the detailed one', () => {
    const { sections, all, how } = report(three, true);
    expect(sections[0].tables.map((table) => table.heading)).toEqual(['Topics', 'Personas']);
    expect(sections[0].tables[0].groups[0].lines[0].cells).toEqual([{ value: '25%', share: 25 }]);
    expect(sections[0].tables[1].groups[0].lines[0].last).toContain('Waterproof');
    // No persona was read at that stage.
    expect(sections[1].tables.map((table) => table.heading)).toEqual(['Topics']);
    expect(all!.groups.map((g) => [g.band, g.lines.map((l) => l.text)])).toEqual([
      ['Choose (BOFU) · chose you', ['Question a', 'Question b']],
      ['Learn (TOFU) · remember you', ['Question c']],
    ]);
    expect(all!.groups[0].lines[0].last).toBe("Your page wasn't used");
    expect(how).toContain('fixed rules');
  });
});

it('names a price in other money, and never as one left unsaid', () => {
  const [row, detail] = pair('a');
  const [own, rival] = detail.brands;
  const other = {
    ...detail,
    brands: [own, { ...rival, facts: { ...rival.facts!, price: null, otherMoney: true } }],
  };
  const from = source([{ ...row, otherMoney: 'EUR' }, other]);
  const line = Object.values(cells(from))
    .flat()
    .find((c) => c.includes('Other or unclear currency'))!;
  expect(line).not.toContain('Price');
  expect(line).not.toContain('EUR');
  const note = expect.stringContaining("We don't convert or guess");
  expect(simulationReport(from, words, { days: '' }).notes).toContainEqual(note);
  expect(simulationReport(source(pair('a')), words, { days: '' }).notes).not.toContainEqual(note);
});

it('writes an average price to the cent', () => {
  const [row, detail] = pair('a');
  const [own, rival] = detail.brands;
  const brands = [own, { ...rival, facts: { ...rival.facts!, price: 64 / 3 } }];
  const written = Object.values(cells(source([row, { ...detail, brands }]))).flat(2);
  expect(written).toContain(21.33);
});
