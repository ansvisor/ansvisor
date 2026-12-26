'use client';

import { useId, useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Markdown } from '@/components/ui/markdown-lazy';
import { Checkbox } from '@/components/ui/checkbox';
import { InfoTip } from '@/components/settings/info-tip';
import {
  hasHighlightNames,
  remarkHighlightNames,
  type HighlightNames,
} from '@/lib/answer-highlight';
import type { MentionKind } from '@/lib/mention-match';

/**
 * Your brand in ink, competitors in grey, as in the Mentions drawer: the
 * theme's primary and muted tokens, so each reads in light and dark.
 */
export const HIGHLIGHT_CLASS: Record<MentionKind, string> = {
  brand: 'rounded-sm bg-primary px-0.5 font-medium text-primary-foreground',
  competitor: 'rounded-sm bg-muted px-0.5 text-foreground ring-1 ring-inset ring-border',
};

/**
 * A stored AI answer rendered as Markdown with the brand's names and the
 * tracked competitors' marked (#3470), a legend for the two marks and a box
 * to turn them off. Without any name to mark it is the plain answer.
 */
export function HighlightedAnswer({
  response,
  names,
}: {
  response: string;
  names: HighlightNames;
}) {
  const t = useTranslations('responseDetail.highlight');
  const toggleId = useId();
  const [on, setOn] = useState(true);
  const markable = hasHighlightNames(names);
  const marking = markable && on;

  const plugins = useMemo(
    () => (marking ? [remarkHighlightNames({ names, className: HIGHLIGHT_CLASS })] : undefined),
    [marking, names],
  );
  // Markdown keeps a block while its text is the same: a new key redraws it
  // when the marks are turned on or off or the names change.
  const key = marking ? `on:${names.brand.join('|')}:${names.competitors.join('|')}` : 'off';

  return (
    <div className="space-y-3">
      {markable && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <Checkbox id={toggleId} checked={on} onCheckedChange={(next) => setOn(next === true)} />
            <label htmlFor={toggleId} className="cursor-pointer">
              {t('toggle')}
            </label>
            <InfoTip label={t('infoLabel')} text={t('info')} />
          </span>
          {on && (
            <span className="inline-flex flex-wrap items-center gap-1.5">
              {names.brand.length > 0 && (
                <mark className={HIGHLIGHT_CLASS.brand}>{t('legendBrand')}</mark>
              )}
              {names.competitors.length > 0 && (
                <mark className={HIGHLIGHT_CLASS.competitor}>{t('legendCompetitor')}</mark>
              )}
            </span>
          )}
        </div>
      )}
      <div className="prose prose-sm dark:prose-invert max-w-none">
        <Markdown key={key} remarkPlugins={plugins}>
          {response}
        </Markdown>
      </div>
    </div>
  );
}
