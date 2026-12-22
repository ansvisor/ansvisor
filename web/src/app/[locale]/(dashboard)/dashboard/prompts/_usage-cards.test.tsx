import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../messages/en.json';
import type { PromptUsageSummary } from '@/lib/prompt-usage-summary';
import { getPromptUsage, isPromptLimitReached } from '@/lib/prompt-usage';
import {
  PromptUsageCards,
  countByStatus,
  locationQuotaFromUsage,
  locationsLeftOnPlan,
  locationsWarning,
  planEnded,
  matchesStatusFilter,
  newFirst,
  planUsageHref,
  promptStatus,
  type PromptUsageState,
} from './_usage-cards';

(
  globalThis as typeof globalThis & {
    IS_REACT_ACT_ENVIRONMENT: boolean;
  }
).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('@/i18n/navigation', () => ({
  Link: ({ children, ...props }: React.ComponentProps<'a'>) => <a {...props}>{children}</a>,
}));

const summary = (over: Partial<PromptUsageSummary> = {}): PromptUsageSummary => ({
  plan: { key: 'starter', name: 'Starter plan', locationLimit: 50, cta: 'upgrade_growth' },
  brand: { active: 44, paused: 2, total: 46 },
  account: { activePrompts: 44, brands: 1, locationsUsed: 46 },
  updatedAt: '2026-10-15T09:00:00.000Z',
  ...over,
});

let container: HTMLDivElement;
let root: Root;
const onFilter = vi.fn();
const onRetry = vi.fn();
const onHide = vi.fn();

function render(state: PromptUsageState, newCount = 0) {
  // Added an hour before the provider's clock, so they read as New.
  const prompts = Array.from({ length: newCount }, () => ({
    isActive: true,
    createdAt: '2026-10-15T08:00:00.000Z',
  }));
  act(() => {
    root.render(
      <NextIntlClientProvider
        locale="en"
        messages={messages}
        timeZone="UTC"
        now={new Date('2026-10-15T09:00:10.000Z')}
      >
        <PromptUsageCards
          state={state}
          brandName="Acme Coffee"
          prompts={prompts}
          filter="tracked"
          onFilter={onFilter}
          onRetry={onRetry}
          onHide={onHide}
        />
      </NextIntlClientProvider>,
    );
  });
}

const values = () =>
  [...container.querySelectorAll('.text-2xl')].map((el) => el.textContent?.trim());
const button = (text: string) =>
  [...container.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)!;

beforeEach(() => {
  vi.clearAllMocks();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('PromptUsageCards', () => {
  it('shows the five numbers with the plan, and turns amber from 90% of the limit', () => {
    render({ status: 'ready', usage: summary() });

    expect(values()).toEqual(['44', '46', '44', '46 / 50', '4']);
    expect(container.textContent).toContain('Starter plan');
    expect(container.textContent).toContain('of 50 on Starter');
    expect(container.textContent).toContain('Counts updated just now');
    expect(container.querySelectorAll('.text-2xl')[4].className).toContain('text-amber-600');
    const upgrade = [...container.querySelectorAll('a')].find(
      (a) => a.textContent === 'Upgrade to Growth',
    );
    expect(upgrade?.getAttribute('href')).toBe('/dashboard/settings?tab=billing');
  });

  it('marks an account over its limit after a downgrade, with no slots left', () => {
    render({
      status: 'ready',
      usage: summary({ account: { activePrompts: 60, brands: 1, locationsUsed: 64 } }),
    });

    expect(values().slice(3)).toEqual(['64 / 50', '0']);
    expect(container.textContent).toContain('over limit');
  });

  it('says an ended plan has ended, with no slots left and Choose a plan', () => {
    render({
      status: 'ready',
      usage: summary({
        plan: {
          key: 'growth',
          name: 'Growth plan',
          locationLimit: 200,
          cta: 'choose_plan',
          ended: true,
        },
      }),
    });

    expect(values().slice(3)).toEqual(['46 / 200', '0']);
    expect(container.textContent).toContain('Growth plan · ended');
    expect(container.textContent).toContain('Your Growth plan has ended · Choose a plan');
    expect(container.textContent).not.toContain('Starter');
    const choose = [...container.querySelectorAll('a')].find(
      (a) => a.textContent === 'Choose a plan',
    );
    expect(choose).toBeDefined();
  });

  it('asks an Enterprise account to contact us, against the limit set for it', () => {
    render({
      status: 'ready',
      usage: summary({
        plan: { key: 'enterprise', name: 'Enterprise plan', locationLimit: 1000, cta: 'contact' },
        brand: { active: 702, paused: 7, total: 709 },
        account: { activePrompts: 1248, brands: 3, locationsUsed: 781 },
      }),
    });

    expect(values()).toEqual(['702', '709', '1,248', '781 / 1,000', '219']);
    expect(container.textContent).toContain('across 3 brands');
    const contact = [...container.querySelectorAll('a')].find(
      (a) => a.textContent === 'Contact us',
    );
    expect(contact?.getAttribute('target')).toBe('_blank');
  });

  it('names an agency contract plan (00618) in place of Enterprise', () => {
    render({
      status: 'ready',
      usage: summary({
        plan: {
          key: 'enterprise',
          name: 'Enterprise plan',
          contractPlan: 'agency_10',
          locationLimit: 1000,
          cta: 'contact',
        },
        brand: { active: 40, paused: 0, total: 40 },
        account: { activePrompts: 120, brands: 4, locationsUsed: 300 },
      }),
    });
    expect(container.textContent).toContain('Agency 10 plan');
    expect(container.textContent).not.toContain('Enterprise');
  });

  it('says Unlimited on self-hosted, with no plan page to link to', () => {
    render({
      status: 'ready',
      usage: summary({
        plan: { key: 'self_hosted', name: 'Self-Hosted plan', locationLimit: null, cta: null },
        account: { activePrompts: 57, brands: 1, locationsUsed: 74 },
      }),
    });

    expect(values().slice(3)).toEqual(['74', 'Unlimited']);
    expect(container.querySelector('[role=progressbar]')).toBeNull();
    expect(container.textContent).not.toContain('Plan & usage');
  });

  it('filters the table from the brand cards', () => {
    render({ status: 'ready', usage: summary() });

    act(() => button('Total prompts').click());
    expect(onFilter).toHaveBeenLastCalledWith('all');
    act(() => button('2 paused').click());
    expect(onFilter).toHaveBeenLastCalledWith('paused');
    // Active prompts counts the new ones too, so it shows them all.
    act(() => button('Active prompts').click());
    expect(onFilter).toHaveBeenLastCalledWith('tracked');
  });

  it('notes the new prompts the Active card counts, and filters to them', () => {
    render({ status: 'ready', usage: summary() });
    expect(container.textContent).not.toContain('new');

    render({ status: 'ready', usage: summary() }, 3);
    expect(values()[0]).toBe('44');
    expect(container.textContent).toContain('3 new · 2 paused · being tracked now');
    act(() => button('3 new').click());
    expect(onFilter).toHaveBeenLastCalledWith('new');
  });

  it('leaves the prompts waiting (plan full) out of the paused count, as they have a filter', () => {
    const waiting = { isActive: false, createdAt: '2026-10-01T00:00:00.000Z', waitingSince: 'x' };
    act(() => {
      root.render(
        <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
          <PromptUsageCards
            state={{
              status: 'ready',
              usage: summary({ brand: { active: 44, paused: 3, total: 47 } }),
            }}
            brandName="Acme Coffee"
            prompts={[waiting, waiting]}
            filter="tracked"
            onFilter={onFilter}
            onRetry={onRetry}
            onHide={onHide}
          />
        </NextIntlClientProvider>,
      );
    });
    expect(container.textContent).toContain('1 paused · being tracked now');
  });

  it('shows dashes and a retry when the counts fail to load', () => {
    render({ status: 'error' });

    expect(values()).toEqual(['–', '–', '–', '–', '–']);
    act(() => button("Couldn't load the counts · Retry").click());
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it("falls back to the server's plan name for a plan this bundle doesn't know", () => {
    render({
      status: 'ready',
      usage: summary({
        plan: { key: 'team' as never, name: 'Team plan', locationLimit: 500, cta: 'contact' },
      }),
    });

    expect(container.textContent).toContain('Team plan');
    expect(container.textContent).toContain('of 500 on Team plan');
  });

  it('is a labelled panel with no title bar, and Hide folds it away', () => {
    render({ status: 'ready', usage: summary() });
    const panel = container.querySelector('section')!;
    expect(panel.getAttribute('aria-label')).toBe('Prompt usage');
    // The Tracked Prompts bar is gone: its Plan & usage and Show are in the page's "…" menu.
    expect(container.querySelector('h2')).toBeNull();
    expect(container.textContent).not.toContain('Every tracked prompt for this brand');
    expect([...container.querySelectorAll('a')].map((a) => a.textContent)).not.toContain(
      'Plan & usage',
    );
    act(() => button('Hide').click());
    expect(onHide).toHaveBeenCalledOnce();
  });

  it('shows skeletons, not zeros, while loading', () => {
    render({ status: 'loading' });

    expect(values()).toEqual([]);
    expect(container.querySelectorAll('[data-slot=skeleton]').length).toBeGreaterThan(0);
  });
});

describe("the menu's Plan & usage and Show usage", () => {
  it('links Plan & usage to billing once the counts are read, and never on self-hosted', () => {
    expect(planUsageHref({ status: 'ready', usage: summary() })).toBe(
      '/dashboard/settings?tab=billing',
    );
    expect(planUsageHref({ status: 'loading' })).toBeUndefined();
    expect(planUsageHref({ status: 'error' })).toBeUndefined();
    expect(
      planUsageHref({
        status: 'ready',
        usage: summary({
          plan: { key: 'self_hosted', name: 'Self-Hosted plan', locationLimit: null, cta: null },
        }),
      }),
    ).toBeUndefined();
  });

  it('says when the prompt locations are nearly or fully used', () => {
    expect(locationsWarning({ status: 'ready', usage: summary() })).toEqual({
      used: 46,
      limit: 50,
      tone: 'warning',
    });
    expect(
      locationsWarning({
        status: 'ready',
        usage: summary({ account: { activePrompts: 50, brands: 1, locationsUsed: 52 } }),
      }),
    ).toEqual({ used: 52, limit: 50, tone: 'full' });
  });

  it('says nothing well under the limit, with no limit, or before the counts are read', () => {
    expect(
      locationsWarning({
        status: 'ready',
        usage: summary({ account: { activePrompts: 10, brands: 1, locationsUsed: 10 } }),
      }),
    ).toBeNull();
    expect(
      locationsWarning({
        status: 'ready',
        usage: summary({
          plan: { key: 'self_hosted', name: 'Self-Hosted', locationLimit: null, cta: null },
        }),
      }),
    ).toBeNull();
    expect(locationsWarning({ status: 'loading' })).toBeNull();
  });

  it('says the plan ended instead of a count against Starter’s limit', () => {
    // A Growth trial that ended: Stripe's webhook leaves the plan as Starter,
    // so its 73 locations would read as 73 / 50.
    const ended = summary({
      plan: {
        key: 'starter',
        name: 'Starter plan',
        locationLimit: 50,
        cta: 'upgrade_growth',
        ended: true,
      },
      account: { activePrompts: 73, brands: 1, locationsUsed: 73 },
    });
    expect(locationsWarning({ status: 'ready', usage: ended })).toBeNull();
    expect(planEnded({ status: 'ready', usage: ended })).toBe(true);
    expect(planEnded({ status: 'ready', usage: summary() })).toBe(false);
    expect(planEnded({ status: 'loading' })).toBe(false);
  });
});

describe('the prompt locations left on the plan, under the title', () => {
  it("counts what the plan's limit leaves, and 0 when full or over", () => {
    expect(locationsLeftOnPlan({ status: 'ready', usage: summary() })).toBe(4);
    expect(
      locationsLeftOnPlan({
        status: 'ready',
        usage: summary({ account: { activePrompts: 50, brands: 1, locationsUsed: 52 } }),
      }),
    ).toBe(0);
  });

  it('says nothing with no limit, once the plan ended, or before the counts are read', () => {
    expect(
      locationsLeftOnPlan({
        status: 'ready',
        usage: summary({
          plan: { key: 'self_hosted', name: 'Self-Hosted', locationLimit: null, cta: null },
        }),
      }),
    ).toBeNull();
    expect(
      locationsLeftOnPlan({
        status: 'ready',
        usage: summary({
          plan: {
            key: 'starter',
            name: 'Starter plan',
            locationLimit: 50,
            cta: 'choose_plan',
            ended: true,
          },
        }),
      }),
    ).toBeNull();
    expect(locationsLeftOnPlan({ status: 'loading' })).toBeNull();
    expect(locationsLeftOnPlan({ status: 'error' })).toBeNull();
  });
});

describe('locationQuotaFromUsage', () => {
  it('gives the Add Prompt dialog the same limit and usage as the cards', () => {
    expect(locationQuotaFromUsage(summary())).toEqual({
      maxPrompts: 50,
      used: 46,
      planId: 'starter',
      planName: 'Starter',
      maxDailyRuns: 1,
    });
    expect(
      locationQuotaFromUsage(
        summary({
          plan: { key: 'self_hosted', name: 'Self-Hosted plan', locationLimit: null, cta: null },
        }),
      ).maxPrompts,
    ).toBe(-1);
  });

  it('leaves no slot to the Add Prompt dialog and bulk import once the plan has ended', () => {
    const ended = (locationLimit: number | null) =>
      locationQuotaFromUsage(
        summary({
          plan: {
            key: 'growth',
            name: 'Growth plan',
            locationLimit,
            cta: 'choose_plan',
            ended: true,
          },
        }),
      );

    // Limited or not, nothing can be added until a plan is chosen again.
    for (const quota of [ended(200), ended(null)]) {
      expect(quota).toMatchObject({ used: 46, planId: 'growth', planName: 'Growth' });
      const usage = getPromptUsage(quota.used, quota.maxPrompts);
      expect(usage.remaining).toBe(0);
      expect(isPromptLimitReached(usage)).toBe(true);
    }
  });
});

describe('the table status filter', () => {
  const now = Date.parse('2026-10-17T12:00:00.000Z');
  const old = '2026-10-01T09:00:00.000Z';
  const rows = [
    { isActive: true, createdAt: old },
    { isActive: true, createdAt: old },
    { isActive: true, createdAt: '2026-10-17T08:00:00.000Z' },
    { isActive: false, createdAt: old },
  ];

  it('opens on tracked rows, new ones included, and counts each filter for the title', () => {
    expect(rows.filter((r) => matchesStatusFilter(r, 'tracked', now))).toHaveLength(3);
    expect(rows.filter((r) => matchesStatusFilter(r, 'active', now))).toHaveLength(2);
    expect(rows.filter((r) => matchesStatusFilter(r, 'new', now))).toHaveLength(1);
    expect(rows.filter((r) => matchesStatusFilter(r, 'paused', now))).toHaveLength(1);
    expect(rows.filter((r) => matchesStatusFilter(r, 'all', now))).toHaveLength(4);
    expect(countByStatus(rows, now)).toEqual({
      tracked: 3,
      active: 2,
      new: 1,
      paused: 1,
      waiting: 0,
      all: 4,
    });
  });

  it('reads a prompt waiting (plan full) as Waiting, apart from the paused and the tracked', () => {
    const waiting = { isActive: false, createdAt: old, waitingSince: '2026-10-17T09:00:00.000Z' };
    expect(promptStatus(waiting, now)).toBe('waiting');
    expect(promptStatus({ ...waiting, waitingSince: null }, now)).toBe('paused');
    const all = [...rows, waiting];
    expect(all.filter((r) => matchesStatusFilter(r, 'waiting', now))).toEqual([waiting]);
    expect(all.filter((r) => matchesStatusFilter(r, 'paused', now))).toHaveLength(1);
    expect(all.filter((r) => matchesStatusFilter(r, 'tracked', now))).toHaveLength(3);
    expect(countByStatus(all, now)).toMatchObject({ tracked: 3, paused: 1, waiting: 1, all: 5 });
  });

  it('reads a tracked prompt as New for its first 24 hours', () => {
    const at = (createdAt: string, isActive = true) => promptStatus({ isActive, createdAt }, now);
    expect(at('2026-10-17T11:59:00.000Z')).toBe('new');
    expect(at('2026-10-16T12:00:01.000Z')).toBe('new');
    expect(at('2026-10-16T12:00:00.000Z')).toBe('active');
    expect(at(old)).toBe('active');
    // Paused wins: a prompt paused on its first day isn't tracked, so it isn't New.
    expect(at('2026-10-17T11:00:00.000Z', false)).toBe('paused');
  });

  it('leads the default order with the new prompts, newest first', () => {
    const row = (id: string, createdAt: string, isActive = true) => ({ id, isActive, createdAt });
    const sorted = [
      row('best', old),
      row('earlier-today', '2026-10-17T08:00:00.000Z'),
      row('paused-today', '2026-10-17T10:00:00.000Z', false),
      row('good', old),
      row('just-now', '2026-10-17T11:30:00.000Z'),
    ];
    expect(newFirst(sorted, now).map((r) => r.id)).toEqual([
      'just-now',
      'earlier-today',
      'best',
      'paused-today',
      'good',
    ]);
  });
});

describe('tracking slots per platform (00564)', () => {
  it('shows each platform’s slots, amber near full and red when full, with Add slots', () => {
    render({
      status: 'ready',
      usage: summary({
        plan: { key: 'growth', name: 'Growth plan', locationLimit: 300, cta: 'add_more' },
        slots: [
          { platform: 'chatgpt-web', used: 120, limit: 250 },
          { platform: 'gemini-web', used: 230, limit: 250 },
          { platform: 'claude-web', used: 300, limit: 300 },
        ],
      }),
    });
    const meters = container.querySelector('[data-slot="slot-meters"]')!;
    expect(meters.textContent).toContain('Slots');
    expect(meters.textContent).toContain('ChatGPT120 / 250');
    expect(meters.querySelector('a')?.getAttribute('href')).toContain('#plan-add-ons');
    const tone = (platform: string) =>
      meters.querySelector(`[data-platform="${platform}"] .tabular-nums`)!.className;
    expect(tone('chatgpt-web')).not.toMatch(/amber|red/);
    expect(tone('gemini-web')).toMatch(/amber/);
    expect(tone('claude-web')).toMatch(/red/);
  });

  it('shows no meters on a plan without slots', () => {
    render({ status: 'ready', usage: summary() });
    expect(container.querySelector('[data-slot="slot-meters"]')).toBeNull();
  });
});
