import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import type { ContentOpportunity } from '@/types';

const content = vi.hoisted(() => ({
  getOpportunities: vi.fn(),
  getOpportunityColumns: vi.fn(),
}));
vi.mock('@/lib/actions/content', () => content);
// The board reads through a route (content-reads.ts): the same mocks answer.
vi.mock('@/lib/content-reads', () => content);
const toast = vi.hoisted(() => Object.assign(vi.fn(), { error: vi.fn() }));
vi.mock('sonner', () => ({ toast }));

const { OpportunityBoard } = await import('./opportunity-board');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const opp = (id: string, status: string, extra: Partial<ContentOpportunity> = {}) =>
  ({
    id,
    brandId: 'b1',
    title: `Opportunity ${id}`,
    description: null,
    type: 'owned',
    impact: 'high',
    opportunityScore: 71.6,
    status,
    source: 'system',
    sourceData: {},
    createdAt: '2026-12-01T10:00:00Z',
    updatedAt: '2026-12-01T10:00:00Z',
    ...extra,
  }) as unknown as ContentOpportunity;

// The new column holds 45 in all; the rest one each, but done, which is empty.
const columnsRead = (columns: { status: string; limit: number }[]) =>
  columns.map(({ status, limit }) => {
    if (status === 'new') {
      const all = Array.from({ length: 45 }, (_, i) => opp(`n${i}`, 'new'));
      return { status, opportunities: all.slice(0, limit), total: 45 };
    }
    if (status === 'done') return { status, opportunities: [], total: 0 };
    return { status, opportunities: [opp(status, status)], total: 1 };
  });

let container: HTMLDivElement;
let root: Root;
const onOpen = vi.fn();
const onReviewed = vi.fn();

async function render(props: { filters?: Record<string, string>; version?: number } = {}) {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <OpportunityBoard
          brandId="b1"
          filters={props.filters ?? { status: 'done', impact: 'high', sort: 'score' }}
          version={props.version ?? 1}
          onOpen={onOpen}
          onReviewed={onReviewed}
        />
      </NextIntlClientProvider>,
    );
  });
  await act(async () => {});
}

const column = (status: string) =>
  container.querySelector<HTMLElement>(`[data-column="${status}"]`)!;
const cards = (status: string) => column(status).querySelectorAll('[data-slot="opportunity-card"]');
const more = (status: string) =>
  column(status).querySelector<HTMLButtonElement>('[data-action="content.board.more"]');

beforeEach(() => {
  vi.clearAllMocks();
  content.getOpportunityColumns.mockImplementation(async (_b, _f, columns) => columnsRead(columns));
  content.getOpportunities.mockImplementation(async (_b, filters) => {
    const all = Array.from({ length: 45 }, (_, i) => opp(`n${i}`, 'new'));
    return {
      opportunities: all.slice(filters.offset, filters.offset + filters.limit),
      total: 45,
      aggregates: { avgScore: 0, highImpactCount: 0, sentCount: 0, signalCount: 0 },
    };
  });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('OpportunityBoard', () => {
  it("reads every column in one call, with the list's filters but not its status", async () => {
    await render();
    expect(content.getOpportunityColumns).toHaveBeenCalledOnce();
    const [brandId, filters, columns] = content.getOpportunityColumns.mock.lastCall!;
    expect(brandId).toBe('b1');
    expect(filters).toEqual({ impact: 'high', sort: 'score' });
    expect(columns.map((c: { status: string }) => c.status)).toEqual([
      'new',
      'reviewed',
      'sent',
      'in_progress',
      'done',
    ]);
  });

  it("titles each column with the list's status and the server's count, and says an empty one is empty", async () => {
    await render();
    const headings = [...container.querySelectorAll('h3')].map((h) => h.textContent);
    expect(headings).toEqual(['New45', 'Reviewed1', 'Sent to Workflow1', 'In Progress1', 'Done0']);
    expect(cards('new')).toHaveLength(20);
    expect(column('done').textContent).toContain('No opportunities here');
    // How the cards move is behind the page's (i), not a line over the columns.
    expect(container.textContent).not.toContain('Cards move on by themselves');
  });

  it("shows a card's impact, score and type; its title opens it", async () => {
    await render();
    const card = cards('reviewed')[0] as HTMLElement;
    expect(card.textContent).toContain('High');
    expect(card.querySelector('[data-slot="opportunity-card-score"]')?.textContent).toBe('Score72');
    expect(card.textContent).toContain('Owned');
    await act(async () =>
      card.querySelector<HTMLElement>('[data-action="content.board.open"]')!.click(),
    );
    expect(onOpen).toHaveBeenCalledExactlyOnceWith('reviewed');
  });

  it("shows a card's funnel stage beside its impact, and none without an intent (owner, 12 Dec 2026)", async () => {
    content.getOpportunityColumns.mockImplementation(async (_b, _f, columns) =>
      columnsRead(columns).map((c) =>
        c.status === 'reviewed'
          ? { ...c, opportunities: [opp('r1', 'reviewed', { sourceData: { intent: 'best-top' } })] }
          : c,
      ),
    );
    await render({ filters: { stage: 'choose' } });
    // The Board reads with the list's stage filter.
    expect(content.getOpportunityColumns.mock.lastCall![1]).toEqual({ stage: 'choose' });
    const card = cards('reviewed')[0] as HTMLElement;
    const stage = card.querySelector('[data-stage]')!;
    expect(stage.textContent).toBe('Choose · BOFU');
    expect(stage.getAttribute('title')).toBe('Best-of and recommendation questions');
    expect(stage.previousElementSibling?.textContent).toContain('High');
    expect(cards('sent')[0].querySelector('[data-stage]')).toBeNull();
  });

  it('offers Mark as reviewed on new cards only', async () => {
    await render();
    const reviewed = container.querySelectorAll('[data-action="content.board.reviewed"]');
    expect(reviewed).toHaveLength(20);
    expect(column('sent').querySelector('[data-action="content.board.reviewed"]')).toBeNull();
    await act(async () => (reviewed[0] as HTMLElement).click());
    expect(onReviewed).toHaveBeenCalledExactlyOnceWith('n0');
  });

  it('moves a card marked reviewed at once, before the save is back', async () => {
    let save!: (ok: boolean) => void;
    onReviewed.mockReturnValueOnce(new Promise<boolean>((resolve) => (save = resolve)));
    await render();
    const reads = content.getOpportunityColumns.mock.calls.length;
    await act(async () =>
      column('new').querySelector<HTMLElement>('[data-action="content.board.reviewed"]')!.click(),
    );
    expect(column('new').querySelector('h3')!.textContent).toBe('New44');
    expect(column('reviewed').querySelector('h3')!.textContent).toBe('Reviewed2');
    expect(cards('reviewed')[0].getAttribute('data-opportunity-id')).toBe('n0');
    await act(async () => save(true));
    expect(content.getOpportunityColumns.mock.calls.length).toBe(reads);
  });

  it('reads the board again when the review is not saved, and moves nothing while read-only', async () => {
    onReviewed.mockResolvedValueOnce(false);
    await render();
    const reads = content.getOpportunityColumns.mock.calls.length;
    await act(async () =>
      column('new').querySelector<HTMLElement>('[data-action="content.board.reviewed"]')!.click(),
    );
    await act(async () => {});
    expect(content.getOpportunityColumns.mock.calls.length).toBe(reads + 1);
    expect(cards('new')[0].getAttribute('data-opportunity-id')).toBe('n0');

    onReviewed.mockReturnValueOnce(undefined);
    await act(async () =>
      column('new').querySelector<HTMLElement>('[data-action="content.board.reviewed"]')!.click(),
    );
    expect(column('reviewed').querySelector('h3')!.textContent).toBe('Reviewed1');
  });

  it('reads the next 20 of a column from the server, then the last 5', async () => {
    await render();
    expect(more('new')?.textContent).toBe('Show 20 more');
    expect(more('reviewed')).toBeNull();

    await act(async () => more('new')!.click());
    expect(content.getOpportunities).toHaveBeenLastCalledWith('b1', {
      impact: 'high',
      sort: 'score',
      status: 'new',
      limit: 20,
      offset: 20,
    });
    expect(cards('new')).toHaveLength(40);
    expect(more('new')?.textContent).toBe('Show 5 more');

    await act(async () => more('new')!.click());
    expect(cards('new')).toHaveLength(45);
    expect(more('new')).toBeNull();
  });

  it('keeps the cards it showed when the list is read again, and starts over for other filters', async () => {
    await render();
    await act(async () => more('new')!.click());

    await render({ version: 2 });
    const limitOf = (status: string) =>
      (content.getOpportunityColumns.mock.lastCall![2] as { status: string; limit: number }[]).find(
        (c) => c.status === status,
      )!.limit;
    expect(limitOf('new')).toBe(40);
    expect(limitOf('sent')).toBe(20);
    expect(cards('new')).toHaveLength(40);

    await render({ filters: { impact: 'low', sort: 'score' }, version: 3 });
    expect(limitOf('new')).toBe(20);
  });

  it('says a failed read in each column, and Try again reads again', async () => {
    content.getOpportunityColumns.mockRejectedValueOnce(new Error('down'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await render();
    expect(column('new').textContent).toContain('Failed to load content opportunities');
    expect(cards('new')).toHaveLength(0);

    const retry = [...column('new').querySelectorAll('button')].find(
      (b) => b.textContent === 'Try again',
    )!;
    await act(async () => retry.click());
    expect(content.getOpportunityColumns).toHaveBeenCalledTimes(2);
    expect(cards('new')).toHaveLength(20);
  });
});
