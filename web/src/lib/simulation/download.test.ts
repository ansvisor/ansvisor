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
import type { ResultRow, ResultStage } from './results';
import type { SimulationText } from './words';

const t = createTranslator({ locale: 'en', messages, namespace: 'simulation' }) as SimulationText;
const outcomes = { own: 20, rival: 60, asked: 0, kept_looking: 0, nobody: 20 };

const pair = (
  id: string,
  { stage = 'bofu' as ResultStage, share = 20, text = `Question ${id}`, tries = 0 } = {},
): [ResultRow, DownloadRow] => {
  const common = { id, text, platform: 'chatgpt-web', stage, share, low: 10, high: 30.04 };
  return [
    {
      ...common,
      promptKey: id,
      topic: { id: 't1', name: 'Shoes' },
      regions: ['US'],
      rival: { name: 'Rival Inc', share: 60 },
      reason: null,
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
});

const cells = (from: DownloadSource): Record<string, unknown[][]> =>
  Object.fromEntries(
    simulationWorkbook(from, t).map((s) => [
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
    expect(all.Results[1].slice(0, 11)).toEqual([
      'Shoes',
      'Question a',
      'Choose (BOFU)',
      'ChatGPT',
      20,
      'chose you',
      10,
      30,
      'Rival Inc',
      60,
      "Waterproof: the answer doesn't say it about you",
    ]);
    expect(all.Brands[2].slice(3)).toEqual([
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
    expect(all.Decisions.slice(1).map((r) => r.slice(3))).toEqual([
      [1, 'Careful Carla', 'Chose you', 'Our Shop', null],
      [
        2,
        'Careful Carla',
        'Chose a competitor',
        'Rival Inc',
        "Waterproof: the answer doesn't say it about you",
      ],
    ]);
    expect(all['Saved tries'][1].slice(3)).toEqual([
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
    expect(all.Results[1].slice(10, 16)).toEqual([null, null, null, null, null, null]);
    expect(all.Decisions[1][5]).toBeNull();
    expect(cells(source([row, { ...detail, why: null, decisions: null }]))).not.toHaveProperty(
      'Decisions',
    );
  });
});

describe('the report', () => {
  const report = (from: DownloadSource) =>
    simulationReport(from, t, { percent: (n) => `${Math.round(n)}%`, days: 'Answers of a – b.' });

  it('averages a stage, with its weakest question first', () => {
    const { sections, tries } = report(
      source(
        pair('a', { share: 40 }),
        pair('b', { share: 10, tries: 1 }),
        pair('c', { stage: 'tofu' }),
      ),
    );
    expect(sections.map((s) => s.heading)).toEqual([
      'How many agents chose you?',
      'How many agents remember you?',
    ]);
    const [choose] = sections;
    expect([choose.share, choose.shareLabel]).toEqual(['25%', 'chose you']);
    expect(choose.note).toContain('2 results');
    expect(choose.brands.map((b) => [b.label, b.value, b.own])).toEqual([
      ['Rival Inc', '60%', false],
      ['Our Shop', '25%', true],
    ]);
    expect(choose.reasons.map((r) => [r.value, r.length])).toEqual([
      ['75%', 100],
      ['25%', 100 / 3],
    ]);
    expect(choose.questions.map((q) => [q.text, q.share, q.rival])).toEqual([
      ['Question b', '10%', 'Rival Inc, 60% on ChatGPT'],
      ['Question a', '40%', 'Rival Inc, 60% on ChatGPT'],
    ]);
    expect(tries).toEqual([
      {
        question: 'Question b · ChatGPT',
        changes: 'The AI recommends you · The answers say this of you: Waterproof · Price: 80 EUR',
        result: '10% → 55%',
        verdict: 'The difference is clear.',
      },
    ]);
  });
});
