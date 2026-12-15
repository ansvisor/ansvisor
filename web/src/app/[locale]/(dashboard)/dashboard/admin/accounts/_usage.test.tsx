import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../../messages/en.json';
import { PLANS } from '@/config/plans';
import type { AccountDetail, AccountSummary, UsageFigures } from '@/lib/staff-accounts';

/**
 * The staff Accounts page's usage (00623): each account's AI answers, AI
 * uses and estimated cost in the list, the hand-made Enterprise view, the
 * Starter, Growth and Free trial tabs with each account's brands, and on an
 * account's page the usage card and each brand's row. And stopping the
 * whole account, or starting it again (00625).
 */

const accountStop = vi.hoisted(() => ({
  stop: vi.fn(async () => ({ ok: true as const })),
  start: vi.fn(async () => ({ ok: true as const })),
  setLimit: vi.fn(async () => ({ ok: true as const })),
}));
vi.mock('@/lib/actions/staff-accounts', () => ({
  assignContractPlan: vi.fn(),
  changeContractPlan: vi.fn(),
  removeContractPlan: vi.fn(),
  setAgencyPlans: vi.fn(),
  stopAccount: accountStop.stop,
  startAccount: accountStop.start,
  setPlanLimit: accountStop.setLimit,
}));
const stopBrand = vi.hoisted(() => vi.fn(async () => ({ ok: true as const })));
vi.mock('@/lib/actions/staff-brand-stop', () => ({ setBrandStopped: stopBrand }));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, ...props }: { href: string }) => <a href={href} {...props} />,
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

const { AccountsList } = await import('./_accounts-list');
const { AccountDetailView } = await import('./[id]/_account-detail');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const usage = (over: Partial<UsageFigures> = {}): UsageFigures => ({
  answers: 0,
  aiUses: 0,
  aiCostUsd: 0,
  contentDrafts: 0,
  opportunities: 0,
  siteAudits: 0,
  estCostUsd: 0,
  ...over,
});

const SUMMARY: AccountSummary = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'Example Trial',
  ownerEmail: 'owner@example.com',
  planId: 'enterprise',
  contractPlan: null,
  handMadeEnterprise: true,
  status: 'active',
  stoppedAt: null,
  subscriptionEndsAt: null,
  cancelAtPeriodEnd: false,
  brandsUsed: 2,
  brandLimit: 10,
  brandStates: [
    { id: 'b-one', name: 'Brand One', active: true, stoppedAt: null },
    { id: 'b-two', name: 'Brand Two', active: false, stoppedAt: null },
  ],
  noCardTrial: false,
  stripeCustomerId: null,
  agencyPlans: false,
  usage: usage({ answers: 12480, aiUses: 312, estCostUsd: 1234.4 }),
};

const DETAIL: AccountDetail = {
  ...SUMMARY,
  memberCount: 3,
  promptsUsed: 40,
  promptLimit: 100,
  limits: PLANS.enterprise.limits,
  planOverrides: null,
  brands: [
    {
      id: '22222222-2222-4222-8222-222222222222',
      name: 'Brand One',
      active: true,
      stoppedAt: null,
      usage: usage({ answers: 12000, aiUses: 300, contentDrafts: 4, estCostUsd: 1200 }),
    },
    {
      id: '33333333-3333-4333-8333-333333333333',
      name: 'Brand Two',
      active: false,
      stoppedAt: null,
      usage: usage({ answers: 480, siteAudits: 1, estCostUsd: 0.4 }),
    },
    {
      id: null,
      name: null,
      active: true,
      stoppedAt: null,
      usage: usage({ aiUses: 12, estCostUsd: 34 }),
    },
  ],
};

let container: HTMLDivElement;
let root: Root;

async function render(node: React.ReactNode) {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        {node}
      </NextIntlClientProvider>,
    );
  });
}

const $ = (selector: string) => container.querySelector<HTMLElement>(selector);
const $$ = (selector: string) => [...container.querySelectorAll<HTMLElement>(selector)];
const cells = (row: HTMLElement) => [...row.querySelectorAll('td')].map((td) => td.textContent);

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

describe('AccountsList', () => {
  it('shows each account’s answers, AI uses and estimated cost', async () => {
    await render(
      <AccountsList view="search" query="trial" accounts={[SUMMARY]} limit={20} hasRate />,
    );
    const headers = $$('th').map((th) => th.textContent);
    expect(headers).toEqual(
      expect.arrayContaining(['AI answers', 'AI uses', 'Est. cost', 'Brands']),
    );
    const row = $$('tbody tr')[0];
    expect(cells(row)[0]).toContain('Example Trial');
    expect(cells(row)[0]).toContain('owner@example.com');
    expect(cells(row)).toEqual(expect.arrayContaining(['12,480', '312', '$1,234']));
    expect($('form[role="search"]')).not.toBeNull();
    expect($('[aria-current="page"]')?.textContent).toBe('Search');
  });

  it('lists the hand-made Enterprise accounts without the search box', async () => {
    await render(<AccountsList view="handMade" query="" accounts={[]} limit={100} hasRate />);
    expect($('form[role="search"]')).toBeNull();
    expect($('[aria-current="page"]')?.getAttribute('href')).toBe(
      '/dashboard/admin/accounts?view=hand-made',
    );
    expect(container.textContent).toContain('The most costly in the last 30 days first.');
    expect(container.textContent).toContain('No account is on an Enterprise plan set up by hand.');
  });

  it('has a tab for every account on Starter, on Growth and in a free trial', async () => {
    await render(<AccountsList view="search" query="" accounts={null} limit={20} hasRate />);
    const tabs = $$('[data-slot="staff-account-views"] a').map((a) => [
      a.textContent,
      a.getAttribute('href'),
    ]);
    expect(tabs).toEqual([
      ['Search', '/dashboard/admin/accounts'],
      ['Hand-made Enterprise', '/dashboard/admin/accounts?view=hand-made'],
      ['Starter', '/dashboard/admin/accounts?view=starter'],
      ['Growth', '/dashboard/admin/accounts?view=growth'],
      ['Free trial', '/dashboard/admin/accounts?view=trial'],
    ]);
  });

  it('lists a tab’s accounts with their brands, a page at a time, without the search box', async () => {
    const trial: AccountSummary = {
      ...SUMMARY,
      planId: 'growth',
      handMadeEnterprise: false,
      status: 'trialing',
      noCardTrial: true,
      brandStates: [
        { id: 'b-one', name: 'Brand One', active: true, stoppedAt: null },
        { id: 'b-two', name: 'Brand Two', active: false, stoppedAt: null },
        { id: 'b-three', name: 'Brand Three', active: false, stoppedAt: '2026-12-14T10:00:00Z' },
      ],
    };
    await render(
      <AccountsList
        view="trial"
        query=""
        accounts={[trial]}
        limit={50}
        hasRate
        paging={{ page: 2, total: 120, pageSize: 50 }}
      />,
    );
    expect($('form[role="search"]')).toBeNull();
    expect($('[aria-current="page"]')?.textContent).toBe('Free trial');
    expect($('[data-slot="staff-plan-tab-intro"]')?.textContent).toBe(
      'Every account in its free trial, on Starter or Growth, the newest first, with its brands. 120 accounts.',
    );

    const row = $$('tbody tr')[0];
    expect(row.querySelector('[data-slot="staff-no-card"]')?.textContent).toBe('No card');
    const brands = [...row.querySelectorAll('[data-slot="staff-brand-names"] li')].map((li) => [
      li.getAttribute('data-state'),
      li.textContent,
    ]);
    expect(brands).toEqual([
      ['running', 'Brand One: Running'],
      ['paused', 'Brand Two: Paused by the customer'],
      ['stopped', 'Brand Three: Stopped by Ansvisor'],
    ]);

    const pages = $('[data-slot="staff-plan-tab-pages"]')!;
    expect(pages.textContent).toContain('51–100 of 120');
    expect($('[data-action="staff-plan-tab.previous"]')?.getAttribute('href')).toBe(
      '/dashboard/admin/accounts?view=trial&page=1',
    );
    expect($('[data-action="staff-plan-tab.next"]')?.getAttribute('href')).toBe(
      '/dashboard/admin/accounts?view=trial&page=3',
    );
    // A tab's page says its range, not the search's limit.
    expect(container.textContent).not.toContain('At most 50 results.');
  });

  it('says when a tab has no account, and has no pages for one page', async () => {
    await render(
      <AccountsList
        view="growth"
        query=""
        accounts={[]}
        limit={50}
        hasRate
        paging={{ page: 1, total: 0, pageSize: 50 }}
      />,
    );
    expect(container.textContent).toContain('No account is on Growth.');
    expect($('[data-slot="staff-plan-tab-pages"]')).toBeNull();
  });

  it('says there is no estimate when the server has no answer rate', async () => {
    const noRate = { ...SUMMARY, usage: usage({ answers: 5, estCostUsd: null }) };
    await render(
      <AccountsList view="search" query="trial" accounts={[noRate]} limit={20} hasRate={false} />,
    );
    expect($('[data-slot="staff-est-cost"]')?.textContent).toBe('—');
    expect(container.textContent).toContain('No answer rate is set on the server');
  });
});

describe('AccountDetailView', () => {
  it('shows the usage of the last 30 days, the estimate last', async () => {
    await render(<AccountDetailView account={DETAIL} changes={[]} />);
    const card = $('[data-slot="staff-usage"]')!;
    expect(card.textContent).toContain('Usage · last 30 days');
    expect(card.textContent).toContain('AI answers collected12,480');
    expect($('[data-slot="staff-usage-cost"]')?.textContent).toContain('$1,234');
  });

  it('lists each brand with its state, then what isn’t tied to a brand', async () => {
    await render(<AccountDetailView account={DETAIL} changes={[]} />);
    const rows = $$('[data-slot="staff-brands"] tbody tr');
    expect(rows.map((row) => cells(row)[0])).toEqual([
      'Brand One',
      'Brand Two',
      'Not tied to a brand (Chat, briefs)',
    ]);
    expect(cells(rows[0]).slice(1)).toEqual([
      'Running',
      '12,000',
      '300',
      '4',
      '0',
      '$1,200',
      'Stop',
    ]);
    expect(cells(rows[1]).slice(1)).toEqual([
      'Paused by the customer',
      '480',
      '0',
      '0',
      '1',
      '<$1',
      'Stop',
    ]);
    // What isn't tied to a brand has no state and nothing to stop.
    expect(cells(rows[2])[1]).toBe('');
    expect(cells(rows[2]).at(-1)).toBe('');
  });

  it('stops a brand after one question, and starts a stopped one again (00624)', async () => {
    stopBrand.mockClear();
    const stopped = {
      ...DETAIL,
      brands: [DETAIL.brands[0], { ...DETAIL.brands[1], stoppedAt: '2026-12-14T10:00:00Z' }],
    };
    await render(<AccountDetailView account={stopped} changes={[]} />);
    const rows = $$('[data-slot="staff-brands"] tbody tr');
    expect(cells(rows[1])[1]).toBe('Stopped by Ansvisor');
    expect(cells(rows[1]).at(-1)).toBe('Start again');

    await act(async () => rows[0].querySelector<HTMLButtonElement>('button')!.click());
    const dialog = () =>
      document.querySelector<HTMLElement>('[data-slot="staff-brand-stop-dialog"]');
    expect(dialog()?.textContent).toContain('Stop Brand One?');
    expect(dialog()?.textContent).toContain('The customer can’t resume it');
    const confirm = [...dialog()!.querySelectorAll('button')].find(
      (b) => b.textContent === 'Stop brand',
    )!;
    await act(async () => confirm.click());
    expect(stopBrand).toHaveBeenCalledWith(DETAIL.id, DETAIL.brands[0].id, true);

    await act(async () => rows[1].querySelector<HTMLButtonElement>('button')!.click());
    expect(dialog()?.textContent).toContain('Start Brand Two again?');
    const start = [...dialog()!.querySelectorAll('button')].find(
      (b) => b.textContent === 'Start again',
    )!;
    await act(async () => start.click());
    expect(stopBrand).toHaveBeenLastCalledWith(DETAIL.id, DETAIL.brands[1].id, false);
  });

  it('logs a brand stopped and started again', async () => {
    const change = (action: 'brand_stopped' | 'brand_started') => ({
      id: action,
      staffEmail: 'staff@ansvisor.example',
      action,
      details: { after: { brand_name: 'Brand Two' } },
      createdAt: '2026-12-14T10:00:00Z',
    });
    await render(
      <AccountDetailView
        account={DETAIL}
        changes={[change('brand_stopped'), change('brand_started')]}
      />,
    );
    expect(container.textContent).toContain('Stopped Brand Two');
    expect(container.textContent).toContain('Started Brand Two again');
  });
});

describe('stopping the whole account (00625)', () => {
  const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');
  const button = (label: string) =>
    [...dialog()!.querySelectorAll('button')].find((b) => b.textContent === label)!;

  async function type(text: string) {
    const input = document.querySelector<HTMLInputElement>('#staff-confirm-name')!;
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    await act(async () => {
      setValue.call(input, text);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
  }

  it('stops a running account once its name is typed', async () => {
    accountStop.stop.mockClear();
    await render(<AccountDetailView account={DETAIL} changes={[]} />);
    const card = $('[data-slot="staff-account-stop"]')!;
    expect(card.textContent).toContain('Only for an account Stripe doesn’t bill');

    await act(async () => $('[data-action="staff-account.stop"]')!.click());
    expect(dialog()?.textContent).toContain('Stop Example Trial?');
    expect(dialog()?.textContent).toContain('The account becomes read-only at once');
    expect(button('Stop account').disabled).toBe(true);
    await type('Example Trial');
    expect(button('Stop account').disabled).toBe(false);
    await act(async () => button('Stop account').click());
    expect(accountStop.stop).toHaveBeenCalledWith(DETAIL.id, 'Example Trial');
  });

  it('says a stopped account is stopped, and starts it again without its name', async () => {
    accountStop.start.mockClear();
    const stopped = { ...DETAIL, status: 'canceled', stoppedAt: '2026-12-14T10:00:00Z' };
    await render(<AccountDetailView account={stopped} changes={[]} />);
    expect(
      $('[data-slot="staff-subscription"] [data-slot="staff-account-stopped"]')?.textContent,
    ).toBe('Stopped by Ansvisor');
    expect($('[data-slot="staff-account-stopped-note"]')?.textContent).toContain(
      'Stopped by Ansvisor on Dec 14, 2026.',
    );
    expect($('[data-action="staff-account.stop"]')).toBeNull();

    await act(async () => $('[data-action="staff-account.start"]')!.click());
    expect(dialog()?.textContent).toContain('Start Example Trial again?');
    expect(document.querySelector('#staff-confirm-name')).toBeNull();
    await act(async () => button('Start again').click());
    expect(accountStop.start).toHaveBeenCalledWith(DETAIL.id);
  });

  it('offers no stop on an account that is read-only already', async () => {
    await render(<AccountDetailView account={{ ...DETAIL, status: 'canceled' }} changes={[]} />);
    expect($('[data-action="staff-account.stop"]')).toBeNull();
    expect($('[data-slot="staff-account-stop"]')?.textContent).toContain(
      'This account is read-only already',
    );
  });

  it('marks a stopped account in the list, and logs the stop and the start', async () => {
    await render(
      <AccountsList
        view="handMade"
        query=""
        accounts={[{ ...SUMMARY, status: 'canceled', stoppedAt: '2026-12-14T10:00:00Z' }]}
        limit={20}
        hasRate
      />,
    );
    expect($('[data-slot="staff-account-stopped"]')?.textContent).toBe('Stopped by Ansvisor');

    const change = (action: 'account_stopped' | 'account_started', status: string) => ({
      id: action,
      staffEmail: 'staff@ansvisor.example',
      action,
      details: {
        before: { subscription_status: action === 'account_stopped' ? status : 'canceled' },
        after: { subscription_status: action === 'account_stopped' ? 'canceled' : status },
      },
      createdAt: '2026-12-14T10:00:00Z',
    });
    await render(
      <AccountDetailView
        account={DETAIL}
        changes={[change('account_stopped', 'active'), change('account_started', 'active')]}
      />,
    );
    expect(container.textContent).toContain('Stopped the account (was active)');
    expect(container.textContent).toContain('Started the account again (active)');
  });
});

describe('custom limits (scale PR 8)', () => {
  const row = (key: string) => $(`[data-slot="staff-plan-limits"] tr[data-limit="${key}"]`)!;
  const button = (key: string, label: string) =>
    [...row(key).querySelectorAll('button')].find((b) => b.textContent === label)!;

  async function type(text: string) {
    const input = container.querySelector<HTMLInputElement>(
      '[data-slot="staff-plan-limits"] input',
    )!;
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    await act(async () => {
      setValue.call(input, text);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
  }

  it('shows each limit’s plan default, and this account’s own beside it', async () => {
    await render(
      <AccountDetailView
        account={{ ...DETAIL, planOverrides: { maxBrands: 4, maxPrompts: -1, allowedModels: [] } }}
        changes={[]}
      />,
    );
    expect(cells(row('maxBrands'))).toEqual(['Brands', '1', '4Custom', 'ChangeUse plan default']);
    expect(cells(row('maxPrompts'))).toEqual([
      'Prompts',
      '3,000',
      'UnlimitedCustom',
      'ChangeUse plan default',
    ]);
    expect(cells(row('maxPlatforms'))).toEqual(['AI platforms', '6', 'Plan default', 'Set']);
  });

  it('sets a limit, only a whole number in range, and gives one back to the plan', async () => {
    accountStop.setLimit.mockClear();
    await render(
      <AccountDetailView account={{ ...DETAIL, planOverrides: { maxBrands: 4 } }} changes={[]} />,
    );
    await act(async () => button('maxPrompts', 'Set').click());
    expect(row('maxPrompts').textContent).toContain('1 to 100,000');
    await type('100001');
    expect(button('maxPrompts', 'Save').disabled).toBe(true);
    await type('2.5');
    expect(button('maxPrompts', 'Save').disabled).toBe(true);
    await type('10000');
    await act(async () => button('maxPrompts', 'Save').click());
    expect(accountStop.setLimit).toHaveBeenCalledWith(DETAIL.id, 'maxPrompts', 10_000);

    await act(async () => button('maxBrands', 'Use plan default').click());
    expect(accountStop.setLimit).toHaveBeenLastCalledWith(DETAIL.id, 'maxBrands', null);
  });

  it('is only on an Enterprise contract set up by hand', async () => {
    await render(
      <AccountDetailView
        account={{ ...DETAIL, handMadeEnterprise: false, contractPlan: 'agency_10' }}
        changes={[]}
      />,
    );
    expect($('[data-slot="staff-plan-limits"]')).toBeNull();
  });

  it('logs a limit set and given back', async () => {
    const change = (before: number | null, after: number | null) => ({
      id: `${before}-${after}`,
      staffEmail: 'staff@ansvisor.example',
      action: 'plan_limit_changed' as const,
      details: { before: { maxPrompts: before }, after: { maxPrompts: after } },
      createdAt: '2026-12-15T10:00:00Z',
    });
    await render(
      <AccountDetailView account={DETAIL} changes={[change(null, 10_000), change(10_000, null)]} />,
    );
    expect(container.textContent).toContain('Changed Prompts from the plan default to 10,000');
    expect(container.textContent).toContain('Changed Prompts from 10,000 to the plan default');
  });
});
