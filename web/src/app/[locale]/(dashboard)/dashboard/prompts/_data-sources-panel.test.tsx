import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../messages/en.json';
import trMessages from '../../../../../../messages/tr.json';
import type { SuggestionSourceStates } from '@/lib/actions/integrations';
import { DataSourcesPanel } from './_data-sources-panel';

(
  globalThis as typeof globalThis & {
    IS_REACT_ACT_ENVIRONMENT: boolean;
  }
).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('@/i18n/navigation', () => ({
  Link: ({ children, ...props }: React.ComponentProps<'a'>) => <a {...props}>{children}</a>,
}));

const google = {
  configured: true,
  connected: true,
  mapped: true,
  firstDataAt: '2026-11-01T00:00:00.000Z',
  lastDataAt: '2026-11-30T00:00:00.000Z',
  property: 'sc-domain:example.com',
};

const states = (catalog?: SuggestionSourceStates['catalog']): SuggestionSourceStates => ({
  gsc: google,
  ga: google,
  dataForSeo: { configured: true },
  catalog,
});

let container: HTMLDivElement;
let root: Root;

async function render(value: SuggestionSourceStates, locale: 'en' | 'tr' = 'en') {
  await act(async () => {
    root.render(
      <NextIntlClientProvider
        locale={locale}
        messages={locale === 'tr' ? trMessages : messages}
        timeZone="UTC"
      >
        <DataSourcesPanel states={value} />
      </NextIntlClientProvider>,
    );
  });
}

const line = () => container.querySelector('[data-sources-line]')?.textContent;
const details = () =>
  container.querySelector<HTMLButtonElement>('button[aria-expanded]') ?? undefined;
async function openDetails() {
  if (details()?.getAttribute('aria-expanded') === 'false')
    await act(async () => details()!.click());
}
const catalogCard = () => container.querySelector('[data-source="catalog"]') ?? undefined;
const notConnected = { ...google, connected: false, mapped: false, firstDataAt: null };

beforeEach(() => {
  localStorage.clear();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('DataSourcesPanel — one line (topic suggestions mockup, 2026-12-11)', () => {
  it('names the sources that are on, and asks for none when all are', async () => {
    await render(states({ sellsOnline: true, connected: true, synced: true }));
    expect(line()).toBe(
      'Suggestions ready: from your AI answers, competitors, our search data, your catalog, your Search Console, and your GA4.',
    );
    expect(container.querySelector('a[href="/dashboard/settings?tab=integrations"]')).toBeNull();
    // The cards wait behind Details.
    expect(container.querySelector('[data-source]')).toBeNull();
  });

  it('asks for Search Console and GA4 while they are not connected, with Connect', async () => {
    await render({
      ...states({ sellsOnline: true, connected: true, synced: true }),
      gsc: notConnected,
      ga: notConnected,
    });
    expect(line()).toBe(
      "Suggestions ready: from your AI answers, competitors, our search data, and your catalog. Connect GSC and GA4 too; Ansvisor will also use your site's searches and visits to suggest.",
    );
    const connect = container.querySelector('a[href="/dashboard/settings?tab=integrations"]');
    expect(connect?.textContent).toBe('Connect');
  });

  it('asks only for the one missing, and leaves out a catalog not read yet', async () => {
    await render({
      ...states({ sellsOnline: true, connected: true, synced: false }),
      ga: { ...google, mapped: false },
    });
    expect(line()).toBe(
      "Suggestions ready: from your AI answers, competitors, our search data, and your Search Console. Connect GA4 too; Ansvisor will also use your site's visits to suggest.",
    );
  });

  it("reads as the owner's Turkish copy", async () => {
    await render(
      {
        ...states({ sellsOnline: true, connected: true, synced: true }),
        gsc: notConnected,
        ga: notConnected,
      },
      'tr',
    );
    expect(line()).toBe(
      "Öneriler hazır: AI cevaplarınızdan, rakiplerinizden, arama verimizden ve kataloğunuzdan geliyor. GSC ve GA4'ü de bağlayın; Ansvisor sitenize gelen aramalardan ve ziyaretlerden de yararlanarak öneri sunsun.",
    );
  });

  it('opens Details: the sources always on first, then those to connect', async () => {
    await render(states({ sellsOnline: true, connected: false, synced: false }));
    await openDetails();
    expect(details()!.getAttribute('aria-expanded')).toBe('true');
    const groups = [
      ...container.querySelectorAll(
        `[id="${details()!.getAttribute('aria-controls')}"] [data-source-group]`,
      ),
    ];
    // Side by side in one row, so the cards line up when they fit.
    expect(groups[0].parentElement).toBe(groups[1].parentElement);
    expect(
      groups.map((group) => ({
        title: group.querySelector('p')?.textContent,
        sources: [...group.querySelectorAll('[data-source]')].map((el) =>
          el.getAttribute('data-source'),
        ),
      })),
    ).toEqual([
      { title: 'Always on', sources: ['answers', 'dataforseo'] },
      { title: 'Add by connecting', sources: ['gsc', 'ga', 'catalog'] },
    ]);
    await act(async () => details()!.click());
    expect(container.querySelector('[data-source]')).toBeNull();
  });
});

describe('DataSourcesPanel — the product catalog', () => {
  it('shows no catalog card for a brand that does not sell online', async () => {
    await render(states({ sellsOnline: false, connected: false, synced: false }));
    await openDetails();
    expect(catalogCard()).toBeUndefined();
    await render(states(undefined));
    await openDetails();
    expect(catalogCard()).toBeUndefined();
  });

  it('offers Add feed, to the catalog panel, for a store without a catalog', async () => {
    await render(states({ sellsOnline: true, connected: false, synced: false }));
    await openDetails();
    const card = catalogCard()!;
    expect(card.textContent).toContain('buying questions');
    const link = card.querySelector('a')!;
    expect(link.textContent).toContain('Add feed');
    expect(link.getAttribute('href')).toBe(
      '/dashboard/settings/integrations?integration=product-catalog',
    );
  });

  it('says syncing until the catalog is read, then connected', async () => {
    await render(states({ sellsOnline: true, connected: true, synced: false }));
    await openDetails();
    expect(
      catalogCard()!.querySelector('[data-source-status]')!.getAttribute('data-source-status'),
    ).toBe('awaiting_data');
    await render(states({ sellsOnline: true, connected: true, synced: true }));
    const status = catalogCard()!.querySelector('[data-source-status]')!;
    expect(status.getAttribute('data-source-status')).toBe('feeding');
    expect(status.textContent).toContain('Connected');
  });
});
