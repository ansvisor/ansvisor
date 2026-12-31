'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SEGMENT_OFF, SEGMENT_ON } from '@/components/ui/segmented';
import { useRouter } from '@/i18n/navigation';
import { saveAccountAccess } from '@/lib/actions/staff-account-access';
import {
  ACCESS_LEVELS,
  TRIAL_CLOSED,
  TRIAL_RIGHTS,
  type AccountAccess,
  type TrialRight,
} from '@/lib/staff-account-access';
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
  access: AccountAccess;
}) {
  const t = useTranslations('staffAccounts.access');
  const tErrors = useTranslations('staffAccounts.errors');
  const router = useRouter();
  const [level, setLevel] = useState(access.level);
  const [rights, setRights] = useState<Record<TrialRight, string>>(
    () =>
      Object.fromEntries(
        TRIAL_RIGHTS.map(({ key }) => [key, access.rights[key].toString()]),
      ) as Record<TrialRight, string>,
  );
  const [closed, setClosed] = useState(access.closed);
  const [saving, setSaving] = useState(false);

  async function save() {
    const typed = {} as Record<TrialRight, number>;
    for (const { key, max } of TRIAL_RIGHTS) {
      const value = writingFromInput(rights[key], undefined);
      if (value === undefined || value > max) {
        toast.error(t('invalidRight', { right: t(`rights.${key}`), max }));
        return;
      }
      typed[key] = value;
    }
    setSaving(true);
    try {
      const result = await saveAccountAccess(accountId, { level, rights: typed, closed });
      if (!result.ok) {
        toast.error(result.reason === 'not_by_hand' ? t('notByHand') : tErrors(result.reason));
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
            <div className="grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-4">
              {TRIAL_RIGHTS.map(({ key }) => (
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
