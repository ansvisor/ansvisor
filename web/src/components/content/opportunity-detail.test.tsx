import { act, type ComponentProps, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import type { ContentOpportunity } from '@/types';
import { PlanProvider } from '@/components/providers/plan-provider';
import { UpgradeDialogContext } from '@/components/providers/upgrade-gate';
import type { PlanId } from '@/config/plans';

/**
 * The opportunity panel on a read-only workspace (plan not active): its
 * actions open the upgrade dialog instead, named; on an active plan they run.
 */

const content = vi.hoisted(() => ({
  getOpportunity: vi.fn(),
  getBriefQuota: vi.fn(),
  generateBrief: vi.fn(),
  updateOpportunityStatus: vi.fn(),
  sendToWebhook: vi.fn(),
  getWorkflowDestination: vi.fn(
    async (): Promise<{ ready: boolean; host: string | null }> => ({
      ready: true,
      host: 'hooks.example',
    }),
  ),
  sendOpportunityToActionCenter: vi.fn(),
  suggestAlternative: vi.fn(),
  getGenerationJobStatus: vi.fn(),
}));
vi.mock('@/lib/actions/content', () => content);
// The workflow's read goes through a route (content-reads.ts): the same mock answers.
vi.mock('@/lib/content-reads', () => ({ getWorkflowDestination: content.getWorkflowDestination }));
vi.mock('@/lib/actions/fanout', () => ({
  getPromptFanout: vi.fn(async () => ({ subQueries: [] })),
}));
vi.mock('@/lib/actions/content-drafts', () => ({
  getOpportunityDrafts: vi.fn(async () => ({})),
}));
const plan = vi.hoisted(() => ({
  getPlanPriorities: vi.fn(async () => []),
  setPlanRowPriority: vi.fn(async () => undefined),
}));
vi.mock('@/lib/actions/content-plan', () => plan);
vi.mock('@/hooks/use-opportunity-basket', () => ({
  useOpportunityBasket: () => ({ basket: null, basketFailed: false }),
}));
// An admin or a manager unless a test says otherwise.
const viewer = vi.hoisted(() => ({ canManage: true }));
vi.mock('@/hooks/use-user-role', () => ({
  useUserRole: () => ({ canManage: viewer.canManage }),
}));
const brandState = vi.hoisted(() => ({
  activeBrandId: 'b1',
  brands: [{ id: 'b1', name: 'Acme', siteType: 'b2b' }],
}));
vi.mock('@/stores/use-brand-store', () => ({
  useBrandStore: (select: (state: typeof brandState) => unknown) => select(brandState),
}));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children }: { href: string; children: ReactNode }) => (
    <a href={href}>{children}</a>
  ),
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock('@/components/ai-usage/ai-usage-meter', () => ({
  HeaderWithAiUsage: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));
vi.mock('@/components/ai-usage/ai-usage-banner', () => ({ AiUsageBanner: () => null }));
const newContent = vi.hoisted(() => ({ open: false }));
vi.mock('@/components/content/new-content-dialog', () => ({
  NewContentDialog: ({ open }: { open: boolean }) => {
    newContent.open = open;
    return null;
  },
}));
// The Add pack window (#3872) has its own test, with the usage card's.
vi.mock('@/lib/actions/plan-add-ons', () => ({}));
vi.mock('@/lib/actions/add-ons', () => ({}));
vi.mock('@/lib/actions/chat-access-requests', () => ({}));
vi.mock('sonner', () => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }),
}));

const { OpportunityDetail } = await import('./opportunity-detail');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const OPPORTUNITY = {
  id: 'o1',
  brandId: 'b1',
  title: 'Office coffee subscriptions',
  type: 'owned',
  impact: 'high',
  opportunityScore: 74,
  status: 'new',
  source: 'system',
  sourceData: {},
  createdAt: '2026-10-20T10:00:00Z',
  updatedAt: '2026-10-20T10:00:00Z',
} as ContentOpportunity;

let container: HTMLDivElement;
let root: Root;
const openUpgrade = vi.fn();

async function render(
  isLocked: boolean,
  props: Partial<ComponentProps<typeof OpportunityDetail>> = {},
  planId: PlanId = 'self_hosted',
) {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <UpgradeDialogContext.Provider
          value={{ isLocked, reason: 'ended', adminName: null, openUpgrade }}
        >
          <PlanProvider planId={planId}>
            <OpportunityDetail id="o1" inDrawer {...props} />
          </PlanProvider>
        </UpgradeDialogContext.Provider>
      </NextIntlClientProvider>,
    );
  });
  await act(async () => {});
}

const buttonNamed = (name: string) =>
  [...container.querySelectorAll<HTMLButtonElement>('button')].find(
    (b) => b.textContent?.trim() === name,
  )!;
const moreItem = async (item: string) => {
  await act(async () =>
    container.querySelector<HTMLElement>('[aria-label="More actions"]')!.click(),
  );
  const found = [...document.body.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
    (el) => el.textContent === item,
  )!;
  await act(async () => found.click());
};

beforeEach(() => {
  vi.clearAllMocks();
  viewer.canManage = true;
  newContent.open = false;
  content.getOpportunity.mockResolvedValue(OPPORTUNITY);
  content.getBriefQuota.mockResolvedValue({ limit: -1, remaining: -1 });
  content.generateBrief.mockResolvedValue({
    brief: {
      suggestedTitle: 'Office coffee subscriptions',
      contentType: 'how-to',
      targetWordCount: 1200,
      outline: [],
      targetKeywords: [],
      competitorInsights: '',
      callToAction: '',
    },
    quota: null,
  });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('the opportunity panel on a read-only workspace', () => {
  it('shows the page an opportunity works on, without a group of prompts too (Content test 2026-11-19)', async () => {
    content.getOpportunity.mockResolvedValue({
      ...OPPORTUNITY,
      decision: 'optimize',
      sourceData: {
        targetPages: [
          {
            url: 'https://acme.example/guides/espresso',
            title: 'Espresso guide',
            aiCitations: 3,
            gaSessions: 40,
          },
        ],
      },
    });
    await render(false);
    const link = container.querySelector('a[href="https://acme.example/guides/espresso"]');
    expect(link?.textContent).toContain('Espresso guide');
    expect(container.textContent).toContain('Your Site');
  });

  it('keeps the action bar at the top of the drawer while it scrolls, not on the page', async () => {
    await render(false);
    const bar = container.querySelector('[data-slot="opportunity-actions"]')!;
    expect(bar.className).toContain('sticky');
    expect(bar.className).toContain('min-[760px]:-top-12');
    // A sticky element only sticks inside its parent: the bar sits in the
    // whole detail, not in the short header block (it scrolled away on prod).
    expect(bar.parentElement!.className).toContain('@container');
    expect(bar.textContent).toContain('Write this');

    await render(false, { inDrawer: false });
    expect(container.querySelector('[data-slot="opportunity-actions"]')!.className).not.toContain(
      'sticky',
    );
  });

  it('shows no page for a new one', async () => {
    content.getOpportunity.mockResolvedValue({ ...OPPORTUNITY, decision: 'create' });
    await render(false);
    expect(container.textContent).not.toContain('Your Site');
  });

  it('shows the competitor gap in points, never past 100 (Content test 2026-11-19)', async () => {
    content.getOpportunity.mockResolvedValue({
      ...OPPORTUNITY,
      sourceData: { competitorGap: 153.4, topCompetitorVisibility: 100 },
    });
    await render(false);
    expect(container.textContent).toContain('+100');
    expect(container.textContent).not.toContain('153');
  });

  it('opens the upgrade dialog from its actions, and runs none', async () => {
    await render(true);
    await act(async () => buttonNamed('Send to Action Center').click());
    expect(openUpgrade).toHaveBeenLastCalledWith('Sending actions needs a plan');
    await act(async () => buttonNamed('Build brief').click());
    expect(openUpgrade).toHaveBeenLastCalledWith('Generating a brief needs a plan');
    await act(async () => buttonNamed('Send to Editor').click());
    expect(openUpgrade).toHaveBeenLastCalledWith('Creating content needs a plan');
    await moreItem('Mark as reviewed');
    expect(openUpgrade).toHaveBeenLastCalledWith('Marking an opportunity reviewed needs a plan');
    await moreItem('Another angle');
    expect(openUpgrade).toHaveBeenLastCalledWith('Generating opportunities needs a plan');
    expect(openUpgrade).toHaveBeenCalledTimes(5);
    expect(content.sendOpportunityToActionCenter).not.toHaveBeenCalled();
    expect(content.generateBrief).not.toHaveBeenCalled();
    expect(content.updateOpportunityStatus).not.toHaveBeenCalled();
    expect(newContent.open).toBe(false);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it('generates the brief on an active plan', async () => {
    await render(false);
    await act(async () => buttonNamed('Build brief').click());
    expect(content.generateBrief).toHaveBeenCalledWith('o1');
    expect(openUpgrade).not.toHaveBeenCalled();
  });
});

describe('the brief quota without an active plan', () => {
  it('says "No active plan", not the limit, and Generate opens the upgrade dialog', async () => {
    // The server reads 0 of 0 with `noPlan` once the plan has ended.
    content.getBriefQuota.mockResolvedValue({ used: 4, limit: 0, remaining: 0, noPlan: true });
    await render(true);
    expect(container.textContent).toContain('No active plan');
    expect(container.textContent).not.toContain('Monthly Brief Limit Reached');
    expect(container.textContent).not.toContain('0/0');
    const generate = buttonNamed('Build brief');
    expect(generate.disabled).toBe(false);
    expect(buttonNamed('Build brief').disabled).toBe(false);
    await act(async () => generate.click());
    expect(openUpgrade).toHaveBeenCalledExactlyOnceWith('Generating a brief needs a plan');
    expect(content.generateBrief).not.toHaveBeenCalled();
  });

  it('still says the limit is reached once an active plan is used up', async () => {
    content.getBriefQuota.mockResolvedValue({ used: 10, limit: 10, remaining: 0 });
    await render(false);
    expect(container.textContent).toContain('Monthly Brief Limit Reached');
    expect(container.textContent).not.toContain('No active plan');
    expect(buttonNamed('Build brief').disabled).toBe(true);
    // Without a plan that sells content packs, a bigger plan is the way to more.
    expect(buttonNamed('Upgrade Plan')).toBeDefined();
    expect(buttonNamed('Add pack')).toBeUndefined();
  });

  it('offers a content pack at the limit where the plan sells them (#3872)', async () => {
    vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', 'true');
    content.getBriefQuota.mockResolvedValue({ used: 50, limit: 50, remaining: 0 });
    await render(false, {}, 'growth');
    expect(container.textContent).toContain('A content pack adds more now');
    expect(buttonNamed('Add pack')).toBeDefined();
    expect(buttonNamed('Upgrade Plan')).toBeUndefined();
    vi.unstubAllEnvs();
  });
});

describe("the panel's words come from the messages (2026-11-30)", () => {
  it('shows the score, intent and brief from en.json, so a language can translate them', async () => {
    content.getOpportunity.mockResolvedValue({
      ...OPPORTUNITY,
      sourceData: { intent: 'how-to' },
      brief: {
        suggestedTitle: 'Office coffee subscriptions',
        contentType: 'how-to',
        targetWordCount: 1200,
        outline: [{ heading: 'Why subscribe', keyPoints: ['Less waste'] }],
        targetKeywords: ['office coffee'],
        competitorInsights: 'Rivals list prices.',
        callToAction: 'Start a trial',
      },
    });
    await render(false);
    const text = container.textContent ?? '';
    expect(text).toContain('Score: 74');
    expect(text).toContain(messages.content.detail.intents.howTo);
    expect(text).toContain('Content Brief');
    expect(text).toContain('~1,200 words');
    expect(text).toContain('CTA');
    expect(text).toContain('Brief Outline');
    expect(text).toContain('Competitor Insights');
  });

  it('shows its funnel stage among the badges and beside its intent (owner, 12 Dec 2026)', async () => {
    content.getOpportunity.mockResolvedValue({
      ...OPPORTUNITY,
      sourceData: { intent: 'vs-review' },
    });
    await render(false);
    const stages = [...container.querySelectorAll('[data-stage="compare"]')];
    // One among the badges under the title, one in Source Data.
    expect(stages.map((s) => s.textContent)).toEqual(['Compare · MOFU', 'Compare · MOFU']);
    expect(stages[0].getAttribute('title')).toBe('Comparisons and X vs Y questions');
    const stat = stages[1].closest('div.rounded-lg')!;
    expect(stat.textContent).toBe('Funnel StageCompare · MOFU');
  });

  it('shows no funnel stage without an intent', async () => {
    await render(false);
    expect(container.querySelector('[data-stage]')).toBeNull();
    expect(container.textContent).not.toContain('Funnel Stage');
  });

  it('shows the briefs left this period', async () => {
    content.getBriefQuota.mockResolvedValue({ used: 3, limit: 10, remaining: 7 });
    await render(false);
    expect(container.textContent).toContain('No Content Brief Yet');
    expect(container.textContent).toContain('7/10 briefs remaining this billing period');
  });
});

describe("the opportunity panel's costly AI work", () => {
  const labels = () =>
    [...document.body.querySelectorAll('button, [role="menuitem"]')].map((el) =>
      el.textContent?.trim(),
    );
  const openMore = () =>
    act(async () => container.querySelector<HTMLElement>('[aria-label="More actions"]')!.click());

  it('offers an admin or a manager Build brief and Another angle', async () => {
    await render(false);
    expect(labels()).toContain('Build brief');
    expect(labels()).toContain('Build brief');
    await openMore();
    expect(labels()).toContain('Another angle');
  });

  it('leaves them out for an analyst or an agency partner, saying who generates a brief', async () => {
    viewer.canManage = false;
    await render(false);
    expect(labels()).not.toContain('Build brief');
    expect(labels()).not.toContain('Build brief');
    expect(container.textContent).toContain('Ask an admin or a manager to generate a brief.');
    await openMore();
    expect(labels()).not.toContain('Another angle');
  });
});

// Sending to the webhook is for admins and managers too (2026-11-03).
describe("the opportunity panel's Send to Workflow and Dismiss", () => {
  const menuItems = async () => {
    await act(async () =>
      container.querySelector<HTMLElement>('[aria-label="More actions"]')!.click(),
    );
    return [...document.body.querySelectorAll('[role="menuitem"]')].map((el) => el.textContent);
  };

  it('is offered to an admin or a manager', async () => {
    await render(false);
    const items = await menuItems();
    expect(items).toContain('Send to Workflow');
    expect(items).toContain('Dismiss');
  });

  it('is left out for an analyst or an agency partner, who keep Mark as reviewed', async () => {
    viewer.canManage = false;
    await render(false);
    const items = await menuItems();
    expect(items).toContain('Mark as reviewed');
    expect(items).not.toContain('Send to Workflow');
    expect(items).not.toContain('Dismiss');
  });
});

// The bulk Dismiss says dismissed ones can be restored (UX-08).
describe("a dismissed opportunity's Restore", () => {
  const menuItems = async () => {
    await act(async () =>
      container.querySelector<HTMLElement>('[aria-label="More actions"]')!.click(),
    );
    return [...document.body.querySelectorAll('[role="menuitem"]')].map((el) => el.textContent);
  };

  it('brings it back as New for an admin or a manager', async () => {
    content.getOpportunity.mockResolvedValue({ ...OPPORTUNITY, status: 'dismissed' });
    content.updateOpportunityStatus.mockResolvedValue({ ...OPPORTUNITY, status: 'new' });
    await render(false);
    await moreItem('Restore');
    expect(content.updateOpportunityStatus).toHaveBeenCalledWith('o1', 'new');
  });

  it('is left out for an analyst or an agency partner', async () => {
    viewer.canManage = false;
    content.getOpportunity.mockResolvedValue({ ...OPPORTUNITY, status: 'dismissed' });
    await render(false);
    expect(await menuItems()).not.toContain('Restore');
  });
});

describe("the panel's Send to Workflow asks first (UX-02)", () => {
  const dialogText = () => document.body.querySelector('[role="dialog"]')?.textContent ?? '';
  const dialogButton = (name: string) =>
    [...document.body.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].find(
      (b) => b.textContent?.trim() === name,
    )!;
  const items = () =>
    [...document.body.querySelectorAll('[role="menuitem"]')].map((el) => el.textContent);

  it('on its own page: names the host and sends only once confirmed', async () => {
    content.sendToWebhook.mockResolvedValue({ success: true, webhookStatus: 200 });
    await render(false);
    await moreItem('Send to Workflow');
    expect(dialogText()).toContain('Send this opportunity to your workflow?');
    expect(dialogText()).toContain('hooks.example');
    expect(content.sendToWebhook).not.toHaveBeenCalled();
    await act(async () => dialogButton('Send').click());
    expect(content.sendToWebhook).toHaveBeenCalledExactlyOnceWith('o1');
  });

  it('on its own page: leaves Send out while no webhook takes opportunities', async () => {
    content.getWorkflowDestination.mockResolvedValueOnce({ ready: false, host: null });
    await render(false);
    await act(async () =>
      container.querySelector<HTMLElement>('[aria-label="More actions"]')!.click(),
    );
    expect(items()).not.toContain('Send to Workflow');
  });

  it("in the list's drawer: asks with the list's question, and offers Connect a workflow", async () => {
    content.sendToWebhook.mockResolvedValue({ success: true, webhookStatus: 200 });
    const ask = vi.fn();
    const connect = vi.fn();
    await render(false, { workflowSend: { missing: false, ask, connect } });
    // The list reads the webhook: the panel doesn't.
    expect(content.getWorkflowDestination).not.toHaveBeenCalled();
    await moreItem('Send to Workflow');
    expect(content.sendToWebhook).not.toHaveBeenCalled();
    expect(ask).toHaveBeenCalledTimes(1);
    await act(async () => ask.mock.calls[0][0]());
    expect(content.sendToWebhook).toHaveBeenCalledExactlyOnceWith('o1');

    act(() => root.unmount());
    root = createRoot(container);
    await render(false, { workflowSend: { missing: true, ask, connect } });
    await moreItem('Connect a workflow');
    expect(connect).toHaveBeenCalledTimes(1);
  });
});

describe('no estimated AI searches (owner, 2026-12-14)', () => {
  it('shows the source data without the AI volume it kept', async () => {
    content.getOpportunity.mockResolvedValue({
      ...OPPORTUNITY,
      sourceData: {
        promptText: 'Which coffee subscription is best for an office?',
        estAiVolume: 12000,
        questionVolume: 3000,
        visibilityScore: 40,
      },
    });
    await render(false);
    const text = container.textContent ?? '';
    expect(text).toContain('Which coffee subscription is best for an office?');
    expect(text).toContain('40%');
    expect(text).not.toContain('Est. AI Volume');
    expect(text).not.toContain('/mo');
    expect(text).not.toMatch(/12,000|3,000/);
  });
});

describe("its own page (the owner's plan, step 9's detail pages)", () => {
  it('hands the page the opportunity once read, for Chat’s side panel', async () => {
    const onOpportunity = vi.fn();
    await act(async () => {
      root.render(
        <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
          <OpportunityDetail id="o1" onOpportunity={onOpportunity} />
        </NextIntlClientProvider>,
      );
    });
    await act(async () => {});
    expect(onOpportunity).toHaveBeenLastCalledWith(OPPORTUNITY);
  });
});

describe("the panel's Mark as reviewed", () => {
  const menuItems = async () => {
    await act(async () =>
      container.querySelector<HTMLElement>('[aria-label="More actions"]')!.click(),
    );
    const items = [...document.body.querySelectorAll('[role="menuitem"]')].map(
      (el) => el.textContent,
    );
    await act(async () => {
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    return items;
  };

  it('shows Reviewed at once and keeps the copy the server saved, with no second read', async () => {
    let save!: (saved: ContentOpportunity) => void;
    content.updateOpportunityStatus.mockReturnValueOnce(
      new Promise<ContentOpportunity>((resolve) => (save = resolve)),
    );
    const onChanged = vi.fn();
    await render(false, { onChanged });
    const reads = content.getOpportunity.mock.calls.length;
    await moreItem('Mark as reviewed');

    expect(content.updateOpportunityStatus).toHaveBeenCalledExactlyOnceWith('o1', 'reviewed');
    expect(await menuItems()).not.toContain('Mark as reviewed');
    await act(async () => save({ ...OPPORTUNITY, status: 'reviewed' }));
    expect(onChanged).toHaveBeenCalledOnce();
    expect(content.getOpportunity.mock.calls.length).toBe(reads);
  });

  it('goes back to New when the review is not saved', async () => {
    content.updateOpportunityStatus.mockRejectedValueOnce(new Error('down'));
    await render(false);
    await moreItem('Mark as reviewed');
    await act(async () => {});
    expect(await menuItems()).toContain('Mark as reviewed');
  });
});
