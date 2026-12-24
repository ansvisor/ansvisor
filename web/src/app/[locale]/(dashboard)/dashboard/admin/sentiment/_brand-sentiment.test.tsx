import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../../messages/en.json';
import type { StaffSentimentBrand } from '@/lib/staff-brand-sentiment';

/**
 * Sentiment by brand on the staff's Sentiment page (00622): the brands with
 * sentiment off, a search by name, and Turn off or Turn on, after which the
 * page is read again.
 */

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const actions = vi.hoisted(() => ({
  searchSentimentBrands: vi.fn(),
  setBrandSentiment: vi.fn(),
}));
vi.mock('@/lib/actions/staff-brand-sentiment', () => actions);
const router = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock('@/i18n/navigation', () => ({ useRouter: () => router }));

const { BrandSentiment } = await import('./_brand-sentiment');

const brand = (extra: Partial<StaffSentimentBrand> = {}): StaffSentimentBrand => ({
  id: 'b1',
  name: 'Example Brand',
  organizationName: 'Example Workspace',
  sentimentEnabled: true,
  ...extra,
});

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  actions.searchSentimentBrands.mockReset();
  actions.setBrandSentiment.mockReset().mockResolvedValue({ ok: true });
  router.refresh.mockReset();
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function draw(offBrands: StaffSentimentBrand[]) {
  act(() =>
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <BrandSentiment offBrands={offBrands} />
      </NextIntlClientProvider>,
    ),
  );
}

const button = (name: string) => {
  const found = [...container.querySelectorAll('button')].filter(
    (b) => b.textContent?.trim() === name,
  );
  if (!found.length) throw new Error(`no button ${name}`);
  return found[0];
};

function type(value: string) {
  const input = container.querySelector<HTMLInputElement>('#sentiment-brand-search')!;
  act(() => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    set.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

describe('BrandSentiment', () => {
  it('lists the brands with sentiment off, or says every brand has it on', () => {
    draw([]);
    expect(container.textContent).toContain('Every brand has sentiment on.');

    draw([brand({ id: 'b2', name: 'Off Brand', sentimentEnabled: false })]);
    const table = container.querySelector('table[aria-label="Sentiment off"]')!;
    expect(table.textContent).toContain('Off Brand');
    expect(table.textContent).toContain('Example Workspace');
    expect(table.textContent).toContain('Off');
    expect(table.textContent).toContain('Turn on');
  });

  it('searches only with two letters or more', async () => {
    draw([]);
    type('e');
    expect(button('Search').hasAttribute('disabled')).toBe(true);

    actions.searchSentimentBrands.mockResolvedValue([]);
    type('ex');
    await act(async () => button('Search').click());
    expect(actions.searchSentimentBrands).toHaveBeenCalledWith('ex');
    expect(container.textContent).toContain('No brand has that in its name.');
  });

  it('turns a found brand’s sentiment off, says so and reads the page again', async () => {
    draw([]);
    actions.searchSentimentBrands.mockResolvedValue([brand()]);
    type('example');
    await act(async () => button('Search').click());

    await act(async () => button('Turn off').click());
    expect(actions.setBrandSentiment).toHaveBeenCalledWith('b1', false);
    expect(container.textContent).toContain('Sentiment is off for Example Brand.');
    expect(router.refresh).toHaveBeenCalled();
    // The found brand now offers Turn on.
    expect(button('Turn on')).toBeTruthy();
  });

  it('says when the change failed', async () => {
    actions.setBrandSentiment.mockResolvedValue({ ok: false, reason: 'not_found' });
    draw([brand({ sentimentEnabled: false })]);
    await act(async () => button('Turn on').click());
    expect(container.querySelector('[role="alert"]')!.textContent).toBe(
      "That didn't work. Try again.",
    );
    expect(router.refresh).not.toHaveBeenCalled();
  });
});
