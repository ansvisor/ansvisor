import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../messages/en.json';
import type { PromptSuggestion } from '@/lib/actions/prompt-suggestions';
import { KeywordImportReview, reviewGroups } from './_keyword-import-review';

/**
 * A keyword import's review (#3645): its prompts under their groups, ticked
 * to track; Track hands the ticked ones on.
 */

const getKeywordImport = vi.fn();
vi.mock('@/lib/actions/keyword-imports', () => ({
  getKeywordImport: (...args: unknown[]) => getKeywordImport(...args),
}));
vi.mock('@/components/prompts/prompt-room', () => ({ PromptRoomLine: () => null }));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const suggestion = (
  id: string,
  group: string,
  over: Partial<PromptSuggestion> = {},
): PromptSuggestion => ({
  id,
  brandId: 'b1',
  suggestedText: `Prompt ${id}?`,
  topicName: 'Camping',
  topicId: 't1',
  reason: null,
  estVolume: null,
  relevance: null,
  source: 'keyword_import',
  sourceData: { group, groupLabel: group, keywords: ['tent one', 'tent two'], coversMore: 0 },
  funnelStage: 'learn',
  keywordImportId: 'imp1',
  status: 'new',
  generatedAt: '2026-12-23T00:00:00Z',
  expiresAt: '2027-01-22T00:00:00Z',
  ...over,
});

const GROUPS = [
  {
    id: 'g1',
    key: 'term:tent',
    label: 'Tent',
    topicId: 't1',
    size: 40,
    volume: 12000,
    other: false,
    status: 'written' as const,
    prompts: 2,
    sample: [{ text: '2 person tent', volume: 5000 }],
  },
  {
    id: 'g2',
    key: 'term:boot',
    label: 'Boot',
    topicId: null,
    size: 8,
    volume: null,
    other: false,
    status: 'written' as const,
    prompts: 1,
    sample: [{ text: 'hiking boots', volume: null }],
  },
];

describe('reviewGroups', () => {
  it("puts the import's prompts under their groups, in the groups' order", () => {
    const groups = reviewGroups('imp1', GROUPS, [
      suggestion('b1', 'term:boot'),
      suggestion('t1', 'term:tent'),
      suggestion('t2', 'term:tent'),
      // Another import's, and another source's: not this review's.
      suggestion('x1', 'term:tent', { keywordImportId: 'imp2' }),
      suggestion('x2', 'term:tent', { source: 'llm', sourceData: null, keywordImportId: null }),
    ]);
    expect(groups.map((g) => [g.key, g.prompts.map((p) => p.id), g.topicMatched])).toEqual([
      ['term:tent', ['t1', 't2'], true],
      ['term:boot', ['b1'], false],
    ]);
  });

  it('leaves out a group with no prompts left, and keeps one it was not given last', () => {
    const groups = reviewGroups('imp1', GROUPS, [suggestion('s1', 'term:stove')]);
    expect(groups.map((g) => g.key)).toEqual(['term:stove']);
  });
});

describe('KeywordImportReview', () => {
  let container: HTMLDivElement;
  let root: Root;
  const onTrack = vi.fn();

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    getKeywordImport.mockResolvedValue({ ok: true, import: {}, groups: GROUPS });
    onTrack.mockReset();
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it('names the topic of a prompt that goes under another than its group', async () => {
    const moved = suggestion('t1', 'term:tent', { topicName: 'Offices', topicId: 't2' });
    await act(async () => {
      root.render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <KeywordImportReview
            importId="imp1"
            suggestions={[
              { ...moved, sourceData: { ...moved.sourceData, ownTopic: true } as never },
              suggestion('t2', 'term:tent'),
            ]}
            roomLeft={10}
            tracking={false}
            canManage
            onTrack={onTrack}
            onClose={() => {}}
          />
        </NextIntlClientProvider>,
      );
    });
    const rows = [...container.querySelectorAll('[data-slot="review-prompt"]')];
    expect(rows.map((r) => r.textContent?.includes('Offices'))).toEqual([true, false]);
    // The group keeps its own.
    expect(container.textContent).toContain('Camping');
  });

  it('shows each group with its prompts ticked, and tracks the ones left ticked', async () => {
    await act(async () => {
      root.render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <KeywordImportReview
            importId="imp1"
            suggestions={[
              suggestion('t1', 'term:tent'),
              suggestion('t2', 'term:tent'),
              suggestion('b1', 'term:boot'),
            ]}
            roomLeft={10}
            tracking={false}
            canManage
            onTrack={onTrack}
            onClose={() => {}}
          />
        </NextIntlClientProvider>,
      );
    });
    const text = container.textContent ?? '';
    expect(text).toContain('2 groups · 3 prompts to review');
    expect(text).toContain('40 keywords · 12,000 searches a month');
    expect(text).toContain('your topic');
    expect(text).toContain('3 prompts picked');

    const untick = container.querySelector('[aria-label="Pick “Prompt t2?”"]') as HTMLElement;
    act(() => untick.click());
    expect(container.textContent).toContain('2 prompts picked');

    const track = [...container.querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === 'Track',
    )!;
    act(() => track.click());
    expect(onTrack).toHaveBeenCalledWith(['t1', 'b1']);
  });
});
