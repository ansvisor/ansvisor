import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../../messages/en.json';
import type { AnswerExport } from '@/lib/answer-export';

/** Visibility › Export › All answers (00633): the dialog's two tabs. */

const actions = vi.hoisted(() => ({
  listAnswerExports: vi.fn(),
  startAnswerExport: vi.fn(),
  estimateAnswerExport: vi.fn(),
  cancelAnswerExport: vi.fn(),
  retryAnswerExport: vi.fn(),
  answerExportDownloadUrl: vi.fn(),
}));
vi.mock('@/lib/actions/answer-exports', () => actions);
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const { AnswerExportDialog } = await import('./_answer-export');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const base: AnswerExport = {
  id: 'e1',
  status: 'ready',
  format: 'csv',
  layout: 'single',
  dayFrom: '2026-11-01',
  dayTo: '2026-11-30',
  daysDone: 30,
  daysTotal: 30,
  rowCount: 31240,
  byteSize: 27 * 1024 * 1024,
  error: null,
  createdAt: '2026-12-14T10:00:00Z',
  readyAt: '2026-12-14T10:20:00Z',
  expiresAt: new Date(Date.now() + 5 * 86_400_000).toISOString(),
  requestedBy: 'Ada',
  ahead: 0,
};

let container: HTMLDivElement;
let root: Root;
const onTabChange = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  actions.estimateAnswerExport.mockResolvedValue({ ok: true, answers: 31240, bytes: 28_000_000 });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

async function show(tab: 'new' | 'list') {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <AnswerExportDialog
          brandId="b1"
          filters={{ model: 'gpt-5' }}
          filterLabels={['ChatGPT', 'All Regions']}
          tab={tab}
          onTabChange={onTabChange}
        />
      </NextIntlClientProvider>,
    );
  });
}

const text = () => document.body.textContent ?? '';
const radio = (title: string) =>
  [...document.body.querySelectorAll<HTMLButtonElement>('[role="radio"]')].find((b) =>
    b.textContent?.startsWith(title),
  )!;
const button = (label: string) =>
  [...document.body.querySelectorAll('button')].find((b) => b.textContent?.trim() === label)!;

describe('New export', () => {
  it('shows the range, the page’s filters, the formats and the estimate', async () => {
    actions.listAnswerExports.mockResolvedValue({ ok: true, exports: [] });
    await show('new');
    expect(text()).toContain('Export all answers');
    expect(text()).toContain('Last 30 days');
    expect(text()).toContain('ChatGPT');
    expect(text()).toContain('NDJSON');
    expect(text()).toContain('~31,240 answers');
    expect(text()).toContain('kept for 7 days');
    expect(text()).toContain('Up to 92 days · 2 exports at a time');
    expect(text()).toContain('One file per day');
    expect(text()).not.toContain('An Excel sheet holds at most');
  });

  it('suggests a file per day when the range has more rows than an Excel sheet', async () => {
    actions.listAnswerExports.mockResolvedValue({ ok: true, exports: [] });
    actions.estimateAnswerExport.mockResolvedValue({ ok: true, answers: 1_200_000, bytes: 1e9 });
    await show('new');
    expect(text()).toContain('An Excel sheet holds at most 1,048,576 rows');
    await act(async () => radio('One file per day').click());
    expect(text()).not.toContain('An Excel sheet holds at most');
  });

  it('starts the export with the range, format and filters, then shows the list', async () => {
    actions.listAnswerExports.mockResolvedValue({ ok: true, exports: [] });
    actions.startAnswerExport.mockResolvedValue({
      ok: true,
      export: { ...base, status: 'queued' },
    });
    await show('new');
    await act(async () => button('Last 7 days').click());
    await act(async () => radio('NDJSON').click());
    await act(async () => radio('One file per day').click());
    await act(async () => button('Start export').click());
    expect(actions.startAnswerExport).toHaveBeenCalledWith(
      'b1',
      expect.objectContaining({ format: 'ndjson', layout: 'daily', filters: { model: 'gpt-5' } }),
    );
    const { dayFrom, dayTo } = actions.startAnswerExport.mock.calls[0][1];
    expect((Date.parse(dayTo) - Date.parse(dayFrom)) / 86_400_000).toBe(6);
    expect(onTabChange).toHaveBeenCalledWith('list');
  });
});

describe('My exports', () => {
  it('lists each export with its status and the action it allows', async () => {
    actions.listAnswerExports.mockResolvedValue({
      ok: true,
      exports: [
        { ...base, id: 'r', status: 'running', daysDone: 12, rowCount: 0, byteSize: 0 },
        { ...base, id: 'q', status: 'queued', ahead: 1, rowCount: 0, byteSize: 0 },
        base,
        { ...base, id: 'x', status: 'expired' },
        { ...base, id: 'f', status: 'failed', error: 'plan' },
      ],
    });
    await show('list');
    expect(text()).toContain('Preparing');
    expect(text()).toContain('12 / 30 days');
    expect(text()).toContain('1 export ahead');
    expect(text()).toContain('31,240 answers · 27 MB');
    expect(text()).toContain('Create again');
    expect(text()).toContain('Your plan no longer includes it');

    actions.cancelAnswerExport.mockResolvedValue({ ok: true });
    await act(async () => button('Cancel').click());
    expect(actions.cancelAnswerExport).toHaveBeenCalledWith('q');
  });

  it('says so when there are none', async () => {
    actions.listAnswerExports.mockResolvedValue({ ok: true, exports: [] });
    await show('list');
    expect(text()).toContain('No exports yet');
  });
});
