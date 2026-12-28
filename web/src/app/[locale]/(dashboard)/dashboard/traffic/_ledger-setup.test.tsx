import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../messages/en.json';
import { CHOOSE_PLAN_HREF } from '@/components/providers/upgrade-gate';
import type { SourceState } from '@/lib/actions/integrations';
import type { ConversionSetup } from '@/lib/conversion-setup';
import { conversionsSettingsPath } from '@/lib/brand-path';
import type { LedgerSetupRead } from '@/lib/ledger-setup';
import { HUBSPOT_SETTINGS_PATH } from '@/lib/traffic-sources';

/**
 * AI Traffic › Revenue ledger with nothing in the range (conversion setup,
 * part 4; mockup conversion-setup-1213 §1): the five ways of filling it,
 * each with its line, its state from the database's answer and its button,
 * then how many are set up; the buttons for admins and managers only.
 * HubSpot waits under Other ways until set up; once a way is set up the card
 * opens as one line; × hides it (ledger-setup-card, 22 Dec 2026).
 */

const getLedgerSetup = vi.fn();
vi.mock('@/lib/actions/traffic', () => ({}));
vi.mock('@/lib/traffic-reads', () => ({
  getLedgerSetup: (...args: unknown[]) => getLedgerSetup(...args),
}));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, ...props }: { href: string }) => <a href={href} {...props} />,
}));
const connect = vi.fn();
vi.mock('@/hooks/use-integration-connect', () => ({
  useIntegrationConnect: () => ({ connecting: false, connect }),
}));
const gate = vi.hoisted(() => ({ allowed: true }));
vi.mock('@/hooks/use-feature-gate', () => ({
  useFeatureGate: () => ({ canUse: () => gate.allowed, requiredPlanFor: () => 'Growth' }),
}));
const role = vi.hoisted(() => ({ canManage: true, canAdmin: true }));
vi.mock('@/hooks/use-user-role', () => ({ useUserRole: () => role }));

const { LedgerSetupCard, LedgerSetupMenu } = await import('./_ledger-setup');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const BRAND = '33333333-3333-3333-3333-333333333333';
const NOT_CONNECTED: SourceState = {
  configured: true,
  connected: false,
  mapped: false,
  firstDataAt: null,
  lastDataAt: null,
  property: null,
};
const CONNECTED: SourceState = {
  configured: true,
  connected: true,
  mapped: true,
  firstDataAt: '2026-09-01T06:00:00Z',
  lastDataAt: '2026-12-11T06:00:00Z',
  property: '123',
};

const facts = (sources: Partial<ConversionSetup['sources']> = {}): ConversionSetup => {
  const all = {
    conversions: false,
    google_analytics: false,
    hubspot: false,
    shopify: false,
    ...sources,
  };
  return {
    firstVisitAt: '2026-11-20T00:00:00Z',
    visits7d: 30,
    sources: all,
    ready: Object.values(all).some(Boolean),
  };
};
const read = (over: Partial<LedgerSetupRead> = {}): LedgerSetupRead => ({
  facts: facts(),
  tagSeenAt: null,
  thankYouPages: 0,
  ...over,
});

let container: HTMLDivElement;
let root: Root;

const onHide = vi.fn();

async function render({
  ga = NOT_CONNECTED as SourceState | null,
  conversionsEnabled = false,
  visits = 131 as number | null,
  hidden = false as boolean | null,
}: {
  ga?: SourceState | null;
  conversionsEnabled?: boolean;
  visits?: number | null;
  hidden?: boolean | null;
} = {}) {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <LedgerSetupCard
          brandId={BRAND}
          rangeLabel="last 30 days"
          visits={visits}
          ga={ga}
          canConnect={role.canManage}
          onConnected={() => {}}
          conversionsEnabled={conversionsEnabled}
          hidden={hidden}
          onHide={onHide}
        />
      </NextIntlClientProvider>,
    );
  });
}

const $ = (selector: string) => container.querySelector<HTMLElement>(selector);
const $$ = (selector: string) => [...container.querySelectorAll<HTMLElement>(selector)];
const text = (selector: string) => $(selector)?.textContent ?? '';
const row = (id: string) => $(`[data-way="${id}"]`)!;
const rowText = (id: string, slot: string) =>
  row(id).querySelector(`[data-slot="${slot}"]`)?.textContent ?? '';
const href = (id: string) => row(id).querySelector('a')?.getAttribute('href') ?? null;
const click = async (selector: string) => act(async () => $(selector)!.click());
/** Opens the card from its one line, and Other ways, so every way shows. */
async function openAll() {
  if ($('[data-slot="ledger-setup-open"]')) await click('[data-slot="ledger-setup-open"]');
  if ($('[data-slot="ledger-other-toggle"]')?.getAttribute('aria-expanded') === 'false')
    await click('[data-slot="ledger-other-toggle"]');
}

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  gate.allowed = true;
  role.canManage = true;
  role.canAdmin = true;
  connect.mockReset();
  onHide.mockReset();
  getLedgerSetup.mockReset().mockResolvedValue(read());
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

describe('LedgerSetupCard', () => {
  it('lists the four ways a brand can set up now, the two with no code first, and HubSpot under Other ways', async () => {
    await render();
    expect(getLedgerSetup).toHaveBeenCalledWith(BRAND);
    expect($('[data-slot="ledger-empty"]')?.dataset.state).toBe('open');
    expect(text('[data-slot="ledger-empty-title"]')).toBe(
      'Fill your revenue ledger: 2 ways need no code',
    );
    expect(text('[data-slot="ledger-empty-body"]')).toBe(
      '131 visits came from AI assistants in last 30 days. Set up one way to see which of them became customers.',
    );
    expect($$('[data-way]').map((li) => li.dataset.way)).toEqual([
      'google_analytics',
      'thank_you_page',
      'forms',
      'shopify',
    ]);
    // None set up: nothing to collapse, only ×.
    expect($('[data-slot="ledger-setup-collapse"]')).toBeNull();
    const toggle = $('[data-slot="ledger-other-toggle"]')!;
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(toggle.textContent).toBe('Other ways (1)· HubSpot deals');
    await click('[data-slot="ledger-other-toggle"]');
    expect($('[data-slot="ledger-other-toggle"]')?.getAttribute('aria-expanded')).toBe('true');
    expect($$('[data-way]').map((li) => li.dataset.way)).toEqual([
      'google_analytics',
      'thank_you_page',
      'forms',
      'shopify',
      'hubspot',
    ]);
    expect(
      $$('[data-way] [data-slot="no-code"]').map((el) => el.closest('li')?.dataset.way),
    ).toEqual(['google_analytics', 'thank_you_page']);

    expect(rowText('google_analytics', 'way-state')).toBe('Not connected');
    expect(row('google_analytics').querySelector('button')?.textContent).toBe(
      'Connect Google Analytics',
    );
    await act(async () => row('google_analytics').querySelector('button')!.click());
    expect(connect).toHaveBeenCalledTimes(1);

    expect(rowText('thank_you_page', 'way-line')).toBe(
      'Type the address of the page that opens after a form or an order. Needs conversions on.',
    );
    expect(rowText('thank_you_page', 'way-state')).toBe('Not set up');
    expect(href('thank_you_page')).toBe(conversionsSettingsPath(BRAND));
    expect(row('thank_you_page').querySelector('a')?.textContent).toBe('Add a page');

    expect(rowText('forms', 'way-state')).toBe('Off');
    expect(row('forms').querySelector('a')?.textContent).toBe('Turn on and copy the tag');
    expect(href('forms')).toBe(conversionsSettingsPath(BRAND));
    expect(rowText('shopify', 'way-state')).toBe('Off');
    expect(href('shopify')).toBe(conversionsSettingsPath(BRAND));

    expect(rowText('hubspot', 'way-state')).toBe('Not connected');
    expect(href('hubspot')).toBe(HUBSPOT_SETTINGS_PATH);

    // Why one way is enough sits behind its (i).
    expect(text('[data-slot="ledger-setup-progress"]')).toBe(
      '0 of 5 set upOne way is enough: more than one never counts the same customer twice.',
    );
    expect(
      $('[data-slot="ledger-setup-progress"] [data-slot="info-tip"]')?.getAttribute('aria-label'),
    ).toBe('Why one way is enough');
    expect($('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('0');
    expect(container.textContent).not.toContain('Admins and managers set these up');
  });

  it('ticks the ways the database says are ready, and counts them', async () => {
    getLedgerSetup.mockResolvedValue(
      read({ facts: facts({ google_analytics: true, conversions: true }), thankYouPages: 1 }),
    );
    await render({ ga: CONNECTED, conversionsEnabled: true });
    await openAll();
    expect(text('[data-slot="ledger-empty-title"]')).toBe(
      'No orders, forms or deals from AI visits in last 30 days',
    );
    expect(rowText('google_analytics', 'way-state')).toBe('Set up');
    expect(row('google_analytics').querySelector('a, button')).toBeNull();
    expect(rowText('thank_you_page', 'way-line')).toBe('1 page counts conversions with no code.');
    expect(rowText('forms', 'way-state')).toBe('Set up');
    expect(row('forms').dataset.state).toBe('ready');
    // The tag's own events and embedded forms (00619) are stored conversions too.
    expect(rowText('forms', 'way-line')).toBe(
      'Forms, embedded forms, the purchases your site sends to Google Analytics and its conversion calls count as they come in.',
    );
    expect(rowText('shopify', 'way-state')).toBe('Not set up');
    expect(row('shopify').querySelector('a')?.textContent).toBe('Copy the pixel');
    // One way is enough: no bar at 3 of 5 that reads as unfinished.
    expect(text('[data-slot="ledger-setup-progress"]')).toBe(
      '3 ways set upOne way is enough: more than one never counts the same customer twice.',
    );
    expect($('[role="progressbar"]')).toBeNull();
  });

  it('says one way is set up, with no bar at 1 of 5', async () => {
    getLedgerSetup.mockResolvedValue(read({ facts: facts({ google_analytics: true }) }));
    await render({ ga: CONNECTED });
    await openAll();
    expect(text('[data-slot="ledger-setup-progress"]')).toBe(
      '1 way set upOne way is enough: more than one never counts the same customer twice.',
    );
    expect($('[role="progressbar"]')).toBeNull();
  });

  it('says when the tag is on the site and waits for the first form', async () => {
    getLedgerSetup.mockResolvedValue(read({ tagSeenAt: '2026-12-12T09:00:00Z', thankYouPages: 2 }));
    await render({ ga: CONNECTED, conversionsEnabled: true });
    await openAll();
    expect(rowText('google_analytics', 'way-state')).toBe('Waiting');
    expect(rowText('google_analytics', 'way-line')).toContain(
      'no key event from an AI session yet',
    );
    expect(rowText('forms', 'way-state')).toBe('Waiting');
    expect(rowText('forms', 'way-line')).toBe(
      'The tag is on your site: waiting for the first form, purchase or conversion call from an AI visitor.',
    );
    expect(row('forms').querySelector('a')?.textContent).toBe('Test it');
    expect(rowText('thank_you_page', 'way-line')).toBe(
      '2 pages are listed: waiting for an AI visitor to reach one.',
    );
  });

  it('locks HubSpot below its plan, with Upgrade for an admin', async () => {
    gate.allowed = false;
    await render();
    await openAll();
    expect(rowText('hubspot', 'way-state')).toBe('Growth plan');
    expect(rowText('hubspot', 'way-line')).toBe(
      'Deals of contacts who came from AI assistants, on Growth and above.',
    );
    expect(href('hubspot')).toBe(CHOOSE_PLAN_HREF);

    role.canAdmin = false;
    await render();
    await openAll();
    expect(href('hubspot')).toBeNull();
  });

  it('gives anyone but admins and managers the states, and who sets them up', async () => {
    role.canManage = false;
    role.canAdmin = false;
    await render();
    expect($$('[data-way] a, [data-way] button')).toHaveLength(0);
    expect(rowText('forms', 'way-state')).toBe('Off');
    expect(container.textContent).toContain('Admins and managers set these up in brand settings.');
  });

  it('points an unmapped Google Analytics to its property, with no Connect before it is known', async () => {
    await render({ ga: { ...CONNECTED, mapped: false } });
    expect(rowText('google_analytics', 'way-line')).toBe(
      'Connected, with no property picked for this brand yet.',
    );
    expect(href('google_analytics')).toBe(
      '/dashboard/settings/integrations?integration=google-analytics',
    );

    await render({ ga: null, visits: 0 });
    expect(row('google_analytics').querySelector('a, button')).toBeNull();
    expect(text('[data-slot="ledger-empty-body"]')).toBe(
      'Set up one way to see which AI visits become customers.',
    );
  });

  it('shows the ways without their state when it can’t be read', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    getLedgerSetup.mockRejectedValue(new Error('timeout'));
    await render();
    await openAll();
    expect($$('[data-way]')).toHaveLength(5);
    expect($('[data-slot="way-state"]')).toBeNull();
    expect($('[data-slot="ledger-setup-progress"]')).toBeNull();
    expect(container.textContent).toContain("Couldn't check what's set up right now.");
    expect(href('thank_you_page')).toBe(conversionsSettingsPath(BRAND));
  });

  it('lays a way out by the list’s width: stacked where narrow, beside its state from 512 px, as at 1024 px', async () => {
    await render();
    const li = row('forms');
    expect(li.className).toContain('flex-col');
    expect(li.className).toContain('@lg:flex-row');
    expect($('[data-slot="ledger-ways"]')?.className).toContain('@container');
    // The line takes the room left and wraps; the state and button keep theirs.
    expect((li.firstElementChild as HTMLElement).className).toContain('min-w-0 flex-1');
    expect((li.lastElementChild as HTMLElement).className).toContain('shrink-0');
    // Colored states carry their dark-theme color.
    expect(text('[data-slot="no-code"]')).toBe('No code');
    expect($('[data-slot="no-code"]')?.className).toContain('dark:text-emerald-400');
  });

  it('opens as one line once a way is set up, naming it, and opens the card on a click', async () => {
    getLedgerSetup.mockResolvedValue(read({ facts: facts({ google_analytics: true }) }));
    await render({ ga: CONNECTED });
    const card = $('[data-slot="ledger-empty"]')!;
    expect(card.dataset.state).toBe('slim');
    expect($$('[data-way]')).toHaveLength(0);
    expect(text('[data-slot="ledger-setup-open"]')).toBe(
      'Revenue ledger set up:Google Analytics key events· Other ways (4)',
    );
    expect($('[data-slot="ledger-setup-open"]')?.getAttribute('aria-expanded')).toBe('false');

    await click('[data-slot="ledger-setup-open"]');
    expect($('[data-slot="ledger-empty"]')?.dataset.state).toBe('open');
    expect($$('[data-way]').map((li) => li.dataset.way)).toEqual(['google_analytics']);
    expect(text('[data-slot="ledger-other-toggle"]')).toBe(
      'Other ways (4)· Thank-you page · Forms and the conversion call · Shopify orders · HubSpot deals',
    );

    await click('[data-slot="ledger-setup-collapse"]');
    expect($('[data-slot="ledger-empty"]')?.dataset.state).toBe('slim');
  });

  it('lists a connected HubSpot with the ways set up', async () => {
    getLedgerSetup.mockResolvedValue(read({ facts: facts({ hubspot: true }) }));
    await render();
    expect(text('[data-slot="ledger-setup-names"]')).toBe('HubSpot deals');
    await openAll();
    expect($$('[data-slot="ledger-ways"] [data-way]').map((li) => li.dataset.way)).toEqual([
      'hubspot',
    ]);
  });

  it('hides with ×, and draws nothing once hidden or a skeleton while that reads', async () => {
    await render();
    await click('[data-slot="ledger-setup-hide"]');
    expect(onHide).toHaveBeenCalledTimes(1);

    getLedgerSetup.mockResolvedValue(read({ facts: facts({ google_analytics: true }) }));
    await render({ ga: CONNECTED });
    await click('[data-slot="ledger-setup-hide"]');
    expect(onHide).toHaveBeenCalledTimes(2);

    await render({ hidden: true });
    expect(container.innerHTML).toBe('');
    await render({ hidden: null });
    expect($('[data-slot="ledger-empty"]')).toBeNull();
    expect($('[data-slot="skeleton"]')).not.toBeNull();
  });
});

describe('LedgerSetupMenu', () => {
  async function renderMenu(hidden: boolean | null) {
    const onShow = vi.fn();
    const hide = vi.fn();
    await act(async () => {
      root.render(
        <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
          <LedgerSetupMenu hidden={hidden} onShow={onShow} onHide={hide} />
        </NextIntlClientProvider>,
      );
    });
    return { onShow, hide };
  }
  const items = () => [...document.body.querySelectorAll<HTMLElement>('[role="menuitem"]')];

  it('shows the ways again once hidden, and hides them otherwise', async () => {
    const { onShow } = await renderMenu(true);
    const trigger = $('[data-slot="ledger-setup-menu"]')!;
    expect(trigger.getAttribute('aria-label')).toBe('More');
    await act(async () => trigger.click());
    expect(items().map((item) => item.textContent)).toEqual(['Show ways to track revenue']);
    await act(async () => items()[0].click());
    expect(onShow).toHaveBeenCalledTimes(1);

    await act(async () => root.unmount());
    root = createRoot(container);
    const { hide } = await renderMenu(false);
    await act(async () => $('[data-slot="ledger-setup-menu"]')!.click());
    expect(items().map((item) => item.textContent)).toEqual(['Hide ways to track revenue']);
    await act(async () => items()[0].click());
    expect(hide).toHaveBeenCalledTimes(1);
  });

  it('waits while the person’s choice reads', async () => {
    await renderMenu(null);
    expect($('[data-slot="ledger-setup-menu"]')?.hasAttribute('disabled')).toBe(true);
  });
});
