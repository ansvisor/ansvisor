'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useRouter } from '@/i18n/navigation';
import { saveSimulationAllowance } from '@/lib/actions/staff-simulation';
import { formatDate } from '@/lib/format';
import { MAX_WRITING, writingFromInput } from '@/lib/staff-prompt-writing';
import type { StaffSimulationState } from '@/lib/staff-simulation';
import { useUsd } from '../_usage';

/** The prompts the workspace may simulate a month (00823), whatever its plan. */
export function SimulationCard({
  accountId,
  state,
}: {
  accountId: string;
  state: StaffSimulationState;
}) {
  const t = useTranslations('staffAccounts.simulation');
  const tErrors = useTranslations('staffAccounts.errors');
  const router = useRouter();
  const usd = useUsd();
  const { own, planMonthly, used, costUsd, resetsAt } = state;
  const [monthly, setMonthly] = useState(own?.toString() ?? '');
  const [saving, setSaving] = useState(false);

  async function save() {
    const next = writingFromInput(monthly, null);
    if (next === undefined) {
      toast.error(t('invalid', { max: MAX_WRITING }));
      return;
    }
    setSaving(true);
    try {
      const result = await saveSimulationAllowance(accountId, next);
      if (!result.ok) {
        toast.error(tErrors(result.reason));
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
    <Card data-slot="staff-simulation">
      <CardHeader>
        <CardTitle>{t('title')}</CardTitle>
        <p className="mt-1 text-sm text-muted-foreground">{t('description')}</p>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm">
          {t('used', {
            used,
            limit: own ?? planMonthly,
            date: formatDate(resetsAt),
            cost: usd(costUsd),
          })}
        </p>
        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="staff-simulation-monthly">{t('monthly')}</Label>
            <Input
              id="staff-simulation-monthly"
              inputMode="numeric"
              value={monthly}
              onChange={(event) => setMonthly(event.target.value)}
              placeholder={t('planDefault', { count: planMonthly })}
              className="h-8 w-40"
            />
          </div>
          <Button size="sm" disabled={saving} onClick={() => void save()}>
            {t('save')}
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">{t('note')}</p>
      </CardContent>
    </Card>
  );
}
