import { createTranslator } from 'next-intl';
import { expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import { agentWorkbook, readTasks } from './agent-file';
import type { AgentResult, AgentTaskRow } from './agent-results';
import { changeWords } from './agent-words';
import { promptBasis } from './basis';
import type { SimulationText } from './words';

const t = createTranslator({
  locale: 'en',
  messages,
  namespace: 'simulation',
}) as unknown as SimulationText;
const numbers = {
  number: String,
  rating: String,
  money: (n: number, currency: string | null) => `${n} ${currency}`,
};
const row = (over: Partial<AgentTaskRow>): AgentTaskRow => ({
  id: 'a',
  promptId: null,
  kind: 'choose',
  text: 'Buy boots',
  found: true,
  reason: null,
  tries: 100,
  chosen: 20,
  named: null,
  rival: { name: 'Rival', type: 'rival', chosen: 60 },
  ...over,
});
const result: AgentResult = {
  id: 'a',
  runId: 'r',
  promptId: null,
  finishedAt: '2027-01-02T10:00:00Z',
  kind: 'choose',
  task: {
    text: 'Buy boots',
    goal: 'buy',
    budget: 3000,
    days: null,
    place: null,
    country: 'DE',
    currency: 'EUR',
  },
  found: true,
  reason: null,
  queries: ['winter boots'],
  companies: [
    {
      id: 'b',
      own: true,
      name: 'Us',
      type: 'own',
      url: 'https://us.example/boots',
      seen: true,
      state: null,
      facts: { fits: true, price: null },
    },
    {
      id: 'r',
      own: false,
      name: 'Rival',
      type: 'rival',
      url: null,
      seen: true,
      state: null,
      facts: { fits: true, price: 2900 },
    },
  ],
  own: 'b',
  behaviours: [],
  outcome: {
    tries: 100,
    chosen: { b: 20, r: 60 },
    nobody: 20,
    steps: { '*': { tries: 100, reached: { b: [90, 70, 30, 20] }, loss: null } },
    names: null,
  },
  examples: null,
  changes: [
    { change: 'price', more: 30, together: 30, effect: 'high' },
    { change: 'found', more: 2, together: 2, effect: 'low' },
  ],
  overBudget: null,
};

const cells = (sheet: { data: unknown[][] }) =>
  sheet.data.map((r) =>
    r.map((c) => (c && typeof c === 'object' ? (c as { value: unknown }).value : c)),
  );

it('puts every task, page and suggestion in the file, and never guesses a fact', () => {
  const sheets = agentWorkbook(
    [
      { row: row({ promptId: 'p' }), result },
      {
        row: row({ id: 'n', text: 'Other', found: false, reason: 'no_offer', rival: null }),
        result: null,
      },
    ],
    t,
    numbers,
    {
      country: (code) => code,
      bases: { p: promptBasis('gsc', undefined) },
      demand: (level) => level,
      source: (source) => source,
    },
  ) as unknown as { data: unknown[][] }[];
  const [tasks, pages, suggestions] = sheets.map(cells);
  for (const sheet of [tasks, pages, suggestions])
    expect(new Set(sheet.map((r) => r.length)).size).toBe(1);
  expect(tasks[1]).toEqual(expect.arrayContaining(['Buy boots', 90, 70, 30, 20, 'Rival', 60]));
  expect(tasks[1].slice(1, 4)).toEqual([null, 'gsc', 'Has a basis']);
  // One written by hand came from no prompt.
  expect(tasks[2].slice(1, 4)).toEqual([null, null, null]);
  expect(tasks[2]).toContain('No page that sells or offers this was found.');
  expect(pages[1]).toContain('Not found');
  expect(pages[2]).toContain('2900 EUR');
  expect(suggestions[1]).toEqual([
    'Buy boots',
    'Add: The price',
    "Agents couldn't find it on your page.",
    'https://us.example/boots',
    expect.any(String),
  ]);
  // A new page has no address yet.
  expect(suggestions[2][3]).toBeNull();
});

it('reads only tasks with a result, and makes no half file', async () => {
  const read = vi.fn(async () => result);
  const rows = [row({}), row({ id: 'n', found: false })];
  expect((await readTasks(rows, read)).map((x) => x.result)).toEqual([result, null]);
  expect(read).toHaveBeenCalledTimes(1);
  await expect(readTasks(rows, () => Promise.reject(new Error('down')))).rejects.toThrow('down');
});

it('says what keeps agents from a page before anything to add on it', () => {
  const [own, rival] = result.companies;
  const shut = { ...result, companies: [{ ...own, state: 'closed' as const }, rival] };
  expect(changeWords(t, shut, 'open')).toMatchObject({
    verb: 'Check',
    why: "Your site's rules don't let agents open this page.",
  });
});
