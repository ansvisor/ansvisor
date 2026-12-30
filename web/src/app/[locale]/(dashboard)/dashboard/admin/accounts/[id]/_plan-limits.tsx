'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { PlatformChips } from '@/components/prompts/platform-chips';
import { ENGINE_NAMES } from '@/config/platform-labels';
import { PLANS } from '@/config/plans';
import { STANDARD_SLOT_PLATFORMS } from '@/config/tracking-slots';
import { useRouter } from '@/i18n/navigation';
import { setPlanLimit, setPlanPlatforms } from '@/lib/actions/staff-accounts';
import { formatNumber } from '@/lib/format';
import type { AccountDetail } from '@/lib/staff-accounts';
import {
  OVERRIDE_LIMITS,
  PICKABLE_PLATFORMS,
  isValidOverride,
  overrideMax,
  overrideValueOf,
  overridesOf,
  ownPlatformsOf,
  type OverrideKey,
} from '@/lib/staff-plan-overrides';

/** Platform ids by their names, in one line. */
export const platformNames = (ids: readonly unknown[]) =>
  ids.map((id) => ENGINE_NAMES[String(id)] ?? String(id)).join(', ');

/**
 * A hand-made Enterprise contract's own limits (scale PR 8): each limit
 * staff may set, the Enterprise plan's default beside it, and this
 * account's, set or given back to the plan's. Saving one changes only that
 * one (setPlanLimit); the staff's log keeps each change. On an agency
 * contract plan only the AI platforms: its other limits are its preset's.
 */
export function PlanLimitsCard({ account }: { account: AccountDetail }) {
  const t = useTranslations('staffAccounts.planLimits');
  const tAccounts = useTranslations('staffAccounts');
  const router = useRouter();
  const platformsOnly = account.contractPlan != null;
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
        <CardTitle>{t(platformsOnly ? 'rows.maxPlatforms' : 'title')}</CardTitle>
        <p className="text-sm text-muted-foreground">
          {t(platformsOnly ? 'agencyDescription' : 'description')}
        </p>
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
            {(platformsOnly ? [] : OVERRIDE_LIMITS).map(({ key }) => {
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
            <PlatformsRow account={account} />
          </tbody>
        </table>
        {!platformsOnly && <p className="mt-3 text-xs text-muted-foreground">{t('note')}</p>}
      </CardContent>
    </Card>
  );
}

/**
 * The AI platforms the account tracks on (owner, 29 Dec 2026): picked by
 * name, not as a number, or the plan's own.
 */
function PlatformsRow({ account }: { account: AccountDetail }) {
  const t = useTranslations('staffAccounts.planLimits');
  const tErrors = useTranslations('staffAccounts.errors');
  const router = useRouter();
  const own = ownPlatformsOf(account.planOverrides);
  // A number set before platforms were picked by name; nothing reads it as a list.
  // An agency plan's preset always holds one.
  const hasOld =
    !account.contractPlan && overridesOf(account.planOverrides).maxPlatforms !== undefined;
  const [draft, setDraft] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const limit = t('rows.maxPlatforms');

  async function save(next: string[] | null) {
    setBusy(true);
    try {
      const result = await setPlanPlatforms(account.id, next);
      if (!result.ok) {
        toast.error(tErrors(result.reason));
        return;
      }
      toast.success(
        next === null
          ? t('reset', { limit })
          : t('saved', {
              limit,
              value: platformNames(PICKABLE_PLATFORMS.filter((id) => next.includes(id))),
            }),
      );
      setDraft(null);
      router.refresh();
    } catch (err) {
      toast.error(tErrors('failed', { error: err instanceof Error ? err.message : String(err) }));
    } finally {
      setBusy(false);
    }
  }

  const cells = (
    <>
      <td className="py-2">{limit}</td>
      <td className="py-2 text-end text-muted-foreground tabular-nums">
        {formatNumber(STANDARD_SLOT_PLATFORMS.length)}
      </td>
    </>
  );

  // Picking takes the rest of the row: thirteen names don't fit one column.
  if (draft) {
    return (
      <tr className="border-t align-top" data-limit="platforms">
        {cells}
        <td className="py-2 ps-4" colSpan={2}>
          <PlatformChips
            label={t('platformsPick')}
            choices={PICKABLE_PLATFORMS.map((id) => ({ id, label: platformNames([id]) }))}
            picked={draft}
            onChange={setDraft}
            disabled={busy}
          />
          <p className="mt-2 text-xs text-muted-foreground">{t('platformsHint')}</p>
          <div className="mt-3 flex gap-2">
            <Button
              size="sm"
              disabled={busy || draft.length === 0}
              data-action="staff-platforms.save"
              onClick={() => void save(draft)}
            >
              {t('save')}
            </Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => setDraft(null)}>
              {t('cancel')}
            </Button>
          </div>
        </td>
      </tr>
    );
  }

  return (
    <tr className="border-t align-top" data-limit="platforms">
      {cells}
      <td className="py-2 ps-4">
        {own ? (
          <span className="inline-flex flex-wrap items-center gap-2">
            <span className="font-medium">{platformNames(own)}</span>
            <Badge variant="secondary">{t('custom')}</Badge>
          </span>
        ) : (
          <span className="text-muted-foreground">{platformNames(STANDARD_SLOT_PLATFORMS)}</span>
        )}
      </td>
      <td className="py-2 ps-4 text-end whitespace-nowrap">
        <span className="inline-flex gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            data-action="staff-platforms.edit"
            onClick={() => setDraft(own ?? [...STANDARD_SLOT_PLATFORMS])}
          >
            {t(own ? 'change' : 'set')}
          </Button>
          {(own || hasOld) && (
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => void save(null)}>
              {t('useDefault')}
            </Button>
          )}
        </span>
      </td>
    </tr>
  );
}
