import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import messages from '../../messages/en.json';
import tr from '../../messages/tr.json';
import { sheetColumnName, sheetTable, type SheetWords } from './sheets-table';

const words = (language: object): SheetWords => ({
  message: (path, values = {}) => {
    const found = path
      .split('.')
      .reduce<unknown>((at, key) => (at as Record<string, unknown> | undefined)?.[key], language);
    return typeof found === 'string'
      ? found.replace(/\{(\w+)\}/g, (_, name: string) => values[name])
      : null;
  },
  timeZone: 'Europe/Istanbul',
});

it('names the columns, dates and values of the prompts report in the person’s language', () => {
  const { values, columns } = sheetTable(
    'prompts',
    {
      headers: [
        'text',
        'topic_id',
        'category',
        'platforms',
        'models',
        'is_active',
        'created_at',
        'demand',
        'intent',
        'runs_7d',
        'last_run_at',
      ],
      rows: [
        {
          text: 'best '.repeat(30),
          topic_id: '1f0c',
          category: 'Shoes',
          platforms: 'chatgpt-web, google-aio',
          models: '',
          is_active: true,
          created_at: '2026-12-25T22:30:00Z',
          demand: 'high',
          intent: 'best-top',
          runs_7d: 12,
          last_run_at: '2026-12-26T03:05:00Z',
        },
        { text: '=1', category: null, platforms: 'new-engine', is_active: false, demand: '' },
      ],
    },
    words(tr),
  );
  expect(values[0]).toEqual([
    'Prompt',
    'Konu',
    'Platformlar',
    'Etkin',
    'Eklendi',
    'Talep',
    'Niyet',
    'Yanıtlar · 7 gün',
    'Son çalıştırma',
  ]);
  expect(values[1].slice(1)).toEqual([
    'Shoes',
    'ChatGPT, Google AI Overviews',
    'Evet',
    '2026-12-26',
    tr.promptDemand.level.high,
    tr.prompts.intent['best-top'],
    12,
    '2026-12-26 06:05',
  ]);
  expect(values[2]).toEqual(["'=1", '', 'new-engine', 'Hayır', '', '', '', '', '']);
  expect(columns[0]).toEqual({ kind: 'text', width: 420 });
  expect(columns.map((c) => c.kind).slice(4)).toEqual([
    'date',
    'plain',
    'plain',
    'plain',
    'datetime',
  ]);
});

it('keeps a competitor’s own name and a day as they are', () => {
  const { values } = sheetTable(
    'citations',
    {
      headers: ['owner', 'last_cited', 'category', 'usage_pct'],
      rows: [{ owner: 'Acme Shoes', last_cited: '2026-12-01', category: 'news', usage_pct: 4.5 }],
    },
    words(messages),
  );
  expect(values).toEqual([
    ['Owner', 'Last cited', 'Category', 'Share of answers (%)'],
    ['Acme Shoes', '2026-12-01', 'News', 4.5],
  ]);
});

it('still reads a column nobody named', () => {
  expect(sheetColumnName('citations', 'new_figure', words(messages))).toBe('New figure');
});

it('has a name for every column the three reports send', () => {
  const area = 'src/app/[locale]/(dashboard)/dashboard/';
  const lists = [
    [`${area}(brand-visibility)/citations/page.tsx`, /headers: \[([^\]]*)\]/g],
    [`${area}content/page.tsx`, /OPPORTUNITY_EXPORT_HEADERS = \[([^\]]*)\]/g],
    [`${area}prompts/page.tsx`, /promptExportHeaders = \(suffix: string\) => \[([\s\S]*?)\n\];/g],
  ] as const;
  // Named by its column key itself, not by the fallback.
  const named: SheetWords = {
    message: (path) => (words(messages).message(path) ? path : null),
    timeZone: 'UTC',
  };
  for (const [file, pattern] of lists) {
    const columns = [...readFileSync(file, 'utf8').matchAll(pattern)].flatMap((list) =>
      [...list[1].matchAll(/['`]([a-z_0-9]+)(?:\$\{suffix\})?['`]/g)].map((m) =>
        m[1].replace(/_$/, ''),
      ),
    );
    expect(columns.length).toBeGreaterThan(5);
    for (const column of columns.filter((c) => c !== 'topic_id' && c !== 'video_id')) {
      expect(sheetColumnName('citations', column, named), column).toMatch(/^sheets\.columns\./);
    }
  }
});
