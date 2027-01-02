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
import { EARLY_ACCESS, ONCE_PROMPTS, TRY_PROMPTS } from '@/lib/simulation/access';
import { MAX_WRITING, writingFromInput } from '@/lib/staff-prompt-writing';
import type { StaffSimulationState } from '@/lib/staff-simulation';
import { useUsd } from '../_usage';

const TERMS = ['deal', 'trial', 'try', 'paying', 'free', 'closed'] as const;
type Terms = (typeof TERMS)[number];
/** Without a number to enter. */
const isSet = (terms: Terms) => terms !== 'paying' && terms !== 'free';
/** What no number of staff's leaves it with. */
const isLeft = (terms: Terms) => terms === 'deal' || terms === 'trial' || terms === 'try';

/**
 * The prompts the workspace may simulate (00823), whatever its plan. An
 * Enterprise account made by hand has a few to try it until it is said here
 * whether it pays or uses Ansvisor for free (00827). One that paid for a deal
 * has the deal's number in their place, and one on trial rights theirs, until
 * staff set another.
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
  const { deal, trial, dealWithout } = state;
  const byDeal = deal !== null && own === null;
  // The deal's or the trial rights' number stands where the prompts to try it do without one.
  // In early access there are none: it is closed until a number is set here.
  const early = kind === 'early';
  const left = deal !== null ? 'deal' : trial !== null ? 'trial' : EARLY_ACCESS ? 'closed' : 'try';
  const set: Terms =
    byHand && own === null
      ? left
      : kind === 'plan' || kind === 'trial'
        ? 'paying'
        : early
          ? 'closed'
          : kind;
  const choices = TERMS.filter((id) => id === left || !isLeft(id));
  const [terms, setTerms] = useState<Terms>(set);
  const [number, setNumber] = useState(
    own?.toString() ?? (early && !byHand ? `${ONCE_PROMPTS}` : ''),
  );
  const [saving, setSaving] = useState(false);

  function pick(next: Terms) {
    setTerms(next);
    // Each has a number of its own: a month's is no start for one given once.
    setNumber(next === set ? (own?.toString() ?? '') : next === 'free' ? `${ONCE_PROMPTS}` : '');
  }

  async function save() {
    const free = byHand && terms === 'free';
    const typed = writingFromInput(number, null);
    const next = byHand && isSet(terms) ? (isLeft(terms) ? null : 0) : typed;
    // By hand there is no plan's number to leave it to, and 0 is Closed.
    if (next === undefined || (byHand && !isSet(terms) && !next)) {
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
          {early && !byDeal && <p className="font-medium">{t('early')}</p>}
          {(kind === 'closed' || (early && byDeal)) && (
            <p className="font-medium">{t(byDeal ? 'notInDeal' : 'isClosed')}</p>
          )}
          {dealWithout && own === null && (
            <p className="text-amber-700 dark:text-amber-400">{t('dealWithout')}</p>
          )}
          {endsAt && (
            <p className="font-medium">
              {t(open ? 'freeUntil' : 'freeEnded', { date: formatDate(endsAt) })}
            </p>
          )}
          {kind !== 'closed' && !early && (
            <p>
              {resetsAt
                ? t('used', { used, limit, date: formatDate(resetsAt), cost: usd(costUsd) })
                : t('usedOnce', { used, limit, cost: usd(costUsd) })}
            </p>
          )}
        </div>
        {byHand && (
          <div role="group" aria-label={t('terms')} className="flex flex-wrap gap-2">
            {choices.map((id) => (
              <Button
                key={id}
                type="button"
                size="sm"
                variant={terms === id ? 'default' : 'outline'}
                aria-pressed={terms === id}
                onClick={() => pick(id)}
              >
                {t(`term.${id}`, { count: deal ?? trial ?? TRY_PROMPTS })}
              </Button>
            ))}
          </div>
        )}
        <div className="flex flex-wrap items-end gap-3">
          {!(byHand && isSet(terms)) && (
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
                  byHand || early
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
              : t(EARLY_ACCESS ? 'noteEarly' : 'note')
            : terms === 'free'
              ? t(set === 'free' && open ? 'noteFreeOn' : 'noteFree')
              : terms === 'try'
                ? t('noteTry', { count: TRY_PROMPTS })
                : terms === 'deal' || terms === 'trial'
                  ? t(terms === 'deal' ? 'noteDeal' : 'noteRights')
                  : t(terms === 'closed' ? 'noteClosed' : 'notePaying')}
        </p>
      </CardContent>
    </Card>
  );
}
