'use client';

import { useTranslations } from 'next-intl';
import { getDraftHowMade } from '@/lib/actions/content-how-made';
import type { DraftBlock } from '@/lib/content/draft-export';
import { howMadeBlocks, type HowMadeT } from '@/lib/content/how-made';

/**
 * The export's last page, "How this content was made", for a draft, in the
 * person's language: undefined when there is nothing to tell or it couldn't be
 * read, so the file goes out without the page rather than not at all.
 */
export function useHowMadeBlocks(): (draftId: string) => Promise<DraftBlock[] | undefined> {
  const t = useTranslations('contentEditor.editor.howMade');
  const tRules = useTranslations('contentEditor.editor.rules.names');
  return async (draftId) => {
    try {
      const data = await getDraftHowMade(draftId);
      if (!data) return undefined;
      return howMadeBlocks(data, t as unknown as HowMadeT, (key) =>
        tRules.has(key as 'length') ? tRules(key as 'length') : key,
      );
    } catch (err) {
      console.error('Failed to build how the draft was made:', err);
      return undefined;
    }
  };
}
