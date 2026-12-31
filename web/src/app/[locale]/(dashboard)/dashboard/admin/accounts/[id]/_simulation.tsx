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
import { ONCE_PROMPTS } from '@/lib/simulation/access';
import { MAX_WRITING, writingFromInput } from '@/lib/staff-prompt-writing';
import type { StaffSimulationState } from '@/lib/staff-simulation';
import { useUsd } from '../_usage';

type Terms = 'closed' | 'paying' | 'free';

/**
 * The prompts the workspace may simulate (00823), whatever its plan. An
 * Enterprise account made by hand is closed until it is said here whether it
 * pays or uses Ansvisor for free (00827).
 */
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
  const { byHand, kind, open, limit, own, planNumber, used, costUsd, resetsAt, endsAt } = state;
  const set: Terms = kind === 'closed' ? 'closed' : kind === 'free' ? 'free' : 'paying';
  const [terms, setTerms] = useState<Terms>(set);
  const [number, setNumber] = useState(own?.toString() ?? '');
  const [saving, setSaving] = useState(false);

  function pick(next: Terms) {
    setTerms(next);
    // Each has a number of its own: a month's is no start for one given once.
    setNumber(next === set ? (own?.toString() ?? '') : next === 'free' ? `${ONCE_PROMPTS}` : '');
  }

  async function save() {
    const closing = byHand && terms === 'closed';
    const free = byHand && terms === 'free';
    const next = closing ? null : writingFromInput(number, null);
    // By hand there is no plan's number to leave it to.
    const missing = byHand && !closing && next === null;
    if (next === undefined || missing || (free && next === 0)) {
      toast.error(t('invalid', { max: MAX_WRITING }));
      return;
    }
    setSaving(true);
    try {
      const result = await saveSimulationAllowance(accountId, next, free);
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

  const once = resetsAt === null;
  return (
    <Card data-slot="staff-simulation">
      <CardHeader>
        <CardTitle>{t('title')}</CardTitle>
        <p className="mt-1 text-sm text-muted-foreground">{t('description')}</p>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-1 text-sm">
          {kind === 'closed' && <p className="font-medium">{t('isClosed')}</p>}
          {endsAt && (
            <p className="font-medium">
              {t(open ? 'freeUntil' : 'freeEnded', { date: formatDate(endsAt) })}
            </p>
          )}
          {kind !== 'closed' && (
            <p>
              {resetsAt
                ? t('used', { used, limit, date: formatDate(resetsAt), cost: usd(costUsd) })
                : t('usedOnce', { used, limit, cost: usd(costUsd) })}
            </p>
          )}
        </div>
        {byHand && (
          <div role="group" aria-label={t('terms')} className="flex flex-wrap gap-2">
            {(['closed', 'paying', 'free'] as const).map((id) => (
              <Button
                key={id}
                type="button"
                size="sm"
                variant={terms === id ? 'default' : 'outline'}
                aria-pressed={terms === id}
                onClick={() => pick(id)}
              >
                {t(`term.${id}`)}
              </Button>
            ))}
          </div>
        )}
        <div className="flex flex-wrap items-end gap-3">
          {!(byHand && terms === 'closed') && (
            <div className="space-y-1.5">
              <Label htmlFor="staff-simulation-monthly">
                {t((byHand ? terms === 'free' : once) ? 'inAll' : 'monthly')}
              </Label>
              <Input
                id="staff-simulation-monthly"
                inputMode="numeric"
                value={number}
                onChange={(event) => setNumber(event.target.value)}
                placeholder={
                  byHand
                    ? undefined
                    : kind === 'trial'
                      ? `${planNumber}`
                      : t('planDefault', { count: planNumber })
                }
                className="h-8 w-40"
              />
            </div>
          )}
          <Button size="sm" disabled={saving} onClick={() => void save()}>
            {t('save')}
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">
          {!byHand
            ? kind === 'trial'
              ? t('noteTrial', { count: planNumber })
              : t('note')
            : terms === 'free'
              ? t(set === 'free' && open ? 'noteFreeOn' : 'noteFree')
              : t(terms === 'closed' ? 'noteClosed' : 'notePaying')}
        </p>
      </CardContent>
    </Card>
  );
}
