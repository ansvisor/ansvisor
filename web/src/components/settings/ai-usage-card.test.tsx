import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import { getAiUsage } from '@/lib/actions/ai-usage';
import {
  aiUsageFromApi,
  aiUsageTone,
  featurePercentLabel,
  percentLabel,
  type AiUsage,
} from '@/lib/billing/ai-usage';
import { RoleProvider, type TeamRole } from '@/components/providers/role-provider';
import { AiUsageCard } from './ai-usage-card';

vi.mock('@/lib/actions/ai-usage', () => ({ getAiUsage: vi.fn() }));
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

(
  globalThis as typeof globalThis & {
    IS_REACT_ACT_ENVIRONMENT: boolean;
  }
).IS_REACT_ACT_ENVIRONMENT = true;

const usage = (over: Partial<AiUsage> = {}): AiUsage => ({
  plan: 'starter',
  planName: 'Starter',
  periodStart: '2026-10-20T09:00:00.000Z',
  periodEnd: '2026-11-20T09:00:00.000Z',
  unlimited: false,
  percentUsed: 42.5,
  features: [
    { feature: 'improve', percent: 12.5 },
    { feature: 'content', percent: 30 },
    { feature: 'action_center', percent: 0.4 },
  ],
  ...over,
});

let container: HTMLDivElement;
let root: Root;

async function render(role: TeamRole = 'admin') {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <RoleProvider role={role}>
          <AiUsageCard />
        </RoleProvider>
      </NextIntlClientProvider>,
    );
  });
  await act(async () => {});
}

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  vi.mocked(getAiUsage).mockReset();
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

/** A button that does something: not the (i) beside the short line. */
const ACTION = 'button:not([data-slot="info-tip"])';

describe('AiUsageCard', () => {
  it('shows the share used, when it resets, and what used it', async () => {
    vi.mocked(getAiUsage).mockResolvedValue(usage());
    await render();
    const text = container.textContent;
    expect(text).toContain("This period's AI usage");
    expect(text).toContain('42.5% used');
    expect(text).toContain('Resets on November 20, 2026');
    expect([...container.querySelectorAll('li')].map((li) => li.textContent)).toEqual([
      'Improve suggestions12.5%',
      'Content Editor (briefs, Content Agent, quality checks)30%',
      'Action Center task writing0.4%',
    ]);
    expect(text).toContain("Agent Chat runs on your own AI key, so it doesn't use this allowance.");
    const bar = container.querySelector('[role="progressbar"]')!;
    expect(bar.getAttribute('aria-valuenow')).toBe('42');
    expect(bar.getAttribute('aria-valuetext')).toBe('42.5% used');
    expect((bar.firstElementChild as HTMLElement).style.width).toBe('42.5%');
    expect(text).not.toContain('used up');
  });

  it('lists only what the server sends, a sliver that rounds to 0 as under a tenth', async () => {
    vi.mocked(getAiUsage).mockResolvedValue(
      usage({
        percentUsed: 12.5,
        features: [
          { feature: 'improve', percent: 12.5 },
          { feature: 'content', percent: 0 },
        ],
      }),
    );
    await render();
    expect([...container.querySelectorAll('li')].map((li) => li.textContent)).toEqual([
      'Improve suggestions12.5%',
      'Content Editor (briefs, Content Agent, quality checks)<0.1%',
    ]);
    expect(container.textContent).not.toContain('Action Center task writing');
    expect(container.textContent).not.toContain('No AI usage yet');
  });

  it('gives Chat its row in percent, and says it uses the allowance, once Chat is on', async () => {
    vi.mocked(getAiUsage).mockResolvedValue(
      usage({
        chatMetered: true,
        percentUsed: 20.5,
        features: [
          { feature: 'content', percent: 12.5 },
          { feature: 'chat', percent: 8 },
        ],
      }),
    );
    await render();
    const text = container.textContent ?? '';
    expect([...container.querySelectorAll('li')].map((li) => li.textContent)).toEqual([
      'Content Editor (briefs, Content Agent, quality checks)12.5%',
      'Chat8%',
    ]);
    expect(text).toContain("Chat, Improve suggestions, the Content Editor's AI");
    expect(text).toContain("Chat uses this allowance too. Chat on your own AI key isn't counted.");
    expect(text).not.toContain('Agent Chat runs on your own AI key');
    // Shares only: no dollar figure reaches the page.
    expect(text).not.toContain('$');
  });

  it('keeps today’s line on Agent Chat while Chat is off', async () => {
    vi.mocked(getAiUsage).mockResolvedValue(usage({ chatMetered: false }));
    await render();
    const text = container.textContent ?? '';
    expect(text).toContain("Agent Chat runs on your own AI key, so it doesn't use this allowance.");
    expect(text).toContain(
      "Improve suggestions, the Content Editor's AI and the Action Center's task writing share",
    );
    expect(text).not.toContain('Chat uses this allowance too');
  });

  it('says nothing has used it yet, in place of the list', async () => {
    vi.mocked(getAiUsage).mockResolvedValue(usage({ percentUsed: 0, features: [] }));
    await render();
    expect(container.textContent).toContain('0% used');
    expect(container.textContent).toContain('No AI usage yet this period.');
    expect(container.querySelector('ul')).toBeNull();
  });

  it('reads an older API’s answer of every feature at 0 as no usage, not as slivers', async () => {
    const zero = (feature: string) => ({ feature, percent: 0 }) as AiUsage['features'][number];
    vi.mocked(getAiUsage).mockResolvedValue(
      aiUsageFromApi(
        usage({
          percentUsed: 0,
          features: ['improve', 'content', 'action_center', 'quality'].map(zero),
        }),
      ),
    );
    await render();
    expect(container.textContent).toContain('No AI usage yet this period.');
    expect(container.textContent).not.toContain('<0.1%');
    expect(container.querySelector('ul')).toBeNull();
  });

  it('says when the allowance is used up', async () => {
    vi.mocked(getAiUsage).mockResolvedValue(usage({ percentUsed: 100 }));
    await render();
    expect(container.textContent).toContain('100% used');
    expect(container.textContent).toContain(
      "This period's AI usage is used up. AI features resume on November 20, 2026. A bigger plan, under Plans, comes with more.",
    );
    expect(container.querySelector('[role="progressbar"] > div')!.className).toContain(
      'bg-red-500',
    );
  });

  it('shows the free trial’s credit with no share, and its end', async () => {
    vi.mocked(getAiUsage).mockResolvedValue(usage({ trial: true, percentUsed: 42.5 }));
    await render();
    const text = container.textContent!;
    expect(text).toContain('Trial AI credit');
    expect(text).toContain('The trial ends on November 20, 2026');
    expect(text).toContain('Your free trial comes with a starter AI credit.');
    // No share: neither the whole, its bar, nor each feature's.
    expect(text).not.toContain('%');
    expect(container.querySelector('[role="progressbar"]')).toBeNull();
    // Nothing to start yet below 80%.
    expect(container.querySelector(ACTION)).toBeNull();
  });

  it('offers an admin to start the plan once the trial credit is almost or all used', async () => {
    vi.mocked(getAiUsage).mockResolvedValue(usage({ trial: true, percentUsed: 85 }));
    await render();
    expect(container.textContent).toContain('Trial AI credit almost used');
    expect(container.querySelector(ACTION)!.textContent).toBe('Start my plan now');

    vi.mocked(getAiUsage).mockResolvedValue(usage({ trial: true, percentUsed: 100 }));
    act(() => root.unmount());
    root = createRoot(container);
    await render();
    expect(container.textContent).toContain(
      'Your trial AI credit is used up. Start your plan now for its full monthly AI usage.',
    );
    expect(container.textContent).not.toContain('A bigger plan');
    expect(container.querySelector(ACTION)!.textContent).toBe('Start my plan now');

    act(() => root.unmount());
    root = createRoot(container);
    await render('manager');
    expect(container.textContent).toContain(
      'To start the plan now, ask an admin of your workspace.',
    );
    expect(container.querySelector(ACTION)).toBeNull();
  });

  it('offers no bigger plan on Enterprise', async () => {
    vi.mocked(getAiUsage).mockResolvedValue(usage({ plan: 'enterprise', percentUsed: 100 }));
    await render();
    expect(container.textContent).toContain('AI features resume on November 20, 2026.');
    expect(container.textContent).not.toContain('A bigger plan');
  });

  it('shows nothing without an active plan', async () => {
    vi.mocked(getAiUsage).mockResolvedValue(null);
    await render();
    expect(container.textContent).toBe('');
  });

  it('shows nothing for a plan without an allowance', async () => {
    vi.mocked(getAiUsage).mockResolvedValue(
      usage({ unlimited: true, percentUsed: null, features: [] }),
    );
    await render();
    expect(container.textContent).toBe('');
  });

  it('scrolls itself into view once read, for the header meter’s See details (#ai-usage)', async () => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    vi.mocked(getAiUsage).mockResolvedValue(usage());

    await render();
    expect(scroll).not.toHaveBeenCalled();
    // What used it, on request.
    expect(container.querySelector('details')?.open).toBe(false);

    window.history.replaceState(null, '', '#ai-usage');
    act(() => root.unmount());
    root = createRoot(container);
    await render();
    expect(scroll).toHaveBeenCalledWith({ block: 'start' });
    expect(scroll.mock.contexts[0]).toBe(container.querySelector('#ai-usage'));
    // "See details" opens what used it.
    expect(container.querySelector('details')?.open).toBe(true);
    window.history.replaceState(null, '', '#');
    // jsdom has no scrollIntoView of its own.
    delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
  });

  it('says in short what shares it, the whole of it behind the (i), sentence by sentence', async () => {
    vi.mocked(getAiUsage).mockResolvedValue(usage({ chatMetered: true }));
    await render();
    const tip = container.querySelector<HTMLButtonElement>('button[data-slot="info-tip"]')!;
    expect(
      tip.closest('p')?.textContent?.startsWith("Shared by Chat and the app's AI features"),
    ).toBe(true);
    expect(tip.getAttribute('aria-label')).toBe('How AI usage is shared');
    const described = document.getElementById(tip.getAttribute('aria-describedby')!)!;
    expect(described.textContent).toBe(
      "Chat, Improve suggestions, the Content Editor's AI and the Action Center's task writing share your plan's monthly AI allowance. Chat uses this allowance too. Chat on your own AI key isn't counted.",
    );
    // Shown on hover only, a sentence a line.
    expect(document.querySelector('[data-slot="tooltip-content"]')).toBeNull();
    const trigger = tip;
    await act(async () => {
      trigger.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      trigger.dispatchEvent(new MouseEvent('mouseenter', { bubbles: false }));
      trigger.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
    });
    await act(async () => new Promise((resolve) => setTimeout(resolve, 250)));
    const lines = [...document.querySelectorAll('[data-slot="tooltip-content"] span span')].map(
      (line) => line.textContent,
    );
    expect(lines).toEqual([
      "Chat, Improve suggestions, the Content Editor's AI and the Action Center's task writing share your plan's monthly AI allowance.",
      'Chat uses this allowance too.',
      "Chat on your own AI key isn't counted.",
    ]);
  });

  it('says it couldn’t read the usage', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(getAiUsage).mockRejectedValue(new Error('down'));
    await render();
    expect(container.textContent).toContain("Couldn't read this period's AI usage.");
    error.mockRestore();
  });

  describe('By agent (CHAT-27 item 27)', () => {
    const byAgentList = () =>
      container.querySelector('section[aria-labelledby="ai-usage-by-agent"]');

    it('lists each agent’s share highest first, linked to its page, then what used the rest', async () => {
      vi.mocked(getAiUsage).mockResolvedValue(
        usage({
          chatMetered: true,
          byAgent: {
            agents: [
              { agentId: 'a-2', percent: 1.5, name: 'Rival brief' },
              { agentId: null, percent: 3 },
              { agentId: 'a-1', percent: 12, name: 'Weekly report' },
            ],
            chat: 4.2,
          },
        }),
      );
      await render('analyst');
      const list = byAgentList()!;
      expect(list.querySelector('h3')!.textContent).toBe('By agent');
      expect([...list.querySelectorAll('li')].map((li) => li.textContent)).toEqual([
        'Weekly report12%',
        'Deleted agent3%',
        'Rival brief1.5%',
        'Chat (no agent)4.2%',
        'Content Editor (briefs, Content Agent, quality checks)30%',
        'Action Center task writing0.4%',
        'Improve suggestions12.5%',
      ]);
      expect(
        [...list.querySelectorAll('a')].map((a) => [a.textContent, a.getAttribute('href')]),
      ).toEqual([
        ['Weekly report', '/dashboard/agents/a-1'],
        ['Rival brief', '/dashboard/agents/a-2'],
      ]);
      // Shares of the limit only: never an amount.
      expect(container.textContent).not.toMatch(/\$|USD/);
    });

    it('says when no agent used any', async () => {
      vi.mocked(getAiUsage).mockResolvedValue(
        usage({ chatMetered: true, byAgent: { agents: [], chat: 1 } }),
      );
      await render();
      expect(byAgentList()!.textContent).toBe('By agentNo agent has used AI this period.');
      expect(byAgentList()!.querySelector('li')).toBeNull();
    });

    it('isn’t there with Chat off, in the trial, or with nothing used at all', async () => {
      vi.mocked(getAiUsage).mockResolvedValue(usage());
      await render();
      expect(byAgentList()).toBeNull();

      const agents = { agents: [{ agentId: 'a-1', percent: 12, name: 'Weekly report' }], chat: 0 };
      vi.mocked(getAiUsage).mockResolvedValue(usage({ trial: true, byAgent: agents }));
      act(() => root.unmount());
      root = createRoot(container);
      await render();
      expect(byAgentList()).toBeNull();

      vi.mocked(getAiUsage).mockResolvedValue(
        usage({ percentUsed: 0, features: [], byAgent: { agents: [], chat: 0 } }),
      );
      act(() => root.unmount());
      root = createRoot(container);
      await render();
      expect(byAgentList()).toBeNull();
      expect(container.textContent).toContain('No AI usage yet this period.');
    });
  });
});

describe('the meter’s reading', () => {
  it('reads the share as it is now, to a tenth, rounded down', () => {
    expect(percentLabel(0)).toBe('0%');
    // A sliver still reads as used.
    expect(percentLabel(0.04)).toBe('<0.1%');
    expect(percentLabel(0.4)).toBe('0.4%');
    // Each run shows: 1.1, 1.2, … rather than 1% until it's 2%.
    expect(percentLabel(1.1)).toBe('1.1%');
    expect(percentLabel(2.3)).toBe('2.3%');
    expect(percentLabel(4.9)).toBe('4.9%');
    expect(percentLabel(28)).toBe('28%');
    expect(percentLabel(28.3)).toBe('28.3%');
    // Never all of it before it is.
    expect(percentLabel(99.9)).toBe('99.9%');
    expect(percentLabel(99.96)).toBe('99.9%');
    expect(percentLabel(100)).toBe('100%');
  });

  it('reads a listed feature’s 0 as a sliver: the server lists only what used some', () => {
    expect(featurePercentLabel(0)).toBe('<0.1%');
    expect(featurePercentLabel(0.1)).toBe('0.1%');
    expect(featurePercentLabel(12.5)).toBe('12.5%');
    expect(featurePercentLabel(100)).toBe('100%');
  });

  it('warns from 80% and is used up at 100%', () => {
    expect(aiUsageTone(usage({ percentUsed: 79.9 }))).toBe('normal');
    expect(aiUsageTone(usage({ percentUsed: 80 }))).toBe('warning');
    expect(aiUsageTone(usage({ percentUsed: 100 }))).toBe('exhausted');
    expect(aiUsageTone(usage({ unlimited: true, percentUsed: null }))).toBe('unlimited');
  });
});
