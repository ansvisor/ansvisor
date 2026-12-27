import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import { IntegrationReportContext, type IntegrationReport } from './integration-status';
import type {
  PayloadCmsCollection,
  PayloadCmsConnection,
  PayloadCmsError,
} from '@/lib/payload-cms-client';

const client = vi.hoisted(() => ({
  readPayloadCms: vi.fn(),
  connectPayloadCms: vi.fn(),
  listPayloadCmsCollections: vi.fn(),
  readPayloadCmsCollection: vi.fn(),
  savePayloadCmsSettings: vi.fn(),
  disconnectPayloadCms: vi.fn(),
}));
vi.mock('@/lib/payload-cms-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/payload-cms-client')>()),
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

const { PayloadCmsCard } = await import('./payload-cms-card');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

/**
 * Settings › Integrations › Payload (Send to CMS #2162; 00737): a brand's
 * site and API key, then the collection and fields pages go to.
 */

// Every reason the client names has its words: a missing one fails typecheck.
const ERROR_TEXTS: Record<Exclude<PayloadCmsError, 'subscription'>, string> = messages.settings
  .payload.errors;

const KEY = 'a1b2c3d4-e5f6-4a1b-8c2d-3e4f5a6b7c8d';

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
const CONNECTED: PayloadCmsConnection = {
  status: 'connected',
  siteUrl: 'https://acme.example',
  siteName: 'acme.example',
  usersSlug: 'users',
  collectionId: null,
  fields: NO_FIELDS,
  liveUrl: null,
  connectedAt: '2026-12-26T10:00:00Z',
  updatedAt: '2026-12-26T10:00:00Z',
};
const READY: PayloadCmsConnection = {
  ...CONNECTED,
  collectionId: 'posts',
  fields: { ...NO_FIELDS, title: 'title', body: 'content' },
  liveUrl: 'https://acme.example/blog/{slug}',
};
const POSTS: PayloadCmsCollection = {
  id: 'posts',
  fields: [
    { id: 'title', type: 'text' },
    { id: 'content', type: 'richtext' },
    { id: 'slug', type: 'text' },
    { id: 'meta.title', type: 'text' },
    { id: 'structuredData', type: 'unknown' },
  ],
};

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
          <PayloadCmsCard />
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
/** Sends the form the button is in. */
const submit = async (label = 'Connect') => {
  await act(async () => {
    button(label)!
      .closest('form')!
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
  client.readPayloadCms.mockResolvedValue({ ok: true, configured: true, connection: null });
  client.listPayloadCmsCollections.mockResolvedValue({
    ok: true,
    collections: [{ id: 'posts' }, { id: 'notes' }],
  });
  client.readPayloadCmsCollection.mockResolvedValue({ ok: true, collection: POSTS });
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

const connected = (connection: PayloadCmsConnection) =>
  client.readPayloadCms.mockResolvedValue({ ok: true, configured: true, connection });

describe('PayloadCmsCard', () => {
  it('reports its state to its card on Settings › Integrations', async () => {
    await render();
    expect(reported).toEqual({ state: 'not_connected', label: null, meta: null });
    connected(CONNECTED);
    await remount();
    expect(reported).toEqual({ state: 'attention', label: 'Pick a collection', meta: null });
    connected(READY);
    await remount();
    expect(reported).toEqual({ state: 'connected', label: null, meta: 'acme.example' });
    connected({ ...READY, status: 'auth_failed' });
    await remount();
    expect(reported).toEqual({ state: 'attention', label: 'Key refused', meta: null });
  });

  it('says so on a server that can’t keep a key', async () => {
    client.readPayloadCms.mockResolvedValue({ ok: true, configured: false, connection: null });
    await render();
    expect(reported).toMatchObject({ state: 'not_configured' });
    expect(container.querySelector('form')).toBeNull();
  });

  it('connects a site with a user’s key, sent once and cleared', async () => {
    client.connectPayloadCms.mockResolvedValue({ ok: true, connection: CONNECTED });
    await render();
    expect(field('Users collection').value).toBe('users');
    await type('Payload address', ' acme.example/admin ');
    await type('API key', ` ${KEY} `);
    await type('Users collection', ' admins ');
    await submit();
    expect(client.connectPayloadCms).toHaveBeenCalledWith('b1', {
      siteUrl: 'acme.example/admin',
      usersSlug: 'admins',
      key: KEY,
    });
    expect(toast.success).toHaveBeenCalledWith('Payload connected. Pick where pages go.');
    expect(container.textContent).toContain('Where pages go');
    expect(container.innerHTML).not.toContain(KEY);
    expect(flows().map(([event]) => event)).toEqual(['flow_started', 'flow_completed']);
  });

  it('says a key in the wrong shape before sending it, and Payload’s refusal after', async () => {
    await render();
    await type('Payload address', 'acme.example');
    await type('API key', 'secret-123');
    expect(container.textContent).toContain("That doesn't look like an API key");
    expect(button('Connect')!.disabled).toBe(true);
    client.connectPayloadCms.mockResolvedValue({ ok: false, code: 'no_users' });
    await type('API key', KEY);
    await submit();
    expect(toast.error).toHaveBeenCalledWith(ERROR_TEXTS.no_users);
  });

  it('picks a collection, guesses its fields, and saves where pages go', async () => {
    connected(CONNECTED);
    client.savePayloadCmsSettings.mockResolvedValue({ ok: true, connection: READY });
    await render();
    expect(client.readPayloadCmsCollection).not.toHaveBeenCalled();
    expect(button('Save')!.disabled).toBe(true);
    await pick(selects()[0], 'posts');
    expect(client.readPayloadCmsCollection).toHaveBeenCalledWith('b1', 'posts', []);
    // Collection, then title, body, slug, excerpt, meta title, meta description, structured data.
    expect(selects().map((s) => s.value)).toEqual([
      'posts',
      'title',
      'content',
      'slug',
      '__none',
      'meta.title',
      '__none',
      'structuredData',
    ]);
    // Only fields of a kind each part can take are offered.
    expect([...selects()[1].options].map((o) => o.value)).toEqual([
      '',
      'title',
      'slug',
      'meta.title',
    ]);
    await type('Live address', 'https://acme.example/blog/{slug}');
    await click(button('Save'));
    expect(client.savePayloadCmsSettings).toHaveBeenCalledWith('b1', {
      collectionId: 'posts',
      fields: {
        ...NO_FIELDS,
        title: 'title',
        body: 'content',
        slug: 'slug',
        metaTitle: 'meta.title',
        jsonLd: 'structuredData',
      },
      liveUrl: 'https://acme.example/blog/{slug}',
    });
    expect(toast.success).toHaveBeenCalledWith('Payload settings saved');
    expect(container.textContent).toContain('Pages go to acme.example as draft posts entries.');
  });

  it('won’t take a collection Payload would publish from, and says how to change that', async () => {
    connected(CONNECTED);
    for (const code of ['no_drafts', 'unverified'] as const) {
      client.readPayloadCmsCollection.mockResolvedValue({ ok: false, code });
      await remount();
      await pick(selects()[0], 'notes');
      await type('Live address', 'https://acme.example/blog/{slug}');
      expect(container.querySelector('[role="alert"]')!.textContent).toBe(ERROR_TEXTS[code]);
      expect(selects()).toHaveLength(1);
      expect(button('Save')!.disabled).toBe(true);
    }
  });

  it('keeps the last collection picked when an earlier answer comes late', async () => {
    connected(CONNECTED);
    await render();
    let late: (value: unknown) => void = () => {};
    client.readPayloadCmsCollection.mockReturnValueOnce(new Promise((done) => (late = done)));
    await pick(selects()[0], 'notes');
    await pick(selects()[0], 'posts');
    await act(async () => late({ ok: false, code: 'no_drafts' }));
    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(selects()).toHaveLength(8);
  });

  it('takes a typed slug when Payload doesn’t list its collections', async () => {
    connected(CONNECTED);
    client.listPayloadCmsCollections.mockResolvedValue({ ok: true, collections: null });
    client.readPayloadCmsCollection.mockResolvedValueOnce({ ok: false, code: 'not_found' });
    await render();
    expect(selects()).toHaveLength(0);
    await type('Slug of the collection', ' posts ');
    await submit('Check');
    expect(container.querySelector('[role="alert"]')!.textContent).toBe(ERROR_TEXTS.not_found);
    await submit('Check');
    expect(client.readPayloadCmsCollection).toHaveBeenLastCalledWith('b1', 'posts', []);
    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(
      selects()
        .map((s) => s.value)
        .slice(0, 2),
    ).toEqual(['title', 'content']);
  });

  it('adds a field by its name, and says when the collection hasn’t it', async () => {
    connected(READY);
    await render();
    // The fields saved are asked for by name: they may not be among the usual ones.
    expect(client.readPayloadCmsCollection).toHaveBeenCalledWith('b1', 'posts', [
      'title',
      'content',
    ]);
    client.readPayloadCmsCollection.mockResolvedValueOnce({ ok: false, code: 'no_field' });
    await type('Field not listed?', 'leed');
    await submit('Add');
    expect(toast.error).toHaveBeenCalledWith(ERROR_TEXTS.no_field);
    client.readPayloadCmsCollection.mockResolvedValueOnce({
      ok: true,
      collection: { ...POSTS, fields: [{ id: 'hero.lead', type: 'text' }, ...POSTS.fields] },
    });
    await type('Field not listed?', ' hero.lead ');
    await submit('Add');
    expect(client.readPayloadCmsCollection).toHaveBeenLastCalledWith('b1', 'posts', [
      'title',
      'content',
      'hero.lead',
    ]);
    expect([...selects()[4].options].map((o) => o.value)).toContain('hero.lead');
    expect(selects()[1].value).toBe('title');
  });

  it('shows a saved field gone since, with the others still there to pick', async () => {
    connected({ ...READY, fields: { ...READY.fields, excerpt: 'lead' } });
    client.readPayloadCmsCollection.mockResolvedValueOnce({ ok: false, code: 'no_field' });
    await render();
    expect(container.querySelector('[role="alert"]')!.textContent).toBe(ERROR_TEXTS.no_field);
    expect(selects().map((s) => s.value)).toEqual([
      'posts',
      'title',
      'content',
      '__none',
      '__none',
      '__none',
      '__none',
      '__none',
    ]);
  });

  it('shows members the state without a form', async () => {
    role.canManage = false;
    connected(CONNECTED);
    await render();
    expect(container.querySelector('form')).toBeNull();
    expect(container.textContent).toContain('an admin or manager still has to pick the collection');
    expect(client.listPayloadCmsCollections).not.toHaveBeenCalled();
  });

  it('opens the upgrade dialog in a read-only workspace instead of connecting', async () => {
    gate.isLocked = true;
    await render();
    await type('Payload address', 'acme.example');
    await type('API key', KEY);
    await submit();
    expect(openUpgrade).toHaveBeenCalled();
    expect(client.connectPayloadCms).not.toHaveBeenCalled();
  });

  it('disconnects, after asking', async () => {
    connected(READY);
    client.disconnectPayloadCms.mockResolvedValue({ ok: true });
    await render();
    await click(button('Disconnect'));
    await click(button('Disconnect', document.querySelector('[role="dialog"]')!));
    expect(client.disconnectPayloadCms).toHaveBeenCalledWith('b1');
    expect(toast.success).toHaveBeenCalledWith(messages.settings.payload.disconnected);
  });

  it('has words for every reason the client names', () => {
    for (const text of Object.values(ERROR_TEXTS)) expect(text).toBeTruthy();
  });
});
