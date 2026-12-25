import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../messages/en.json';
import type { BotErrorRow, TrafficBotErrors } from '@/lib/actions/traffic';
import { sampleBotErrors } from '@/lib/ai-bots';

/** Where AI bots get stuck (#3834): its rows, Add, and what it says when it can't tell. */

const sendBotErrorToActionCenter = vi.fn();
vi.mock('@/lib/actions/traffic', () => ({
  sendBotErrorToActionCenter: (...a: unknown[]) => sendBotErrorToActionCenter(...a),
}));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, ...props }: { href: string }) => <a href={href} {...props} />,
  useRouter: () => ({ push: vi.fn() }),
}));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('sonner', () => ({ toast }));

const { BotsStuckCard } = await import('./_bots-stuck');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const row = (over: Partial<BotErrorRow> = {}): BotErrorRow => ({
  page: '/pricing',
  type: 'user',
  kind: 'blocked',
  status: 403,
  hits: 38,
  lastAt: new Date(Date.now() - 3 * 3_600_000).toISOString(),
  lastOkAt: '2026-12-09T09:00:00Z',
  bots: ['chatgpt-user', 'claude-user'],
  action: null,
  ...over,
});
const errors = (over: Partial<TrafficBotErrors> = {}): TrafficBotErrors => ({
  since: '2026-11-26',
  until: '2026-12-25',
  requests: 12_837,
  noStatus: 0,
  unkeptDays: 0,
  pages: 2,
  hits: 59,
  userHits: 38,
  counts: { blocked: 1, missing: 1, server: 0 },
  rows: [
    row(),
    row({ page: '/old', type: 'search', kind: 'missing', status: 404, hits: 21, lastOkAt: null }),
  ],
  ...over,
});

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  sendBotErrorToActionCenter.mockReset();
  toast.success.mockReset();
  toast.error.mockReset();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

async function render(props: Partial<Parameters<typeof BotsStuckCard>[0]> = {}) {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <BotsStuckCard brandId="b1" errors={errors()} {...props} />
      </NextIntlClientProvider>,
    );
  });
}
const text = () => container.textContent ?? '';
const listed = () => [...container.querySelectorAll('[data-slot="stuck-row"]')];
const buttons = (label: string) =>
  [...container.querySelectorAll('button')].filter((b) => b.textContent === label);

describe('BotsStuckCard', () => {
  it('lists each page with its bots, type, error and count', async () => {
    await render();
    expect(text()).toContain('2 pages failed 59 times. 38 of those were for a person');
    expect(listed()).toHaveLength(2);
    expect(listed()[0].textContent).toContain('/pricing');
    expect(listed()[0].textContent).toContain('ChatGPT-UserClaude-UserUser fetch');
    expect(listed()[0].textContent).toContain('403 Blocked');
    expect(listed()[0].textContent).toContain('38 times · 3h ago');
    expect(listed()[1].textContent).toContain('404 Not found');
    expect(text()).toContain(
      'Covers Nov 26 to Dec 25 (UTC). Detailed requests are kept for 90 days.',
    );
    expect(text()).not.toContain('status code');
  });

  it('says what the error means, its fix and the last read, once a row is opened', async () => {
    await render();
    const [first, second] = [...container.querySelectorAll('button[aria-expanded]')];
    await act(async () => (first as HTMLButtonElement).click());
    expect(text()).toContain('Your site refused the bot.');
    expect(text()).toContain('Allow this bot in your firewall');
    expect(text()).toContain('Last read by this type of bot (User fetch): Dec 9.');
    await act(async () => (second as HTMLButtonElement).click());
    expect(text()).not.toContain('Your site refused the bot.');
    expect(text()).toContain("This type of bot (Search index) hasn't read the page");
    expect(text()).toContain('or follows your redirect.');
  });

  it('shows one kind of error at a time', async () => {
    await render();
    await act(async () => buttons('Missing 1')[0].click());
    expect(listed().map((r) => r.textContent?.includes('/old'))).toEqual([true]);
  });

  it('adds a row once, then links its action', async () => {
    sendBotErrorToActionCenter.mockResolvedValue({
      actionId: 'a1',
      actionNo: 42,
      brandNo: 5,
      created: true,
    });
    await render();
    await act(async () => buttons('Add')[0].click());
    expect(sendBotErrorToActionCenter).toHaveBeenCalledWith(
      'b1',
      expect.objectContaining({ page: '/pricing', type: 'user', kind: 'blocked' }),
    );
    expect(toast.success).toHaveBeenCalled();
    expect(buttons('Add')).toHaveLength(1);
    const link = container.querySelector('a')!;
    expect(link.textContent).toBe('AC-05');
    expect(link.getAttribute('href')).toBe('/dashboard/action-center/actions?action=a1');
  });

  it('says so when the page left the list meanwhile, and adds nothing', async () => {
    sendBotErrorToActionCenter.mockResolvedValue({ error: 'gone', status: 404 });
    await render();
    await act(async () => buttons('Add')[0].click());
    expect(toast.error).toHaveBeenCalledWith(
      'A bot has read this page again, so it left the list.',
      expect.anything(),
    );
    expect(buttons('Add')).toHaveLength(2);
  });

  it('never says "no errors" when no request has a status', async () => {
    const onManage = vi.fn();
    await render({ errors: errors({ rows: [], noStatus: 12_837 }), onManage });
    expect(text()).toContain("Your connection doesn't send status codes");
    expect(text()).not.toContain('No AI bot is stuck');
    await act(async () => buttons('Manage')[0].click());
    expect(onManage).toHaveBeenCalled();
  });

  it('counts the requests it could not check beside those it could', async () => {
    await render({ errors: errors({ noStatus: 2310 }) });
    expect(text()).toContain('2,310 of 12,837 requests came without a status code');
    await render({ errors: errors({ rows: [], noStatus: 2310 }) });
    expect(text()).toContain('No AI bot is stuck in this range');
    expect(text()).toContain('Requests checked: 10,527.');
    expect(text()).toContain('2,310 of 12,837 requests came without a status code');
  });

  it('says where the list stops once the month’s rows are used up', async () => {
    await render({ cappedOn: '2026-12-18', pausedUntil: '2027-01-01' });
    expect(text()).toContain('This list stops on Dec 18');
    expect(text()).toContain("aren't listed until Jan 1.");
    expect(text()).toContain('Covers Nov 26 to Dec 18');
    // An earlier month's cap, in a longer range.
    await render({ errors: errors({ unkeptDays: 4 }) });
    expect(text()).toContain('On 4 days of this range, some requests were past the monthly limit');
  });

  it('says when nothing was read, and when the list failed', async () => {
    await render({ errors: errors({ rows: [], requests: 0 }) });
    expect(text()).toContain('No AI bot read your site in this range.');
    await render({ errors: null });
    expect(text()).toContain("Couldn't load where AI bots get stuck.");
  });

  it('adds nothing from sample rows', async () => {
    await render({ errors: sampleBotErrors(), sample: true });
    expect(listed()).toHaveLength(6);
    expect(buttons('Add').every((b) => b.disabled)).toBe(true);
  });
});

describe('sampleBotErrors', () => {
  it('adds up', () => {
    const sample = sampleBotErrors();
    const sum = (rows: BotErrorRow[]) => rows.reduce((n, r) => n + r.hits, 0);
    expect(sum(sample.rows)).toBe(sample.hits);
    expect(sum(sample.rows.filter((r) => r.type === 'user'))).toBe(sample.userHits);
    expect(new Set(sample.rows.map((r) => r.page)).size).toBe(sample.pages);
    for (const kind of ['blocked', 'missing', 'server'] as const) {
      expect(sample.rows.filter((r) => r.kind === kind)).toHaveLength(sample.counts[kind]);
    }
  });
});
