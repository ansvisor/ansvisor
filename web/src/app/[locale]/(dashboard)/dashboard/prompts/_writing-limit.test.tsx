import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../messages/en.json';

/** The month's allowance of prompts AI writes: its line, and what is said once it is used. */

const getWritingUsage = vi.hoisted(() => vi.fn());
vi.mock('@/lib/actions/prompt-suggestions', () => ({ getWritingUsage }));
const toast = vi.hoisted(() => ({ error: vi.fn() }));
vi.mock('sonner', () => ({ toast }));
const role = vi.hoisted(() => ({ canAdmin: true }));
vi.mock('@/hooks/use-user-role', () => ({ useUserRole: () => role }));
const plan = vi.hoisted(() => ({
  planId: 'starter',
  noCardTrial: false,
  trialEndsAt: null as string | null,
  trialExtended: false,
}));
vi.mock('@/components/providers/plan-provider', () => ({ usePlanContext: () => plan }));
vi.mock('@/components/settings/plan-features', () => ({ usePlanFeatures: () => () => [] }));
vi.mock('@/lib/analytics', () => ({ track: vi.fn() }));
vi.mock('@/lib/friction-events', () => ({ useUpgradeWallShown: vi.fn() }));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));

const { WritingLimitLine, WritingLimitProvider, useWritingLimitState } =
  await import('./_writing-limit');

let container: HTMLDivElement;
let root: Root;
let refuse: (failure: unknown) => boolean;

function Card({ asked }: { asked: number }) {
  const { limit, dialog } = useWritingLimitState('b1');
  return (
    <WritingLimitProvider value={limit}>
      <WritingLimitLine asked={asked} read />
      <button onClick={() => (refuse = limit.refused)}>ask</button>
      {dialog}
    </WritingLimitProvider>
  );
}
const render = async (asked = 25) => {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <Card asked={asked} />
      </NextIntlClientProvider>,
    );
  });
  await act(async () =>
    [...container.querySelectorAll('button')]
      .find((b) => b.textContent === 'ask')!
      .dispatchEvent(click()),
  );
};
const click = () => new MouseEvent('click', { bubbles: true });
const line = () => container.querySelector('[data-slot="writing-limit"]')?.textContent ?? null;
const plans = () => document.body.querySelector('[data-slot="trial-plans"]');

const usage = (used: number, more = {}) => ({
  limit: 500,
  used,
  remaining: 500 - used,
  enabled: true,
  resetsAt: '2027-01-12T00:00:00Z',
  ...more,
});

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(plan, { planId: 'starter', noCardTrial: false, trialEndsAt: null });
  role.canAdmin = true;
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

describe('the line', () => {
  it('says how much of the month is used, and what is left when it is less than asked', async () => {
    getWritingUsage.mockResolvedValue(usage(340));
    await render(50);
    expect(line()).toContain('340 of 500 prompts written this month');
    expect(line()).not.toContain('left this month');
    getWritingUsage.mockResolvedValue(usage(480));
    await act(async () => root.unmount());
    root = createRoot(container);
    await render(50);
    expect(line()).toContain('20 are left this month, so that many will be written.');
  });

  it('says nothing self-hosted, and says when it is off', async () => {
    getWritingUsage.mockResolvedValue(null);
    await render();
    expect(line()).toBeNull();
    getWritingUsage.mockResolvedValue(usage(0, { enabled: false }));
    await act(async () => root.unmount());
    root = createRoot(container);
    await render();
    expect(line()).toContain('Writing prompts with AI is off for your workspace right now.');
  });
});

describe('once the month is used', () => {
  it('opens the plans for an admin, the paid one marked', async () => {
    getWritingUsage.mockResolvedValue(usage(500));
    await render();
    await act(async () => void expect(refuse('writing_limit')).toBe(true));
    const text = plans()?.textContent ?? '';
    expect(text).toContain('This month’s 500 prompts are written');
    expect(text).toContain('Your plan');
    expect(text).toContain('2,500 prompts written by AI a month');
    expect(plans()?.querySelector('a[href="/dashboard/settings/billing"]')).toBeTruthy();
    expect(plans()?.querySelector('[data-plan="custom"]')).toBeTruthy();
  });

  it('starts a plan at once from a trial without a card, and offers no extension', async () => {
    plan.noCardTrial = true;
    getWritingUsage.mockResolvedValue(usage(250, { limit: 250, remaining: 0 }));
    await render();
    await act(async () => void refuse('writing_limit'));
    const text = plans()?.textContent ?? '';
    expect(text).toContain('Start Starter');
    expect(text).toContain('Start Growth');
    expect(text).not.toContain('Not ready yet?');
  });

  it('tells the others to ask an admin, and leaves other failures alone', async () => {
    role.canAdmin = false;
    getWritingUsage.mockResolvedValue(usage(500));
    await render();
    await act(async () => void refuse('writing_limit'));
    expect(plans()).toBeNull();
    expect(toast.error).toHaveBeenCalledWith(
      expect.stringContaining('This month’s 500 prompts are written'),
      { description: 'Ask an admin of your workspace for a larger plan.' },
    );
    expect(refuse('plan')).toBe(false);
    refuse('writing_off');
    expect(toast.error).toHaveBeenLastCalledWith(
      'Writing prompts with AI is off for your workspace right now.',
      { action: expect.objectContaining({ label: 'Contact us' }) },
    );
  });
});
