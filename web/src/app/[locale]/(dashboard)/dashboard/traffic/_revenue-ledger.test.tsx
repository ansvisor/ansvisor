import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../messages/en.json';
import { ChatPanelContext, type ChatPanelState } from '@/components/chat/panel/chat-panel-context';
import type { SourceState } from '@/lib/actions/integrations';
import type { TrafficDateWindow, TrafficSummary } from '@/lib/actions/traffic';
import type { AiLedger } from '@/lib/ai-ledger';
import type { SnippetState } from '@/lib/traffic-sources';
import {
  emptyLedger,
  fullLedger,
  gaKeyEntry,
  gaKeysLedger,
  ledgerChange,
  ledgerEntry,
} from '@/lib/__fixtures__/ai-ledger';

/**
 * AI Traffic › Revenue ledger (the owner's mockup of 12 Dec 2026; 00612): the
 * sentence with "Ask why in Chat", the cards, the strip from
 * visibility to revenue and the ledger with its filters; HubSpot's deals
 * only once it's connected; Google Analytics' key events in the forms' place
 * (00614); and the ways of filling it when the range has nothing (part 4).
 */

const getTrafficLedger = vi.fn();
const getTrafficVisibility = vi.fn();
vi.mock('@/lib/actions/traffic', () => ({}));
vi.mock('@/lib/traffic-reads', () => ({
  getTrafficLedger: (...args: unknown[]) => getTrafficLedger(...args),
  getTrafficVisibility: (...args: unknown[]) => getTrafficVisibility(...args),
}));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, ...props }: { href: string }) => <a href={href} {...props} />,
}));
const setupCard = vi.fn();
const hideSetup = vi.fn();
const showCode = vi.fn();
vi.mock('./_ledger-setup', () => ({
  LedgerSetupCard: (props: Record<string, unknown>) => {
    setupCard(props);
    return <div data-slot="ledger-setup" />;
  },
}));
const getThankYouPages = vi.fn();
vi.mock('@/lib/actions/thank-you-pages', () => ({
  getThankYouPages: (...args: unknown[]) => getThankYouPages(...args),
}));
const role = vi.hoisted(() => ({ canManage: true, canAdmin: true }));
vi.mock('@/hooks/use-user-role', () => ({ useUserRole: () => role }));

const { LEDGER_PAGE_SIZE, RevenueLedgerSection } = await import('./_revenue-ledger');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const BRAND = '33333333-3333-3333-3333-333333333333';
const WEEK: TrafficDateWindow = { dateFrom: '2026-12-05T12:00:00.000Z' };
const SUMMARY = {
  totalVisits: 200,
  totalVisitsPrev: 150,
  totalPageviews: 400,
  analyticsDays: [],
  hasPreviousPeriod: true,
  platformBreakdown: [
    { platform: 'perplexity.ai', visits: 50, visitsPrev: 40, analytics: null, surfaces: [] },
    { platform: 'chatgpt.com', visits: 120, visitsPrev: 90, analytics: null, surfaces: [] },
    { platform: 'claude.ai', visits: 30, visitsPrev: 20, analytics: null, surfaces: [] },
  ],
  topPages: [],
  hasAnyData: true,
} as unknown as TrafficSummary;
const GA: SourceState = {
  configured: true,
  connected: true,
  mapped: true,
  firstDataAt: '2026-09-01T06:00:00Z',
  lastDataAt: '2026-12-11T06:00:00Z',
  property: '123',
};

const fill = vi.fn();
const toggle = vi.fn();
const panel = { available: true, open: false, fill, toggle } as unknown as ChatPanelState;

let container: HTMLDivElement;
let root: Root;

async function render({
  ga = GA as SourceState | null,
  conversionsEnabled = true,
  sellsOnline = false,
  snippet = 'active' as SnippetState | null,
}: {
  ga?: SourceState | null;
  conversionsEnabled?: boolean;
  sellsOnline?: boolean;
  snippet?: SnippetState | null;
} = {}) {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <ChatPanelContext.Provider value={panel}>
          <RevenueLedgerSection
            brandId={BRAND}
            dateWindow={WEEK}
            rangeLabel="last 7 days"
            summary={SUMMARY}
            ga={ga}
            canConnect
            onConnected={() => {}}
            conversionsEnabled={conversionsEnabled}
            sellsOnline={sellsOnline}
            snippet={snippet}
            onShowCode={showCode}
            setupHidden={true}
            onHideSetup={hideSetup}
            exportActions={<span data-slot="export">Export</span>}
          />
        </ChatPanelContext.Provider>
      </NextIntlClientProvider>,
    );
  });
}

const $ = (selector: string) => container.querySelector<HTMLElement>(selector);
const $$ = (selector: string) => [...container.querySelectorAll<HTMLElement>(selector)];
const text = (selector: string) => $(selector)?.textContent ?? '';
const kpi = (i: number) => $$('[data-slot="ledger-kpis"] > *')[i]?.textContent ?? '';
const step = (id: string) => text(`[data-slot="ledger-flow"] [data-step="${id}"]`);
const days = () => $$('[data-slot="ledger-day"]').map((r) => r.textContent);
const kinds = () => $$('[data-slot="ledger-table"] tbody tr[data-kind]').map((r) => r.dataset.kind);

async function click(el: HTMLElement | null) {
  await act(async () => el?.click());
}

async function type(value: string) {
  const input = $('[data-slot="ledger-table"] input')! as HTMLInputElement;
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  await act(async () => {
    setValue.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-12T12:00:00Z'));
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  getThankYouPages.mockReset().mockResolvedValue([]);
  role.canManage = true;
  role.canAdmin = true;
  fill.mockReset();
  toggle.mockReset();
  setupCard.mockReset();
  getTrafficLedger.mockReset().mockResolvedValue(fullLedger());
  getTrafficVisibility.mockReset().mockResolvedValue({ score: 31.2, change: 2.5 });
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.useRealTimers();
});

describe('RevenueLedgerSection', () => {
  it('reads the ledger and the visibility for the page’s range', async () => {
    await render();
    expect(getTrafficLedger).toHaveBeenCalledWith(BRAND, WEEK);
    expect(getTrafficVisibility).toHaveBeenCalledWith(BRAND, WEEK);
    expect($('section[aria-labelledby="revenue-ledger-title"] h2')?.textContent).toBe(
      'Revenue ledger',
    );
  });

  it('sums the range up in a sentence, and puts it in Chat’s box with the question', async () => {
    await render();
    const sentence =
      'AI visitors placed 2 orders · €121 in revenue, plus 1 more currency · +21% on the period before · ' +
      '1 form sent · 1 deal won (€5,000) · Most revenue from /gift-guide';
    expect(text('[data-slot="ledger-summary"]')).toBe(`${sentence}Ask why in Chat`);

    await click($('[data-action="traffic.ledger.askWhy"]'));
    expect(fill).toHaveBeenCalledWith(
      `Why did our orders and revenue from AI visits change? ${sentence}`,
    );
    expect(toggle).toHaveBeenCalled();
  });

  it('shows orders per currency, leads, their top page and deals on cards of their own, never added together', async () => {
    await render();
    expect(kpi(0)).toContain('AI orders');
    expect(kpi(0)).toContain('€121');
    expect(kpi(0)).toContain('2 orders · also $40');
    expect(kpi(0)).toContain('Shopify pixel and tracking snippet');
    expect(kpi(1)).toContain('Leads');
    expect(kpi(1)).toContain('+1');
    expect(kpi(1)).toContain('1 demo request');
    expect(kpi(2)).toContain('Top page/demo1 of 1 lead started here');
    expect(kpi(3)).toContain('Sales deals');
    expect(kpi(3)).toContain('€5,000');
    expect(kpi(3)).toContain('1 won · 1 open (€9,000)');
    // No total of orders and deals anywhere.
    expect(container.textContent).not.toContain('€5,121');
  });

  it('counts Analytics’ purchases when the ledger holds its days', async () => {
    getTrafficLedger.mockResolvedValue(
      emptyLedger({
        entries: [
          ledgerEntry({
            id: 'ga-1',
            occurredAt: '2026-12-10T00:00:00Z',
            kind: 'ga_day',
            landing: null,
            value: 310,
            currency: null,
            source: 'ga4',
            goal: null,
            purchases: 4,
          }),
        ],
        counts: { order: 0, form: 0, deal: 0, ga_day: 1, ga_key: 0 },
        totals: {
          ...emptyLedger().totals,
          ga: { purchases: 4, revenue: 310, sessions: 40, currency: null, prev: null },
        },
      }),
    );
    await render();
    expect(text('[data-slot="ledger-summary"]')).toContain(
      'Google Analytics counted 4 purchases from AI visits · 310 (currency not known yet) in revenue',
    );
    expect(kpi(0)).toContain('4 purchases · Currency not known yet');
    expect(kpi(0)).toContain('Google Analytics');
    expect(text('[data-slot="ledger-table"] tbody')).toContain('GA4 · 4 purchases');
    // Over Analytics' own 40 AI sessions, not the page's 200 visits.
    expect(step('revenue')).toBe('Order revenue3107.75 (currency not known yet) per AI session');
  });

  it('says forms aren’t measured, not zero, with conversions off', async () => {
    const day = ledgerEntry({ id: 'a', kind: 'ga_day', source: 'ga4', purchases: 2 });
    getTrafficLedger.mockResolvedValue(
      emptyLedger({
        entries: [day],
        counts: { order: 0, form: 0, deal: 0, ga_day: 1, ga_key: 0 },
        totals: {
          ...emptyLedger().totals,
          ga: { purchases: 2, revenue: 80, sessions: 10, currency: 'USD', prev: null },
        },
      }),
    );
    await render({ conversionsEnabled: false });
    expect(kpi(0)).toContain('$80');
    expect(kpi(1)).toContain('—Not measured: turn conversions on to count forms');
    expect(kpi(1)).not.toContain('Tracking snippet');
    await render({ conversionsEnabled: true });
    expect(kpi(1)).toContain('Leads0No leads in this range');
  });

  it('says when one order makes much of the revenue', async () => {
    getTrafficLedger.mockResolvedValue(
      emptyLedger({
        counts: { order: 0, form: 0, deal: 0, ga_day: 4, ga_key: 0 },
        totals: {
          ...emptyLedger().totals,
          ga: {
            purchases: 4,
            revenue: 310,
            sessions: 40,
            currency: 'USD',
            prev: null,
            oneOrder: { day: '2026-12-10', amount: 155, period: 'current', share: 0.5 },
          },
        },
      }),
    );
    await render();
    expect(text('[data-slot="ledger-summary"]')).toContain(
      '$310 in revenue · one order of $155 on Dec 10 is 50% of the revenue',
    );
  });

  it('leaves out a column no record fills, and says what would fill it', async () => {
    getTrafficLedger.mockResolvedValue(gaKeysLedger());
    await render();
    const heads = $$('[data-slot="ledger-table"] th').map((h) => h.textContent);
    expect(heads).toEqual(['Record', 'AI source', 'Amount']);
    // One source: said once, under the table.
    expect(text('[data-slot="ledger-source"]')).toBe('Source: Google Analytics');
    expect(text('[data-slot="ledger-no-landing"]')).toContain('No landing page column');
    expect(text('[data-slot="ledger-no-change"]')).toContain('No change column');
  });

  it('shows Analytics’ purchases on their page, a refund as one, and a page it didn’t name', async () => {
    const day = { kind: 'ga_day', source: 'ga4', goal: null, currency: 'USD' } as const;
    getTrafficLedger.mockResolvedValue(
      emptyLedger({
        entries: [
          ledgerEntry({ ...day, id: 'a', landing: '/mugs', purchases: 2, change: ledgerChange() }),
          ledgerEntry({ ...day, id: 'b', landing: null, purchases: 1 }),
          ledgerEntry({ ...day, id: 'c', landing: '/mugs', purchases: 0, value: -20 }),
        ],
        counts: { order: 0, form: 0, deal: 0, ga_day: 3, ga_key: 0 },
      }),
    );
    await render();
    const rows = $$('[data-slot="ledger-table"] tbody tr[data-kind]').map((r) => r.textContent);
    expect(rows[0]).toContain('/mugs');
    expect(rows[0]).toContain('AC-03');
    expect(rows[1]).toContain('Page not named');
    expect(rows[2]).toContain('GA4 · refund');
    expect($('[data-slot="ledger-no-landing"]')).toBeNull();
    expect($('[data-slot="ledger-no-change"]')).toBeNull();
  });

  it('lists Google Analytics’ key events by day and platform, in the forms’ place (00614)', async () => {
    getTrafficLedger.mockResolvedValue(gaKeysLedger());
    await render();
    expect(text('[data-slot="ledger-summary"]')).toBe(
      '5 key events in Google AnalyticsAsk why in Chat',
    );
    // They may be anything the property marks, so the card never calls them leads.
    expect(kpi(0)).toContain('Key events');
    expect(kpi(0)).toContain('5');
    expect(kpi(0)).toContain('+1');
    expect(kpi(0)).toContain('5 Google Analytics key events');
    expect(text('[data-slot="ledger-kpis"]')).not.toContain('Leads');
    // The simplest way to count leads themselves.
    expect($('[data-slot="leads-next-step"]')?.dataset.step).toBe('page');
    expect(step('leads')).toBe('Key events5Google Analytics');

    expect(kinds()).toEqual(['ga_key', 'ga_key']);
    const rows = $$('[data-slot="ledger-table"] tbody tr[data-kind]');
    // A whole day, its platform, no amount.
    expect(days()).toEqual(['December 10', 'December 9']);
    expect(rows[0].textContent).toBe('GA4 · 3 key eventsChatGPT—');
    expect(rows[1].textContent).toContain('GA4 · 2 key eventsPerplexity');
    expect(rows[0].querySelector('[data-slot="ledger-amount"]')?.textContent).toBe('—');
    // Filed under their own name, with their count.
    expect($$('[data-kind-filter]').map((b) => b.textContent)).toEqual([
      'All2',
      'Orders0',
      'Key events2',
    ]);
    await click($('[data-kind-filter="form"]'));
    expect(kinds()).toEqual(['ga_key', 'ga_key']);
    await click($('[data-kind-filter="order"]'));
    expect(kinds()).toEqual([]);
  });

  it('says one key event in the singular, next to Analytics’ purchases', async () => {
    getTrafficLedger.mockResolvedValue(
      emptyLedger({
        entries: [
          gaKeyEntry({ keyEvents: 1 }),
          ledgerEntry({
            id: 'ga4:2026-12-10:chatgpt.com',
            occurredAt: '2026-12-10T00:00:00Z',
            kind: 'ga_day',
            landing: null,
            value: 80,
            currency: null,
            source: 'ga4',
            goal: null,
            purchases: 1,
          }),
        ],
        counts: { order: 0, form: 0, deal: 0, ga_day: 1, ga_key: 1 },
        totals: {
          ...emptyLedger().totals,
          ga: { purchases: 1, revenue: 80, sessions: null, currency: 'USD', prev: null },
          gaKeys: { keyEvents: 1, prev: null },
        },
      }),
    );
    await render();
    expect(text('[data-slot="ledger-summary"]')).toBe(
      'Google Analytics counted 1 purchase from AI visits · $80 in revenue · 1 key event in Google AnalyticsAsk why in Chat',
    );
    expect(kpi(1)).toContain('1 Google Analytics key event');
    // No period before to compare with: no change.
    expect(kpi(1)).not.toContain('+');
    expect(text('[data-slot="ledger-table"] tbody')).toContain('GA4 · 1 key event');
    expect(text('[data-slot="ledger-table"] tbody')).toContain('GA4 · 1 purchase');
    expect(step('orders')).toBe('Orders10.5% of AI visits');
    expect(step('leads')).toBe('Key events1Google Analytics');
  });

  it.each([
    ['the plan has no CRM', null],
    [
      'HubSpot isn’t connected',
      { connected: false, wonCount: 0, openCount: 0, lostCount: 0, won: [], open: [] },
    ],
  ])('shows no deals card, filter or offer when %s', async (_, deals) => {
    getTrafficLedger.mockResolvedValue(
      fullLedger({
        entries: fullLedger().entries.filter((e) => e.kind !== 'deal'),
        counts: { order: 2, form: 1, deal: 0, ga_day: 0, ga_key: 0 },
        totals: { ...fullLedger().totals, deals },
      }),
    );
    await render();
    expect($$('[data-slot="ledger-kpis"] > *')).toHaveLength(3);
    expect(text('[data-slot="ledger-kpis"]')).not.toMatch(/HubSpot|deal|Upgrade/i);
    expect($$('[data-kind-filter]').map((b) => b.dataset.kindFilter)).toEqual([
      'all',
      'order',
      'form',
    ]);
  });

  it('puts a store’s orders first: forms stay forms, and the strip has no leads', async () => {
    await render({ sellsOnline: true });
    expect(kpi(0)).toContain('AI orders');
    expect(kpi(1)).toContain('Forms');
    expect(text('[data-slot="ledger-kpis"]')).not.toContain('Leads');
    expect(text('[data-slot="ledger-kpis"]')).not.toContain('Top page');
    expect($$('[data-slot="ledger-flow"] [data-step]').map((s) => s.dataset.step)).toEqual([
      'visibility',
      'visits',
      'orders',
      'revenue',
    ]);
  });

  describe('a forms card with nothing in it', () => {
    const ordersOnly = () =>
      fullLedger({
        entries: fullLedger().entries.filter((e) => e.kind === 'order'),
        counts: { order: 2, form: 0, deal: 0, ga_day: 0, ga_key: 0 },
        totals: { ...fullLedger().totals, deals: null, forms: { count: 0, goals: [], prev: null } },
      });
    const next = () => $('[data-slot="leads-next-step"]');

    beforeEach(() => getTrafficLedger.mockResolvedValue(ordersOnly()));

    it('asks for the snippet first', async () => {
      await render({ snippet: 'not_detected', conversionsEnabled: false });
      expect(next()?.dataset.step).toBe('snippet');
      await click(next()!.querySelector('button'));
      expect(showCode).toHaveBeenCalled();
      expect(getThankYouPages).not.toHaveBeenCalled();
    });

    it('then for conversions, then for a thank-you page', async () => {
      await render({ conversionsEnabled: false });
      expect(next()?.dataset.step).toBe('conversions');
      expect(next()?.querySelector('a')?.textContent).toBe('Turn on');
      await render();
      expect(next()?.dataset.step).toBe('page');
      expect(next()?.querySelector('a')?.textContent).toBe('Add a page');
      expect(next()?.textContent).not.toContain('HubSpot');
    });

    it('waits for a visitor once a page is listed', async () => {
      getThankYouPages.mockResolvedValue([{ id: 'p1' }]);
      await render();
      expect(next()?.dataset.step).toBe('waiting');
      expect(next()?.textContent).toContain('1 page is listed: waiting for an AI visitor');
    });

    it('opens every way from Other ways, and closes them again', async () => {
      await render();
      await click($('[data-slot="leads-other-ways"]'));
      expect($('[data-slot="ledger-setup"]')).not.toBeNull();
      await act(async () => setupCard.mock.lastCall![0].onHide());
      expect($('[data-slot="ledger-setup"]')).toBeNull();
      expect(hideSetup).not.toHaveBeenCalled();
    });

    it('says who sets it up to anyone else', async () => {
      role.canManage = false;
      await render();
      expect(next()?.querySelector('a, button')).toBeNull();
      expect(next()?.textContent).toContain('Admins and managers set these up');
    });
  });

  it('filters leads by goal when a brand has several', async () => {
    getTrafficLedger.mockResolvedValue(
      emptyLedger({
        entries: [
          ledgerEntry({ id: 'f1', kind: 'form', goal: 'demo', value: null, currency: null }),
          ledgerEntry({ id: 'f2', kind: 'form', goal: 'signup', value: null, currency: null }),
          ledgerEntry({ id: 'f3', kind: 'form', goal: 'demo', value: null, currency: null }),
        ],
        counts: { order: 0, form: 3, deal: 0, ga_day: 0, ga_key: 0 },
        totals: {
          ...emptyLedger().totals,
          forms: {
            count: 3,
            goals: [
              { goal: 'demo', count: 2 },
              { goal: 'signup', count: 1 },
            ],
            prev: null,
          },
        },
      }),
    );
    await render();
    // No orders: no card or step for them.
    expect(kpi(0)).toContain('Leads3');
    expect(step('leads')).toBe('Leads31.5% of AI visits');
    expect($('[data-step="orders"]')).toBeNull();
    expect($$('[data-kind-filter]').map((b) => b.textContent)).toEqual([
      'All3',
      'Orders0',
      'demo request2',
      'sign-up1',
    ]);
    await click($('[data-kind-filter="form:signup"]'));
    expect(kinds()).toHaveLength(1);
  });

  it('goes from visibility to visits, leads, orders and revenue', async () => {
    await render();
    expect($$('[data-slot="ledger-flow"] [data-step]').map((s) => s.dataset.step)).toEqual([
      'visibility',
      'visits',
      'leads',
      'orders',
      'revenue',
    ]);
    expect(step('visibility')).toBe('Visibility31.2+2.5 on the period before');
    expect(step('visits')).toBe('AI visits200ChatGPT 60% · Perplexity 25%');
    expect(step('leads')).toBe('Leads10.5% of AI visits');
    expect(step('orders')).toBe('Orders21.0% of AI visits');
    // Two currencies: no revenue per visit, which would mix them.
    expect(step('revenue')).toBe('Order revenue€121');
  });

  it('leaves the visibility step out when it can’t be read, and gives revenue per visit in one currency', async () => {
    getTrafficVisibility.mockResolvedValue(null);
    getTrafficLedger.mockResolvedValue(
      fullLedger({
        totals: {
          ...fullLedger().totals,
          orders: {
            count: 2,
            revenue: [{ currency: 'EUR', amount: 400, count: 2 }],
            prev: null,
          },
        },
      }),
    );
    await render();
    expect($('[data-step="visibility"]')).toBeNull();
    expect(step('revenue')).toBe('Order revenue€400€2.00 per AI visit');
  });

  it('lists every record with its change, its proof and open deals in gray', async () => {
    await render();
    expect(kinds()).toEqual(['order', 'order', 'form', 'deal', 'deal']);
    const rows = $$('[data-slot="ledger-table"] tbody tr[data-kind]');
    // Each day once, with its orders' total; a deal's amount is never in it.
    expect(days()).toEqual([
      'December 10€121',
      'December 9$40',
      'December 8',
      'December 7',
      'December 6',
    ]);
    expect(rows[0].textContent).toMatch(/^Order.*ChatGPT\/gift-guide.*Tracking snippet€121$/);
    expect(text('[data-slot="ledger-not-cause"]')).toContain("doesn't mean it caused the sale");
    expect(rows[2].textContent).toContain('Form · pricing-demo');
    expect(rows[3].textContent).toContain('Deal · won');
    expect(rows[4].textContent).toContain('Deal · open');

    const action = rows[0].querySelector('[data-action="traffic.ledger.openAction"]');
    expect(action?.textContent).toBe('AC-03');
    expect(action?.getAttribute('href')).toBe('/dashboard/action-center/actions?action=action-1');
    expect(rows[0].querySelector('[data-proof-tag="proven"]')?.textContent).toBe('Proven +7.3');
    expect(rows[1].querySelector('[data-proof-tag="measuring"]')).not.toBeNull();
    expect(rows[2].textContent).toContain('No change recorded');

    const amount = (i: number) => rows[i].querySelector('[data-slot="ledger-amount"]')!;
    expect(amount(3).className).not.toContain('text-muted-foreground');
    expect(amount(4).className).toContain('text-muted-foreground');
    expect(amount(4).textContent).toBe('€9,000');
    expect(text('[data-slot="ledger-table"]')).toContain(
      "Open deals' amounts are gray: they aren't revenue yet.",
    );
    expect($('[data-slot="ledger-table"] [data-slot="export"]')).not.toBeNull();
  });

  it('names a thank-you page’s records, and marks a fixed value (00616)', async () => {
    const [first, second] = fullLedger().entries;
    getTrafficLedger.mockResolvedValue(
      fullLedger({
        entries: [
          { ...first, source: 'page' },
          { ...second, source: 'page', value: null, currency: null },
        ],
        counts: { order: 2, form: 0, deal: 0, ga_day: 0, ga_key: 0 },
      }),
    );
    await render();
    const rows = $$('[data-slot="ledger-table"] tbody tr[data-kind]');
    const amount = (i: number) => rows[i].querySelector('[data-slot="ledger-amount"]')!;
    expect(amount(0).textContent).toBe('€121fixed value');
    expect(amount(1).textContent).toBe('—');
    expect(text('[data-slot="ledger-source"]')).toBe('Source: Thank-you page');
  });

  it('tags a change measured without one No meaningful change, in gray, but not a decline', async () => {
    const [first, second] = fullLedger().entries;
    getTrafficLedger.mockResolvedValue(
      fullLedger({
        entries: [
          { ...first, change: ledgerChange({ outcome: 'no_meaningful_change', effect: 0.4 }) },
          { ...second, change: ledgerChange({ id: 'ship-2', outcome: 'declined', effect: -3 }) },
        ],
        counts: { order: 2, form: 0, deal: 0, ga_day: 0, ga_key: 0 },
      }),
    );
    await render();
    const rows = $$('[data-slot="ledger-table"] tbody tr[data-kind]');
    const tag = rows[0].querySelector('[data-proof-tag="no-change"]');
    expect(tag?.textContent).toBe('No meaningful change');
    expect(tag?.className).toContain('text-muted-foreground');
    expect(rows[0].querySelector('[data-proof-tag="proven"]')).toBeNull();
    expect(rows[1].querySelector('[data-proof-tag]')).toBeNull();
    // The action is still linked.
    expect(rows[1].querySelector('[data-action="traffic.ledger.openAction"]')?.textContent).toBe(
      'AC-03',
    );
  });

  it('filters by kind and search, with every kind’s count', async () => {
    await render();
    expect($$('[data-kind-filter]').map((b) => b.textContent)).toEqual([
      'All5',
      'Orders2',
      'Leads1',
      'Deals2',
    ]);
    await click($('[data-kind-filter="deal"]'));
    expect($('[data-kind-filter="deal"]')?.getAttribute('aria-pressed')).toBe('true');
    expect(kinds()).toEqual(['deal', 'deal']);

    await click($('[data-kind-filter="all"]'));
    await type('/enterprise');
    expect(kinds()).toEqual(['deal']);
    await type('nothing like it');
    expect(text('[data-slot="ledger-table"]')).toContain('No records match these filters.');
  });

  it('pages the list, and says when the range holds more than it read', async () => {
    const entries = Array.from({ length: LEDGER_PAGE_SIZE + 5 }, (_, i) =>
      ledgerEntry({ id: `order-${i}` }),
    );
    getTrafficLedger.mockResolvedValue(
      fullLedger({ entries, counts: { order: 2400, form: 0, deal: 0, ga_day: 0, ga_key: 0 } }),
    );
    await render();
    expect(kinds()).toHaveLength(LEDGER_PAGE_SIZE);
    expect(text('[data-slot="ledger-table"]')).toContain(
      'The list holds the newest 30 of 2,400 records.',
    );
    // Its oldest day may be cut short: no total for it.
    expect(days()).toEqual(['December 10']);
  });

  it('lists the ways of filling it when the range has nothing', async () => {
    getTrafficLedger.mockResolvedValue(emptyLedger());
    await render({ ga: { ...GA, connected: false }, conversionsEnabled: false });
    expect($('[data-slot="ledger-setup"]')).not.toBeNull();
    expect(setupCard).toHaveBeenLastCalledWith(
      expect.objectContaining({
        brandId: BRAND,
        rangeLabel: 'last 7 days',
        visits: 200,
        ga: { ...GA, connected: false },
        canConnect: true,
        conversionsEnabled: false,
        // Whether the person hid it, and its ×, from the page.
        hidden: true,
        onHide: hideSetup,
      }),
    );
    expect($('[data-slot="ledger-table"]')).toBeNull();
    expect($('[data-slot="ledger-kpis"]')).toBeNull();
  });

  it('says so when the ledger can’t be read', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    getTrafficLedger.mockRejectedValue(new Error('timeout'));
    await render();
    expect(container.textContent).toContain("Couldn't load the revenue ledger.");
  });
});

describe('RevenueLedgerSection with nothing but forms', () => {
  it('says the forms alone, with no revenue', async () => {
    const forms: AiLedger = emptyLedger({
      entries: [
        ledgerEntry({ id: 'f', kind: 'form', value: null, currency: null, goal: 'signup' }),
      ],
      counts: { order: 0, form: 1, deal: 0, ga_day: 0, ga_key: 0 },
      totals: { ...emptyLedger().totals, forms: { count: 1, goals: [], prev: null } },
    });
    getTrafficLedger.mockResolvedValue(forms);
    await render();
    expect(text('[data-slot="ledger-summary"]')).toBe('1 form sentAsk why in Chat');
    expect(kpi(0)).toContain('Leads1');
    expect(text('[data-slot="ledger-table"] tbody')).toContain('Form · sign-up');
    expect($('[data-step="revenue"]')).toBeNull();
  });
});
