import { act, type ReactElement, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../messages/en.json';
import { RoleProvider, type TeamRole } from '@/components/providers/role-provider';
import type { AgentListResult } from '@/lib/chat/agents';
import type { OperatorTodayLine } from '@/lib/chat/operator/views';
import { AGENT_ID, NOW, listItem, listResult } from '@/lib/chat/testing/agent-fixtures';

/**
 * Agent Center's Your agents tab (CHAT-21 §B; governance mockup #g-agents;
 * CHAT-27 item 24), as Agent Center shows it: the tabs with their counts
 * ask the server again; each card shows its state, skills, triggers, next
 * run, scope, last run, outcomes and AI use as a share with its tip, never
 * dollars; Admins and Managers get New agent, Run now and Pause, readers a
 * read-only line instead; a refused button shows the out-of-permission
 * answer; a failed read a plain line.
 */

// The brand on screen: the demo brand when a test says.
const brandStore = vi.hoisted(() => ({
  state: {
    brands: [] as { id: string; name?: string; isDemo?: boolean }[],
    activeBrandId: null as string | null,
    loaded: true,
  },
}));
vi.mock('@/stores/use-brand-store', () => ({
  useBrandStore: (select: (state: typeof brandStore.state) => unknown) => select(brandStore.state),
}));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
  useRouter: () => ({ push: vi.fn() }),
}));
// The tip shown inline, so its words can be read without hovering.
vi.mock('@/components/ui/tooltip', async () => {
  const { cloneElement } = await import('react');
  return {
    Tooltip: ({ children }: { children: ReactNode }) => <>{children}</>,
    TooltipTrigger: ({ render, children }: { render: ReactElement; children: ReactNode }) =>
      cloneElement(render, {}, children),
    TooltipContent: ({ children }: { children: ReactNode }) => (
      <span data-slot="tooltip">{children}</span>
    ),
  };
});
const toast = vi.hoisted(() => Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }));
vi.mock('sonner', () => ({ toast }));
vi.mock('@/lib/actions/chat-access-requests', () => ({
  requestAccess: vi.fn(async () => ({ ok: true, id: 'request-1' })),
}));
vi.mock('@/lib/analytics', () => ({ track: vi.fn() }));
// Action Center › Agents' jobs made in Chat, read with the Scheduled page's action.
const schedules = vi.hoisted(() => ({ listChatSchedules: vi.fn(async () => ({ ok: false })) }));
vi.mock('@/lib/actions/chat-schedules', () => schedules);

const { chatPage } = vi.hoisted(() => ({ chatPage: vi.fn() }));
vi.mock('@/components/chat/panel/chat-panel-context', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useChatPageContext: chatPage,
}));
const { AgentCenter } = await import('./agent-center');
const { track } = await import('@/lib/analytics');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement;
let root: Root;
let page: AgentListResult;
let answer: (url: string, init?: RequestInit) => Response;
const fetchMock = vi.fn(async (url: string, init?: RequestInit) => answer(url, init));

async function settle() {
  await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
}
async function render(role: TeamRole = 'manager', locale = 'en') {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale={locale} messages={messages} timeZone="UTC">
        <RoleProvider role={role}>
          <AgentCenter now={NOW} timeZone="UTC" />
        </RoleProvider>
      </NextIntlClientProvider>,
    );
  });
  await settle();
}
const all = (selector: string) => [...container.querySelectorAll<HTMLElement>(selector)];
const action = (name: string) => all(`[data-action="${name}"]`);
const cards = () => all('[data-slot="agent-card"]');
const cell = (card: HTMLElement, name: string) =>
  card.querySelector<HTMLElement>(`[data-cell="${name}"]`)?.textContent ?? '';
const listCalls = () =>
  fetchMock.mock.calls.map(([url]) => url).filter((url) => url.startsWith('/api/chat/agents?'));
async function click(el: HTMLElement) {
  await act(async () => {
    el.click();
  });
  await settle();
}

beforeEach(() => {
  toast.mockClear();
  toast.error.mockClear();
  fetchMock.mockClear();
  page = listResult([
    listItem(),
    listItem({
      id: 'aaaaaaaa-0000-4000-8000-000000000002',
      name: 'Weekly report',
      status: 'paused',
      pausedReason: 'cap',
      mine: false,
      visibility: 'workspace',
      skills: ['report'],
      triggers: [],
      scope: { allBrands: false, brands: ['A', 'B', 'C'] },
      lastRun: null,
      outcomes30d: {
        pending: 0,
        improved: 0,
        no_meaningful_change: 0,
        declined: 0,
        not_measurable: 0,
      },
      usage30d: null,
      can: { run: true, pause: false, resume: true },
    }),
  ]);
  answer = (url) =>
    url.startsWith('/api/chat/agents?')
      ? Response.json({ ok: true, ...page })
      : Response.json({ ok: false, failure: 'failed' }, { status: 500 });
  vi.stubGlobal('fetch', fetchMock);
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  brandStore.state = { brands: [], activeBrandId: null, loaded: true };
});

describe('AgentsList (Agent Center › Your agents)', () => {
  it('shows the tabs with their counts and asks the server again for each tab', async () => {
    await render();
    expect(listCalls()).toEqual(['/api/chat/agents?view=mine']);
    const tabs = action('agents.filter');
    expect(tabs.map((tab) => tab.textContent)).toEqual([
      'Mine2',
      'Workspace5',
      'Paused1',
      'Archived3',
    ]);
    expect(tabs[0].getAttribute('aria-pressed')).toBe('true');
    // The title counts the agents, on or not, as the tabs do; how many are on is in its tip.
    const count = container.querySelector('[data-slot="agents-count"]');
    expect(count?.textContent).toBe('6');
    expect(count?.getAttribute('title')).toBe(
      '6 agents for this brand, 4 on · your plan keeps up to 25 on across all brands',
    );

    await click(tabs[2]);
    expect(listCalls().at(-1)).toBe('/api/chat/agents?view=paused');
    expect(action('agents.filter')[2].getAttribute('aria-pressed')).toBe('true');
  });

  it('shows no active count on the demo brand, whose sample agents never count (00475)', async () => {
    brandStore.state = {
      brands: [{ id: 'demo', isDemo: true }],
      activeBrandId: 'demo',
      loaded: true,
    };
    await render();
    expect(cards().length).toBeGreaterThan(0);
    expect(container.querySelector('[data-slot="agents-count"]')).toBeNull();
  });

  it('searches by name or skill once the typing stops, a skill with or without its slash', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      await render();
      const input = action('agents.search')[0] as HTMLInputElement;
      await act(async () => {
        const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
        set.call(input, '/winback');
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await act(async () => {
        vi.advanceTimersByTime(300);
      });
      await settle();
      expect(listCalls().at(-1)).toBe('/api/chat/agents?view=mine&q=winback');
    } finally {
      vi.useRealTimers();
    }
  });

  it('writes the next and last run in the interface language', async () => {
    await render('manager', 'tr');
    const [first] = cards();
    expect(cell(first, 'nextRun')).toBe('Next runPzt 09:00');
    expect(cell(first, 'lastRun')).toContain('Today 09:14');
  });

  it("shows each card's state, skills, triggers, next run, scope, last run and outcomes", async () => {
    await render();
    const [first, second] = cards();
    expect(first.querySelector('a[data-action="agents.open"]')?.getAttribute('href')).toBe(
      `/dashboard/agents/${AGENT_ID}`,
    );
    const status = first.querySelector('[data-slot="agent-status"]')!;
    expect(status.textContent).toBe('Active · Next run Mon 09:00');
    // The menu's dots, not the status dot: its last run finished, so none.
    expect(first.querySelector('[data-slot="agent-dot"]')).toBeNull();
    expect(first.querySelector('[data-menu-dot]')).toBeNull();
    expect(first.querySelector('[data-slot="agent-formula"]')?.textContent).toBe(
      '/winback/refreshAuto, ask before changes',
    );
    expect(cell(first, 'trigger')).toBe('TriggerEvery Mon 09:00 · New Recover signal');
    expect(cell(first, 'nextRun')).toBe('Next runMon 09:00');
    expect(cell(first, 'scope')).toBe('ScopeAnsvisor');
    expect(cell(first, 'lastRun')).toContain('Today 09:14');
    expect(cell(first, 'outcomes')).toBe('Outcomes · 30 days4 improved · 2 pending');

    expect(second.querySelector('[data-slot="agent-status"]')?.textContent).toBe(
      'Paused · AI limit reached',
    );
    // Paused: the words only.
    expect(
      second.querySelector('[data-slot="agent-status"] [data-menu-dot], [data-slot="agent-dot"]'),
    ).toBeNull();
    expect(cell(second, 'trigger')).toBe('TriggerManual only');
    expect(cell(second, 'scope')).toBe('Scope3 brands');
    expect(cell(second, 'lastRun')).toBe('Last run—');
  });

  it('badges an agent that publishes and sends on its own, with its daily limit (AUTONOMOUS-GO-LIVE §7.2)', async () => {
    page = listResult([
      listItem({ goLiveLimit: 5 }),
      listItem({ id: 'aaaaaaaa-0000-4000-8000-000000000002' }),
    ]);
    await render();
    const [allowed, other] = cards();
    expect(allowed.querySelector('[data-slot="agent-go-live-badge"]')?.textContent).toBe(
      'Publishes on its own · 5 a day',
    );
    expect(other.querySelector('[data-slot="agent-go-live-badge"]')).toBeNull();
  });

  it('shows AI use · 30 days as a share with a thin bar, its runs on hover, and never dollars', async () => {
    await render();
    const [first, second] = cards();
    const use = first.querySelector<HTMLElement>('[data-slot="agent-ai-use"]')!;
    expect(use.querySelector('b')?.textContent).toBe('3.4%');
    expect(use.getAttribute('aria-label')).toBe(
      'AI use in the last 30 days: 3.4% of the monthly AI limit',
    );
    expect(use.querySelector<HTMLElement>('[data-slot="agent-ai-use-bar"]')?.style.width).toBe(
      '3.4%',
    );
    expect(first.querySelector('[data-slot="tooltip"]')?.textContent).toBe(
      '4 runs · average 0.9% a run · cap 10% a run',
    );
    expect(cell(second, 'aiUse')).toBe('AI use · 30 days—');
    expect(container.textContent).not.toMatch(/\$/);
  });

  it("gives each card the Run now and Pause or Resume the server's `can` gives it, and a Manager New agent", async () => {
    await render('manager');
    expect(action('agents.new')[0].getAttribute('href')).toBe('/dashboard/agents/new');
    const [first, second] = cards();
    expect(first.querySelector('[data-action="agents.run"]')).not.toBeNull();
    expect(first.querySelector('[data-action="agents.pauseResume"]')?.textContent).toBe('Pause');
    expect(second.querySelector('[data-action="agents.pauseResume"]')?.textContent).toBe('Resume');
    expect(container.querySelector('[data-slot="agents-read-only"]')).toBeNull();
  });

  it('shows no Resume the server wouldn’t take, whatever the role (workspace agents kept to Admins)', async () => {
    page.agents[1] = {
      ...page.agents[1],
      mine: true,
      can: { run: true, pause: false, resume: false },
    };
    await render('manager');
    const second = cards()[1];
    expect(second.querySelector('[data-action="agents.run"]')).not.toBeNull();
    expect(second.querySelector('[data-action="agents.pauseResume"]')).toBeNull();
  });

  it('says while the workspace’s own key fails: Fix in AI Providers for an Admin, ask an Admin otherwise', async () => {
    page.keyFailure = { class: 'no_credit', provider: 'openai' };
    await render('admin');
    const banner = () => container.querySelector('[data-slot="agents-key-banner"]')!;
    expect(banner().textContent).toContain('Your OpenAI key isn’t working · agents are paused');
    expect(banner().textContent).toContain('Your OpenAI account is out of credit.');
    expect(action('agents.fixKey')[0].getAttribute('href')).toBe(
      '/dashboard/settings/ai-providers',
    );

    await act(async () => root.unmount());
    root = createRoot(container);
    await render('manager');
    expect(action('agents.fixKey')).toHaveLength(0);
    expect(banner().textContent).toContain('An Admin can fix it in Settings › AI Providers.');

    await act(async () => root.unmount());
    root = createRoot(container);
    page.keyFailure = null;
    await render('admin');
    expect(container.querySelector('[data-slot="agents-key-banner"]')).toBeNull();
  });

  it('shows Analysts and Agency partners no write buttons, a read-only line, and the Workspace tab first', async () => {
    // What the server gives a reader: nothing to press.
    page.agents = page.agents.map((a) => ({
      ...a,
      can: { run: false, pause: false, resume: false },
    }));
    for (const role of ['analyst', 'agency_partner'] as const) {
      fetchMock.mockClear();
      await render(role);
      expect(listCalls()[0]).toBe('/api/chat/agents?view=workspace');
      for (const name of ['agents.new', 'agents.run', 'agents.pauseResume']) {
        expect(action(name)).toHaveLength(0);
      }
      expect(action('agents.open').length).toBeGreaterThan(0);
      const note = container.querySelector('[data-slot="agents-read-only"]')!;
      expect(note.textContent).toContain('You see agents read-only');
      expect(note.textContent).toContain('Ask your Admin');
      await act(async () => root.unmount());
      root = createRoot(container);
    }
  });

  it('runs an agent now and says so, then reads the list again', async () => {
    answer = (url) =>
      url.endsWith('/run')
        ? Response.json(
            {
              ok: true,
              runs: [{ brand: 'Ansvisor', status: 'queued', repeated: false, coalesced: false }],
            },
            { status: 202 },
          )
        : Response.json({ ok: true, ...page });
    page.agents[0] = { ...page.agents[0], runBrands: 1 };
    await render();
    await click(cards()[0].querySelector<HTMLElement>('[data-action="agents.run"]')!);
    // It asks first (UX-03): nothing is queued before the yes.
    const dialog = document.body.querySelector('[data-slot="agent-run-dialog"]');
    expect(dialog?.textContent).toContain('Runs on 1 brand');
    expect(dialog?.textContent).toContain("Uses your plan's AI usage");
    expect(fetchMock).not.toHaveBeenCalledWith(
      `/api/chat/agents/${AGENT_ID}/run`,
      expect.anything(),
    );
    await click(document.body.querySelector<HTMLElement>('[data-action="agent.runConfirm"]')!);
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/chat/agents/${AGENT_ID}/run`,
      expect.objectContaining({ method: 'POST' }),
    );
    expect(toast).toHaveBeenCalledWith(
      'Run queued for Ansvisor',
      expect.objectContaining({ action: expect.objectContaining({ label: 'Open runs' }) }),
    );
    expect(listCalls()).toHaveLength(2);
  });

  it('reads the tab shown again after a button, even when it changed meanwhile', async () => {
    let finish: (res: Response) => void = () => undefined;
    answer = (url) => {
      if (url.endsWith('/pause')) {
        return new Promise<Response>((resolve) => {
          finish = resolve;
        }) as unknown as Response;
      }
      return Response.json({ ok: true, ...page });
    };
    await render();
    const pause = cards()[0].querySelector<HTMLElement>('[data-action="agents.pauseResume"]')!;
    await act(async () => pause.click());
    // While the pause is on its way, the person opens Paused.
    await click(action('agents.filter')[2]);
    expect(listCalls().at(-1)).toBe('/api/chat/agents?view=paused');
    const before = listCalls().length;
    await act(async () =>
      finish(
        Response.json({
          ok: true,
          agent: { ...listItem(), status: 'paused', name: 'Citation win-back' },
        }),
      ),
    );
    await settle();
    expect(listCalls().slice(before)).toEqual(['/api/chat/agents?view=paused']);
    expect(action('agents.filter')[2].getAttribute('aria-pressed')).toBe('true');
  });

  it("shows the server's out-of-permission answer for a refused button", async () => {
    answer = (url) =>
      url.endsWith('/pause')
        ? Response.json(
            {
              ok: false,
              failure: 'failed',
              code: 'forbidden_role',
              error: 'Managers change only their own agents.',
              denial: {
                asked: 'You asked: Pause an agent',
                rule: {
                  kind: 'role',
                  detail: 'Managers change only their own agents.',
                  source: null,
                },
                whoCan: 'Admins can do this.',
                nextActions: ['ask_admin'],
              },
            },
            { status: 403 },
          )
        : Response.json({ ok: true, ...page });
    await render();
    await click(cards()[0].querySelector<HTMLElement>('[data-action="agents.pauseResume"]')!);
    const denial = container.querySelector('[data-slot="agent-denial"]')!;
    expect(denial.textContent).toContain('You asked: Pause an agent');
    expect(denial.textContent).toContain('Managers change only their own agents.');
    expect(denial.textContent).toContain('Admins can do this.');
    expect(toast.error).not.toHaveBeenCalled();
    await click(denial.querySelector<HTMLElement>('[data-action="denial.close"]')!);
    expect(container.querySelector('[data-slot="agent-denial"]')).toBeNull();
  });

  it("says a plain refusal in the server's words, and a failure in ours", async () => {
    answer = (url) =>
      url.endsWith('/resume')
        ? Response.json(
            { ok: false, failure: 'failed', code: 'archived', error: 'This agent is archived.' },
            { status: 409 },
          )
        : url.endsWith('/pause')
          ? Response.json(
              { ok: false, failure: 'failed', error: 'Failed to pause' },
              { status: 500 },
            )
          : Response.json({ ok: true, ...page });
    await render('admin');
    await click(cards()[1].querySelector<HTMLElement>('[data-action="agents.pauseResume"]')!);
    expect(toast.error).toHaveBeenLastCalledWith('This agent is archived.');
    await click(cards()[0].querySelector<HTMLElement>('[data-action="agents.pauseResume"]')!);
    expect(toast.error).toHaveBeenLastCalledWith("Couldn't do that. Try again.");
  });

  it('says which brand lacks which Required connection when Resume is refused', async () => {
    const words =
      'This agent needs Any CMS, and Brand B doesn’t have it connected. Connect it for that brand, then run the agent again.';
    answer = (url) =>
      url.endsWith('/resume')
        ? Response.json(
            { ok: false, failure: 'failed', code: 'connection_missing', error: words },
            { status: 409 },
          )
        : Response.json({ ok: true, ...page });
    await render('admin');
    await click(cards()[1].querySelector<HTMLElement>('[data-action="agents.pauseResume"]')!);
    expect(toast.error).toHaveBeenLastCalledWith(words);
    expect(toast).not.toHaveBeenCalled();
  });

  it('says when the list could not be read, with Retry, and no skeleton left behind', async () => {
    answer = () => Response.json({ ok: false, failure: 'failed' }, { status: 500 });
    await render();
    expect(container.querySelector('[data-slot="agents-error"]')?.textContent).toContain(
      "Couldn't load the agents.",
    );
    expect(container.querySelector('[data-slot="skeleton"]')).toBeNull();
    answer = () => Response.json({ ok: true, ...page });
    await click(action('agents.retry')[0]);
    expect(cards()).toHaveLength(2);
  });

  it('says when a tab is empty, and offers to clear a search that found nothing', async () => {
    page = listResult([]);
    await render();
    const empty = container.querySelector('[data-slot="agents-empty"]')!;
    expect(empty.textContent).toContain('No agents here');
    expect(empty.textContent).toContain('Make one with New agent.');
    expect(action('agents.showAll')).toHaveLength(0);
  });
});

describe('Action Center › Agents', () => {
  const CHAT = 'cccccccc-0000-4000-8000-000000000001';
  const withRun = (n: number, status: string, chatId: string | null) =>
    listItem({
      id: `aaaaaaaa-0000-4000-8000-00000000001${n}`,
      name: `Agent ${n}`,
      lastRun: { status, at: '2026-10-30T09:14:00.000Z', chatId },
    });

  beforeEach(() => {
    vi.mocked(track).mockClear();
  });

  it("shows the menu's dots on each card: grey running, yellow needs your OK, red failed", async () => {
    page = listResult([
      withRun(1, 'running', CHAT),
      withRun(2, 'needs_you', CHAT),
      withRun(3, 'failed', CHAT),
      withRun(4, 'done', CHAT),
      { ...withRun(5, 'needs_you', CHAT), status: 'paused' },
    ]);
    await render('manager');
    const dots = cards().map((card) =>
      card.querySelector<HTMLElement>('[data-slot="agent-status"] [data-menu-dot]'),
    );
    expect(dots.map((dot) => dot?.dataset.menuDot ?? null)).toEqual([
      'grey',
      'yellow',
      'red',
      null,
      null,
    ]);
    expect(dots.slice(0, 3).map((dot) => dot?.getAttribute('aria-label'))).toEqual([
      'Working on it: it is running now',
      'Needs you: it is waiting for your OK',
      'Needs attention: its last run failed',
    ]);
    expect(dots[0]?.getAttribute('role')).toBe('img');
    expect(dots[0]?.getAttribute('title')).toBe(dots[0]?.getAttribute('aria-label'));
    expect(dots[0]?.className).toContain('animate-menu-dot-pulse');
    expect(dots[0]?.className).toContain('motion-reduce:animate-none');
    expect(container.querySelector('[data-slot="list-dot"]')).toBeNull();
  });

  it("opens each card's run in Chat: while it runs, while it needs someone, or its last one", async () => {
    page = listResult([
      withRun(1, 'running', CHAT),
      withRun(2, 'needs_you', CHAT),
      withRun(3, 'done', CHAT),
      // No chat the person can open (someone else's private one): no button.
      withRun(4, 'done', null),
      listItem({ id: 'aaaaaaaa-0000-4000-8000-000000000015', name: 'Never ran', lastRun: null }),
    ]);
    await render('manager');
    const buttons = cards().map((card) =>
      card.querySelector<HTMLAnchorElement>('[data-action="agents.openInChat"]'),
    );
    expect(buttons.map((b) => b?.textContent ?? null)).toEqual([
      'Open the run in Chat',
      'Review in Chat',
      'Open the last run',
      null,
      null,
    ]);
    expect(buttons[0]?.getAttribute('href')).toBe(`/dashboard/chat/${CHAT}`);
    // The card's first button; Run now, Pause and Open stay beside it.
    const first = cards()[0];
    const runNow = first.querySelector<HTMLElement>('[data-action="agents.run"]')!;
    expect(runNow.parentElement?.firstElementChild).toBe(buttons[0]);
    expect(first.querySelector('[data-action="agents.pauseResume"]')?.textContent).toBe('Pause');
    await click(buttons[1]!);
    expect(track).toHaveBeenCalledWith('agents_open_in_chat', { state: 'needsYou' });
  });

  it('puts Your agents first and Ready to use under it, with Ask Chat to make one and New agent', async () => {
    await render('manager');
    expect(container.querySelector('[role="tablist"]')).toBeNull();
    expect(container.querySelector('h1')).toBeNull();
    const titles = all('h2').map((h) => h.textContent);
    expect(titles[0]).toMatch(/^Your agents/);
    expect(titles[1]).toBe('Ready to use');
    // Both on the page: nothing hidden behind a tab.
    for (const slot of ['agent-center-yours', 'agent-center-ready']) {
      expect(container.querySelector(`[data-slot="${slot}"]`)?.hasAttribute('hidden')).toBe(false);
    }
    expect(container.querySelector('[data-slot="agents-count"]')?.textContent).toBe('6');
    expect(cards()).toHaveLength(2);
    // Ask Chat to make one only fills Chat's box: the person reads it and sends it.
    // An icon named on hover (the redesign's header), named for screen readers too.
    const ask = action('agents.askChat')[0];
    expect(ask.textContent).toBe('');
    expect(ask.getAttribute('aria-label')).toBe('Ask Chat to make one');
    expect(ask.getAttribute('href')).toBe(
      `/dashboard/chat?${new URLSearchParams({
        compose:
          'Help me set up an agent for recurring work. Ask me what it should do and how often.',
      })}`,
    );
    await click(ask);
    expect(track).toHaveBeenCalledWith('agents_ask_chat_clicked');
    expect(action('agents.new')[0].getAttribute('href')).toBe('/dashboard/agents/new');
  });

  it('lists the recurring work made in Chat under Your agents, before Ready to use', async () => {
    schedules.listChatSchedules.mockResolvedValueOnce({
      ok: true,
      jobs: [
        {
          id: 'a1111111-1111-4111-8111-111111111111',
          kind: 'recurring',
          title: 'Espresso watch',
          skill: null,
          prompt: 'Check my espresso prompts',
          brand: null,
          when: { kind: 'recurring', rrule: 'FREQ=WEEKLY;BYDAY=MO;BYHOUR=8;BYMINUTE=0' },
          timezone: 'UTC',
          nextRunAt: '2026-11-02T08:00:00.000Z',
          dueAt: null,
          enabled: true,
          pausedReason: null,
          deliver: 'chat',
          external: [],
          changeOnly: false,
          mode: 'auto',
          auto: false,
          createdBy: null,
          mine: true,
          lastRun: null,
          chatHref: null,
          canManage: true,
          canEdit: true,
          canTakeOver: false,
        },
      ],
      agents: [],
      admin: false,
      active: 1,
      limit: 25,
      canCreate: true,
    } as never);
    await render('manager');
    const made = container.querySelector<HTMLElement>('[data-slot="chat-made-agents"]')!;
    expect(made.closest('[data-slot="agent-center-yours"]')).not.toBeNull();
    expect(made.querySelector('[data-slot="chat-made-when"]')?.textContent).toBe(
      'Every Monday, 08:00 · made in Chat',
    );
    // Flag off: Agent Center doesn't read them.
    schedules.listChatSchedules.mockClear();
    await render('manager');
    expect(schedules.listChatSchedules).not.toHaveBeenCalled();
  });

  it('gives readers the read-only line, and neither Ask Chat nor New agent', async () => {
    await render('analyst');
    expect(container.querySelector('[data-slot="agents-read-only"]')).not.toBeNull();
    expect(action('agents.askChat')).toHaveLength(0);
    expect(action('agents.new')).toHaveLength(0);
  });
});

describe('an AEO Operator’s card (AEO Operator plan §4.3)', () => {
  const operator = (today: OperatorTodayLine | null) =>
    listItem({
      id: 'aaaaaaaa-0000-4000-8000-0000000000a0',
      name: 'AEO Operator',
      skills: ['operator'],
      maxRunShare: 0.05,
      operator: { today },
    });

  it('shows the Operator badge, its daily budget and today’s plan in each state', async () => {
    const lines: [OperatorTodayLine, string][] = [
      [{ state: 'waiting', agents: 4, started: 0, done: 0 }, 'Today: 4 agents · waiting for you'],
      [{ state: 'starting', agents: 4, started: 0, done: 0 }, 'Today: approved, starting 4 agents'],
      [{ state: 'approved', agents: 4, started: 4, done: 2 }, 'Today: approved, 2 of 4 done'],
      [
        { state: 'approved', agents: 2, started: 0, done: 0 },
        'Today: approved, no agent could start',
      ],
      [{ state: 'nothing', agents: 0, started: 0, done: 0 }, 'Today: nothing to do'],
      [{ state: 'skipped', agents: 3, started: 0, done: 0 }, 'Today: skipped'],
      [{ state: 'expired', agents: 3, started: 0, done: 0 }, 'Today: not answered'],
    ];
    page = listResult([
      ...lines.map(([line], i) => ({ ...operator(line), id: `op-${i}` })),
      listItem(),
    ]);
    await render();
    const shown = cards();
    expect(shown).toHaveLength(lines.length + 1);
    lines.forEach(([line, text], i) => {
      const card = shown[i];
      expect(card.querySelector('[data-slot="agent-operator-badge"]')?.textContent).toBe(
        'Operator',
      );
      expect(card.querySelector('[data-slot="agent-daily-budget"]')?.textContent).toBe(
        'Daily budget 5%',
      );
      const today = card.querySelector('[data-slot="agent-operator-today"]')!;
      expect(today.textContent, line.state).toBe(text);
      expect(today.getAttribute('data-state')).toBe(line.state);
    });
    // Any other agent: no badge, no budget line.
    expect(shown[lines.length].querySelector('[data-slot="agent-operator"]')).toBeNull();
  });

  it('shows no line for today before its plan', async () => {
    page = listResult([operator(null)]);
    await render();
    expect(cards()[0].querySelector('[data-slot="agent-operator-badge"]')).not.toBeNull();
    expect(cards()[0].querySelector('[data-slot="agent-operator-today"]')).toBeNull();
  });
});

describe('the brand on screen', () => {
  const ACME = { id: 'bbbbbbbb-0000-4000-8000-00000000000a', name: 'Acme' };
  const GLOBEX = { id: 'bbbbbbbb-0000-4000-8000-00000000000b', name: 'Globex' };
  const open = (brand: { id: string }) => {
    brandStore.state = { brands: [ACME, GLOBEX], activeBrandId: brand.id, loaded: true };
  };

  it('asks for its agents, and again when the brand changes, never showing the other’s meanwhile', async () => {
    open(ACME);
    await render();
    expect(listCalls()).toEqual([`/api/chat/agents?view=mine&brandId=${ACME.id}`]);
    expect(schedules.listChatSchedules).toHaveBeenLastCalledWith(ACME.id);
    expect(cards()).toHaveLength(2);

    let finish: (res: Response) => void = () => undefined;
    answer = () =>
      new Promise<Response>((resolve) => {
        finish = resolve;
      }) as unknown as Response;
    open(GLOBEX);
    await render();
    expect(listCalls().at(-1)).toBe(`/api/chat/agents?view=mine&brandId=${GLOBEX.id}`);
    expect(schedules.listChatSchedules).toHaveBeenLastCalledWith(GLOBEX.id);
    expect(cards()).toHaveLength(0);
    expect(all('[data-slot="tab-count"]')).toHaveLength(0);
    expect(container.querySelector('[data-slot="agents-count"]')).toBeNull();
    await act(async () =>
      finish(Response.json({ ok: true, ...listResult([listItem({ name: 'Globex watch' })]) })),
    );
    await settle();
    expect(cards().map((card) => card.getAttribute('aria-label'))).toEqual(['Globex watch']);
  });

  it('drops a slower answer for the brand left', async () => {
    const pending = new Map<string, (res: Response) => void>();
    answer = (url) =>
      new Promise<Response>((resolve) => {
        pending.set(url, resolve);
      }) as unknown as Response;
    open(ACME);
    await render();
    open(GLOBEX);
    await render();
    const send = async (id: string, name: string) => {
      await act(async () =>
        pending.get(`/api/chat/agents?view=mine&brandId=${id}`)!(
          Response.json({ ok: true, ...listResult([listItem({ name })]) }),
        ),
      );
      await settle();
    };
    await send(GLOBEX.id, 'Globex watch');
    await send(ACME.id, 'Acme watch');
    expect(cards().map((card) => card.getAttribute('aria-label'))).toEqual(['Globex watch']);
  });

  it('reads nothing until the brands load, so no other brand’s agents flash by', async () => {
    brandStore.state = { brands: [], activeBrandId: null, loaded: false };
    schedules.listChatSchedules.mockClear();
    await render();
    expect(listCalls()).toEqual([]);
    expect(schedules.listChatSchedules).not.toHaveBeenCalled();
    open(ACME);
    await render();
    expect(listCalls()).toEqual([`/api/chat/agents?view=mine&brandId=${ACME.id}`]);
  });

  it('runs an agent on it only, and says so first', async () => {
    open(ACME);
    page.agents[0] = {
      ...page.agents[0],
      scope: { allBrands: true, brands: ['Acme', 'Globex'] },
      runBrands: 1,
    };
    answer = (url) =>
      url.endsWith('/run')
        ? Response.json(
            {
              ok: true,
              runs: [{ brand: 'Acme', status: 'queued', repeated: false, coalesced: false }],
            },
            { status: 202 },
          )
        : Response.json({ ok: true, ...page });
    await render();
    await click(cards()[0].querySelector<HTMLElement>('[data-action="agents.run"]')!);
    expect(document.body.querySelector('[data-slot="agent-run-brands"]')?.textContent).toBe(
      'Runs on Acme only, the brand you have open.',
    );
    await click(document.body.querySelector<HTMLElement>('[data-action="agent.runConfirm"]')!);
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/chat/agents/${AGENT_ID}/run`,
      expect.objectContaining({ body: JSON.stringify({ brandId: ACME.id }) }),
    );
  });
});

describe("what Chat's side panel sees (the owner's plan, step 9)", () => {
  const view = () => chatPage.mock.lastCall![0].view;

  it('sends the tab, the search and once read the agents listed by id, with the tab’s count', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      await render();
      expect(chatPage.mock.lastCall![0].pageName).toBe('Agents');
      expect(view()).toEqual({
        tab: 'mine',
        rows: [
          { ref: AGENT_ID, label: 'Citation win-back' },
          { ref: 'aaaaaaaa-0000-4000-8000-000000000002', label: 'Weekly report' },
        ],
        total: 2,
      });
      await click(action('agents.filter')[2]);
      expect(view()).toMatchObject({ tab: 'paused', total: 1 });
      // The search as the list reads it: once the typing stops, without a skill's slash.
      const input = action('agents.search')[0] as HTMLInputElement;
      await act(async () => {
        const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
        set.call(input, '/winback');
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await act(async () => {
        vi.advanceTimersByTime(300);
      });
      await settle();
      expect(view()).toMatchObject({ tab: 'paused', search: 'winback' });
    } finally {
      vi.useRealTimers();
    }
  });

  it('sends no rows while the list reads', async () => {
    answer = () => new Promise<Response>(() => {}) as unknown as Response;
    await render();
    expect(view()).toEqual({ tab: 'mine' });
  });
});
