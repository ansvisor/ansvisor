'use client';

import { useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SEGMENT_OFF, SEGMENT_ON } from '@/components/ui/segmented';
import { useRouter } from '@/i18n/navigation';
import { useSimulationOn } from '@/components/providers/menu-access-provider';
import { saveAccountAccess } from '@/lib/actions/staff-account-access';
import {
  ACCESS_LEVELS,
  TRIAL_CLOSED,
  TRIAL_RIGHTS,
  type AccountAccessState,
  type TrialRight,
} from '@/lib/staff-account-access';
import { HAND_OVER_MAX_DAYS } from '@/lib/hand-over';
import { TRY_PROMPTS } from '@/lib/simulation/access';
import { writingFromInput } from '@/lib/staff-prompt-writing';
import { cn } from '@/lib/utils';

/**
 * What an account set up by hand may do (owner, 2026-12-31): read only, a
 * trial's rights or everything, saved with one button. A trial's rights are
 * counted over the whole trial and never renew; what a trial does without is
 * switched off below them.
 */
export function AccountAccessCard({
  accountId,
  access,
}: {
  accountId: string;
  access: AccountAccessState;
}) {
  const t = useTranslations('staffAccounts.access');
  const tErrors = useTranslations('staffAccounts.errors');
  const format = useFormatter();
  const day = (at: string) =>
    format.dateTime(new Date(at), { day: 'numeric', month: 'long', year: 'numeric' });
  const router = useRouter();
  const simulationOn = useSimulationOn();
  const shown = TRIAL_RIGHTS.filter(({ key }) => key !== 'simulatedPrompts' || simulationOn);
  const [level, setLevel] = useState(access.level);
  const [rights, setRights] = useState<Record<TrialRight, string>>(
    () =>
      Object.fromEntries(
        TRIAL_RIGHTS.map(({ key }) => [key, access.rights[key]?.toString() ?? '']),
      ) as Record<TrialRight, string>,
  );
  const [closed, setClosed] = useState(access.closed);
  const [days, setDays] = useState(access.days?.toString() ?? '');
  const [saving, setSaving] = useState(false);

  async function save() {
    const typed: Partial<Record<TrialRight, number>> = {};
    for (const { key, max } of shown) {
      const value = writingFromInput(rights[key], undefined);
      if (value === undefined || value > max) {
        toast.error(t('invalidRight', { right: t(`rights.${key}`), max }));
        return;
      }
      typed[key] = value;
    }
    // Empty is a trial without an end.
    const open = writingFromInput(days, null);
    if (open === undefined || (open !== null && (open < 1 || open > HAND_OVER_MAX_DAYS))) {
      toast.error(t('invalidDays', { max: HAND_OVER_MAX_DAYS }));
      return;
    }
    setSaving(true);
    try {
      const result = await saveAccountAccess(accountId, {
        level,
        rights: typed,
        closed,
        days: open,
      });
      if (!result.ok) {
        toast.error(
          result.reason === 'not_by_hand'
            ? t('notByHand')
            : result.reason === 'days_over'
              ? t('daysOver')
              : tErrors(result.reason),
        );
        return;
      }
      toast.success(t('saved'));
      router.refresh();
    } catch (err) {
      toast.error(tErrors('failed', { error: err instanceof Error ? err.message : String(err) }));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card data-slot="staff-account-access">
      <CardHeader>
        <CardTitle>{t('title')}</CardTitle>
        <p className="mt-1 text-sm text-muted-foreground">{t(`about.${level}`)}</p>
      </CardHeader>
      <CardContent className="space-y-5">
        <div
          role="group"
          aria-label={t('title')}
          className="inline-flex flex-wrap items-center gap-1 rounded-full bg-transparent p-0.5 dark:bg-muted/40"
        >
          {ACCESS_LEVELS.map((id) => (
            <button
              key={id}
              type="button"
              aria-pressed={level === id}
              data-access={id}
              disabled={saving}
              onClick={() => setLevel(id)}
              className={cn(
                'h-8 rounded-full px-3 text-sm disabled:cursor-not-allowed',
                level === id ? SEGMENT_ON : SEGMENT_OFF,
              )}
            >
              {t(`levels.${id}`)}
            </button>
          ))}
        </div>

        {level === 'trial' && (
          <>
            <div className="flex flex-wrap items-end gap-x-4 gap-y-2">
              <div className="space-y-1.5">
                <Label htmlFor="staff-trial-days">{t('days')}</Label>
                <Input
                  id="staff-trial-days"
                  inputMode="numeric"
                  value={days}
                  placeholder={t('noEnd')}
                  onChange={(event) => setDays(event.target.value)}
                  className="h-8 w-28 tabular-nums"
                />
              </div>
              <p data-slot="staff-trial-clock" className="pb-1.5 text-sm text-muted-foreground">
                {access.ended && access.until
                  ? t('endedOn', { date: day(access.until) })
                  : access.until
                    ? t('endsOn', { date: day(access.until) })
                    : access.opened
                      ? t('openedOn', { date: day(access.opened) })
                      : t('notOpened')}
              </p>
            </div>
            <div className="grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-4">
              {shown.map(({ key }) => (
                <div key={key} className="flex flex-col justify-between gap-1.5">
                  <Label htmlFor={`staff-right-${key}`} className="leading-snug">
                    {t(`rights.${key}`)}
                  </Label>
                  <Input
                    id={`staff-right-${key}`}
                    inputMode="numeric"
                    value={rights[key]}
                    onChange={(event) =>
                      setRights((current) => ({ ...current, [key]: event.target.value }))
                    }
                    className="h-8 tabular-nums"
                  />
                </div>
              ))}
            </div>
            <ul className="divide-y border-y text-sm">
              {TRIAL_CLOSED.map((key) => {
                const on = !closed.includes(key);
                return (
                  <li key={key} className="flex items-center justify-between gap-3 py-2">
                    <span>{t(`open.${key}`)}</span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={on}
                      aria-label={t(`open.${key}`)}
                      disabled={saving}
                      data-open={key}
                      onClick={() =>
                        setClosed((current) =>
                          current.includes(key)
                            ? current.filter((other) => other !== key)
                            : [...current, key],
                        )
                      }
                      className={cn(
                        'relative h-[18px] w-[30px] shrink-0 rounded-full transition-colors focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none disabled:cursor-wait disabled:opacity-60',
                        on ? 'bg-foreground' : 'bg-muted-foreground/40',
                      )}
                    >
                      <span
                        aria-hidden
                        className={cn(
                          'absolute top-0.5 h-3.5 w-3.5 rounded-full bg-background transition-[inset-inline-start]',
                          on ? 'start-3.5' : 'start-0.5',
                        )}
                      />
                    </button>
                  </li>
                );
              })}
            </ul>
          </>
        )}
        {simulationOn && level === 'full' && access.level === 'trial' && (
          <p className="text-sm text-amber-700 dark:text-amber-400">
            {t('simulationAfter', { count: TRY_PROMPTS })}
          </p>
        )}
        <div className="flex justify-end">
          <Button
            size="sm"
            disabled={saving}
            data-action="staff-account.save-access"
            onClick={() => void save()}
          >
            {t('save')}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
