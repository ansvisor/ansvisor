'use client';

import { useMemo } from 'react';
import { useTranslations } from 'next-intl';
import { ArrowUpRight, BarChart3 } from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { CardImage } from '@/components/card-image';
import { Badge } from '@/components/ui/badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  bareUrl,
  hostOf,
  leaderText,
  pathOf,
  type Affected,
  type AffectedPage,
  type AffectedPrompt,
} from '@/lib/action-center/affected';
import { getPlatformName } from '@/lib/traffic-platforms';
import type { PromptDemandDetail } from '@/lib/prompt-demand-level';
import {
  DemandCardTooltip,
  DemandCell,
  createDemandCardHandle,
} from '@/components/prompts/demand-bars';
import type { ActionTargets } from '@/lib/action-center/topic-targets';
import { SignalWhereLine } from './signal-table';
import { TopicTargets } from './topic-targets';
import { TABLE_SURFACE } from '@/components/ui/table-surface';
import { cn } from '@/lib/utils';

/**
 * The Affected tab (AC-003): the prompts and pages behind an action's counts.
 * Columns follow what the action's signals record, so a citation recovery
 * shows where each prompt was lost, the page that lost it and what is cited
 * instead, and a traffic action its pages' AI visits. A column nothing fills
 * is left out. A topic action's topics open into their prompts and pages
 * (`targets`, topic-targets.tsx) once those are read.
 */
export function AffectedTab({
  affected,
  demand,
  targets = null,
}: {
  affected: Affected;
  /** Each prompt's Demand, by id; null until read, or when it can't be. */
  demand: Map<string, PromptDemandDetail> | null;
  /** A topic action's prompts per topic; null until read, and for other actions. */
  targets?: ActionTargets | null;
}) {
  const t = useTranslations('actionCenter.actionsPage.drawer.affected');
  const hasRows = affected.prompts.length > 0 || affected.pages.length > 0;
  const topicRows = !!targets && targets.topics.length > 0;

  return (
    <div className="space-y-6">
      {affected.sources.length > 0 && <NameList label={t('sources')} names={affected.sources} />}
      {affected.prompts.length > 0 && (
        <PromptsTable rows={affected.prompts} total={affected.promptTotal} demand={demand} />
      )}
      {affected.pages.length > 0 && <PagesTable rows={affected.pages} total={affected.pageTotal} />}
      {affected.competitors.length > 0 &&
        !affected.prompts.some((row) => row.leaders.length > 0) && (
          <NameList label={t('competitors')} names={affected.competitors} />
        )}
      {targets && topicRows ? (
        <TopicTargets targets={targets} />
      ) : (
        affected.topics.length > 0 && <NameList label={t('topics')} names={affected.topics} />
      )}
      {!hasRows &&
        !topicRows &&
        affected.sources.length === 0 &&
        affected.competitors.length === 0 &&
        affected.topics.length === 0 && (
          <p className="text-xs text-muted-foreground">{t('empty')}</p>
        )}
    </div>
  );
}

function PromptsTable({
  rows,
  total,
  demand,
}: {
  rows: AffectedPrompt[];
  total: number;
  demand: Map<string, PromptDemandDetail> | null;
}) {
  const t = useTranslations('actionCenter.actionsPage.drawer.affected');
  // The bars Tracked Prompts shows, with the same card of Google keywords,
  // not estimated AI searches (owner, 2026-12-14).
  const levelOf = (row: AffectedPrompt) => (row.id ? (demand?.get(row.id) ?? null) : null);
  const demandCard = useMemo(() => createDemandCardHandle(), []);
  const show = {
    demand: rows.some((row) => levelOf(row) !== null),
    platforms: rows.some((row) => row.platforms.length > 0),
    lost: rows.some((row) => row.lostPages.length > 0),
    citedInstead: rows.some((row) => row.citedInstead.length > 0),
    ahead: rows.some((row) => row.leaders.length > 0),
  };

  return (
    <section data-card="box">
      <Heading
        card="affected-prompts"
        // A cited site's prompts are examples: no count to give.
        title={total > 0 ? t('prompts', { count: total }) : t('examplePrompts')}
        shown={rows.length}
        total={total}
      />
      <div className={cn('mt-2 overflow-x-auto rounded-md border', TABLE_SURFACE)}>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="text-xs">{t('prompt')}</TableHead>
              {show.demand && <TableHead className="text-xs">{t('demand')}</TableHead>}
              {show.platforms && (
                <TableHead className="text-xs">
                  {show.lost ? t('lostOn') : t('platforms')}
                </TableHead>
              )}
              {show.lost && <TableHead className="text-xs">{t('lostPage')}</TableHead>}
              {show.citedInstead && <TableHead className="text-xs">{t('citedInstead')}</TableHead>}
              {show.ahead && <TableHead className="text-xs">{t('ahead')}</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => {
              const level = levelOf(row);
              return (
                <TableRow key={row.id ?? row.text}>
                  <TableCell className="min-w-[10rem] whitespace-normal align-top text-xs">
                    <div className="flex items-start gap-1.5">
                      <div className="min-w-0">
                        {row.id ? (
                          <Link
                            href={`/dashboard/prompts/${row.id}`}
                            className="font-medium underline-offset-2 hover:underline"
                          >
                            {row.text}
                          </Link>
                        ) : (
                          <span className="font-medium">{row.text}</span>
                        )}
                        {row.topics.length > 0 && (
                          <p className="text-[11px] text-muted-foreground">
                            {row.topics.join(', ')}
                          </p>
                        )}
                      </div>
                      {row.id && (
                        <Link
                          href={`/dashboard/prompts?tab=all&positions=${row.id}`}
                          aria-label={t('positions', { prompt: row.text })}
                          title={t('positionsShort')}
                          className="mt-0.5 shrink-0 text-muted-foreground hover:text-foreground"
                        >
                          <BarChart3 className="h-3.5 w-3.5" />
                        </Link>
                      )}
                    </div>
                  </TableCell>
                  {show.demand && (
                    <TableCell className="align-top text-xs" data-demand={level?.level ?? 'none'}>
                      {level !== null ? (
                        <DemandCell handle={demandCard} prompt={row.text} detail={level} />
                      ) : (
                        '—'
                      )}
                    </TableCell>
                  )}
                  {show.platforms && (
                    <TableCell className="whitespace-normal align-top text-xs">
                      {row.platforms.length > 0 ? (
                        <SignalWhereLine
                          where={{ platforms: row.platforms, regions: [], topics: [] }}
                        />
                      ) : (
                        '—'
                      )}
                    </TableCell>
                  )}
                  {show.lost && (
                    <TableCell className="min-w-[8rem] whitespace-normal align-top text-xs">
                      <Urls urls={row.lostPages} path />
                    </TableCell>
                  )}
                  {show.citedInstead && (
                    <TableCell className="min-w-[7rem] whitespace-normal align-top text-xs">
                      <Urls urls={row.citedInstead} short />
                    </TableCell>
                  )}
                  {show.ahead && (
                    <TableCell className="min-w-[9rem] whitespace-normal align-top text-xs">
                      {row.leaders.length > 0
                        ? row.leaders.map((leader) => (
                            <p key={`${leader.competitor}:${leader.platform}`}>
                              {leaderText(leader, t)}
                            </p>
                          ))
                        : '—'}
                    </TableCell>
                  )}
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
      <DemandCardTooltip handle={demandCard} side="right" />
    </section>
  );
}

function PagesTable({ rows, total }: { rows: AffectedPage[]; total: number }) {
  const t = useTranslations('actionCenter.actionsPage.drawer.affected');
  const show = {
    visits: rows.some((row) => row.sessions !== null),
    from: rows.some((row) => row.platforms.length > 0),
    issues: rows.some((row) => row.issues.length > 0),
  };

  return (
    <section data-card="box">
      <Heading
        card="affected-pages"
        title={t('pages', { count: total })}
        shown={rows.length}
        total={total}
      />
      <div className={cn('mt-2 overflow-x-auto rounded-md border', TABLE_SURFACE)}>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="text-xs">{t('page')}</TableHead>
              {show.visits && <TableHead className="text-end text-xs">{t('visits')}</TableHead>}
              {show.from && <TableHead className="text-xs">{t('from')}</TableHead>}
              {show.issues && <TableHead className="text-xs">{t('issues')}</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.url}>
                <TableCell className="min-w-[10rem] whitespace-normal align-top text-xs">
                  <Urls urls={[row.url]} />
                </TableCell>
                {show.visits && (
                  <TableCell className="whitespace-nowrap text-end align-top text-xs tabular-nums">
                    {row.sessions === null
                      ? '—'
                      : row.before === null
                        ? row.sessions
                        : t('visitsValue', { before: row.before, now: row.sessions })}
                  </TableCell>
                )}
                {show.from && (
                  <TableCell className="whitespace-normal align-top text-xs">
                    {row.platforms.map(getPlatformName).join(', ') || '—'}
                  </TableCell>
                )}
                {show.issues && (
                  <TableCell className="whitespace-normal align-top text-xs">
                    {row.issues.join(', ') || '—'}
                  </TableCell>
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </section>
  );
}

function Heading({
  card,
  title,
  shown,
  total,
}: {
  card: string;
  title: string;
  shown: number;
  total: number;
}) {
  const t = useTranslations('actionCenter.actionsPage.drawer.affected');
  return (
    <div className="flex items-center gap-2">
      <p data-card-image="skip" className="me-auto text-xs font-medium text-muted-foreground">
        {title}
      </p>
      {total > shown && (
        <p data-slot="table-count" data-total={total} className="text-[11px] text-muted-foreground">
          {t('more', { shown, total })}
        </p>
      )}
      <CardImage card={card} title={title} />
    </div>
  );
}

function NameList({ label, names }: { label: string; names: string[] }) {
  return (
    <section>
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <div className="mt-2 flex flex-wrap gap-1">
        {names.map((name) => (
          <Badge key={name} variant="outline" className="text-[10px]">
            {name}
          </Badge>
        ))}
      </div>
    </section>
  );
}

/**
 * URLs, linked when they are absolute. `short` shows another site's domain,
 * `path` the brand's own page by its path: the domain is the brand's.
 */
function Urls({
  urls,
  short = false,
  path = false,
}: {
  urls: string[];
  short?: boolean;
  path?: boolean;
}) {
  if (urls.length === 0) return <>—</>;
  return (
    <div className="space-y-0.5">
      {urls.map((url) => {
        const text = short ? (hostOf(url) ?? url) : path ? pathOf(url) : bareUrl(url);
        return /^https?:\/\//.test(url) ? (
          <a
            key={url}
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            title={url}
            className="flex items-center gap-0.5 break-words underline-offset-2 hover:underline"
          >
            {text}
            <ArrowUpRight className="h-3 w-3 shrink-0" />
          </a>
        ) : (
          <p key={url} title={url} className="break-words">
            {text}
          </p>
        );
      })}
    </div>
  );
}
