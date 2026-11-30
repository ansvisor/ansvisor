'use client';

import { Fragment } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { ArrowRight, Copy, Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import { useChatPanel } from '@/components/chat/panel/chat-panel-context';
import { HeaderIconAction } from '@/components/layout/header-icon-action';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { TONE_TEXT } from './kpi-format';
import { summaryContext, summaryFacts, summaryText, type SummaryInput } from './summary-format';

/**
 * The summary line above the KPI cards (VIS-006), as in the v2 mockup: the
 * Visibility score and change, the rank and the gap to the neighbouring
 * brand, the platforms that moved most, and what the change compares. A fixed
 * template over numbers the page already shows. At its end (the redesign),
 * "Ask why in Chat" opens Chat's side panel with the question and this line
 * in its box, unsent, and Copy, an icon named on hover, puts the same line
 * on the clipboard as text.
 */
export function SummaryLine(props: SummaryInput) {
  const t = useTranslations('insights.summary');
  const tCompare = useTranslations('insights.compare');
  const input = { ...props, locale: useLocale() };
  // Not there when Chat's side panel isn't (the Chat flag off, Ask Chat on pages off).
  const panel = useChatPanel();

  const facts = summaryFacts(input, t);
  const context = summaryContext(input, t, tCompare);
  if (facts.length === 0 && !context) return null;

  const text = summaryText(facts, context);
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
      className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 rounded-xl border bg-card px-3.5 py-2.5 text-[13.5px]"
    >
      <Sparkles className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
      {facts.map((fact, i) => (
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
                  )}
                >
                  {part.text}
                </span>
              </Fragment>
            ))}
          </span>
        </Fragment>
      ))}
      <span className="flex-1" />
      {context && (
        <span className="text-xs text-muted-foreground" title={tCompare('hint')}>
          {context}
        </span>
      )}
      {panel?.available && (
        <button
          type="button"
          data-action="visibility.askWhy"
          onClick={() => {
            // The question in the panel's box, for the person to send (as Ads' Edit in Chat).
            panel.fill(t('askWhyText', { summary: text }));
            if (!panel.open) panel.toggle();
          }}
          className="inline-flex items-center gap-1.5 rounded-md font-medium text-foreground underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          {t('askWhy')}
          <ArrowRight className="h-3.5 w-3.5 rtl:-scale-x-100" aria-hidden />
        </button>
      )}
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
    </section>
  );
}
