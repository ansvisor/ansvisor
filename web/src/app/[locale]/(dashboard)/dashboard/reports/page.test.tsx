import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../messages/en.json';
import { UpgradeDialogContext } from '@/components/providers/upgrade-gate';
import { ChatAgenticProvider } from '@/components/providers/chat-agentic-provider';
import { RoleProvider, type TeamRole } from '@/components/providers/role-provider';
import { MenuAccessProvider } from '@/components/providers/menu-access-provider';
import type { ScheduledReport } from '@/lib/reports/scheduled';

/**
 * Reports on a read-only workspace (plan not active): the reports list and
 * open; Generate Report and Delete (before its confirm) open the upgrade
 * dialog instead.
 */

const reports = vi.hoisted(() => ({
  getReports: vi.fn(),
  getReport: vi.fn(),
  createReport: vi.fn(),
  renameReport: vi.fn(),
  deleteReport: vi.fn(),
}));
vi.mock('@/lib/actions/reports', () => reports);
const getReportBranding = vi.hoisted(() => vi.fn());
vi.mock('@/lib/actions/white-label', () => ({ getReportBranding }));
const brandHasShipped = vi.hoisted(() => vi.fn());
vi.mock('@/lib/actions/impact-report', () => ({ brandHasShipped }));
const getScheduledReports = vi.hoisted(() => vi.fn());
vi.mock('@/lib/actions/scheduled-reports', () => ({ getScheduledReports }));
// The address's query: ?tab=scheduled opens Scheduled.
const search = vi.hoisted(() => ({ value: '' }));
vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useSearchParams: () => new URLSearchParams(search.value),
}));
const saveReportPdf = vi.hoisted(() => vi.fn());
vi.mock('./_save-pdf', () => ({ saveReportPdf }));
const brand: { id: string; name: string; shoppingModeEnabled: boolean; pitchExpiresAt?: string } = {
  id: 'b1',
  name: 'Acme',
  shoppingModeEnabled: false,
};
vi.mock('@/stores/use-brand-store', () => ({
  useBrandStore: (select: (state: unknown) => unknown) =>
    select({ activeBrandId: 'b1', brands: [brand] }),
}));
const push = vi.hoisted(() => vi.fn());
vi.mock('@/i18n/navigation', () => ({
  useRouter: () => ({ push, replace: push }),
  Link: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock('@/components/ai-usage/ai-usage-meter', () => ({
  HeaderWithAiUsage: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('sonner', () => ({ toast }));
// HubSpot's pipeline section comes with the plan's crm_integrations (#2140).
const plan = vi.hoisted(() => ({ crm: true }));
vi.mock('@/hooks/use-feature-gate', () => ({
  useFeatureGate: () => ({
    canUse: (feature: string) => feature !== 'crm_integrations' || plan.crm,
    requiredPlanFor: () => 'Growth',
  }),
}));

const { chatPage } = vi.hoisted(() => ({ chatPage: vi.fn() }));
vi.mock('@/components/chat/panel/chat-panel-context', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useChatPageContext: chatPage,
}));
const { default: ReportsPage } = await import('./page');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement;
let root: Root;
const openUpgrade = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  brandHasShipped.mockResolvedValue(false);
  getScheduledReports.mockResolvedValue({ ok: true, rows: [] });
  search.value = '';
  plan.crm = true;
  reports.getReports.mockResolvedValue([
    {
      id: 'r1',
      brandId: 'b1',
      title: 'October review',
      template: 'executive_summary',
      dateFrom: '2026-10-01T00:00:00Z',
      dateTo: '2026-10-27T00:00:00Z',
      createdAt: '2026-10-27T00:00:00Z',
    },
  ]);
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.replaceChildren();
});

async function render(
  isLocked: boolean,
  chatAgentic = false,
  role: TeamRole = 'manager',
  hidden: string[] = [],
) {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <RoleProvider role={role}>
          <ChatAgenticProvider enabled={chatAgentic}>
            <MenuAccessProvider hidden={hidden} canManageMenus={false}>
              <UpgradeDialogContext.Provider
                value={{ isLocked, reason: 'ended', adminName: null, openUpgrade }}
              >
                <ReportsPage />
              </UpgradeDialogContext.Provider>
            </MenuAccessProvider>
          </ChatAgenticProvider>
        </RoleProvider>
      </NextIntlClientProvider>,
    );
  });
}

const generate = () =>
  [...container.querySelectorAll('button')].find((b) => b.textContent === 'Generate Report')!;
// The row's "…" menu, then one of its items.
const menuItem = async (label: string) => {
  const trigger = container.querySelector<HTMLElement>(
    'tbody [aria-label="More actions for October review"]',
  )!;
  await act(async () => {
    trigger.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    trigger.click();
  });
  return [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
    (item) => item.textContent === label,
  )!;
};
// The row's "…" menu, then its Delete report (UX audit RP-10).
const remove = async () => {
  const trigger = container.querySelector<HTMLElement>(
    'tbody [aria-label="More actions for October review"]',
  )!;
  await act(async () => {
    trigger.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    trigger.click();
  });
  return [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
    (item) => item.textContent === 'Delete report',
  )!;
};
const dialog = () => document.querySelector('[role="dialog"]');

describe('Reports', () => {
  it('generates and deletes nothing on a read-only workspace: the upgrade dialog instead', async () => {
    await render(true);
    expect(container.textContent).toContain('October review');
    await act(async () => generate().click());
    expect(openUpgrade).toHaveBeenLastCalledWith('Generating reports needs a plan');
    {
      const item = await remove();
      await act(async () => item.click());
    }
    expect(openUpgrade).toHaveBeenLastCalledWith('Deleting reports needs a plan');
    expect(openUpgrade).toHaveBeenCalledTimes(2);
    expect(dialog()).toBeNull();
    expect(reports.createReport).not.toHaveBeenCalled();
    expect(reports.deleteReport).not.toHaveBeenCalled();
  });

  it('asks before a second report of the same template and days: Open it, or Generate anyway (UX audit RP-11)', async () => {
    // The dialog opens on the Executive summary over 30 days: a saved one covers them.
    const to = new Date();
    const from = new Date();
    from.setDate(from.getDate() - 30);
    const [dateFrom, dateTo] = [from.toISOString(), to.toISOString()];
    reports.getReports.mockResolvedValue([
      {
        id: 'r9',
        brandId: 'b1',
        title: 'Monthly summary',
        template: 'executive_summary',
        dateFrom,
        dateTo,
        createdAt: '2026-11-19T00:00:00Z',
      },
    ]);
    reports.createReport.mockResolvedValue({ id: 'r10' });
    await render(false);
    await act(async () => generate().click());
    const submit = () =>
      [...dialog()!.querySelectorAll('button')].find((b) => b.textContent === 'Generate Report')!;
    await act(async () => submit().click());
    expect(reports.createReport).not.toHaveBeenCalled();
    const notice = document.querySelector('[data-slot="report-duplicate"]')!;
    expect(notice.textContent).toContain('Same period as an existing report, “Monthly summary”.');
    await act(async () =>
      document.querySelector<HTMLElement>('[data-action="reports.generateAnyway"]')!.click(),
    );
    expect(reports.createReport).toHaveBeenCalledTimes(1);
  });

  it('renames a report from its row menu: the name only (UX audit RP-11)', async () => {
    reports.renameReport.mockResolvedValue(true);
    await render(false);
    const trigger = container.querySelector<HTMLElement>(
      'tbody [aria-label="More actions for October review"]',
    )!;
    await act(async () => {
      trigger.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
      trigger.click();
    });
    const item = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
      (el) => el.textContent === 'Rename',
    )!;
    await act(async () => item.click());
    const field = document.querySelector<HTMLInputElement>('[data-action="reports.renameTitle"]')!;
    expect(field.value).toBe('October review');
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
        field,
        '  Board  review ',
      );
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () =>
      document.querySelector<HTMLElement>('[data-action="reports.saveTitle"]')!.click(),
    );
    expect(reports.renameReport).toHaveBeenCalledWith('r1', 'Board review');
    expect(container.textContent).toContain('Board review');
    expect(dialog()).toBeNull();
  });

  it('offers Rename to Admins and Managers only, as the server allows', async () => {
    await render(false, false, 'analyst');
    const trigger = container.querySelector<HTMLElement>(
      'tbody [aria-label="More actions for October review"]',
    )!;
    await act(async () => {
      trigger.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
      trigger.click();
    });
    const items = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].map(
      (el) => el.textContent,
    );
    expect(items).not.toContain('Rename');
    expect(items).toContain('Delete report');
  });

  it('opens Generate Report on an active plan', async () => {
    await render(false);
    await act(async () => generate().click());
    expect(dialog()).not.toBeNull();
    expect(openUpgrade).not.toHaveBeenCalled();
  });

  it('links What Ansvisor did for you, the new Chat on or not (CHAT-22 §2 item 5)', async () => {
    brandHasShipped.mockResolvedValue(true);
    await render(false);
    expect(brandHasShipped).toHaveBeenCalledWith('b1');
    expect(container.querySelector('[data-action="reports.openImpact"]')).not.toBeNull();
    await render(false, true);
    expect(brandHasShipped).toHaveBeenCalledWith('b1');
    const link = container.querySelector<HTMLElement>('[data-action="reports.openImpact"]')!;
    expect(link.getAttribute('href')).toBe('/dashboard/reports/impact');
    // An icon named on hover (the redesign's header), and to screen readers by its label.
    expect(link.getAttribute('aria-label')).toBe('What Ansvisor did for you');
    expect(link.textContent).toBe('');
    const span = link.closest<HTMLElement>('[data-slot="header-icon-action"]')!;
    expect(span).not.toBeNull();
    const tip = () => document.querySelector('[data-slot="tooltip-content"]');
    expect(tip()).toBeNull();
    await act(async () => {
      span.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      span.dispatchEvent(new MouseEvent('mouseenter', { bubbles: false }));
      span.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
    });
    await act(async () => new Promise((resolve) => setTimeout(resolve, 250)));
    expect(tip()?.textContent).toBe('What Ansvisor did for you');
    // Generate Report stays the one word button, after it.
    expect(
      link.compareDocumentPosition(generate()) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(generate().textContent).toBe('Generate Report');
  });

  it('hides What Ansvisor did for you until the brand has shipped something', async () => {
    brandHasShipped.mockResolvedValue(false);
    await render(false, true);
    expect(brandHasShipped).toHaveBeenCalledWith('b1');
    expect(container.querySelector('[data-action="reports.openImpact"]')).toBeNull();
    expect(generate()).toBeDefined();
  });

  it('offers the AI-sourced pipeline section on Growth, and shows it off with Growth below', async () => {
    const section = () =>
      [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].find((b) =>
        b.textContent?.startsWith('AI-sourced pipeline'),
      )!;
    await render(false);
    await act(async () => generate().click());
    expect(section().disabled).toBe(false);
    expect(section().textContent).toBe('AI-sourced pipeline');

    await act(async () => root.unmount());
    root = createRoot(container);
    document.body.replaceChildren(container);
    plan.crm = false;
    await render(false);
    await act(async () => generate().click());
    expect(section().disabled).toBe(true);
    expect(section().textContent).toBe('AI-sourced pipelineGrowth');
  });
});

describe("what Chat's side panel sees (the owner's plan, step 9)", () => {
  it('sends the saved reports by id, each with the days it covers', async () => {
    await render(false);
    expect(chatPage.mock.lastCall![0]).toEqual({
      pageName: 'Reports',
      view: {
        rows: [{ ref: 'r1', label: 'October review (2026-10-01 – 2026-10-27)' }],
        total: 1,
      },
    });
  });

  it('sends no rows while it reads', async () => {
    reports.getReports.mockReturnValue(new Promise(() => {}));
    await render(false);
    expect(chatPage.mock.lastCall![0].view).toEqual({});
  });

  it('names a report without the period its Period column shows, and its template as its Type (the owner’s mockup)', async () => {
    reports.getReports.mockResolvedValue([
      {
        id: 'r1',
        brandId: 'b1',
        title: 'October review',
        template: 'executive_summary',
        dateFrom: '2026-10-01T12:00:00Z',
        dateTo: '2026-10-27T12:00:00Z',
        createdAt: '2026-10-27T12:00:00Z',
      },
      {
        id: 'r2',
        brandId: 'b1',
        title: 'Ansvisor — Weekly Visibility Summary (2026-08-14 → 2026-08-21)',
        template: 'weekly_visibility',
        dateFrom: '2026-08-14T12:00:00Z',
        dateTo: '2026-08-21T12:00:00Z',
        createdAt: '2026-08-21T12:00:00Z',
      },
      {
        id: 'r3',
        brandId: 'b1',
        title: 'Sources',
        template: 'citation_sources',
        dateFrom: '2025-12-20T12:00:00Z',
        dateTo: '2026-01-19T12:00:00Z',
        createdAt: '2026-01-19T12:00:00Z',
      },
      {
        id: 'r4',
        brandId: 'b1',
        title: 'Old one',
        template: 'legacy_layout',
        dateFrom: '2026-06-01T12:00:00Z',
        dateTo: '2026-06-30T12:00:00Z',
        createdAt: '2026-06-30T12:00:00Z',
      },
    ]);
    await render(false);
    const cells = [...container.querySelectorAll('tbody tr')].map((row) =>
      [...row.querySelectorAll('td')].slice(0, 4).map((td) => td.textContent),
    );
    expect(cells).toEqual([
      ['October review', 'Executive', 'Oct 1 — Oct 27, 2026', 'Oct 27, 2026'],
      ['Ansvisor — Weekly Visibility Summary', 'Weekly', 'Aug 14 — Aug 21, 2026', 'Aug 21, 2026'],
      ['Sources', 'Citations', 'Dec 20, 2025 — Jan 19, 2026', 'Jan 19, 2026'],
      ['Old one', 'Custom', 'Jun 1 — Jun 30, 2026', 'Jun 30, 2026'],
    ]);
    expect([...container.querySelectorAll('thead th')].map((th) => th.textContent)).toEqual([
      'Title',
      'Type',
      'Period',
      'Created',
      'Actions',
    ]);
    // The row's menu is named by the title shown; the stored title stays the one renamed.
    expect(
      container.querySelector(
        '[aria-label="More actions for Ansvisor — Weekly Visibility Summary"]',
      ),
    ).not.toBeNull();
  });
});

describe('Share and Download in the row menu (UX audit RP-09)', () => {
  it('copies the report’s link, on a read-only workspace too', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    await render(true);
    const item = await menuItem('Copy link');
    await act(async () => item.click());
    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/dashboard/reports/r1`);
    expect(toast.success).toHaveBeenCalledWith(
      'Link copied. It opens the report for people in your workspace.',
    );
    expect(openUpgrade).not.toHaveBeenCalled();
  });

  it('downloads the saved report as a PDF with the white label kit', async () => {
    const full = { id: 'r1', brandId: 'b1', payload: { brandName: 'Acme' } };
    const kit = { companyName: 'Acme Agency' };
    reports.getReport.mockResolvedValue(full);
    getReportBranding.mockResolvedValue({ ok: true, branding: kit });
    await render(false);
    const item = await menuItem('Download PDF');
    await act(async () => item.click());
    expect(reports.getReport).toHaveBeenCalledWith('r1');
    expect(getReportBranding).toHaveBeenCalledWith('b1');
    expect(saveReportPdf).toHaveBeenCalledWith(full, kit);
  });

  it('makes no PDF while the kit can’t be read, and says so', async () => {
    reports.getReport.mockResolvedValue({ id: 'r1', brandId: 'b1', payload: {} });
    getReportBranding.mockResolvedValue({ ok: false, failure: 'failed' });
    await render(false);
    const item = await menuItem('Download PDF');
    await act(async () => item.click());
    expect(saveReportPdf).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith(
      "Couldn't load your white label kit, so the PDF wasn't made. Try again.",
    );
  });
});

describe('Generated and Scheduled tabs (the owner’s mockup, 2026-11-30)', () => {
  const tabs = () => [...container.querySelectorAll<HTMLAnchorElement>('nav a[data-tab]')];
  const cards = () => container.querySelectorAll('[data-slot="report-template-card"]');

  it('shows no tabs without Agents (the new Chat off), and keeps Generated whatever the address says', async () => {
    search.value = 'tab=scheduled';
    await render(false);
    expect(tabs()).toEqual([]);
    expect(getScheduledReports).not.toHaveBeenCalled();
    expect(cards()).toHaveLength(4);
    expect(container.textContent).toContain('October review');
    expect(generate()).toBeDefined();
  });

  it('shows no Scheduled tab while Agents is off the person’s menu', async () => {
    await render(false, true, 'manager', ['agents']);
    expect(tabs()).toEqual([]);
    expect(getScheduledReports).not.toHaveBeenCalled();
  });

  it('counts each tab, and keeps the tab in the address', async () => {
    getScheduledReports.mockResolvedValue({ ok: true, rows: [agentRow] });
    await render(false, true);
    expect(getScheduledReports).toHaveBeenCalledWith('b1');
    expect(
      tabs().map((a) => [a.textContent, a.getAttribute('href'), a.getAttribute('aria-current')]),
    ).toEqual([
      ['Generated1', '/dashboard/reports', 'page'],
      ['Scheduled1', '/dashboard/reports?tab=scheduled', null],
    ]);
    expect(container.querySelector('nav')?.getAttribute('aria-label')).toBe('Reports pages');
    expect(cards()).toHaveLength(4);
    expect(container.querySelector('[data-slot="scheduled-report"]')).toBeNull();
  });

  it('opens on Scheduled from ?tab=scheduled: its rows, no template cards, Generate Report still there', async () => {
    search.value = 'tab=scheduled';
    getScheduledReports.mockResolvedValue({ ok: true, rows: [agentRow] });
    await render(false, true);
    expect(tabs().map((a) => a.getAttribute('aria-current'))).toEqual([null, 'page']);
    expect(cards()).toHaveLength(0);
    expect(container.querySelector('tbody')?.textContent).not.toContain('October review');
    expect(container.querySelectorAll('[data-slot="scheduled-report"]')).toHaveLength(1);
    expect(generate()).toBeDefined();
  });
});

describe('template cards (the owner’s mockup, 2026-11-30)', () => {
  const card = (id: string) =>
    container.querySelector<HTMLButtonElement>(
      `[data-template="${id}"] [data-action="reports.generateTemplate"]`,
    )!;

  it('offers the mockup’s three templates and the board report, each with its period', async () => {
    await render(false);
    expect(
      [...container.querySelectorAll('[data-slot="report-template-card"]')].map((el) => [
        el.getAttribute('data-template'),
        el.textContent,
      ]),
    ).toEqual([
      ['weekly_visibility', 'Weekly Visibility SummaryLast 7 daysGenerate'],
      ['executive_summary', 'Monthly Executive ReportLast 30 daysGenerate'],
      ['citation_sources', 'Citation & Sources ReportLast 30 daysGenerate'],
      ['board_report', 'Board ReportLast 30 daysGenerate'],
    ]);
    expect(card('weekly_visibility').getAttribute('aria-label')).toBe(
      'Generate Weekly Visibility Summary',
    );
  });

  it('generates the template over its default period with its default sections, then opens it', async () => {
    reports.createReport.mockResolvedValue({ id: 'r10' });
    await render(false);
    await act(async () => card('weekly_visibility').click());
    expect(reports.createReport).toHaveBeenCalledTimes(1);
    const [brandId, opts] = reports.createReport.mock.calls[0];
    expect(brandId).toBe('b1');
    expect(opts).toMatchObject({
      template: 'weekly_visibility',
      title: undefined,
      sections: ['kpis', 'trend', 'shareOfVoice'],
    });
    const days = (Date.parse(opts.dateTo) - Date.parse(opts.dateFrom)) / 86_400_000;
    expect(Math.round(days)).toBe(7);
    expect(toast.success).toHaveBeenCalledWith('Report generated');
    expect(push).toHaveBeenCalledWith('/dashboard/reports/r10');
  });

  it('leaves out what the brand or the plan doesn’t have, as Generate Report does', async () => {
    reports.createReport.mockResolvedValue({ id: 'r11' });
    plan.crm = false;
    await render(false);
    await act(async () => card('executive_summary').click());
    const sections = reports.createReport.mock.calls[0][1].sections as string[];
    expect(sections).not.toContain('shoppingVisibility');
    expect(sections).not.toContain('aiPipeline');
    expect(sections).toContain('citationEvidence');
  });

  it('asks before a second report of the same template and days, in Generate Report’s window (RP-11)', async () => {
    const to = new Date();
    const from = new Date();
    from.setDate(from.getDate() - 7);
    reports.getReports.mockResolvedValue([
      {
        id: 'r9',
        brandId: 'b1',
        title: 'This week',
        template: 'weekly_visibility',
        dateFrom: from.toISOString(),
        dateTo: to.toISOString(),
        createdAt: to.toISOString(),
      },
    ]);
    reports.createReport.mockResolvedValue({ id: 'r12' });
    await render(false);
    await act(async () => card('weekly_visibility').click());
    expect(reports.createReport).not.toHaveBeenCalled();
    expect(dialog()).not.toBeNull();
    expect(document.querySelector('[data-slot="report-duplicate"]')?.textContent).toContain(
      'Same period as an existing report, “This week”.',
    );
    await act(async () =>
      document.querySelector<HTMLElement>('[data-action="reports.generateAnyway"]')!.click(),
    );
    expect(reports.createReport).toHaveBeenCalledTimes(1);
    expect(reports.createReport.mock.calls[0][1]).toMatchObject({
      template: 'weekly_visibility',
      sections: ['kpis', 'trend', 'shareOfVoice'],
    });
  });

  it('opens the upgrade dialog instead on a read-only workspace', async () => {
    await render(true);
    await act(async () => card('citation_sources').click());
    expect(openUpgrade).toHaveBeenLastCalledWith('Generating reports needs a plan');
    expect(reports.createReport).not.toHaveBeenCalled();
  });
});

const FRIDAYS = {
  type: 'recurring',
  rrule: 'FREQ=WEEKLY;BYDAY=FR;BYHOUR=16;BYMINUTE=0',
  timezone: 'Europe/Istanbul',
};
const agentRow: ScheduledReport = {
  key: 'agent:a1',
  source: 'agent',
  name: 'Weekly Report',
  schedules: [FRIDAYS],
  active: true,
  nextRunAt: '2027-01-15T13:00:00.000Z',
  nextRunZone: 'Europe/Istanbul',
  lastReport: { at: '2026-11-27T13:04:00Z', href: '/dashboard/reports/rep1' },
  manageHref: '/dashboard/agents/a1',
};
const jobRow: ScheduledReport = {
  key: 'job:j1',
  source: 'job',
  name: 'Monday report',
  schedules: [
    { type: 'recurring', rrule: 'FREQ=WEEKLY;BYDAY=MO;BYHOUR=9;BYMINUTE=0', timezone: 'UTC' },
  ],
  active: false,
  nextRunAt: null,
  nextRunZone: null,
  lastReport: { at: '2026-11-23T09:02:00Z', href: null },
  manageHref: '/dashboard/chat/scheduled/j1',
};

describe('Scheduled (the owner’s mockup, 2026-11-30)', () => {
  const rows = () => [...container.querySelectorAll<HTMLElement>('[data-slot="scheduled-report"]')];
  const cell = (row: HTMLElement, slot: string) =>
    row.querySelector<HTMLElement>(`[data-slot="scheduled-report-${slot}"]`)!;

  it('lists each scheduled report: when, Active or Paused, its next run, its last report and where to manage it', async () => {
    search.value = 'tab=scheduled';
    getScheduledReports.mockResolvedValue({ ok: true, rows: [agentRow, jobRow] });
    await render(false, true);
    const [agent, job] = rows();

    expect(agent.querySelector('td')?.textContent).toBe('Weekly ReportAgent');
    expect(cell(agent, 'when').textContent).toBe('Every Fri 16:00');
    expect(cell(agent, 'status').textContent).toBe('Active');
    expect(cell(agent, 'next').textContent).toContain('Jan 15');
    expect(cell(agent, 'next').textContent).toContain('16:00');
    const last = cell(agent, 'last').querySelector('a')!;
    expect(last.getAttribute('href')).toBe('/dashboard/reports/rep1');
    const manage = agent.querySelector('[data-action="reports.manageScheduled"]')!;
    expect([manage.textContent, manage.getAttribute('href')]).toEqual([
      'Manage in Agents',
      '/dashboard/agents/a1',
    ]);

    expect(job.querySelector('td')?.textContent).toBe('Monday reportScheduled in Chat');
    expect(cell(job, 'when').textContent).toBe('Every Mon 09:00');
    expect(cell(job, 'status').textContent).toBe('Paused');
    expect(cell(job, 'next').textContent).toBe('Paused');
    // A last report the person can't open shows its day, with no link.
    expect(cell(job, 'last').querySelector('a')).toBeNull();
    expect(cell(job, 'last').textContent).not.toBe('—');
    const manageJob = job.querySelector('[data-action="reports.manageScheduled"]')!;
    expect([manageJob.textContent, manageJob.getAttribute('href')]).toEqual([
      'Manage in Scheduled',
      '/dashboard/chat/scheduled/j1',
    ]);
  });

  it('offers Admins and Managers the Weekly Report agent when there is none', async () => {
    search.value = 'tab=scheduled';
    await render(false, true, 'manager');
    expect(container.querySelector('[data-slot="scheduled-reports-empty"]')?.textContent).toContain(
      'No scheduled reports for this brand yet.',
    );
    const link = container.querySelector('[data-action="reports.setUpScheduled"]')!;
    expect([link.textContent, link.getAttribute('href')]).toEqual([
      'Set up the Weekly Report agent',
      '/dashboard/agents/new?preset=weekly-report',
    ]);
  });

  it('points everyone else to Agents, where Admins and Managers set agents up', async () => {
    search.value = 'tab=scheduled';
    await render(false, true, 'analyst');
    const link = container.querySelector('[data-action="reports.setUpScheduled"]')!;
    expect([link.textContent, link.getAttribute('href')]).toEqual([
      'Open Agents',
      '/dashboard/agents',
    ]);
  });

  it('says when they couldn’t be read, with no count, and reads again on Try again', async () => {
    search.value = 'tab=scheduled';
    getScheduledReports.mockResolvedValue({ ok: false });
    await render(false, true);
    expect(container.querySelector('[data-tab="scheduled"]')?.textContent).toBe('Scheduled');
    expect(
      container.querySelector('[data-slot="scheduled-reports-failed"]')?.textContent,
    ).toContain("Couldn't load the scheduled reports.");
    getScheduledReports.mockResolvedValue({ ok: true, rows: [agentRow] });
    await act(async () =>
      container.querySelector<HTMLElement>('[data-action="reports.retryScheduled"]')!.click(),
    );
    expect(getScheduledReports).toHaveBeenCalledTimes(2);
    expect(rows()).toHaveLength(1);
  });
});

describe('Share with prospect (00677, mockup D)', () => {
  const BRAND = '11111111-1111-4111-8111-111111111111';
  beforeEach(() => {
    brand.id = BRAND;
    brand.pitchExpiresAt = '2026-12-28T10:00:00Z';
    search.value = `make=pitch&brand=${BRAND}`;
  });
  afterEach(() => {
    brand.id = 'b1';
    delete brand.pitchExpiresAt;
  });

  it('makes the pitch’s Executive Summary over its days, then opens it to share', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-23T10:00:00Z'));
    try {
      reports.getReports.mockResolvedValue([]);
      reports.createReport.mockResolvedValue({ id: 'r20' });
      await render(false);
      await act(async () => {});
      expect(reports.createReport).toHaveBeenCalledTimes(1);
      const [brandId, opts] = reports.createReport.mock.calls[0];
      expect(brandId).toBe(BRAND);
      expect(opts).toMatchObject({
        template: 'executive_summary',
        dateFrom: '2026-12-17T00:00:00.000Z',
        dateTo: '2026-12-23T23:59:59.999Z',
      });
      expect(push).toHaveBeenCalledWith('/dashboard/reports/r20?share=1');
    } finally {
      vi.useRealTimers();
    }
  });

  it('opens the one made before instead', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-23T10:00:00Z'));
    try {
      reports.getReports.mockResolvedValue([
        {
          id: 'r21',
          brandId: BRAND,
          title: 'Pitch',
          template: 'executive_summary',
          dateFrom: '2026-12-17T00:00:00.000Z',
          dateTo: '2026-12-23T23:59:59.999Z',
          createdAt: '2026-12-23T09:00:00Z',
        },
      ]);
      await render(false);
      await act(async () => {});
      expect(reports.createReport).not.toHaveBeenCalled();
      expect(push).toHaveBeenCalledWith('/dashboard/reports/r21?share=1');
    } finally {
      vi.useRealTimers();
    }
  });
});
