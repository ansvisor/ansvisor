'use client';

import { useState } from 'react';
import { ArrowRight, Pencil } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { InfoTip } from '@/components/settings/info-tip';
import { setPlaybookTarget, type TeamTarget } from '@/lib/actions/playbooks';
import type { TeamMember } from '@/lib/actions/team';
import { intlLocaleOf } from '@/lib/format';
import { numberFormat } from '@/lib/number-format';
import { parseTeamTarget, type GoalTarget } from '@/lib/playbooks/target';

const round1 = (n: number) => Math.round(n * 10) / 10;

/** A gain's green, as the goal card's others (it is a dark scope, so the dark one shows). */
const GAIN = 'font-medium text-green-700 dark:text-green-400';

/**
 * The goal card's target row (Playbooks decision 3, owner 2026-12-20): the
 * brand's share in the goal's questions now, and the target, from the data
 * (the next brand above's share, how it's set behind the (i)) or the team's
 * own, with the points to go. A target to aim for, never a forecast. Admins
 * and managers edit it in place (Save, Cancel; Enter and Esc) and Reset a
 * team's target back to the data's. Nothing shows when neither can be read.
 */
export function PlaybookTarget({
  brandId,
  fromData,
  team,
  members,
  canEdit,
  onChanged,
}: {
  brandId: string;
  fromData: GoalTarget | null;
  team: TeamTarget | null;
  members: readonly TeamMember[];
  canEdit: boolean;
  onChanged: () => void;
}) {
  const t = useTranslations('playbooks.target');
  const f = numberFormat(intlLocaleOf(useLocale()));
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [saving, setSaving] = useState(false);

  if (!fromData && !team) return null;

  const you = fromData?.kind === 'pass' || fromData?.kind === 'first' ? fromData.you : null;
  // The share the data aims at, shown beside a team's target or in the edit box.
  const dataLevel =
    fromData?.kind === 'pass'
      ? t('levelIs', { competitor: fromData.rival.name, share: f.percent(fromData.rival.share) })
      : null;

  const save = async (value: number | null) => {
    setSaving(true);
    try {
      const result = await setPlaybookTarget(brandId, value);
      if (!result.ok) {
        toast.error(result.failure === 'value' ? t('invalid') : t('failed'));
        return;
      }
      toast.success(value === null ? t('resetDone') : t('saved'));
      setEditing(false);
      onChanged();
    } catch (err) {
      console.error('[playbook] could not save the target:', err);
      toast.error(t('failed'));
    } finally {
      setSaving(false);
    }
  };

  const submit = () => {
    const value = parseTeamTarget(draft.replace(',', '.'));
    if (value === null) {
      toast.error(t('invalid'));
      return;
    }
    void save(value);
  };

  const startEdit = () => {
    const current = team?.value ?? (fromData?.kind === 'pass' ? fromData.rival.share : you);
    setDraft(current === null || current === undefined ? '' : String(current));
    setEditing(true);
  };

  const now = (
    <div className="min-w-0" data-target-now>
      <p className="text-xs text-muted-foreground">{t('now')}</p>
      <p className="text-base leading-tight font-semibold tabular-nums">
        {you === null ? '—' : f.percent(you)}
      </p>
    </div>
  );
  const arrow = (
    <ArrowRight aria-hidden className="mb-1.5 size-4 text-muted-foreground rtl:-scale-x-100" />
  );

  if (editing) {
    return (
      <div className="flex flex-wrap items-end gap-x-4 gap-y-2 pt-2" data-playbook-target="edit">
        {you !== null && (
          <>
            {now}
            {arrow}
          </>
        )}
        <div className="min-w-0">
          <label htmlFor="playbook-target-input" className="block text-xs text-muted-foreground">
            {t('yourTarget')}
          </label>
          <form
            className="mt-0.5 flex items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              submit();
            }}
          >
            <span className="inline-flex h-8 w-24 items-center rounded-lg border border-input bg-transparent px-2.5 focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50">
              <input
                id="playbook-target-input"
                inputMode="decimal"
                autoFocus
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') setEditing(false);
                }}
                className="w-full min-w-0 bg-transparent text-base font-semibold tabular-nums outline-none"
              />
              <span aria-hidden className="text-sm text-muted-foreground">
                %
              </span>
            </span>
            <Button type="submit" size="sm" disabled={saving}>
              {t('save')}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={saving}
              onClick={() => setEditing(false)}
            >
              {t('cancel')}
            </Button>
          </form>
        </div>
        {dataLevel && <p className="pb-1.5 text-xs text-muted-foreground">{dataLevel}</p>}
      </div>
    );
  }

  const editButtons = canEdit && (
    <div className="ms-auto flex items-center">
      <Button
        type="button"
        size="sm"
        variant="ghost"
        disabled={saving}
        onClick={startEdit}
        data-action="playbook.targetEdit"
      >
        {team || you !== null ? (
          <>
            <Pencil aria-hidden />
            {t('edit')}
          </>
        ) : (
          t('set')
        )}
      </Button>
      {team && (
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={saving}
          onClick={() => void save(null)}
          data-action="playbook.targetReset"
        >
          {t('reset')}
        </Button>
      )}
    </div>
  );

  // The team's target: its value, who set it, the points to go and the data's level.
  if (team) {
    const setBy = members.find((m) => m.userId === team.setBy);
    const name = setBy ? (setBy.fullName ?? setBy.email) : null;
    const gap = you === null ? null : round1(team.value - you);
    return (
      <div className="flex flex-wrap items-end gap-x-4 gap-y-2 pt-2" data-playbook-target="team">
        {you !== null && (
          <>
            {now}
            {arrow}
          </>
        )}
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            {t('target')}
            <span className="rounded-full border px-1.5 text-[11px] font-medium">
              {name ? t('setBy', { name }) : t('setByTeam')}
            </span>
          </p>
          <p className="text-base leading-tight font-semibold tabular-nums">
            {f.percent(team.value)}
          </p>
        </div>
        <p className="pb-1.5 text-xs text-muted-foreground">
          {gap !== null && (
            <span className={GAIN}>
              {gap > 0 ? t('toGo', { points: f.number(gap) }) : t('reached')}
            </span>
          )}
          {gap !== null && dataLevel && ' · '}
          {dataLevel}
        </p>
        {editButtons}
      </div>
    );
  }

  // No target from the data yet: why, and Set for the team's own.
  if (fromData?.kind !== 'pass' && fromData?.kind !== 'first') {
    const why =
      fromData?.kind === 'waiting'
        ? t('waiting', { days: Math.min(fromData.days, 7) })
        : fromData?.kind === 'lowSample'
          ? t('lowSample')
          : t('manualOnly');
    return (
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-2" data-playbook-target="none">
        <p className="text-xs text-muted-foreground">{why}</p>
        {editButtons}
      </div>
    );
  }

  const tip = [
    fromData.kind === 'pass'
      ? t('tipPass', {
          competitor: fromData.rival.name,
          share: f.percent(fromData.rival.share),
          you: f.percent(fromData.you),
        })
      : t('tipFirst'),
    t('tipNotForecast'),
  ];
  return (
    <div
      className="flex flex-wrap items-end gap-x-4 gap-y-2 pt-2"
      data-playbook-target={fromData.kind}
    >
      {now}
      {arrow}
      <div className="min-w-0">
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          {t('target')}
          <InfoTip label={t('infoLabel')} text={tip} />
        </p>
        <p
          className={
            fromData.kind === 'pass'
              ? 'text-base leading-tight font-semibold tabular-nums'
              : 'pt-1 text-lg leading-tight font-semibold'
          }
        >
          {fromData.kind === 'pass' ? f.percent(fromData.rival.share) : t('stayFirst')}
        </p>
      </div>
      <p className="pb-1.5 text-xs text-muted-foreground">
        {fromData.kind === 'pass' ? (
          <>
            {t('rivalLevel', { competitor: fromData.rival.name })} ·{' '}
            <span className={GAIN}>{t('toGo', { points: f.number(fromData.gap) })}</span>
          </>
        ) : fromData.follower && fromData.lead !== null && fromData.lead > 0 ? (
          t.rich('ahead', {
            points: f.number(fromData.lead),
            competitor: fromData.follower.name,
            gain: (chunks) => <span className={GAIN}>{chunks}</span>,
          })
        ) : fromData.follower ? (
          t('level', { competitor: fromData.follower.name })
        ) : null}
      </p>
      {editButtons}
    </div>
  );
}
