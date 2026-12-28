import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../messages/en.json';
import { ChatPanelContext, type ChatPanelState } from '@/components/chat/panel/chat-panel-context';
import { aiValueMode, type TrafficAiValue, type WonDeals } from '@/lib/traffic-ai-value';
import {
  emptyValue,
  gaDemandValue,
  gaRevenueValue,
  mixedCurrencyValue,
  shopifyValue,
  snippetDemandValue,
} from '@/lib/__fixtures__/traffic-ai-value';

/**
 * The AI Traffic page's first KPI card and the section under the cards
 * (00570): AI revenue from Google Analytics (with Shopify's orders beside
 * it), AI revenue from the snippet's or Shopify's orders, or Demand from
 * AI; each state, and the section's table, toggle and notes.
 */

// The chart loads on its own (next/dynamic): a stand-in naming its stacks.
vi.mock('next/dynamic', () => ({
  default: () =>
    function Bars({ series, label }: { series: { platforms: string[] }; label: string }) {
      return (
        <div data-slot="ai-value-bars" aria-label={label}>
          {series.platforms.join(',')}
        </div>
      );
    },
}));

vi.mock('./_ai-purchases', () => ({ AiPurchases: () => <div data-slot="purchases" /> }));

const { AiPurchasesCard, AiValueCard, AiValueSection, SellingAssistantsCard } =
  await import('./_ai-value');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const RANGE = { since: '2026-10-30', until: '2026-11-28', label: 'last 30 days' };
const fill = vi.fn();
const toggle = vi.fn();
const panel = { available: true, open: false, fill, toggle } as unknown as ChatPanelState;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-28T12:00:00Z'));
  fill.mockReset();
  toggle.mockReset();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
});

function wrap(node: React.ReactNode, withPanel = true, locale = 'en') {
  return (
    <NextIntlClientProvider locale={locale} messages={messages} timeZone="UTC">
      {withPanel ? (
        <ChatPanelContext.Provider value={panel}>{node}</ChatPanelContext.Provider>
      ) : (
        node
      )}
    </NextIntlClientProvider>
  );
}

async function renderCard(
  value: TrafficAiValue | null | undefined,
  {
    gaConnected = true,
    snippetVisits = null as number | null,
    locale = 'en',
    wonDeals = null as WonDeals | null,
  } = {},
) {
  const mode = value ? aiValueMode(value, { gaConnected }) : null;
  await act(async () => {
    root.render(
      wrap(
        <AiValueCard
          value={value}
          mode={mode}
          range={RANGE}
          gaConnected={gaConnected}
          snippetVisits={snippetVisits}
          wonDeals={wonDeals}
        />,
        true,
        locale,
      ),
    );
  });
  return container.textContent ?? '';
}

async function renderSection(value: TrafficAiValue, { gaConnected = true, locale = 'en' } = {}) {
  await act(async () => {
    root.render(
      wrap(
        <AiValueSection value={value} mode={aiValueMode(value, { gaConnected })} range={RANGE} />,
        true,
        locale,
      ),
    );
  });
  return container.textContent ?? '';
}

const fresh = () => container.querySelector('[data-slot="ai-value-fresh"]')?.textContent;

describe('AiValueCard', () => {
  it('shows "—" while it loads, and when the read failed', async () => {
    expect(await renderCard(undefined)).toBe('AI revenue—');
    expect(await renderCard(null)).toBe('AI revenue—');
  });

  it("shows Analytics' AI revenue with its change, purchases and revenue per AI session", async () => {
    const text = await renderCard(gaRevenueValue());
    expect(text).toContain('AI revenue');
    expect(text).toContain('1,200+20%');
    expect(text).toContain('24 purchases · 3.00 per AI session');
    // From the latest synced day, not today.
    expect(fresh()).toBe('Google Analytics · updated daily · data through Nov 28');
  });

  it('names the one order a fall comes from', async () => {
    const text = await renderCard(
      gaRevenueValue({
        currency: 'USD',
        oneOrder: { day: '2026-10-20', amount: 900, period: 'previous', share: 0.45 },
      }),
    );
    expect(text).toContain(
      'One order of $900 on Oct 20 was 45% of the revenue in the period before',
    );
  });

  it("writes Analytics' last day in the interface language", async () => {
    await renderCard(gaRevenueValue(), { locale: 'tr' });
    expect(fresh()).toBe('Google Analytics · updated daily · data through 28 Kas');
  });

  it("says a real zero plainly, with the range's AI sessions", async () => {
    const text = await renderCard(
      gaRevenueValue({
        ai: { sessions: 3140, keyEvents: 0, keyEventSessions: 0, transactions: 0, revenue: 0 },
      }),
    );
    expect(text).toContain('No purchases from AI visits in last 30 days · 3,140 AI sessions');
    expect(text).not.toContain('Low sample');
  });

  it("adds Shopify's orders as a sub-line, never to Analytics' revenue", async () => {
    const text = await renderCard(gaRevenueValue({ snippet: shopifyValue().snippet }));
    expect(text).toContain('1,200');
    expect(text).toContain('Shopify: 6 orders · 2 today');
    expect(text).not.toContain('1,750');
    // Its lines wrap between words, never cut on a narrow page (owner, 24 Dec 2026).
    const lines = [...container.querySelectorAll('[data-slot="ai-value-line"]')];
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) expect(line.className).not.toContain('truncate');
  });

  it("shows Shopify's orders as AI revenue without Analytics revenue, live", async () => {
    const text = await renderCard(shopifyValue(), { gaConnected: false, snippetVisits: 120 });
    expect(text).toContain('€550+10%');
    // The pixel's orders have no visit count of their own: no per-visit figure.
    expect(text).toContain('6 orders');
    expect(text).not.toContain('per AI visit');
    expect(fresh()).toBe('Shopify · live · last order 3h ago');
  });

  it("divides the site's own orders by the snippet's visits, in one currency only", async () => {
    const tracking = shopifyValue();
    tracking.snippet!.orders = tracking.snippet!.orders.map((o) => ({ ...o, via: 'tracking' }));
    tracking.snippet!.lastOrderAt = { shopify: null, tracking: '2026-11-28T11:00:00Z' };
    const text = await renderCard(tracking, { snippetVisits: 110 });
    expect(text).toContain('6 orders · €5.00 per AI visit');
    expect(fresh()).toBe('Ansvisor tracking · live · last order 1h ago');
    // Without the snippet's own visit count, none.
    expect(await renderCard(tracking, { snippetVisits: null })).not.toContain('per AI visit');
  });

  it('shows two currencies side by side, never summed', async () => {
    const text = await renderCard(mixedCurrencyValue(), { snippetVisits: 500 });
    expect(text).toContain('€4,210 + $1,180');
    expect(text).not.toContain('per AI visit');
  });

  it("shows Demand from AI from Analytics' key events, against Google organic", async () => {
    const text = await renderCard(gaDemandValue());
    expect(text).toContain('Demand from AI');
    expect(text).toContain('60+50%');
    // 40 of 400 against organic's 200 of 4,000.
    expect(text).toContain('10% of AI sessions converted · 2× Google organic');
    expect(fresh()).toBe('Google Analytics · updated daily · data through Nov 28');
  });

  it("headlines the snippet's conversions by type, with Analytics' key events beside them", async () => {
    const text = await renderCard(snippetDemandValue());
    expect(text).toContain('50+25%');
    expect(text).toContain('38 sign-ups · 12 demo requests');
    expect(text).toContain('Google Analytics: 60 key events · 10% · 2× Google organic');
    expect(fresh()).toBe('Ansvisor tracking · live · last conversion 3h ago');
    // Never added up: 50 + 60 isn't on the card.
    expect(text).not.toContain('110');
  });

  it('offers to send purchase revenue, low-key, through Chat, and opens it', async () => {
    await renderCard(gaDemandValue());
    const link = container.querySelector<HTMLButtonElement>('[data-slot="send-purchases"]')!;
    expect(link.textContent).toBe('Send purchase revenue from Google Analytics');
    act(() => link.click());
    expect(fill).toHaveBeenCalledWith(
      'How do I send purchase revenue from Google Analytics to Ansvisor?',
    );
    expect(toggle).toHaveBeenCalledTimes(1);
  });

  it('says when there were no conversions in the range', async () => {
    const text = await renderCard(
      gaDemandValue({
        ai: { sessions: 90, keyEvents: 0, keyEventSessions: 0, transactions: 0, revenue: 0 },
        days: [],
      }),
    );
    expect(text).toContain('No conversions from AI visits in last 30 days · 90 AI sessions');
  });

  it('shows nothing but "—" with nothing to read', async () => {
    expect(await renderCard(emptyValue(), { gaConnected: false })).toBe('AI revenue—');
  });

  it("adds HubSpot's AI deals won as a line of their own, on every card, never summed (owner, 22 Dec 2026)", async () => {
    const wonDeals = {
      count: 3,
      amounts: [
        { currency: 'USD', amount: 12400 },
        { currency: 'EUR', amount: 900 },
      ],
    };
    const revenue = await renderCard(gaRevenueValue(), { wonDeals });
    expect(revenue).toContain('HubSpot: 3 deals won · ');
    expect(revenue).toContain('1,200');
    expect(revenue).not.toContain('13,600');
    expect(await renderCard(shopifyValue(), { wonDeals })).toContain('HubSpot: 3 deals won');
    expect(await renderCard(gaDemandValue(), { wonDeals })).toContain('HubSpot: 3 deals won');
    // With nothing else to show, the card still says them.
    expect(
      await renderCard(emptyValue(), {
        gaConnected: false,
        wonDeals: { count: 1, amounts: [] },
      }),
    ).toBe('AI revenue—HubSpot: 1 deal won');
    expect(await renderCard(gaRevenueValue())).not.toContain('HubSpot');
  });
});

describe('the purchases beside the revenue', () => {
  const render = async (node: React.ReactNode) => {
    await act(async () => root.render(wrap(node)));
    return container.textContent;
  };

  it('counts them with the period before and the average, and opens the list', async () => {
    const onShow = vi.fn();
    const value = gaRevenueValue({ currency: 'EUR' });
    const text = await render(<AiPurchasesCard value={value} mode="gaRevenue" onShow={onShow} />);
    expect(text).toContain('Purchases from AI24');
    expect(text).toContain('18 in the period before');
    expect(text).toContain('€50 per purchase on average');
    await act(async () => container.querySelector<HTMLButtonElement>('button')!.click());
    expect(onShow).toHaveBeenCalled();
  });

  it('names the assistants that sold, never one that didn’t', async () => {
    const text = await render(<SellingAssistantsCard value={gaRevenueValue()} mode="gaRevenue" />);
    expect(text).toContain('2ChatGPT 18 · Perplexity 6');
    expect(text).not.toContain('Other');
  });
});

describe('AiValueSection', () => {
  it('opens on the purchases when there are some, and on the assistants otherwise', async () => {
    const section = (value: TrafficAiValue) =>
      wrap(
        <AiValueSection
          value={value}
          mode="gaRevenue"
          range={RANGE}
          purchases={{ brandId: 'b1', dateWindow: {} }}
        />,
      );
    const tabs = () =>
      [...container.querySelectorAll('[role="tab"]')].map((tab) => tab.textContent);
    await act(async () => root.render(section(gaRevenueValue())));
    expect(tabs()).toEqual(['Purchases', 'By landing page', 'By assistant']);
    expect(container.querySelector('[data-slot="purchases"]')).not.toBeNull();

    const none = { sessions: 400, keyEvents: 0, keyEventSessions: 0, transactions: 0, revenue: 0 };
    await act(async () => root.render(section(gaRevenueValue({ ai: none }))));
    expect(tabs()).not.toContain('Purchases');
    expect(container.querySelector('[data-slot="purchases"]')).toBeNull();
  });

  it('breaks AI revenue down by assistant, with Google organic per session beside it', async () => {
    const text = await renderSection(gaRevenueValue({ currency: 'EUR' }));
    expect(text).toContain('Sales from AI');
    expect(text).toContain(
      'Purchase revenue Google Analytics recorded in sessions from AI assistants, last 30 days · updated daily, data through Nov 28',
    );
    const rows = [...container.querySelectorAll('tbody tr')].map((r) =>
      [...r.querySelectorAll('td')].map((td) => td.textContent),
    );
    expect(rows).toEqual([
      ['ChatGPT', '280', '18', '€900', '€3.21'],
      ['Perplexity', '100', '6', '€300', '€3.00'],
      ['Other', '20', '0', '€0', '€0.00'],
      ['Total', '400', '24', '€1,200', '€3.00'],
    ]);
    // 2,000 over 4,000 organic sessions.
    expect(text).toContain('Google organic: €0.50 per session in the same days.');
    expect(text).toContain("Revenue in EUR, your Google Analytics property's currency.");
    expect(text).toContain('AI Overviews and AI Mode visits look like Google organic');
    expect(container.querySelector('[data-slot="ai-value-bars"]')?.textContent).toBe(
      'chatgpt.com,perplexity.ai',
    );
  });

  it('says so when the currency isn’t known yet, rather than leave a bare number (00755)', async () => {
    const text = await renderSection(gaRevenueValue());
    expect(text).toContain('0.50 (currency not known yet) per session');
    expect(text).toContain(
      'Currency not known yet: it comes with the next daily Google Analytics sync.',
    );
  });

  it("writes Analytics' last day in the interface language", async () => {
    const text = await renderSection(gaRevenueValue(), { locale: 'tr' });
    expect(text).toContain('updated daily, data through 28 Kas');
  });

  it('switches to landing pages, the ones without a sale in one row, up to the same total', async () => {
    await renderSection(gaRevenueValue());
    const byPage = [...container.querySelectorAll('[role="tab"]')].find(
      (b) => b.textContent === 'By landing page',
    ) as HTMLElement;
    await act(async () => {
      byPage.click();
    });
    const rows = [...container.querySelectorAll('tbody tr')].map((r) =>
      [...r.querySelectorAll('td')].map((td) => td.textContent),
    );
    expect(rows).toEqual([
      ['/gifts', '150', '15', '900', '6.00'],
      ['/shop?ref=x', '100', '9', '300', '3.00'],
      ['10 pages without sales', '150', '0', '0', '—'],
      ['Total', '400', '24', '1,200', '3.00'],
    ]);
  });

  it('shows demand by assistant: conversions, rate and Google organic, never added together', async () => {
    const text = await renderSection(snippetDemandValue());
    expect(text).toContain('Demand from AI');
    expect(text).toContain('Conversions credited to the AI assistant that first sent the visitor');
    const head = [...container.querySelectorAll('thead th')].map((th) => th.textContent);
    expect(head).toEqual([
      'Assistant',
      'Conversions',
      'Key events',
      'Conversion rate',
      'vs Google organic',
    ]);
    const first = [...container.querySelectorAll('tbody tr')][0];
    expect([...first.querySelectorAll('td')].map((td) => td.textContent)).toEqual([
      'ChatGPT',
      '38',
      '50',
      '11.3%',
      '2.3×',
    ]);
    expect(text).toContain('Google organic: 5% of sessions converted in the same days.');
    expect(text).toContain('Conversions come from Ansvisor tracking');
  });

  it("lists Shopify's orders by first-touch assistant, each currency on its own", async () => {
    const text = await renderSection(mixedCurrencyValue(), { gaConnected: false });
    expect(text).toContain('Orders credited to the AI assistant that first sent the visitor');
    const rows = [...container.querySelectorAll('tbody tr')].map((r) =>
      [...r.querySelectorAll('td')].map((td) => td.textContent),
    );
    expect(rows).toEqual([
      ['ChatGPT', '€4,210', '3'],
      ['Claude', '$1,180', '2'],
    ]);
    expect(text).toContain('The chart shows EUR; the table lists every currency.');
    expect(text).toContain('AI Overviews and AI Mode send no referrer of their own');
  });

  it('is hidden with nothing to break down', async () => {
    expect(await renderSection(emptyValue(), { gaConnected: false })).toBe('');
    expect(await renderSection(gaDemandValue({ days: [] }))).toBe('');
  });
});
