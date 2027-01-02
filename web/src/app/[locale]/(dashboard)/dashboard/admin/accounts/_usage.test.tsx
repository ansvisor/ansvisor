import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { contractPlanOverrides } from '@/lib/agency-plans';
import messages from '../../../../../../../messages/en.json';
import { PLANS } from '@/config/plans';
import type { SsoConnectionState } from '@/lib/staff-sso';
import type {
  AccountDetail,
  AccountSummary,
  DailyRunsState,
  UsageFigures,
  WeeklyTrackingState,
} from '@/lib/staff-accounts';
import { AUTOMATION_JOBS, type AutomationJobs } from '@/lib/staff-automation';

/**
 * The staff Accounts page's usage (00623): each account's AI answers, AI
 * uses and estimated cost in the list, the hand-made Enterprise view, the
 * Starter, Growth and Free trial tabs with each account's brands, and on an
 * account's page the usage card and each brand's row. And stopping the
 * whole account, or starting it again (00625). And its automatic jobs (00631).
 */

const accountStop = vi.hoisted(() => ({
  stop: vi.fn(async () => ({ ok: true as const })),
  start: vi.fn(async () => ({ ok: true as const })),
  setLimit: vi.fn(async () => ({ ok: true as const })),
  setPlatforms: vi.fn(async () => ({ ok: true as const })),
}));
vi.mock('@/lib/actions/staff-accounts', () => ({
  assignContractPlan: vi.fn(),
  changeContractPlan: vi.fn(),
  removeContractPlan: vi.fn(),
  setAgencyPlans: vi.fn(),
  stopAccount: accountStop.stop,
  startAccount: accountStop.start,
  setPlanLimit: accountStop.setLimit,
  setPlanPlatforms: accountStop.setPlatforms,
}));
const stopBrand = vi.hoisted(() => vi.fn(async () => ({ ok: true as const })));
vi.mock('@/lib/actions/staff-brand-move', () => ({
  findAccountToMoveTo: vi.fn(),
  inviteAccountAdmin: vi.fn(),
  moveBrand: vi.fn(),
}));
vi.mock('@/lib/actions/staff-members', () => ({
  cancelAccountInvitation: vi.fn(),
  removeAccountMember: vi.fn(),
}));
vi.mock('@/lib/actions/staff-plan-offer', () => ({ savePlanOffer: vi.fn() }));
vi.mock('@/lib/actions/staff-account-access', () => ({ saveAccountAccess: vi.fn() }));
vi.mock('@/lib/actions/staff-brand-stop', () => ({ setBrandStopped: stopBrand }));
const saveAutomation = vi.hoisted(() => vi.fn(async () => ({ ok: true as const })));
vi.mock('@/lib/actions/staff-automation', () => ({ saveAutomationSettings: saveAutomation }));
const saveRuns = vi.hoisted(() =>
  vi.fn(async (): Promise<{ ok: true } | { ok: false; reason: 'plan' }> => ({ ok: true })),
);
vi.mock('@/lib/actions/staff-daily-runs', () => ({ saveDailyRuns: saveRuns }));
const saveWeekly = vi.hoisted(() => vi.fn(async () => ({ ok: true as const })));
vi.mock('@/lib/actions/staff-prompt-writing', () => ({ savePromptWriting: vi.fn() }));
const saveSimulation = vi.hoisted(() => vi.fn());
vi.mock('@/lib/actions/staff-simulation', () => ({ saveSimulationAllowance: saveSimulation }));
vi.mock('@/lib/actions/staff-weekly-tracking', () => ({ saveWeeklyTracking: saveWeekly }));
vi.mock('@/lib/actions/staff-pitch-projects', () => ({
  extendPitchProject: vi.fn(),
  endPitchProject: vi.fn(),
  deletePitchProject: vi.fn(),
}));
vi.mock('@/lib/actions/staff-sso', () => ({
  saveSsoConnection: vi.fn(),
  removeSsoConnection: vi.fn(),
}));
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
  promptsUsed: 40,
  promptLimit: 100,
  brandStates: [
    { id: 'b-one', name: 'Brand One', active: true, stoppedAt: null },
    { id: 'b-two', name: 'Brand Two', active: false, stoppedAt: null },
  ],
  noCardTrial: false,
  stripeCustomerId: null,
  agencyPlans: false,
  usage: usage({ answers: 12480, aiUses: 312, estCostUsd: 1234.4 }),
};

/** Runs per day off: no prompt on more than one run. */
const DAILY_RUNS: DailyRunsState = { allowance: 1, promptsOnMore: 0, extraLocations: 0 };
const WEEKLY: WeeklyTrackingState = { override: null, weeklyPrompts: 0, planLocations: 0 };
const SSO: SsoConnectionState = {
  allowed: false,
  configured: false,
  acsUrl: 'https://project.supabase.co/auth/v1/sso/saml/acs',
  entityId: 'https://project.supabase.co/auth/v1/sso/saml/metadata',
  connection: null,
};

const DETAIL: AccountDetail = {
  ...SUMMARY,
  memberCount: 3,
  limits: PLANS.enterprise.limits,
  planOverrides: null,
  brands: [
    {
      id: '22222222-2222-4222-8222-222222222222',
      name: 'Brand One',
      active: true,
      stoppedAt: null,
      prompts: 25,
      lastAnswerAt: '2026-12-28T10:00:00Z',
      usage: usage({ answers: 12000, aiUses: 300, contentDrafts: 4, estCostUsd: 1200 }),
    },
    {
      id: '33333333-3333-4333-8333-333333333333',
      name: 'Brand Two',
      active: false,
      stoppedAt: null,
      prompts: 15,
      lastAnswerAt: '2026-12-14T09:00:00Z',
      usage: usage({ answers: 480, siteAudits: 1, estCostUsd: 0.4 }),
    },
    {
      id: null,
      name: null,
      active: true,
      stoppedAt: null,
      prompts: 0,
      lastAnswerAt: null,
      usage: usage({ aiUses: 12, estCostUsd: 34 }),
    },
  ],
};

/** Every job on with no cap but these, and the Action Center's AI calls of the last 30 days. */
const automation = (over: Partial<AutomationJobs['settings']> = {}): AutomationJobs => ({
  settings: {
    ...(Object.fromEntries(
      AUTOMATION_JOBS.map((job) => [job, { enabled: true, monthlyCap: null }]),
    ) as AutomationJobs['settings']),
    ...over,
  },
  usage: Object.fromEntries(
    AUTOMATION_JOBS.map((job) => [
      job,
      job === 'action_center' ? { uses: 388, costUsd: 11.3 } : null,
    ]),
  ) as AutomationJobs['usage'],
  sentimentBrands: { total: 3, off: 0 },
});
const AUTOMATION = automation();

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
      ['Requests', '/dashboard/admin/requests'],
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
    await render(
      <AccountDetailView
        dailyRuns={DAILY_RUNS}
        weeklyTracking={WEEKLY}
        sso={SSO}
        automation={AUTOMATION}
        account={DETAIL}
        changes={[]}
      />,
    );
    const card = $('[data-slot="staff-usage"]')!;
    expect(card.textContent).toContain('Usage · last 30 days');
    expect(card.textContent).toContain('AI answers collected12,480');
    expect($('[data-slot="staff-usage-cost"]')?.textContent).toContain('$1,234');
  });

  it('lists each brand with its state, then what isn’t tied to a brand', async () => {
    await render(
      <AccountDetailView
        dailyRuns={DAILY_RUNS}
        weeklyTracking={WEEKLY}
        sso={SSO}
        automation={AUTOMATION}
        account={DETAIL}
        changes={[]}
      />,
    );
    const rows = $$('[data-slot="staff-brands"] tbody tr');
    expect(rows.map((row) => cells(row)[0])).toEqual([
      'Brand OneRunning',
      'Brand TwoPaused by the customer',
      'Not tied to a brand (Chat, briefs)',
    ]);
    expect(cells(rows[0]).slice(1)).toEqual([
      '25',
      '12,000last Dec 28, 2026',
      '300',
      '4',
      '0',
      '$1,200',
      'Hand overStop',
    ]);
    expect(cells(rows[1]).slice(1)).toEqual([
      '15',
      '480last Dec 14, 2026',
      '0',
      '0',
      '1',
      '<$1',
      'Hand overStop',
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
    await render(
      <AccountDetailView
        dailyRuns={DAILY_RUNS}
        weeklyTracking={WEEKLY}
        sso={SSO}
        automation={AUTOMATION}
        account={stopped}
        changes={[]}
      />,
    );
    const rows = $$('[data-slot="staff-brands"] tbody tr');
    expect(cells(rows[1])[0]).toContain('Stopped by AnsvisorDec 14, 2026');
    // What it cost was before it stopped: the date of its last answer, and the note, say so.
    expect(cells(rows[1])[2]).toBe('480last Dec 14, 2026');
    expect($$('[data-slot="staff-brands-note"]')[0].textContent).toContain('costs nothing now');
    expect(cells(rows[1]).at(-1)).toBe('Hand overStart again');

    await act(async () =>
      rows[0].querySelector<HTMLButtonElement>('[data-action="staff-brand.stop"]')!.click(),
    );
    const dialog = () =>
      document.querySelector<HTMLElement>('[data-slot="staff-brand-stop-dialog"]');
    expect(dialog()?.textContent).toContain('Stop Brand One?');
    expect(dialog()?.textContent).toContain('The customer can’t resume it');
    const confirm = [...dialog()!.querySelectorAll('button')].find(
      (b) => b.textContent === 'Stop brand',
    )!;
    await act(async () => confirm.click());
    expect(stopBrand).toHaveBeenCalledWith(DETAIL.id, DETAIL.brands[0].id, true);

    await act(async () =>
      rows[1].querySelector<HTMLButtonElement>('[data-action="staff-brand.start"]')!.click(),
    );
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
        dailyRuns={DAILY_RUNS}
        weeklyTracking={WEEKLY}
        sso={SSO}
        automation={AUTOMATION}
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
    await render(
      <AccountDetailView
        dailyRuns={DAILY_RUNS}
        weeklyTracking={WEEKLY}
        sso={SSO}
        automation={AUTOMATION}
        account={DETAIL}
        changes={[]}
      />,
    );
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
    await render(
      <AccountDetailView
        dailyRuns={DAILY_RUNS}
        weeklyTracking={WEEKLY}
        sso={SSO}
        automation={AUTOMATION}
        account={stopped}
        changes={[]}
      />,
    );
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
    await render(
      <AccountDetailView
        dailyRuns={DAILY_RUNS}
        weeklyTracking={WEEKLY}
        sso={SSO}
        automation={AUTOMATION}
        account={{ ...DETAIL, status: 'canceled' }}
        changes={[]}
      />,
    );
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
        dailyRuns={DAILY_RUNS}
        weeklyTracking={WEEKLY}
        sso={SSO}
        automation={AUTOMATION}
        account={DETAIL}
        changes={[change('account_stopped', 'active'), change('account_started', 'active')]}
      />,
    );
    expect(container.textContent).toContain('Stopped the account (was active)');
    expect(container.textContent).toContain('Started the account again (active)');
  });

  describe('Automatic jobs (00631)', () => {
    /** Types into an input as a person would, so React sees the change. */
    async function type(input: HTMLInputElement, value: string) {
      const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      await act(async () => {
        setValue?.call(input, value);
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
    }
    const jobRow = (job: string) => $(`[data-slot="staff-automation"] tr[data-job="${job}"]`)!;
    const save = () => act(async () => $('[data-action="staff-automation.save"]')!.click());

    it('lists the jobs with their usage, caps and switches', async () => {
      await render(
        <AccountDetailView
          dailyRuns={DAILY_RUNS}
          weeklyTracking={WEEKLY}
          sso={SSO}
          automation={automation({
            action_center: { enabled: true, monthlyCap: 150 },
            page_opportunities: { enabled: false, monthlyCap: null },
          })}
          account={DETAIL}
          changes={[]}
        />,
      );
      expect($('[data-slot="staff-automation"]')!.textContent).toContain(
        'Automatic jobsAI work that runs by itself for this account · last 30 days',
      );
      expect($$('[data-slot="staff-automation"] th').map((th) => th.textContent)).toEqual([
        'Job',
        'Runs',
        'AI uses',
        'Est. cost',
        'Monthly cap',
        'On',
      ]);
      expect(
        $$('[data-slot="staff-automation"] tbody tr').map((row) => row.getAttribute('data-job')),
      ).toEqual([...AUTOMATION_JOBS]);

      expect(cells(jobRow('action_center')).slice(0, 4)).toEqual([
        'Action Center',
        'Signal pass every night, then the tasks it runs',
        '388',
        '$11',
      ]);
      expect(jobRow('action_center').querySelector('input')?.value).toBe('150');
      // Usage that can't be told apart is a dash; a cap left empty says so.
      expect(cells(jobRow('brand_facts')).slice(2, 4)).toEqual(['—', '—']);
      expect(jobRow('brand_facts').querySelector('input')?.placeholder).toBe('No cap');
      expect(
        jobRow('page_opportunities').querySelector('[role="switch"]')?.getAttribute('aria-checked'),
      ).toBe('false');
      expect(cells(jobRow('demand_analysis'))[1]).toBe(
        'Every night and every 10 minutes, 2,000 prompts a night',
      );

      // Sentiment has a switch and no cap; Site Audit has both.
      expect(jobRow('sentiment').querySelector('a')?.getAttribute('href')).toBe(
        '/dashboard/admin/sentiment',
      );
      expect(jobRow('sentiment').querySelector('input')).toBeNull();
      expect(jobRow('sentiment').querySelector('[role="switch"]')).not.toBeNull();
      expect(jobRow('site_audit').querySelector('input')).not.toBeNull();
      expect(jobRow('site_audit').querySelector('[role="switch"]')).not.toBeNull();
      expect(jobRow('site_audit').textContent).toContain('audits the customer starts');
    });

    it('saves every job together, a switch and a cap at a time', async () => {
      saveAutomation.mockClear();
      await render(
        <AccountDetailView
          dailyRuns={DAILY_RUNS}
          weeklyTracking={WEEKLY}
          sso={SSO}
          automation={AUTOMATION}
          account={DETAIL}
          changes={[]}
        />,
      );
      await act(async () =>
        jobRow('brand_facts').querySelector<HTMLButtonElement>('[role="switch"]')!.click(),
      );
      await type(jobRow('content_opportunities').querySelector('input')!, '300');
      await save();
      expect(saveAutomation).toHaveBeenCalledOnce();
      const [orgId, settings] = saveAutomation.mock.calls[0] as unknown as [
        string,
        AutomationJobs['settings'],
      ];
      expect(orgId).toBe(DETAIL.id);
      expect(Object.keys(settings)).toEqual([...AUTOMATION_JOBS]);
      expect(settings.brand_facts).toEqual({ enabled: false, monthlyCap: null });
      expect(settings.content_opportunities).toEqual({ enabled: true, monthlyCap: 300 });
      expect(settings.action_center).toEqual({ enabled: true, monthlyCap: null });
    });

    it('saves nothing while a cap is not a whole number', async () => {
      saveAutomation.mockClear();
      await render(
        <AccountDetailView
          dailyRuns={DAILY_RUNS}
          weeklyTracking={WEEKLY}
          sso={SSO}
          automation={AUTOMATION}
          account={DETAIL}
          changes={[]}
        />,
      );
      await type(jobRow('demand_analysis').querySelector('input')!, '2.5');
      await save();
      expect(saveAutomation).not.toHaveBeenCalled();
    });

    it('logs the change with the staff’s others', async () => {
      await render(
        <AccountDetailView
          dailyRuns={DAILY_RUNS}
          weeklyTracking={WEEKLY}
          sso={SSO}
          automation={AUTOMATION}
          account={DETAIL}
          changes={[
            {
              id: 'a1',
              staffEmail: 'staff@ansvisor.example',
              action: 'automation_settings_changed',
              details: {},
              createdAt: '2026-12-15T10:00:00Z',
            },
          ]}
        />,
      );
      expect(container.textContent).toContain('Changed the automatic jobs');
    });
  });
});

describe('runs per day (00638)', () => {
  const card = () => $('[data-slot="staff-daily-runs"]')!;
  const toggle = () => card().querySelector<HTMLButtonElement>('[role="switch"]')!;
  const choice = (runs: number) =>
    [...card().querySelectorAll<HTMLButtonElement>('[role="group"] button')].find(
      (b) => b.textContent === String(runs),
    )!;

  it('is off by default, and turns on at two runs a day', async () => {
    saveRuns.mockClear();
    await render(
      <AccountDetailView
        dailyRuns={DAILY_RUNS}
        weeklyTracking={WEEKLY}
        sso={SSO}
        automation={AUTOMATION}
        account={DETAIL}
        changes={[]}
      />,
    );
    expect(card().textContent).toContain('Runs per day');
    expect(toggle().getAttribute('aria-checked')).toBe('false');
    expect(choice(2).disabled).toBe(true);
    await act(async () => toggle().click());
    expect(saveRuns).toHaveBeenCalledWith(DETAIL.id, 2);
    expect(toggle().getAttribute('aria-checked')).toBe('true');
  });

  it('shows what the extra runs add, and lowers or turns it off', async () => {
    saveRuns.mockClear();
    await render(
      <AccountDetailView
        dailyRuns={{ allowance: 4, promptsOnMore: 186, extraLocations: 412 }}
        weeklyTracking={WEEKLY}
        sso={SSO}
        automation={AUTOMATION}
        account={DETAIL}
        changes={[]}
      />,
    );
    expect(card().textContent).toContain('186 prompts on 2+ runs · +412 prompt locations');
    expect(choice(4).getAttribute('aria-pressed')).toBe('true');
    await act(async () => choice(3).click());
    expect(saveRuns).toHaveBeenLastCalledWith(DETAIL.id, 3);
    await act(async () => toggle().click());
    expect(saveRuns).toHaveBeenLastCalledWith(DETAIL.id, 1);
  });

  it('can’t be turned on for a Starter account', async () => {
    await render(
      <AccountDetailView
        dailyRuns={DAILY_RUNS}
        weeklyTracking={WEEKLY}
        sso={SSO}
        automation={AUTOMATION}
        account={{ ...DETAIL, planId: 'starter' }}
        changes={[]}
      />,
    );
    expect(toggle().disabled).toBe(true);
    expect(card().textContent).toContain(
      'Only Growth and Enterprise accounts can have more than one run a day.',
    );
  });

  it('puts the switch back when the server refuses it', async () => {
    saveRuns.mockResolvedValueOnce({ ok: false, reason: 'plan' });
    await render(
      <AccountDetailView
        dailyRuns={DAILY_RUNS}
        weeklyTracking={WEEKLY}
        sso={SSO}
        automation={AUTOMATION}
        account={DETAIL}
        changes={[]}
      />,
    );
    await act(async () => toggle().click());
    expect(toggle().getAttribute('aria-checked')).toBe('false');
  });

  it('logs the change with the staff’s others', async () => {
    await render(
      <AccountDetailView
        dailyRuns={DAILY_RUNS}
        weeklyTracking={WEEKLY}
        sso={SSO}
        automation={AUTOMATION}
        account={DETAIL}
        changes={[
          {
            id: 'r1',
            staffEmail: 'staff@ansvisor.example',
            action: 'daily_runs_changed',
            details: { before: { max_daily_runs: 1 }, after: { max_daily_runs: 3 } },
            createdAt: '2026-12-16T10:00:00Z',
          },
        ]}
      />,
    );
    expect(container.textContent).toContain('Changed runs per day from 1 to 3');
  });
});

describe('weekly tracking (00659)', () => {
  const card = () => $('[data-slot="staff-weekly-tracking"]')!;
  const choice = (id: string) => card().querySelector<HTMLButtonElement>(`[data-choice="${id}"]`)!;

  it('follows the plan by default and shows the weekly prompts in use', async () => {
    saveWeekly.mockClear();
    await render(
      <AccountDetailView
        dailyRuns={DAILY_RUNS}
        weeklyTracking={{ override: null, weeklyPrompts: 120, planLocations: 48 }}
        sso={SSO}
        automation={AUTOMATION}
        account={DETAIL}
        changes={[]}
      />,
    );
    expect(card().textContent).toContain('Weekly tracking');
    expect(choice('plan').textContent).toBe('Plan default · on');
    expect(choice('plan').getAttribute('aria-pressed')).toBe('true');
    expect(card().textContent).toContain('120 weekly prompts · use 48 prompt locations');
    await act(async () => choice('off').click());
    expect(saveWeekly).toHaveBeenCalledWith(DETAIL.id, 'off');
    expect(choice('off').getAttribute('aria-pressed')).toBe('true');
  });

  it('says a plan without it is off by default, and logs a change', async () => {
    await render(
      <AccountDetailView
        dailyRuns={DAILY_RUNS}
        weeklyTracking={{ override: 'on', weeklyPrompts: 0, planLocations: 0 }}
        sso={SSO}
        automation={AUTOMATION}
        account={{ ...DETAIL, planId: 'starter' }}
        changes={[
          {
            id: 'weekly',
            staffEmail: 'staff@ansvisor.example',
            action: 'weekly_tracking_changed',
            details: { before: { weekly_tracking: null }, after: { weekly_tracking: 'on' } },
            createdAt: '2026-12-23T10:00:00Z',
          },
        ]}
      />,
    );
    expect(choice('plan').textContent).toBe('Plan default · off');
    expect(choice('on').getAttribute('aria-pressed')).toBe('true');
    expect(container.textContent).toContain('Changed weekly tracking from the plan’s to on');
  });
});

describe('prompt writing (00765)', () => {
  it('shows the month by source against its allowance, and logs what staff changed', async () => {
    const before = { enabled: true, monthly: null, extra: 0 };
    await render(
      <AccountDetailView
        dailyRuns={DAILY_RUNS}
        weeklyTracking={{ override: null, weeklyPrompts: 0, planLocations: 0 }}
        sso={SSO}
        automation={AUTOMATION}
        account={DETAIL}
        promptWriting={{
          settings: { enabled: true, monthly: 3000, extra: 500 },
          planMonthly: 2500,
          bySource: {
            find: { prompts: 100, costUsd: 0.2 },
            topics: { prompts: 200, costUsd: 0 },
            keywords: { prompts: 40, costUsd: 2 },
          },
          resetsAt: '2027-01-12T12:00:00Z',
        }}
        changes={[
          {
            id: 'writing',
            staffEmail: 'staff@ansvisor.example',
            action: 'prompt_writing_changed',
            details: {
              before: { prompt_writing: before },
              after: { prompt_writing: { enabled: false, monthly: 3000, extra: 500 } },
            },
            createdAt: '2026-12-29T10:00:00Z',
          },
        ]}
      />,
    );
    const text = $('[data-slot="staff-prompt-writing"]')!.textContent;
    expect(text).toContain('340 of 3,500 written this month');
    expect($('[data-source="keywords"]')!.textContent).toContain('40');
    expect(container.textContent).toContain(
      'Turned prompt writing off · Changed prompts written a month from the plan’s to 3,000 · Changed this month’s extra prompts from 0 to 500',
    );
  });
});

describe('simulated prompts (00823)', () => {
  it('shows the month, saves its own number or the plan’s, and logs the change', async () => {
    saveSimulation.mockResolvedValue({ ok: true });
    await render(
      <AccountDetailView
        dailyRuns={DAILY_RUNS}
        weeklyTracking={WEEKLY}
        sso={SSO}
        automation={AUTOMATION}
        account={DETAIL}
        simulation={{
          byHand: false,
          kind: 'plan',
          open: true,
          limit: 300,
          own: 300,
          planNumber: 100,
          trial: null,
          deal: null,
          dealWithout: false,
          used: 40,
          costUsd: 0.5,
          resetsAt: '2027-01-12T12:00:00Z',
          endsAt: null,
        }}
        changes={[
          {
            id: 'simulation',
            staffEmail: 'staff@ansvisor.example',
            action: 'simulation_allowance_changed',
            details: { before: { monthly_prompts: null }, after: { monthly_prompts: 300 } },
            createdAt: '2026-12-31T10:00:00Z',
          },
          ...[
            { monthly_prompts: 10, free_from: '2026-12-31T10:00:00Z' },
            { monthly_prompts: 200, free_from: null },
            { monthly_prompts: 0, free_from: null },
            { monthly_prompts: null, free_from: null },
            { monthly_prompts: null, free_from: null, deal: 40 },
          ].map((after, i) => ({
            id: `by-hand-${i}`,
            staffEmail: 'staff@ansvisor.example',
            action: 'simulation_allowance_changed' as const,
            details: { before: {}, after: { ...after, by_hand: true } },
            createdAt: '2026-12-31T10:00:00Z',
          })),
        ]}
      />,
    );
    for (const line of [
      /for free until .*14.*: 10 prompts in all/,
      /paying: 200 prompts a month/,
      /Closed Customer Simulation/,
      /Gave Customer Simulation 5 prompts to try/,
      /paid deal’s number again: 40 prompts a month/,
    ])
      expect(container.textContent).toMatch(line);
    const card = $('[data-slot="staff-simulation"]')!;
    expect(card.textContent).toContain('40 of 300 used this month');
    expect(container.textContent).toContain(
      'Changed prompts to simulate a month from the plan’s to 300',
    );
    const input = card.querySelector('input')!;
    const save = async (value: string) => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      await act(async () => {
        set.call(input, value);
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await act(async () => card.querySelector('button')!.click());
    };
    await save('');
    expect(saveSimulation).toHaveBeenLastCalledWith(DETAIL.id, null, false);
    await save('0');
    expect(saveSimulation).toHaveBeenLastCalledWith(DETAIL.id, 0, false);
    await save('ten');
    expect(saveSimulation).toHaveBeenCalledTimes(2);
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
        dailyRuns={DAILY_RUNS}
        weeklyTracking={WEEKLY}
        sso={SSO}
        automation={AUTOMATION}
        account={{ ...DETAIL, planOverrides: { maxBrands: 4, maxPrompts: -1, allowedModels: [] } }}
        changes={[]}
      />,
    );
    expect(cells(row('maxBrands'))).toEqual(['Brands', '1', '4Custom', 'ChangeUse plan default']);
    expect(cells(row('maxPrompts'))).toEqual([
      'Tracked prompts',
      '3,000',
      'UnlimitedCustom',
      'ChangeUse plan default',
    ]);
    expect(cells(row('platforms'))).toEqual([
      'AI platforms',
      '5',
      'ChatGPT, Gemini, Google AI Overviews, Google AI Mode, Bing AI Mode',
      'Set',
    ]);
  });

  it('sets a limit, only a whole number in range, and gives one back to the plan', async () => {
    accountStop.setLimit.mockClear();
    await render(
      <AccountDetailView
        dailyRuns={DAILY_RUNS}
        weeklyTracking={WEEKLY}
        sso={SSO}
        automation={AUTOMATION}
        account={{ ...DETAIL, planOverrides: { maxBrands: 4 } }}
        changes={[]}
      />,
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

  it('picks the AI platforms by name, at least one, and gives them back to the plan', async () => {
    accountStop.setPlatforms.mockClear();
    const view = (planOverrides: Record<string, unknown>) => (
      <AccountDetailView
        dailyRuns={DAILY_RUNS}
        weeklyTracking={WEEKLY}
        sso={SSO}
        automation={AUTOMATION}
        account={{ ...DETAIL, planOverrides }}
        changes={[]}
      />
    );
    await render(view({}));
    await act(async () => button('platforms', 'Set').click());
    const chip = (label: string) =>
      row('platforms').querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;
    // The plan's own start picked; every other one can be added.
    await act(async () => chip('Remove Bing AI Mode').click());
    await act(async () => chip('Add Perplexity').click());
    await act(async () => button('platforms', 'Save').click());
    expect(accountStop.setPlatforms).toHaveBeenCalledWith(DETAIL.id, [
      'chatgpt-web',
      'gemini-web',
      'google-aio',
      'google-aimode',
      'perplexity-web',
    ]);

    await render(view({ allowedScrapers: ['google-aio', 'chatgpt-web', 'chatgpt-shopping'] }));
    expect(row('platforms').textContent).toContain('ChatGPT, Google AI Overviews');
    await act(async () => button('platforms', 'Use plan default').click());
    expect(accountStop.setPlatforms).toHaveBeenLastCalledWith(DETAIL.id, null);
  });

  it('has only the AI platforms on an agency plan, and is on no other plan', async () => {
    await render(
      <AccountDetailView
        dailyRuns={DAILY_RUNS}
        weeklyTracking={WEEKLY}
        sso={SSO}
        automation={AUTOMATION}
        account={{
          ...DETAIL,
          handMadeEnterprise: false,
          contractPlan: 'agency_10',
          planOverrides: contractPlanOverrides('agency_10'),
        }}
        changes={[]}
      />,
    );
    expect(
      [...$('[data-slot="staff-plan-limits"]')!.querySelectorAll('tr[data-limit]')].map((r) =>
        r.getAttribute('data-limit'),
      ),
    ).toEqual(['platforms']);
    // The preset's own number isn't a pick to give back.
    expect(cells(row('platforms')).at(-1)).toBe('Set');
    await render(
      <AccountDetailView
        dailyRuns={DAILY_RUNS}
        weeklyTracking={WEEKLY}
        sso={SSO}
        automation={AUTOMATION}
        account={{ ...DETAIL, planId: 'growth', handMadeEnterprise: false, contractPlan: null }}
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
      <AccountDetailView
        dailyRuns={DAILY_RUNS}
        weeklyTracking={WEEKLY}
        sso={SSO}
        automation={AUTOMATION}
        account={DETAIL}
        changes={[change(null, 10_000), change(10_000, null)]}
      />,
    );
    expect(container.textContent).toContain(
      'Changed Tracked prompts from the plan default to 10,000',
    );
    expect(container.textContent).toContain(
      'Changed Tracked prompts from 10,000 to the plan default',
    );
  });
});
