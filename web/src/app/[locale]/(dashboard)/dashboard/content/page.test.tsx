import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../messages/en.json';
import type { ContentOpportunity } from '@/types';
import { UpgradeDialogContext } from '@/components/providers/upgrade-gate';

/**
 * Content Opportunities on a read-only workspace (plan not active): New, the
 * bulk bar, the rows' menu and the workflow settings open the upgrade dialog
 * instead, named; on an active plan they run.
 */

const content = vi.hoisted(() => ({
  generateOpportunitiesOnDemand: vi.fn(),
  getGenerationJobStatus: vi.fn(),
  getContentUsage: vi.fn(),
  getOpportunities: vi.fn(),
  getOpportunityColumns: vi.fn(),
  getOpportunityAvailability: vi.fn(),
  getOpportunityPrompts: vi.fn(),
  getOpportunityTopics: vi.fn(),
  updateOpportunityStatus: vi.fn(),
  sendToWebhook: vi.fn(),
  bulkSendToWebhook: vi.fn(),
  bulkUpdateStatus: vi.fn(),
  bulkDeleteOpportunities: vi.fn(),
  getWebhookConfig: vi.fn(),
  getWorkflowDestination: vi.fn(),
  saveWebhookConfig: vi.fn(),
  testWebhook: vi.fn(),
}));
vi.mock('@/lib/actions/content', () => content);
const drafts = vi.hoisted(() => ({ getOpportunityDrafts: vi.fn(async () => ({})) }));
vi.mock('@/lib/actions/content-drafts', () => drafts);
const plan = vi.hoisted(() => ({
  getPlanPriorities: vi.fn(async () => []),
  setPlanRowPriority: vi.fn(async () => undefined),
}));
vi.mock('@/lib/actions/content-plan', () => plan);
// The page's reads go through a route (content-reads.ts): the same mocks answer them.
vi.mock('@/lib/content-reads', () => ({
  getContentUsage: content.getContentUsage,
  getOpportunities: content.getOpportunities,
  getOpportunityAvailability: content.getOpportunityAvailability,
  getOpportunityColumns: content.getOpportunityColumns,
  getOpportunityDrafts: drafts.getOpportunityDrafts,
  getOpportunityPrompts: content.getOpportunityPrompts,
  getOpportunityTopics: content.getOpportunityTopics,
  getPlanPriorities: plan.getPlanPriorities,
  getWorkflowDestination: content.getWorkflowDestination,
}));
// An admin or a manager unless a test says otherwise.
const viewer = vi.hoisted(() => ({ canManage: true }));
vi.mock('@/hooks/use-user-role', () => ({
  useUserRole: () => ({ canManage: viewer.canManage }),
}));
const brandState = vi.hoisted(() => ({
  activeBrandId: 'b1',
  brands: [{ id: 'b1', name: 'Acme', slug: 'acme', siteType: 'b2b' }],
  getActiveBrand: () => ({ id: 'b1', slug: 'acme' }),
}));
vi.mock('@/stores/use-brand-store', () => ({
  useBrandStore: (select: (state: typeof brandState) => unknown) => select(brandState),
}));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children }: { href: string; children: ReactNode }) => (
    <a href={href}>{children}</a>
  ),
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock('@/components/ai-usage/ai-usage-meter', () => ({
  HeaderWithAiUsage: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));
// Content's tabs are section-tabs.test.tsx's: here, where the header draws them.
vi.mock('@/components/layout/section-tabs', () => ({
  SectionTabs: ({ section }: { section: string }) => (
    <nav data-testid="content-tabs" data-section={section} />
  ),
}));
// The dialogs are their own tests'; here, whether the page opens them.
const opened = vi.hoisted(() => ({ newOpportunities: false, newContent: false }));
vi.mock('@/components/content/new-opportunities-dialog', () => ({
  NewOpportunitiesDialog: ({ open }: { open: boolean }) => {
    opened.newOpportunities = open;
    return null;
  },
}));
vi.mock('@/components/content/new-content-dialog', () => ({
  NewContentDialog: ({ open }: { open: boolean }) => {
    opened.newContent = open;
    return null;
  },
}));
type PanelWorkflow = {
  missing: boolean;
  ask: (send: () => void) => void;
  connect: () => void;
} | null;
const detail = vi.hoisted(() => ({
  id: null as string | null,
  workflowSend: undefined as unknown,
}));
vi.mock('@/components/content/opportunity-detail', () => ({
  OpportunityDetail: ({ id, workflowSend }: { id: string; workflowSend?: unknown }) => {
    detail.id = id;
    detail.workflowSend = workflowSend;
    return null;
  },
}));
const toast = vi.hoisted(() =>
  Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), warning: vi.fn() }),
);
// The Add pack window (#3872) has its own test, with the usage card's.
vi.mock('@/lib/actions/plan-add-ons', () => ({}));
vi.mock('@/lib/actions/add-ons', () => ({}));
vi.mock('@/lib/actions/chat-access-requests', () => ({}));
vi.mock('sonner', () => ({
  toast,
}));

// The brand's first tracking run: none going unless a test says so, and whether the page asked.
const firstRun = vi.hoisted(() => ({ run: null as unknown, asked: [] as boolean[] }));
vi.mock('@/hooks/use-first-run', () => ({
  useFirstRun: ({ enabled }: { enabled: boolean }) => {
    firstRun.asked.push(enabled);
    return enabled ? firstRun.run : null;
  },
}));

const { default: ContentPage } = await import('./page');
const { ChatPageSetterContext } = await import('@/components/chat/panel/chat-panel-context');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const OPPORTUNITY: ContentOpportunity = {
  id: 'o1',
  brandId: 'b1',
  title: 'Office coffee subscriptions',
  description: 'A page AI answers lack.',
  type: 'owned',
  impact: 'high',
  opportunityScore: 74,
  status: 'new',
  source: 'system',
  sourceData: {},
  createdAt: '2026-10-20T10:00:00Z',
  updatedAt: '2026-10-20T10:00:00Z',
} as ContentOpportunity;

let container: HTMLDivElement;
let root: Root;
const openUpgrade = vi.fn();

async function render(isLocked: boolean) {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <UpgradeDialogContext.Provider
          value={{ isLocked, reason: 'ended', adminName: null, openUpgrade }}
        >
          <ContentPage />
        </UpgradeDialogContext.Provider>
      </NextIntlClientProvider>,
    );
  });
  await act(async () => {});
}

const buttonNamed = (name: string) =>
  [...document.body.querySelectorAll<HTMLButtonElement>('button')].find(
    // An icon button is named by its aria-label.
    (b) => (b.textContent?.trim() || b.getAttribute('aria-label')) === name,
  )!;
const pickRow = async () => {
  const box = container.querySelector<HTMLElement>('tbody [role="checkbox"]')!;
  await act(async () => box.click());
};
const rowItem = async (item: string) => {
  const trigger = container.querySelector<HTMLElement>(
    '[aria-label="Actions for Office coffee subscriptions"]',
  )!;
  await act(async () => trigger.click());
  const found = [...document.body.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
    (el) => el.textContent === item,
  )!;
  await act(async () => found.click());
};

beforeEach(() => {
  vi.clearAllMocks();
  firstRun.run = null;
  firstRun.asked = [];
  viewer.canManage = true;
  opened.newOpportunities = false;
  opened.newContent = false;
  detail.id = null;
  window.history.replaceState(null, '', '/dashboard/content');
  content.getOpportunities.mockResolvedValue({
    opportunities: [OPPORTUNITY],
    total: 1,
    aggregates: { avgScore: 74, highImpactCount: 1, sentCount: 0, signalCount: 0 },
  });
  content.getOpportunityColumns.mockImplementation(
    async (_brandId: string, _filters: unknown, columns: { status: string }[]) =>
      columns.map(({ status }) => ({
        status,
        opportunities: status === 'new' ? [OPPORTUNITY] : [],
        total: status === 'new' ? 1 : 0,
      })),
  );
  content.updateOpportunityStatus.mockResolvedValue(undefined);
  content.getOpportunityPrompts.mockResolvedValue([]);
  content.getOpportunityTopics.mockResolvedValue([]);
  content.getContentUsage.mockResolvedValue(null);
  content.getOpportunityAvailability.mockResolvedValue({
    needs: 3,
    open: 1,
    covered: 2,
    noAnswers: 0,
    angles: 0,
    topics: {},
    promptOpportunity: {},
  });
  content.bulkUpdateStatus.mockResolvedValue({ updated: 1 });
  content.getWorkflowDestination.mockResolvedValue({ ready: true, host: 'hooks.example' });
  content.getWebhookConfig.mockResolvedValue({
    webhookUrl: 'https://hooks.example/acme',
    webhookSecret: '',
    isActive: true,
    events: ['opportunity.sent'],
  });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

/** The text of the (i) beside the list's Available count. */
const flowTip = () =>
  document
    .querySelector('[data-slot="info-tip"][aria-label="How new opportunities arrive"]')
    ?.parentElement?.querySelector('[data-slot="info-tip-text"]')?.textContent;

describe('Content Opportunities loading order (owner, 10 Dec 2026)', () => {
  // The reads go side by side through a route; they ran one at a time as
  // server actions, so the page took their sum (about 9 s on a big brand).
  it('reads the filters’ options beside the list, and the usage card and what is left after it', async () => {
    let release = () => {};
    const list = await content.getOpportunities();
    content.getOpportunities.mockImplementation(
      () => new Promise((resolve) => (release = () => resolve(list))),
    );
    await render(false);
    expect(content.getOpportunities).toHaveBeenCalled();
    expect(content.getOpportunityPrompts).toHaveBeenCalledWith('b1');
    expect(content.getOpportunityTopics).toHaveBeenCalledWith('b1');
    // Read again when the list's size changes, so they wait for its first read.
    expect(content.getContentUsage).not.toHaveBeenCalled();
    expect(content.getOpportunityAvailability).not.toHaveBeenCalled();

    await act(async () => release());
    await act(async () => {});
    expect(content.getContentUsage).toHaveBeenCalledWith('b1');
    expect(content.getOpportunityAvailability).toHaveBeenCalledWith('b1');
  });
});

describe('Content Opportunities counters (Content test 2026-11-19, item 10)', () => {
  it('counts the open ones as Available, and opens on the list without number cards', async () => {
    content.getOpportunities.mockResolvedValue({
      opportunities: [OPPORTUNITY],
      total: 265,
      open: 60,
      aggregates: { avgScore: 78, highImpactCount: 159, sentCount: 0, signalCount: 0 },
    });
    await render(false);
    expect(container.textContent).toContain('60 Available');
    expect(container.textContent).not.toContain('265 Available');
    // Total, High impact and Avg. score are gone (owner, 9 Dec 2026).
    expect(container.textContent).not.toContain('Total Opportunities');
    expect(container.textContent).not.toContain('High Impact');
    expect(container.textContent).not.toContain('Avg. Score');
  });
});

describe('Content Opportunities on a read-only workspace', () => {
  it('asks the AI for nothing: New opens the upgrade dialog, not its own', async () => {
    await render(true);
    await act(async () => buttonNamed('New opportunities').click());
    expect(openUpgrade).toHaveBeenCalledExactlyOnceWith('Generating opportunities needs a plan');
    expect(opened.newOpportunities).toBe(false);
  });

  it('opens the upgrade dialog from the bulk bar, without asking first', async () => {
    await render(true);
    await pickRow();
    await act(async () => buttonNamed('Send 1 to Workflow').click());
    expect(openUpgrade).toHaveBeenLastCalledWith('Sending to your workflow needs a plan');
    await act(async () => buttonNamed('Done').click());
    expect(openUpgrade).toHaveBeenLastCalledWith('Marking opportunities done needs a plan');
    await act(async () => buttonNamed('Dismiss 1').click());
    expect(openUpgrade).toHaveBeenLastCalledWith('Dismissing opportunities needs a plan');
    await act(async () => buttonNamed('Delete').click());
    expect(openUpgrade).toHaveBeenLastCalledWith('Deleting opportunities needs a plan');
    expect(openUpgrade).toHaveBeenCalledTimes(4);
    // No confirmation opened, and nothing sent or changed.
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(content.bulkSendToWebhook).not.toHaveBeenCalled();
    expect(content.bulkUpdateStatus).not.toHaveBeenCalled();
    expect(content.bulkDeleteOpportunities).not.toHaveBeenCalled();
  });

  it('opens the upgrade dialog from the row’s menu', async () => {
    await render(true);
    await rowItem('Send to Editor');
    expect(openUpgrade).toHaveBeenLastCalledWith('Creating content needs a plan');
    await rowItem('Send to Plan');
    expect(openUpgrade).toHaveBeenLastCalledWith('Marking priorities needs a plan');
    await rowItem('Send to Workflow');
    expect(openUpgrade).toHaveBeenLastCalledWith('Sending to your workflow needs a plan');
    await rowItem('Dismiss');
    expect(openUpgrade).toHaveBeenLastCalledWith('Dismissing opportunities needs a plan');
    expect(opened.newContent).toBe(false);
    expect(plan.setPlanRowPriority).not.toHaveBeenCalled();
    expect(content.sendToWebhook).not.toHaveBeenCalled();
    expect(content.updateOpportunityStatus).not.toHaveBeenCalled();
  });

  it('shows the workflow settings, and saves or tests nothing', async () => {
    await render(true);
    await act(async () => buttonNamed('Webhook Settings').click());
    await act(async () => {});
    expect(content.getWebhookConfig).toHaveBeenCalledWith('b1');
    await act(async () => buttonNamed('Save Webhook').click());
    expect(openUpgrade).toHaveBeenLastCalledWith('Saving the workflow settings needs a plan');
    await act(async () => buttonNamed('Test Webhook').click());
    expect(openUpgrade).toHaveBeenLastCalledWith('Testing the workflow needs a plan');
    expect(content.saveWebhookConfig).not.toHaveBeenCalled();
    expect(content.testWebhook).not.toHaveBeenCalled();
  });
});

describe('Send to workflow asks first, naming where it goes (UX-02)', () => {
  // Every dialog open, the opportunity drawer's too.
  const dialogText = () =>
    [...document.body.querySelectorAll('[role="dialog"]')].map((d) => d.textContent).join(' ');
  const dialogButton = (name: string) =>
    [...document.body.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].find(
      (b) => b.textContent?.trim() === name,
    )!;

  it('sends the selected ones only once confirmed, naming the webhook’s host and the count', async () => {
    content.bulkSendToWebhook.mockResolvedValue({ success: true, sent: 1, failed: 0 });
    await render(false);
    expect(content.getWorkflowDestination).toHaveBeenCalledWith('b1');
    await pickRow();
    await act(async () => buttonNamed('Send 1 to Workflow').click());
    expect(dialogText()).toContain('Send this opportunity to your workflow?');
    expect(dialogText()).toContain('It goes to your webhook at hooks.example');
    expect(dialogText()).not.toContain('https://');
    expect(content.bulkSendToWebhook).not.toHaveBeenCalled();

    await act(async () => dialogButton('Send').click());
    expect(content.bulkSendToWebhook).toHaveBeenCalledExactlyOnceWith(['o1']);
  });

  it('asks from the row’s menu too, and Cancel sends nothing', async () => {
    content.sendToWebhook.mockResolvedValue({ success: true, webhookStatus: 200 });
    await render(false);
    await rowItem('Send to Workflow');
    expect(dialogText()).toContain('hooks.example');
    await act(async () => dialogButton('Cancel').click());
    expect(content.sendToWebhook).not.toHaveBeenCalled();

    await rowItem('Send to Workflow');
    await act(async () => dialogButton('Send').click());
    expect(content.sendToWebhook).toHaveBeenCalledExactlyOnceWith('o1');
  });

  it('offers Connect a workflow instead while no webhook takes opportunities', async () => {
    content.getWorkflowDestination.mockResolvedValue({ ready: false, host: null });
    await render(false);
    await pickRow();
    expect(buttonNamed('Send 1 to Workflow')).toBeUndefined();
    await act(async () => buttonNamed('Connect a workflow').click());
    // The webhook settings, where it is set up.
    expect(content.getWebhookConfig).toHaveBeenCalledWith('b1');
    expect(dialogText()).toContain('Webhook Settings');
    expect(content.bulkSendToWebhook).not.toHaveBeenCalled();
  });

  it('offers Connect a workflow in the row’s menu as well', async () => {
    content.getWorkflowDestination.mockResolvedValue({ ready: false, host: 'hooks.example' });
    await render(false);
    await rowItem('Connect a workflow');
    expect(dialogText()).toContain('Webhook Settings');
    expect(content.sendToWebhook).not.toHaveBeenCalled();
  });

  it("hands the drawer's panel the same question and Connect a workflow", async () => {
    window.history.replaceState(null, '', '/dashboard/content?opportunity=o1');
    await render(false);
    expect(detail.id).toBe('o1');
    const panel = detail.workflowSend as PanelWorkflow;
    expect(panel?.missing).toBe(false);
    const send = vi.fn();
    await act(async () => panel!.ask(send));
    expect(dialogText()).toContain('It goes to your webhook at hooks.example');
    expect(send).not.toHaveBeenCalled();
    await act(async () => dialogButton('Send').click());
    expect(send).toHaveBeenCalledTimes(1);

    act(() => root.unmount());
    root = createRoot(container);
    content.getWorkflowDestination.mockResolvedValue({ ready: false, host: null });
    await render(false);
    const missing = detail.workflowSend as PanelWorkflow;
    expect(missing?.missing).toBe(true);
    await act(async () => missing!.connect());
    expect(dialogText()).toContain('Webhook Settings');
  });

  it('still sends after the question when the webhook can’t be read, without a host', async () => {
    content.getWorkflowDestination.mockRejectedValue(new Error('down'));
    content.sendToWebhook.mockResolvedValue({ success: true, webhookStatus: 200 });
    await render(false);
    await rowItem('Send to Workflow');
    expect(dialogText()).toContain('It goes to your connected webhook');
    await act(async () => dialogButton('Send').click());
    expect(content.sendToWebhook).toHaveBeenCalledExactlyOnceWith('o1');
  });
});

describe('the usage card and New without an active plan', () => {
  // The server reads limits of 0 and `noPlan` once the plan has ended.
  const usage = (over: Record<string, unknown> = {}) => ({
    plan: 'growth',
    planName: 'Growth',
    periodStart: '2026-10-01T00:00:00.000Z',
    periodEnd: '2026-11-01T00:00:00.000Z',
    opportunities: { used: 2, limit: 0, remaining: 0, perRequest: 0, noPlan: true },
    briefs: { used: 4, limit: 0, remaining: 0, noPlan: true },
    noPlan: true,
    ...over,
  });

  it('says "No active plan", not "Limit reached" or the old plan, and New opens the plan dialog', async () => {
    content.getContentUsage.mockResolvedValue(usage());
    await render(true);
    expect(container.textContent).toContain('No active plan');
    expect(container.textContent).not.toContain('Limit reached');
    expect(container.textContent).not.toContain('Growth plan');
    expect(container.textContent).not.toContain('used up');
    // The usage card: the counts used, no red bar or line.
    const card = [...container.querySelectorAll('[data-slot="card"]')].find((el) =>
      el.textContent?.includes('Your content allowance this month'),
    )!;
    expect(card.textContent).toContain('New opportunities2');
    expect(card.querySelector('.text-red-600, .bg-red-500')).toBeNull();
    // Nothing renews without a plan: the hint says what counts, not when it resets.
    const hint = card.querySelector('[data-slot="info-tip-text"]')!.textContent;
    expect(hint).toContain('Every new opportunity counts once');
    expect(hint).not.toContain('when your subscription renews');
    expect(buttonNamed('New opportunities').disabled).toBe(false);
    await act(async () => buttonNamed('New opportunities').click());
    expect(openUpgrade).toHaveBeenCalledExactlyOnceWith('Generating opportunities needs a plan');
  });

  it('still says "Limit reached" with the plan, and keeps New off, once an active plan is used up', async () => {
    content.getContentUsage.mockResolvedValue({
      ...usage(),
      noPlan: undefined,
      opportunities: { used: 50, limit: 50, remaining: 0, perRequest: 5 },
      briefs: { used: 4, limit: 50, remaining: 46 },
    });
    await render(false);
    expect(container.textContent).toContain('Limit reached');
    expect(container.textContent).toContain('Growth plan');
    expect(container.textContent).not.toContain('No active plan');
    const card = [...container.querySelectorAll('[data-slot="card"]')].find((el) =>
      el.textContent?.includes('Your content allowance this month'),
    )!;
    expect(card.querySelector('[data-slot="info-tip-text"]')!.textContent).toContain(
      "Unused allowance doesn't carry over. Both reset on Nov 1, when your subscription renews.",
    );
    expect(buttonNamed('New opportunities').disabled).toBe(true);
    // The (i) beside Available says nightly runs stop too, until the renewal.
    expect(flowTip()).toBe(
      "This month's new opportunities are used up. Nightly runs add more again from Nov 1.",
    );
  });
});

describe('Content Opportunities (i) on why none arrive overnight', () => {
  it('says every need has an opportunity once none is left open, with no note above the list', async () => {
    content.getOpportunityAvailability.mockResolvedValue({
      needs: 3,
      open: 0,
      covered: 3,
      noAnswers: 0,
      angles: 0,
      topics: {},
      promptOpportunity: {},
    });
    await render(false);
    expect(flowTip()).toContain('Every need you track already has an opportunity');
    // Nothing pops in above the cards once the reads come in.
    expect(container.querySelector('[role="status"]')).toBeNull();
  });

  it('says how opportunities arrive while needs are still open', async () => {
    await render(false);
    expect(flowTip()).toBe(
      'Opportunities are generated automatically as your tracking data comes in.',
    );
  });
});

describe('the Impact column (owner, 10 Dec 2026)', () => {
  // Impact read 'High' at 47 and 'Low' at 71: it was the model's own rating.
  // It now follows the score (00605), and the (i) on the column says how.
  it('says beside its header that impact comes from the score', async () => {
    await render(false);
    const tip = document
      .querySelector('[data-slot="info-tip"][aria-label="How impact is set"]')
      ?.parentElement?.querySelector('[data-slot="info-tip-text"]')?.textContent;
    expect(tip).toBe(
      'Impact comes from the score, so the two always agree. High is a score of 75 or more, Medium 50 to 74, Low below 50.',
    );
  });
});

describe('the search and filters stay in view (owner, 12 Dec 2026)', () => {
  it('scrolls the rows inside the card under a header that stays, below the filters', async () => {
    await render(false);
    const scroller = container.querySelector<HTMLElement>('[data-slot="table-container"]')!;
    expect(scroller.className).toContain('overflow-auto');
    expect(scroller.className).toContain('max-h-[calc(100dvh-12rem)]');
    expect(scroller.querySelector('table')!.className).toContain('[&_thead_th]:sticky');
    // The search and the filters sit on the same card, above the rows.
    const card = scroller.closest('[data-tour="content"]')!;
    const search = card.querySelector('input[placeholder="Search opportunities"]')!;
    expect(search).not.toBeNull();
    expect(
      search.compareDocumentPosition(scroller) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });
});

describe('Content Opportunities on an active plan', () => {
  it('runs the actions', async () => {
    await render(false);
    await act(async () => buttonNamed('New opportunities').click());
    expect(opened.newOpportunities).toBe(true);
    await pickRow();
    await act(async () => buttonNamed('Done').click());
    expect(content.bulkUpdateStatus).toHaveBeenCalledWith(['o1'], 'done');
    await pickRow();
    // Named by the rows it dismisses, which can be restored (UX-08).
    await act(async () => buttonNamed('Dismiss 1').click());
    const dialog = document.querySelector('[role="dialog"]')?.textContent;
    expect(dialog).toContain('Dismiss opportunities?');
    expect(dialog).toContain(
      'This will dismiss 1 opportunity. You can restore it from the Dismissed status filter.',
    );
    expect(dialog).not.toContain("can't be undone");
    expect(openUpgrade).not.toHaveBeenCalled();
  });
});

describe('the Sources filter', () => {
  it('shows each hint in full, in a menu wider than its trigger, with nothing truncated', async () => {
    await render(false);
    const trigger = container.querySelector<HTMLElement>('[aria-label="Source"]')!;
    await act(async () => trigger.click());
    const popup = document.body.querySelector<HTMLElement>('[data-slot="select-content"]')!;
    expect(popup.className).toContain('w-auto');
    expect(popup.className).toContain('min-w-(--anchor-width)');
    for (const hint of [
      'Suggested automatically as tracking data comes in',
      'Sent from a task in the Action Center',
    ]) {
      const el = [...popup.querySelectorAll<HTMLElement>('span')].find(
        (e) => e.textContent === hint,
      )!;
      expect(el).toBeTruthy();
      expect(el.className).toContain('whitespace-normal');
      expect(el.closest('.truncate')).toBeNull();
    }
  });
});

describe('Content Opportunities for an analyst or an agency partner', () => {
  const labels = () =>
    [...document.body.querySelectorAll('button, [role="menuitem"]')].map((el) =>
      el.textContent?.trim(),
    );

  // 2026-11-03: sending to the webhook is for admins and managers too, so
  // nothing is left to do in bulk.
  it('gives no boxes to tick, so no bulk bar', async () => {
    viewer.canManage = false;
    await render(false);
    expect(container.querySelector('tbody [role="checkbox"]')).toBeNull();
    expect(container.querySelector('thead [role="checkbox"]')).toBeNull();
    for (const label of ['Send 1 to Workflow', 'Done', 'Delete']) {
      expect(labels(), label).not.toContain(label);
    }
    expect(labels().some((label) => /^Dismiss \d/.test(label ?? ''))).toBe(false);
  });

  it('leaves New opportunities out, and says who generates opportunities', async () => {
    viewer.canManage = false;
    await render(false);
    expect(labels()).not.toContain('New opportunities');
    expect(container.textContent).toContain('Ask an admin or a manager to generate opportunities.');
  });

  it("leaves Send to workflow and Dismiss out of the row's menu", async () => {
    viewer.canManage = false;
    await render(false);
    const trigger = container.querySelector<HTMLElement>(
      '[aria-label="Actions for Office coffee subscriptions"]',
    )!;
    await act(async () => trigger.click());
    expect(document.body.querySelector('[role="menu"]')).not.toBeNull();
    for (const label of ['Send to Workflow', 'Connect a workflow', 'Dismiss']) {
      expect(labels(), label).not.toContain(label);
    }
    // The webhook isn't read for them.
    expect(content.getWorkflowDestination).not.toHaveBeenCalled();
  });
});

describe('A "+ New" request for one prompt', () => {
  // An in-memory localStorage holding the running job: the test environment has none.
  const store = new Map<string, string>();
  beforeEach(() => {
    store.clear();
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      value: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => void store.set(key, value),
        removeItem: (key: string) => void store.delete(key),
      },
    });
  });
  afterEach(() => {
    vi.useRealTimers();
    Reflect.deleteProperty(window, 'localStorage');
  });

  it('offers the open opportunity that already answers the prompt', async () => {
    localStorage.setItem(
      'aeo:content-generation',
      JSON.stringify({ brandId: 'b1', jobId: 'j1', startedAt: Date.now(), count: 1 }),
    );
    content.getGenerationJobStatus.mockResolvedValue({
      status: 'completed',
      progress: null,
      result: { generated: 0, duplicates: 0, existingId: 'o9' },
      failedReason: null,
    });
    vi.useFakeTimers();
    await render(false);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });

    expect(toast).toHaveBeenCalledWith('This prompt already has an opportunity', {
      action: { label: 'Open existing', onClick: expect.any(Function) },
    });
    await act(async () => toast.mock.calls[0][1].action.onClick());
    expect(detail.id).toBe('o9');
    expect(new URL(window.location.href).searchParams.get('opportunity')).toBe('o9');
  });

  it('says why fewer came back than were asked for', async () => {
    localStorage.setItem(
      'aeo:content-generation',
      JSON.stringify({ brandId: 'b1', jobId: 'j1', startedAt: Date.now(), count: 3 }),
    );
    content.getGenerationJobStatus.mockResolvedValue({
      status: 'completed',
      progress: null,
      result: {
        generated: 1,
        duplicates: 0,
        scope: { focus: 'auto', requested: 3, needs: 11, covered: 10, noAnswers: 0 },
      },
      failedReason: null,
    });
    vi.useFakeTimers();
    await render(false);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });

    expect(toast.success).toHaveBeenCalledWith('1 of 3 opportunities created', {
      description:
        '10 needs already have one. Add prompts for new needs, or use Another angle on an opportunity.',
    });
  });
});

describe('Content Opportunities while the first tracking run goes on', () => {
  beforeEach(() => {
    content.getOpportunities.mockResolvedValue({
      opportunities: [],
      total: 0,
      aggregates: { avgScore: 0, highImpactCount: 0, sentCount: 0, signalCount: 0 },
    });
  });

  it('says the first results are on their way in place of "No content opportunities yet"', async () => {
    firstRun.run = {
      brandId: 'b1',
      queued: false,
      progress: { current: 6, total: 24 },
      left: { minutes: 9 },
    };
    await render(false);
    expect(container.textContent).toContain('Your first answers are arriving (6 of 24) · ~9 min.');
    expect(container.textContent).not.toContain('No content opportunities yet');
  });

  it('keeps its own empty state once the first run is done, and reads it only for the empty list', async () => {
    await render(false);
    expect(container.textContent).toContain('No content opportunities yet');
    content.getOpportunities.mockResolvedValue({
      opportunities: [OPPORTUNITY],
      total: 1,
      aggregates: { avgScore: 74, highImpactCount: 1, sentCount: 0, signalCount: 0 },
    });
    firstRun.asked = [];
    act(() => root.unmount());
    root = createRoot(container);
    await render(false);
    expect(firstRun.asked.at(-1)).toBe(false);
  });
});

// The owner's plan (2026-11-16, item 8): Chat's side panel sees the sort, the search and the
// page of opportunities on screen, with how many match.
describe("what Chat's side panel sees", () => {
  async function renderWithPanel(setPage: (page: unknown) => void) {
    await act(async () => {
      root.render(
        <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
          <ChatPageSetterContext.Provider value={setPage}>
            <UpgradeDialogContext.Provider
              value={{ isLocked: false, reason: 'ended', adminName: null, openUpgrade }}
            >
              <ContentPage />
            </UpgradeDialogContext.Provider>
          </ChatPageSetterContext.Provider>
        </NextIntlClientProvider>,
      );
    });
    await act(async () => {});
  }

  it('tells the sort the URL names, and once read the opportunities on screen and the total', async () => {
    window.history.replaceState(null, '', '/dashboard/content?sort=oldest&opportunity=o1');
    content.getOpportunities.mockResolvedValue({
      opportunities: [OPPORTUNITY, { ...OPPORTUNITY, id: 'o2', title: 'Decaf guide' }],
      total: 140,
      aggregates: { avgScore: 74, highImpactCount: 1, sentCount: 0, signalCount: 0 },
    });
    const setPage = vi.fn();
    await renderWithPanel(setPage);
    expect(setPage.mock.lastCall![0].view).toEqual({
      sort: { key: 'oldest', dir: 'asc' },
      rows: [
        { ref: 'o1', label: 'Office coffee subscriptions' },
        { ref: 'o2', label: 'Decaf guide' },
      ],
      total: 140,
    });
  });

  it('sends no rows or count while the list is read', async () => {
    content.getOpportunities.mockReturnValue(new Promise(() => {}));
    const setPage = vi.fn();
    await renderWithPanel(setPage);
    expect(setPage.mock.lastCall![0].view).toEqual({ sort: { key: 'newest', dir: 'desc' } });
  });
});

/**
 * The redesign's header, as the Action Center's: one title for Content with
 * this page's line under it, then Content's tabs and the page's actions in
 * one row: Export CSV and Webhook Settings as icons named on hover, New
 * opportunities the one word button.
 */
describe('the header', () => {
  const row = () => container.querySelector<HTMLElement>('[data-slot="content-tabs-row"]')!;
  const actions = () => row().querySelector<HTMLElement>('[data-slot="content-actions"]')!;
  const tip = () => document.querySelector('[data-slot="tooltip-content"]');
  async function hover(el: HTMLElement) {
    await act(async () => {
      el.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      el.dispatchEvent(new MouseEvent('mouseenter', { bubbles: false }));
      el.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
    });
    await act(async () => new Promise((resolve) => setTimeout(resolve, 250)));
  }

  it('titles the area Content, names the page for screen readers, and keeps its line', async () => {
    await render(false);
    const h1 = container.querySelector('h1')!;
    expect(h1.textContent).toBe('Content: Opportunities');
    expect(h1.querySelector('.sr-only')?.textContent).toBe(': Opportunities');
    expect(container.textContent).toContain(
      'AI-powered content recommendations to improve your visibility in AI-generated answers.',
    );
    expect(container.textContent).not.toContain('Content Opportunities');
  });

  it('puts Content’s tabs and the page’s actions in one row, the word button last', async () => {
    await render(false);
    expect(row().querySelector('[data-testid="content-tabs"]')?.getAttribute('data-section')).toBe(
      '/dashboard/content',
    );
    const named = [...actions().querySelectorAll('button')].map(
      (b) => b.textContent?.trim() || b.getAttribute('aria-label'),
    );
    expect(named).toEqual(['Export CSV', 'Webhook Settings', 'New opportunities']);
  });

  it('shows Export CSV and Webhook Settings as icons, named on hover only', async () => {
    await render(false);
    for (const name of ['Export CSV', 'Webhook Settings']) {
      const button = actions().querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`)!;
      expect(button.textContent, name).toBe('');
      const span = button.closest<HTMLElement>('[data-slot="header-icon-action"]')!;
      expect(span, name).not.toBeNull();
      // Never pinned open.
      expect(tip(), name).toBeNull();
      await hover(span);
      expect(tip()?.textContent, name).toBe(name);
      await act(async () => {
        span.dispatchEvent(new MouseEvent('mouseout', { bubbles: true }));
        span.dispatchEvent(new MouseEvent('mouseleave', { bubbles: false }));
      });
      await act(async () => new Promise((resolve) => setTimeout(resolve, 50)));
    }
  });

  it('opens the webhook settings and exports from the icons, as before', async () => {
    content.getOpportunities.mockResolvedValue({
      opportunities: [OPPORTUNITY],
      total: 1,
      aggregates: { avgScore: 74, highImpactCount: 1, sentCount: 0, signalCount: 0 },
    });
    await render(false);
    await act(async () =>
      actions().querySelector<HTMLButtonElement>('button[aria-label="Webhook Settings"]')!.click(),
    );
    await act(async () => {});
    expect(content.getWebhookConfig).toHaveBeenCalledWith('b1');
    expect(
      actions().querySelector<HTMLButtonElement>('button[aria-label="Export CSV"]')!.disabled,
    ).toBe(false);
  });

  it('keeps the reason New is off reachable, in its tooltip and description', async () => {
    content.getContentUsage.mockResolvedValue({
      plan: 'growth',
      planName: 'Growth',
      periodStart: '2026-10-01T00:00:00.000Z',
      periodEnd: '2026-11-01T00:00:00.000Z',
      opportunities: { used: 50, limit: 50, remaining: 0, perRequest: 5 },
      briefs: { used: 4, limit: 50, remaining: 46 },
    });
    await render(false);
    const button = [...actions().querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === 'New opportunities',
    )!;
    expect(button.disabled).toBe(true);
    const wrapper = button.closest<HTMLElement>('[data-slot="disabled-reason"]')!;
    expect(wrapper.getAttribute('tabindex')).toBe('0');
    const described = (button.getAttribute('aria-describedby') ?? '')
      .split(' ')
      .map((id) => document.getElementById(id)?.textContent)
      .join(' ');
    expect(described).toContain('Monthly limit reached. Resets on Nov 1.');
  });

  it('keeps the title and the tabs without a brand', async () => {
    brandState.activeBrandId = null as unknown as string;
    try {
      await render(false);
      expect(container.querySelector('h1')?.textContent).toBe('Content: Opportunities');
      expect(row().querySelector('[data-testid="content-tabs"]')).not.toBeNull();
      expect(row().querySelector('[data-slot="content-actions"]')).toBeNull();
    } finally {
      brandState.activeBrandId = 'b1';
    }
  });
});

describe('Content Opportunities hide topics my site has (item 10)', () => {
  const lastFilters = () => content.getOpportunities.mock.lastCall?.[1] as Record<string, unknown>;
  const box = () =>
    Array.from(container.querySelectorAll('label')).find((l) =>
      l.textContent?.includes('Hide topics my site has'),
    )!;

  it('lists them all until ticked, then asks without them and keeps it in the URL', async () => {
    await render(false);
    expect(lastFilters().hideOnSite).toBeUndefined();

    await act(async () => {
      box().querySelector('button')!.click();
    });
    expect(lastFilters().hideOnSite).toBe('1');
    expect(new URL(window.location.href).searchParams.get('onSite')).toBe('hide');
  });

  it('reads it from the URL', async () => {
    window.history.replaceState(null, '', '/dashboard/content?onSite=hide');
    await render(false);
    expect(lastFilters().hideOnSite).toBe('1');
  });
});

describe('the funnel stage (owner, 12 Dec 2026)', () => {
  const lastFilters = () => content.getOpportunities.mock.lastCall?.[1] as Record<string, unknown>;
  const stageRow = () => container.querySelector<HTMLElement>('[data-slot="opportunity-stages"]');
  const chips = () => [...stageRow()!.querySelectorAll<HTMLButtonElement>('button[data-stage]')];
  const chip = (stage: string) =>
    stageRow()!.querySelector<HTMLButtonElement>(`button[data-stage="${stage}"]`)!;
  const listed = (stages: Record<string, number> | undefined, opportunities = [OPPORTUNITY]) =>
    content.getOpportunities.mockResolvedValue({
      opportunities,
      total: opportunities.length,
      aggregates: { avgScore: 74, highImpactCount: 1, sentCount: 0, signalCount: 0 },
      ...(stages ? { stages } : {}),
    });

  it('leads the line under the title with its stage, and leaves it out without an intent', async () => {
    listed(undefined, [
      { ...OPPORTUNITY, sourceData: { intent: 'best-top' } },
      { ...OPPORTUNITY, id: 'o2', title: 'Coffee machines compared', sourceData: {} },
    ]);
    await render(false);
    const [first, second] = [...container.querySelectorAll('tbody tr')];
    const line = [...first.querySelectorAll('p')].find((p) =>
      p.textContent?.includes('A page AI answers lack.'),
    )!;
    expect(line.firstElementChild?.getAttribute('data-stage')).toBe('choose');
    expect(line.firstElementChild?.textContent).toBe('Choose · BOFU');
    // Not a column of its own: the title keeps the row's width at 1024px.
    expect([...container.querySelectorAll('thead th')].map((th) => th.textContent)).not.toContain(
      'Funnel stage',
    );
    expect(second.querySelector('[data-stage]')).toBeNull();
  });

  it('counts each stage with the list, and a chip narrows to its stage until clicked again', async () => {
    listed({ learn: 14, compare: 6, choose: 4, none: 0 });
    await render(false);
    // Only the page's own read asks for the counts, without a stage at first.
    expect(lastFilters()).toMatchObject({ withStages: '1' });
    expect(lastFilters().stage).toBeUndefined();
    expect(chips().map((c) => c.textContent)).toEqual(['Learn · 14', 'Compare · 6', 'Choose · 4']);
    expect(stageRow()!.querySelector('[data-slot="info-tip"]')?.getAttribute('aria-label')).toBe(
      'Where the stage comes from',
    );

    await act(async () => chip('compare').click());
    expect(lastFilters().stage).toBe('compare');
    expect(chip('compare').getAttribute('aria-pressed')).toBe('true');
    expect(new URL(window.location.href).searchParams.get('stage')).toBe('compare');

    await act(async () => chip('compare').click());
    expect(lastFilters().stage).toBeUndefined();
    expect(new URL(window.location.href).searchParams.get('stage')).toBeNull();
  });

  it('shows No stage only when some have none, and leaves a stage at 0 unclickable', async () => {
    listed({ learn: 3, compare: 0, choose: 1, none: 2 });
    await render(false);
    expect(chips().map((c) => c.textContent)).toEqual([
      'Learn · 3',
      'Compare · 0',
      'Choose · 1',
      'No stage · 2',
    ]);
    expect(chip('compare').disabled).toBe(true);
    await act(async () => chip('none').click());
    expect(lastFilters().stage).toBe('none');
  });

  it('leaves the row out when the counts are not read', async () => {
    listed(undefined);
    await render(false);
    expect(stageRow()).toBeNull();
  });

  it('reads the stage from the URL, names it in the picker, and clears it with the filters', async () => {
    window.history.replaceState(null, '', '/dashboard/content?stage=learn');
    listed({ learn: 0, compare: 0, choose: 0, none: 0 }, []);
    await render(false);
    expect(lastFilters().stage).toBe('learn');
    const picker = container.querySelector<HTMLElement>('[aria-label="Funnel stage"]')!;
    expect(picker.textContent).toContain('Learn');

    await act(async () => buttonNamed('Clear filters').click());
    expect(lastFilters().stage).toBeUndefined();
  });

  it('narrows the Board the same way', async () => {
    window.history.replaceState(null, '', '/dashboard/content?view=board&stage=choose');
    await render(false);
    expect(content.getOpportunityColumns.mock.lastCall![1]).toMatchObject({ stage: 'choose' });
    // The Board's columns don't ask for the counts: the list's read has them.
    expect(content.getOpportunityColumns.mock.lastCall![1]).not.toHaveProperty('withStages');
  });
});

describe('the Board (?view=board)', () => {
  const lastFilters = () => content.getOpportunities.mock.lastCall?.[1] as Record<string, unknown>;
  const board = () => container.querySelector('[data-slot="opportunity-board"]');
  // The trigger's text ends with its chevron.
  const hasStatusFilter = () =>
    [...container.querySelectorAll('[data-slot="select-trigger"]')].some((el) =>
      el.textContent?.startsWith('All Statuses'),
    );

  it('switches to the Board and keeps it in the URL, without the status filter or the pager', async () => {
    await render(false);
    expect(board()).toBeNull();
    expect(hasStatusFilter()).toBe(true);

    await act(async () => buttonNamed('Board').click());
    expect(new URL(window.location.href).searchParams.get('view')).toBe('board');
    expect(board()).not.toBeNull();
    expect(hasStatusFilter()).toBe(false);
    expect(container.querySelector('table')).toBeNull();
    // Each column read side by side, with the list's filters and no status.
    const [brandId, filters, columns] = content.getOpportunityColumns.mock.lastCall!;
    expect(brandId).toBe('b1');
    expect(filters).not.toHaveProperty('status');
    expect(columns).toEqual(
      ['new', 'reviewed', 'sent', 'in_progress', 'done'].map((status) => ({ status, limit: 20 })),
    );
    expect(board()!.querySelector('[data-column="new"] h3')?.textContent).toBe('New1');
  });

  it('says how the cards move behind an (i) beside the switch, on the Board only (owner, 10 Dec 2026)', async () => {
    // Its text is the button's description: the flow tip's sits beside it.
    const boardTip = () => {
      const tip = container.querySelector(
        '[data-slot="info-tip"][aria-label="How the cards move"]',
      );
      return tip
        ? document.getElementById(tip.getAttribute('aria-describedby')!)?.textContent
        : undefined;
    };
    await render(false);
    expect(boardTip()).toBeUndefined();

    await act(async () => buttonNamed('Board').click());
    expect(boardTip()).toBe(
      'Cards move on by themselves as their work moves in the Action Center or your workflow. Open a card to write it or send it on.',
    );
  });

  it('opens from the URL and reads the list without its status, which comes back on the list', async () => {
    window.history.replaceState(null, '', '/dashboard/content?view=board&status=done');
    await render(false);
    expect(board()).not.toBeNull();
    expect(lastFilters().status).toBeUndefined();

    await act(async () => buttonNamed('List').click());
    expect(board()).toBeNull();
    expect(lastFilters().status).toBe('done');
    expect(new URL(window.location.href).searchParams.get('view')).toBeNull();
  });

  it('opens a card in the panel, and marks a new one reviewed, then reads again', async () => {
    window.history.replaceState(null, '', '/dashboard/content?view=board');
    await render(false);
    const card = board()!.querySelector('[data-opportunity-id="o1"]')!;
    await act(async () =>
      card.querySelector<HTMLElement>('[data-action="content.board.open"]')!.click(),
    );
    expect(detail.id).toBe('o1');

    const reads = content.getOpportunityColumns.mock.calls.length;
    await act(async () =>
      card.querySelector<HTMLElement>('[data-action="content.board.reviewed"]')!.click(),
    );
    expect(content.updateOpportunityStatus).toHaveBeenCalledExactlyOnceWith('o1', 'reviewed');
    expect(content.getOpportunityColumns.mock.calls.length).toBeGreaterThan(reads);
  });

  it('opens the upgrade dialog from Mark as reviewed on a read-only workspace', async () => {
    window.history.replaceState(null, '', '/dashboard/content?view=board');
    await render(true);
    await act(async () =>
      board()!.querySelector<HTMLElement>('[data-action="content.board.reviewed"]')!.click(),
    );
    expect(openUpgrade).toHaveBeenCalledExactlyOnceWith(
      'Marking an opportunity reviewed needs a plan',
    );
    expect(content.updateOpportunityStatus).not.toHaveBeenCalled();
  });
});

describe('the ones AI names the brand for only sometimes (owner, 30 Dec 2026)', () => {
  const lastFilters = () => content.getOpportunities.mock.lastCall?.[1] as Record<string, unknown>;
  const chip = () =>
    container.querySelector<HTMLButtonElement>('[data-action="content.unsteadyOnly"]');
  const listed = (unsteadyCount: number | null) =>
    content.getOpportunities.mockResolvedValue({
      opportunities: [
        {
          ...OPPORTUNITY,
          unsteady: { prompts: 2, week: 0.25, month: 0.5, days: Array(30).fill(0.5) },
        },
      ],
      total: 1,
      aggregates: { avgScore: 74, highImpactCount: 1, sentCount: 0, signalCount: 0 },
      unsteadyCount,
    });

  it('labels the row, and the chip keeps only them until clicked again', async () => {
    listed(1);
    await render(false);
    expect(lastFilters()).toMatchObject({ withUnsteady: '1' });
    expect(lastFilters().unsteady).toBeUndefined();
    expect(container.querySelector('tbody [data-slot="unsteady-badge"]')).not.toBeNull();
    expect(chip()?.textContent).toBe('Sometimes named · 1');

    await act(async () => chip()!.click());
    expect(lastFilters().unsteady).toBe('1');
    expect(new URL(window.location.href).searchParams.get('named')).toBe('only');

    await act(async () => chip()!.click());
    expect(lastFilters().unsteady).toBeUndefined();
  });

  it('has no chip when there are none or they are unread', async () => {
    listed(null);
    await render(false);
    expect(chip()).toBeNull();
  });

  it('is read from the URL, for the Board too', async () => {
    window.history.replaceState(null, '', '/dashboard/content?view=board&named=only');
    listed(0);
    await render(false);
    expect(content.getOpportunityColumns.mock.lastCall![1]).toMatchObject({ unsteady: '1' });
    expect(chip()?.getAttribute('aria-pressed')).toBe('true');
  });

  it('is cleared with the other filters', async () => {
    window.history.replaceState(null, '', '/dashboard/content?named=only');
    content.getOpportunities.mockResolvedValue({
      opportunities: [],
      total: 0,
      aggregates: { avgScore: 0, highImpactCount: 0, sentCount: 0, signalCount: 0 },
      unsteadyCount: 0,
    });
    await render(false);
    expect(lastFilters().unsteady).toBe('1');
    await act(async () => buttonNamed('Clear filters').click());
    expect(lastFilters().unsteady).toBeUndefined();
  });
});
