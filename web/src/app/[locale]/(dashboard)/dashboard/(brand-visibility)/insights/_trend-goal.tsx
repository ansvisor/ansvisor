'use client';

import { useState, type FormEvent } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Loader2, Pencil, Plus, Target } from 'lucide-react';
import { toast } from 'sonner';
import { FilterSelect } from '@/components/brand-visibility/filter-select';
import { Button } from '@/components/ui/button';
import { DatePicker } from '@/components/ui/date-picker';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useServerErrorText } from '@/hooks/use-server-error';
import { removeVisibilityGoal, saveVisibilityGoal } from '@/lib/actions/visibility-goal';
import { formatDate } from '@/lib/format';
import { cn } from '@/lib/utils';
import {
  GOAL_METRICS,
  GOAL_MIN_DAYS,
  addDays,
  goalProgress,
  isValidGoalTarget,
  type GoalMetric,
  type GoalStatus,
  type GoalView,
} from '@/lib/visibility-goal';
import { InfoTip } from './_kpi-cards';

const GOOD = 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300';
const QUIET = 'bg-muted text-muted-foreground';
export const GOAL_TONE: Record<GoalStatus, string> = {
  on_track: GOOD,
  reached: GOOD,
  behind: 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300',
  ended: QUIET,
  early: QUIET,
  few: QUIET,
  hold: QUIET,
};
const BAR: Partial<Record<GoalStatus, string>> = {
  on_track: 'bg-green-600 dark:bg-green-500',
  reached: 'bg-green-600 dark:bg-green-500',
  behind: 'bg-amber-500',
};

const today = () => new Date().toISOString().slice(0, 10);
/** Noon, so the day reads the same in every time zone. */
const dateText = (day: string, locale: string) => formatDate(`${day}T12:00:00`, locale);

/** A goal's figure in its own words: "43.9", "#3", "18.5%". */
export function useGoalFigure() {
  const t = useTranslations('insights.goal');
  const locale = useLocale();
  return (metric: GoalMetric, value: number) => {
    const number = value.toLocaleString(locale, { maximumFractionDigits: 1 });
    if (metric === 'leaderboard_rank') return t('rank', { rank: number });
    return metric === 'share_of_voice' ? t('percent', { value: number }) : number;
  };
}

/**
 * The brand's goal under the trend (#4235): from where, where now and to
 * what, by when, and how the pace so far compares. A record of the pace,
 * never a forecast; the (i) says what it is measured on.
 */
export function TrendGoal({
  goal,
  onEdit,
  inCard = false,
}: {
  goal: GoalView;
  onEdit?: () => void;
  /** On a card of its own (a report): no line above it. */
  inCard?: boolean;
}) {
  const t = useTranslations('insights.goal');
  const locale = useLocale();
  const figure = useGoalFigure();
  const measured = goal.start !== null && goal.now !== null;
  const again = goal.over || goal.status === 'reached';
  return (
    <div
      data-slot="trend-goal"
      className={cn(
        'flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs',
        !inCard && 'border-t pt-2.5',
      )}
    >
      <span className="inline-flex flex-wrap items-center gap-x-1.5">
        <Target className="h-3.5 w-3.5 text-green-600 dark:text-green-500" aria-hidden />
        <span className="font-medium">
          {t(`label.${goal.metric}`, { target: figure(goal.metric, goal.target) })}
        </span>
        <span className="text-muted-foreground">
          {goal.over
            ? t('ended', { date: dateText(goal.endsOn, locale) })
            : t('until', { date: dateText(goal.endsOn, locale), count: goal.daysLeft })}
        </span>
      </span>
      {measured && (
        <span className="inline-flex items-center gap-2 tabular-nums text-muted-foreground">
          <span title={t('start')}>{figure(goal.metric, goal.start!)}</span>
          <span className="relative h-1.5 w-24 overflow-hidden rounded-full bg-muted" aria-hidden>
            <span
              className={cn(
                'absolute inset-y-0 start-0 rounded-full',
                BAR[goal.status] ?? 'bg-muted-foreground/50',
              )}
              style={{ width: `${goalProgress(goal)}%` }}
            />
          </span>
          <span title={t('target')}>{figure(goal.metric, goal.target)}</span>
          <span className="text-foreground">
            {t.rich(goal.over ? 'result' : 'now', {
              value: figure(goal.metric, goal.now!),
              b: (chunks) => <b className="font-semibold">{chunks}</b>,
            })}
          </span>
        </span>
      )}
      <span className="inline-flex items-center gap-1.5">
        <span
          data-slot="trend-goal-status"
          className={cn('rounded-full px-2 py-0.5 font-medium', GOAL_TONE[goal.status])}
        >
          {t(`status.${goal.status}`)}
        </span>
        <InfoTip
          content={
            measured
              ? `${t(`tip.${goal.status}`)} ${t('basis', { count: goal.prompts })}`
              : t(`tip.${goal.status}`)
          }
        />
      </span>
      {onEdit &&
        (again ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-6 rounded-full px-2 text-xs"
            onClick={onEdit}
          >
            <Plus className="h-3 w-3" aria-hidden />
            {t('again')}
          </Button>
        ) : (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={t('edit')}
            title={t('edit')}
            className="-ms-2 h-6 w-6 text-muted-foreground"
            onClick={onEdit}
          >
            <Pencil className="h-3 w-3" aria-hidden />
          </Button>
        ))}
    </div>
  );
}

/** Sets or changes the goal. The caller reads the goal again once it's saved. */
export function TrendGoalDialog({
  brandId,
  open,
  goal,
  kpiTarget,
  onClose,
  onChanged,
}: {
  brandId: string;
  open: boolean;
  goal: GoalView | null;
  /** The Visibility score's target in the Action Center, to start from. */
  kpiTarget: number | null;
  onClose: () => void;
  onChanged: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="sm:max-w-md">
        <GoalForm
          brandId={brandId}
          goal={goal}
          kpiTarget={kpiTarget}
          onClose={onClose}
          onChanged={() => {
            onChanged();
            onClose();
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

function GoalForm({
  brandId,
  goal,
  kpiTarget,
  onClose,
  onChanged,
}: {
  brandId: string;
  goal: GoalView | null;
  kpiTarget: number | null;
  onClose: () => void;
  onChanged: () => void;
}) {
  const t = useTranslations('insights.goal');
  const tCommon = useTranslations('common');
  const serverError = useServerErrorText();
  // One that is over or reached gives way to a new one, counted from today.
  const restart = goal !== null && (goal.over || goal.status === 'reached');
  const kept = goal && !restart ? goal : null;
  const [metric, setMetric] = useState<GoalMetric>(goal?.metric ?? 'ai_visibility');
  const [target, setTarget] = useState(
    kept ? String(kept.target) : !goal && kpiTarget !== null ? String(kpiTarget) : '',
  );
  const [endsOn, setEndsOn] = useState(kept?.endsOn ?? addDays(today(), 90));
  const [busy, setBusy] = useState(false);

  const value = Number(target.replace(',', '.'));
  const startsOn = kept && kept.metric === metric ? kept.startsOn : today();
  const earliest = addDays(startsOn, GOAL_MIN_DAYS - 1);
  const badTarget = target.trim() !== '' && !isValidGoalTarget(metric, value);
  const badDay = endsOn < earliest || endsOn < today();
  const ready = target.trim() !== '' && !badTarget && !badDay;

  const run = async (write: () => Promise<void>, failed: string, done: string) => {
    if (busy) return;
    setBusy(true);
    try {
      await write();
      toast.success(done);
      onChanged();
    } catch (err) {
      toast.error(serverError(err, failed));
      setBusy(false);
    }
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!ready) return;
    void run(
      () => saveVisibilityGoal({ brandId, metric, target: value, endsOn, restart }),
      t('saveFailed'),
      t('saved'),
    );
  };

  return (
    <form onSubmit={submit} className="grid gap-4">
      <DialogHeader>
        <DialogTitle>{t(kept ? 'editTitle' : 'title')}</DialogTitle>
        <DialogDescription>{t('hint')}</DialogDescription>
      </DialogHeader>
      <div className="space-y-3">
        <FilterSelect
          label={t('measure')}
          value={metric}
          options={GOAL_METRICS.map((m) => ({ value: m, label: t(`metric.${m}`) }))}
          onChange={(next) => {
            setMetric(next as GoalMetric);
            setTarget(kept && kept.metric === next ? String(kept.target) : '');
          }}
          className="max-w-none"
        />
        <div className="flex flex-wrap gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="trend-goal-target">{t('target')}</Label>
            <Input
              id="trend-goal-target"
              className="w-28"
              inputMode="decimal"
              value={target}
              placeholder={metric === 'leaderboard_rank' ? '3' : '50'}
              aria-invalid={badTarget}
              onChange={(e) => setTarget(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="trend-goal-day">{t('endsOn')}</Label>
            <DatePicker
              id="trend-goal-day"
              value={endsOn}
              onChange={(next) => next && setEndsOn(next)}
              className="w-44"
            />
          </div>
        </div>
        {/* Always there, so a wrong value doesn't move the buttons. */}
        <p
          className={cn(
            'text-xs',
            badTarget || badDay ? 'text-destructive' : 'text-muted-foreground',
          )}
        >
          {badTarget ? t(metric === 'leaderboard_rank' ? 'badRank' : 'badTarget') : t('twoWeeks')}
        </p>
      </div>
      <DialogFooter>
        {kept && (
          <Button
            type="button"
            variant="ghost"
            className="text-muted-foreground sm:me-auto"
            disabled={busy}
            onClick={() =>
              void run(() => removeVisibilityGoal(brandId), t('removeFailed'), t('removed'))
            }
          >
            {t('remove')}
          </Button>
        )}
        <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
          {tCommon('cancel')}
        </Button>
        <Button type="submit" disabled={busy || !ready}>
          {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
          {tCommon('save')}
        </Button>
      </DialogFooter>
    </form>
  );
}
