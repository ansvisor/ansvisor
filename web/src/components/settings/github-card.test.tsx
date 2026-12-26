import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import { IntegrationReportContext, type IntegrationReport } from './integration-status';
import type { GitHubConnection, GitHubError } from '@/lib/github-client';

const client = vi.hoisted(() => ({
  readGitHub: vi.fn(),
  readGitHubBranches: vi.fn(),
  saveGitHubSettings: vi.fn(),
  connectGitHub: vi.fn(),
  disconnectGitHub: vi.fn(),
}));
vi.mock('@/lib/github-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/github-client')>()),
  ...client,
}));
const role = vi.hoisted(() => ({ canManage: true }));
vi.mock('@/hooks/use-user-role', () => ({ useUserRole: () => role }));
const store = vi.hoisted(() => ({ activeBrandId: 'b1' }));
vi.mock('@/stores/use-brand-store', () => ({
  useBrandStore: () => ({
    activeBrandId: store.activeBrandId,
    brands: [
      { id: 'b1', name: 'Acme' },
      { id: 'b2', name: 'Beta' },
    ],
  }),
}));
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn(), warning: vi.fn() }));
vi.mock('sonner', () => ({ toast }));
const analytics = vi.hoisted(() => ({ track: vi.fn() }));
vi.mock('@/lib/analytics', () => analytics);
/** The cms_connect events sent, in order. */
const flows = () =>
  analytics.track.mock.calls.filter(([event]) => String(event).startsWith('flow_'));
// The read-only workspace's upgrade dialog.
const openUpgrade = vi.hoisted(() => vi.fn());
const gate = vi.hoisted(() => ({ isLocked: false }));
vi.mock('@/components/providers/upgrade-gate', () => ({
  useUpgradeGate: () => ({
    isLocked: gate.isLocked,
    openUpgrade,
    guard:
      <Args extends unknown[]>(fn: (...args: Args) => unknown, options: { action?: string } = {}) =>
      (...args: Args) =>
        gate.isLocked ? openUpgrade(options.action) : fn(...args),
  }),
}));

const { GitHubCard } = await import('./github-card');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

/** Settings › Integrations › GitHub (Send to CMS #3473; 00695): a brand's repository and where its pages go. */

// Every reason the client names has its words: a missing one fails typecheck. A read-only
// workspace's refusal opens the upgrade dialog instead.
const ERROR_TEXTS: Record<Exclude<GitHubError, 'subscription'>, string> = messages.settings.github
  .errors;

let container: HTMLDivElement;
let root: Root;

const SETTINGS = {
  framework: 'astro' as const,
  branch: 'main',
  folder: 'src/content/blog',
  fileName: '{slug}.md',
  liveUrl: 'https://acme.example/blog/{slug}',
  keys: { title: 'title', description: 'description', date: 'pubDate', author: 'author', slug: '' },
};
const CONNECTED: GitHubConnection = {
  status: 'connected',
  repository: 'acme/site',
  repositoryUrl: 'https://github.com/acme/site',
  account: 'acme-bot',
  settings: SETTINGS,
  tokenExpiresAt: '2099-01-01T00:00:00Z',
  connectedAt: '2026-12-24T10:00:00Z',
  updatedAt: '2026-12-24T10:00:00Z',
};

/** What the card reports for its own card on Settings › Integrations (integration-status.tsx). */
let reported: IntegrationReport | null = null;
const reporter = {
  report: (_key: string, report: IntegrationReport | null) => {
    reported = report;
  },
  meta: () => {},
};

async function render() {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <IntegrationReportContext.Provider value={reporter}>
          <GitHubCard />
        </IntegrationReportContext.Provider>
      </NextIntlClientProvider>,
    );
  });
}
const button = (label: string, within: ParentNode = container) =>
  [...within.querySelectorAll('button')].find((b) => b.textContent === label);
const click = async (el: Element | undefined) => {
  await act(async () => {
    el!.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    (el as HTMLElement).click();
  });
};
/** The input a label names. */
const field = (label: string) => {
  const name = [...container.querySelectorAll('label')].find((l) => l.textContent === label);
  return container.querySelector<HTMLInputElement>(`[id="${name!.htmlFor}"]`)!;
};
async function type(label: string, value: string) {
  const input = field(label);
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    setter.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
const submit = async () => {
  await act(async () => {
    container
      .querySelector('form')!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  });
};

beforeEach(() => {
  analytics.track.mockClear();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  role.canManage = true;
  store.activeBrandId = 'b1';
  gate.isLocked = false;
  openUpgrade.mockReset();
  for (const fn of Object.values(client)) fn.mockReset();
  for (const fn of Object.values(toast)) fn.mockReset();
  client.readGitHub.mockResolvedValue({ ok: true, configured: true, connection: null });
  client.readGitHubBranches.mockResolvedValue({ ok: true, branches: ['main', 'develop'] });
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('GitHubCard', () => {
  it('has words for every reason the client names', () => {
    expect(Object.values(ERROR_TEXTS).every((text) => text.length > 0)).toBe(true);
  });

  it('reports its state to its card on Settings › Integrations', async () => {
    await render();
    expect(reported).toEqual({ state: 'not_connected', label: null, meta: null });

    act(() => root.unmount());
    root = createRoot(container);
    client.readGitHub.mockResolvedValue({ ok: true, configured: true, connection: CONNECTED });
    await render();
    expect(reported).toEqual({ state: 'connected', label: null, meta: 'acme/site' });

    act(() => root.unmount());
    root = createRoot(container);
    client.readGitHub.mockResolvedValue({
      ok: true,
      configured: true,
      connection: { ...CONNECTED, settings: null },
    });
    await render();
    expect(reported).toEqual({ state: 'attention', label: 'Pick where pages go', meta: null });
  });

  it('connects with a fine-grained token, then asks where pages go', async () => {
    client.connectGitHub.mockResolvedValue({
      ok: true,
      connection: { ...CONNECTED, settings: null },
      branches: ['main', 'develop'],
      kept: false,
    });
    await render();
    expect(field('Fine-grained access token').type).toBe('password');
    expect(button('Connect')!.disabled).toBe(true);
    await type('Repository', ' acme/site ');
    await type('Fine-grained access token', 'github_pat_abc');
    await submit();
    expect(client.connectGitHub).toHaveBeenCalledWith('b1', {
      repository: 'acme/site',
      token: 'github_pat_abc',
    });
    expect(toast.success).toHaveBeenCalledWith('GitHub connected. Now pick where pages go.');
    // The token is never shown again: where pages go is asked instead.
    expect(container.querySelector('input[type="password"]')).toBeNull();
    expect(container.textContent).toContain('Where pages go');
    expect(flows().map(([event]) => event)).toEqual(['flow_started', 'flow_completed']);
  });

  it("shows GitHub's reason when it refuses the token", async () => {
    client.connectGitHub.mockResolvedValue({ ok: false, code: 'too_broad' });
    await render();
    await type('Repository', 'acme/site');
    await type('Fine-grained access token', 'github_pat_abc');
    await submit();
    expect(toast.error).toHaveBeenCalledWith(ERROR_TEXTS.too_broad);
  });

  it('saves where pages go, with a framework preset and a preview of the file', async () => {
    client.readGitHub.mockResolvedValue({
      ok: true,
      configured: true,
      connection: { ...CONNECTED, settings: null },
    });
    client.saveGitHubSettings.mockResolvedValue({ ok: true, connection: CONNECTED });
    await render();
    await click(
      [...container.querySelectorAll('[role="radio"]')].find((b) => b.textContent === 'Hugo'),
    );
    expect(field('Folder').value).toBe('content/posts');
    expect(container.textContent).toContain('content/posts/your-page.md');
    await type('Live address', 'https://acme.example/posts/{slug}');
    await submit();
    expect(client.saveGitHubSettings).toHaveBeenCalledWith(
      'b1',
      expect.objectContaining({
        framework: 'hugo',
        folder: 'content/posts',
        liveUrl: 'https://acme.example/posts/{slug}',
      }),
    );
    expect(container.textContent).toContain(
      'Pages go to src/content/blog in acme/site as pull requests into main.',
    );
  });

  it("shows the server's words when a path is refused", async () => {
    client.readGitHub.mockResolvedValue({
      ok: true,
      configured: true,
      connection: { ...CONNECTED, settings: null },
    });
    client.saveGitHubSettings.mockResolvedValue({
      ok: false,
      code: 'invalid_path',
      message: 'The file name needs {slug}.',
    });
    await render();
    await submit();
    expect(toast.error).toHaveBeenCalledWith('The file name needs {slug}.');
  });

  it('warns when the token expires within a week', async () => {
    const soon = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString();
    client.readGitHub.mockResolvedValue({
      ok: true,
      configured: true,
      connection: { ...CONNECTED, tokenExpiresAt: soon },
    });
    await render();
    expect(container.textContent).toContain('Make a new one on GitHub and paste it');
  });

  it('shows a member where pages go, with no form', async () => {
    role.canManage = false;
    client.readGitHub.mockResolvedValue({ ok: true, configured: true, connection: CONNECTED });
    await render();
    expect(container.querySelector('form')).toBeNull();
    expect(button('Disconnect')).toBeUndefined();
    expect(container.textContent).toContain('Pages go to src/content/blog in acme/site');
  });

  it('opens the upgrade dialog in a read-only workspace instead of connecting', async () => {
    gate.isLocked = true;
    await render();
    await type('Repository', 'acme/site');
    await type('Fine-grained access token', 'github_pat_abc');
    await submit();
    expect(openUpgrade).toHaveBeenCalled();
    expect(client.connectGitHub).not.toHaveBeenCalled();
  });
});
