import { act, useEffect, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import type { FocusArea } from '@/lib/chat/focus';
import type { ChatListItem } from '@/lib/chat/conversations';
import { RoleProvider, type TeamRole } from '@/components/providers/role-provider';
import type { SinceYouLeft } from '@/lib/chat/since';
import type { RivalMove } from '@/lib/chat/focus-home';

/**
 * Chat Home and the Inbox (CHAT-01 items 10–12; mockup #s-home, #s-inbox):
 * the greeting by the person's clock, what needs them as a link to the
 * Inbox or "All caught up."; "For you now" (CHAT-08 v2): Ask anything
 * always, More and the jobs that write for someone who can change things, a
 * job's chip only with something to do, its count from the brand's data,
 * read again for another brand, which starts the chat in its skill's words
 * and opens it; the Inbox lists needs you, running and unread results with
 * Review, Watch and Open.
 */

const nav = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
  usePathname: () => '/dashboard/chat',
  useRouter: () => ({ push: nav.push }),
}));
// Locked: the workspace is read-only, or the demo brand is open.
const gate = vi.hoisted(() => ({ isLocked: false, openUpgrade: vi.fn() }));
vi.mock('@/components/providers/upgrade-gate', () => ({
  useUpgradeGate: () => ({ isLocked: gate.isLocked, openUpgrade: gate.openUpgrade }),
}));
vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { error: vi.fn() }) }));
const BRAND = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const due = vi.hoisted(() => ({
  brand: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  answer: null as unknown,
  read: vi.fn(),
  since: null as SinceYouLeft | null,
}));
vi.mock('@/lib/actions/chat-home', () => ({
  readFocusFill: vi.fn(async () => ({ ok: false })),
  readHomeShortcuts: due.read,
  readSinceYouLeft: vi.fn(async () => ({ ok: true, since: due.since })),
}));
const analytics = vi.hoisted(() => ({ track: vi.fn() }));
vi.mock('@/lib/analytics', () => analytics);
// Agents for you (AGENTS plan §8, #11): its read, its Hide, and Ask your Admin's request.
const forYou = vi.hoisted(() => ({ read: vi.fn(), dismiss: vi.fn(), request: vi.fn() }));
vi.mock('@/lib/actions/agents-for-you', () => ({ readAgentsForYou: forYou.read }));
vi.mock('@/lib/actions/chat-access-requests', () => ({ requestAccess: forYou.request }));
// The person's focus on Chat Home: none (outside the gate) unless a test sets one.
const homeFocus = vi.hoisted(() => ({ areas: null as FocusArea[] | null }));
vi.mock('./focus-picker', async (original) => ({
  ...(await original<typeof import('./focus-picker')>()),
  useChatFocus: () => (homeFocus.areas ? { focus: homeFocus.areas, edit: () => undefined } : null),
}));
// The product tour's server actions (00486): their own tests.
vi.mock('@/lib/actions/chat-tour', () => ({
  showTourTopic: vi.fn(async () => ({ ok: false })),
  endChatTour: vi.fn(async () => ({ ok: false })),
  prepareChatTour: vi.fn(async () => undefined),
}));
vi.mock('@/lib/actions/chat-prefs', () => ({
  saveChatFocus: vi.fn(),
  skipChatFocus: vi.fn(),
  markFocusPrompted: vi.fn(),
  dismissAgentsForYou: forYou.dismiss,
  dismissChatWelcome: vi.fn(async () => ({ ok: true })),
}));
vi.mock('@/stores/use-brand-store', () => ({
  useBrandStore: (pick: (s: { activeBrandId: string }) => unknown) =>
    pick({ activeBrandId: due.brand }),
}));
const list = vi.hoisted(() => ({ chats: [] as ChatListItem[] }));
vi.mock('./chat-list-provider', () => ({
  useChatList: () => ({
    status: 'ready',
    chats: list.chats,
    total: list.chats.length,
    archived: 0,
    refresh: async () => undefined,
    update: () => undefined,
  }),
}));

const { ChatHome, ChatHomeView } = await import('./chat-home');
const { ChatTourProvider } = await import('./tour/chat-tour');
const { ChatPanelContext } = await import('./panel/chat-panel-context');
const tourActions = await import('@/lib/actions/chat-tour');
const { ChatInboxView } = await import('./chat-inbox');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const chat = (id: string, row: Partial<ChatListItem> = {}): ChatListItem => ({
  id,
  title: `Chat ${id}`,
  brand: 'Ansvisor',
  pinned: false,
  archived: false,
  shared: false,
  mine: true,
  ownerInitials: null,
  lastMessageAt: '2026-10-30T09:00:00',
  unread: false,
  state: 'idle',
  step: null,
  progress: null,
  finishedAt: null,
  ...row,
});

let root: Root;
let host: HTMLDivElement;

beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  vi.mocked(tourActions.showTourTopic).mockClear();
  vi.mocked(tourActions.prepareChatTour).mockClear();
  nav.push.mockClear();
  gate.isLocked = false;
  gate.openUpgrade.mockClear();
  list.chats = [];
  due.brand = BRAND;
  due.answer = { ok: true, dueTasks: 3, lostPages: 0, readyDrafts: 0 };
  due.read.mockReset().mockImplementation(async () => due.answer);
  due.since = null;
  forYou.read.mockReset().mockResolvedValue({ ok: true, agents: [], canTurnOn: true });
  forYou.dismiss.mockReset().mockResolvedValue({ ok: true });
  forYou.request.mockReset();
  homeFocus.areas = null;
  analytics.track.mockClear();
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

async function render(node: ReactNode, role: TeamRole = 'manager', locale = 'en') {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale={locale} messages={messages}>
        <RoleProvider role={role}>{node}</RoleProvider>
      </NextIntlClientProvider>,
    );
  });
}

const text = () => host.textContent ?? '';
const at = (time: string) => new Date(`2026-10-30T${time}`);
const view = (props: Partial<Parameters<typeof ChatHomeView>[0]> = {}) => (
  <ChatHomeView
    firstName="Alex"
    now={at('12:00:00')}
    inbox={0}
    needsYou={0}
    dueTasks={null}
    lostPages={null}
    readyDrafts={null}
    canChange
    onAsk={() => undefined}
    starting={false}
    {...props}
  />
);

describe('ChatHomeView', () => {
  it('greets by the local hour, at 11:59, 12:00, 17:59 and 18:00', async () => {
    for (const [time, words] of [
      ['11:59:00', 'Good morning, Alex'],
      ['12:00:00', 'Good afternoon, Alex'],
      ['17:59:00', 'Good afternoon, Alex'],
      ['18:00:00', 'Good evening, Alex'],
    ]) {
      await render(view({ now: at(time) }));
      expect(host.querySelector('h1')?.textContent).toBe(words);
    }
  });

  it('welcomes the person beside the welcome card, with its line, right above the box', async () => {
    await render(
      view({
        focus: { areas: [], onEdit: () => undefined },
        welcome: { line: 'Your first results are on their way.', card: <div data-slot="card" /> },
      }),
    );
    expect(host.querySelector('h1')?.textContent).toBe('Welcome, Alex');
    expect(host.querySelector('p')?.textContent).toBe('Your first results are on their way.');
    // The card closes Home's top: the box follows it.
    expect(host.firstElementChild?.lastElementChild?.getAttribute('data-slot')).toBe('card');

    await render(view({ firstName: null, welcome: { line: null, card: null } }));
    expect(host.querySelector('h1')?.textContent).toBe('Welcome');
    expect(host.querySelector('p')?.textContent).toBe('All caught up.');
  });

  it('greets without a name, and not at all until the clock is known', async () => {
    await render(view({ firstName: null }));
    expect(host.querySelector('h1')?.textContent).toBe('Good afternoon');
    await render(view({ now: null }));
    expect(host.querySelector('h1')?.textContent).toBe('');
  });

  it('links what needs the person to the Inbox, or says all is caught up', async () => {
    await render(view({ inbox: 3, needsYou: 1 }));
    const link = host.querySelector('[data-action="home.openInbox"]')!;
    expect(link.getAttribute('href')).toBe('/dashboard/chat/inbox');
    expect(text()).toContain('Your agents worked while you were away. 1 thing needs you.');
    await render(view({ inbox: 3, needsYou: 2 }));
    expect(text()).toContain('2 things need you');
    await render(view());
    expect(text()).toContain('All caught up.');
  });

  it('shows Ask anything and More always, and a job only with something to do', async () => {
    await render(view({ dueTasks: 0, lostPages: 0, readyDrafts: 0 }));
    expect(text()).toContain('For you now');
    expect(host.querySelector('[data-action="home.askAnything"]')?.textContent).toBe(
      'Ask anything',
    );
    const more = host.querySelector('[data-action="home.moreShortcuts"]')!;
    expect(more.textContent).toBe('More▾');
    // The arrow is drawn, not read.
    expect(more.querySelector('[aria-hidden="true"]')?.textContent).toBe('▾');
    expect(host.querySelector('[data-action="home.runShortcut"]')).toBeNull();
    await render(view({ dueTasks: 1234, lostPages: 1, readyDrafts: 2 }));
    expect(
      [...host.querySelectorAll('[data-action="home.runShortcut"]')].map((b) => b.textContent),
    ).toEqual(['Complete tasks 1,234 due', 'Win back citations 1 page', 'Ready to publish 2']);
    // The chips are one group, named by its title.
    const group = host.querySelector('[role="group"]')!;
    expect(document.getElementById(group.getAttribute('aria-labelledby')!)?.textContent).toBe(
      'For you now',
    );
  });

  it('shows when the Weekly report job runs next, and asks for this week’s report now', async () => {
    const onAsk = vi.fn();
    // Monday 2 Nov 2026, at noon UTC: a Monday in any time zone a test runs in.
    await render(view({ dueTasks: 1, nextReport: '2026-11-02T12:00:00Z', onAsk }));
    const chips = [...host.querySelectorAll<HTMLElement>('[data-action="home.runShortcut"]')];
    expect(chips.map((b) => [b.dataset.skill, b.textContent])).toEqual([
      ['tasks', 'Complete tasks 1 due'],
      ['report', 'Weekly report Mon'],
    ]);
    await act(async () => chips[1].click());
    expect(onAsk).toHaveBeenCalledWith(
      "/report Write this week's report on our AI visibility.",
      undefined,
    );
    // It only reads: a role that can't change things gets it too.
    await render(view({ nextReport: '2026-11-02T12:00:00Z', canChange: false }));
    expect(
      [...host.querySelectorAll<HTMLElement>('[data-action="home.runShortcut"]')].map(
        (b) => b.dataset.skill,
      ),
    ).toEqual(['report']);
    // No job this coming week: no chip.
    await render(view({ dueTasks: 1, nextReport: null }));
    expect(host.querySelector('[data-skill="report"]')).toBeNull();
  });

  it('gives someone who can’t change things the jobs that read, and no More', async () => {
    const onAsk = vi.fn();
    await render(view({ dueTasks: 4, lostPages: 2, readyDrafts: 1, canChange: false, onAsk }));
    expect(host.querySelector('[data-action="home.moreShortcuts"]')).toBeNull();
    const chips = [...host.querySelectorAll<HTMLElement>('[data-action="home.runShortcut"]')];
    expect(chips.map((b) => b.dataset.skill)).toEqual(['winback']);
    await act(async () => chips[0].click());
    expect(onAsk).toHaveBeenCalledWith(
      'Show the 2 pages that lost citations and what AI cites instead.',
      undefined,
    );
  });

  it('asks Chat in each chip’s words', async () => {
    const onAsk = vi.fn();
    await render(view({ dueTasks: 4, lostPages: 2, readyDrafts: 1, onAsk }));
    for (const chip of host.querySelectorAll<HTMLElement>('[data-action="home.runShortcut"]')) {
      await act(async () => chip.click());
    }
    // In the words of W2-04's skills: Chat prepares; the person closes and publishes.
    expect(onAsk.mock.calls).toEqual([
      [
        "/tasks Work through this week's Action Center tasks by priority and prepare what each one needs. I'll close the tasks.",
        undefined,
      ],
      [
        'Win back the citations we lost on 2 pages: refresh them against what AI cites now.',
        undefined,
      ],
      [
        'Check the 1 ready draft, fill their page fields and send them to our CMS as drafts. Going live stays my click.',
        undefined,
      ],
    ]);
  });

  it('puts Ask anything into the composer, and More opens its / menu', async () => {
    const box = document.createElement('textarea');
    box.dataset.action = 'composer.input';
    const slash = document.createElement('button');
    slash.dataset.action = 'composer.openSlash';
    const opened = vi.fn();
    slash.addEventListener('click', opened);
    document.body.append(box, slash);
    try {
      await render(view());
      await act(async () =>
        (host.querySelector('[data-action="home.askAnything"]') as HTMLElement).click(),
      );
      expect(document.activeElement).toBe(box);
      await act(async () =>
        (host.querySelector('[data-action="home.moreShortcuts"]') as HTMLElement).click(),
      );
      expect(opened).toHaveBeenCalledTimes(1);
    } finally {
      box.remove();
      slash.remove();
    }
  });
});

const SINCE: SinceYouLeft = {
  from: '2026-10-19',
  seenAt: '2026-10-19T15:20:00.000Z',
  drop: { engine: 'google-aio', before: 60, now: 40 },
  win: { engine: 'chatgpt-web', before: 31, now: 45 },
};

describe('Since you left', () => {
  it('shows the biggest drop with Why?, then one win with Which ones?', async () => {
    await render(view({ since: SINCE }));
    expect(text()).toContain('Since you left');
    expect(text()).toContain('Oct 19 → yesterday');
    expect(text()).toContain('Google AI Overviews citations');
    expect(text()).toContain('down 20');
    expect(text()).toContain('One win');
    expect(text()).toContain('ChatGPT citations');
    expect(text()).toContain('up 14');
    expect(host.querySelector('[data-action="why.open"]')?.textContent).toBe('Why?');
    expect(host.querySelector('[data-action="win.open"]')?.textContent).toBe('Which ones?');
  });

  it('writes the first day in the interface language', async () => {
    await render(view({ since: SINCE }), 'manager', 'tr');
    expect(text()).toContain('19 Eki → yesterday');
  });

  it('writes a big move with thousands', async () => {
    await render(
      view({ since: { ...SINCE, drop: { engine: 'google-aio', before: 1500, now: 266 } } }),
    );
    expect(text()).toContain('down 1,234');
    expect(
      host.querySelector('[data-action="why.open"]')?.previousElementSibling?.textContent,
    ).toContain('1,234');
  });

  it('says "Since you left" over a win alone, and nothing without a move', async () => {
    await render(view({ since: { ...SINCE, drop: null } }));
    expect(text()).toContain('Since you left');
    expect(text()).not.toContain('One win');
    await render(view({ since: null }));
    expect(text()).not.toContain('Since you left');
  });

  it('asks Chat why, or which ones, in the words of the strip', async () => {
    const onAsk = vi.fn();
    await render(view({ since: SINCE, onAsk }));
    await act(async () => (host.querySelector('[data-action="why.open"]') as HTMLElement).click());
    await act(async () => (host.querySelector('[data-action="win.open"]') as HTMLElement).click());
    expect(onAsk.mock.calls).toEqual([
      ['Why did our Google AI Overviews citations drop since Oct 19?'],
      ['Which ChatGPT citations did we win since Oct 19?'],
    ]);
  });

  it('keeps the person’s leave a moment after Home goes, not on a quick return', async () => {
    const sent = vi.fn(async (url: string) => new Response(url ? '{"ok":true}' : ''));
    globalThis.fetch = sent as unknown as typeof fetch;
    // Home also reads What's new as it opens (W4-21): only the leaves count here.
    const leaves = () => sent.mock.calls.filter(([url]) => url === '/api/chat/home-seen').length;
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      await render(<ChatHome firstName="Alex" />);
      act(() => root.unmount());
      root = createRoot(host);
      await render(<ChatHome firstName="Alex" />);
      vi.advanceTimersByTime(1500);
      expect(leaves()).toBe(0);
      act(() => root.unmount());
      root = createRoot(host);
      vi.advanceTimersByTime(1000);
      expect(sent).toHaveBeenCalledWith('/api/chat/home-seen', {
        method: 'POST',
        keepalive: true,
      });
      // A page that closes on Home keeps it too.
      await render(<ChatHome firstName="Alex" />);
      window.dispatchEvent(new Event('pagehide'));
      expect(leaves()).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('ChatHome', () => {
  it('starts a chip’s job as a new chat and opens it while it works', async () => {
    const calls: { url: string; body: unknown }[] = [];
    globalThis.fetch = vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, body: JSON.parse(String(init?.body)) });
      // The run's stream stays open: the chat opens on the headers, not at its end.
      return new Response(new ReadableStream(), {
        status: 200,
        headers: { 'x-chat-conversation': 'cccccccc-0000-4000-8000-000000000001' },
      });
    }) as unknown as typeof fetch;
    await render(<ChatHome firstName="Alex" />);
    await act(async () => undefined);
    expect(text()).toContain('Complete tasks 3 due');
    expect(due.read).toHaveBeenCalledWith(BRAND, expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/));
    await act(async () => (host.querySelector('[data-skill="tasks"]') as HTMLElement).click());
    expect(calls[0]).toMatchObject({
      url: '/api/chat/runs',
      body: {
        message:
          "/tasks Work through this week's Action Center tasks by priority and prepare what each one needs. I'll close the tasks.",
        brandId: BRAND,
      },
    });
    expect(nav.push).toHaveBeenCalledWith('/dashboard/chat/cccccccc-0000-4000-8000-000000000001');
  });

  it('starts the product tour from the welcome card, beside the page, in the side panel', async () => {
    vi.mocked(tourActions.showTourTopic).mockResolvedValueOnce({ ok: true, chatId: 'tour-1' });
    const openChat = vi.fn();
    await render(
      <ChatPanelContext.Provider value={{ setup: { enabled: true }, openChat } as never}>
        <ChatTourProvider initial={{ chatId: null, topic: null, finished: false }}>
          <ChatHome firstName="Alex" welcome="demo" />
        </ChatTourProvider>
      </ChatPanelContext.Provider>,
    );
    expect(host.querySelector('h1')?.textContent).toBe('Welcome, Alex');
    // The tour's words in the person's language are made while the card shows.
    expect(tourActions.prepareChatTour).toHaveBeenCalled();
    await act(async () => (host.querySelector('[data-topic="content"]') as HTMLElement).click());
    expect(tourActions.showTourTopic).toHaveBeenCalledWith({
      topic: 'content',
      via: 'topic',
      brandId: BRAND,
      firstRun: null,
    });
    expect(nav.push).toHaveBeenCalledWith('/dashboard/content');
    expect(openChat).toHaveBeenCalledWith('tour-1');
  });

  it('opens the page alone without the side panel, and shows no card once the tour ended', async () => {
    await render(<ChatHome firstName="Alex" welcome="demo" />);
    await act(async () =>
      (host.querySelector('[data-action="welcome.tourAll"]') as HTMLElement).click(),
    );
    expect(nav.push).toHaveBeenCalledWith('/dashboard/insights');
    expect(tourActions.showTourTopic).not.toHaveBeenCalled();

    await render(
      <ChatPanelContext.Provider value={{ setup: { enabled: true }, openChat: vi.fn() } as never}>
        <ChatTourProvider initial={{ chatId: 'tour-1', topic: 'content', finished: true }}>
          <ChatHome firstName="Alex" welcome="demo" />
        </ChatTourProvider>
      </ChatPanelContext.Provider>,
    );
    expect(host.querySelector('[data-slot="chat-welcome"]')).toBeNull();
  });

  it('shows no job when the counts can’t be read, and keeps Ask anything', async () => {
    due.answer = { ok: false };
    await render(<ChatHome firstName="Alex" />);
    await act(async () => undefined);
    expect(host.querySelector('[data-action="home.runShortcut"]')).toBeNull();
    expect(host.querySelector('[data-action="home.askAnything"]')).not.toBeNull();
    due.read.mockRejectedValueOnce(new Error('network'));
    root.unmount();
    root = createRoot(host);
    await render(<ChatHome firstName="Alex" />);
    await act(async () => undefined);
    expect(host.querySelector('[data-action="home.runShortcut"]')).toBeNull();
  });

  it('reads the counts again for another brand, never showing the first one’s', async () => {
    await render(<ChatHome firstName="Alex" />);
    await act(async () => undefined);
    expect(text()).toContain('Complete tasks 3 due');
    const other = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    due.brand = other;
    let answer: (value: unknown) => void = () => undefined;
    due.read.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    await render(<ChatHome firstName="Alex" />);
    // While the new brand's counts are read, the first brand's aren't shown.
    expect(host.querySelector('[data-action="home.runShortcut"]')).toBeNull();
    await act(async () => answer({ ok: true, dueTasks: 0, lostPages: 0, readyDrafts: 5 }));
    expect(due.read).toHaveBeenLastCalledWith(other, expect.any(String));
    expect(text()).toContain('Ready to publish 5');
  });

  it('shows an Analyst no More and no job that writes', async () => {
    due.answer = { ok: true, dueTasks: 3, lostPages: 0, readyDrafts: 2 };
    await render(<ChatHome firstName="Alex" />, 'analyst');
    await act(async () => undefined);
    expect(host.querySelector('[data-action="home.moreShortcuts"]')).toBeNull();
    expect(host.querySelector('[data-action="home.runShortcut"]')).toBeNull();
  });

  it('asks Why? from "Since you left" in a new chat', async () => {
    due.since = SINCE;
    const bodies: unknown[] = [];
    globalThis.fetch = vi.fn(async (_url: string, init?: RequestInit) => {
      bodies.push(JSON.parse(String(init?.body)));
      return new Response('', {
        status: 200,
        headers: { 'x-chat-conversation': 'cccccccc-0000-4000-8000-000000000002' },
      });
    }) as unknown as typeof fetch;
    await render(<ChatHome firstName="Alex" />);
    await act(async () => undefined);
    await act(async () => (host.querySelector('[data-action="why.open"]') as HTMLElement).click());
    expect(bodies[0]).toMatchObject({
      message: 'Why did our Google AI Overviews citations drop since Oct 19?',
    });
    expect(nav.push).toHaveBeenCalledWith('/dashboard/chat/cccccccc-0000-4000-8000-000000000002');
  });

  // As the composer: a read-only workspace, or the demo brand on an active
  // plan, starts no run (and spends no AI budget); the upgrade dialog opens.
  it('starts nothing while locked, a shortcut or Why?, and opens the upgrade dialog', async () => {
    gate.isLocked = true;
    due.since = SINCE;
    const fetchMock = vi.fn<(url: string) => Promise<Response>>(
      async () => new Response('', { status: 200 }),
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    await render(<ChatHome firstName="Alex" />);
    await act(async () => undefined);
    await act(async () => (host.querySelector('[data-skill="tasks"]') as HTMLElement).click());
    await act(async () => (host.querySelector('[data-action="why.open"]') as HTMLElement).click());
    // Home still reads What's new; it starts no run.
    expect(fetchMock.mock.calls.map(([url]) => url)).not.toContain('/api/chat/runs');
    expect(gate.openUpgrade).toHaveBeenCalledTimes(2);
    expect(nav.push).not.toHaveBeenCalled();
  });
});

describe("a teammate's shared chat", () => {
  it('never needs the person on Home: its author answers it', async () => {
    list.chats = [
      chat('t', { mine: false, shared: true, ownerInitials: 'SL', state: 'needsYou' }),
      chat('u', { mine: false, shared: true, ownerInitials: 'SL', state: 'running' }),
    ];
    await render(<ChatHome firstName="Alex" />);
    expect(host.querySelector('[data-action="home.openInbox"]')).toBeNull();
    expect(text()).toContain('All caught up.');
  });
});

describe('ChatInboxView', () => {
  it('lists needs you, running and unread results, each with its button', async () => {
    const now = at('12:00:00');
    await render(
      <ChatInboxView
        status="ready"
        now={now}
        onRetry={() => undefined}
        items={[
          chat('a', {
            state: 'needsYou',
            progress: { done: 3, total: 6 },
            lastMessageAt: '2026-10-30T11:50:00',
          }),
          chat('b', {
            state: 'running',
            step: 'Comparing cited pages',
            progress: { done: 1, total: 5 },
          }),
          chat('c', { state: 'done', unread: true, finishedAt: '2026-10-30T08:02:00' }),
        ]}
      />,
    );
    expect(text()).toContain('1 needs you. Results from your agents land here.');
    expect(text()).toContain('Waiting for your OK · step 4 of 6');
    expect(text()).toContain('10 min ago');
    const buttons = [...host.querySelectorAll('[data-action^="inbox."]')]
      .map((el) => (el as HTMLElement).dataset.action)
      .filter((name) => name !== 'inbox.openItem');
    expect(buttons).toEqual(['inbox.review', 'inbox.watch', 'inbox.openReport']);
    await act(async () =>
      (host.querySelector('[data-action="inbox.openItem"]') as HTMLElement).click(),
    );
    expect(nav.push).toHaveBeenCalledWith('/dashboard/chat/a');
  });

  it('says one line when nothing is there', async () => {
    await render(<ChatInboxView status="ready" now={null} onRetry={() => undefined} items={[]} />);
    expect(text()).toBe('InboxNothing needs you. Results from your agents land here.');
  });
});

describe('the focus pill (CHAT-24 §3 item 3)', () => {
  it('says what Chat focuses on under the greeting, and Edit opens the picker', async () => {
    const onEdit = vi.fn();
    await render(view({ focus: { areas: ['pd', 'bd'], onEdit } }));
    const pill = host.querySelector('[data-slot="focus-pill"]')!;
    expect(pill.textContent).toBe('Focused on Product and Markets and sourcesEdit');
    await act(async () => (pill.querySelector('button') as HTMLButtonElement).click());
    expect(onEdit).toHaveBeenCalledOnce();
  });

  it('names the first two of three or more, and the rest as a count', async () => {
    await render(view({ focus: { areas: ['lead', 'comp', 'brand'], onEdit: () => undefined } }));
    const pill = host.querySelector('[data-slot="focus-pill"]')!;
    expect(pill.textContent).toBe('Focused on Big picture, Competitors +1Edit');
    expect(pill.getAttribute('title')).toBe('Big picture, Competitors, Brand');
  });

  it('says the Default view without a focus, and shows no pill outside Chat Home', async () => {
    await render(view({ focus: { areas: [], onEdit: () => undefined } }));
    expect(host.querySelector('[data-slot="focus-pill"]')?.textContent).toBe('Default viewEdit');
    await render(view());
    expect(host.querySelector('[data-slot="focus-pill"]')).toBeNull();
  });
});

describe('the Default view (00485)', () => {
  const busy = {
    since: SINCE,
    whatsNew: {
      line: { feature: 'Agent Center', homeLine: 'Agent Center runs your routine work.' },
      unread: true,
    },
    onShowMe: () => undefined,
    words: {
      fill: { rival: 'Kestrel CRM', topic: 'Integrations', market: null },
      rivalMove: { name: 'Kestrel CRM', points: 4, now: 22, before: 18 },
    },
  };

  it('shows only the greeting, one line and the pill, larger and lower on the page', async () => {
    await render(view({ ...busy, focus: { areas: [], onEdit: () => undefined } }));
    const h1 = host.querySelector('h1')!;
    expect(h1.textContent).toBe('Good afternoon, Alex');
    expect(h1.className).toContain('text-[34px]');
    expect(h1.parentElement?.className).toContain('mt-[20vh]');
    // Its line says how a rival moved, as Competitors' does.
    expect(host.querySelector('h1 + p')?.textContent).toBe(
      'Kestrel CRM is named in 22% of AI answers this week, up from 18%.',
    );
    for (const hidden of ['Since you left', 'For you now', 'Agent Center runs', 'New for you']) {
      expect(host.textContent).not.toContain(hidden);
    }
  });

  it('keeps every block where Home has a focus, or no focus at all', async () => {
    await render(view({ ...busy, focus: { areas: ['lead'], onEdit: () => undefined } }));
    expect(host.textContent).toContain('Since you left');
    expect(host.textContent).toContain('For you now');
    expect(host.querySelector('h1')!.className).toContain('text-2xl');
    await render(view(busy));
    expect(host.textContent).toContain('Agent Center runs your routine work.');
  });
});

describe('Home by focus (CHAT-24 §4)', () => {
  const words = (rivalMove: RivalMove | null = null) => ({
    fill: { rival: 'Kestrel CRM', topic: 'Integrations', market: null },
    rivalMove,
  });
  const focus = (...areas: FocusArea[]) => ({ areas, onEdit: () => undefined });
  const chips = () => [...host.querySelectorAll<HTMLElement>('[data-action="home.runShortcut"]')];

  it('takes the picked areas’ shortcuts in turn, five at most beside Ask anything', async () => {
    await render(view({ focus: focus('comp', 'brand'), words: words() }));
    expect(chips().map((chip) => chip.textContent)).toEqual([
      'Competitor moves',
      'Fact check',
      'Prompts we lost',
      'How AI describes us',
      'Cited for rivals, not us',
    ]);
    expect(host.querySelector('[data-action="home.moreShortcuts"]')).not.toBeNull();
  });

  it('keeps the jobs’ counts and rules, and asks in each shortcut’s words', async () => {
    const onAsk = vi.fn();
    analytics.track.mockClear();
    await render(view({ focus: focus('seo'), words: words(), dueTasks: 4, lostPages: 0, onAsk }));
    expect(chips().map((chip) => [chip.dataset.skill, chip.textContent])).toEqual([
      ['tasks', 'Complete tasks 4 due'],
      ['audit-fix', 'Site audit fixes'],
      ['report', 'Weekly report'],
    ]);
    await act(async () => chips()[2].click());
    expect(onAsk).toHaveBeenCalledWith(
      "/report Write this week's report on our AI visibility.",
      undefined,
    );
    expect(analytics.track).toHaveBeenCalledWith('chat_focus_shortcut_clicked', {
      area: 'seo',
      skill: 'report',
    });
    // A role that only reads: no job that changes things.
    await render(view({ focus: focus('seo'), words: words(), dueTasks: 4, canChange: false }));
    expect(chips().map((chip) => chip.dataset.skill)).toEqual(['audit-fix', 'report']);
    // With a Weekly report job this coming week, the shortcut carries its day.
    await render(view({ focus: focus('seo'), words: words(), nextReport: '2026-11-02T12:00:00Z' }));
    expect(chips().map((chip) => chip.textContent)).toContain('Weekly report Mon');
  });

  it("sends a shortcut's id with a chip that runs its playbook (W2-09), and asks with a skill's /name", async () => {
    const onAsk = vi.fn();
    await render(view({ focus: focus('comp', 'pd'), words: words(), onAsk }));
    const chip = (label: string) => chips().find((c) => c.textContent === label)!;
    await act(async () => chip('Competitor moves').click());
    await act(async () => chip('Cited for rivals, not us').click());
    await act(async () => chip('Buyer questions').click());
    expect(onAsk.mock.calls).toEqual([
      ['Which competitors moved in AI answers this week, and on which prompts?', 'analyze'],
      ['Which sources do AI engines cite for our competitors but not for us?', 'opportunities'],
      [
        '/questions Group the questions buyers ask AI in our category by topic, with demand and who AI recommends.',
        undefined,
      ],
    ]);
  });

  it('starts with four questions in the workspace’s words, a new chat each', async () => {
    const onAsk = vi.fn();
    analytics.track.mockClear();
    await render(view({ focus: focus('pd', 'bd'), words: words(), onAsk }));
    const questions = [...host.querySelectorAll<HTMLElement>('[data-action="dept.starter"]')];
    expect(questions.map((q) => q.textContent)).toEqual([
      '›What do buyers ask AI about Integrations?',
      '›Where does AI send buyers to our rivals?',
      '›Which features does AI name for Kestrel CRM but not for us?',
      '›Which directories and review sites does AI trust in our category?',
    ]);
    expect(text()).toContain('Start with a question');
    await act(async () => questions[1].click());
    expect(onAsk).toHaveBeenCalledWith('Where does AI send buyers to our rivals?');
    expect(analytics.track).toHaveBeenCalledWith('chat_starter_clicked', { area: 'bd', index: 1 });
  });

  it('waits for the words before the questions, and shows none without a focus', async () => {
    await render(view({ focus: focus('pd'), words: null }));
    expect(host.querySelector('[data-action="dept.starter"]')).toBeNull();
    await render(view({ focus: focus(), words: words() }));
    expect(host.querySelector('[data-action="dept.starter"]')).toBeNull();
    expect(text()).not.toContain('Start with a question');
  });

  it('offers new skills for the picked areas, each starting a chat with it', async () => {
    const onAsk = vi.fn();
    await render(view({ focus: focus('comp', 'brand'), words: null, onAsk }));
    const news = [...host.querySelectorAll<HTMLElement>('[data-action="dept.openNew"]')];
    expect(news.map((item) => item.textContent)).toEqual([
      'Skill/rivalsA one-page brief on one competitor across all AI platforms.',
      'Skill/wrongclaimFinds AI answers with wrong facts about you and drafts the fixes.',
    ]);
    await act(async () => news[0].click());
    expect(onAsk).toHaveBeenCalledWith('/rivals');
    await render(view({ focus: focus('lead', 'growth'), words: words() }));
    expect(text()).not.toContain('New for you');
  });

  it('says a competitor’s rise under the greeting, after what needs the person', async () => {
    await render(
      view({
        focus: focus('pd', 'comp'),
        words: words({ name: 'Kestrel CRM', points: 4, now: 22, before: 18 }),
      }),
    );
    expect(host.querySelector('h1 + p')?.textContent).toBe(
      'Kestrel CRM is named in 22% of AI answers this week, up from 18%.',
    );
    // The rival opens its numbers on Competitors (CH-06).
    const rival = host.querySelector<HTMLAnchorElement>('[data-action="home.openRival"]')!;
    expect(rival.textContent).toBe('Kestrel CRM');
    expect(rival.getAttribute('href')).toBe('/dashboard/competitors');
    await render(
      view({
        focus: focus('comp'),
        words: words({ name: 'Kestrel CRM', points: 4, now: 22, before: 18 }),
        inbox: 1,
        needsYou: 1,
      }),
    );
    expect(host.querySelector('h1 + p')?.textContent).toContain('1 thing needs you');
    await render(
      view({
        focus: focus('comp'),
        words: words({ name: 'Kestrel CRM', points: 2, now: 20, before: 18 }),
      }),
    );
    expect(host.querySelector('h1 + p')?.textContent).toBe('All caught up.');
  });
});

const { HomeDraftProvider, useHomeChat, useHomeDraft } = await import('./home-draft');

describe('What’s new on Home (CHAT-11 §B, item 19)', () => {
  const line = { feature: 'Agent Center', homeLine: 'Agent Center runs your routine work.' };

  it('shows the New line under the shortcuts, and the chip with a dot while something is unread', async () => {
    const onShowMe = vi.fn();
    const onAsk = vi.fn();
    await render(view({ whatsNew: { line, unread: true }, onShowMe, onAsk }));
    const row = host.querySelector('[data-slot="whats-new-line"]')!;
    expect(row.textContent).toBe('NewAgent Center runs your routine work.Show me');
    await act(async () =>
      row.querySelector<HTMLElement>('[data-action="whatsNew.showMe"]')!.click(),
    );
    expect(onShowMe).toHaveBeenCalledWith('Agent Center');
    const chip = host.querySelector<HTMLElement>('[data-action="home.whatsNew"]')!;
    expect(chip.textContent).toBe('What’s newYou have updates you haven’t read');
    // Right after Ask anything (CHAT-08 v2).
    expect(chip.previousElementSibling?.getAttribute('data-action')).toBe('home.askAnything');
    await act(async () => chip.click());
    expect(onAsk).toHaveBeenCalledWith('What’s new in Ansvisor and how can it help me?');
  });

  it('shows the chip without a dot and no line once all is read, and neither before it is read', async () => {
    await render(view({ whatsNew: { line: null, unread: false }, onShowMe: vi.fn() }));
    expect(host.querySelector('[data-slot="whats-new-line"]')).toBeNull();
    expect(host.querySelector('[data-action="home.whatsNew"]')?.textContent).toBe('What’s new');
    await render(view());
    expect(host.querySelector('[data-action="home.whatsNew"]')).toBeNull();
  });

  it('keeps six chips with What’s new: four jobs at most beside it and Ask anything', async () => {
    await render(
      view({
        whatsNew: { line: null, unread: false },
        focus: { areas: ['lead', 'seo', 'content', 'brand'] as FocusArea[], onEdit: vi.fn() },
      }),
    );
    expect(host.querySelectorAll('[data-action="home.runShortcut"]').length).toBeLessThanOrEqual(4);
  });
});

describe('What’s new in ChatHome', () => {
  function Box() {
    const draft = useHomeDraft();
    return <output data-slot="box">{draft?.text ?? ''}</output>;
  }

  it('reads the newest unread update of the last 14 days, and Show me fills the box unsent', async () => {
    const urls: string[] = [];
    globalThis.fetch = vi.fn(async (url: string) => {
      urls.push(url);
      return new Response(
        JSON.stringify(
          url.startsWith('/api/chat/whats-new')
            ? {
                ok: true,
                hasUnread: true,
                entries: [
                  { feature: 'Agent Center', homeLine: 'Agent Center runs your routine work.' },
                ],
              }
            : { ok: false },
        ),
      );
    }) as unknown as typeof fetch;
    await render(
      <HomeDraftProvider>
        <ChatHome firstName="Alex" />
        <Box />
      </HomeDraftProvider>,
    );
    await act(async () => undefined);
    expect(urls).toContain('/api/chat/whats-new?unread=true&limit=1&days=14');
    expect(analytics.track).toHaveBeenCalledWith('chat_whats_new_line_shown', {
      feature: 'Agent Center',
    });
    await act(async () =>
      host.querySelector<HTMLElement>('[data-action="whatsNew.showMe"]')!.click(),
    );
    expect(host.querySelector('[data-slot="box"]')?.textContent).toBe(
      'What’s new: how can Agent Center help me?',
    );
    expect(urls.some((url) => url === '/api/chat/runs')).toBe(false);
  });
});

/** A chat started from Home is its own page at once (owner, 2026-11-09). */
describe('a chat started from ChatHome', () => {
  const sent: { message: string; shortcutId?: string }[] = [];
  /** Home's chat below, as the thread view registers it. */
  function Chat({ register = true }: { register?: boolean }) {
    const home = useHomeChat();
    useEffect(() => {
      if (!register) return;
      home?.registerSend((message, shortcutId) => {
        sent.push({ message, ...(shortcutId ? { shortcutId } : {}) });
        home.setStarted(true);
      });
    }, [register, home]);
    return <output data-slot="started">{String(home?.started)}</output>;
  }

  beforeEach(() => {
    sent.length = 0;
    globalThis.fetch = vi.fn(async (url: string) =>
      Response.json(
        url.startsWith('/api/chat/whats-new')
          ? { ok: true, hasUnread: true, entries: [{ feature: 'Agent Center', homeLine: 'x' }] }
          : { ok: false },
      ),
    ) as unknown as typeof fetch;
  });

  it('sends a pick into the chat below at once, and gives way to it', async () => {
    await render(
      <HomeDraftProvider>
        <ChatHome firstName="Alex" />
        <Chat />
      </HomeDraftProvider>,
    );
    await act(async () => undefined);
    await act(async () =>
      host.querySelector<HTMLElement>('[data-action="home.whatsNew"]')!.click(),
    );
    expect(sent).toEqual([{ message: 'What’s new in Ansvisor and how can it help me?' }]);
    // No run is started from the page, and no page is waited for.
    const urls = vi.mocked(globalThis.fetch).mock.calls.map(([url]) => String(url));
    expect(urls).not.toContain('/api/chat/runs');
    expect(nav.push).not.toHaveBeenCalled();
    expect(host.querySelector('h1')).toBeNull();
    expect(host.querySelector('[data-slot="started"]')?.textContent).toBe('true');
  });

  it('starts the chat itself, as before, while nothing below took it', async () => {
    await render(
      <HomeDraftProvider>
        <ChatHome firstName="Alex" />
        <Chat register={false} />
      </HomeDraftProvider>,
    );
    await act(async () => undefined);
    await act(async () =>
      host.querySelector<HTMLElement>('[data-action="home.whatsNew"]')!.click(),
    );
    const urls = vi.mocked(globalThis.fetch).mock.calls.map(([url]) => String(url));
    expect(urls).toContain('/api/chat/runs');
    expect(host.querySelector('h1')).not.toBeNull();
  });

  it("goes on in the person's What's new chat when they have one, never a new one", async () => {
    const bodies: unknown[] = [];
    globalThis.fetch = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.startsWith('/api/chat/whats-new')) {
        return Response.json({ ok: true, hasUnread: false, entries: [] });
      }
      if (url.startsWith('/api/chat/conversations/ask-again?')) {
        return Response.json({ ok: true, id: 'chat-wn' });
      }
      if (url === '/api/chat/runs') {
        bodies.push(JSON.parse(String(init?.body)));
        return new Response('', { headers: { 'x-chat-conversation': 'chat-wn' } });
      }
      return Response.json({ ok: false });
    }) as unknown as typeof fetch;
    await render(
      <HomeDraftProvider>
        <ChatHome firstName="Alex" />
        <Chat />
      </HomeDraftProvider>,
    );
    await act(async () => undefined);
    await act(async () =>
      host.querySelector<HTMLElement>('[data-action="home.whatsNew"]')!.click(),
    );
    await act(async () => undefined);
    expect(sent).toEqual([]);
    expect(bodies).toEqual([
      expect.objectContaining({
        message: 'What’s new in Ansvisor and how can it help me?',
        conversationId: 'chat-wn',
      }),
    ]);
    expect(nav.push).toHaveBeenCalledWith('/dashboard/chat/chat-wn');
  });
});

describe('Agents for you (AGENTS plan §8, #11)', () => {
  const AGENTS = [
    { id: 'alternatives-comparison-pages', fit: 'siteType' as const },
    { id: 'ceo-brief', fit: 'role' as const },
    { id: 'visibility-watch', fit: null },
  ];
  const section = () => host.querySelector<HTMLElement>('[data-slot="agents-for-you"]');
  const cards = () => [...host.querySelectorAll<HTMLElement>('[data-slot="agent-for-you"]')];

  it('lists the agents with what each does and why it fits, each linked to its card in Ready to use', async () => {
    const hide = vi.fn();
    await render(view({ agentsForYou: { agents: AGENTS, canTurnOn: true }, onHideAgents: hide }));
    expect(section()?.textContent).toContain('Agents for you');
    expect(section()?.textContent).toContain('Nothing turns on until you do.');
    expect(cards().map((c) => c.dataset.preset)).toEqual([
      'alternatives-comparison-pages',
      'ceo-brief',
      'visibility-watch',
    ]);
    expect(
      [...host.querySelectorAll('a[data-action="agentsForYou.open"]')].map((a) =>
        a.getAttribute('href'),
      ),
    ).toEqual([
      '/dashboard/agents?tab=ready#preset-alternatives-comparison-pages',
      '/dashboard/agents?tab=ready#preset-ceo-brief',
      '/dashboard/agents?tab=ready#preset-visibility-watch',
    ]);
    expect(cards()[1].textContent).toContain('CEO Brief');
    expect(
      cards().map((c) => c.querySelector('[data-slot="agent-for-you-fit"]')?.textContent),
    ).toEqual(['For your site type', 'For your role', 'For every brand']);
    expect(section()?.textContent).not.toContain('Ask your Admin');
    expect(cards()[0].querySelector('a')?.getAttribute('aria-label')).toBe(
      'Alternatives & Comparison Pages: see it in Agents',
    );
  });

  it('gives Analysts and Agency partners the cards with Ask your Admin, and no link to turn one on', async () => {
    await render(
      view({ agentsForYou: { agents: AGENTS, canTurnOn: false }, onHideAgents: vi.fn() }),
      'analyst',
    );
    expect(host.querySelectorAll('[data-action="agentsForYou.open"]')).toHaveLength(0);
    expect(section()?.textContent).toContain('An Admin or Manager turns them on.');
    expect(cards().every((c) => c.textContent?.includes('Ask your Admin'))).toBe(true);
  });

  it('hides with its ×, and shows nothing with no agents or before it is read', async () => {
    const hide = vi.fn();
    await render(view({ agentsForYou: { agents: AGENTS, canTurnOn: true }, onHideAgents: hide }));
    await act(async () =>
      host.querySelector<HTMLElement>('[data-action="agentsForYou.hide"]')!.click(),
    );
    expect(hide).toHaveBeenCalledTimes(1);
    expect(analytics.track).toHaveBeenCalledWith('chat_agents_for_you_hidden', { count: 3 });
    await render(view({ agentsForYou: { agents: [], canTurnOn: true }, onHideAgents: hide }));
    expect(section()).toBeNull();
    await render(view({ agentsForYou: null, onHideAgents: hide }));
    expect(section()).toBeNull();
  });

  it('reads them for the open brand on Home, and Hide hides them at once and keeps it', async () => {
    globalThis.fetch = vi.fn(
      async () => new Response(JSON.stringify({ ok: false })),
    ) as unknown as typeof fetch;
    forYou.read.mockResolvedValue({ ok: true, agents: AGENTS, canTurnOn: true });
    await render(<ChatHome firstName="Alex" />);
    await act(async () => undefined);
    expect(forYou.read).toHaveBeenCalledWith(BRAND);
    expect(cards()).toHaveLength(3);
    await act(async () =>
      host.querySelector<HTMLElement>('[data-action="agentsForYou.hide"]')!.click(),
    );
    expect(section()).toBeNull();
    expect(forYou.dismiss).toHaveBeenCalledTimes(1);
  });

  it('shows nothing on Home when the read has no agents or fails', async () => {
    globalThis.fetch = vi.fn(
      async () => new Response(JSON.stringify({ ok: false })),
    ) as unknown as typeof fetch;
    await render(<ChatHome firstName="Alex" />);
    await act(async () => undefined);
    expect(section()).toBeNull();
    forYou.read.mockResolvedValue({ ok: false });
    due.brand = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    await render(<ChatHome firstName="Alex" />);
    await act(async () => undefined);
    expect(section()).toBeNull();
  });

  it('shows on the Default view under the greeting when given, as on a focused Home', async () => {
    const shown = { agentsForYou: { agents: AGENTS, canTurnOn: true }, onHideAgents: vi.fn() };
    await render(view({ ...shown, focus: { areas: [], onEdit: () => undefined } }));
    expect(cards()).toHaveLength(3);
    // The Default view's other blocks stay off; the greeting moves up a little to make room.
    expect(host.textContent).not.toContain('For you now');
    expect(host.querySelector('h1')!.parentElement?.className).toContain('mt-[12vh]');
    await render(view({ ...shown, focus: { areas: ['lead'], onEdit: () => undefined } }));
    expect(cards()).toHaveLength(3);
    await render(
      view({
        agentsForYou: null,
        onHideAgents: vi.fn(),
        focus: { areas: [], onEdit: () => undefined },
      }),
    );
    expect(section()).toBeNull();
  });

  it('reads and shows them on the Default view for a new member (owner, 2026-11-06)', async () => {
    globalThis.fetch = vi.fn(
      async () => new Response(JSON.stringify({ ok: false })),
    ) as unknown as typeof fetch;
    forYou.read.mockResolvedValue({ ok: true, agents: AGENTS, canTurnOn: true });
    homeFocus.areas = [];
    await render(<ChatHome firstName="Alex" newMember />);
    await act(async () => undefined);
    expect(forYou.read).toHaveBeenCalledWith(BRAND);
    expect(cards()).toHaveLength(3);
    await act(async () =>
      host.querySelector<HTMLElement>('[data-action="agentsForYou.hide"]')!.click(),
    );
    expect(section()).toBeNull();
    expect(forYou.dismiss).toHaveBeenCalledTimes(1);
  });

  it('waits while the welcome card shows, and follows once it is gone (owner, 2026-11-06)', async () => {
    globalThis.fetch = vi.fn(
      async () => new Response(JSON.stringify({ ok: false })),
    ) as unknown as typeof fetch;
    forYou.read.mockResolvedValue({ ok: true, agents: AGENTS, canTurnOn: true });
    homeFocus.areas = [];
    await render(<ChatHome firstName="Alex" welcome="demo" newMember />);
    await act(async () => undefined);
    // One card at a time: the tour first.
    expect(host.querySelector('[data-slot="chat-welcome"]')).not.toBeNull();
    expect(forYou.read).not.toHaveBeenCalled();
    expect(section()).toBeNull();

    await act(async () =>
      host.querySelector<HTMLElement>('[data-action="welcome.notNow"]')!.click(),
    );
    await act(async () => undefined);
    expect(host.querySelector('[data-slot="chat-welcome"]')).toBeNull();
    expect(forYou.read).toHaveBeenCalledWith(BRAND);
    expect(cards()).toHaveLength(3);
  });

  it('is not read on anyone else’s Default view (00485), and is where Home has a focus', async () => {
    globalThis.fetch = vi.fn(
      async () => new Response(JSON.stringify({ ok: false })),
    ) as unknown as typeof fetch;
    forYou.read.mockResolvedValue({ ok: true, agents: AGENTS, canTurnOn: true });
    homeFocus.areas = [];
    await render(<ChatHome firstName="Alex" />);
    await act(async () => undefined);
    expect(forYou.read).not.toHaveBeenCalled();
    expect(section()).toBeNull();
    homeFocus.areas = ['lead'];
    await render(<ChatHome firstName="Alex" />);
    await act(async () => undefined);
    expect(forYou.read).toHaveBeenCalledWith(BRAND);
    expect(cards()).toHaveLength(3);
  });
});
