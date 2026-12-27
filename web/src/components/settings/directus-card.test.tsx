import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import { IntegrationReportContext, type IntegrationReport } from './integration-status';
import type { DirectusCollection, DirectusConnection, DirectusError } from '@/lib/directus-client';

const client = vi.hoisted(() => ({
  readDirectus: vi.fn(),
  connectDirectus: vi.fn(),
  listDirectusCollections: vi.fn(),
  saveDirectusSettings: vi.fn(),
  disconnectDirectus: vi.fn(),
}));
vi.mock('@/lib/directus-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/directus-client')>()),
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

const { DirectusCard } = await import('./directus-card');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

/**
 * Settings › Integrations › Directus (Send to CMS #2163; 00736): a brand's
 * project and static token, then the collection, fields and draft status
 * pages go with.
 */

// Every reason the client names has its words: a missing one fails typecheck.
const ERROR_TEXTS: Record<Exclude<DirectusError, 'subscription'>, string> = messages.settings
  .directus.errors;

const TOKEN = 'Ab3dEf6hIj9kLm2nOp5qRs8tUv1wXy4z';

let container: HTMLDivElement;
let root: Root;

const NO_FIELDS = {
  title: '',
  body: '',
  slug: '',
  excerpt: '',
  metaTitle: '',
  metaDescription: '',
  jsonLd: '',
};
/** Connected, nothing picked yet. */
const CONNECTED: DirectusConnection = {
  status: 'connected',
  siteUrl: 'https://cms.acme.example',
  siteName: 'cms.acme.example',
  collectionId: null,
  fields: NO_FIELDS,
  draftStatus: null,
  liveUrl: null,
  connectedAt: '2026-12-26T10:00:00Z',
  updatedAt: '2026-12-26T10:00:00Z',
};
const READY: DirectusConnection = {
  ...CONNECTED,
  collectionId: 'articles',
  fields: { ...NO_FIELDS, title: 'title', body: 'body' },
  draftStatus: { field: 'status', draft: 'draft', published: 'published' },
  liveUrl: 'https://acme.example/blog/{slug}',
};
const ARTICLES: DirectusCollection = {
  id: 'articles',
  fields: [
    { id: 'title', type: 'string' },
    { id: 'body', type: 'html' },
    { id: 'slug', type: 'string' },
    { id: 'summary', type: 'text' },
    { id: 'structured_data', type: 'json' },
  ],
  statuses: [
    { id: 'category', values: ['news', 'guides'] },
    { id: 'status', values: ['published', 'draft', 'archived'] },
  ],
};
const COLLECTIONS: DirectusCollection[] = [
  ARTICLES,
  { ...ARTICLES, id: 'notes', statuses: [] },
  { ...ARTICLES, id: 'posts', statuses: [{ id: 'state', values: ['wip', 'live'] }] },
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
          <DirectusCard />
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
  client.readDirectus.mockResolvedValue({ ok: true, configured: true, connection: null });
  client.listDirectusCollections.mockResolvedValue({ ok: true, collections: COLLECTIONS });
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

describe('DirectusCard', () => {
  it('reports its state to its card on Settings › Integrations', async () => {
    await render();
    expect(reported).toEqual({ state: 'not_connected', label: null, meta: null });
    client.readDirectus.mockResolvedValue({ ok: true, configured: true, connection: CONNECTED });
    await remount();
    expect(reported).toEqual({ state: 'attention', label: 'Pick a collection', meta: null });
    client.readDirectus.mockResolvedValue({ ok: true, configured: true, connection: READY });
    await remount();
    expect(reported).toEqual({ state: 'connected', label: null, meta: 'cms.acme.example' });
    client.readDirectus.mockResolvedValue({
      ok: true,
      configured: true,
      connection: { ...READY, status: 'auth_failed' },
    });
    await remount();
    expect(reported).toEqual({ state: 'attention', label: 'Token refused', meta: null });
  });

  it('says so on a server that can’t keep a token', async () => {
    client.readDirectus.mockResolvedValue({ ok: true, configured: false, connection: null });
    await render();
    expect(reported).toMatchObject({ state: 'not_configured' });
    expect(container.querySelector('form')).toBeNull();
  });

  it('connects a site with its token, sent once and cleared', async () => {
    client.connectDirectus.mockResolvedValue({ ok: true, connection: CONNECTED });
    await render();
    await type('Directus address', ' cms.acme.example ');
    await type('Static token', ` ${TOKEN} `);
    await submit();
    expect(client.connectDirectus).toHaveBeenCalledWith('b1', {
      siteUrl: 'cms.acme.example',
      token: TOKEN,
    });
    expect(toast.success).toHaveBeenCalledWith('Directus connected. Pick where pages go.');
    expect(container.textContent).toContain('Where pages go');
    expect(container.innerHTML).not.toContain(TOKEN);
    expect(flows().map(([event]) => event)).toEqual(['flow_started', 'flow_completed']);
  });

  it('says a token in the wrong shape before sending it, and Directus’s refusal after', async () => {
    await render();
    await type('Directus address', 'cms.acme.example');
    await type('Static token', 'secret-123');
    expect(container.textContent).toContain("That doesn't look like a static token");
    expect(button('Connect')!.disabled).toBe(true);
    client.connectDirectus.mockResolvedValue({ ok: false, code: 'not_directus' });
    await type('Static token', TOKEN);
    await submit();
    expect(toast.error).toHaveBeenCalledWith(ERROR_TEXTS.not_directus);
  });

  it('picks a collection, guesses its fields and status, and saves where pages go', async () => {
    client.readDirectus.mockResolvedValue({ ok: true, configured: true, connection: CONNECTED });
    client.saveDirectusSettings.mockResolvedValue({ ok: true, connection: READY });
    await render();
    expect(button('Save')!.disabled).toBe(true);
    await pick(selects()[0], 'articles');
    // Collection, then title, body, slug, excerpt, meta title, meta description,
    // structured data, then the status field, its draft and its published value.
    expect(selects().map((s) => s.value)).toEqual([
      'articles',
      'title',
      'body',
      'slug',
      'summary',
      '__none',
      '__none',
      'structured_data',
      'status',
      'draft',
      'published',
    ]);
    // Only fields of a kind each part can take are offered.
    expect([...selects()[1].options].map((o) => o.value)).toEqual(['', 'title', 'slug', 'summary']);
    await type('Live address', 'https://acme.example/blog/{slug}');
    await click(button('Save'));
    expect(client.saveDirectusSettings).toHaveBeenCalledWith('b1', {
      collectionId: 'articles',
      fields: {
        ...NO_FIELDS,
        title: 'title',
        body: 'body',
        slug: 'slug',
        excerpt: 'summary',
        jsonLd: 'structured_data',
      },
      status: { field: 'status', draft: 'draft', published: 'published' },
      liveUrl: 'https://acme.example/blog/{slug}',
    });
    expect(toast.success).toHaveBeenCalledWith('Directus settings saved');
    expect(container.textContent).toContain(
      'Pages go to articles on cms.acme.example as draft items.',
    );
  });

  it('won’t take a collection without a status field, and says how to add one', async () => {
    client.readDirectus.mockResolvedValue({ ok: true, configured: true, connection: CONNECTED });
    await render();
    await pick(selects()[0], 'notes');
    await type('Live address', 'https://acme.example/blog/{slug}');
    expect(container.querySelector('[role="alert"]')!.textContent).toBe(ERROR_TEXTS.no_status);
    expect(selects()).toHaveLength(1);
    expect(button('Save')!.disabled).toBe(true);
  });

  it('never guesses at a dropdown not named status, and wants two different values', async () => {
    client.readDirectus.mockResolvedValue({ ok: true, configured: true, connection: CONNECTED });
    await render();
    await pick(selects()[0], 'posts');
    await type('Live address', 'https://acme.example/blog/{slug}');
    const status = () => selects().slice(-3);
    expect(status().map((s) => s.value)).toEqual(['', '', '']);
    expect(button('Save')!.disabled).toBe(true);
    await pick(status()[0], 'state');
    expect(status().map((s) => s.value)).toEqual(['state', '', 'live']);
    expect(button('Save')!.disabled).toBe(true);
    await pick(status()[1], 'live');
    expect(container.textContent).toContain('Draft and published need two different values.');
    expect(button('Save')!.disabled).toBe(true);
    await pick(status()[1], 'wip');
    expect(button('Save')!.disabled).toBe(false);
  });

  it('says what to allow when the token can’t list the collections', async () => {
    client.readDirectus.mockResolvedValue({ ok: true, configured: true, connection: CONNECTED });
    client.listDirectusCollections.mockResolvedValue({ ok: false, code: 'no_access' });
    await render();
    expect(container.textContent).toContain(ERROR_TEXTS.no_access);
  });

  it('shows members the state without a form', async () => {
    role.canManage = false;
    client.readDirectus.mockResolvedValue({ ok: true, configured: true, connection: CONNECTED });
    await render();
    expect(container.querySelector('form')).toBeNull();
    expect(container.textContent).toContain('an admin or manager still has to pick the collection');
    expect(client.listDirectusCollections).not.toHaveBeenCalled();
  });

  it('opens the upgrade dialog in a read-only workspace instead of connecting', async () => {
    gate.isLocked = true;
    await render();
    await type('Directus address', 'cms.acme.example');
    await type('Static token', TOKEN);
    await submit();
    expect(openUpgrade).toHaveBeenCalled();
    expect(client.connectDirectus).not.toHaveBeenCalled();
  });

  it('disconnects, after asking', async () => {
    client.readDirectus.mockResolvedValue({ ok: true, configured: true, connection: READY });
    client.disconnectDirectus.mockResolvedValue({ ok: true });
    await render();
    await click(button('Disconnect'));
    await click(button('Disconnect', document.querySelector('[role="dialog"]')!));
    expect(client.disconnectDirectus).toHaveBeenCalledWith('b1');
    expect(toast.success).toHaveBeenCalledWith(
      'Directus disconnected. Revoke the token in Directus to stop it working.',
    );
  });

  it('has words for every reason the client names', () => {
    for (const text of Object.values(ERROR_TEXTS)) expect(text).toBeTruthy();
  });
});
