'use client';

import { useEffect, useMemo, useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { InfoTip } from '@/components/settings/info-tip';
import { useServerErrorText } from '@/hooks/use-server-error';
import {
  setPromptsFrequency,
  type LocationQuota,
  type PromptFrequencyChoice,
} from '@/lib/actions/prompt';
import { runTimes } from '@/lib/daily-run-times';
import { promptLocationCount } from '@/lib/prompt-locations';
import { DEFAULT_WEEKLY_DAY, WEEKLY_PROMPT_DIVISOR, weeklyDayDate } from '@/lib/weekly-tracking';
import { cn } from '@/lib/utils';
import type { Prompt } from '@/types';

/** ISO weekdays, Monday first. */
const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const;

/** A prompt's frequency as the dialog compares it. */
function frequencyOf(p: Prompt): PromptFrequencyChoice {
  return p.trackingFrequency === 'weekly'
    ? { frequency: 'weekly', weeklyDay: p.weeklyDay ?? DEFAULT_WEEKLY_DAY }
    : { frequency: 'daily', runs: p.dailyRuns ?? 1 };
}

const sameChoice = (a: PromptFrequencyChoice, b: PromptFrequencyChoice) =>
  a.frequency === 'weekly'
    ? b.frequency === 'weekly' && a.weeklyDay === b.weeklyDay
    : b.frequency === 'daily' && (a.runs ?? 1) === (b.runs ?? 1);

/**
 * How often the selected prompts are asked (00638, 00659), from the Tracked
 * Prompts bulk bar or a row's menu: daily, more than once a day up to what
 * staff allowed the workspace, or weekly on a day where the workspace has
 * weekly tracking. Each choice shows its approximate start time in the
 * brand's tracking time zone. The plan's prompt locations before and after
 * come first: a run counts a prompt's locations once, a weekly prompt a
 * fifth. The server checks the limit, the allowance and the plan again.
 */
export function FrequencyDialog({
  open,
  onOpenChange,
  prompts,
  selectedIds,
  maxRuns,
  weekly,
  zone,
  quota,
  onDone,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  prompts: Prompt[];
  selectedIds: ReadonlySet<string>;
  /** The most runs a day the workspace's prompts may have (LocationQuota.maxDailyRuns). */
  maxRuns: number;
  /** Whether the workspace has weekly tracking (LocationQuota.weeklyTracking). */
  weekly: boolean;
  /** The brand's tracking time zone; the times are UTC without one. */
  zone: string | null | undefined;
  quota: LocationQuota | null;
  onDone: () => void;
}) {
  const t = useTranslations('prompts.frequency');
  const tRuns = useTranslations('prompts.dailyRuns');
  const format = useFormatter();
  const serverError = useServerErrorText();
  const targets = useMemo(
    () => prompts.filter((p) => selectedIds.has(p.id)),
    [prompts, selectedIds],
  );
  const [choice, setChoice] = useState<PromptFrequencyChoice>({ frequency: 'daily', runs: 1 });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Each opening starts from the selection's frequency when they all agree.
  useEffect(() => {
    if (!open) return;
    const first = targets[0] ? frequencyOf(targets[0]) : null;
    setChoice(
      first && targets.every((p) => sameChoice(frequencyOf(p), first))
        ? first
        : { frequency: 'daily', runs: 1 },
    );
    setError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // What a prompt counts on the plan now and after: a weekly one a fifth,
  // where the workspace has weekly tracking. Paused prompts take no room.
  const cost = (p: Prompt, c: PromptFrequencyChoice) =>
    c.frequency === 'weekly' && weekly
      ? promptLocationCount(p.regions, 1, 'weekly')
      : promptLocationCount(p.regions, c.frequency === 'daily' ? (c.runs ?? 1) : 1);
  const delta = targets
    .filter((p) => p.isActive)
    .reduce((sum, p) => sum + cost(p, choice) - cost(p, frequencyOf(p)), 0);
  const limited = quota !== null && quota.maxPrompts !== -1;
  const after = quota ? Math.max(0, Math.ceil(quota.used + delta)) : 0;
  const over = limited && delta > 0 && after > quota!.maxPrompts;
  const left = limited ? Math.max(0, quota!.maxPrompts - after) : 0;
  const changed = targets.some((p) => !sameChoice(frequencyOf(p), choice));
  const runChoices = Array.from({ length: Math.max(1, Math.min(maxRuns, 4)) }, (_, i) => i + 1);
  const dayName = (day: number, weekday: 'short' | 'long' = 'short') =>
    format.dateTime(weeklyDayDate(day), { weekday, timeZone: 'UTC' });
  const firstTime = runTimes(1, zone)[0];

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const result = await setPromptsFrequency(
        targets.map((p) => p.id),
        choice,
      );
      if ('error' in result) {
        setError(serverError(result, result.error));
        return;
      }
      toast.success(
        choice.frequency === 'weekly'
          ? t('savedWeekly', { count: result.updated, day: dayName(choice.weeklyDay, 'long') })
          : t('savedDaily', { count: result.updated, runs: choice.runs ?? 1 }),
      );
      onOpenChange(false);
      onDone();
    } catch {
      setError(t('saveFailed'));
    } finally {
      setSaving(false);
    }
  };

  const option = (
    key: string,
    selected: boolean,
    pick: () => void,
    label: string,
    hint: string,
    end?: string,
  ) => (
    <button
      key={key}
      type="button"
      role="radio"
      aria-checked={selected}
      disabled={saving}
      onClick={pick}
      data-frequency={key}
      className={cn(
        'flex w-full items-center gap-2 rounded-lg border px-3 py-2 text-start text-sm transition-colors',
        selected ? 'border-foreground bg-muted/60' : 'hover:bg-muted/40',
      )}
    >
      <span className="font-medium">{label}</span>
      <span className="text-xs text-muted-foreground tabular-nums">{hint}</span>
      {end && <span className="ms-auto text-[11px] text-muted-foreground">{end}</span>}
    </button>
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md" data-slot="frequency-dialog">
        <DialogHeader>
          <DialogTitle>{t('title')}</DialogTitle>
          <DialogDescription>{weekly ? t('lead') : t('leadDaily')}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <p className="text-xs font-medium text-muted-foreground">
            {tRuns('selected', { count: targets.length })}
          </p>
          <div role="radiogroup" aria-label={t('title')} className="space-y-1.5">
            {runChoices.map((n) =>
              option(
                n === 1 ? 'daily' : `daily-${n}`,
                choice.frequency === 'daily' && (choice.runs ?? 1) === n,
                () => setChoice({ frequency: 'daily', runs: n }),
                n === 1 ? t('daily') : tRuns('times', { count: n }),
                n === 1 ? t('dailyHint', { time: firstTime }) : runTimes(n, zone).join(' · '),
                n === 1 ? tRuns('default') : undefined,
              ),
            )}
            {weekly && (
              <div
                className={cn(
                  'rounded-lg',
                  choice.frequency === 'weekly' && 'border border-foreground bg-muted/60',
                )}
              >
                {option(
                  'weekly',
                  choice.frequency === 'weekly',
                  () =>
                    setChoice((prev) =>
                      prev.frequency === 'weekly'
                        ? prev
                        : { frequency: 'weekly', weeklyDay: DEFAULT_WEEKLY_DAY },
                    ),
                  t('weekly'),
                  t('weeklyHint', { time: firstTime }),
                  t('weight', { divisor: WEEKLY_PROMPT_DIVISOR }),
                )}
                {choice.frequency === 'weekly' && (
                  <div
                    role="radiogroup"
                    aria-label={t('day')}
                    className="flex flex-wrap gap-1 px-3 pb-2.5"
                    data-slot="frequency-days"
                  >
                    {WEEKDAYS.map((day) => (
                      <button
                        key={day}
                        type="button"
                        role="radio"
                        aria-checked={choice.weeklyDay === day}
                        disabled={saving}
                        onClick={() => setChoice({ frequency: 'weekly', weeklyDay: day })}
                        data-day={day}
                        className={cn(
                          'h-7 min-w-10 rounded-full border px-2 text-xs transition-colors',
                          choice.weeklyDay === day
                            ? 'border-primary bg-primary text-primary-foreground'
                            : 'hover:bg-muted',
                        )}
                      >
                        {dayName(day)}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
          <p className="text-[11px] text-muted-foreground">
            {zone ? tRuns('zone', { zone }) : tRuns('utc')}
            {weekly && <> {t('carry')}</>}
          </p>
          {limited && (
            <div
              className={cn(
                'flex items-center justify-between rounded-lg border px-3 py-2 text-xs',
                over &&
                  'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200',
              )}
              data-slot="frequency-usage"
            >
              <span className="inline-flex items-center gap-1 font-medium">
                {tRuns('usage')}
                <InfoTip
                  label={tRuns('usage')}
                  text={t('usageTip', { divisor: WEEKLY_PROMPT_DIVISOR })}
                />
              </span>
              <span className="tabular-nums">
                {tRuns('usageLine', {
                  before: format.number(quota!.used),
                  after: format.number(after),
                  max: format.number(quota!.maxPrompts),
                })}
              </span>
            </div>
          )}
          {limited && !over && after < quota!.used && (
            <p className="text-xs text-muted-foreground" data-slot="frequency-frees">
              {t('frees', {
                freed: format.number(quota!.used - after),
                daily: format.number(left),
                weekly: format.number(left * WEEKLY_PROMPT_DIVISOR),
              })}
            </p>
          )}
          {over && <p className="text-xs text-amber-700 dark:text-amber-400">{tRuns('over')}</p>}
          {error && <p className="text-xs text-red-500">{error}</p>}
        </div>
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={saving}
          >
            {tRuns('cancel')}
          </Button>
          <Button
            type="button"
            onClick={() => void save()}
            disabled={saving || !changed || over || targets.length === 0}
          >
            {saving && <Loader2 className="me-1.5 h-3.5 w-3.5 animate-spin" />}
            {tRuns('save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
