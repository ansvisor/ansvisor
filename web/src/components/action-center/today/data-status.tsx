'use client';

import type { ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { InfoTip } from '@/components/settings/info-tip';
import { actionKindName } from '@/lib/action-center/display';
import {
  showsDataStatus,
  type TodayDataStatus,
  type WatchedFinding,
} from '@/lib/action-center/data-status';
import { TodaySection } from './today-parts';
import { useTodayPart } from './use-today';

/** One of the status's three groups: a title, a short line, what's in it. */
function Group({
  part,
  title,
  sub,
  children,
}: {
  part: string;
  title: string;
  sub?: string;
  children: ReactNode;
}) {
  return (
    <div data-data-status-group={part} className="min-w-0 space-y-2 rounded-lg border p-3">
      <div className="flex flex-wrap items-baseline gap-x-2">
        <h3 className="text-sm font-semibold">{title}</h3>
        {sub && <span className="text-xs text-muted-foreground">{sub}</span>}
      </div>
      {children}
    </div>
  );
}

/** A watched finding: its kind, how far its evidence has come, and what's left. */
function Watched({ finding }: { finding: WatchedFinding }) {
  const t = useTranslations('actionCenter.today.dataStatus');
  const tTexts = useTranslations('actionCenter.actionTexts');
  const { unit, source, have, need } = finding.wait;
  const left = Math.max(0, need - have);
  const sourceName = source && t.has(`sources.${source}`) ? t(`sources.${source}`) : (source ?? '');
  return (
    <li data-watched={finding.kind} className="space-y-1">
      <p className="text-sm font-medium">{actionKindName(finding.kind, tTexts)}</p>
      <p className="text-xs text-muted-foreground">
        {unit === 'days'
          ? t('watching.days', { have, need, left, source: sourceName })
          : t(`watching.${unit}`, { have, need, left })}
      </p>
      <p className="flex flex-wrap gap-1.5 text-xs text-muted-foreground">
        <span className="rounded-full border px-2 py-0.5">{t('watching.early')}</span>
        <span className="rounded-full border px-2 py-0.5">
          {t('watching.signals', { count: finding.signals })}
        </span>
      </p>
    </li>
  );
}

/**
 * Today's data status (AC maturity plan, PR 4; mockup action-center-1210
 * B): while a brand's data builds up, or a finding is watched until its
 * evidence is mature. Three groups: what can be done now (Today's focus,
 * below), the early findings watched with how far each has come, and when
 * the first weekly plan opens. The why sits behind (i). Gone once the data
 * is mature and nothing is watched, or when the read fails.
 */
export function DataStatusSection({
  read,
  nowCount,
}: {
  read: Promise<TodayDataStatus | null> | null;
  /** Actions in Today's focus, once it has read. */
  nowCount: number | null;
}) {
  const t = useTranslations('actionCenter.today.dataStatus');
  const load = useTodayPart(read);
  if (load.status !== 'ready' || !showsDataStatus(load.data)) return null;
  const { runs, watching } = load.data;
  const building = runs.have < runs.need;
  const runsLeft = Math.max(0, runs.need - runs.have);

  return (
    <TodaySection
      part="data-status"
      title={
        <span className="inline-flex items-center gap-1.5">
          {building
            ? t('building', { have: Math.min(runs.have, runs.need), need: runs.need })
            : t('watchingTitle')}
          <InfoTip label={t('infoLabel')} text={t('info')} />
        </span>
      }
      aside={
        building ? (
          <span className="rounded-full border px-2 py-0.5 text-xs text-muted-foreground">
            {t('planIn', { count: runsLeft })}
          </span>
        ) : null
      }
    >
      <div className={building ? 'grid gap-3 md:grid-cols-3' : 'grid gap-3 md:grid-cols-2'}>
        <Group part="now" title={t('now.title')} sub={building ? t('now.sub') : undefined}>
          <p className="text-sm">{nowCount === null ? '…' : t('now.count', { count: nowCount })}</p>
          {nowCount !== null && nowCount > 0 && (
            <a
              href="#today-focus-title"
              className="text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground"
            >
              {t('now.see')}
            </a>
          )}
        </Group>
        <Group
          part="watching"
          title={t('watching.title')}
          sub={watching.length > 0 ? t('watching.sub', { count: watching.length }) : undefined}
        >
          {watching.length > 0 ? (
            <ul className="space-y-3">
              {watching.map((finding) => (
                <Watched key={finding.kind} finding={finding} />
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">{t('watching.none')}</p>
          )}
        </Group>
        {building && (
          <Group part="plan" title={t('plan.title')} sub={t('plan.sub', { need: runs.need })}>
            <p className="text-sm text-muted-foreground">{t('plan.body', { count: runsLeft })}</p>
          </Group>
        )}
      </div>
    </TodaySection>
  );
}
