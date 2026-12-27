'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Lock } from 'lucide-react';
import { StageBadge } from '@/components/prompts/stage-badge';
import { formatNumber } from '@/lib/format';
import { useUpgradeWallShown } from '@/lib/friction-events';
import { LOCKED_PREVIEW_SNOOZE_MS, type LockedPreview } from '@/lib/prompts/locked-preview';
import type { PromptSuggestion } from '@/lib/actions/prompt-suggestions';

/** How many locked rows show behind the card. */
const ROWS_BEHIND = 4;

const snoozeKey = (brandId: string) => `ansvisor.lockedPreview.notNow.${brandId}`;

/** Whether "Not now" folded the card for this brand in the last 7 days. */
export function readSnoozed(brandId: string, now = Date.now()): boolean {
  try {
    const at = Number(window.localStorage.getItem(snoozeKey(brandId)));
    return Number.isFinite(at) && at > 0 && now - at < LOCKED_PREVIEW_SNOOZE_MS;
  } catch {
    return false;
  }
}

function writeSnoozed(brandId: string, snoozed: boolean) {
  try {
    if (snoozed) window.localStorage.setItem(snoozeKey(brandId), String(Date.now()));
    else window.localStorage.removeItem(snoozeKey(brandId));
  } catch {
    // Private mode: the card folds for this visit only.
  }
}

/**
 * The lock in place of + on the rows still readable at the limit (#3810):
 * the plan's prompts are all tracked, so the tip says what to do.
 */
export function LockedAddIcon({
  maxPrompts,
  onPlans,
}: {
  maxPrompts: number;
  /** Opens the plans: a trial's admin; the lock is a button then. */
  onPlans?: () => void;
}) {
  const t = useTranslations('prompts.suggestions.locked');
  const tip = t('lockTip', { max: maxPrompts });
  if (onPlans) {
    return (
      <button
        type="button"
        data-slot="suggestion-locked-add"
        aria-label={tip}
        title={tip}
        onClick={onPlans}
        className="flex h-8 w-8 items-center justify-center rounded-md border bg-muted text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Lock className="h-3.5 w-3.5" aria-hidden />
      </button>
    );
  }
  return (
    <span
      role="img"
      data-slot="suggestion-locked-add"
      aria-label={tip}
      title={tip}
      className="flex h-8 w-8 items-center justify-center rounded-md border bg-muted text-muted-foreground"
    >
      <Lock className="h-3.5 w-3.5" aria-hidden />
    </span>
  );
}

/**
 * The rows past the first few at the plan's prompt limit, locked (#3810,
 * owner's mockup of 2026-12-25): their text is a placeholder from the
 * server, blurred, with only the funnel stage shown, and a card over them
 * with the brand's own figures, "Not now" (folds it to one line for 7 days)
 * and Upgrade. `rows`: the locked rows the list's filters keep; `from`, the
 * number the first one carries.
 */
export function LockedSuggestions({
  brandId,
  rows,
  from,
  preview,
  upgrade,
}: {
  brandId: string;
  rows: PromptSuggestion[];
  from: number;
  preview: LockedPreview;
  upgrade: React.ReactNode;
}) {
  const t = useTranslations('prompts.suggestions.locked');
  // Read at once (the list only shows in the browser), and again for another brand.
  const [snoozed, setSnoozed] = useState(() => readSnoozed(brandId));
  useEffect(() => {
    setSnoozed(readSnoozed(brandId));
  }, [brandId]);
  useUpgradeWallShown(
    snoozed ? null : { reason: 'plan_limit', feature: 'max_prompts', source: 'locked_preview' },
  );

  const title = t('title', { count: preview.count });
  const stats = [
    { key: 'bofu', value: preview.bofu, label: t('statBofu') },
    { key: 'demand', value: preview.googleDemand, label: t('statDemand') },
    { key: 'rival', value: preview.namesRival, label: t('statRival') },
  ].filter((s) => s.value > 0);

  if (snoozed) {
    return (
      <div
        data-slot="locked-preview"
        data-folded
        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/40 px-3 py-2"
      >
        <span className="flex min-w-0 items-center gap-2 text-sm">
          <Lock className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />
          <span className="font-medium">{title}</span>
        </span>
        <span className="flex items-center gap-3">
          <button
            type="button"
            className="text-xs text-muted-foreground underline-offset-2 hover:underline"
            onClick={() => {
              writeSnoozed(brandId, false);
              setSnoozed(false);
            }}
          >
            {t('show')}
          </button>
          {upgrade}
        </span>
      </div>
    );
  }

  const behind = rows.slice(0, ROWS_BEHIND);
  return (
    // One grid cell for both: the card sits over the rows, and the block is
    // as tall as the taller of the two, so a narrow card never spills out.
    <div data-slot="locked-preview" className="grid">
      <ul
        aria-hidden
        className="pointer-events-none select-none space-y-2 opacity-70 blur-[3px] [grid-area:1/1]"
      >
        {behind.map((s, i) => (
          <li
            key={s.id}
            data-slot="suggestion-locked-row"
            className="grid grid-cols-[2.25rem_minmax(0,1fr)] items-start gap-3 rounded-lg border bg-card p-3"
          >
            <span className="flex h-7 w-7 items-center justify-center rounded-md bg-muted text-xs font-medium tabular-nums text-muted-foreground">
              {from + i}
            </span>
            <div className="min-w-0 space-y-1.5">
              <p className="truncate text-sm text-muted-foreground">{s.suggestedText}</p>
              {s.funnelStage && <StageBadge stage={s.funnelStage} />}
            </div>
          </li>
        ))}
      </ul>
      <section
        aria-label={title}
        className="z-[1] mx-3 mt-6 self-start justify-self-center rounded-xl border bg-card p-4 shadow-lg [grid-area:1/1] sm:mx-0 sm:w-full sm:max-w-xl"
      >
        <h3 className="text-base font-semibold">{title}</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          {t('body', { max: preview.maxPrompts })}
        </p>
        {stats.length > 0 && (
          <dl className="mt-3 grid gap-2 sm:grid-cols-3">
            {stats.map((s) => (
              <div
                key={s.key}
                data-stat={s.key}
                className="flex flex-col-reverse rounded-lg bg-muted/60 px-3 py-2"
              >
                <dt className="text-xs text-muted-foreground">{s.label}</dt>
                <dd className="text-lg font-semibold tabular-nums">{formatNumber(s.value)}</dd>
              </div>
            ))}
          </dl>
        )}
        <div className="mt-4 flex items-center justify-between gap-3">
          <button
            type="button"
            className="text-sm text-muted-foreground underline-offset-2 hover:underline"
            onClick={() => {
              writeSnoozed(brandId, true);
              setSnoozed(true);
            }}
          >
            {t('notNow')}
          </button>
          {upgrade}
        </div>
      </section>
    </div>
  );
}
