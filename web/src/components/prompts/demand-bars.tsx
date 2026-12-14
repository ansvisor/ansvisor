'use client';

import { ArrowDown } from 'lucide-react';
import { useTranslations } from 'next-intl';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  createTooltipHandle,
} from '@/components/ui/tooltip';
import { formatNumber } from '@/lib/format';
import type { PromptDemandDetail } from '@/lib/prompt-demand-level';
import { cn } from '@/lib/utils';

/** What the shared Demand card shows: the prompt and its Demand. */
export interface DemandCardPayload {
  prompt: string;
  detail: PromptDemandDetail;
}

/** One Demand card shared by every row of a table (see DemandCell). */
export type DemandCardHandle = ReturnType<typeof createTooltipHandle<DemandCardPayload>>;

export function createDemandCardHandle(): DemandCardHandle {
  return createTooltipHandle<DemandCardPayload>();
}

/**
 * A prompt's Demand as 5 green bars (lib/prompt-demand-level.ts): how much
 * its topic is searched on Google, compared with the brand's other prompts.
 * Green, so it doesn't read as the Competition bars beside it.
 */
export function DemandBars({ bars, className }: { bars: number; className?: string }) {
  const t = useTranslations('promptDemand.card');
  return (
    <span
      role="img"
      aria-label={t('bars', { bars })}
      data-demand-bars={bars}
      className={cn('inline-flex items-center gap-0.5', className)}
    >
      {Array.from({ length: 5 }, (_, i) => (
        <span
          key={i}
          className={cn('h-4 w-1 rounded-sm', i < bars ? 'bg-emerald-600' : 'bg-muted')}
        />
      ))}
    </span>
  );
}

/**
 * The bars in a table cell. Hovering or focusing them opens the shared card
 * (DemandCardTooltip, rendered once beside the table) with the prompt's
 * Google keywords and their searches.
 */
export function DemandCell({
  handle,
  prompt,
  detail,
}: {
  handle: DemandCardHandle;
  prompt: string;
  detail: PromptDemandDetail;
}) {
  return (
    <TooltipTrigger
      handle={handle}
      payload={{ prompt, detail }}
      delay={150}
      closeDelay={0}
      render={
        <button
          type="button"
          className="inline-flex items-center rounded-sm py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
      }
    >
      <DemandBars bars={detail.bars} />
    </TooltipTrigger>
  );
}

/**
 * The shared card. It opens over the neighbouring rows, so it lets the
 * pointer through and closes as soon as the pointer leaves the bars: moving
 * to the next row must reach that row.
 */
export function DemandCardTooltip({
  handle,
  side = 'left',
}: {
  handle: DemandCardHandle;
  side?: 'left' | 'right' | 'bottom';
}) {
  return (
    <Tooltip handle={handle} disableHoverablePopup>
      {({ payload }) =>
        payload ? (
          <TooltipContent
            side={side}
            sideOffset={10}
            className="pointer-events-none w-80 max-w-80 p-3.5 text-sm"
          >
            <DemandKeywordsCard prompt={payload.prompt} detail={payload.detail} />
          </TooltipContent>
        ) : null
      }
    </Tooltip>
  );
}

/**
 * A prompt's Demand on its own page: the bars and its Google searches a
 * month, opening the same card on hover or focus. The page shows the prompt
 * above, so the card leaves it out.
 */
export function DemandSummary({ detail }: { detail: PromptDemandDetail }) {
  const t = useTranslations('promptDemand.card');
  return (
    <Tooltip>
      <TooltipTrigger
        delay={150}
        closeDelay={0}
        render={
          <button
            type="button"
            data-demand-summary
            className="flex flex-col items-start gap-1 rounded-sm text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        }
      >
        <DemandBars bars={detail.bars} />
        <span className="text-xs font-normal text-muted-foreground tabular-nums">
          {t('kpiSearches', { count: formatNumber(detail.total) })}
        </span>
      </TooltipTrigger>
      <TooltipContent
        side="bottom"
        sideOffset={10}
        className="pointer-events-none w-80 max-w-80 p-3.5 text-sm"
      >
        <DemandKeywordsCard prompt="" detail={detail} />
      </TooltipContent>
    </Tooltip>
  );
}

/**
 * The card itself (owner, 2026-12-14): the prompt, the Google keywords its
 * topic is searched as with their monthly searches, and their total. The
 * keywords come from the prompt, not the other way round, so the card says
 * how people search the topic on Google, never that the prompt was made
 * from them.
 */
export function DemandKeywordsCard({
  prompt,
  detail,
}: {
  prompt: string;
  detail: PromptDemandDetail;
}) {
  const t = useTranslations('promptDemand.card');
  const top = detail.keywords[0]?.searches ?? 0;
  const note = detail.bars === 0 ? t('noSearches') : detail.bars === 1 ? t('whyNiche') : t('why');
  return (
    <div data-demand-card className="space-y-2.5 text-start">
      <div className="flex items-center gap-2 font-semibold">
        {t('title')}
        <DemandBars bars={detail.bars} />
      </div>
      {prompt ? (
        <p className="rounded-md bg-muted/60 px-2.5 py-1.5 text-xs font-medium leading-snug">
          {prompt}
        </p>
      ) : null}
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <ArrowDown aria-hidden className="h-3.5 w-3.5 text-emerald-600" />
        {t('searchedAs')}
      </p>
      <ul className="space-y-1.5">
        {detail.keywords.map((k) => (
          <li key={k.keyword} className="text-xs">
            <div className="flex items-baseline justify-between gap-3">
              <span className="truncate">{k.keyword}</span>
              <span className="shrink-0 font-semibold tabular-nums">
                {k.searches === null ? '—' : formatNumber(k.searches)}
              </span>
            </div>
            <div aria-hidden className="mt-1 h-1 overflow-hidden rounded-full bg-muted">
              <div
                className="h-full rounded-full bg-emerald-500/60"
                style={{
                  width: `${top > 0 && k.searches ? Math.max(3, Math.round((k.searches / top) * 100)) : 0}%`,
                }}
              />
            </div>
          </li>
        ))}
      </ul>
      <div className="flex items-baseline justify-between border-t pt-2 font-semibold">
        <span>{t('together')}</span>
        <span className="tabular-nums">
          {formatNumber(detail.total)}{' '}
          <span className="text-xs font-normal text-muted-foreground">{t('aMonth')}</span>
        </span>
      </div>
      <p className="rounded-md bg-emerald-50 px-2.5 py-2 text-xs text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
        {note}
      </p>
      <p className="text-xs text-muted-foreground">
        {detail.bars > 0 ? t('sourceAndStanding', { bars: detail.bars }) : t('source')}
      </p>
    </div>
  );
}
