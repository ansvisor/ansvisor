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
import { setPromptsDailyRuns, type LocationQuota } from '@/lib/actions/prompt';
import { runTimes } from '@/lib/daily-run-times';
import { promptLocationCount } from '@/lib/prompt-locations';
import { cn } from '@/lib/utils';
import type { Prompt } from '@/types';

/**
 * How many times a day the selected prompts are asked (00638), from the
 * Tracked Prompts bulk bar: 1 up to what staff allowed the workspace, each
 * with its approximate start times in the brand's tracking time zone. The
 * plan's prompt locations before and after are shown first; each run counts
 * a prompt's locations once. The server checks the limit and the allowance
 * again.
 */
export function DailyRunsDialog({
  open,
  onOpenChange,
  prompts,
  selectedIds,
  maxRuns,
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
  /** The brand's tracking time zone; the times are UTC without one. */
  zone: string | null | undefined;
  quota: LocationQuota | null;
  onDone: () => void;
}) {
  const t = useTranslations('prompts.dailyRuns');
  const format = useFormatter();
  const serverError = useServerErrorText();
  const targets = useMemo(
    () => prompts.filter((p) => selectedIds.has(p.id)),
    [prompts, selectedIds],
  );
  const current = (p: Prompt) => p.dailyRuns ?? 1;
  const [runs, setRuns] = useState(1);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Each opening starts from the selection's runs when they all agree.
  useEffect(() => {
    if (!open) return;
    const all = new Set(targets.map(current));
    setRuns(all.size === 1 ? [...all][0] : 1);
    setError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Paused prompts take no room; their runs count once they are resumed.
  const delta = targets
    .filter((p) => p.isActive)
    .reduce(
      (sum, p) =>
        sum + promptLocationCount(p.regions, runs) - promptLocationCount(p.regions, current(p)),
      0,
    );
  const limited = quota !== null && quota.maxPrompts !== -1;
  const after = quota ? quota.used + delta : 0;
  const over = limited && delta > 0 && after > quota!.maxPrompts;
  const changed = targets.some((p) => current(p) !== runs);
  const choices = Array.from({ length: Math.max(1, Math.min(maxRuns, 4)) }, (_, i) => i + 1);

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const result = await setPromptsDailyRuns(
        targets.map((p) => p.id),
        runs,
      );
      if ('error' in result) {
        setError(serverError(result, result.error));
        return;
      }
      toast.success(t('saved', { count: result.updated, runs }));
      onOpenChange(false);
      onDone();
    } catch {
      setError(t('saveFailed'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md" data-slot="daily-runs-dialog">
        <DialogHeader>
          <DialogTitle>{t('title')}</DialogTitle>
          <DialogDescription>{t('lead')}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <p className="text-xs font-medium text-muted-foreground">
            {t('selected', { count: targets.length })}
          </p>
          <div role="radiogroup" aria-label={t('title')} className="space-y-1.5">
            {choices.map((n) => (
              <button
                key={n}
                type="button"
                role="radio"
                aria-checked={runs === n}
                disabled={saving}
                onClick={() => setRuns(n)}
                data-runs={n}
                className={cn(
                  'flex w-full items-center gap-2 rounded-lg border px-3 py-2 text-start text-sm transition-colors',
                  runs === n ? 'border-foreground bg-muted/60' : 'hover:bg-muted/40',
                )}
              >
                <span className="font-medium">{t('times', { count: n })}</span>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {runTimes(n, zone).join(' · ')}
                </span>
                {n === 1 && (
                  <span className="ms-auto text-[11px] text-muted-foreground">{t('default')}</span>
                )}
              </button>
            ))}
          </div>
          <p className="text-[11px] text-muted-foreground">
            {zone ? t('zone', { zone }) : t('utc')}
          </p>
          {limited && (
            <div
              className={cn(
                'flex items-center justify-between rounded-lg border px-3 py-2 text-xs',
                over &&
                  'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200',
              )}
              data-slot="daily-runs-usage"
            >
              <span className="inline-flex items-center gap-1 font-medium">
                {t('usage')}
                <InfoTip label={t('usage')} text={t('usageTip')} />
              </span>
              <span className="tabular-nums">
                {t('usageLine', {
                  before: format.number(quota!.used),
                  after: format.number(after),
                  max: format.number(quota!.maxPrompts),
                })}
              </span>
            </div>
          )}
          {over && <p className="text-xs text-amber-700 dark:text-amber-400">{t('over')}</p>}
          {error && <p className="text-xs text-red-500">{error}</p>}
        </div>
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={saving}
          >
            {t('cancel')}
          </Button>
          <Button
            type="button"
            onClick={() => void save()}
            disabled={saving || !changed || over || targets.length === 0}
          >
            {saving && <Loader2 className="me-1.5 h-3.5 w-3.5 animate-spin" />}
            {t('save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
