import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';

/**
 * Connect AI apps (MCP): the apps, Claude and ChatGPT first; each app's steps
 * (sign-in for Claude and ChatGPT, a key for Cursor and VS Code); and every
 * app on its key setup while app sign-in is off (the connections list: 404).
 */

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('sonner', () => ({ toast }));
const nav = vi.hoisted(() => ({ search: '', replace: vi.fn() }));
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(nav.search) }));
vi.mock('@/i18n/navigation', () => ({
  usePathname: () => '/dashboard/prompts/tracked',
  useRouter: () => ({ replace: nav.replace }),
  Link: ({
    href,
    children,
    className,
    onClick,
  }: {
    href: string;
    children: React.ReactNode;
    className?: string;
    onClick?: () => void;
  }) => (
    <a
      href={href}
      className={className}
      onClick={(e) => {
        e.preventDefault();
        onClick?.();
      }}
    >
      {children}
    </a>
  ),
}));

const { ConnectAiAppsDialog } = await import('./connect-ai-apps-dialog');
const { useConnectAiAppsStore } = await import('@/stores/use-connect-ai-apps-store');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement;
let root: Root;
const fetchMock = vi.fn();

const page = () => document.body;
const text = () => page().textContent ?? '';
const app = (id: string) => page().querySelector<HTMLButtonElement>(`button[data-app="${id}"]`);

async function openWith(status: number, body: object = { connections: [], access: 'ok' }) {
  fetchMock.mockResolvedValue(new Response(JSON.stringify(body), { status }));
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <ConnectAiAppsDialog />
      </NextIntlClientProvider>,
    );
  });
  await act(async () => {
    useConnectAiAppsStore.setState({ open: true });
  });
}

beforeEach(() => {
  nav.search = '';
  nav.replace.mockClear();
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockReset();
  useConnectAiAppsStore.setState({ open: false, startApp: null, connected: null });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe('ConnectAiAppsDialog', () => {
  it('lists Claude and ChatGPT first, then the editors, then other clients', async () => {
    await openWith(200);
    const apps = [...page().querySelectorAll('button[data-app]')].map((b) =>
      b.getAttribute('data-app'),
    );
    expect(apps).toEqual(['claude', 'chatgpt', 'cursor', 'vscode', 'other']);
    expect(text()).toContain('Chat apps · sign in, no key');
    expect(text()).toContain('Code editors');
    expect(text()).toContain('More apps');
    expect(page().querySelector<HTMLInputElement>('input[readonly]')?.value).toMatch(/\/api\/mcp$/);
    expect(page().querySelector('a[href="/dashboard/settings/api-keys"]')?.textContent).toBe(
      'Manage in Settings',
    );
    expect(fetchMock).toHaveBeenCalledWith('/api/oauth/connections');
  });

  it('walks Claude through signing in, with Claude Code as a tab', async () => {
    await openWith(200);
    await act(async () => app('claude')!.click());
    expect(text()).toContain('Connect Claude');
    expect(text()).toContain('Add custom connector');
    const codeTab = [...page().querySelectorAll('[role="tab"]')].find(
      (tab) => tab.textContent === 'Claude Code',
    ) as HTMLButtonElement;
    await act(async () => codeTab.click());
    expect(page().querySelector('pre')?.textContent).toMatch(
      /^claude mcp add --transport http ansvisor .*\/api\/mcp$/,
    );
  });

  it('has Cursor connect with a key from Settings, the key kept out of the setup', async () => {
    await openWith(200);
    await act(async () => app('cursor')!.click());
    expect(text()).toContain('Cursor connects with an API key');
    expect(page().querySelector('pre')?.textContent).toContain('${env:ANSVISOR_TOKEN}');
    const create = [...page().querySelectorAll('a')].find(
      (a) => a.textContent === 'Create an API key',
    );
    expect(create?.getAttribute('href')).toBe('/dashboard/settings/api-keys');
    await act(async () => create!.click());
    expect(useConnectAiAppsStore.getState().open).toBe(false);
  });

  it('goes back to the apps', async () => {
    await openWith(200);
    await act(async () => app('vscode')!.click());
    expect(text()).toContain('Connect VS Code');
    const back = page().querySelector<HTMLButtonElement>('button[aria-label="Back to apps"]');
    await act(async () => back!.click());
    expect(app('claude')).not.toBeNull();
  });

  it('offers only keys while app sign-in is off', async () => {
    await openWith(404);
    expect(text()).not.toContain('sign in, no key');
    expect(text()).toContain('Chat apps');
    await act(async () => app('chatgpt')!.click());
    expect(text()).toContain('ChatGPT connects only by signing in');
    await act(async () =>
      page().querySelector<HTMLButtonElement>('button[aria-label="Back to apps"]')!.click(),
    );
    await act(async () => app('other')!.click());
    expect(text()).not.toContain('If your app supports MCP sign-in');
    expect(text()).toContain('For apps that can');
  });

  it('says in the free trial that signing in needs a paid plan, and offers a key', async () => {
    await openWith(200, { connections: [], access: 'trial', isAdmin: true });
    expect(text()).toContain('Signing in from an app needs a paid plan');
    expect(page().querySelector('a[href="/dashboard/settings/billing"]')?.textContent).toBe(
      'Choose a plan',
    );
    expect(text()).not.toContain('sign in, no key');
    await act(async () => app('claude')!.click());
    expect(text()).toContain('Create an API key');
    expect(text()).not.toContain('Add custom connector');
    await act(async () =>
      page().querySelector<HTMLButtonElement>('button[aria-label="Back to apps"]')!.click(),
    );
    await act(async () => app('chatgpt')!.click());
    expect(text()).toContain('ChatGPT connects only by signing in, which needs a paid plan.');
  });

  it('asks a member who is not an admin to ask one, once the plan has ended', async () => {
    await openWith(200, { connections: [], access: 'ended', isAdmin: false });
    expect(text()).toContain('plan has ended');
    expect(text()).toContain('Ask an admin to choose a plan.');
    expect(page().querySelector('a[href="/dashboard/settings/billing"]')).toBeNull();
  });

  const claudeApp = {
    id: 'g1',
    name: 'Claude',
    host: 'claude.ai',
    recognised: true,
    loopback: false,
    scopes: ['mcp:read', 'mcp:write'],
    created_at: '2026-11-29T10:00:00Z',
    last_used_at: null,
  };

  it('waits on the sign-in steps, then shows the app it sees connect', async () => {
    vi.useFakeTimers();
    try {
      await openWith(200);
      await act(async () => app('claude')!.click());
      expect(text()).toContain('Waiting for you to allow access in Ansvisor…');
      fetchMock.mockResolvedValue(
        new Response(JSON.stringify({ connections: [claudeApp], access: 'ok' }), { status: 200 }),
      );
      await act(async () => {
        await vi.advanceTimersByTimeAsync(3000);
      });
      expect(text()).toContain('Claude is connected');
      expect(text()).toContain('Read and changes');
      expect(text()).toContain('Which of my tracked prompts lost visibility this week?');
      expect(useConnectAiAppsStore.getState().connected).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('offers tips after two minutes without the app', async () => {
    vi.useFakeTimers();
    try {
      await openWith(200);
      await act(async () => app('chatgpt')!.click());
      await act(async () => {
        await vi.advanceTimersByTimeAsync(120_000);
      });
      expect(text()).toContain('Not seeing it yet?');
      expect(text()).toContain('Keep waiting');
    } finally {
      vi.useRealTimers();
    }
  });

  it('never waits on the key setups', async () => {
    await openWith(200);
    await act(async () => app('cursor')!.click());
    expect(text()).not.toContain('Waiting for you');
  });

  it('opens from a link with ?connect on that app, and drops it from the address', async () => {
    nav.search = 'connect=chatgpt&range=30d';
    await openWith(200);
    expect(useConnectAiAppsStore.getState().open).toBe(true);
    expect(text()).toContain('Connect ChatGPT');
    expect(nav.replace).toHaveBeenCalledWith('/dashboard/prompts/tracked?range=30d', {
      scroll: false,
    });
  });

  it('installs VS Code in one click and waits for its sign-in, a key one click away', async () => {
    await openWith(200);
    expect(app('vscode')!.textContent).toContain('One-click install');
    await act(async () => app('vscode')!.click());
    const install = [...page().querySelectorAll('a')].find(
      (a) => a.textContent === 'Install in VS Code',
    );
    expect(install?.getAttribute('href')).toMatch(/^vscode:mcp\/install\?/);
    expect(text()).toContain('Waiting for you to allow access in Ansvisor…');
    const keyInstead = [...page().querySelectorAll('button')].find(
      (b) => b.textContent === 'Use an API key instead',
    );
    await act(async () => keyInstead!.click());
    expect(text()).toContain('VS Code connects with an API key');
    expect(page().querySelector('pre')?.textContent).toContain('${input:ansvisor-token}');
    expect(text()).not.toContain('Waiting for you');
  });

  it('gives VS Code its key setup in the free trial', async () => {
    await openWith(200, { connections: [], access: 'trial', isAdmin: false });
    await act(async () => app('vscode')!.click());
    expect(text()).toContain('VS Code connects with an API key');
    expect(text()).not.toContain('Install in VS Code');
  });

  it('lists the apps already connected first, and marks their rows', async () => {
    await openWith(200, {
      connections: [{ ...claudeApp, last_used_at: null }],
      access: 'ok',
    });
    const connected = page().querySelector('[data-connection="g1"]');
    expect(connected?.textContent).toContain('Claude');
    expect(connected?.textContent).toContain('Not used yet');
    expect(connected?.textContent).toContain('Read and changes');
    expect(text()).toContain('Connected now');
    expect(app('claude')!.textContent).toContain('Connected');
    expect(app('chatgpt')!.textContent).toContain('Sign in');
    await act(async () => app('claude')!.click());
    expect(text()).toContain('Claude is already connected (Read and changes).');
  });

  it('lists nothing extra when no app is connected', async () => {
    await openWith(200);
    expect(text()).not.toContain('Connected now');
  });
});
