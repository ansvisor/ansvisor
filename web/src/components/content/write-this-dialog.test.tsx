import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import type { AiUsage } from '@/lib/billing/ai-usage';
import type { ContentOpportunity } from '@/types';
import { WriteThisDialog } from './write-this-dialog';

const createContentDraft = vi.fn();
const importContentPage = vi.fn();
const startAgentWriting = vi.fn();
vi.mock('@/lib/actions/content-drafts', () => ({
  createContentDraft: (...args: unknown[]) => createContentDraft(...args),
  importContentPage: (...args: unknown[]) => importContentPage(...args),
  startAgentWriting: (...args: unknown[]) => startAgentWriting(...args),
}));
// What the agent is given is agent-write.test.ts's; here, that Write this hands it over.
const agentWriteRequest = vi.fn();
const describeRule = vi.fn();
vi.mock('@/lib/content/agent-write', () => ({
  agentWriteRequest: (...args: unknown[]) => agentWriteRequest(...args),
  useRuleDescriber: () => describeRule,
}));
let usage: AiUsage | null | undefined;
vi.mock('@/components/providers/ai-usage-provider', () => ({
  useAiUsage: () => ({ usage, refresh: () => {} }),
}));
const push = vi.fn();
vi.mock('@/i18n/navigation', () => ({ useRouter: () => ({ push }) }));
const toast = vi.hoisted(() =>
  Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() }),
);
vi.mock('sonner', () => ({ toast }));
const analytics = vi.hoisted(() => ({ track: vi.fn() }));
vi.mock('@/lib/analytics', () => analytics);
/** The content_generate events sent, in order. */
const flows = () =>
  analytics.track.mock.calls.filter(([event]) => String(event).startsWith('flow_'));
const STARTED = ['flow_started', { flow: 'content_generate' }];
const failed = (code: string | null) => [
  'flow_failed',
  { flow: 'content_generate', error_code: code },
];

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const opportunity = (over: Partial<ContentOpportunity> = {}): ContentOpportunity =>
  ({
    id: 'o1',
    brandId: 'b1',
    clusterId: 'c1',
    decision: 'create',
    title: 'Create an office coffee subscription page for teams',
    type: 'owned',
    status: 'new',
    impact: 'medium',
    opportunityScore: 75,
    sourceData: { prompts: [{ id: 'p1' }, { id: 'p2' }, { id: 'p3' }, { id: 'p4' }] },
    createdAt: '2026-10-30T00:00:00Z',
    updatedAt: '2026-10-30T00:00:00Z',
    ...over,
  }) as ContentOpportunity;

const STARTER: AiUsage = {
  plan: 'starter',
  planName: 'Starter',
  periodStart: '2026-10-20T00:00:00Z',
  periodEnd: '2026-11-20T00:00:00Z',
  unlimited: false,
  percentUsed: 41.2,
  features: [],
  estimates: { writeThis: 3.4 },
};

let container: HTMLDivElement;
let root: Root;
const onOpenChange = vi.fn();

async function render(opp: ContentOpportunity | null) {
  await act(async () =>
    root.render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <WriteThisDialog opportunity={opp} onOpenChange={onOpenChange} siteType="b2b" />
      </NextIntlClientProvider>,
    ),
  );
}
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');
const button = (name: string) =>
  [...document.querySelectorAll<HTMLButtonElement>('button')].find(
    (b) => b.textContent?.trim() === name,
  )!;
const click = async (el: HTMLElement) => {
  await act(async () => el.click());
};

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  usage = STARTER;
  createContentDraft.mockReset().mockResolvedValue('d9');
  importContentPage.mockReset();
  startAgentWriting.mockReset().mockResolvedValue({ started: true });
  agentWriteRequest.mockReset().mockResolvedValue({ sources: 'kept', rules: [] });
  push.mockReset();
  onOpenChange.mockReset();
  toast.error.mockReset();
  analytics.track.mockClear();
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.replaceChildren();
});

describe('WriteThisDialog', () => {
  it('says what happens, from how many prompts, and what it takes of the month’s AI usage', async () => {
    await render(opportunity());
    const text = dialog()!.textContent;
    expect(text).toContain('Write this page');
    expect(text).toContain('Create an office coffee subscription page for teams');
    expect(text).toContain(
      "From the opportunity's 4 prompts, their fan-outs and the pages AI cites for them.",
    );
    expect(text).toContain('The Content Agent writes the page from the brief');
    expect(text).toContain(
      'The editor opens as it writes. When you mark it ready, you get a free estimate of its Site Audit score. Nothing is published.',
    );
    expect(text).toContain('Uses about 3% of your monthly AI usage · 41.2% used so far');
  });

  it('says what it is at while it starts: the live page read first', async () => {
    let read!: (value: unknown) => void;
    importContentPage.mockReturnValue(new Promise((resolve) => (read = resolve)));
    let agent!: (value: unknown) => void;
    startAgentWriting.mockReturnValue(new Promise((resolve) => (agent = resolve)));
    await render(
      opportunity({
        decision: 'optimize',
        sourceData: { targetPages: [{ url: 'https://acme.example/plans', title: null }] },
      } as unknown as Partial<ContentOpportunity>),
    );
    const stage = () => document.querySelector('[data-slot="write-this-stage"]')?.textContent;
    expect(stage()).toBeUndefined();
    await click(button('Write this'));
    expect(stage()).toBe('Reading /plans. This can take a minute.');
    await act(async () => read({ page: { html: '<p>Plans</p>', author: null } }));
    expect(stage()).toBe('The agent is starting. The editor opens in a moment.');
    await act(async () => agent({ started: true }));
  });

  it('says a trial’s credit, a sliver as under 1%, and nothing where AI isn’t metered', async () => {
    usage = { ...STARTER, trial: true, estimates: { writeThis: 0.6 } };
    await render(opportunity());
    expect(dialog()!.textContent).toContain(
      'Uses under 1% of your trial AI credit · 41.2% used so far',
    );
    await render(null);
    usage = { ...STARTER, unlimited: true, percentUsed: null };
    await render(opportunity());
    expect(dialog()!.textContent).not.toContain('AI usage');
    usage = null;
    await render(opportunity({ id: 'o2' }));
    expect(dialog()!.textContent).not.toContain('AI usage');
  });

  it('starts the draft as Start would, has the agent build the brief first, and opens the editor', async () => {
    await render(
      opportunity({
        brief: { suggestedTitle: 'Office coffee subscriptions for teams' } as never,
      }),
    );
    await click(button('Write this'));
    expect(importContentPage).not.toHaveBeenCalled();
    expect(createContentDraft).toHaveBeenCalledWith('b1', {
      method: 'create',
      title: 'Office coffee subscriptions for teams',
      pageType: expect.any(String),
      typePicked: false,
      source: { kind: 'opportunity', id: 'o1' },
      bodyHtml: undefined,
      sourceUrl: undefined,
    });
    expect(agentWriteRequest).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'd9', brandId: 'b1', method: 'create', bodyHtml: '' }),
      describeRule,
    );
    expect(startAgentWriting).toHaveBeenCalledWith('d9', 'b1', {
      sources: 'kept',
      rules: [],
      buildBrief: true,
    });
    expect(push).toHaveBeenCalledWith('/dashboard/content/editor/d9');
    expect(toast.error).not.toHaveBeenCalled();
    expect(flows()).toEqual([STARTED, ['flow_completed', { flow: 'content_generate' }]]);
    expect(JSON.stringify(analytics.track.mock.calls)).not.toContain('coffee');
  });

  it('reads an existing page first, and has the agent suggest changes to it', async () => {
    const author = { name: 'Ada Lovelace', title: null, photoUrl: null, sameAs: [] };
    importContentPage.mockResolvedValue({
      page: { html: '<h1>Espresso guide</h1><p>Our picks.</p>', title: 'Espresso guide', author },
    });
    await render(
      opportunity({
        decision: 'refresh',
        sourceData: {
          prompts: [{ id: 'p1' }],
          targetPages: [{ url: 'https://acme.example/guides/espresso', title: 'Espresso guide' }],
        } as never,
      }),
    );
    expect(dialog()!.textContent).toContain(
      'The Content Agent suggests changes to /guides/espresso from the brief',
    );
    await click(button('Write this'));
    expect(importContentPage).toHaveBeenCalledWith('b1', 'https://acme.example/guides/espresso');
    expect(createContentDraft).toHaveBeenCalledWith(
      'b1',
      expect.objectContaining({
        method: 'optimize',
        title: 'Espresso guide',
        bodyHtml: expect.stringContaining('Our picks.'),
        sourceUrl: 'https://acme.example/guides/espresso',
        pageAuthor: author,
      }),
    );
    expect(startAgentWriting).toHaveBeenCalledWith(
      'd9',
      'b1',
      expect.objectContaining({ buildBrief: true }),
    );
  });

  it('offers to expand a similar page of the site, a new page by default', async () => {
    importContentPage.mockResolvedValue({
      page: { html: '<h1>Office coffee</h1><p>Old.</p>', title: 'Office coffee', author: null },
    });
    await render(
      opportunity({
        sourceData: {
          prompts: [{ id: 'p1' }],
          consideredPages: [
            {
              url: 'https://acme.example/guides/office-coffee',
              title: 'Office coffee',
              reason: 'Covers office coffee, not teams',
            },
          ],
        } as never,
      }),
    );
    const text = dialog()!.textContent;
    expect(text).toContain('Your site has a similar page');
    expect(text).toContain('Covers office coffee, not teams');
    const radios = [...document.querySelectorAll<HTMLButtonElement>('[role="radio"]')];
    expect(radios.map((r) => r.getAttribute('aria-checked'))).toEqual(['true', 'false']);
    await click(radios[1]);
    expect(dialog()!.textContent).toContain(
      'The Content Agent suggests changes to /guides/office-coffee from the brief',
    );
    await click(button('Write this'));
    expect(importContentPage).toHaveBeenCalledWith(
      'b1',
      'https://acme.example/guides/office-coffee',
    );
    expect(createContentDraft).toHaveBeenCalledWith(
      'b1',
      expect.objectContaining({
        method: 'optimize',
        sourceUrl: 'https://acme.example/guides/office-coffee',
      }),
    );
  });

  describe('on a page of the brand’s', () => {
    const onPage = () =>
      opportunity({
        decision: 'optimize',
        sourceData: {
          targetPages: [{ url: 'https://acme.example/espresso', title: null }],
        } as never,
      });
    const own = () => [
      ...document.querySelectorAll<HTMLButtonElement>(
        '[data-slot="write-this-own"] [role="radio"]',
      ),
    ];

    it('improves the page by default, reading it first', async () => {
      importContentPage.mockResolvedValue({
        page: {
          url: 'https://acme.example/espresso',
          title: 'Espresso',
          html: '<h1>E</h1>',
          author: null,
        },
      });
      await render(onPage());
      expect(own().map((r) => [r.textContent, r.getAttribute('aria-checked')])).toEqual([
        ['Improve /espressoSuggests changes to your live page', 'true'],
        [
          'Write a new page on this topicFrom the brief, as a new page. Your page stays as it is.',
          'false',
        ],
      ]);
      await click(button('Write this'));
      expect(importContentPage).toHaveBeenCalled();
      expect(createContentDraft).toHaveBeenCalledWith(
        'b1',
        expect.objectContaining({ method: 'optimize', sourceUrl: 'https://acme.example/espresso' }),
      );
    });

    it('writes a new page on the topic instead, leaving the page alone', async () => {
      await render(onPage());
      await click(own()[1]);
      expect(dialog()!.textContent).toContain('The Content Agent writes the page from the brief');
      await click(button('Write this'));
      expect(importContentPage).not.toHaveBeenCalled();
      expect(createContentDraft).toHaveBeenCalledWith(
        'b1',
        expect.objectContaining({ method: 'create', sourceUrl: undefined }),
      );
      expect(startAgentWriting).toHaveBeenCalledWith(
        expect.any(String),
        'b1',
        expect.objectContaining({ buildBrief: true }),
      );
    });

    it('offers no such choice for a new page', async () => {
      await render(opportunity());
      expect(own()).toEqual([]);
    });
  });

  it('shows no choice where the site has no similar page', async () => {
    await render(opportunity());
    expect(document.querySelector('[data-slot="write-this-similar"]')).toBeNull();
  });

  it('suggests changes to the start of a long page, and says the rest is not in the draft', async () => {
    importContentPage.mockResolvedValue({
      page: {
        url: 'https://acme.example/espresso',
        title: 'Espresso',
        html: '<h1>Espresso</h1><p>Start</p>',
        author: null,
        partial: true,
      },
    });
    await render(
      opportunity({
        decision: 'optimize',
        sourceData: {
          targetPages: [{ url: 'https://acme.example/espresso', title: null }],
        } as never,
      }),
    );
    await click(button('Write this'));
    expect(createContentDraft).toHaveBeenCalledWith(
      'b1',
      expect.objectContaining({ method: 'optimize', sourceUrl: 'https://acme.example/espresso' }),
    );
    expect(toast.warning).toHaveBeenCalledWith(
      "Only the start of /espresso was read: the page is too long. The agent suggests changes to that part. The rest of the page isn't in the draft, so keep it when you publish.",
      expect.anything(),
    );
  });

  it('names a page too large to read in its note', async () => {
    importContentPage.mockResolvedValue({ error: 'too_large' });
    await render(
      opportunity({
        decision: 'optimize',
        sourceData: {
          targetPages: [{ url: 'https://acme.example/espresso', title: null }],
        } as never,
      }),
    );
    await click(button('Write this'));
    expect(toast.info.mock.calls[0][0]).toContain(
      "Couldn't read /espresso: it's too large to read.",
    );
  });

  it('writes a new version from the brief when the existing page can’t be read, and says why', async () => {
    importContentPage.mockResolvedValue({ error: 'http_error', status: 403 });
    await render(
      opportunity({
        decision: 'optimize',
        sourceData: {
          targetPages: [{ url: 'https://acme.example/espresso', title: null }],
        } as never,
      }),
    );
    await click(button('Write this'));
    expect(createContentDraft).toHaveBeenCalledWith(
      'b1',
      expect.objectContaining({
        method: 'create',
        sourceUrl: 'https://acme.example/espresso',
        bodyHtml: undefined,
      }),
    );
    expect(startAgentWriting).toHaveBeenCalledWith(
      expect.any(String),
      'b1',
      expect.objectContaining({ buildBrief: true }),
    );
    expect(toast.info).toHaveBeenCalledWith(
      "Couldn't read /espresso: its site turned the read away. The agent is writing a new version of it from the brief. To optimize the live page instead, paste its text in the editor.",
      expect.anything(),
    );
    expect(toast.error).not.toHaveBeenCalled();
    expect(push).toHaveBeenCalled();
    expect(flows()).toEqual([STARTED, ['flow_completed', { flow: 'content_generate' }]]);
  });

  it('keeps the draft in the Library, to open, when the agent can’t start', async () => {
    startAgentWriting.mockResolvedValue({ error: 'ai_budget' });
    await render(opportunity());
    await click(button('Write this'));
    expect(push).not.toHaveBeenCalled();
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(toast.error).toHaveBeenCalledWith(
      "This month's AI usage is spent, so the agent didn't start. The draft is in the Library for you to write.",
      expect.objectContaining({ action: expect.objectContaining({ label: 'Open draft' }) }),
    );
    expect(flows()).toEqual([STARTED, failed('ai_budget')]);
  });

  it('says it couldn’t start when the draft can’t be made', async () => {
    createContentDraft.mockRejectedValue(new Error('down'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await render(opportunity());
    await click(button('Write this'));
    expect(startAgentWriting).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith(messages.contentEditor.newContent.start.failed);
    expect(flows()).toEqual([STARTED, failed(null)]);
  });
});
