import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../messages/en.json';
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

async function render(value: SuggestionSourceStates) {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <DataSourcesPanel states={value} />
      </NextIntlClientProvider>,
    );
  });
}

const catalogCard = () =>
  [...container.querySelectorAll('div.rounded-lg.border.bg-card')].find((card) =>
    card.textContent?.includes('Product catalog'),
  );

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

describe('DataSourcesPanel — the product catalog', () => {
  it('shows no catalog card for a brand that does not sell online', async () => {
    await render(states({ sellsOnline: false, connected: false, synced: false }));
    expect(catalogCard()).toBeUndefined();
    await render(states(undefined));
    expect(catalogCard()).toBeUndefined();
  });

  it('offers Add feed, to the catalog panel, for a store without a catalog', async () => {
    await render(states({ sellsOnline: true, connected: false, synced: false }));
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
    expect(
      catalogCard()!.querySelector('[data-source-status]')!.getAttribute('data-source-status'),
    ).toBe('awaiting_data');
    await render(states({ sellsOnline: true, connected: true, synced: true }));
    const status = catalogCard()!.querySelector('[data-source-status]')!;
    expect(status.getAttribute('data-source-status')).toBe('feeding');
    expect(status.textContent).toContain('Connected');
  });
});
