import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ContentOpportunity, OpportunityBasket } from '@/types';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const getOpportunityBasket = vi.fn<(id: string) => Promise<OpportunityBasket>>();
vi.mock('@/lib/actions/content', () => ({
  getOpportunityBasket: (id: string) => getOpportunityBasket(id),
}));

const { useOpportunityBasket } = await import('./use-opportunity-basket');

type Read = ReturnType<typeof useOpportunityBasket>;

function Probe({ opportunity, seen }: { opportunity: ContentOpportunity; seen: Read[] }) {
  seen.push(useOpportunityBasket(opportunity));
  return null;
}

let root: Root;

async function render(opportunity: ContentOpportunity): Promise<Read[]> {
  const seen: Read[] = [];
  root = createRoot(document.createElement('div'));
  await act(async () => root.render(<Probe opportunity={opportunity} seen={seen} />));
  return seen;
}

const opportunity = (over: Partial<ContentOpportunity> = {}): ContentOpportunity => ({
  id: 'o1',
  brandId: 'b1',
  clusterId: 'c1',
  promptId: 'p1',
  title: 'Espresso grinders',
  description: '',
  type: 'owned',
  impact: 'high',
  opportunityScore: 70,
  status: 'new',
  sourceData: { prompts: ['a', 'b', 'c'] },
  createdAt: '2026-09-01T00:00:00.000Z',
  updatedAt: '2026-09-01T00:00:00.000Z',
  ...over,
});

const basket = (ids: string[]): OpportunityBasket => ({
  clusters: [
    {
      id: 'c1',
      label: 'Grinders',
      need: '',
      topicName: null,
      prompts: ids.map((id) => ({ id, text: id })),
    },
  ],
  queries: [],
});

// Braces: a function returned from beforeEach runs as its cleanup.
beforeEach(() => {
  getOpportunityBasket.mockReset();
});

afterEach(() => act(() => root.unmount()));

describe('useOpportunityBasket', () => {
  it("reads a group's basket once and hands it on", async () => {
    getOpportunityBasket.mockResolvedValue(basket(['p1', 'p2']));
    const seen = await render(opportunity());

    expect(seen[0].basket).toBeNull();
    const last = seen.at(-1)!;
    expect(last.basket?.clusters[0].prompts).toHaveLength(2);
    expect(last.basketFailed).toBe(false);
    expect(getOpportunityBasket).toHaveBeenCalledExactlyOnceWith('o1');
  });

  it('reads no basket for an opportunity about one prompt', async () => {
    const last = (await render(opportunity({ clusterId: null }))).at(-1)!;

    expect(getOpportunityBasket).not.toHaveBeenCalled();
    expect(last).toEqual({ basket: null, basketFailed: false });
  });

  it('says when the basket could not be read', async () => {
    getOpportunityBasket.mockRejectedValue(new Error('down'));
    const last = (await render(opportunity())).at(-1)!;

    expect(last).toEqual({ basket: null, basketFailed: true });
  });
});
