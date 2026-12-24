import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import { RoleProvider, type TeamRole } from '@/components/providers/role-provider';
import type { AiUsage } from '@/lib/billing/ai-usage';

/**
 * The banner under a page's header row (AI usage spec §4): amber from 80% of
 * the month's AI allowance, red once it is used up, nothing below.
 */

const state: { usage: AiUsage | null } = { usage: null };
vi.mock('@/components/providers/ai-usage-provider', () => ({
  useAiUsage: () => ({ usage: state.usage, refresh: () => {} }),
}));
vi.mock('@/i18n/navigation', () => ({
  useRouter: () => ({ refresh: () => {} }),
  Link: ({
    href,
    className,
    children,
  }: {
    href: string;
    className?: string;
    children: ReactNode;
  }) => (
    <a href={href} className={className}>
      {children}
    </a>
  ),
}));

const { AiUsageBanner } = await import('./ai-usage-banner');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const usage = (over: Partial<AiUsage> = {}): AiUsage => ({
  plan: 'growth',
  planName: 'Growth',
  periodStart: '2026-10-20T09:00:00.000Z',
  periodEnd: '2026-11-20T09:00:00.000Z',
  unlimited: false,
  percentUsed: 84.6,
  features: [],
  ...over,
});

let container: HTMLDivElement;
let root: Root;

async function render(role: TeamRole = 'admin') {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <RoleProvider role={role}>
          <AiUsageBanner />
        </RoleProvider>
      </NextIntlClientProvider>,
    );
  });
}
const links = () =>
  [...container.querySelectorAll('a')].map((a) => [a.textContent, a.getAttribute('href')]);
const buttons = () => [...container.querySelectorAll('button')].map((b) => b.textContent);

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('AiUsageBanner', () => {
  it('shows nothing below 80%, on a plan without an allowance, or before a read', async () => {
    for (const read of [
      usage({ percentUsed: 79.9 }),
      usage({ unlimited: true, percentUsed: null }),
      null,
    ]) {
      state.usage = read;
      await render();
      expect(container.innerHTML).toBe('');
    }
  });

  it('warns in amber from 80%, with where to see the usage', async () => {
    state.usage = usage();
    await render();
    expect(container.textContent).toContain("You've used 84.6% of this month's AI limit.");
    expect(container.firstElementChild!.className).toContain('bg-amber-50');
    expect(container.firstElementChild!.className).toContain('dark:bg-amber-950/30');
    expect(links()).toEqual([['See usage', '/dashboard/settings/billing#ai-usage']]);
  });

  it('says in red until when AI stops once used up, with getting more and an own key', async () => {
    state.usage = usage({ percentUsed: 100 });
    await render();
    expect(container.textContent).toContain(
      "You've used this month's AI limit. AI features stop until Nov 20; Agent Chat on your own AI key keeps working.",
    );
    expect(container.firstElementChild!.className).toContain('bg-red-50');
    expect(links()).toEqual([
      ['Get more AI usage', '/dashboard/settings/billing#plan-add-ons'],
      ['Use your own key', '/dashboard/settings/ai-providers'],
    ]);
  });

  it('offers an own key only on Enterprise once Chat draws on the allowance', async () => {
    // Own AI keys are Enterprise's (CHAT-16 item 19, owner decision 2026-10-30).
    state.usage = usage({ percentUsed: 100, chatMetered: true });
    await render();
    expect(container.textContent).toContain(
      "You've used this month's AI limit. AI features stop until Nov 20; Chat keeps working only where it runs on your workspace's own AI key.",
    );
    expect(links()).toEqual([['Get more AI usage', '/dashboard/settings/billing#plan-add-ons']]);

    state.usage = usage({
      plan: 'enterprise',
      planName: 'Enterprise',
      percentUsed: 100,
      chatMetered: true,
    });
    await render();
    expect(links()).toEqual([['Use your own key', '/dashboard/settings/ai-providers']]);

    // Other members are asked for more usage only, with no own key below Enterprise.
    state.usage = usage({ percentUsed: 100, chatMetered: true });
    await render('analyst');
    expect(container.textContent).toContain(
      'To get more AI usage, ask an admin of your workspace.',
    );
    expect(container.textContent).not.toContain('use your own key');
  });

  it('names no share in the free trial, and lets an admin start the plan now', async () => {
    state.usage = usage({ trial: true });
    await render();
    expect(container.textContent).toContain(
      'Your trial AI credit is almost used. Starting your plan now gives its full monthly AI usage.',
    );
    expect(container.textContent).not.toContain('%');
    expect(container.firstElementChild!.className).toContain('bg-amber-50');
    expect(buttons()).toEqual(['Start my plan now']);
    expect(links()).toEqual([]);

    state.usage = usage({ trial: true, percentUsed: 100 });
    await render();
    expect(container.textContent).toContain(
      'Your trial AI credit is used up. Start your plan now for its full monthly AI usage;',
    );
    expect(container.textContent).not.toContain('%');
    expect(buttons()).toEqual(['Start my plan now']);
    expect(links()).toEqual([['Use your own key', '/dashboard/settings/ai-providers']]);
    expect(container.textContent).not.toContain('Get more AI usage');
  });

  it('says Chat goes on only on its own key once a trial with the new Chat is used up', async () => {
    state.usage = usage({ trial: true, percentUsed: 100, chatMetered: true });
    await render();
    expect(container.textContent).toContain(
      "Your trial AI credit is used up. Start your plan now for its full monthly AI usage; Chat keeps working only where it runs on your workspace's own AI key.",
    );
    expect(container.textContent).not.toContain('Agent Chat');
  });

  it('asks other members of a trial to have an admin start the plan', async () => {
    state.usage = usage({ trial: true });
    await render('analyst');
    expect(container.textContent).toContain(
      'To start the plan now, ask an admin of your workspace.',
    );
    expect(buttons()).toEqual([]);
    expect(links()).toEqual([['See usage', '/dashboard/settings/billing#ai-usage']]);

    state.usage = usage({ trial: true, percentUsed: 100 });
    await render('manager');
    expect(container.textContent).toContain(
      'To start the plan now, ask an admin of your workspace.',
    );
    expect(buttons()).toEqual([]);
    expect(links()).toEqual([]);
  });

  it('leaves Get more out on Enterprise, and tells other members to ask an admin', async () => {
    state.usage = usage({ plan: 'enterprise', planName: 'Enterprise', percentUsed: 100 });
    await render();
    expect(links()).toEqual([['Use your own key', '/dashboard/settings/ai-providers']]);

    state.usage = usage({ percentUsed: 100, periodEnd: null });
    await render('analyst');
    expect(container.textContent).toBe(
      "You've used this month's AI limit. AI features stop until it resets; Agent Chat on your own AI key keeps working. To get more AI usage or use your own key, ask an admin of your workspace.",
    );
    expect(links()).toEqual([]);
  });
});

describe('AiUsageBanner: the team’s AI share (00673)', () => {
  const team = (percentUsed: number) => ({ name: 'EMEA', sharePct: 20, percentUsed });

  it('shows nothing below 80% of the share', async () => {
    state.usage = usage({ percentUsed: 30, team: team(79.9) });
    await render();
    expect(container.innerHTML).toBe('');
  });

  it('warns in amber from 80% of the share, with where an Admin changes it', async () => {
    state.usage = usage({ percentUsed: 30, team: team(85) });
    await render();
    expect(container.textContent).toContain(
      'Your team (EMEA) has used 85% of its AI share this month.',
    );
    expect(container.firstElementChild!.className).toContain('bg-amber-50');
    expect(links()).toEqual([['Change share', '/dashboard/settings/roles-access?view=teams']]);
  });

  it('says in red once used up, and tells other members to ask an Admin', async () => {
    state.usage = usage({ percentUsed: 30, team: team(100) });
    await render('analyst');
    expect(container.textContent).toContain(
      'Your team (EMEA) has used its AI share for this month. Your AI features pause until Nov 20; tracking goes on. To raise it, ask an Admin of your workspace.',
    );
    expect(container.firstElementChild!.className).toContain('bg-red-50');
    expect(links()).toEqual([]);
  });

  it('leaves the workspace’s banner first', async () => {
    state.usage = usage({ percentUsed: 100, team: team(100) });
    await render();
    expect(container.textContent).not.toContain('Your team');
  });
});
