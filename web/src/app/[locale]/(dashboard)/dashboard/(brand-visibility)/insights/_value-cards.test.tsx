import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../../messages/en.json';
import { ValueCards } from './_value-cards';

(
  globalThis as typeof globalThis & {
    IS_REACT_ACT_ENVIRONMENT: boolean;
  }
).IS_REACT_ACT_ENVIRONMENT = true;

const state = vi.hoisted(() => ({
  readUserBrandState: vi.fn(),
  hideCard: vi.fn(),
  showCard: vi.fn(),
}));
vi.mock('@/lib/actions/user-brand-state', () => state);
vi.mock('@/lib/visibility-reads', () => ({
  getThisMonthWork: vi.fn(),
  readUserBrandState: state.readUserBrandState,
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('./_this-month-card', () => ({
  ThisMonthCard: ({ onHide }: { onHide?: () => void }) => (
    <button type="button" onClick={onHide}>
      HIDE THIS MONTH
    </button>
  ),
}));
vi.mock('./_earned-card', () => ({
  EarnedCard: ({ onHide }: { onHide?: () => void }) => (
    <button type="button" onClick={onHide}>
      HIDE EARNED
    </button>
  ),
}));

// The jsdom here has no localStorage: a small one in memory.
vi.hoisted(() => {
  const memory = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (k: string) => memory.get(k) ?? null,
      setItem: (k: string, v: string) => void memory.set(k, v),
      removeItem: (k: string) => void memory.delete(k),
      clear: () => memory.clear(),
    },
  });
});

const BRAND = '11111111-1111-4111-8111-111111111111';
let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  localStorage.clear();
  state.readUserBrandState.mockResolvedValue({ navSeen: {}, focus: [], hidden: {} });
  state.hideCard.mockResolvedValue({ ok: true });
  state.showCard.mockResolvedValue({ ok: true });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.clearAllMocks();
});

async function render(startHidden = false) {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <ValueCards brandId={BRAND} brandName="Acme" createdAt={null} startHidden={startHidden} />
      </NextIntlClientProvider>,
    );
  });
}

const button = (text: string) =>
  [...container.querySelectorAll('button')].find((b) => b.textContent === text)!;

describe('ValueCards', () => {
  it('shows both cards when none is hidden', async () => {
    await render();
    expect(container.textContent).toContain('HIDE THIS MONTH');
    expect(container.textContent).toContain('HIDE EARNED');
    expect(container.textContent).not.toContain('Hidden:');
  });

  it('hides a card for the person on the brand, and Show brings it back', async () => {
    await render();
    await act(async () => button('HIDE EARNED').click());
    expect(state.hideCard).toHaveBeenCalledWith(BRAND, 'earned-card', null);
    expect(container.textContent).not.toContain('HIDE EARNED');
    expect(container.textContent).toContain('HIDE THIS MONTH');
    expect(container.textContent).toContain('Hidden: What we earned you');

    await act(async () => button('Show').click());
    expect(state.showCard).toHaveBeenCalledWith(BRAND, 'earned-card');
    expect(container.textContent).toContain('HIDE EARNED');
    expect(container.textContent).not.toContain('Hidden:');
  });

  it('keeps what the server says is hidden, both cards in one line', async () => {
    state.readUserBrandState.mockResolvedValue({
      navSeen: {},
      focus: [],
      hidden: { 'this-month-card': null, 'earned-card': null },
    });
    await render();
    expect(container.textContent).not.toContain('HIDE THIS MONTH');
    expect(container.textContent).not.toContain('HIDE EARNED');
    expect(container.textContent).toContain(
      'Hidden: Ansvisor this month for you · What we earned you',
    );
    // Wrapped between words on a narrow page, never cut (owner, 24 Dec 2026).
    const line = container.querySelector('[data-slot="value-cards-hidden"]')!;
    expect(line.className).toContain('break-words');
    expect(line.className).not.toContain('truncate');
  });

  it('puts the card back when hiding does not save', async () => {
    state.hideCard.mockResolvedValue({ ok: false, error: 'failed' });
    await render();
    await act(async () => button('HIDE THIS MONTH').click());
    expect(container.textContent).toContain('HIDE THIS MONTH');
    expect(container.textContent).not.toContain('Hidden:');
  });
});

describe("ValueCards at the top, past a brand's first days", () => {
  it('starts as one hidden line, and Show keeps both open', async () => {
    await render(true);
    expect(container.textContent).not.toContain('HIDE THIS MONTH');
    expect(container.textContent).toContain(
      'Hidden: Ansvisor this month for you · What we earned you',
    );

    await act(async () => button('Show').click());
    expect(state.hideCard).toHaveBeenCalledWith(BRAND, 'this-month-card-open', null);
    expect(state.hideCard).toHaveBeenCalledWith(BRAND, 'earned-card-open', null);
    expect(container.textContent).toContain('HIDE THIS MONTH');
    expect(container.textContent).toContain('HIDE EARNED');
  });

  it('shows a card kept open, and Hide drops the open key', async () => {
    state.readUserBrandState.mockResolvedValue({
      navSeen: {},
      focus: [],
      hidden: { 'earned-card-open': null },
    });
    await render(true);
    expect(container.textContent).toContain('HIDE EARNED');
    expect(container.textContent).not.toContain('HIDE THIS MONTH');

    await act(async () => button('HIDE EARNED').click());
    expect(state.showCard).toHaveBeenCalledWith(BRAND, 'earned-card-open');
    expect(container.textContent).not.toContain('HIDE EARNED');
  });

  it('keeps a card hidden for good hidden, even when kept open', async () => {
    state.readUserBrandState.mockResolvedValue({
      navSeen: {},
      focus: [],
      hidden: { 'earned-card': null, 'earned-card-open': null },
    });
    await render(true);
    expect(container.textContent).not.toContain('HIDE EARNED');
  });
});
