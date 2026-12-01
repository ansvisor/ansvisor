import { act, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../../messages/en.json';
import type { ContentOpportunity } from '@/types';
import { useWriteTopicContent } from './_use-write-content';

/**
 * The Overview's first moves' Create content (the owner, 1 Dec 2026: "it
 * should have created the content"): the topic's suggestion is written, then
 * the page from it as Write this does, and the toast's Open goes to the
 * draft. When the draft can't start, Open goes to the suggestion. Without
 * `draft` (the Opportunities card's Suggest content), only the suggestion.
 */

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const content = vi.hoisted(() => ({
  generateOpportunitiesOnDemand: vi.fn(),
  getGenerationJobStatus: vi.fn(),
  getOpportunity: vi.fn(),
}));
vi.mock('@/lib/actions/content', () => content);
const drafts = vi.hoisted(() => ({
  createContentDraft: vi.fn(),
  importContentPage: vi.fn(),
  startAgentWriting: vi.fn(),
  getContentDraft: vi.fn(),
}));
vi.mock('@/lib/actions/content-drafts', () => drafts);
// What the agent is given is agent-write.test.ts's; here, that it is handed over.
vi.mock('@/lib/content/agent-write', () => ({
  agentWriteRequest: vi.fn(async () => ({ sources: 'kept', rules: [] })),
  useRuleDescriber: () => vi.fn(),
}));
const push = vi.hoisted(() => vi.fn());
vi.mock('@/i18n/navigation', () => ({ useRouter: () => ({ push }) }));
const toast = vi.hoisted(() => ({
  loading: vi.fn<(text: string, options?: unknown) => string>(() => 't1'),
  success: vi.fn(),
  error: vi.fn(),
  info: vi.fn(),
  dismiss: vi.fn(),
}));
vi.mock('sonner', () => ({ toast }));
vi.mock('@/lib/analytics', () => ({ track: vi.fn() }));
vi.mock('@/stores/use-brand-store', () => ({
  useBrandStore: (pick: (s: unknown) => unknown) =>
    pick({ brands: [{ id: 'b1', language: 'en', siteType: 'b2b' }] }),
}));

const opportunity = (over: Partial<ContentOpportunity> = {}): ContentOpportunity =>
  ({
    id: 'o1',
    brandId: 'b1',
    clusterId: 'c1',
    decision: 'create',
    title: 'Create a guide to the topic',
    type: 'owned',
    status: 'new',
    impact: 'high',
    opportunityScore: 70,
    sourceData: {},
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
    ...over,
  }) as ContentOpportunity;

let container: HTMLDivElement;
let root: Root;
const hook: { write?: ReturnType<typeof useWriteTopicContent> } = {};

function Harness({ draft }: { draft: boolean }) {
  const write = useWriteTopicContent('b1', { draft });
  useEffect(() => {
    hook.write = write;
  }, [write]);
  return null;
}

async function render(draft: boolean) {
  await act(async () =>
    root.render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <Harness draft={draft} />
      </NextIntlClientProvider>,
    ),
  );
}

/** Starts Create content and lets the waits run out; resolves to what the hook did. */
async function run() {
  let written: boolean | undefined;
  await act(async () => {
    const pending = hook.write!({ topicId: 'topic-1', idea: null, description: 'Topic A' }).then(
      (w) => (written = w),
    );
    await vi.advanceTimersByTimeAsync(60_000);
    await pending;
  });
  return written;
}

/** The last toast call's action, clicked. */
const clickAction = (fn: { mock: { calls: unknown[][] } }) =>
  (fn.mock.calls.at(-1)![1] as { action: { onClick: () => void } }).action.onClick();

beforeEach(() => {
  vi.useFakeTimers();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  for (const fn of [...Object.values(content), ...Object.values(drafts), ...Object.values(toast)]) {
    fn.mockReset();
  }
  toast.loading.mockReturnValue('t1');
  push.mockReset();
  content.generateOpportunitiesOnDemand.mockResolvedValue({ ok: true, jobId: 'j1', count: 1 });
  content.getGenerationJobStatus.mockResolvedValue({
    status: 'completed',
    progress: null,
    result: { generated: 1, opportunityIds: ['o1'] },
    failedReason: null,
  });
  content.getOpportunity.mockResolvedValue(opportunity());
  drafts.createContentDraft.mockResolvedValue('d1');
  drafts.startAgentWriting.mockResolvedValue({ started: true });
  // Writing on the first look, done on the next.
  drafts.getContentDraft
    .mockResolvedValueOnce({ id: 'd1', agentState: 'writing' })
    .mockResolvedValue({ id: 'd1', agentState: null });
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
});

describe('useWriteTopicContent with draft (first moves)', () => {
  it('writes the suggestion, then its draft, and Open goes to the draft', async () => {
    await render(true);
    expect(await run()).toBe(true);

    expect(content.generateOpportunitiesOnDemand).toHaveBeenCalledWith(
      expect.objectContaining({ brandId: 'b1', count: 1, topicId: 'topic-1' }),
    );
    expect(content.getOpportunity).toHaveBeenCalledWith('o1');
    expect(drafts.createContentDraft).toHaveBeenCalledWith(
      'b1',
      expect.objectContaining({
        method: 'create',
        title: 'Create a guide to the topic',
        source: { kind: 'opportunity', id: 'o1' },
      }),
    );
    expect(drafts.startAgentWriting).toHaveBeenCalledWith(
      'd1',
      'b1',
      expect.objectContaining({ buildBrief: true }),
    );
    // The toast says where it is: the suggestion, the draft, then ready.
    expect(toast.loading.mock.calls.map(([text]) => text)).toEqual([
      'Writing a content suggestion…',
      'Writing a draft…',
    ]);
    expect(toast.success).toHaveBeenCalledTimes(1);
    expect(toast.success.mock.calls[0][0]).toBe('Draft ready');
    expect(toast.success.mock.calls[0][1]).toMatchObject({ id: 't1', description: 'Topic A' });
    clickAction(toast.success);
    expect(push).toHaveBeenCalledWith('/dashboard/content/editor/d1');
  });

  it('falls back to the suggestion when the agent can’t start, saying why', async () => {
    drafts.startAgentWriting.mockResolvedValue({ error: 'ai_budget' });
    await render(true);
    expect(await run()).toBe(true);

    expect(toast.success).not.toHaveBeenCalled();
    expect(drafts.getContentDraft).not.toHaveBeenCalled();
    expect(toast.error.mock.calls[0][0]).toBe(
      'Content suggestion created, but no draft was started',
    );
    expect(toast.error.mock.calls[0][1]).toMatchObject({
      description: expect.stringContaining("This month's AI usage is spent"),
      action: { label: 'Open suggestion' },
    });
    clickAction(toast.error);
    expect(push).toHaveBeenCalledWith('/dashboard/content?opportunity=o1');
  });

  it('starts no draft for earned content, and opens the suggestion', async () => {
    content.getOpportunity.mockResolvedValue(opportunity({ type: 'earned' }));
    await render(true);
    await run();

    expect(drafts.createContentDraft).not.toHaveBeenCalled();
    expect(toast.error.mock.calls[0][1]).toMatchObject({
      description: "This suggestion is for other sites, so there's no page of yours to draft.",
    });
    clickAction(toast.error);
    expect(push).toHaveBeenCalledWith('/dashboard/content?opportunity=o1');
  });

  it('says the draft failed when the agent marks it so, with Open on the draft', async () => {
    drafts.getContentDraft.mockReset().mockResolvedValue({ id: 'd1', agentState: 'failed' });
    await render(true);
    await run();

    expect(toast.error.mock.calls[0][0]).toBe("The draft couldn't be written");
    clickAction(toast.error);
    expect(push).toHaveBeenCalledWith('/dashboard/content/editor/d1');
  });

  it('writes no draft when no suggestion was written', async () => {
    content.generateOpportunitiesOnDemand.mockResolvedValue({
      ok: false,
      error: 'quota',
      failure: 'plan',
      quotaExhausted: true,
    });
    await render(true);
    expect(await run()).toBe(false);

    expect(toast.error.mock.calls[0][0]).toBe('Monthly content limit reached');
    expect(drafts.createContentDraft).not.toHaveBeenCalled();
  });
});

describe('useWriteTopicContent without draft (Opportunities’ Suggest content)', () => {
  it('writes the suggestion only, and Open goes to it', async () => {
    await render(false);
    expect(await run()).toBe(true);

    expect(content.getOpportunity).not.toHaveBeenCalled();
    expect(drafts.createContentDraft).not.toHaveBeenCalled();
    expect(toast.success.mock.calls[0][0]).toBe('Content suggestion created');
    clickAction(toast.success);
    expect(push).toHaveBeenCalledWith('/dashboard/content?opportunity=o1');
  });
});
