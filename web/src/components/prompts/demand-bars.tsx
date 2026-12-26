'use client';

import { Fragment, type ReactNode } from 'react';
import { ArrowDown } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  createTooltipHandle,
} from '@/components/ui/tooltip';
import { formatNumber } from '@/lib/format';
import { keywordRegion } from '@/lib/keyword-location';
import type { DemandKeyword, PromptDemandDetail } from '@/lib/prompt-demand-level';
import { promptWordRanges } from '@/lib/prompt-words';
import { formatRegionDisplay } from '@/lib/region';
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
          data-card-image="keep"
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
            data-card-image="keep"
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

/** Keywords with their monthly searches, each with a bar as long as its share of the most searched. */
function KeywordRows({ keywords, muted }: { keywords: DemandKeyword[]; muted?: boolean }) {
  const top = Math.max(0, ...keywords.map((k) => k.searches ?? 0));
  return (
    <ul className="space-y-1.5">
      {keywords.map((k) => (
        <li key={k.keyword} className={cn('text-xs', muted && 'text-muted-foreground')}>
          <div className="flex items-baseline justify-between gap-3">
            <span className="truncate">{k.keyword}</span>
            <span className="shrink-0 font-semibold tabular-nums">
              {k.searches === null ? '—' : formatNumber(k.searches)}
            </span>
          </div>
          <div aria-hidden className="mt-1 h-1 overflow-hidden rounded-full bg-muted">
            <div
              className={cn(
                'h-full rounded-full',
                muted ? 'bg-muted-foreground/30' : 'bg-emerald-500/60',
              )}
              style={{
                width: `${top > 0 && k.searches ? Math.max(3, Math.round((k.searches / top) * 100)) : 0}%`,
              }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}

/** The prompt, the words its own keywords are made of marked green. */
function MarkedPrompt({ prompt, keywords }: { prompt: string; keywords: DemandKeyword[] }) {
  const ranges = promptWordRanges(
    prompt,
    keywords.map((k) => k.keyword),
  );
  const parts: ReactNode[] = [];
  let at = 0;
  for (const [start, end] of ranges) {
    if (start > at) parts.push(<Fragment key={`t${at}`}>{prompt.slice(at, start)}</Fragment>);
    parts.push(
      <mark
        key={`m${start}`}
        className="rounded-sm bg-emerald-100 px-0.5 text-emerald-900 dark:bg-emerald-900/50 dark:text-emerald-100"
      >
        {prompt.slice(start, end)}
      </mark>,
    );
    at = end;
  }
  if (at < prompt.length) parts.push(<Fragment key={`t${at}`}>{prompt.slice(at)}</Fragment>);
  return (
    <p className="rounded-md bg-muted/60 px-2.5 py-1.5 text-xs font-medium leading-snug">{parts}</p>
  );
}

/** A group's heading and what it does: "From your prompt · sets the bars". */
function GroupHeading({ title, chip, muted }: { title: string; chip: string; muted?: boolean }) {
  return (
    <p className="flex items-center gap-1.5 text-xs font-medium">
      {title}
      <span
        className={cn(
          'rounded-full px-1.5 py-px text-[10px] font-normal',
          muted
            ? 'bg-muted text-muted-foreground'
            : 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200',
        )}
      >
        {chip}
      </span>
    </p>
  );
}

/** A group's searches added up, a month. */
function GroupTotal({ label, total, empty }: { label: string; total: number; empty?: string }) {
  const t = useTranslations('promptDemand.card');
  return (
    <div className="flex items-baseline justify-between text-xs font-semibold">
      <span>{label}</span>
      {total > 0 || !empty ? (
        <span className="tabular-nums">
          {formatNumber(total)}{' '}
          <span className="font-normal text-muted-foreground">{t('aMonth')}</span>
        </span>
      ) : (
        <span className="font-normal text-muted-foreground">{empty}</span>
      )}
    </div>
  );
}

/**
 * The card itself (owner, 2026-12-14): the prompt, the Google keywords it is
 * searched as with their monthly searches, and their total. Once the brand's
 * prompts are analyzed with their own keywords (00626, `detail.split`), it
 * shows two groups: the prompt's own, made of its words (marked in the
 * prompt), which set the bars, and the broader searches that feed it, as
 * context with their own total. The footer names the country the searches
 * were read for.
 */
export function DemandKeywordsCard({
  prompt,
  detail,
}: {
  prompt: string;
  detail: PromptDemandDetail;
}) {
  const t = useTranslations('promptDemand.card');
  const locale = useLocale();
  const region = keywordRegion(detail.locationCode);
  const place = region
    ? t('searchesIn', { place: formatRegionDisplay(region, locale) })
    : t('searchesWorldwide');
  const feeds = detail.split ? detail.feeds : [];
  const note = !detail.split
    ? detail.bars === 0
      ? t('noSearches')
      : detail.bars === 1
        ? t('whyNiche')
        : t('why')
    : detail.bars === 0
      ? detail.feedsTotal > 0
        ? t('feedsNiche', { count: formatNumber(detail.feedsTotal) })
        : t('noSearches')
      : detail.bars === 1
        ? t('whyNiche')
        : feeds.length > 0
          ? `${t('whyOwn')} ${t('whyFeeds')}`
          : t('whyOwn');
  return (
    <div data-demand-card className="space-y-2.5 text-start">
      <div className="flex items-center gap-2 font-semibold">
        {t('title')}
        <DemandBars bars={detail.bars} />
      </div>
      {prompt ? (
        detail.split ? (
          <MarkedPrompt prompt={prompt} keywords={detail.keywords} />
        ) : (
          <p className="rounded-md bg-muted/60 px-2.5 py-1.5 text-xs font-medium leading-snug">
            {prompt}
          </p>
        )
      ) : null}
      {detail.split ? (
        <>
          <div data-demand-own className="space-y-1.5">
            <GroupHeading title={t('own')} chip={t('ownChip')} />
            <KeywordRows keywords={detail.keywords} />
            <GroupTotal label={t('ownTotal')} total={detail.total} empty={t('tooFew')} />
          </div>
          {feeds.length > 0 && (
            <div data-demand-feeds className="space-y-1.5 border-t pt-2">
              <GroupHeading title={t('feeds')} chip={t('feedsChip')} muted />
              <KeywordRows keywords={feeds} muted />
              <GroupTotal label={t('together')} total={detail.feedsTotal} />
            </div>
          )}
        </>
      ) : (
        <>
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <ArrowDown aria-hidden className="h-3.5 w-3.5 text-emerald-600" />
            {t('searchedAs')}
          </p>
          <KeywordRows keywords={detail.keywords} />
          <div className="flex items-baseline justify-between border-t pt-2 font-semibold">
            <span>{t('together')}</span>
            <span className="tabular-nums">
              {formatNumber(detail.total)}{' '}
              <span className="text-xs font-normal text-muted-foreground">{t('aMonth')}</span>
            </span>
          </div>
        </>
      )}
      <p className="rounded-md bg-emerald-50 px-2.5 py-2 text-xs text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
        {note}
      </p>
      <div className="space-y-0.5 text-xs text-muted-foreground">
        <p>{detail.bars > 0 ? t('sourceAndStanding', { bars: detail.bars }) : t('source')}</p>
        <p data-demand-place>{place}</p>
      </div>
    </div>
  );
}
