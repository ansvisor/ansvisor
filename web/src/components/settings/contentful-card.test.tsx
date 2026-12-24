import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import { IntegrationReportContext, type IntegrationReport } from './integration-status';
import type { ContentfulConnection, ContentfulError } from '@/lib/contentful-client';

const client = vi.hoisted(() => ({
  readContentful: vi.fn(),
  connectContentful: vi.fn(),
  listContentfulTypes: vi.fn(),
  saveContentfulSettings: vi.fn(),
  disconnectContentful: vi.fn(),
}));
vi.mock('@/lib/contentful-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/contentful-client')>()),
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
const flows = () =>
  analytics.track.mock.calls.filter(([event]) => String(event).startsWith('flow_'));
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

// Base UI's Select as a native one, in the order the card draws them.
vi.mock('@/components/ui/select', () => ({
  Select: ({
    items,
    value,
    onValueChange,
  }: {
    items: { value: string; label: string }[];
    value: string | null;
    onValueChange: (value: string) => void;
  }) => (
    <select value={value ?? ''} onChange={(event) => onValueChange(event.target.value)}>
      <option value="" disabled />
      {items.map((item) => (
        <option key={item.value} value={item.value}>
          {item.label}
        </option>
      ))}
    </select>
  ),
  SelectTrigger: () => null,
  SelectValue: () => null,
  SelectContent: () => null,
  SelectItem: () => null,
}));

const { ContentfulCard } = await import('./contentful-card');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

/**
 * Settings › Integrations › Contentful (Send to CMS #2158; 00699): a brand's
 * space and personal access token, then the content type and fields pages go to.
 */

// Every reason the client names has its words: a missing one fails typecheck.
const ERROR_TEXTS: Record<Exclude<ContentfulError, 'subscription'>, string> = messages.settings
  .contentful.errors;

const TOKEN = 'CFPAT-abcdefghijklmnopqrstuvwxyz0123456789';

let container: HTMLDivElement;
let root: Root;

const NO_FIELDS = {
  title: '',
  body: '',
  slug: '',
  excerpt: '',
  metaTitle: '',
  metaDescription: '',
};
/** Connected, nothing picked yet. */
const CONNECTED: ContentfulConnection = {
  status: 'connected',
  spaceId: 'a1b2c3d4e5f6',
  spaceName: 'Acme Marketing',
  environment: 'master',
  region: 'us',
  contentTypeId: null,
  contentTypeName: null,
  fields: NO_FIELDS,
  bodyType: null,
  liveUrl: null,
  connectedAt: '2026-12-24T10:00:00Z',
  updatedAt: '2026-12-24T10:00:00Z',
};
const READY: ContentfulConnection = {
  ...CONNECTED,
  contentTypeId: 'blogPost',
  contentTypeName: 'Blog post',
  fields: { ...NO_FIELDS, title: 'title', body: 'body' },
  bodyType: 'RichText',
  liveUrl: 'https://acme.example/blog/{slug}',
};
const TYPES = [
  {
    id: 'blogPost',
    name: 'Blog post',
    fields: [
      { id: 'title', name: 'Title', type: 'Symbol' as const },
      { id: 'body', name: 'Body', type: 'RichText' as const },
      { id: 'slug', name: 'Slug', type: 'Symbol' as const },
      { id: 'summary', name: 'Summary', type: 'Text' as const },
    ],
  },
  { id: 'author', name: 'Author', fields: [] },
];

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
          <ContentfulCard />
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
const remount = async () => {
  act(() => root.unmount());
  root = createRoot(container);
  await render();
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
  client.readContentful.mockResolvedValue({ ok: true, configured: true, connection: null });
  client.listContentfulTypes.mockResolvedValue({ ok: true, contentTypes: TYPES });
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const selects = () => [...container.querySelectorAll('select')];
async function pick(select: HTMLSelectElement, value: string) {
  await act(async () => {
    select.value = value;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
}

describe('ContentfulCard', () => {
  it('reports its state to its card on Settings › Integrations', async () => {
    await render();
    expect(reported).toEqual({ state: 'not_connected', label: null, meta: null });
    client.readContentful.mockResolvedValue({ ok: true, configured: true, connection: CONNECTED });
    await remount();
    expect(reported).toEqual({ state: 'attention', label: 'Pick a content type', meta: null });
    client.readContentful.mockResolvedValue({ ok: true, configured: true, connection: READY });
    await remount();
    expect(reported).toEqual({ state: 'connected', label: null, meta: 'Acme Marketing' });
    client.readContentful.mockResolvedValue({
      ok: true,
      configured: true,
      connection: { ...READY, status: 'auth_failed' },
    });
    await remount();
    expect(reported).toEqual({ state: 'attention', label: 'Token refused', meta: null });
  });

  it('connects a space with its token, sent once and cleared', async () => {
    client.connectContentful.mockResolvedValue({ ok: true, connection: CONNECTED });
    await render();
    await type('Space ID', ' a1b2c3d4e5f6 ');
    await pick(selects()[0], 'eu');
    await type('Personal access token', ` ${TOKEN} `);
    await submit();
    expect(client.connectContentful).toHaveBeenCalledWith('b1', {
      spaceId: 'a1b2c3d4e5f6',
      environment: 'master',
      region: 'eu',
      token: TOKEN,
    });
    expect(toast.success).toHaveBeenCalledWith('Contentful connected. Pick where pages go.');
    expect(container.textContent).toContain('Where pages go');
    expect(container.innerHTML).not.toContain(TOKEN);
    expect(flows().map(([event]) => event)).toEqual(['flow_started', 'flow_completed']);
  });

  it('says a token in the wrong shape before sending it, and Contentful’s refusal after', async () => {
    await render();
    await type('Space ID', 'a1b2c3d4e5f6');
    await type('Personal access token', 'secret-123');
    expect(container.textContent).toContain('it starts with CFPAT-');
    expect(button('Connect')!.disabled).toBe(true);
    client.connectContentful.mockResolvedValue({ ok: false, code: 'auth_failed' });
    await type('Personal access token', TOKEN);
    await submit();
    expect(toast.error).toHaveBeenCalledWith(ERROR_TEXTS.auth_failed);
  });

  it('picks a content type, guesses its fields, and saves where pages go', async () => {
    client.readContentful.mockResolvedValue({ ok: true, configured: true, connection: CONNECTED });
    client.saveContentfulSettings.mockResolvedValue({ ok: true, connection: READY });
    await render();
    expect(client.listContentfulTypes).toHaveBeenCalledWith('b1');
    expect(button('Save')!.disabled).toBe(true);
    await pick(selects()[0], 'blogPost');
    // Type, then title, body, slug, excerpt, meta title, meta description.
    expect(selects().map((s) => s.value)).toEqual([
      'blogPost',
      'title',
      'body',
      'slug',
      'summary',
      '__none',
      '__none',
    ]);
    // Only fields of a kind each part can take are offered: no Rich Text title.
    expect([...selects()[1].options].map((o) => o.value)).toEqual(['', 'title', 'slug', 'summary']);
    await type('Live address', 'https://acme.example/blog/{slug}');
    await click(button('Save'));
    expect(client.saveContentfulSettings).toHaveBeenCalledWith('b1', {
      contentTypeId: 'blogPost',
      fields: {
        title: 'title',
        body: 'body',
        slug: 'slug',
        excerpt: 'summary',
        metaTitle: '',
        metaDescription: '',
      },
      liveUrl: 'https://acme.example/blog/{slug}',
    });
    expect(toast.success).toHaveBeenCalledWith('Contentful settings saved');
    expect(container.textContent).toContain(
      'Pages go to Acme Marketing as draft Blog post entries.',
    );
  });

  it('won’t save a field picked twice, or a live address without {slug}', async () => {
    client.readContentful.mockResolvedValue({ ok: true, configured: true, connection: CONNECTED });
    await render();
    await pick(selects()[0], 'blogPost');
    await type('Live address', 'https://acme.example/blog/');
    expect(button('Save')!.disabled).toBe(true);
    await type('Live address', 'https://acme.example/blog/{slug}');
    expect(button('Save')!.disabled).toBe(false);
    await pick(selects()[3], 'title');
    expect(container.textContent).toContain('Each field can take one part of the page only.');
    expect(button('Save')!.disabled).toBe(true);
  });

  it('shows members the state without a form', async () => {
    role.canManage = false;
    client.readContentful.mockResolvedValue({ ok: true, configured: true, connection: CONNECTED });
    await render();
    expect(container.querySelector('form')).toBeNull();
    expect(selects()).toHaveLength(0);
    expect(container.textContent).toContain(
      'an admin or manager still has to pick the content type',
    );
    expect(client.listContentfulTypes).not.toHaveBeenCalled();
  });

  it('opens the upgrade dialog in a read-only workspace instead of connecting', async () => {
    gate.isLocked = true;
    await render();
    await type('Space ID', 'a1b2c3d4e5f6');
    await type('Personal access token', TOKEN);
    await submit();
    expect(openUpgrade).toHaveBeenCalled();
    expect(client.connectContentful).not.toHaveBeenCalled();
  });

  it('disconnects, after asking', async () => {
    client.readContentful.mockResolvedValue({ ok: true, configured: true, connection: READY });
    client.disconnectContentful.mockResolvedValue({ ok: true });
    await render();
    await click(button('Disconnect'));
    const dialog = document.querySelector('[role="dialog"]')!;
    await click(button('Disconnect', dialog));
    expect(client.disconnectContentful).toHaveBeenCalledWith('b1');
    expect(toast.success).toHaveBeenCalledWith(
      'Contentful disconnected. Revoke the token in Contentful to stop it working.',
    );
  });

  it('has words for every reason the client names', () => {
    for (const text of Object.values(ERROR_TEXTS)) expect(text).toBeTruthy();
  });
});
