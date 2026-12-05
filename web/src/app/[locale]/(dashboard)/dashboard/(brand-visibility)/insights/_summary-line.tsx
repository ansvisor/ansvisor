'use client';

import { Fragment, type ReactNode } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Copy, Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import { AskWhyInChat } from '@/components/brand-visibility/ask-why-in-chat';
import { HeaderIconAction } from '@/components/layout/header-icon-action';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { TONE_TEXT } from './kpi-format';
import {
  isFirstMeasurement,
  summaryContext,
  summaryFacts,
  summaryText,
  type SummaryInput,
} from './summary-format';

/**
 * The summary line above the KPI cards (VIS-006), as in the v2 mockup: the
 * Visibility score and change, the rank and the gap to the neighbouring
 * brand, the platforms that moved most, and what the change compares (on a
 * first measurement, that there is nothing earlier to compare). A fixed
 * template over numbers the page already shows. At its end (the redesign),
 * "Ask why in Chat" opens Chat's side panel with the question and this line
 * in its box, unsent, and Copy, an icon named on hover, puts the same line
 * on the clipboard as text.
 *
 * It sits in the Overview's "what to do first" band, under the next goal
 * (the owner's mockup, 1 Dec 2026), led by `since` ("Since yesterday"): it
 * shows what moved, the Visibility change and the platforms that moved most,
 * as the score and the rank are the cards' and the goal's right there. Ask
 * why and Copy still take the whole line, the score and the rank included.
 *
 * `full`, while the person has hidden the band, shows the whole line as it
 * was before the band: the score and the rank too, each with its label.
 */
export function SummaryLine({
  since,
  full = false,
  className,
  trailing,
  ...props
}: SummaryInput & {
  since?: string;
  full?: boolean;
  className?: string;
  /** At the end of the actions' row, after the compared range (Show suggestions). */
  trailing?: ReactNode;
}) {
  const t = useTranslations('insights.summary');
  const tCompare = useTranslations('insights.compare');
  const input = { ...props, locale: useLocale() };

  const facts = summaryFacts(input, t);
  const context = summaryContext(input, t, tCompare);
  if (facts.length === 0 && !context) return null;

  const text = summaryText(facts, context);
  // What the line shows: the score and its label, and the rank, are left
  // out (the change and a low sample stay); a mover's "Up most:" is read out
  // to a screen reader, its sign and colour say it on screen.
  const shown = facts.flatMap((fact) => {
    if (full) return [{ ...fact, labelled: false }];
    if (fact.key === 'rank') return [];
    if (fact.key === 'visibility') {
      const moved = fact.parts.slice(2);
      return moved.length > 0 ? [{ ...fact, parts: moved, labelled: false }] : [];
    }
    return [{ ...fact, labelled: true }];
  });
  const copy = async () => {
    try {
      // Missing outside a secure context (e.g. a self-hosted install over http).
      if (!navigator.clipboard) throw new Error('Clipboard unavailable');
      await navigator.clipboard.writeText(text);
      toast.success(t('copied'));
    } catch {
      toast.error(t('copyFailed'));
    }
  };

  return (
    <section
      aria-label={t('label')}
      data-slot="since-line"
      className={cn(
        'flex flex-wrap items-center gap-x-2.5 gap-y-1.5',
        full ? 'text-[13.5px]' : 'text-[13px]',
        className,
      )}
    >
      {full && <Sparkles className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />}
      {since && shown.length > 0 && <span className="text-muted-foreground">{since}</span>}
      {shown.map((fact, i) => (
        <Fragment key={fact.key}>
          {i > 0 && (
            <span className="text-muted-foreground/40" aria-hidden>
              •
            </span>
          )}
          <span>
            {fact.parts.map((part, j) => (
              <Fragment key={j}>
                {j > 0 && ' '}
                <span
                  className={cn(
                    'tabular-nums',
                    part.bold && 'font-semibold',
                    part.tone && ['font-medium', TONE_TEXT[part.tone]],
                    fact.labelled && j === 0 && 'sr-only',
                  )}
                >
                  {part.text}
                </span>
              </Fragment>
            ))}
          </span>
        </Fragment>
      ))}
      {full ? (
        // On its own card the line is two rows: what moved, then what to do with
        // it, Ask why and Copy at the start, the compared range at the end.
        <div
          data-slot="since-actions"
          className="flex basis-full flex-wrap items-center gap-x-2.5 gap-y-1.5"
        >
          <AskWhyInChat action="visibility.askWhy" question={t('askWhyText', { summary: text })} />
          <HeaderIconAction label={t('copy')}>
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={copy}
              aria-label={t('copy')}
              className="text-muted-foreground"
            >
              <Copy className="h-3.5 w-3.5" />
            </Button>
          </HeaderIconAction>
          <span className="flex-1" />
          {context && (
            <span
              className="text-xs text-muted-foreground"
              title={tCompare(isFirstMeasurement(input) ? 'firstMeasurementHint' : 'hint')}
            >
              {context}
            </span>
          )}
          {trailing}
        </div>
      ) : (
        <>
          <span className="flex-1" />
          {context && (
            <span
              className="text-xs text-muted-foreground"
              title={tCompare(isFirstMeasurement(input) ? 'firstMeasurementHint' : 'hint')}
            >
              {context}
            </span>
          )}
          <AskWhyInChat action="visibility.askWhy" question={t('askWhyText', { summary: text })} />
          <HeaderIconAction label={t('copy')}>
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={copy}
              aria-label={t('copy')}
              className="text-muted-foreground"
            >
              <Copy className="h-3.5 w-3.5" />
            </Button>
          </HeaderIconAction>
          {trailing}
        </>
      )}
    </section>
  );
}
