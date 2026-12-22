import { act, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../messages/en.json';
import { LEDGER_SETUP_CARD } from '@/lib/user-brand-state';

/**
 * Whether the Revenue ledger's ways to track revenue are hidden, for the
 * person on the brand: read from user_brand_state, changed at once, and put
 * back with a toast when it can't be kept.
 */

const actions = vi.hoisted(() => ({
  readUserBrandState: vi.fn(),
  hideCard: vi.fn(),
  showCard: vi.fn(),
}));
vi.mock('@/lib/actions/user-brand-state', () => actions);
const toastError = vi.hoisted(() => vi.fn());
vi.mock('sonner', () => ({ toast: { error: toastError } }));

const { useLedgerSetupHidden } = await import('./_use-ledger-setup-hidden');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const BRAND = '33333333-3333-3333-3333-333333333333';
let container: HTMLDivElement;
let root: Root;
let current: ReturnType<typeof useLedgerSetupHidden>;
const keep = (value: ReturnType<typeof useLedgerSetupHidden>) => {
  current = value;
};

function Probe() {
  const value = useLedgerSetupHidden(BRAND);
  useEffect(() => keep(value));
  return null;
}

async function render() {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <Probe />
      </NextIntlClientProvider>,
    );
  });
}

const state = (hidden: Record<string, string | null>) => ({ navSeen: {}, focus: [], hidden });

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  actions.readUserBrandState.mockReset().mockResolvedValue(state({}));
  actions.hideCard.mockReset().mockResolvedValue({ ok: true });
  actions.showCard.mockReset().mockResolvedValue({ ok: true });
  toastError.mockReset();
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

describe('useLedgerSetupHidden', () => {
  it('reads the person’s choice on the brand, unknown until it answers', async () => {
    let answer: (value: unknown) => void = () => {};
    actions.readUserBrandState.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    await render();
    expect(current.hidden).toBeNull();
    await act(async () => answer(state({ [LEDGER_SETUP_CARD]: null })));
    expect(actions.readUserBrandState).toHaveBeenCalledWith(BRAND);
    expect(current.hidden).toBe(true);
  });

  it('shows the ways when the choice can’t be read', async () => {
    actions.readUserBrandState.mockResolvedValue(null);
    await render();
    expect(current.hidden).toBe(false);
  });

  it('hides for good and shows again, at once', async () => {
    await render();
    await act(async () => current.hide());
    expect(actions.hideCard).toHaveBeenCalledWith(BRAND, LEDGER_SETUP_CARD, null);
    expect(current.hidden).toBe(true);
    await act(async () => current.show());
    expect(actions.showCard).toHaveBeenCalledWith(BRAND, LEDGER_SETUP_CARD);
    expect(current.hidden).toBe(false);
  });

  it('puts the ways back, with a toast, when hiding can’t be kept', async () => {
    actions.hideCard.mockResolvedValue({ ok: false, error: 'failed' });
    await render();
    await act(async () => current.hide());
    expect(current.hidden).toBe(false);
    expect(toastError).toHaveBeenCalledWith("Couldn't save that. Try again.");
  });
});
