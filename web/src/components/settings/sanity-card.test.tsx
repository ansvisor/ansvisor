import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import { IntegrationReportContext, type IntegrationReport } from './integration-status';
import type { SanityConnection, SanityError, SanityType } from '@/lib/sanity-client';

const client = vi.hoisted(() => ({
  readSanity: vi.fn(),
  connectSanity: vi.fn(),
  listSanityTypes: vi.fn(),
  readSanityType: vi.fn(),
  saveSanitySettings: vi.fn(),
  disconnectSanity: vi.fn(),
}));
vi.mock('@/lib/sanity-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/sanity-client')>()),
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

const { SanityCard } = await import('./sanity-card');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

/**
 * Settings › Integrations › Sanity (Send to CMS #2160; 00738): a brand's
 * project, dataset and API token, then the document type and fields pages go to.
 */

// Every reason the client names has its words: a missing one fails typecheck.
const ERROR_TEXTS: Record<Exclude<SanityError, 'subscription'>, string> = messages.settings.sanity
  .errors;

const TOKEN = `sk${'a1B2c3D4'.repeat(20)}`;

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
const CONNECTED: SanityConnection = {
  status: 'connected',
  projectId: 'abc12345',
  dataset: 'production',
  typeId: null,
  fields: NO_FIELDS,
  bodyFormat: 'blocks',
  liveUrl: null,
  connectedAt: '2026-12-27T10:00:00Z',
  updatedAt: '2026-12-27T10:00:00Z',
};
const READY: SanityConnection = {
  ...CONNECTED,
  typeId: 'post',
  fields: { ...NO_FIELDS, title: 'title', body: 'body' },
  liveUrl: 'https://acme.example/blog/{slug}',
};
const POST: SanityType = {
  id: 'post',
  fields: [
    { id: 'body', type: 'blocks' },
    { id: 'mainImage', type: 'other' },
    { id: 'slug', type: 'slug' },
    { id: 'summary', type: 'text' },
    { id: 'title', type: 'text' },
  ],
};
const LIVE = 'https://acme.example/blog/{slug}';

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
          <SanityCard />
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
const type = (label: string, value: string) => typeIn(field(label), value);
async function typeIn(input: HTMLInputElement, value: string) {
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
  client.readSanity.mockResolvedValue({ ok: true, configured: true, connection: null });
  client.listSanityTypes.mockResolvedValue({ ok: true, types: ['author', 'post'] });
  client.readSanityType.mockResolvedValue({ ok: true, type: POST });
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

describe('SanityCard', () => {
  it('reports its state to its card on Settings › Integrations', async () => {
    await render();
    expect(reported).toEqual({ state: 'not_connected', label: null, meta: null });
    client.readSanity.mockResolvedValue({ ok: true, configured: true, connection: CONNECTED });
    await remount();
    expect(reported).toEqual({ state: 'attention', label: 'Pick a document type', meta: null });
    client.readSanity.mockResolvedValue({ ok: true, configured: true, connection: READY });
    await remount();
    expect(reported).toEqual({ state: 'connected', label: null, meta: 'abc12345/production' });
    client.readSanity.mockResolvedValue({
      ok: true,
      configured: true,
      connection: { ...READY, status: 'auth_failed' },
    });
    await remount();
    expect(reported).toEqual({ state: 'attention', label: 'Token refused', meta: null });
  });

  it('says so on a server that can’t keep a token', async () => {
    client.readSanity.mockResolvedValue({ ok: true, configured: false, connection: null });
    await render();
    expect(reported).toMatchObject({ state: 'not_configured' });
    expect(container.querySelector('form')).toBeNull();
  });

  it('connects a dataset with its token, sent once and cleared', async () => {
    client.connectSanity.mockResolvedValue({ ok: true, connection: CONNECTED });
    await render();
    await type('Project ID', ' abc12345 ');
    expect(field('Dataset').value).toBe('production');
    await type('API token', ` ${TOKEN} `);
    await submit();
    expect(client.connectSanity).toHaveBeenCalledWith('b1', {
      projectId: 'abc12345',
      dataset: 'production',
      token: TOKEN,
    });
    expect(toast.success).toHaveBeenCalledWith('Sanity connected. Pick where pages go.');
    expect(container.textContent).toContain('Where pages go');
    expect(container.innerHTML).not.toContain(TOKEN);
    expect(flows().map(([event]) => event)).toEqual(['flow_started', 'flow_completed']);
  });

  it('says a token in the wrong shape before sending it, and Sanity’s refusal after', async () => {
    await render();
    await type('Project ID', 'abc12345');
    await type('API token', 'secret-123');
    expect(container.textContent).toContain("That doesn't look like an API token");
    expect(button('Connect')!.disabled).toBe(true);
    client.connectSanity.mockResolvedValue({ ok: false, code: 'not_found' });
    await type('API token', TOKEN);
    await submit();
    expect(toast.error).toHaveBeenCalledWith(ERROR_TEXTS.not_found);
  });

  it('picks a document type, guesses its fields, and saves where pages go', async () => {
    client.readSanity.mockResolvedValue({ ok: true, configured: true, connection: CONNECTED });
    client.saveSanitySettings.mockResolvedValue({ ok: true, connection: READY });
    await render();
    expect(button('Save')!.disabled).toBe(true);
    await pick(selects()[0], 'post');
    expect(client.readSanityType).toHaveBeenCalledWith('b1', 'post');
    // Type, then title, body, slug, excerpt, meta title, meta description, structured data.
    expect(selects().map((s) => s.value)).toEqual([
      'post',
      'title',
      'body',
      'slug',
      'summary',
      '__none',
      '__none',
      '__none',
    ]);
    // Only fields of a kind each part can take are offered, and one typed by name.
    expect([...selects()[1].options].map((o) => o.value)).toEqual([
      '',
      'summary',
      'title',
      '__other',
    ]);
    // A field empty in every document is typed.
    await pick(selects()[5], '__other');
    const named = container.querySelector<HTMLInputElement>(
      '[aria-label="Meta title: Field name"]',
    );
    await typeIn(named!, 'seoTitle');
    await type('Live address', LIVE);
    await click(button('Save'));
    expect(client.saveSanitySettings).toHaveBeenCalledWith('b1', {
      typeId: 'post',
      fields: {
        ...NO_FIELDS,
        title: 'title',
        body: 'body',
        slug: 'slug',
        excerpt: 'summary',
        metaTitle: 'seoTitle',
      },
      bodyFormat: 'blocks',
      liveUrl: LIVE,
    });
    expect(toast.success).toHaveBeenCalledWith('Sanity settings saved');
    expect(container.textContent).toContain(
      'Pages go to abc12345/production as draft post documents.',
    );
  });

  it('takes a type without documents by name, its fields typed and the body’s format asked', async () => {
    client.readSanity.mockResolvedValue({ ok: true, configured: true, connection: CONNECTED });
    client.listSanityTypes.mockResolvedValue({ ok: true, types: [] });
    client.readSanityType.mockResolvedValue({ ok: true, type: { id: 'article', fields: [] } });
    client.saveSanitySettings.mockResolvedValue({ ok: false, code: 'no_access' });
    await render();
    expect(selects()).toHaveLength(0);
    await type('Name of the document type', ' article ');
    await submit();
    expect(client.readSanityType).toHaveBeenCalledWith('b1', 'article');
    expect(container.textContent).toContain('No document of this type yet');
    await type('Title', 'title');
    await type('Body', 'content');
    await pick(selects()[0], 'text');
    await type('Live address', LIVE);
    await click(button('Save'));
    expect(client.saveSanitySettings).toHaveBeenCalledWith(
      'b1',
      expect.objectContaining({
        typeId: 'article',
        fields: { ...NO_FIELDS, title: 'title', body: 'content' },
        bodyFormat: 'text',
      }),
    );
    expect(toast.error).toHaveBeenCalledWith(ERROR_TEXTS.no_access);
  });

  it('shows a saved field no document fills as typed', async () => {
    client.readSanity.mockResolvedValue({
      ok: true,
      configured: true,
      connection: { ...READY, fields: { ...READY.fields, metaTitle: 'seoTitle' } },
    });
    await render();
    expect(selects()[0].value).toBe('post');
    expect(
      container.querySelector<HTMLInputElement>('[aria-label="Meta title: Field name"]')!.value,
    ).toBe('seoTitle');
  });

  it('won’t save one field for two parts', async () => {
    client.readSanity.mockResolvedValue({ ok: true, configured: true, connection: READY });
    await render();
    await pick(selects()[4], 'title');
    expect(container.textContent).toContain('Each field can take one part of the page only.');
    expect(button('Save')!.disabled).toBe(true);
  });

  it('keeps the fields of the type picked last when an earlier answer comes late', async () => {
    client.readSanity.mockResolvedValue({ ok: true, configured: true, connection: CONNECTED });
    let late: (value: unknown) => void = () => {};
    client.readSanityType.mockImplementation((_brand: string, name: string) =>
      name === 'author'
        ? new Promise((resolve) => {
            late = resolve;
          })
        : Promise.resolve({ ok: true, type: POST }),
    );
    await render();
    await pick(selects()[0], 'author');
    await pick(selects()[0], 'post');
    await act(async () => late({ ok: true, type: { id: 'author', fields: [] } }));
    expect(selects()[0].value).toBe('post');
    expect(selects()[1].value).toBe('title');
  });

  it('shows members the state without a form', async () => {
    role.canManage = false;
    client.readSanity.mockResolvedValue({ ok: true, configured: true, connection: CONNECTED });
    await render();
    expect(container.querySelector('form')).toBeNull();
    expect(container.textContent).toContain(
      'an admin or manager still has to pick the document type',
    );
    expect(client.listSanityTypes).not.toHaveBeenCalled();
  });

  it('opens the upgrade dialog in a read-only workspace instead of connecting', async () => {
    gate.isLocked = true;
    await render();
    await type('Project ID', 'abc12345');
    await type('API token', TOKEN);
    await submit();
    expect(openUpgrade).toHaveBeenCalled();
    expect(client.connectSanity).not.toHaveBeenCalled();
  });

  it('disconnects, after asking', async () => {
    client.readSanity.mockResolvedValue({ ok: true, configured: true, connection: READY });
    client.disconnectSanity.mockResolvedValue({ ok: true });
    await render();
    await click(button('Disconnect'));
    await click(button('Disconnect', document.querySelector('[role="dialog"]')!));
    expect(client.disconnectSanity).toHaveBeenCalledWith('b1');
    expect(toast.success).toHaveBeenCalledWith(
      'Sanity disconnected. Revoke the token in Sanity to stop it working.',
    );
  });

  it('has words for every reason the client names', () => {
    for (const text of Object.values(ERROR_TEXTS)) expect(text).toBeTruthy();
  });
});
