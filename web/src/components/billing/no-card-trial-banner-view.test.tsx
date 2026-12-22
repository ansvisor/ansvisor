import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';

/**
 * The trial band (00582) with the hybrid trial (00655): the offer and
 * Unlock while the extension is unused, green once extended, amber in the
 * 3 days before the charge.
 */

const plan = vi.hoisted(() => ({ value: {} as Record<string, unknown> }));
vi.mock('@/components/providers/plan-provider', () => ({ usePlanContext: () => plan.value }));
vi.mock('@/hooks/use-user-role', () => ({ useUserRole: () => ({ canAdmin: true }) }));
vi.mock('@/stores/use-brand-store', () => ({
  useBrandStore: (pick: (s: { loaded: boolean }) => unknown) => pick({ loaded: true }),
}));
vi.mock('@/lib/demo/demo-brand', () => ({ isDemoSelected: () => false }));
vi.mock('sonner', () => ({ toast: { error: vi.fn() } }));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, ...props }: { href: string } & Record<string, unknown>) => (
    <a href={href} {...props} />
  ),
}));

const { NoCardTrialBanner } = await import('./no-card-trial-banner');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const DAY = 24 * 60 * 60 * 1000;
let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

async function render(context: Record<string, unknown>) {
  plan.value = {
    noCardTrial: true,
    trialCardSaved: false,
    trialExtended: false,
    trialPlan: 'growth',
    subscriptionActive: true,
    promptPlatformIds: ['chatgpt-web', 'gemini-web', 'google-aio'],
    ...context,
  };
  await act(async () =>
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <NoCardTrialBanner />
      </NextIntlClientProvider>,
    ),
  );
}

const band = () => document.querySelector<HTMLElement>('[data-slot="no-card-trial-banner"]')!;
const buttons = () => [...band().querySelectorAll('button, a')].map((el) => el.textContent);

describe('NoCardTrialBanner', () => {
  it('offers the 7 more days with Unlock, next to Start your plan', async () => {
    await render({ trialEndsAt: new Date(Date.now() + 5 * DAY - 1000).toISOString() });
    expect(band().textContent).toContain('Free trial · 5 days left');
    expect(band().textContent).toContain(
      'Add a card for 7 more days and up to 50 prompts on every platform of your plan, $0 today.',
    );
    expect(buttons()).toEqual(['Unlock', 'Start your plan']);
  });

  it('turns green once extended: days left, new limits, when the plan starts; no Unlock', async () => {
    await render({
      trialExtended: true,
      trialCardSaved: true,
      trialEndsAt: new Date(Date.now() + 12 * DAY - 1000).toISOString(),
    });
    expect(band().dataset.tone).toBe('extended');
    expect(band().textContent).toContain(
      'Trial extended · 12 days left · tracking up to 50 prompts on 5 platforms. Growth starts on',
    );
    expect(buttons()).toEqual(['Manage']);
  });

  it('turns amber 3 days before the charge', async () => {
    await render({
      trialExtended: true,
      trialCardSaved: true,
      trialPlan: 'starter',
      trialEndsAt: new Date(Date.now() + 3 * DAY - 1000).toISOString(),
    });
    expect(band().dataset.tone).toBe('charge');
    expect(band().textContent).toContain('Starter starts in 3 days');
    expect(band().textContent).toContain('Nothing to do to keep tracking.');
  });
});
