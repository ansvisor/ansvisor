import { act, type ReactElement, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import { RoleProvider, type TeamRole } from '@/components/providers/role-provider';
import { ChatAgenticProvider } from '@/components/providers/chat-agentic-provider';
import { UpgradeDialogContext } from '@/components/providers/upgrade-gate';
import { ChatPanelContext, type ChatPanelState } from '@/components/chat/panel/chat-panel-context';
import type { AiUsage } from '@/lib/billing/ai-usage';
import type { DoItPlan } from '@/lib/chat/agent-do-it';

/**
 * Do it for me in an action's drawer (growth plan item 18): for Admins and
 * Managers while Chat is on, on an open action a ready-made agent fits. A
 * click asks Run now's question first — the agent, set up from its template
 * when the brand has none, and its estimate of the AI usage — and one
 * confirm runs it on the action and opens its chat beside it. A read-only
 * workspace gets the upgrade dialog; an action no agent fits keeps Run
 * agent's picker.
 */

vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children }: { href: string; children: ReactNode }) => (
    <a href={href}>{children}</a>
  ),
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => '/dashboard/action-center/actions',
}));
const toast = vi.hoisted(() => Object.assign(vi.fn(), { error: vi.fn() }));
vi.mock('sonner', () => ({ toast }));
vi.mock('@/lib/actions/chat-access-requests', () => ({
  requestAccess: vi.fn(async () => ({ ok: true, id: 'request-1' })),
}));
// The header meter's read of this period's AI usage: 38% used.
vi.mock('@/components/providers/ai-usage-provider', () => ({
  useAiUsage: () => ({
    usage: {
      plan: 'growth',
      planName: 'Growth',
      periodStart: null,
      periodEnd: null,
      unlimited: false,
      percentUsed: 38,
      features: [],
    } satisfies AiUsage,
    refresh: () => {},
  }),
}));
// The estimate's (i) shown inline, so its words can be read without hovering.
vi.mock('@/components/ui/tooltip', async () => {
  const { cloneElement } = await import('react');
  return {
    Tooltip: ({ children }: { children: ReactNode }) => <>{children}</>,
    TooltipTrigger: ({ render, children }: { render: ReactElement; children: ReactNode }) =>
      cloneElement(render, {}, children),
    TooltipContent: ({ children }: { children: ReactNode }) => (
      <span data-slot="tooltip">{children}</span>
    ),
  };
});

const { DoItForMeButton } = await import('./do-it-for-me');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const ACTION = {
  id: 'acacacac-0000-4000-8000-000000000001',
  actionNo: 1258,
  brandNo: 12,
  status: 'new' as const,
  kind: 'recover_lost_citations',
  category: 'recover' as const,
};
const TITLE = 'Win back citations for /blog/what-is-aeo';
const HAS_AGENT: DoItPlan = {
  preset: 'citation-winback',
  agent: { id: 'agent-1', name: 'Win back · Brand A', status: 'active' },
  brand: 'Brand A',
  // 3 runs used 6% of the limit in 30 days: 2% each.
  ask: {
    runBrands: 1,
    maxRunShare: 0.1,
    usage30d: { share: 0.06, ownKeyShare: 0, runs: 3 },
    keyProvider: null,
  },
};
const NEW_AGENT: DoItPlan = {
  ...HAS_AGENT,
  agent: null,
  ask: { ...HAS_AGENT.ask, usage30d: { share: 0, ownKeyShare: 0, runs: 0 } },
};

let container: HTMLDivElement;
let root: Root;
let answer: (url: string, init?: RequestInit) => Response;
const fetchMock = vi.fn(async (url: string, init?: RequestInit) => answer(url, init));
const openChat = vi.fn();
const openUpgrade = vi.fn();
const onNoFit = vi.fn();
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const DO_IT = `/api/chat/actions/${ACTION.id}/do-it`;

/** The server: the question's plan on a read, and a started run on a post. */
function serve(plan: DoItPlan | null, started: Record<string, unknown> = {}) {
  answer = (url, init) => {
    if (url !== DO_IT) return json({ ok: false }, 404);
    if (init?.method !== 'POST') return json({ ok: true, plan });
    return json(
      {
        ok: true,
        agent: { id: 'agent-1', name: 'Win back · Brand A', created: false },
        runs: [{ brand: 'Brand A', status: 'running', repeated: false, coalesced: false }],
        chatId: 'chat-1',
        stopReason: null,
        ...started,
      },
      202,
    );
  };
}

async function render({
  role = 'manager',
  chatOn = true,
  locked = false,
  action = ACTION as Record<string, unknown>,
}: {
  role?: TeamRole;
  chatOn?: boolean;
  locked?: boolean;
  action?: Record<string, unknown>;
} = {}) {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <RoleProvider role={role}>
          <ChatAgenticProvider enabled={chatOn}>
            <UpgradeDialogContext.Provider
              value={{ isLocked: locked, reason: 'ended', adminName: null, openUpgrade }}
            >
              <ChatPanelContext.Provider
                value={{ available: true, openChat } as unknown as ChatPanelState}
              >
                <DoItForMeButton
                  action={{ ...ACTION, ...action } as typeof ACTION}
                  title={TITLE}
                  onNoFit={onNoFit}
                />
              </ChatPanelContext.Provider>
            </UpgradeDialogContext.Provider>
          </ChatAgenticProvider>
        </RoleProvider>
      </NextIntlClientProvider>,
    );
  });
}

const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
const button = () =>
  container.querySelector<HTMLButtonElement>('[data-action="actionCenter.doItForMe"]');
const dialog = () => document.body.querySelector<HTMLElement>('[data-slot="agent-run-dialog"]');
const confirmButton = () =>
  document.body.querySelector<HTMLButtonElement>('[data-action="actionCenter.doItForMe.confirm"]');
/** Clicks, then waits for what it reads and for its question's code, loaded on the first click. */
async function click(el: HTMLElement) {
  await act(async () => el.click());
  for (let i = 0; i < 20; i++) await settle();
}
/** Waits, up to a second, for code loaded on first use. */
async function until(ready: () => unknown) {
  for (let i = 0; i < 100 && !ready(); i++) {
    await act(async () => new Promise((resolve) => setTimeout(resolve, 10)));
  }
}
/** Clicks Do it for me and waits for its question. */
async function ask() {
  await click(button()!);
  await until(confirmButton);
}

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  vi.clearAllMocks();
  vi.stubGlobal('fetch', fetchMock);
  serve(HAS_AGENT);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe('who sees Do it for me', () => {
  it('shows it to Admins and Managers on an open action a ready-made agent fits', async () => {
    for (const role of ['admin', 'manager'] as TeamRole[]) {
      await render({ role });
      expect(button()?.textContent).toBe('Do it for me');
      // Starts with what it says (WCAG 2.5.3).
      expect(button()?.getAttribute('aria-label')).toBe(`Do it for me · ${TITLE}`);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('hides it from Analysts and Agency partners, with Chat off, and on a closed action', async () => {
    for (const role of ['analyst', 'agency_partner'] as TeamRole[]) {
      await render({ role });
      expect(button()).toBeNull();
    }
    await render({ chatOn: false });
    expect(button()).toBeNull();
    for (const status of ['completed', 'dismissed']) {
      await render({ action: { status } });
      expect(button()).toBeNull();
    }
  });
});

describe('the fallback', () => {
  it('shows no button on an action no ready-made agent fits: Run agent’s picker stays', async () => {
    await render({ action: { category: 'growth', kind: 'create_content_for_topics' } });
    expect(button()).toBeNull();
    await render({ action: { category: 'fix', kind: 'fix_low_scores' } });
    expect(button()).toBeNull();
  });

  it('opens Run agent’s picker when the server finds none after all', async () => {
    serve(null);
    await render();
    await click(button()!);
    expect(onNoFit).toHaveBeenCalledTimes(1);
    expect(dialog()).toBeNull();

    // And when the agent's template went away between the question and the yes.
    serve(HAS_AGENT);
    await render();
    await ask();
    answer = () =>
      json({ ok: false, failure: 'failed', code: 'no_agent_fits', error: 'No agent fits.' }, 409);
    await click(confirmButton()!);
    expect(onNoFit).toHaveBeenCalledTimes(2);
    expect(dialog()).toBeNull();
  });
});

describe('the plan gate', () => {
  it('opens the upgrade dialog on a read-only workspace, reading nothing', async () => {
    await render({ locked: true });
    await click(button()!);
    expect(openUpgrade).toHaveBeenCalledWith('Running an agent on an action needs a plan');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(dialog()).toBeNull();
  });

  it('opens it when the workspace went read-only since the page loaded', async () => {
    await render();
    await ask();
    answer = () =>
      json({ ok: false, failure: 'subscription', error: 'Your plan is not active.' }, 402);
    await click(confirmButton()!);
    expect(openUpgrade).toHaveBeenCalledWith('Running an agent on an action needs a plan');
    expect(dialog()).toBeNull();
  });
});

describe('choosing the agent and showing the cost', () => {
  it('asks first with the brand’s agent and its estimate, then runs it and opens its chat', async () => {
    await render();
    await ask();
    expect(fetchMock).toHaveBeenCalledWith(DO_IT, expect.objectContaining({ cache: 'no-store' }));
    const text = dialog()?.textContent ?? '';
    expect(text).toContain('Do it for me on AC-12?');
    expect(text).toContain(
      'Win back · Brand A works this action’s tasks. Closing them stays your click.',
    );
    expect(text).toContain(
      "Uses your plan's AI usage: at most 10% of your monthly AI limit a run.",
    );
    const estimate = document.body.querySelector('[data-slot="agent-run-estimate"]');
    expect(estimate?.textContent).toContain('Estimate: about 2% of your monthly AI limit');
    expect(estimate?.querySelector('[data-slot="tooltip"]')?.textContent).toContain(
      'Do it for me queues one run, on this action.',
    );
    expect(text).toContain('62% of your monthly AI limit is left.');
    // One run, on this action: no brands line.
    expect(document.body.querySelector('[data-slot="agent-run-brands"]')).toBeNull();
    // Nothing runs before the yes.
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await click(confirmButton()!);
    const [url, init] = fetchMock.mock.calls.at(-1)!;
    expect(url).toBe(DO_IT);
    expect(init?.method).toBe('POST');
    expect(JSON.parse(init!.body as string)).toMatchObject({ name: 'Citation Win-back' });
    expect(toast).toHaveBeenCalledWith('Win back · Brand A is working on AC-12');
    expect(openChat).toHaveBeenCalledWith('chat-1');
    expect(dialog()).toBeNull();
  });

  it('runs nothing when the person cancels', async () => {
    await render();
    await ask();
    await click(document.body.querySelector<HTMLElement>('[data-action="agent.runCancel"]')!);
    expect(dialog()).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('creating the agent when missing', () => {
  it('says it sets the agent up as a draft first, then where to turn it on', async () => {
    serve(NEW_AGENT, {
      agent: { id: 'agent-9', name: 'Citation Win-back', created: true },
      runs: [{ brand: 'Brand A', status: 'queued', repeated: false, coalesced: false }],
      chatId: null,
    });
    await render();
    await ask();
    const text = dialog()?.textContent ?? '';
    expect(text).toContain(
      'Sets up Citation Win-back for Brand A from its ready-made template, as a draft that runs only when you ask, then works this action’s tasks.',
    );
    expect(text).toContain('No estimate yet: it has no runs in the last 30 days to go by.');
    expect(text).toContain('at most 10% of your monthly AI limit a run');

    await click(confirmButton()!);
    expect(toast).toHaveBeenCalledWith(
      'Citation Win-back is queued for AC-12. It starts when its turn comes.',
      {
        description:
          'Citation Win-back is set up as a draft. Turn it on in Agents to have it take actions like this by itself.',
      },
    );
    expect(openChat).not.toHaveBeenCalled();
  });
});

describe('refusals', () => {
  it('shows the out-of-permission answer', async () => {
    answer = () =>
      json(
        {
          ok: false,
          failure: 'failed',
          code: 'forbidden_role',
          error: 'Your role is Manager.',
          denial: {
            asked: 'You asked: Run an agent now.',
            rule: { kind: 'role', detail: 'Your role is Manager.', source: 'Roles & access' },
            whoCan: 'Admins can do this.',
            nextActions: ['ask_admin'],
          },
        },
        403,
      );
    await render();
    await click(button()!);
    await until(() => document.querySelector('[data-slot="agent-denial"]'));
    expect(document.querySelector('[data-slot="agent-denial"]')?.textContent).toContain(
      'Run an agent now',
    );
    expect(dialog()).toBeNull();
  });

  it('says why a run didn’t start', async () => {
    serve(HAS_AGENT, {
      runs: [{ brand: 'Brand A', status: 'skipped', repeated: false, coalesced: false }],
      chatId: null,
      stopReason: 'action_closed',
    });
    await render();
    await ask();
    await click(confirmButton()!);
    expect(toast.error).toHaveBeenCalledWith('The action was closed, so the run didn’t start.');
  });
});
