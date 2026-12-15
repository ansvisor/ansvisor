'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { PLANS } from '@/config/plans';
import { useRouter } from '@/i18n/navigation';
import { setPlanLimit } from '@/lib/actions/staff-accounts';
import { formatNumber } from '@/lib/format';
import type { AccountDetail } from '@/lib/staff-accounts';
import {
  OVERRIDE_LIMITS,
  isValidOverride,
  overrideMax,
  overrideValueOf,
  type OverrideKey,
} from '@/lib/staff-plan-overrides';

/**
 * A hand-made Enterprise contract's own limits (scale PR 8): each limit
 * staff may set, the Enterprise plan's default beside it, and this
 * account's, set or given back to the plan's. Saving one changes only that
 * one (setPlanLimit); the staff's log keeps each change.
 */
export function PlanLimitsCard({ account }: { account: AccountDetail }) {
  const t = useTranslations('staffAccounts.planLimits');
  const tAccounts = useTranslations('staffAccounts');
  const router = useRouter();
  const [editing, setEditing] = useState<OverrideKey | null>(null);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);

  const value = (n: number) => (n < 0 ? tAccounts('unlimited') : formatNumber(n));
  const parsed = draft.trim() === '' ? Number.NaN : Number(draft.trim());
  const draftValid = editing != null && isValidOverride(editing, parsed);

  function edit(key: OverrideKey) {
    const own = overrideValueOf(account.planOverrides, key);
    setEditing(key);
    setDraft(own != null && own > 0 ? String(own) : '');
  }

  async function save(key: OverrideKey, next: number | null) {
    setBusy(true);
    try {
      const result = await setPlanLimit(account.id, key, next);
      if (!result.ok) {
        toast.error(tAccounts(`errors.${result.reason}`));
        return;
      }
      toast.success(
        next === null
          ? t('reset', { limit: t(`rows.${key}`) })
          : t('saved', { limit: t(`rows.${key}`), value: formatNumber(next) }),
      );
      setEditing(null);
      router.refresh();
    } catch (err) {
      toast.error(
        tAccounts('errors.failed', { error: err instanceof Error ? err.message : String(err) }),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card data-slot="staff-plan-limits">
      <CardHeader>
        <CardTitle>{t('title')}</CardTitle>
        <p className="text-sm text-muted-foreground">{t('description')}</p>
      </CardHeader>
      <CardContent>
        <table className="w-full text-sm">
          <thead>
            <tr className="text-xs text-muted-foreground">
              <th className="py-1 text-start font-medium">{t('limit')}</th>
              <th className="py-1 text-end font-medium">{t('planDefault')}</th>
              <th className="py-1 ps-4 text-start font-medium">{t('thisAccount')}</th>
              <th className="py-1" aria-hidden />
            </tr>
          </thead>
          <tbody>
            {OVERRIDE_LIMITS.map(({ key }) => {
              const own = overrideValueOf(account.planOverrides, key);
              const isEditing = editing === key;
              return (
                <tr key={key} className="border-t" data-limit={key}>
                  <td className="py-2">{t(`rows.${key}`)}</td>
                  <td className="py-2 text-end text-muted-foreground tabular-nums">
                    {value(PLANS.enterprise.limits[key])}
                  </td>
                  <td className="py-2 ps-4">
                    {isEditing ? (
                      <form
                        className="flex flex-wrap items-center gap-2"
                        onSubmit={(event) => {
                          event.preventDefault();
                          if (draftValid) void save(key, parsed);
                        }}
                      >
                        <Input
                          type="number"
                          inputMode="numeric"
                          min={1}
                          max={overrideMax(key)}
                          step={1}
                          autoFocus
                          value={draft}
                          onChange={(event) => setDraft(event.target.value)}
                          aria-label={t(`rows.${key}`)}
                          aria-invalid={draft.trim() !== '' && !draftValid}
                          className="h-8 w-32 tabular-nums"
                        />
                        <span className="text-xs text-muted-foreground">
                          {t('range', { max: formatNumber(overrideMax(key)) })}
                        </span>
                      </form>
                    ) : own != null ? (
                      <span className="inline-flex items-center gap-2 tabular-nums">
                        <span className="font-medium">{value(own)}</span>
                        <Badge variant="secondary">{t('custom')}</Badge>
                      </span>
                    ) : (
                      <span className="text-muted-foreground">{t('usesDefault')}</span>
                    )}
                  </td>
                  <td className="py-2 text-end whitespace-nowrap">
                    {isEditing ? (
                      <span className="inline-flex gap-2">
                        <Button
                          size="sm"
                          disabled={busy || !draftValid}
                          onClick={() => void save(key, parsed)}
                        >
                          {t('save')}
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={busy}
                          onClick={() => setEditing(null)}
                        >
                          {t('cancel')}
                        </Button>
                      </span>
                    ) : (
                      <span className="inline-flex gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busy}
                          data-action="staff-plan-limit.edit"
                          onClick={() => edit(key)}
                        >
                          {t(own != null ? 'change' : 'set')}
                        </Button>
                        {own != null && (
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={busy}
                            data-action="staff-plan-limit.reset"
                            onClick={() => void save(key, null)}
                          >
                            {t('useDefault')}
                          </Button>
                        )}
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <p className="mt-3 text-xs text-muted-foreground">{t('note')}</p>
      </CardContent>
    </Card>
  );
}
