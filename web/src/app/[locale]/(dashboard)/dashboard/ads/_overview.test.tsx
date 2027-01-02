import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../messages/en.json';
import { forgetKept } from '@/lib/kept-reads';
import { CardImageScope } from '@/components/card-image';
import type { AdsOverview as Overview } from '@/lib/ads/api';

// Google Ads live, as before the ChatGPT-only launch (lib/ads/channels.ts), for
// the tests of what it does; a test of the launch's view sets live.google false.
const live = vi.hoisted(() => ({ google: true }));
vi.mock('@/lib/ads/channels', async (original) => {
  const actual = await original<typeof import('@/lib/ads/channels')>();
  const channels = () => (live.google ? ['chatgpt', 'google', 'microsoft'] : ['chatgpt']);
  return {
    ...actual,
    get GOOGLE_ADS_LIVE() {
      return live.google;
    },
    get ADS_LIVE_CHANNELS() {
      return channels();
    },
    get OFFERED_AD_CHANNELS() {
      return channels();
    },
    adsChannelLive: (channel: string) => channels().includes(channel),
  };
});
afterEach(() => {
  live.google = true;
});

/**
 * Ads' Overview (ADS-01 §3.1, §9.2): the KPIs and the earn-or-pay bar, whose
 * parts add up to the buying-intent prompts, with "Not measured" wherever
 * paid or spend isn't, and Starter's lock from the server's count.
 */

vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
const api = vi.hoisted(() => ({ readAdsOverview: vi.fn() }));
vi.mock('@/lib/ads/api', async (original) => ({ ...(await original<object>()), ...api }));
vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });

const { AdsOverview } = await import('./_overview');
const { useBrandStore } = await import('@/stores/use-brand-store');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

/** Today's normal case: paid not measured. */
const UNPAID: Overview = {
  period: '30d',
  total: 12,
  notAnalysed: 4,
  locked: 0,
  paidMeasured: false,
  bar: { earned: 5, earnedPaid: null, paidOnly: null, neither: 7 },
  spend: null,
  paidSov: null,
  signups: 9,
  cost: null,
};

let container: HTMLDivElement;
let root: Root;
const onOpenTab = vi.fn();

beforeEach(() => {
  forgetKept();
  api.readAdsOverview.mockReset();
  onOpenTab.mockReset();
  useBrandStore.setState({ brands: [], activeBrandId: 'b1' });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

/** Mounted anew each time, so it reads again. */
async function render(overview: Overview | Error = UNPAID, period: '7d' | '30d' = '30d') {
  if (overview instanceof Error) api.readAdsOverview.mockRejectedValue(overview);
  else api.readAdsOverview.mockResolvedValue(overview);
  act(() => root.unmount());
  root = createRoot(container);
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <CardImageScope range="Last 30 days">
          <AdsOverview period={period} onOpenTab={onOpenTab} />
        </CardImageScope>
      </NextIntlClientProvider>,
    );
  });
}

const kpis = () =>
  [...container.querySelectorAll('[data-slot="ads-kpi"]')].map((k) => k.textContent);
const parts = () =>
  [...container.querySelectorAll<HTMLElement>('[data-part]')].map((li) => [
    li.dataset.part,
    Number(li.querySelector('b')?.textContent),
  ]);
const sum = () => parts().reduce((total, [, n]) => total + Number(n), 0);
const action = (id: string) => container.querySelector<HTMLElement>(`[data-action="${id}"]`);

describe('AdsOverview', () => {
  it('reads the active brand’s Overview over the period', async () => {
    await render(UNPAID, '7d');
    expect(api.readAdsOverview).toHaveBeenCalledWith('b1', '7d');
    expect(container.querySelector('[data-slot="ads-earn-or-pay"]')?.textContent).toContain(
      'Earn or pay · 12 promptsLast 7 days',
    );
  });

  it('saves the figures and the bar as pictures (#3892), and no bar without prompts', async () => {
    const icons = () =>
      container.querySelectorAll(`button[aria-label="${messages.cardImage.label}"]`);
    await render();
    expect(icons()).toHaveLength(2);
    await render({ ...UNPAID, total: 0, bar: { ...UNPAID.bar, earned: 0, neither: 0 } });
    expect(container.querySelector('[data-slot="ads-earn-or-pay"]')).not.toBeNull();
    expect(icons()).toHaveLength(1);
  });

  it('while paid isn’t measured, shows earned and neither, which add up, and says so (§9.2)', async () => {
    await render();
    expect(parts()).toEqual([
      ['earned', 5],
      ['neither', 7],
    ]);
    expect(sum()).toBe(UNPAID.total);
    expect(container.textContent).toContain(
      "Paid isn't measured until a Google Ads account is connected and read, so the bar shows only earned and neither.",
    );
    expect(kpis()[1]).toBe(
      "Covered (earned or paid)42%5 of 12 prompts, earned only: paid isn't measured yet",
    );
  });

  it('once paid is measured, shows four parts that add up', async () => {
    await render({
      ...UNPAID,
      paidMeasured: true,
      bar: { earned: 4, earnedPaid: 3, paidOnly: 2, neither: 3 },
    });
    expect(parts().map(([part]) => part)).toEqual(['earned', 'earnedPaid', 'paidOnly', 'neither']);
    expect(sum()).toBe(UNPAID.total);
    expect(kpis()[1]).toBe('Covered (earned or paid)75%9 of 12 prompts');
    expect(container.textContent).not.toContain("Paid isn't measured");
    expect(container.querySelector('[data-slot="ads-spend"]')).toBeNull();
  });

  it('says what was paid on Google: on prompts AI cites you for first, then the rest', async () => {
    await render({
      ...UNPAID,
      paidMeasured: true,
      bar: { earned: 4, earnedPaid: 3, paidOnly: 2, neither: 3 },
      spend: {
        overlap: [{ currencyCode: 'USD', amount: 15 }],
        matched: [
          { currencyCode: 'USD', amount: 35.5 },
          { currencyCode: 'EUR', amount: 2 },
        ],
        unmatched: [{ currencyCode: 'USD', amount: 7 }],
      },
    });
    const spend = container.querySelector('[data-slot="ads-spend"]')!;
    expect([...spend.querySelectorAll('p')].map((p) => p.textContent)).toEqual([
      'Paid on Google for prompts AI already cites you for: $15.00',
      'On all your tracked prompts: $35.50 + €2.00',
      'On search terms that match no tracked prompt: $7.00',
      "From your Google Ads search terms. ChatGPT Ads spend is on Campaigns: it doesn't say which question an ad showed on.",
    ]);
  });

  it('says Not measured for Paid SoV and the cost per signup, and counts the signups', async () => {
    await render();
    expect(kpis()[2]).toBe(
      "Paid SoVNot measuredSponsored ads in AI answers aren't captured yetWho pays per prompt",
    );
    expect(kpis()[3]).toBe(
      'Cost per AI-assisted signupNot measuredNeeds an ad account connected and read in Connections9 AI-assisted signups in this period',
    );
    await render({ ...UNPAID, signups: null });
    expect(container.querySelector('[data-slot="ads-signups"]')?.textContent).toBe(
      'AI-assisted signups: not measured',
    );
  });

  it('shows the cost per signup once an ad account is read: one currency only, with signups', async () => {
    const usd = (amount: number) => ({ currencyCode: 'USD', amount });
    await render({ ...UNPAID, cost: { spend: [usd(90)], perSignup: usd(10) } });
    expect(kpis()[3]).toBe(
      'Cost per AI-assisted signup$10.00$90.00 ad spend ÷ 9 AI-assisted signups9 AI-assisted signups in this period',
    );
    await render({ ...UNPAID, signups: 0, cost: { spend: [usd(90)], perSignup: null } });
    expect(kpis()[3]).toContain('No signups yet$90.00 ad spend in this period');
    await render({ ...UNPAID, signups: null, cost: { spend: [usd(90)], perSignup: null } });
    expect(kpis()[3]).toContain('Not measured$90.00 ad spend in this period');
    // Read, nothing spent: never "No signups yet" while there are signups.
    await render({ ...UNPAID, cost: { spend: [], perSignup: null } });
    expect(kpis()[3]).toContain(
      'No ad spendThe connected ad accounts spent nothing in this period9 AI-assisted signups',
    );
    expect(kpis()[3]).not.toContain('No signups yet');
    const two = [usd(90), { currencyCode: 'EUR', amount: 5 }];
    await render({ ...UNPAID, cost: { spend: two, perSignup: null } });
    expect(kpis()[3]).toContain(
      "Several currencies$90.00 + €5.00 ad spend: amounts in different currencies aren't added",
    );
  });

  // Volumes is gone (2026-12-14): their analysis runs on its own each night.
  it('counts the buying-intent prompts with no link to analyse them', async () => {
    await render();
    expect(kpis()[0]).toBe('Buying-intent prompts12');
    expect(action('ads.openVolumes')).toBeNull();
  });

  it('opens Opportunities and Paid SoV', async () => {
    await render();
    expect(action('ads.openOpportunities')?.textContent).toBe('See 7 open prompts');
    await act(async () => action('ads.openOpportunities')!.click());
    expect(onOpenTab).toHaveBeenLastCalledWith('op');
    await act(async () => action('ads.openSov')!.click());
    expect(onOpenTab).toHaveBeenLastCalledWith('sov');
  });

  it('shows Starter the whole Overview, with the Opportunities rows the server locks', async () => {
    await render({ ...UNPAID, locked: 9 });
    expect(sum()).toBe(UNPAID.total);
    expect(container.textContent).toContain(
      '9 more prompts in Opportunities are included from the Growth plan.',
    );
    await render();
    expect(container.textContent).not.toContain('included from');
  });

  describe('ChatGPT Ads only (lib/ads/channels.ts, owner 2026-12-05)', () => {
    beforeEach(() => {
      live.google = false;
    });

    it('has no Paid SoV card, and names ChatGPT Ads in what isn’t measured', async () => {
      await render();
      expect(kpis()).toHaveLength(3);
      expect(kpis().join(' ')).not.toContain('Paid SoV');
      expect(action('ads.openSov')).toBeNull();
      expect(kpis()[2]).toBe(
        'Cost per AI-assisted signupNot measuredNeeds a ChatGPT Ads account connected and read in Connections9 AI-assisted signups in this period',
      );
      expect(container.textContent).toContain(
        "Paid per prompt isn't measured: ChatGPT Ads doesn't say which question an ad showed on, so the bar shows only earned and neither.",
      );
      expect(container.textContent).not.toContain('Google Ads');
    });

    it('never shows Google spend lines, whatever the server answers', async () => {
      await render({
        ...UNPAID,
        paidMeasured: true,
        bar: { earned: 4, earnedPaid: 3, paidOnly: 2, neither: 3 },
        spend: { overlap: [], matched: [{ currencyCode: 'USD', amount: 1 }], unmatched: [] },
      });
      expect(container.querySelector('[data-slot="ads-spend"]')).toBeNull();
    });
  });

  it('says so when the Overview can’t be read', async () => {
    await render(new Error('Ads Overview: 500'));
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(
      "The Overview couldn't be read. Reload the page to try again.",
    );
  });
});
