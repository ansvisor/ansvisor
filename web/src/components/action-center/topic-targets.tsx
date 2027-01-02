'use client';

import { useEffect, useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { ArrowUpRight, BarChart3 } from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { CardImage } from '@/components/card-image';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { InfoTip } from '@/components/settings/info-tip';
import { getActionTargets } from '@/lib/actions/action-targets';
import { pathOf } from '@/lib/action-center/affected';
import { platformName } from '@/lib/signals/names';
import {
  TOPIC_PROMPTS_SHOWN,
  isTopicTargetPayload,
  type ActionTargets,
  type TopicTarget,
} from '@/lib/action-center/topic-targets';
import { TABLE_SURFACE } from '@/components/ui/table-surface';
import { cn } from '@/lib/utils';

/**
 * A topic action's targets (AC maturity plan, PR 1): per topic, its prompts
 * with the days the brand was seen on each platform over the last 7 days,
 * the sites cited in its place, and the pages linked to them. Read when the
 * drawer opens such an action; null until read, and for any other action.
 */
export function useActionTargets(
  brandId: string,
  action: { id: string; payload: Record<string, unknown> | null } | null,
): ActionTargets | null {
  const wanted = !!action && isTopicTargetPayload(action.payload);
  const id = action?.id ?? null;
  const [read, setRead] = useState<{ key: string; targets: ActionTargets | null } | null>(null);
  const key = `${brandId}:${id}`;
  useEffect(() => {
    if (!wanted || !id) return;
    let cancelled = false;
    getActionTargets(brandId, id).then(
      (targets) => {
        if (!cancelled) setRead({ key: `${brandId}:${id}`, targets });
      },
      // Best effort: without them the drawer shows the topic names, as before.
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, [brandId, id, wanted]);
  return wanted && read?.key === key ? read.targets : null;
}

function useWindowLabel(targets: ActionTargets): string {
  const t = useTranslations('actionCenter.actionsPage.drawer.targets');
  const format = useFormatter();
  const day = (value: string) =>
    format.dateTime(new Date(`${value}T00:00:00Z`), {
      month: 'short',
      day: 'numeric',
      timeZone: 'UTC',
    });
  return t('window', { from: day(targets.from), to: day(targets.to) });
}

/** Overview: the evidence in one line, and each topic in one line. */
export function TopicTargetsSummary({
  targets,
  onShowAll,
}: {
  targets: ActionTargets;
  onShowAll: () => void;
}) {
  const t = useTranslations('actionCenter.actionsPage.drawer.targets');
  const windowLabel = useWindowLabel(targets);
  return (
    <section>
      <div className="flex items-center gap-1.5">
        <p className="text-xs font-medium text-muted-foreground">{t('title')}</p>
        <InfoTip label={t('infoLabel')} text={t('info')} />
      </div>
      <p className="mt-1 text-xs text-muted-foreground">
        {windowLabel} ·{' '}
        {t('evidence', {
          platforms: targets.platforms.length,
          prompts: targets.promptCount,
          answers: targets.answers,
          seen: targets.seen,
        })}
      </p>
      <ul className="mt-2 space-y-1.5">
        {targets.topics.map((topic) => (
          <li key={topic.id ?? ''} className="text-xs">
            <span className="font-medium">{topic.name ?? t('noTopic')}</span>
            <span className="text-muted-foreground">
              {' · '}
              {t('topicLine', {
                prompts: topic.prompts.length,
                answers: topic.answers,
                seen: topic.seen,
              })}
              {' · '}
              {topic.pages.length > 0
                ? t('topicPages', { count: topic.pages.length })
                : t('topicNoPage')}
            </span>
          </li>
        ))}
      </ul>
      <button
        type="button"
        onClick={onShowAll}
        className="mt-2 text-xs underline underline-offset-2 hover:text-foreground"
      >
        {t('seeAll')}
      </button>
    </section>
  );
}

/** Affected: each topic with its prompts' table and its pages. */
export function TopicTargets({ targets }: { targets: ActionTargets }) {
  const t = useTranslations('actionCenter.actionsPage.drawer.targets');
  const windowLabel = useWindowLabel(targets);
  return (
    <div className="space-y-6">
      <div>
        <div className="flex items-center gap-1.5">
          <p className="text-xs font-medium text-muted-foreground">{t('title')}</p>
          <InfoTip label={t('infoLabel')} text={t('info')} />
        </div>
        <p className="mt-1 text-xs text-muted-foreground">
          {windowLabel} ·{' '}
          {t('evidence', {
            platforms: targets.platforms.length,
            prompts: targets.promptCount,
            answers: targets.answers,
            seen: targets.seen,
          })}
        </p>
      </div>
      {targets.topics.map((topic, index) => (
        <TopicSection
          key={topic.id ?? ''}
          topic={topic}
          index={index + 1}
          platforms={targets.platforms}
          windowLabel={windowLabel}
        />
      ))}
      {targets.otherPages.length > 0 && (
        <section>
          <p className="text-xs font-medium text-muted-foreground">{t('otherPages')}</p>
          <Pages urls={targets.otherPages} />
        </section>
      )}
    </div>
  );
}

function TopicSection({
  topic,
  index,
  platforms,
  windowLabel,
}: {
  topic: TopicTarget;
  index: number;
  platforms: string[];
  windowLabel: string;
}) {
  const t = useTranslations('actionCenter.actionsPage.drawer.targets');
  const [open, setOpen] = useState(false);
  const rows = open ? topic.prompts : topic.prompts.slice(0, TOPIC_PROMPTS_SHOWN);
  const hidden = topic.prompts.length - rows.length;
  const cited = topic.prompts.some((row) => row.citedInstead.length > 0);

  return (
    <section data-card="box">
      <div className="flex items-start justify-between gap-2">
        <div className="flex flex-wrap items-baseline gap-x-2">
          <p data-card-image="skip" className="text-sm font-medium">
            {index} · {topic.name ?? t('noTopic')}
          </p>
          <p className="text-xs text-muted-foreground">
            {t('topicLine', {
              prompts: topic.prompts.length,
              answers: topic.answers,
              seen: topic.seen,
            })}
          </p>
        </div>
        {rows.length > 0 && (
          <CardImage card="topic-prompts" title={topic.name ?? t('noTopic')} range={windowLabel} />
        )}
      </div>
      <div className={cn('mt-2 overflow-x-auto rounded-md border', TABLE_SURFACE)}>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="text-xs">{t('prompt')}</TableHead>
              {platforms.map((platform) => (
                <TableHead key={platform} className="text-center text-xs whitespace-nowrap">
                  {platformName(platform)}
                </TableHead>
              ))}
              {cited && <TableHead className="text-xs">{t('citedInstead')}</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.id}>
                <TableCell className="min-w-[12rem] align-top text-xs whitespace-normal">
                  <div className="flex items-start gap-1.5">
                    <Link
                      href={`/dashboard/prompts/${row.id}`}
                      className="min-w-0 font-medium underline-offset-2 hover:underline"
                    >
                      {row.text}
                    </Link>
                    <Link
                      href={`/dashboard/prompts?tab=all&positions=${row.id}`}
                      aria-label={t('positions', { prompt: row.text })}
                      title={t('positionsShort')}
                      className="mt-0.5 shrink-0 text-muted-foreground hover:text-foreground"
                    >
                      <BarChart3 className="h-3.5 w-3.5" />
                    </Link>
                  </div>
                  {row.answers === 0 && (
                    <p className="text-[11px] text-muted-foreground">{t('noAnswers')}</p>
                  )}
                </TableCell>
                {platforms.map((platform) => {
                  const cell = row.platforms.find((p) => p.platform === platform);
                  return (
                    <TableCell
                      key={platform}
                      className={
                        'text-center align-top text-xs tabular-nums' +
                        (cell && cell.seen === 0 ? ' text-muted-foreground' : '')
                      }
                      title={
                        cell
                          ? t('daysTitle', {
                              seen: cell.seen,
                              days: cell.days,
                              platform: platformName(platform),
                            })
                          : undefined
                      }
                    >
                      {cell ? t('days', { seen: cell.seen, days: cell.days }) : '—'}
                    </TableCell>
                  );
                })}
                {cited && (
                  <TableCell className="align-top text-xs whitespace-normal">
                    {row.citedInstead.length > 0 ? row.citedInstead.join(', ') : '—'}
                  </TableCell>
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {(hidden > 0 || open) && topic.prompts.length > TOPIC_PROMPTS_SHOWN && (
        <div
          data-slot="table-count"
          data-total={topic.prompts.length}
          className="mt-1.5 text-xs text-muted-foreground"
        >
          <button
            type="button"
            onClick={() => setOpen(!open)}
            className="underline underline-offset-2 hover:text-foreground"
          >
            {open ? t('fewerPrompts') : t('morePrompts', { count: hidden })}
          </button>
        </div>
      )}
      <div className="mt-3">
        <p className="text-xs font-medium text-muted-foreground">{t('pages')}</p>
        {topic.pages.length > 0 ? (
          <Pages urls={topic.pages} />
        ) : (
          <p className="mt-1 text-xs text-muted-foreground">{t('noPages')}</p>
        )}
      </div>
    </section>
  );
}

/** The brand's own pages, by their path: the domain is the brand's. */
function Pages({ urls }: { urls: string[] }) {
  return (
    <div className="mt-1 space-y-0.5">
      {urls.map((url) => (
        <a
          key={url}
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          title={url}
          className="flex items-center gap-0.5 text-xs break-words underline-offset-2 hover:underline"
        >
          {pathOf(url)}
          <ArrowUpRight className="h-3 w-3 shrink-0" />
        </a>
      ))}
    </div>
  );
}
