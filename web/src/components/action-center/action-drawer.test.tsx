import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ActionItem } from '@/lib/actions/action-center';
import type { Signal } from '@/lib/signals/map';
import { parseTaskDetails } from '@/lib/action-center/task-details';
import { proofOf } from '@/lib/impact/proof';
import { parseChangeRevenue } from '@/lib/ai-ledger-changes';
import { rawChange, rawChangeRevenue, rawWindow } from '@/lib/__fixtures__/ai-ledger-changes';
import messages from '../../../messages/en.json';
import { UpgradeDialogContext } from '@/components/providers/upgrade-gate';
import { RoleContext, type TeamRole } from '@/components/providers/role-provider';

/**
 * Status, assignee and due date sit right under the drawer's header, ahead of
 * the tabs, rather than in a footer below the content: they are what someone
 * opening an action checks and changes first.
 */

const server = vi.hoisted(() => ({
  addTask: vi.fn(),
  assignAction: vi.fn(),
  deleteTask: vi.fn(),
  getActionDetail: vi.fn(),
  getPromptDemand: vi.fn(),
  setActionDueDate: vi.fn(),
  updateActionStatus: vi.fn(),
  markActionLive: vi.fn(),
  updateTaskStatus: vi.fn(),
  updateTaskTitle: vi.fn(),
}));
const toast = vi.hoisted(() => ({
  success: vi.fn(),
  error: vi.fn(),
  warning: vi.fn(),
  info: vi.fn(),
}));
const push = vi.hoisted(() => vi.fn());
const drafts = vi.hoisted(() => ({ getActionDrafts: vi.fn(), startDraftFromAction: vi.fn() }));
const taskCheck = vi.hoisted(() => ({ checkActionTask: vi.fn() }));
vi.mock('@/i18n/navigation', () => ({
  useRouter: () => ({ push }),
  // Start now's Chat opens beside the action (AC plan P-3).
  usePathname: () => '/dashboard/action-center/actions',
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock('@/lib/actions/action-center', () => server);
vi.mock('@/lib/actions/content-drafts', () => drafts);
vi.mock('@/lib/actions/action-task-check', () => taskCheck);
vi.mock('sonner', () => ({ toast }));
// The brand has an active webhook (AC-004), at hooks.zapier.com.
const taskSend = vi.hoisted(() => ({
  getTaskWebhook: vi.fn(async () => ({ ready: true, host: 'hooks.zapier.com' })),
  sendActionTask: vi.fn(),
}));
vi.mock('@/lib/actions/action-task-send', () => taskSend);
// A topic action's prompts and pages (AC maturity PR 1); none for other actions.
const targetsServer = vi.hoisted(() => ({ getActionTargets: vi.fn() }));
vi.mock('@/lib/actions/action-targets', () => targetsServer);
// A closed action's result (History's drawer detail, moved here); none by default.
const historyServer = vi.hoisted(() => ({ getActionResult: vi.fn(async () => null) }));
vi.mock('@/lib/actions/action-history', () => historyServer);

const { ActionDrawer } = await import('./action-drawer');
const { BUSINESS_HUB_URL } = await import('@/lib/business-hub/links');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const action: ActionItem = {
  id: 'a1',
  actionNo: 7,
  category: 'recover',
  kind: 'recover_lost_citations',
  impact: 'high',
  priorityScore: 72,
  priorityLevel: 'high',
  priorityReason: null,
  status: 'in_progress',
  payload: {},
  kpiKeys: [],
  assignee: null,
  dueDate: '2026-11-01',
  createdAt: '2026-10-15T00:00:00.000Z',
  updatedAt: '2026-10-15T00:00:00.000Z',
  taskTotal: 0,
  taskCompleted: 0,
  signalCount: 1,
};

let container: HTMLDivElement;
let root: Root;
const onChanged = vi.fn();
const onPatched = vi.fn();
const openUpgrade = vi.fn();

const emptyDetail = { tasks: [], signals: [], events: [], kpis: [], positionOutcome: null };

beforeEach(() => {
  vi.clearAllMocks();
  server.getActionDetail.mockResolvedValue(emptyDetail);
  targetsServer.getActionTargets.mockResolvedValue(null);
  drafts.getActionDrafts.mockResolvedValue([]);
  for (const fn of [server.addTask, server.setActionDueDate]) fn.mockResolvedValue(undefined);
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

async function renderDrawer(
  shown: ActionItem = action,
  isLocked = false,
  role: TeamRole = 'analyst',
) {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <RoleContext.Provider value={{ role }}>
          <UpgradeDialogContext.Provider
            value={{ isLocked, reason: 'ended', adminName: null, openUpgrade }}
          >
            <ActionDrawer
              brandId="b1"
              action={shown}
              members={[]}
              onOpenChange={() => {}}
              onChanged={onChanged}
              onPatched={onPatched}
            />
          </UpgradeDialogContext.Provider>
        </RoleContext.Provider>
      </NextIntlClientProvider>,
    );
  });
}

/** True when `a` comes before `b` in the document. */
const before = (a: Element, b: Element) =>
  Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

describe('ActionDrawer', () => {
  it('puts status, assignee and due date under the header, ahead of the tabs', async () => {
    await renderDrawer();
    const drawer = document.body.querySelector('[role="dialog"]')!;
    // Quiet chips (drawer mockup 1), each named for hover and screen readers.
    const ids = ['action-drawer-status', 'action-drawer-assignee', 'action-drawer-due-date'];
    const tabs = drawer.querySelector('nav')!;
    for (const id of ids) {
      // Each field once (no second copy below the content), ahead of the tabs.
      const control = drawer.querySelectorAll<HTMLElement>(`#${id}`);
      expect(control).toHaveLength(1);
      expect(before(control[0], tabs)).toBe(true);
    }
    expect(
      ids.map((id) => drawer.querySelector(`#${id}`)!.getAttribute('aria-label')?.split(':')[0]),
    ).toEqual(['Status', 'Assignee', 'Due date']);
    expect(drawer.querySelector<HTMLElement>('#action-drawer-due-date')!.dataset.value).toBe(
      '2026-11-01',
    );
  });

  it('names the action’s number in the top row, its full label kept for hover and screen readers (W2-17)', async () => {
    await renderDrawer();
    const drawer = document.body.querySelector('[role="dialog"]')!;
    const id = drawer.querySelector<HTMLElement>('[title^="Action ID"]')!;
    expect(id.title).toBe(`Action ID: AC-${action.actionNo}`);
    // On screen only the code, after the priority; the label is for screen readers.
    expect(id.textContent).toBe(`· Action ID: AC-${action.actionNo}`);
    const label = id.querySelector('.sr-only')!;
    expect(label.textContent).toBe('Action ID: ');
  });

  // The owner's ask (14 Nov): each brand numbers its actions from AC-01 (00534).
  it('names its brand code, and the old code it had as "Previously", small and muted', async () => {
    await renderDrawer({ ...action, actionNo: 648, brandNo: 3 });
    const drawer = document.body.querySelector('[role="dialog"]')!;
    expect(drawer.querySelector<HTMLElement>('[title^="Action ID"]')!.title).toBe(
      'Action ID: AC-03',
    );
    // In the ⋯ menu, under the exports.
    const more = drawer.querySelector<HTMLButtonElement>('[data-action-more]')!;
    await act(async () => {
      more.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
      more.click();
    });
    const previous = [...document.querySelectorAll('p')].find(
      (el) => el.textContent === 'Previously AC-648',
    );
    expect(previous?.className).toContain('text-muted-foreground');
  });

  it('tells the Why from the Affected set: a signal’s prompt the action didn’t keep isn’t counted (UX audit AC-20, AC-23)', async () => {
    const lost = (id: string, promptId: string, promptText: string) =>
      ({
        id,
        category: 'citation',
        kind: 'lost_citations',
        impact: 'high',
        status: 'new',
        source: ['ai_results'],
        detectedAt: '2026-10-09T00:00:00Z',
        lastDetectedAt: '2026-10-09T00:00:00Z',
        resolvedAt: null,
        previousValue: null,
        currentValue: null,
        changeValue: null,
        payload: { promptId, promptText },
        kpiKeys: [],
        actionId: 'a1',
        where: { platforms: ['chatgpt-web'], regions: [], topics: [] },
      }) as Signal;
    server.getActionDetail.mockResolvedValue({
      ...emptyDetail,
      // p2 is named by a signal the nightly pass added, never kept by the action.
      signals: [
        lost('s1', 'p1', 'Best coffee subscription?'),
        lost('s2', 'p2', 'Coffee delivery near me'),
      ],
      entities: [
        { type: 'prompts', key: 'p1', label: 'Best coffee subscription?', removed: false },
      ],
    });
    server.getPromptDemand.mockResolvedValue({ p1: 'high' });

    await renderDrawer({ ...action, payload: { targetEntity: 'prompts', targetCount: 1 } });

    // Levels are read for the Affected rows alone: the kept prompt.
    expect(server.getPromptDemand).toHaveBeenCalledWith('b1', ['p1']);
    // The kept prompt alone, as the title (1 prompt) and the Affected tab
    // list it, with no estimated AI searches (owner, 2026-12-14).
    const text = document.body.querySelector('[role="dialog"]')!.textContent;
    expect(text).toContain('“Best coffee subscription?” lost its citations');
    expect(text).not.toContain('AI searches');
    expect(text).not.toContain('2 prompts');
  });

  it('says a passed goal date and offers a new one, without moving it (UX audit AC-21)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-19T12:00:00Z'));
    try {
      server.getActionDetail.mockResolvedValue({
        ...emptyDetail,
        signals: [
          {
            id: 's1',
            category: 'citation',
            kind: 'lost_citations',
            impact: 'high',
            status: 'new',
            source: ['ai_results'],
            detectedAt: '2026-10-09T00:00:00Z',
            lastDetectedAt: '2026-10-09T00:00:00Z',
            resolvedAt: null,
            previousValue: null,
            currentValue: null,
            changeValue: null,
            payload: { promptId: 'p1', promptText: 'Best coffee subscription?' },
            kpiKeys: [],
            actionId: 'a1',
            where: { platforms: ['chatgpt-web'], regions: [], topics: [] },
          } as Signal,
        ],
      });
      server.getPromptDemand.mockResolvedValue({});
      // Its due date, Nov 1, has gone: said, and left as it is.
      await renderDrawer(action);
      const dialog = document.body.querySelector('[role="dialog"]')!;
      expect(dialog.textContent).toContain('by Nov 1.');
      expect(dialog.textContent).toContain('Goal date passed');
      const offer = [...dialog.querySelectorAll('button')].find(
        (b) => b.textContent === 'Set a new date',
      )!;
      await act(async () => offer.click());
      expect(document.activeElement?.id).toBe('action-drawer-due-date');
    } finally {
      vi.useRealTimers();
    }
  });

  it('names a linked KPI’s target as the brand’s monthly goal, in its unit (UX audit AC-22)', async () => {
    server.getActionDetail.mockResolvedValue({
      ...emptyDetail,
      kpis: [{ kpiKey: 'citations', target: 5000, timeframe: 'monthly' }],
    });
    await renderDrawer({ ...action, kpiKeys: ['citations'] });
    const text = document.body.querySelector('[role="dialog"]')!.textContent;
    expect(text).toContain('Brand monthly goal: 5k');
    expect(text).not.toContain('target 5000');
  });

  describe('changes', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    const dueDate = () => document.querySelector<HTMLElement>('#action-drawer-due-date')!;
    /** Opens the app's date picker (AC-25) and picks a day, or Clear. */
    const pickDay = async (day: string | null) => {
      await act(async () => dueDate().click());
      const target = day
        ? document.querySelector<HTMLButtonElement>(`[data-day="${day}"]`)
        : document.querySelector<HTMLButtonElement>('[data-action="datePicker.clear"]');
      await act(async () => target!.click());
    };
    const enter = (day: string) => pickDay(day);
    const settle = () => act(async () => void (await vi.advanceTimersByTimeAsync(800)));

    it('saves the day picked at once, and shows it', async () => {
      await renderDrawer();
      await enter('2026-11-18');
      expect(server.setActionDueDate).toHaveBeenCalledTimes(1);
      expect(server.setActionDueDate).toHaveBeenCalledWith('b1', 'a1', '2026-11-18');
      expect(onPatched).toHaveBeenCalledWith(
        'a1',
        expect.objectContaining({ dueDate: '2026-11-18' }),
      );
      // The list isn't read again; the detail is, for its History.
      expect(onChanged).not.toHaveBeenCalled();
      await settle();
      expect(server.getActionDetail).toHaveBeenCalledTimes(2);
    });

    it('saves nothing when the same day is picked, and a cleared date as none', async () => {
      await renderDrawer();
      await enter('2026-11-01');
      expect(server.setActionDueDate).not.toHaveBeenCalled();
      await pickDay(null);
      expect(server.setActionDueDate).toHaveBeenLastCalledWith('b1', 'a1', null);
    });

    it('says so when a save fails, and reads the list again', async () => {
      server.setActionDueDate.mockRejectedValueOnce(new Error('offline'));
      await renderDrawer();
      await enter('2026-11-25');
      await settle();
      expect(toast.error).toHaveBeenCalledWith("Couldn't update the action.");
      expect(onChanged).toHaveBeenCalledTimes(1);
    });

    it('changes nothing on a read-only workspace: the due date and Add task open the upgrade dialog', async () => {
      await renderDrawer(action, true);
      await enter('2026-11-18');
      expect(openUpgrade).toHaveBeenLastCalledWith('Setting a due date needs a plan');
      expect(dueDate().dataset.value).toBe('2026-11-01');
      await settle();
      expect(server.setActionDueDate).not.toHaveBeenCalled();

      const button = (name: string) =>
        [...document.querySelectorAll<HTMLButtonElement>('button')].find(
          (b) => b.textContent?.trim() === name || b.textContent?.startsWith(`${name} `),
        )!;
      await act(async () => button('Tasks').click());
      await act(async () => button('Add task').click());
      expect(openUpgrade).toHaveBeenLastCalledWith('Adding tasks needs a plan');
      expect(document.querySelector('input[aria-label="Add task"]')).toBeNull();
      expect(server.addTask).not.toHaveBeenCalled();
    });

    it("passes a new task's count to the list without reading it again", async () => {
      await renderDrawer();
      const button = (name: string) =>
        [...document.querySelectorAll<HTMLButtonElement>('button')].find(
          (b) => b.textContent?.trim() === name || b.textContent?.startsWith(`${name} `),
        )!;
      await act(async () => button('Tasks').click());
      await act(async () => button('Add task').click());
      const field = document.querySelector<HTMLInputElement>('input[aria-label="Add task"]')!;
      act(() => {
        const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
        set.call(field, 'Refresh /pricing');
        field.dispatchEvent(new Event('input', { bubbles: true }));
      });
      server.getActionDetail.mockResolvedValueOnce({
        ...emptyDetail,
        tasks: [
          { id: 't1', position: 1, status: 'completed' },
          { id: 't2', position: 2, status: 'skipped' },
          { id: 't3', position: 3, status: 'todo' },
        ],
      });
      await act(async () => button('Add').click());

      expect(server.addTask).toHaveBeenCalledWith('b1', 'a1', 'Refresh /pricing');
      // Skipped work leaves the count, as in the list.
      expect(onPatched).toHaveBeenCalledWith(
        'a1',
        expect.objectContaining({ taskTotal: 2, taskCompleted: 1 }),
      );
      expect(onChanged).not.toHaveBeenCalled();
    });
  });

  /** What Chat attached and where it came from (CHAT-09 §D–E). */
  describe('from Chat', () => {
    const button = (name: string) =>
      [...document.querySelectorAll<HTMLButtonElement>('button')].find(
        (b) => b.textContent?.trim() === name || b.textContent?.startsWith(`${name} `),
      )!;
    const attached = (fileId: string) => ({
      fileId,
      title: `File ${fileId}`,
      type: 'document',
      attachedAt: '2026-10-30T09:00:00Z',
      attachedBy: 'Cihan',
      href: `/api/chat/files/${fileId}`,
      draft: false,
    });

    it('names how many files Chat attached to a task, for a screen reader too', async () => {
      server.getActionDetail.mockResolvedValue({
        ...emptyDetail,
        tasks: [
          {
            id: 't1',
            position: 1,
            status: 'todo',
            taskKey: null,
            title: 'Add a FAQ to /pricing',
            titleParams: {},
            dependsOn: [],
            details: null,
            attachments: [attached('f1'), attached('f2')],
          },
        ],
      });
      await renderDrawer();
      await act(async () => button('Tasks').click());
      const clip = document.body.querySelector('[role="img"]')!;
      expect(clip.getAttribute('aria-label')).toBe('2 files attached from Chat');
      expect(clip.textContent).toBe('2');
    });

    it('links its chat only for a reader who may open it', async () => {
      const sent = {
        ...action,
        kind: 'chat_finding',
        payload: {
          source: 'chat',
          title: 'Win back /pricing',
          why: 'Lost 6 citations.',
          conversationId: 'c1',
          entities: { pages: ['https://acme.example/pricing'], platforms: ['google-aio'] },
        },
      } as ActionItem;
      server.getActionDetail.mockResolvedValue({ ...emptyDetail, chatHref: null });
      await renderDrawer(sent);
      const dialog = () => document.body.querySelector('[role="dialog"]')!;
      expect(dialog().textContent).toContain('Chat');
      expect(dialog().textContent).toContain('Google AI Overviews');
      expect(dialog().textContent).not.toContain('Open the chat');
      server.getActionDetail.mockResolvedValue({ ...emptyDetail, chatHref: '/dashboard/chat/c1' });
      act(() => root.unmount());
      root = createRoot(container);
      await renderDrawer(sent);
      const link = [...dialog().querySelectorAll('a')].find(
        (a) => a.textContent === 'Open the chat',
      );
      expect(link?.getAttribute('href')).toBe('/dashboard/chat/c1');
    });
  });

  describe('ChatGPT Business Hub', () => {
    const setup = {
      ...action,
      kind: 'business_hub_setup',
      category: 'growth',
      impact: 'medium',
      signalCount: 0,
      payload: {
        source: 'business_hub',
        variant: 'open',
        region: 'US',
        evidence: { answers: 120, named: 34, cited: 9 },
        targetEntity: 'platforms',
        targetCount: 1,
      },
    } as ActionItem;
    const tab = (name: string) =>
      [...document.querySelectorAll<HTMLButtonElement>('button')].find(
        (b) => b.textContent?.trim() === name,
      )!;

    it('opens Business Hub from its block, with the answers it was raised from as its Why', async () => {
      await renderDrawer(setup);
      const dialog = document.body.querySelector('[role="dialog"]')!;
      expect(dialog.textContent).toContain('Set up your ChatGPT Business Hub profile');
      expect(dialog.textContent).toContain(
        'ChatGPT named you in 34 of 120 tracked answers in the last 30 days; your site was cited in 9.',
      );
      const open = [...dialog.querySelectorAll('a')].find(
        (a) => a.textContent === 'Open Business Hub',
      );
      expect(open?.getAttribute('href')).toBe(BUSINESS_HUB_URL);
      expect(dialog.textContent).toContain("There's no Business Hub API");
      expect(dialog.textContent).not.toContain('0 signals');
    });

    it('shows the weekly reminder with Business Hub’s block, and why it has no signals', async () => {
      await renderDrawer({
        ...setup,
        kind: 'business_hub_numbers',
        impact: 'low',
        payload: { source: 'business_hub', lastEnd: '2026-11-03', lastDays: 7 },
      } as ActionItem);
      const dialog = () => document.body.querySelector('[role="dialog"]')!;
      expect(dialog().textContent).toContain("Enter this week's ChatGPT Business Hub numbers");
      expect(dialog().textContent).toContain('Saving the numbers completes this reminder.');
      await act(async () => tab('Signals').click());
      expect(dialog().textContent).toContain('This reminder opens each week');
    });

    it('says why it has no signals', async () => {
      await renderDrawer(setup);
      await act(async () => tab('Signals').click());
      expect(document.body.querySelector('[role="dialog"]')!.textContent).toContain(
        'This action comes from your tracked ChatGPT answers',
      );
    });
  });

  describe('How we check (AC-010)', () => {
    const lastCheck = { at: '2026-10-20T00:00:00Z', passed: false, missing: ['not_changed'] };
    const task = (taskKey: string, title: string) => ({
      id: 't1',
      position: 1,
      status: 'todo',
      taskKey,
      title,
      titleParams: {},
      dependsOn: [],
      details: parseTaskDetails({
        url: 'https://acme.example/pricing',
        check: 'auto',
        autoCheck: lastCheck,
      }),
    });
    const open = async (taskKey: string, title: string) => {
      server.getActionDetail.mockResolvedValue({ ...emptyDetail, tasks: [task(taskKey, title)] });
      await renderDrawer();
      const button = (name: string) =>
        [...document.querySelectorAll<HTMLButtonElement>('button')].find(
          (b) => b.textContent?.trim() === name || b.textContent?.startsWith(`${name} `),
        )!;
      await act(async () => button('Tasks').click());
      await act(async () => button(`1. ${title}`).click());
      return document.body.querySelector('[role="dialog"]')!.textContent ?? '';
    };

    it('shows a call-to-action task planned as Automatic as Manual, with no automatic check', async () => {
      const text = await open('improve_cta_path', 'Tighten the call to action');
      expect(text).toContain('Manual: you confirm it');
      expect(text).toContain('The call to action is live on the page: you confirm it');
      expect(text).not.toContain('Automatic: we fetch the page again');
      expect(text).not.toContain('Last check');
      expect(text).not.toContain('Check now');
    });

    it('still shows a page-checked task’s automatic check, its last one and Check now', async () => {
      const text = await open('refresh_content', 'Refresh the page');
      expect(text).toContain('Automatic: we fetch the page again');
      expect(text).toContain('Last check');
      expect(text).toContain('Check now');
    });
  });

  describe('writing tasks (CE-022)', () => {
    const PRICING = 'https://acme.example/pricing';
    const FEATURES = 'https://acme.example/features';
    const task = (id: string, taskKey: string, title: string) => ({
      id,
      position: 1,
      status: 'todo',
      taskKey,
      title,
      titleParams: {},
      dependsOn: [],
      details: null,
    });
    const button = (name: string) =>
      [...document.querySelectorAll<HTMLButtonElement>('button')].find(
        (b) => b.textContent?.trim() === name || b.textContent?.startsWith(`${name} `),
      );
    const openTask = async (title: string) => {
      await act(async () => button('Tasks')!.click());
      await act(async () => button(`1. ${title}`)!.click());
    };

    it('opens the Content Editor on a draft for the page the action names', async () => {
      server.getActionDetail.mockResolvedValue({
        ...emptyDetail,
        tasks: [task('t1', 'optimize_content', 'Optimize the page')],
      });
      drafts.startDraftFromAction.mockResolvedValue({
        draftId: 'd-new',
        created: true,
        importFailed: false,
      });
      await renderDrawer({ ...action, payload: { pages: [PRICING] } });
      await openTask('Optimize the page');

      await act(async () => button('Optimize page')!.click());
      expect(drafts.startDraftFromAction).toHaveBeenCalledWith(
        'b1',
        'a1',
        't1',
        expect.objectContaining({ page: PRICING, title: expect.any(String) }),
      );
      expect(push).toHaveBeenCalledWith('/dashboard/content/editor/d-new');
    });

    it('offers Start now at the top of Overview, for an open action whose work is writing (AC plan P-3)', async () => {
      server.getActionDetail.mockResolvedValue({
        ...emptyDetail,
        tasks: [task('t1', 'optimize_content', 'Optimize the page')],
      });
      drafts.getActionDrafts.mockResolvedValue([]);
      drafts.startDraftFromAction.mockResolvedValue({
        draftId: 'd-new',
        created: true,
        importFailed: false,
      });
      await renderDrawer({ ...action, payload: { pages: [PRICING] } });
      const block = document.querySelector('section[aria-label="Start now"]');
      expect(block?.textContent).toContain('Opens /pricing as a draft');
      await act(async () => button('Content Editor')!.click());
      expect(drafts.startDraftFromAction).toHaveBeenCalledWith(
        'b1',
        'a1',
        't1',
        expect.objectContaining({ page: PRICING, title: expect.any(String) }),
      );
      // A new draft's brief is built as it opens.
      expect(push).toHaveBeenCalledWith('/dashboard/content/editor/d-new?brief=build');

      // Not for a closed action, nor one whose work isn't writing.
      await renderDrawer({
        ...action,
        id: 'a2',
        status: 'completed',
        payload: { pages: [PRICING] },
      });
      expect(document.querySelector('section[aria-label="Start now"]')).toBeNull();
      server.getActionDetail.mockResolvedValue({
        ...emptyDetail,
        tasks: [task('t1', 'prepare_outreach', 'Prepare outreach')],
      });
      await renderDrawer({ ...action, id: 'a3' });
      expect(document.querySelector('section[aria-label="Start now"]')).toBeNull();
    });

    it('says what to do for the kind of site, why, and what else is worth doing (AC plan P-2)', async () => {
      server.getActionDetail.mockResolvedValue({
        ...emptyDetail,
        tasks: [task('t1', 'create_content_draft', 'Write the page')],
      });
      drafts.getActionDrafts.mockResolvedValue([]);
      await renderDrawer({
        ...action,
        kind: 'create_content_for_topics',
        payload: {
          play: {
            version: 1,
            id: 'best_of',
            assetType: 'best_of',
            siteType: 'ecommerce',
            reasons: [{ kind: 'intent', intents: ['best-top'], prompts: 6, of: 14, share: 0.52 }],
            supporting: [{ id: 'guide', assetType: 'guide', prompts: 3, of: 14, share: 0.2 }],
          },
        },
      });
      const section = document.querySelector<HTMLElement>(
        'section[aria-label="What to do for an online store"]',
      )!;
      expect(section.textContent).toContain('Write a best-of list');
      expect(section.textContent).toContain('6 of 14 prompts ask for the best options.');
      expect(section.textContent).toContain('Also worth doing here');
      expect(section.textContent).toContain('Write a how-to guide · 3 of 14 prompts');
      expect(section.textContent).not.toContain('%');
      // Start now writes the play's page, inside it.
      expect(section.querySelector('section[aria-label="Start now"]')).not.toBeNull();
    });

    it('starts no draft on a read-only workspace: Optimize page opens the upgrade dialog', async () => {
      server.getActionDetail.mockResolvedValue({
        ...emptyDetail,
        tasks: [task('t1', 'optimize_content', 'Optimize the page')],
      });
      await renderDrawer({ ...action, payload: { pages: [PRICING] } }, true);
      await openTask('Optimize the page');
      await act(async () => button('Optimize page')!.click());
      expect(openUpgrade).toHaveBeenCalledExactlyOnceWith('Optimizing content needs a plan');
      expect(drafts.startDraftFromAction).not.toHaveBeenCalled();
      expect(push).not.toHaveBeenCalled();
    });

    it('opens the draft already written, and lists each page when the action names several', async () => {
      server.getActionDetail.mockResolvedValue({
        ...emptyDetail,
        tasks: [task('t1', 'refresh_content', 'Refresh the pages')],
      });
      drafts.getActionDrafts.mockResolvedValue([
        { id: 'd-pricing', method: 'optimize', sourceUrl: PRICING, status: 'draft' },
      ]);
      await renderDrawer({ ...action, payload: { pages: [PRICING, FEATURES] } });
      await openTask('Refresh the pages');

      expect(drafts.getActionDrafts).toHaveBeenCalledWith('b1', 'a1');
      const rows = [...document.querySelectorAll('li')].filter((li) =>
        li.textContent?.startsWith('/'),
      );
      expect(rows.map((li) => li.textContent)).toEqual(['/pricingOpen draft', '/featuresOptimize']);
      expect(rows[0].querySelector('a')!.getAttribute('href')).toBe(
        '/dashboard/content/editor/d-pricing',
      );
      await act(async () => rows[1].querySelector('button')!.click());
      expect(drafts.startDraftFromAction).toHaveBeenCalledWith(
        'b1',
        'a1',
        't1',
        expect.objectContaining({ page: FEATURES }),
      );
    });

    it('starts a new page without one, and says so when it can’t', async () => {
      server.getActionDetail.mockResolvedValue({
        ...emptyDetail,
        tasks: [
          task('t1', 'create_content_draft', 'Write the draft'),
          task('t2', 'create_content_brief', 'Write the brief'),
        ],
      });
      drafts.startDraftFromAction.mockResolvedValue({ error: 'failed' });
      await renderDrawer({ ...action, payload: { pages: [PRICING] } });
      await openTask('Write the draft');

      await act(async () => button('Create content')!.click());
      expect(drafts.startDraftFromAction).toHaveBeenCalledWith(
        'b1',
        'a1',
        't1',
        expect.objectContaining({ page: null }),
      );
      expect(toast.error).toHaveBeenCalledWith("Couldn't open the Content Editor. Try again.");
      expect(push).not.toHaveBeenCalled();
      // Only the writing task has one.
      await act(async () => button('1. Write the brief')!.click());
      expect(
        [...document.querySelectorAll('button')].filter((b) => b.textContent === 'Create content'),
      ).toHaveLength(1);
    });
  });
});

describe('ActionDrawer Check now (AC-010)', () => {
  const checked = {
    id: 't1',
    position: 1,
    status: 'todo',
    taskKey: null,
    title: 'Let AI crawlers in',
    titleParams: {},
    dependsOn: [],
    // A written task is checked on its page when it carries its change (#1683).
    details: parseTaskDetails({
      url: 'https://acme.example/pricing',
      check: 'auto',
      change: { before: 'Disallow: /', after: 'Allow: /' },
    }),
  };
  const button = (name: string) =>
    [...document.querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => b.textContent?.trim() === name || b.textContent?.startsWith(`${name} `),
    );
  const openTask = async () => {
    await act(async () => button('Tasks')!.click());
    await act(async () => button('1. Let AI crawlers in')!.click());
  };

  it('checks a task on its page now', async () => {
    server.getActionDetail.mockResolvedValue({ ...emptyDetail, tasks: [checked] });
    taskCheck.checkActionTask.mockResolvedValue({
      checked: { at: '2026-10-27T12:00:00Z', passed: true, missing: [] },
      reason: null,
    });
    await renderDrawer();
    await openTask();
    await act(async () => button('Check now')!.click());
    expect(taskCheck.checkActionTask).toHaveBeenCalledExactlyOnceWith('t1');
    expect(openUpgrade).not.toHaveBeenCalled();
  });

  it('checks nothing on a read-only workspace: Check now opens the upgrade dialog', async () => {
    server.getActionDetail.mockResolvedValue({ ...emptyDetail, tasks: [checked] });
    await renderDrawer(action, true);
    await openTask();
    await act(async () => button('Check now')!.click());
    expect(openUpgrade).toHaveBeenCalledExactlyOnceWith('Checking a task needs a plan');
    expect(taskCheck.checkActionTask).not.toHaveBeenCalled();
  });

  // The webhook sets off an outside workflow: admins and managers (2026-11-03).
  it('offers Send to webhook to an admin or a manager only, on a brand that has one', async () => {
    server.getActionDetail.mockResolvedValue({ ...emptyDetail, tasks: [checked] });
    await renderDrawer(action, false, 'manager');
    await openTask();
    expect(button('Send to webhook')).toBeDefined();

    act(() => root.unmount());
    root = createRoot(container);
    await renderDrawer(action, false, 'analyst');
    await openTask();
    expect(button('Check now')).toBeDefined();
    expect(button('Send to webhook')).toBeUndefined();
  });

  // It sets off an outside workflow Ansvisor can't call back: it asks first (UX-02).
  describe('Send to webhook asks first', () => {
    // The drawer is a dialog too: the question is the one that asks.
    const dialog = () =>
      [...document.querySelectorAll<HTMLElement>('[role="dialog"]')].find((d) =>
        d.textContent?.includes('Send this task to your workflow?'),
      ) ?? null;
    const dialogButton = (name: string) =>
      [...(dialog()?.querySelectorAll<HTMLButtonElement>('button') ?? [])].find(
        (b) => b.textContent?.trim() === name,
      );
    const ask = async () => {
      server.getActionDetail.mockResolvedValue({ ...emptyDetail, tasks: [checked] });
      await renderDrawer(action, false, 'manager');
      await openTask();
      await act(async () => button('Send to webhook')!.click());
    };

    it("names the webhook's host and sends only on Send", async () => {
      taskSend.sendActionTask.mockResolvedValue({ to: 'webhook', delivered: 1, failed: 0 });
      await ask();
      expect(dialog()?.textContent).toContain('Send this task to your workflow?');
      expect(dialog()?.textContent).toContain('hooks.zapier.com');
      expect(dialog()?.textContent).toContain("Ansvisor can't undo the send.");
      expect(taskSend.sendActionTask).not.toHaveBeenCalled();

      await act(async () => dialogButton('Send')!.click());
      expect(taskSend.sendActionTask).toHaveBeenCalledExactlyOnceWith(
        't1',
        'webhook',
        'Let AI crawlers in',
      );
      expect(toast.success).toHaveBeenCalledWith('Sent to the webhook');
    });

    it('sends nothing on Cancel', async () => {
      await ask();
      await act(async () => dialogButton('Cancel')!.click());
      expect(taskSend.sendActionTask).not.toHaveBeenCalled();
      expect(dialog()).toBeNull();
    });

    it('opens the upgrade dialog on a read-only workspace, not the question', async () => {
      server.getActionDetail.mockResolvedValue({ ...emptyDetail, tasks: [checked] });
      await renderDrawer(action, true, 'manager');
      await openTask();
      await act(async () => button('Send to webhook')!.click());
      expect(openUpgrade).toHaveBeenCalledOnce();
      expect(dialog()).toBeNull();
      expect(taskSend.sendActionTask).not.toHaveBeenCalled();
    });
  });
});

describe('ActionDrawer in Full screen', () => {
  const task = {
    id: 't1',
    position: 1,
    status: 'todo',
    taskKey: null,
    title: 'Write the comparison page',
    titleParams: {},
    dependsOn: [],
    details: null,
  };
  const wideWindow = (matches: boolean) =>
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({ matches, addEventListener: () => {}, removeEventListener: () => {} })),
    );
  const tabNames = () =>
    [...document.querySelectorAll('nav button')].map((b) => b.textContent?.trim());

  afterEach(() => {
    vi.unstubAllGlobals();
    window.localStorage.clear();
  });

  it('keeps the tasks beside the Overview, with no Tasks tab, and every task control', async () => {
    wideWindow(true);
    window.localStorage.setItem('ansvisor.sheetSize.action', 'full');
    server.getActionDetail.mockResolvedValue({ ...emptyDetail, tasks: [task] });
    await renderDrawer();
    const aside = document.querySelector('[data-slot="tasks-beside"]')!;
    expect(aside.textContent).toContain('Write the comparison page');
    expect(tabNames().some((name) => name?.startsWith('Tasks'))).toBe(false);
    expect(tabNames()).toContain('Overview');
    // The status, assignee and due date chips stay in the header.
    expect(document.body.textContent).toContain('In Progress');
    expect(document.body.textContent).toContain('Everyone');
  });

  it('keeps the Tasks tab at Compact and Wide, and on a narrow window', async () => {
    wideWindow(false);
    window.localStorage.setItem('ansvisor.sheetSize.action', 'full');
    server.getActionDetail.mockResolvedValue({ ...emptyDetail, tasks: [task] });
    await renderDrawer();
    expect(document.querySelector('[data-slot="tasks-beside"]')).toBeNull();
    expect(tabNames().some((name) => name?.startsWith('Tasks'))).toBe(true);
  });
});

describe("a topic action's prompts and pages", () => {
  const topicAction: ActionItem = {
    ...action,
    id: 'a-topics',
    category: 'growth',
    kind: 'create_content_for_topics',
    payload: {
      targetEntity: 'topics',
      targets: [{ id: '11111111-1111-4111-8111-111111111111', label: 'A topic' }],
    },
  };
  const dialog = () => document.body.querySelector('[role="dialog"]')!;
  const targets = {
    from: '2026-12-04',
    to: '2026-12-10',
    platforms: ['chatgpt-web'],
    topics: [
      {
        id: '11111111-1111-4111-8111-111111111111',
        name: 'A topic',
        prompts: [
          {
            id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
            text: 'Which one is best?',
            platforms: [{ platform: 'chatgpt-web', seen: 0, days: 7 }],
            answers: 7,
            seen: 0,
            citedInstead: ['rival.example'],
            pages: [],
          },
        ],
        answers: 7,
        seen: 0,
        pages: [],
      },
    ],
    promptCount: 1,
    answers: 7,
    seen: 0,
    otherPages: [],
  };

  it('sums them up on Overview and lists them on Affected', async () => {
    targetsServer.getActionTargets.mockResolvedValue(targets);
    await renderDrawer(topicAction);
    expect(targetsServer.getActionTargets).toHaveBeenCalledWith('b1', 'a-topics');
    const text = dialog().textContent ?? '';
    expect(text).toContain('Prompts and pages');
    expect(text).toContain("1 prompt · 7 answers · you're in 0 · no page yet");
    const seeAll = [...dialog().querySelectorAll('button')].find(
      (b) => b.textContent === 'See every prompt',
    );
    await act(async () => seeAll!.click());
    expect(dialog().textContent).toContain('1 · A topic');
    expect(dialog().textContent).toContain('Which one is best?');
    expect(dialog().textContent).toContain('rival.example');
  });

  it("isn't read for an action that isn't about topics", async () => {
    await renderDrawer();
    expect(targetsServer.getActionTargets).not.toHaveBeenCalled();
    expect(dialog().textContent).not.toContain('Prompts and pages');
  });
});

describe('completing: when did the change go live (Proof Engine PR 2)', () => {
  const press = async (el: Element | undefined) => {
    await act(async () => {
      el!.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
      (el as HTMLElement).click();
    });
  };
  const chooseCompleted = async () => {
    await press(document.getElementById('action-drawer-status')!);
    const completed = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(
      (o) => o.textContent === 'Completed',
    )!;
    await act(async () => {
      completed.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
    });
    await press(completed);
  };
  const liveDialog = () => document.querySelector<HTMLElement>('[data-dialog="went-live"]');
  const liveButton = (action: string) =>
    liveDialog()!.querySelector<HTMLElement>(`[data-action="actionCenter.wentLive.${action}"]`)!;

  beforeEach(() => {
    server.updateActionStatus.mockResolvedValue(undefined);
    server.markActionLive.mockResolvedValue({
      ok: true,
      created: true,
      shippedAt: '2026-12-10T10:00:00.000Z',
      targetPrompts: 4,
    });
    server.getActionDetail.mockResolvedValue({
      ...emptyDetail,
      entities: [
        { type: 'prompts', key: 'p1', label: 'A', removed: false },
        { type: 'prompts', key: 'p2', label: 'B', removed: false },
        { type: 'pages', key: 'https://acme.example/pricing', label: null, removed: false },
      ],
    });
  });

  it('asks before completing, with the action’s page and how many prompts it has', async () => {
    await renderDrawer();
    await chooseCompleted();
    expect(liveDialog()).not.toBeNull();
    expect(server.updateActionStatus).not.toHaveBeenCalled();
    expect(liveDialog()!.querySelector<HTMLInputElement>('#went-live-url')!.value).toBe(
      'https://acme.example/pricing',
    );
    // Two prompts: too few for a verdict, and it says so.
    expect(liveDialog()!.textContent).toContain('This action has 2 target prompts');
  });

  it('marks the change live, then completes the action', async () => {
    await renderDrawer();
    await chooseCompleted();
    await press(liveButton('start'));
    expect(server.markActionLive).toHaveBeenCalledWith('b1', 'a1', {
      day: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      changeType: 'content',
      url: 'https://acme.example/pricing',
    });
    expect(server.updateActionStatus).toHaveBeenCalledWith('b1', 'a1', 'completed');
    expect(toast.success).toHaveBeenCalledWith(
      'Measuring started: an early direction at day 7, a verdict at day 14.',
    );
    expect(liveDialog()).toBeNull();
  });

  it('leaves the action as it was when marking fails, and says why', async () => {
    server.markActionLive.mockResolvedValue({ ok: false, failure: 'invalid_day' });
    await renderDrawer();
    await chooseCompleted();
    await press(liveButton('start'));
    expect(server.updateActionStatus).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith('Pick today or a day in the last 30 days.');
    expect(liveDialog()).not.toBeNull();
  });

  it('only completes on “I made no change”, measuring nothing', async () => {
    await renderDrawer();
    await chooseCompleted();
    await press(liveButton('skip'));
    expect(server.markActionLive).not.toHaveBeenCalled();
    expect(server.updateActionStatus).toHaveBeenCalledWith('b1', 'a1', 'completed');
  });
});

describe('the Proof card (Proof Engine PR 3)', () => {
  const card = () => document.querySelector<HTMLElement>('[data-slot="action-proof"]');
  const prompts = (n: number) =>
    Array.from({ length: n }, (_, i) => ({ type: 'prompt', id: `p${i}`, label: `P${i}` }));
  const proof = (measurement: Record<string, unknown>) =>
    proofOf({
      key: 's1',
      title: 'Pricing page',
      kind: 'manual',
      source: 'action_center',
      shipped_at: '2026-12-01T12:00:00.000Z',
      shipped_by: 'u1',
      execution_mode: 'manual',
      url: null,
      actionNo: 7,
      measurement,
    });

  it('leads the Overview with what the change did, and the numbers behind it', async () => {
    server.getActionDetail.mockResolvedValue({
      ...emptyDetail,
      proof: proof({
        targets: prompts(6),
        outcome: 'improved',
        confidence: 'medium',
        checkpoint: 'd14',
        metrics: [
          {
            metric: 'visibility',
            before: 18,
            after: 26,
            control_before: 21,
            control_after: 23,
            effect: 6.2,
            interval_low: 3.1,
            interval_high: 9,
            control_prompts: 34,
          },
        ],
        checkpoints_json: [{ checkpoint: 'd14', outcome: 'improved', effect: 6.2 }],
      }),
    });
    await renderDrawer();
    const text = card()!.textContent ?? '';
    expect(text).toContain('Improved · Medium confidence');
    expect(text).toContain(
      "Visibility on these prompts rose 6.2 more than on similar prompts you didn't touch.",
    );
    expect(text).toContain('90% interval: +3.1 to +9');
    expect(text).toContain('18% → 26%');
    expect(text).toContain('6 prompts');
    expect(text).toContain('21% → 23%');
    expect(text).toContain('34 prompts');
    expect(text).toContain('+6.2');
    expect(text).toContain('High confidence needs at least 10 target prompts.');
    expect(card()!.querySelector('a[href$="/concepts/measuring-impact"]')).not.toBeNull();
    expect(card()!.querySelector('a[href="/dashboard/reports/impact"]')).not.toBeNull();
    // The card comes first on Overview.
    const overview = card()!.parentElement!;
    expect(overview.firstElementChild).toBe(card());
  });

  it('says why a change couldn’t be measured, and how the next one can', async () => {
    server.getActionDetail.mockResolvedValue({
      ...emptyDetail,
      proof: proof({
        targets: prompts(2),
        outcome: 'not_measurable',
        checkpoint: 'd14',
        not_measurable_reason: 'too_few_prompts',
      }),
    });
    await renderDrawer();
    const text = card()!.textContent ?? '';
    expect(text).toContain('Not measurable');
    expect(text).toContain('Too few target prompts for a verdict.');
    expect(text).toContain(
      'Add 1 more prompt on this topic so your next change can be measured: a verdict needs at least 3.',
    );
    expect(card()!.querySelector('a[href="/dashboard/prompts/suggestions"]')?.textContent).toBe(
      'Prompt ideas',
    );
  });

  it('says when the direction and verdict come while it is measured', async () => {
    server.getActionDetail.mockResolvedValue({
      ...emptyDetail,
      proof: proof({ targets: prompts(4), outcome: 'pending' }),
    });
    await renderDrawer();
    expect(card()!.textContent).toContain(
      'Measuring: an early direction on Dec 8, 2026, a verdict on Dec 15, 2026.',
    );
  });

  it('isn’t there for an action that shipped nothing', async () => {
    await renderDrawer();
    expect(card()).toBeNull();
  });

  const proven = () =>
    proof({
      targets: prompts(12),
      outcome: 'improved',
      confidence: 'high',
      checkpoint: 'd30',
      metrics: [{ metric: 'visibility', before: 20, after: 30, effect: 7.3 }],
    });
  const revenueLine = () =>
    card()!.querySelector<HTMLElement>('[data-slot="action-proof-revenue"]');
  const plain = (el: HTMLElement | null) => el?.textContent?.replace(/\u00a0/g, ' ') ?? '';

  it('adds the page’s AI revenue after the change, against before, with a link to the ledger', async () => {
    const [, change] = parseChangeRevenue(rawChangeRevenue())!.changes;
    server.getActionDetail.mockResolvedValue({
      ...emptyDetail,
      proof: proven(),
      proofRevenue: { via: 'snippet', change },
    });
    await renderDrawer();
    expect(plain(revenueLine())).toBe(
      'AI visits to this page brought 17 orders (TRY 33,700) in the 30 days after the change (previous 30 days: 9 orders (TRY 18,400)). See in Revenue ledger',
    );
    expect(revenueLine()!.querySelector('a')?.getAttribute('href')).toBe(
      '/dashboard/traffic?tab=conversions#change-revenue-title',
    );
  });

  it('says the days so far, and every kind on its own, never summed', async () => {
    const [change] = parseChangeRevenue({
      via: 'snippet',
      as_of: '2026-12-13T12:00:00.000Z',
      changes: [
        rawChange({
          shipped_at: '2026-12-02T00:00:00.000Z',
          before: rawWindow(),
          after: rawWindow({
            orders: 2,
            revenue: [
              { currency: 'EUR', count: 1, amount: 400 },
              { currency: 'USD', count: 1, amount: 150 },
            ],
            forms: 3,
            deals: { won_count: 1, won: [{ currency: 'EUR', count: 1, amount: 9000 }] },
          }),
        }),
      ],
    })!.changes;
    server.getActionDetail.mockResolvedValue({
      ...emptyDetail,
      proof: proven(),
      proofRevenue: { via: 'snippet', change },
    });
    await renderDrawer();
    expect(plain(revenueLine())).toContain(
      'brought 2 orders (€400, $150), 3 forms, and 1 won deal (€9,000) in the 12 days after the change (previous 30 days: nothing).',
    );
  });

  it('stays as it was without AI orders or deals on the page', async () => {
    server.getActionDetail.mockResolvedValue({
      ...emptyDetail,
      proof: proven(),
      proofRevenue: null,
    });
    await renderDrawer();
    expect(card()).not.toBeNull();
    expect(revenueLine()).toBeNull();
  });
});

describe("a closed action's Result (History's drawer detail)", () => {
  const section = () => document.querySelector<HTMLElement>('[data-slot="action-result"]');

  it('shows the readings, the metrics and the net of untouched prompts', async () => {
    server.getActionDetail.mockResolvedValue(emptyDetail);
    historyServer.getActionResult.mockResolvedValueOnce({
      status: 'completed',
      outcome: 'improved',
      results: [
        {
          id: 'm1',
          label: 'Citations',
          metric: 'citations',
          before: 18,
          after: 26,
          delta: 8,
          unit: 'points',
        },
      ],
      readings: [
        { day: 7, outcome: 'improved' },
        { day: 14, outcome: 'improved' },
      ],
      outcomeFinal: false,
      dismissReason: null,
      signalsAfter: null,
      measuredOn: null,
      dataGaps: null,
      primaryMetric: null,
      auditAfter: null,
      brandWideResults: [],
      controlNet: {
        basis: 'topics',
        prompts: 12,
        net: [{ metric: 'citations', net: 4, unit: 'percent' }],
      },
      timeToCloseDays: 5,
    } as never);
    await renderDrawer({ ...action, status: 'completed' });
    expect(historyServer.getActionResult).toHaveBeenCalledWith('b1', 'a1');
    const text = section()!.textContent ?? '';
    expect(text).toContain('Result');
    expect(text).toMatch(/7/);
    expect(text).toContain('18 → 26');
    expect(section()!.querySelector('[data-slot="action-result-readings"]')).not.toBeNull();
    expect(section()!.querySelector('[data-slot="action-result-net"]')).not.toBeNull();
  });

  it('is not shown, nor read, on an open action', async () => {
    server.getActionDetail.mockResolvedValue(emptyDetail);
    historyServer.getActionResult.mockClear();
    await renderDrawer(action);
    expect(historyServer.getActionResult).not.toHaveBeenCalled();
    expect(section()).toBeNull();
  });
});
