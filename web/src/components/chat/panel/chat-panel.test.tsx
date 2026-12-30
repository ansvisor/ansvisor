import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../messages/en.json';
import type { ChatThread } from '@/lib/chat/thread';
import { PANEL_LAST_CHAT_KEY } from '@/lib/chat/panel';
import type { ChatPageContext } from '@/lib/chat/page-context';
import type { ChatReference } from '@/lib/chat/references';
import type { ChatPanelSetup, PanelDraft } from './chat-panel-context';
import type { ChatTourSetup } from '../tour/chat-tour';

/**
 * Chat's side panel on every app page (CHAT-01 items 13–26): Ask Chat at
 * the top right and Ctrl J, the sizes and the page's padding, Close back
 * to Ask Chat, the greeting, History, and the last chat reopened; the
 * page's context as chips, its suggestions and Ask about this (W1-08).
 */

const route = vi.hoisted(() => ({ pathname: '/dashboard/mentions', push: vi.fn() }));
vi.mock('@/i18n/navigation', () => ({
  usePathname: () => route.pathname,
  useRouter: () => ({ push: route.push, refresh: vi.fn() }),
  Link: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
// The product tour's server actions (00486): their own tests.
vi.mock('@/lib/actions/chat-tour', () => ({
  showTourTopic: vi.fn(async () => ({ ok: false })),
  endChatTour: vi.fn(async () => ({ ok: false })),
  prepareChatTour: vi.fn(async () => undefined),
}));
const prefs = vi.hoisted(() => ({ saveChatPanelSize: vi.fn(async () => ({ ok: true })) }));
vi.mock('@/lib/actions/chat-prefs', () => prefs);
const toast = vi.hoisted(() => Object.assign(vi.fn(), { error: vi.fn() }));
vi.mock('sonner', () => ({ toast }));
// The chat itself is ChatThreadView's (its own tests): here, what the panel hands it.
vi.mock('@/stores/use-brand-store', () => ({
  useBrandStore: (pick: (s: unknown) => unknown) =>
    pick({ brands: [{ id: 'brand-1', name: 'Acme Coffee' }], activeBrandId: 'brand-1' }),
}));
/** The page's view as the panel hands the chat a way to read it, as a message goes. */
const handed = vi.hoisted(() => ({
  pageView: undefined as ((route?: string) => unknown) | undefined,
  /** What the empty chat sent at once (Ask Ansvisor's questions). */
  sent: [] as string[],
}));
vi.mock('../chat-thread-view', () => ({
  ChatThreadView: ({
    thread,
    variant,
    empty,
    onConversation,
    chips,
    onRemoveChip,
    onBoxSent,
    pageReferences,
    pageRoute,
    pageView,
    draft,
    pageOpen,
    afterLast,
    afterTurn,
    markedTurn,
  }: {
    thread: ChatThread | null;
    variant: string;
    empty?:
      | ReactNode
      | ((actions: { send: (message: string) => void; disabled: boolean }) => ReactNode);
    onConversation?: (id: string) => void;
    chips?: { key: string; label: string; value?: string }[];
    onRemoveChip?: (key: string) => void;
    onBoxSent?: () => void;
    pageReferences?: ChatReference[];
    pageRoute?: string;
    pageView?: (route?: string) => unknown;
    draft?: PanelDraft | null;
    pageOpen?: string;
    afterLast?: (actions: { send: (message: string) => void; disabled: boolean }) => ReactNode;
    afterTurn?: number;
    markedTurn?: number | null;
  }) => {
    handed.pageView = pageView;
    return (
      <div
        data-testid="thread"
        data-after-turn={afterTurn ?? ''}
        data-marked-turn={markedTurn ?? ''}
        data-variant={variant}
        data-route={pageRoute}
        data-page-open={pageOpen ?? 'ask'}
      >
        {(thread?.messages.length ?? 0) === 0 &&
          (typeof empty === 'function'
            ? empty({ send: (message) => void handed.sent.push(message), disabled: false })
            : empty)}
        <ul data-testid="chips">
          {chips?.map((chip) => (
            <li key={chip.key}>
              {chip.label}
              <button type="button" data-chip={chip.key} onClick={() => onRemoveChip?.(chip.key)}>
                ×
              </button>
            </li>
          ))}
        </ul>
        <p data-testid="refs">{pageReferences?.map((r) => r.label).join('|')}</p>
        <p data-testid="draft">
          {draft ? `${draft.text ?? ''}${draft.reference ? `@${draft.reference.label}` : ''}` : ''}
        </p>
        {thread?.messages.map((m, i) => (
          <p key={i}>{m.text}</p>
        ))}
        {afterLast?.({ send: () => undefined, disabled: false })}
        <textarea data-action="composer.input" />
        <button
          type="button"
          data-testid="send"
          onClick={() => {
            onConversation?.('chat-new');
            onBoxSent?.();
          }}
        >
          send
        </button>
      </div>
    );
  },
}));

// An in-memory localStorage: the test environment has none.
const store = new Map<string, string>();
Object.defineProperty(window, 'localStorage', {
  configurable: true,
  value: {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
    clear: () => store.clear(),
  },
});

const { ChatPanelPage, ChatPanelProvider } = await import('./chat-panel-provider');
const { ChatSidePanel } = await import('./chat-side-panel');
const { AskChatButton } = await import('./ask-chat-button');
const { AskAboutThis } = await import('./ask-about-this');
const { useChatPageContext, useChatPanel } = await import('./chat-panel-context');

const CHART: ChatReference = { type: 'chart', id: 'mentions-trend', label: 'Mentions over time' };
/** What the page on screen tells the panel; none by default. */
let pageContext: ChatPageContext | null = null;
function Page() {
  useChatPageContext(pageContext);
  const panelState = useChatPanel();
  return (
    <>
      <AskAboutThis reference={CHART} />
      {/* See why on a sharp change (_change-alerts.tsx). */}
      <button
        type="button"
        data-testid="see-why"
        onClick={() => {
          panelState?.fill('Why did it fall?', {
            reference: { type: 'change', id: 'a1', label: 'Gemini 12.1, down from 34.5' },
            chips: [
              { key: 'dates', label: 'Dec 24 – 26', value: '2026-12-24/2026-12-26' },
              { key: 'filter:platform', label: 'Gemini', value: 'gemini-web' },
            ],
          });
          if (!panelState?.open) panelState?.toggle();
        }}
      />
      {/* Ask Ansvisor in the account menu (user-profile-nav-item.tsx). */}
      <button type="button" data-testid="ask-ansvisor" onClick={() => panelState?.openHelp()}>
        Ask Ansvisor
      </button>
    </>
  );
}

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const CHAT = '33333333-3333-4333-8333-333333333333';

const setup = (over: Partial<ChatPanelSetup> = {}): ChatPanelSetup => ({
  enabled: true,
  size: 'compact',
  firstName: 'Sam',
  defaultMode: 'auto',
  fullAutoOpen: false,
  fullAutoOffByAdmin: false,
  onOwnKey: false,
  keyFailure: null,
  usageNoticeSeen: null,
  skills: [],
  ...over,
});

const chatRow = (id: string, title: string | null) => ({
  id,
  title,
  brand: 'Acme',
  pinned: false,
  archived: false,
  shared: false,
  mine: true,
  ownerInitials: null,
  lastMessageAt: '2026-10-30T09:00:00.000Z',
  unread: false,
  state: 'idle',
  step: null,
  progress: null,
});

let calls: string[];
/** The chat's messages when a test sets them (the product tour's). */
let chatMessages: object[] | null = null;
const line = (role: 'user' | 'assistant', text: string, tour?: string) => ({
  role,
  text,
  generatedAt: null,
  dataAsOf: null,
  timezone: null,
  run: null,
  ...(tour ? { tour } : {}),
});
/** A tour chat: Visibility, then Topics and prompts. */
const TOUR_MESSAGES = [
  line('user', 'Show me Visibility', 'visibility'),
  line('assistant', 'I’ve opened Visibility.'),
  line('user', 'Next: Topics and prompts', 'prompts'),
  line('assistant', 'This is Prompts.'),
];
/** The page's newest panel chat, as /api/chat/conversations/panel answers it. */
let pageChat: string | null = null;
const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
  calls.push(init?.method ? `${init.method} ${url}` : url);
  if (url.startsWith('/api/chat/conversations/panel?')) {
    return Response.json({ ok: true, id: pageChat });
  }
  if (init?.method === 'PATCH') {
    const patch = JSON.parse(String(init.body)) as Record<string, unknown>;
    return Response.json({ ok: true, chat: { ...chatRow(CHAT, 'Citations drop'), ...patch } });
  }
  if (url.startsWith('/api/chat/conversations?')) {
    return Response.json({
      ok: true,
      chats: [chatRow(CHAT, 'Citations drop'), chatRow('c2', null)],
    });
  }
  if (url === `/api/chat/conversations/${CHAT}`) {
    return Response.json({
      ok: true,
      chat: chatRow(CHAT, 'Citations drop'),
      messages: chatMessages ?? [
        {
          role: 'user',
          text: 'Why did citations drop?',
          generatedAt: null,
          dataAsOf: null,
          timezone: null,
          run: null,
        },
      ],
    });
  }
  return Response.json({ ok: false }, { status: 404 });
});

let container: HTMLDivElement;
let root: Root;

async function render(over: Partial<ChatPanelSetup> = {}, tour?: ChatTourSetup) {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <ChatPanelProvider setup={setup(over)} tour={tour}>
          <ChatPanelPage className="page">
            <header>
              <h1>Mentions</h1>
              <AskChatButton />
            </header>
            <input aria-label="Search prompts" />
            <Page />
          </ChatPanelPage>
          <ChatSidePanel />
        </ChatPanelProvider>
      </NextIntlClientProvider>,
    );
  });
  await settle();
}
async function settle() {
  await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
}
const ask = () => container.querySelector<HTMLButtonElement>('[data-action="panel.open"]');
const panel = () => container.querySelector<HTMLElement>('#chat-side-panel');
const shown = () => !!panel() && !panel()!.className.split(' ').includes('hidden');
const push = () =>
  container.querySelector<HTMLElement>('.page')!.style.getPropertyValue('--chat-panel-push');
async function click(el: Element | null) {
  await act(async () => {
    (el as HTMLElement).click();
  });
  await settle();
}
async function pressCtrlJ(target: Element = document.body) {
  const event = new KeyboardEvent('keydown', {
    key: 'j',
    ctrlKey: true,
    bubbles: true,
    cancelable: true,
  });
  await act(async () => {
    target.dispatchEvent(event);
  });
  await settle();
  return event;
}

beforeEach(() => {
  route.pathname = '/dashboard/mentions';
  route.push.mockClear();
  pageContext = null;
  handed.sent = [];
  chatMessages = null;
  pageChat = null;
  calls = [];
  fetchMock.mockClear();
  prefs.saveChatPanelSize.mockClear();
  toast.mockClear();
  vi.stubGlobal('fetch', fetchMock);
  localStorage.clear();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe('Ask Chat and Ctrl J', () => {
  it('opens and closes the panel from the header, filled while open', async () => {
    await render();
    expect(ask()!.textContent).toBe('Ask AnsvisorCtrl J');
    expect(ask()!.getAttribute('aria-pressed')).toBe('false');
    expect(panel()).toBeNull();

    await click(ask());
    expect(shown()).toBe(true);
    expect(ask()!.getAttribute('aria-pressed')).toBe('true');
    expect(container.querySelector('[data-testid="thread"]')!.getAttribute('data-variant')).toBe(
      'panel',
    );
    expect(document.activeElement).toBe(container.querySelector('[data-action="composer.input"]'));

    await click(container.querySelector('[data-action="panel.close"]'));
    expect(shown()).toBe(false);
    // The page is the same one, and focus is back on Ask Chat.
    expect(document.activeElement).toBe(ask());
  });

  it('is the shining main button on Action Center › Today only, while the panel is closed', async () => {
    route.pathname = '/dashboard/action-center/today';
    await render();
    expect(ask()!.className).toContain('glow-pulse');
    await click(ask());
    expect(ask()!.className).not.toContain('glow-pulse');
    act(() => root.unmount());
    root = createRoot(container);
    route.pathname = '/dashboard/insights';
    await render();
    // Other pages: no ring or looping band, only the gold tint with the brand's hover light.
    expect(ask()!.className).not.toContain('glow-');
    expect(ask()!.className).toContain('brand-shine');
  });

  it('toggles with Ctrl J from a page input, without the browser’s own action', async () => {
    await render();
    const input = container.querySelector('input')!;
    input.focus();
    const event = await pressCtrlJ(input);
    expect(event.defaultPrevented).toBe(true);
    expect(shown()).toBe(true);
    await pressCtrlJ(container.querySelector('[data-action="composer.input"]')!);
    expect(shown()).toBe(false);
  });

  it('stays off Chat’s own routes and the Content Editor', async () => {
    for (const pathname of [
      '/dashboard/chat',
      `/dashboard/chat/${CHAT}`,
      '/dashboard/content/editor/d1',
    ]) {
      route.pathname = pathname;
      await render();
      expect(ask()).toBeNull();
      const event = await pressCtrlJ();
      expect(event.defaultPrevented).toBe(false);
      expect(panel()).toBeNull();
    }
  });

  it('is nowhere when Ask Chat on pages is off (or Chat is)', async () => {
    await render({ enabled: false });
    expect(ask()).toBeNull();
    expect((await pressCtrlJ()).defaultPrevented).toBe(false);
    expect(panel()).toBeNull();
  });
});

describe('sizes', () => {
  it('pushes the page by the panel’s width, overlays it in full screen, and keeps the size', async () => {
    await render();
    expect(push()).toBe('0px');
    await click(ask());
    expect(push()).toBe('420px');
    expect(panel()!.style.getPropertyValue('--chat-panel-width')).toBe('420px');

    await click(container.querySelector('[data-psize="wide"]'));
    expect(push()).toBe('640px');
    expect(prefs.saveChatPanelSize).toHaveBeenLastCalledWith('wide');
    expect(container.querySelector('[data-psize="wide"]')!.getAttribute('aria-pressed')).toBe(
      'true',
    );

    await click(container.querySelector('[data-psize="full"]'));
    expect(push()).toBe('0px');
    expect(panel()!.style.getPropertyValue('--chat-panel-width')).toBe('calc(100vw - 240px)');
    // Full screen again: back to the size before it.
    await click(container.querySelector('[data-psize="full"]'));
    expect(push()).toBe('640px');
    expect(prefs.saveChatPanelSize).toHaveBeenLastCalledWith('wide');

    await click(container.querySelector('[data-action="panel.close"]'));
    expect(push()).toBe('0px');
  });

  it('opens at the size the person had last', async () => {
    await render({ size: 'wide' });
    await click(ask());
    expect(push()).toBe('640px');
  });
});

describe('the panel’s chat', () => {
  it('greets the person in an empty panel', async () => {
    await render();
    await click(ask());
    expect(panel()!.textContent).toContain('Hi Sam, ask anything about this page.');
    await render({ firstName: null });
    expect(panel()!.textContent).toContain('Ask anything about this page.');
  });

  it('hands the chat the saved choice of where a page it writes opens (W4-11)', async () => {
    const pageOpen = () =>
      container.querySelector('[data-testid="thread"]')!.getAttribute('data-page-open');
    await render({ pageOpen: 'chat' });
    await click(ask());
    expect(pageOpen()).toBe('chat');
    act(() => root.unmount());
    root = createRoot(container);
    await render({ pageOpen: 'editor' });
    await click(ask());
    expect(pageOpen()).toBe('editor');
  });

  it('reopens the last chat used in the last 30 minutes', async () => {
    localStorage.setItem(
      PANEL_LAST_CHAT_KEY,
      JSON.stringify({ id: CHAT, at: Date.now() - 60_000 }),
    );
    await render();
    await click(ask());
    expect(calls).toContain(`/api/chat/conversations/${CHAT}`);
    expect(panel()!.textContent).toContain('Why did citations drop?');
  });

  it("carries on the page's own latest panel chat after 30 minutes", async () => {
    localStorage.setItem(
      PANEL_LAST_CHAT_KEY,
      JSON.stringify({ id: 'older', at: Date.now() - 2 * 24 * 60 * 60_000 }),
    );
    pageChat = CHAT;
    await render();
    await click(ask());
    expect(calls).toEqual([
      '/api/chat/conversations/panel?page=%2Fdashboard%2Fmentions&brandId=brand-1',
      `/api/chat/conversations/${CHAT}`,
    ]);
    expect(panel()!.textContent).toContain('Why did citations drop?');
    expect(JSON.parse(localStorage.getItem(PANEL_LAST_CHAT_KEY)!).id).toBe(CHAT);
  });

  it('opens by itself on the tour’s chat, on the turn about the page, marked (00486)', async () => {
    chatMessages = TOUR_MESSAGES;
    route.pathname = '/dashboard/insights';
    await render({}, { chatId: CHAT, topic: 'prompts', finished: false });
    // No Ask Chat: the tour opens it.
    expect(shown()).toBe(true);
    expect(calls).toEqual([`/api/chat/conversations/${CHAT}`]);
    expect(panel()!.querySelector('[data-slot="tour-label"]')?.textContent).toBe(
      'Ansvisor tour · 1 of 5',
    );
    // Visibility's answer, not the newer Prompts turn: the chips go under it.
    const thread = container.querySelector('[data-testid="thread"]')!;
    expect(thread.getAttribute('data-after-turn')).toBe('1');
    expect(thread.getAttribute('data-marked-turn')).toBe('1');
    expect(panel()!.querySelector('[data-action="tour.next"]')?.textContent).toBe(
      'Next: Topics and prompts',
    );
  });

  it('offers to explain a topic page not explained yet, and keeps the newest turn elsewhere', async () => {
    chatMessages = TOUR_MESSAGES;
    route.pathname = '/dashboard/content';
    await render({}, { chatId: CHAT, topic: 'prompts', finished: false });
    expect(panel()!.querySelector('[data-action="tour.showPage"]')?.textContent).toBe(
      'Show me this page',
    );
    expect(panel()!.querySelector('[data-action="tour.next"]')).toBeNull();
    expect(container.querySelector('[data-testid="thread"]')!.getAttribute('data-after-turn')).toBe(
      '',
    );

    act(() => root.unmount());
    root = createRoot(container);
    route.pathname = '/dashboard/audit';
    await render({}, { chatId: CHAT, topic: 'prompts', finished: false });
    expect(panel()!.querySelector('[data-slot="tour-label"]')?.textContent).toBe(
      'Ansvisor tour · 2 of 5',
    );
    expect(panel()!.querySelector('[data-action="tour.next"]')?.textContent).toBe(
      'Next: Positions and locations',
    );
  });

  it('shows none on another chat, or once the tour ended', async () => {
    localStorage.setItem(PANEL_LAST_CHAT_KEY, JSON.stringify({ id: CHAT, at: Date.now() }));
    await render({}, { chatId: 'another', topic: 'prompts', finished: false });
    expect(panel()!.querySelector('[data-slot="tour-label"]')).toBeNull();
    expect(panel()!.querySelector('[data-slot="tour-controls"]')).toBeNull();

    act(() => root.unmount());
    root = createRoot(container);
    chatMessages = TOUR_MESSAGES;
    await render({}, { chatId: CHAT, topic: 'prompts', finished: true });
    // Ended: it waits for Ask Chat.
    expect(shown()).toBe(false);
    await click(ask());
    expect(panel()!.querySelector('[data-slot="tour-label"]')).toBeNull();
    expect(panel()!.querySelector('[data-slot="tour-controls"]')).toBeNull();
  });

  it('starts empty after 30 minutes, and remembers a chat it starts', async () => {
    localStorage.setItem(
      PANEL_LAST_CHAT_KEY,
      JSON.stringify({ id: CHAT, at: Date.now() - 31 * 60_000 }),
    );
    await render();
    await click(ask());
    // Only the page's own chat is looked for; the page has none yet.
    expect(calls).toEqual([
      '/api/chat/conversations/panel?page=%2Fdashboard%2Fmentions&brandId=brand-1',
    ]);
    await click(container.querySelector('[data-testid="send"]'));
    expect(JSON.parse(localStorage.getItem(PANEL_LAST_CHAT_KEY)!).id).toBe('chat-new');
  });

  it('says a chat that isn’t there any more isn’t available, with New chat', async () => {
    localStorage.setItem(PANEL_LAST_CHAT_KEY, JSON.stringify({ id: 'gone', at: Date.now() }));
    await render();
    await click(ask());
    expect(panel()!.textContent).toContain("This chat isn't available.");
    expect(localStorage.getItem(PANEL_LAST_CHAT_KEY)).toBeNull();
    await click(panel()!.querySelector('[data-action="panel.newChat"]:not([aria-label])'));
    expect(panel()!.textContent).toContain('Hi Sam');
  });

  it('lists recent chats in History and opens one; New chat starts over', async () => {
    await render();
    await click(ask());
    await click(container.querySelector('[data-action="panel.history"]'));
    const rows = [...container.querySelectorAll('[data-action="panel.openChat"]')];
    expect(rows.map((r) => r.textContent)).toEqual(['Citations dropAcme', 'New chatAcme']);
    expect(container.querySelector('[data-action="panel.allChats"]')!.getAttribute('href')).toBe(
      '/dashboard/chat',
    );

    await click(rows[0]);
    expect(container.querySelector('[data-action="panel.openChat"]')).toBeNull();
    expect(panel()!.textContent).toContain('Why did citations drop?');
    expect(JSON.parse(localStorage.getItem(PANEL_LAST_CHAT_KEY)!).id).toBe(CHAT);

    await click(container.querySelector('[data-action="panel.newChat"][aria-label]'));
    expect(panel()!.textContent).toContain('Hi Sam');
    expect(localStorage.getItem(PANEL_LAST_CHAT_KEY)).toBeNull();
    expect(toast).toHaveBeenCalledWith('New chat in the panel · this one stays in your list');
    // Already empty: nothing to say.
    toast.mockClear();
    await click(container.querySelector('[data-action="panel.newChat"][aria-label]'));
    expect(toast).not.toHaveBeenCalled();
  });

  it('keeps History closed when it is closed while it loads', async () => {
    let answer: (res: Response) => void = () => {};
    fetchMock.mockImplementationOnce(
      (url: string) =>
        new Promise<Response>((resolve) => {
          calls.push(url);
          answer = resolve;
        }),
    );
    await render();
    await click(ask());
    await click(container.querySelector('[data-action="panel.history"]'));
    await click(container.querySelector('[data-action="panel.history"]'));
    answer(Response.json({ ok: true, chats: [chatRow(CHAT, 'Citations drop')] }));
    await settle();
    expect(container.querySelector('[data-action="panel.openChat"]')).toBeNull();
    expect(panel()!.textContent).toContain('Hi Sam');
  });
});

describe('Ask Ansvisor (account menu)', () => {
  const helpStart = () => panel()!.querySelector('[data-slot="help-start"]');

  it("opens a new chat with Help's questions, which send at once, and all Help articles", async () => {
    localStorage.setItem(PANEL_LAST_CHAT_KEY, JSON.stringify({ id: CHAT, at: Date.now() }));
    await render();
    await click(container.querySelector('[data-testid="ask-ansvisor"]'));
    expect(shown()).toBe(true);
    // Not the last chat, though it is recent: a new one.
    expect(calls).not.toContain(`/api/chat/conversations/${CHAT}`);
    expect(helpStart()!.textContent).toContain('Ask anything, or pick one below');
    const questions = [
      ...helpStart()!.querySelectorAll<HTMLButtonElement>('[data-action="panel.helpQuestion"]'),
    ];
    expect(questions.map((q) => q.textContent)).toEqual([
      'How do I add prompts to track?',
      'What does the AI Visibility Score mean?',
      'How do I invite my team?',
      'How do I connect my site to publish pages?',
    ]);
    const all = helpStart()!.querySelector('[data-action="panel.allHelp"]')!;
    expect(all.textContent).toBe('All Help articles');
    expect(all.getAttribute('href')).toBe('https://docs.ansvisor.com');
    expect(all.getAttribute('target')).toBe('_blank');

    await click(questions[0]);
    expect(handed.sent).toEqual(['How do I add prompts to track?']);
  });

  it("starts over on the page's greeting with New chat", async () => {
    await render();
    await click(container.querySelector('[data-testid="ask-ansvisor"]'));
    expect(helpStart()).not.toBeNull();
    await click(container.querySelector('[data-action="panel.newChat"][aria-label]'));
    expect(helpStart()).toBeNull();
    expect(panel()!.textContent).toContain('Hi Sam');
  });
});

describe('below 760px', () => {
  it('goes back to the page with ←', async () => {
    await render();
    await click(ask());
    const back = container.querySelector('[data-action="panel.backToPage"]')!;
    expect(back.getAttribute('aria-label')).toBe('Back to the page');
    expect(back.className).toContain('min-[760px]:hidden');
    expect(container.querySelector('[role="group"]')!.className).toContain('min-[760px]:flex');
    await click(back);
    expect(shown()).toBe(false);
    expect(document.activeElement).toBe(ask());
  });
});

describe('the page’s context (W1-08)', () => {
  const chipLabels = () =>
    [...container.querySelectorAll('[data-testid="chips"] li')].map((li) =>
      li.textContent!.replace('×', ''),
    );
  const mentions = (platform: string): ChatPageContext => ({
    pageName: 'Mentions & Sentiment',
    dateRange: { from: '30d', to: null, label: 'Last 30 days' },
    filters: [{ key: 'platform', label: platform, value: '' }],
    suggestions: ['Which AI platform mentions us least?', 'Turn this page into actions', 'A', 'B'],
    referenceables: [CHART],
  });

  it('names the menu’s page and the brand on a page that says nothing', async () => {
    await render();
    await click(ask());
    expect(chipLabels()).toEqual(['Mentions', 'Acme Coffee']);
    expect(container.querySelector('[data-testid="thread"]')!.getAttribute('data-route')).toBe(
      '/dashboard/mentions',
    );
  });

  it('shows the page’s chips, follows its filters, and keeps × off until New chat', async () => {
    pageContext = mentions('All platforms');
    await render();
    await click(ask());
    expect(chipLabels()).toEqual([
      'Mentions & Sentiment',
      'Acme Coffee',
      'Last 30 days',
      'All platforms',
    ]);
    expect(container.querySelector('[data-testid="refs"]')!.textContent).toBe('Mentions over time');

    await click(container.querySelector('[data-chip="dates"]'));
    pageContext = mentions('ChatGPT');
    await render();
    expect(chipLabels()).toEqual(['Mentions & Sentiment', 'Acme Coffee', 'ChatGPT']);

    await click(container.querySelector('[data-action="panel.newChat"][aria-label]'));
    expect(chipLabels()).toContain('Last 30 days');
  });

  it('offers three of the page’s questions in the empty panel; one fills the box, unsent', async () => {
    pageContext = mentions('All platforms');
    await render();
    await click(ask());
    const offered = [...container.querySelectorAll('[data-action="panel.suggestion"]')];
    expect(offered.map((b) => b.textContent)).toEqual([
      'Which AI platform mentions us least?',
      'Turn this page into actions',
      'A',
    ]);
    await click(offered[1]);
    expect(container.querySelector('[data-testid="draft"]')!.textContent).toBe(
      'Turn this page into actions',
    );
    // Nothing sent: only the look for the page's own chat, which has none.
    expect(calls.filter((url) => !url.startsWith('/api/chat/conversations/panel?'))).toEqual([]);
  });

  it('gives See why the change’s own days and platform, until it is sent', async () => {
    pageContext = {
      pageName: 'Visibility',
      dateRange: { from: '24h', to: null, label: 'Last 24 hours' },
      filters: [
        { key: 'platform', label: 'All platforms', value: '' },
        { key: 'region', label: 'Germany', value: 'DE' },
      ],
    };
    await render();
    const labels = () =>
      [...container.querySelectorAll('[data-testid="chips"] li')].map((li) =>
        li.textContent!.replace('×', ''),
      );
    const seeWhy = () => click(container.querySelector('[data-testid="see-why"]'));
    const page = ['Visibility', 'Acme Coffee', 'Last 24 hours', 'All platforms', 'Germany'];
    await seeWhy();
    expect(labels()).toEqual(['Visibility', 'Acme Coffee', 'Dec 24 – 26', 'Gemini']);
    // Taken off, it is off this question; the page's doesn't come in its place.
    await click(container.querySelector('[data-chip="filter:platform"]'));
    expect(labels()).toEqual(['Visibility', 'Acme Coffee', 'Dec 24 – 26']);
    // Sent: the next question is the page's again, its filters as they were.
    await click(container.querySelector('[data-testid="send"]'));
    expect(labels()).toEqual(page);
    // Another See why has its own, whole.
    await seeWhy();
    expect(labels()).toEqual(['Visibility', 'Acme Coffee', 'Dec 24 – 26', 'Gemini']);
  });

  it('opens the panel from Ask about this with the object attached', async () => {
    await render();
    const icon = container.querySelector('[data-action="page.askAboutThis"]')!;
    expect(icon.getAttribute('aria-label')).toBe('Ask about Mentions over time');
    await click(icon);
    expect(shown()).toBe(true);
    expect(container.querySelector('[data-testid="draft"]')!.textContent).toBe(
      '@Mentions over time',
    );
    // New chat leaves the object with the chat it was for.
    await click(container.querySelector('[data-action="panel.newChat"][aria-label]'));
    expect(container.querySelector('[data-testid="draft"]')!.textContent).toBe('');
  });

  it("hands the chat the page's view with its URL's own keys, read as the message goes (item 8)", async () => {
    pageContext = {
      ...mentions('All platforms'),
      view: {
        tab: 'mentions',
        sort: { key: 'oldest', dir: 'asc' },
        rows: [{ ref: '11111111-1111-4111-8111-111111111111', label: 'Best coffee · ChatGPT' }],
        total: 1,
        // A page's own query is the URL's: the panel sets it.
        query: { token: 'x' },
      },
    };
    window.history.replaceState(
      null,
      '',
      `/dashboard/mentions?tab=mentions&sort=oldest&q=${'d'.repeat(400)}&token=abc&code=123&next=%2Fx&utm_source=mail`,
    );
    await render();
    await click(ask());
    expect(handed.pageView!('/dashboard/mentions')).toEqual({
      tab: 'mentions',
      sort: { key: 'oldest', dir: 'asc' },
      rows: [{ ref: '11111111-1111-4111-8111-111111111111', label: 'Best coffee · ChatGPT' }],
      total: 1,
      query: { tab: 'mentions', sort: 'oldest', q: 'd'.repeat(300) },
    });
    // Read as the message goes: the URL as it is then.
    window.history.replaceState(null, '', '/dashboard/mentions?sort=newest');
    expect(handed.pageView!('/dashboard/mentions')).toMatchObject({ query: { sort: 'newest' } });
    // A Retry from another page sends none; nor once the page's chip is off.
    expect(handed.pageView!('/dashboard/citations')).toBeUndefined();
    await click(container.querySelector('[data-chip="page"]'));
    expect(handed.pageView!('/dashboard/mentions')).toBeUndefined();
    window.history.replaceState(null, '', '/');
  });

  it('has no Ask about this where the panel isn’t', async () => {
    await render({ enabled: false });
    expect(container.querySelector('[data-action="page.askAboutThis"]')).toBeNull();
  });
});

describe('the panel’s ⋯ and the full page (W1-07b)', () => {
  async function openMenu() {
    const trigger = container.querySelector<HTMLButtonElement>('[data-action="panel.more"]')!;
    await act(async () => {
      trigger.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
      trigger.click();
    });
    await settle();
    return [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
  }
  async function openFromHistory() {
    await click(container.querySelector('[data-action="panel.history"]'));
    await click(container.querySelector('[data-action="panel.openChat"]'));
  }

  it('has no ⋯ before the panel has a chat', async () => {
    await render();
    await click(ask());
    expect(container.querySelector('[data-action="panel.more"]')).toBeNull();
  });

  it('opens the chat as a full page that leads back here, and reads it again on the way back', async () => {
    await render();
    await click(ask());
    await openFromHistory();
    const items = await openMenu();
    expect(items.map((item) => item.getAttribute('data-action'))).toEqual([
      'panel.openFullPage',
      'chat.openNewWindow',
      'chat.pin',
      'chat.rename',
      'chat.share',
      'chat.archive',
      'chat.delete',
    ]);
    await click(items[0]);
    expect(route.push).toHaveBeenCalledExactlyOnceWith(
      `/dashboard/chat/${CHAT}?from=%2Fdashboard%2Fmentions`,
    );

    // On Chat's page the panel is off; back on the page, the chat is read again.
    const reads = () => calls.filter((c) => c === `/api/chat/conversations/${CHAT}`).length;
    const before = reads();
    route.pathname = `/dashboard/chat/${CHAT}`;
    await render();
    expect(shown()).toBe(false);
    route.pathname = '/dashboard/mentions';
    await render();
    expect(shown()).toBe(true);
    expect(reads()).toBe(before + 1);
  });

  it('starts empty again once its chat is archived', async () => {
    await render();
    await click(ask());
    await openFromHistory();
    const items = await openMenu();
    await click(items.find((item) => item.getAttribute('data-action') === 'chat.archive')!);
    expect(calls).toContain(`PATCH /api/chat/conversations/${CHAT}`);
    expect(panel()!.textContent).toContain('Hi Sam');
    expect(container.querySelector('[data-action="panel.more"]')).toBeNull();
  });
});
