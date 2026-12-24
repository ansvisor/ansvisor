import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../../messages/en.json';
import type { RepairJob, SentimentRepairStatus, SentimentTally } from '@/lib/sentiment-repair';

/**
 * The staff's Sentiment page, from the API server's memory: the last day's
 * analyses and failures, the last failure's steps and who must fix them;
 * Count and Run (after a confirmation); the latest job, read again while it
 * runs; and the earlier jobs.
 */

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const actions = vi.hoisted(() => ({ startSentimentRepair: vi.fn() }));
vi.mock('@/lib/actions/sentiment-repair', () => actions);
const router = vi.hoisted(() => ({ refresh: vi.fn(), push: vi.fn() }));
vi.mock('@/i18n/navigation', () => ({
  useRouter: () => router,
  Link: ({
    href,
    children,
    className,
  }: {
    href: string;
    children: React.ReactNode;
    className?: string;
  }) => (
    <a href={href} className={className}>
      {children}
    </a>
  ),
}));

const { POLL_MS, SentimentRepair } = await import('./_sentiment-repair');

const NOW = '2026-12-14T10:00:00.000Z';

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  actions.startSentimentRepair.mockReset().mockResolvedValue({ ok: true, jobId: 'job-2' });
  router.refresh.mockReset();
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = '';
  vi.useRealTimers();
});

const job = (extra: Partial<RepairJob> = {}): RepairJob => ({
  id: 'job-1',
  kind: 'run',
  status: 'done',
  startedBy: 'staff@example.com',
  from: '2026-12-12',
  to: '2026-12-14',
  maxCalls: 20_000,
  totals: { checked: 388, positive: 301, negative: 9, unchanged: 78, failed: 0, stopped: null },
  lines: ['Re-analysing…', 'Done.'],
  error: null,
  startedAt: '2026-12-14T09:00:00Z',
  updatedAt: '2026-12-14T09:05:00Z',
  finishedAt: '2026-12-14T09:05:00Z',
  ...extra,
});

const tally = (extra: Partial<SentimentTally> = {}): SentimentTally => ({
  analysed: 0,
  failed: 0,
  hours: 24,
  lastError: null,
  lastErrorAt: null,
  lastSteps: [],
  ...extra,
});

const status = (extra: Partial<SentimentRepairStatus> = {}): SentimentRepairStatus => ({
  serverStartedAt: '2026-12-01T00:00:00Z',
  tally: tally(),
  jobs: [],
  ...extra,
});

function draw(value: SentimentRepairStatus | null) {
  act(() =>
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <SentimentRepair status={value} defaultFrom="2026-12-12" now={NOW} />
      </NextIntlClientProvider>,
    ),
  );
  return document.body.textContent ?? '';
}

const button = (name: string) => {
  const found = [...document.querySelectorAll('button')].filter(
    (b) => b.textContent?.trim() === name,
  );
  if (!found.length) throw new Error(`no button ${name}`);
  return found.at(-1)!;
};

async function click(name: string) {
  await act(async () => {
    button(name).click();
  });
}

describe('SentimentRepair', () => {
  it('says how many analyses failed, each model’s error, and who must fix it', () => {
    const text = draw(
      status({
        tally: tally({
          analysed: 194,
          failed: 194,
          lastError: 'decision model (openrouter): 402 Insufficient credits; chat model …',
          lastErrorAt: '2026-12-14T08:00:00Z',
          lastSteps: [
            {
              step: 'decider',
              provider: 'openrouter',
              model: null,
              status: 402,
              message: 'Insufficient credits',
            },
            {
              step: 'chat',
              provider: 'openai',
              model: 'gpt-5-mini',
              status: null,
              message: 'Provider "openai" is not configured.',
            },
          ],
        }),
      }),
    );

    expect(text).toContain('194 analysed / 194 failed in the last 24 hours');
    const steps = [...container.querySelectorAll('[data-testid="sentiment-step"]')].map(
      (li) => li.textContent,
    );
    expect(steps[0]).toContain('Decision model (openrouter): 402 Insufficient credits');
    expect(steps[0]).toContain(
      'The OpenRouter account is out of credit. Whoever holds the OpenRouter account must top it up.',
    );
    expect(steps[1]).toContain(
      'Chat model (openai/gpt-5-mini): Provider "openai" is not configured.',
    );
    expect(steps[1]).toContain('This server has no OpenAI key.');
  });

  it('says when the analysis works, and when nothing was analysed yet', () => {
    expect(draw(status({ tally: tally({ analysed: 40 }) }))).toContain(
      'No failures: the analysis works. Count, then run the repair below.',
    );
    expect(draw(status())).toContain('No answer analysed yet.');
  });

  it('says since when it counts, when the server started within the day', () => {
    expect(draw(status({ serverStartedAt: '2026-12-14T08:00:00.000Z' }))).toContain(
      'Counted since the server started',
    );
    expect(draw(status({ serverStartedAt: '2026-12-13T08:00:00.000Z' }))).not.toContain(
      'Counted since the server started',
    );
  });

  it('says the API server did not answer', () => {
    expect(draw(null)).toContain("The API server didn't answer.");
  });

  it('counts at once, with the range given', async () => {
    draw(status());

    await click('Count');

    expect(actions.startSentimentRepair).toHaveBeenCalledWith({
      from: '2026-12-12',
      to: '2026-12-14',
      dryRun: true,
      maxCalls: 20_000,
    });
    expect(router.refresh).toHaveBeenCalled();
  });

  it('runs only once confirmed, naming what the last count found', async () => {
    draw(
      status({
        jobs: [job({ kind: 'count', totals: { toCheck: 388, brands: 3, corrected: 1 } })],
      }),
    );

    await click('Run');
    expect(actions.startSentimentRepair).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain('Analyse these answers again?');
    expect(document.body.textContent).toContain('The last count found 388 to analyse.');

    await click('Run');
    expect(actions.startSentimentRepair).toHaveBeenCalledWith({
      from: '2026-12-12',
      to: '2026-12-14',
      dryRun: false,
      maxCalls: 20_000,
    });
  });

  it('says why a job did not start', async () => {
    actions.startSentimentRepair.mockResolvedValue({ ok: false, reason: 'running' });
    draw(status());

    await click('Count');

    expect(document.body.textContent).toContain('A job is already running.');
  });

  it('shows the latest run’s counts, and the earlier jobs', () => {
    const text = draw(
      status({
        jobs: [
          job(),
          job({
            id: 'job-0',
            kind: 'count',
            totals: { toCheck: 388 },
            startedAt: '2026-12-14T08:50:00Z',
          }),
        ],
      }),
    );

    expect(text).toContain('Finished');
    expect(text).toContain('Run by staff@example.com · 2026-12-12 → 2026-12-14');
    for (const part of ['Checked388', 'To positive301', 'To negative9', 'Still neutral78']) {
      expect(text).toContain(part);
    }
    expect(text).toContain('Earlier jobs');
    expect(text).toContain('388 to analyse');
  });

  it('shows what the analyses cost, per model, over the day and for a run', () => {
    const text = draw(
      status({
        tally: tally({
          analysed: 2000,
          usage: {
            'google/gemini-3-flash-preview': {
              analyses: 2000,
              inputTokens: 1_900_000,
              outputTokens: 420_000,
              costUsd: 2.21,
            },
          },
        }),
        jobs: [
          job({
            usage: {
              'anthropic/claude-haiku-5-5': {
                analyses: 5,
                inputTokens: 4600,
                outputTokens: 1500,
                costUsd: 0.0012,
              },
            },
          }),
        ],
      }),
    );

    const tables = document.querySelectorAll('[data-testid="sentiment-usage"]');
    expect(tables).toHaveLength(2);
    expect(tables[0].textContent).toContain('google/gemini-3-flash-preview');
    for (const part of ['2,000', '1,900,000', '420,000', '$2.21', '$0.0011']) {
      expect(tables[0].textContent).toContain(part);
    }
    expect(tables[1].textContent).toContain('anthropic/claude-haiku-5-5');
    expect(tables[1].textContent).toContain('$0.0012');
    expect(tables[1].textContent).toContain('$0.00024');
    expect(text).toContain('Tokens and cost');
  });

  it('shows no cost without usage, as from a server before the counter', () => {
    draw(status({ tally: tally({ analysed: 40 }), jobs: [job()] }));
    expect(document.querySelector('[data-testid="sentiment-usage"]')).toBeNull();
  });

  it('says a run stopped because the models still fail, and when some answers failed', () => {
    expect(
      draw(
        status({
          jobs: [
            job({
              totals: {
                checked: 5,
                failed: 5,
                stopped: 'failing',
                lastError: 'decision model (openrouter): 402',
              },
            }),
          ],
        }),
      ),
    ).toContain(
      'Stopped: the sentiment models still fail. Last error: decision model (openrouter): 402',
    );
    expect(
      draw(status({ jobs: [job({ totals: { checked: 10, failed: 2, stopped: null } })] })),
    ).toContain('2 answers failed and stayed as they were. Run again to retry them.');
  });

  it('reads the job again while it runs, and offers no second start', () => {
    vi.useFakeTimers();
    draw(status({ jobs: [job({ status: 'running', finishedAt: null })] }));

    expect(button('Count').disabled).toBe(true);
    expect(button('Run').disabled).toBe(true);
    expect(document.body.textContent).toContain('A job is running.');

    act(() => {
      vi.advanceTimersByTime(POLL_MS * 2);
    });
    expect(router.refresh).toHaveBeenCalledTimes(2);
  });
});
