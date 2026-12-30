'use client';

import { useFormatter, useTranslations } from 'next-intl';
import type { PlatformFill } from '@/lib/first-run-fill';
import { PLATFORM_FILTER_IDS } from '@/lib/prompt-platform-filter';
import { cn } from '@/lib/utils';

/** Up to this many platforms, each name sits under its own segment; past it, in a legend. */
export const SEGMENT_LABELS_MAX = 6;

/**
 * Each name under its own segment only while the bar is wide enough for the
 * longest ("Google AI Overviews 10/10", about 11rem a segment); narrower (the
 * sidebar open and the Chat panel beside the page) the names sit in the
 * legend instead, so none is cut short. Read from the bar's own width (a
 * container query), not the window's. Whole class names, for Tailwind.
 */
const UNDER_SEGMENTS: Readonly<Record<number, { under: string; legend: string }>> = {
  1: { under: 'block', legend: 'hidden' },
  2: { under: 'hidden @min-[22rem]:block', legend: '@min-[22rem]:hidden' },
  3: { under: 'hidden @min-[33rem]:block', legend: '@min-[33rem]:hidden' },
  4: { under: 'hidden @min-[44rem]:block', legend: '@min-[44rem]:hidden' },
  5: { under: 'hidden @min-[55rem]:block', legend: '@min-[55rem]:hidden' },
  6: { under: 'hidden @min-[66rem]:block', legend: '@min-[66rem]:hidden' },
};

/**
 * The platforms in the order the app lists them: ChatGPT, Gemini and Google
 * AI Overviews first, then the rest; one it doesn't know keeps its place
 * after them.
 */
export function orderedPlatforms(platforms: readonly PlatformFill[]): PlatformFill[] {
  const rank = (id: string) => {
    const at = PLATFORM_FILTER_IDS.indexOf(id);
    return at === -1 ? PLATFORM_FILTER_IDS.length : at;
  };
  return platforms
    .map((p, i) => ({ p, i }))
    .sort((a, b) => rank(a.p.id) - rank(b.p.id) || a.i - b.i)
    .map(({ p }) => p);
}

type SegmentState = 'waiting' | 'arriving' | 'done';

function stateOf(p: PlatformFill): SegmentState {
  if (p.done >= p.total) return 'done';
  return p.done > 0 ? 'arriving' : 'waiting';
}

function Label({ platform, state }: { platform: PlatformFill; state: SegmentState }) {
  const t = useTranslations('firstRun');
  const format = useFormatter();
  const count = { done: format.number(platform.done), total: format.number(platform.total) };
  return (
    <span
      className="flex min-w-0 items-center gap-1.5 whitespace-nowrap text-muted-foreground"
      title={t('platformCount', {
        platform: platform.label,
        ...count,
      })}
    >
      <span
        className={cn(
          'h-1.5 w-1.5 shrink-0 rounded-full',
          state === 'done' && 'bg-emerald-500',
          state === 'arriving' && 'animate-pulse bg-gold',
          state === 'waiting' && 'bg-muted-foreground/35',
        )}
        aria-hidden
      />
      <span className="min-w-0 truncate font-medium text-foreground">{platform.label}</span>
      {/* Room for "10/10" from the start, so a count growing a digit moves nothing. */}
      <span className="shrink-0 tabular-nums">{t('fraction', count)}</span>
    </span>
  );
}

/**
 * A run's answers per platform as one thin bar of segments, one per platform,
 * each filling as its answers arrive: gold while they come, green once they
 * are all in, grey before the first. Up to SEGMENT_LABELS_MAX platforms each
 * name and count sits under its segment while there is room (UNDER_SEGMENTS);
 * with more (an Enterprise brand on all of them), or a narrow bar, the names
 * move to a legend below, in the same order, wrapping a whole name at a time. Every
 * segment and label is drawn from the start, so the page doesn't move as
 * they fill.
 */
export function SegmentedProgress({
  platforms,
  className,
}: {
  platforms: readonly PlatformFill[];
  className?: string;
}) {
  const ordered = orderedPlatforms(platforms);
  if (ordered.length === 0) return null;
  // Past SEGMENT_LABELS_MAX the legend only; up to it, whichever fits.
  const fit = UNDER_SEGMENTS[ordered.length];

  const bar = (p: PlatformFill) => {
    const state = stateOf(p);
    const share = p.total > 0 ? Math.min(1, p.done / p.total) : 0;
    return (
      <div className="h-1.5 overflow-hidden rounded-full bg-foreground/10">
        <div
          className={cn(
            'h-full rounded-full transition-[width] duration-500',
            state === 'done' ? 'bg-emerald-500' : 'bg-gold',
          )}
          style={{ width: `${Math.round(share * 100)}%` }}
        />
      </div>
    );
  };

  return (
    <div className={cn('@container text-xs', className)} data-testid="first-run-progress">
      <ul
        className="grid gap-1"
        style={{ gridTemplateColumns: `repeat(${ordered.length}, minmax(0, 1fr))` }}
      >
        {ordered.map((p) => (
          <li key={p.id} className="min-w-0" data-state={stateOf(p)}>
            {bar(p)}
            {fit && (
              <div className={cn('mt-1.5 min-h-5', fit.under)} data-slot="segment-label">
                <Label platform={p} state={stateOf(p)} />
              </div>
            )}
          </li>
        ))}
      </ul>
      {fit?.legend !== 'hidden' && (
        <ul
          className={cn('mt-1.5 flex flex-wrap gap-x-4 gap-y-0.5', fit?.legend)}
          data-slot="segment-legend"
        >
          {ordered.map((p) => (
            <li key={p.id} className="min-w-0">
              <Label platform={p} state={stateOf(p)} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
