// @vitest-environment node
import { createTranslator } from 'next-intl';
import { expect, it } from 'vitest';
import messages from '../../../messages/en.json';
import type { WhatIf } from './what-if';
import {
  whatIfPlatform,
  whatIfScope,
  whatIfTables,
  whatIfWorkbook,
  type WhatIfSource,
} from './what-if-files';
import type { SimulationText } from './words';

const words = {
  t: createTranslator({ locale: 'en', messages, namespace: 'simulation' }) as SimulationText,
  percent: (n: number) => `${Math.round(n)}%`,
  number: (n: number) => (n > 0 ? `+${n}` : String(n)),
  country: () => 'United States',
  demand: (level: string) => level,
  source: (source: string) => source,
};
const side = (share: number) => ({
  share,
  low: null,
  high: null,
  outcomes: { own: 0, rival: 0, asked: 0, kept_looking: 0, nobody: 0 },
});
const answer = (
  share: number,
  options: WhatIf['options'],
  after: number | null = null,
): WhatIf => ({
  before: side(share),
  after: after === null ? null : side(after),
  options,
  priceEffect: null,
  pair: null,
});
const source = (chosen: boolean): WhatIfSource => ({
  prompt: {
    key: 'q@US',
    promptId: 'q',
    region: 'US',
    text: 'Dry boots?',
    topic: { id: 't', name: 'Boots' },
    regions: ['US'],
    tags: ['winter'],
    stage: 'bofu',
    platforms: { 'chatgpt-web': 'x1', 'gemini-web': 'x2' },
  },
  needs: [{ id: 'dry', label: 'Stays dry', kind: null, currency: null, period: null }],
  platforms: [
    whatIfPlatform(
      'chatgpt-web',
      answer(10, [
        { id: 'need:dry', on: false, effect: 4 },
        { id: 'recommend', on: false, effect: 20 },
      ]),
      chosen ? answer(10, [], 30) : null,
      200,
    ),
    // Its answers recommend the brand already.
    whatIfPlatform(
      'gemini-web',
      answer(40, [{ id: 'need:dry', on: false, effect: 0 }]),
      chosen ? answer(40, []) : null,
      200,
    ),
  ],
  choice: chosen ? ['The AI recommends you'] : [],
  bases: {
    q: { asked: false, source: 'agents' as const, demand: { level: 'high' as const, bars: 5 } },
  },
});

it('has the choice together, then each change alone, for every platform', () => {
  expect(whatIfScope(source(true), words)).toMatch(
    /^Boots · United States · .*high.* · .*winter.* · .*BOFU/,
  );
  const [together, alone] = whatIfTables(source(true), words);
  expect(together.note).toBe('How many agents chose you? The AI recommends you');
  const values = (table: typeof alone) =>
    table.groups[0].lines.map((l) => [l.text, ...l.cells.map((c) => c?.value ?? null)]);
  expect(values(together)).toEqual([
    ['ChatGPT', '10%', '30%', '+20'],
    ['Gemini', '40%', 'Already there', null],
  ]);
  expect(values(alone)).toEqual([
    ['Now', '10%', '40%'],
    ['The AI recommends you', '20%', 'Already there'],
    ['The answers say this of you: Stays dry', '12%', '40%'],
  ]);
});

it('has only the changes alone where nothing is chosen', () => {
  expect(whatIfTables(source(false), words).map((t) => t.heading)).toEqual(['Each change alone']);
});

it('makes a row of every change and platform', () => {
  const [{ data }] = whatIfWorkbook(source(true), words);
  const rows = data as unknown[][];
  for (const row of rows) expect(row).toHaveLength(10);
  expect(rows.slice(1).map((r) => [r[4], r[6], ...r.slice(7)])).toEqual([
    ['ChatGPT', 'All your ticks together: The AI recommends you', 10, 30, 20],
    ['ChatGPT', 'The AI recommends you', 10, 20, 10],
    ['ChatGPT', 'The answers say this of you: Stays dry', 10, 12, 2],
    ['Gemini', 'All your ticks together: The AI recommends you', 40, 'Already there', null],
    ['Gemini', 'The AI recommends you', 40, 'Already there', null],
    ['Gemini', 'The answers say this of you: Stays dry', 40, 40, 0],
  ]);
});
