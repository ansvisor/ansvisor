'use client';

import { useTranslations } from 'next-intl';
import { Check, Clock } from 'lucide-react';
import {
  AIProviderAvatar,
  getAIProviderDisplayName,
  resolveAIProvider,
  type AIProviderKey,
} from '@/components/ai-provider-avatar';
import { cn } from '@/lib/utils';

/**
 * Setup's summary beside the steps: what the brand will track, filling in as the
 * steps are done (brand, market, topics, prompts, competitors), the AI
 * platforms it is asked on, and how many answers a day that makes. People
 * see what they are building, not a page of tips.
 */
export function TrackingPlanPanel({
  step,
  brand,
  market,
  topics,
  prompts,
  promptCap,
  competitors,
  platforms,
}: {
  /** The step people are on (1-5); on 5 the plan is ready. */
  step: number;
  brand: string;
  /** Country and language, as one line. */
  market: string;
  topics: number;
  prompts: number;
  /** The plan's prompt room, when known. */
  promptCap: number | null;
  competitors: number;
  /** The scraper ids the plan tracks, such as chatgpt-web. */
  platforms: readonly string[];
}) {
  const t = useTranslations('onboarding.trackingPlan');
  const tSteps = useTranslations('onboarding.steps');
  const marks = [...new Set(platforms.map((id) => resolveAIProvider(id, id)))] as AIProviderKey[];
  const rows = [
    { key: 'brand', at: 1, value: brand },
    { key: 'market', at: 2, value: market },
    { key: 'topics', at: 3, value: topics > 0 ? String(topics) : '' },
    {
      key: 'prompts',
      at: 4,
      value:
        prompts > 0
          ? promptCap
            ? t('promptsOf', { count: prompts, cap: promptCap })
            : String(prompts)
          : promptCap
            ? t('upTo', { cap: promptCap })
            : '',
    },
    { key: 'competitors', at: 5, value: competitors > 0 ? String(competitors) : '' },
  ] as const;
  // More prompts ticked than the plan has room for: their count turns amber,
  // as the prompt meter it replaces did (owner, 12 Dec 2026).
  const overCap = promptCap !== null && prompts > promptCap;

  return (
    <aside data-slot="tracking-plan" className="rounded-xl border bg-card p-5 lg:sticky lg:top-10">
      <div className="mb-3 flex items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold">{t('title')}</h3>
        <span className="text-xs text-muted-foreground">
          {step >= 5 ? t('ready') : t('subtitle')}
        </span>
      </div>
      <ul className="divide-y">
        {rows.map(({ key, at, value }) => {
          const done = at < step;
          const on = at === step;
          return (
            <li
              key={key}
              data-row={key}
              data-done={done || undefined}
              className="flex items-center gap-3 py-2 text-sm"
            >
              <span
                aria-hidden
                className={cn(
                  'flex size-4 shrink-0 items-center justify-center rounded-full',
                  done
                    ? 'bg-foreground text-background'
                    : on
                      ? 'ring-2 ring-amber-500 ring-inset'
                      : 'ring-1 ring-border ring-inset',
                )}
              >
                {done && <Check className="size-2.5" strokeWidth={3} />}
              </span>
              <span className={cn('flex-1', !done && !on && 'text-muted-foreground')}>
                {tSteps(key)}
              </span>
              <span
                className={cn(
                  'max-w-[60%] truncate text-end',
                  done || (on && value) ? 'font-medium' : 'text-xs text-muted-foreground',
                  key === 'prompts' && overCap && 'text-amber-700 dark:text-amber-400',
                )}
              >
                {value || (at === step + 1 ? t('next') : '')}
              </span>
            </li>
          );
        })}
      </ul>
      {marks.length > 0 && (
        <ul className="mt-3 flex flex-wrap gap-1.5" aria-label={t('platforms')}>
          {marks.map((p) => (
            <li
              key={p}
              className="inline-flex items-center gap-1.5 rounded-full bg-muted px-2.5 py-1 text-xs"
            >
              <AIProviderAvatar provider={p} plain className="size-3" />
              {getAIProviderDisplayName(p)}
            </li>
          ))}
        </ul>
      )}
      {step <= 4 && prompts > 0 && marks.length > 0 ? (
        <p className="mt-3 border-t pt-3 text-xs text-muted-foreground" data-slot="answers-a-day">
          {t('answers', {
            prompts,
            platforms: marks.length,
            answers: prompts * marks.length,
          })}
        </p>
      ) : (
        <p
          className="mt-3 flex items-center gap-1.5 border-t pt-3 text-xs text-muted-foreground"
          data-slot="first-answers"
        >
          <Clock className="size-3.5 shrink-0" aria-hidden />
          {t('firstAnswers')}
        </p>
      )}
    </aside>
  );
}
