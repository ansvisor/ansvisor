'use client';

import { SlidersHorizontal } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useLayoutEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { filterTriggerClass } from './_filter-trigger';

export interface OverflowFilter {
  key: string;
  node: React.ReactNode;
  /** A choice other than "all" is picked: More shows a dot while this one is in it. */
  active?: boolean;
  /** Always in More, whatever the room (Tags and Work: owner, 28 Dec 2026). */
  inMore?: boolean;
}

/** Room a filter that was never measured is given (an average filter's width). */
const UNMEASURED_WIDTH = 120;
/** The gap between the filters, in pixels (gap-1.5). */
const GAP = 6;

/**
 * How many filters fit on the line, in order: the first `pinned` always stay,
 * and once one doesn't fit, it and every filter after it go into More, whose
 * button then takes room too. Where even the pinned ones don't fit beside More
 * (a phone), only the first of them stays.
 */
export function fitCount(
  widths: number[],
  available: number,
  moreWidth: number,
  pinned: number,
  gap = GAP,
  /** More shows even when they all fit: it always holds some. */
  moreAlways = false,
): number {
  const pinnedWidth = widths.slice(0, pinned).reduce((sum, w) => sum + gap + w, moreWidth);
  if (pinned > 1 && pinnedWidth > available) pinned = 1;
  const total = widths.reduce((sum, w) => sum + w, 0) + gap * Math.max(widths.length - 1, 0);
  if (total + (moreAlways ? gap + moreWidth : 0) <= available) return widths.length;
  let used = moreWidth;
  let count = 0;
  for (const w of widths) {
    const next = used + gap + w;
    if (next > available && count >= pinned) break;
    used = next;
    count++;
  }
  return Math.max(count, Math.min(pinned, widths.length));
}

/**
 * The Tracked table's filters on one line that never wraps (owner, 22 Dec
 * 2026): the filters keep their order, and the ones that don't fit move, from
 * the end, into a More menu, right after the last one on the line. The first
 * `pinned` never move; the ones marked `inMore` are always there.
 */
export function FilterOverflow({
  filters: all,
  pinned = 1,
}: {
  filters: OverflowFilter[];
  pinned?: number;
}) {
  const t = useTranslations('prompts.moreFilters');
  const filters = all.filter((f) => !f.inMore);
  const kept = all.filter((f) => f.inMore);
  const moreAlways = kept.length > 0;
  const lineRef = useRef<HTMLDivElement>(null);
  const moreRef = useRef<HTMLButtonElement>(null);
  // Each filter's width as last seen on the line, kept while it sits in More.
  const widths = useRef(new Map<string, number>());
  const [shown, setShown] = useState(filters.length);
  const keys = filters.map((f) => f.key).join('|');

  useLayoutEffect(() => {
    const line = lineRef.current;
    if (!line) return;
    const measure = () => {
      for (const el of line.querySelectorAll<HTMLElement>('[data-filter-key]')) {
        const width = el.getBoundingClientRect().width;
        if (width > 0) widths.current.set(el.dataset.filterKey!, width);
      }
      const available = line.clientWidth;
      // No layout (tests, a hidden tab): keep every filter on the line.
      if (available === 0) return setShown(filters.length);
      const moreWidth = moreRef.current?.getBoundingClientRect().width || 72;
      setShown(
        fitCount(
          filters.map((f) => widths.current.get(f.key) ?? UNMEASURED_WIDTH),
          available,
          moreWidth,
          pinned,
          GAP,
          moreAlways,
        ),
      );
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(line);
    for (const el of line.querySelectorAll('[data-filter-key]')) observer.observe(el);
    return () => observer.disconnect();
    // The filters' keys, not their nodes: a choice changing re-measures through the observer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keys, pinned, shown, moreAlways]);

  const count = Math.min(shown, filters.length);
  const inLine = filters.slice(0, count);
  const inMore = [...filters.slice(count), ...kept];
  const moreActive = inMore.some((f) => f.active);

  return (
    <div
      ref={lineRef}
      data-filter-line
      className="flex min-w-0 flex-1 items-center gap-1.5 @max-[560px]/filters:basis-full"
    >
      {inLine.map((f) => (
        <div key={f.key} data-filter-key={f.key} className="flex shrink-0 items-center">
          {f.node}
        </div>
      ))}
      {inMore.length > 0 && (
        <Popover>
          <PopoverTrigger
            render={
              <Button
                ref={moreRef}
                type="button"
                variant="outline"
                size="sm"
                data-more-filters
                title={t('title')}
                className={cn('shrink-0 gap-1.5', filterTriggerClass(moreActive))}
              />
            }
          >
            <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden />
            {t('label')}
            {moreActive && (
              <span data-more-active className="h-1.5 w-1.5 rounded-full bg-gold">
                <span className="sr-only">{t('active')}</span>
              </span>
            )}
          </PopoverTrigger>
          <PopoverContent
            align="start"
            className="w-56 space-y-1.5 p-2 [&_[data-slot=select-trigger]]:w-full [&_[data-slot=select-trigger]]:min-w-0"
          >
            <PopoverTitle className="sr-only">{t('title')}</PopoverTitle>
            {inMore.map((f) => (
              <div key={f.key} data-filter-key-more={f.key} className="flex w-full">
                {f.node}
              </div>
            ))}
          </PopoverContent>
        </Popover>
      )}
    </div>
  );
}
