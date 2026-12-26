'use client';

import { useMemo } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { RotateCcw, Swords, TrendingDown } from 'lucide-react';
import { AskWhyInChat } from '@/components/brand-visibility/ask-why-in-chat';
import { FilterSelect } from '@/components/brand-visibility/filter-select';
import { CardImage, CardImageRow, CardImageScope } from '@/components/card-image';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import {
  cellKey,
  coverageLevel,
  engineName,
  lostWindows,
  placeLabel,
  summarizeLost,
  trackingStartExplains,
  utcToday,
  windowWord,
  type LostCell,
  type LostPrompts,
  type LostWords,
} from '@/lib/lost-prompts';
import { cn } from '@/lib/utils';
import { MetricCard } from '../_kpi-cards';
import { LostCompare } from './_compare';

/**
 * Lost's figures and list for the period picked: the summary strip (with Ask
 * why in Chat), three cards (spots lost, who took your place most, back from
 * the earlier window), the lost prompts with their engine and competitor
 * filters, and the open row's two answers side by side. Every line names the
 * pair compared, with its dates. When the earlier window holds no answers, or
 * answers on under half its days, it says so instead of listing losses.
 */
export function LostView({
  brandId,
  data,
  region,
  stale,
  engine,
  onEngine,
  rival,
  onRival,
  cell,
  onCell,
  today = utcToday(),
}: {
  brandId: string;
  data: LostPrompts;
  region: string | null;
  /** The last read, shown dimmed while a newer one is on its way. */
  stale: boolean;
  engine: string;
  onEngine: (engine: string) => void;
  rival: string;
  onRival: (rival: string) => void;
  cell: string;
  onCell: (cell: string) => void;
  /** Today, `YYYY-MM-DD` (UTC, as the rollup days): a day's pair says "today" when it ends on it. */
  today?: string;
}) {
  const t = useTranslations('lost');
  const format = useFormatter();
  const summary = useMemo(() => summarizeLost(data.cells), [data.cells]);

  const engines = useMemo(
    () => [...new Set(data.cells.map((c) => c.platform))].sort(),
    [data.cells],
  );
  const rivals = useMemo(
    () =>
      [...new Set(data.cells.flatMap((c) => (c.rival ? [c.rival.name] : [])))].sort((a, b) =>
        a.localeCompare(b),
      ),
    [data.cells],
  );
  const rows = useMemo(
    () =>
      data.cells.filter(
        (c) => (!engine || c.platform === engine) && (!rival || c.rival?.name === rival),
      ),
    [data.cells, engine, rival],
  );
  // The open row: the one in the URL while it is listed, else the first.
  const open = rows.find((c) => cellKey(c) === cell) ?? rows[0] ?? null;

  const notice = (message: string) => (
    <p className="py-10 text-center text-sm text-muted-foreground">{message}</p>
  );
  if (data.preparing) return notice(t('preparing'));
  if (data.tooLarge) return notice(t('tooLarge'));
  if (!data.asOf) return notice(t('noData'));

  const windows = lostWindows(data.asOf, data.days);
  const day = (value: string) =>
    format.dateTime(new Date(`${value}T00:00:00Z`), {
      month: 'short',
      day: 'numeric',
      timeZone: 'UTC',
    });
  const shown = (win: { from: string; to: string }) =>
    data.days === 1 ? day(win.to) : t('rangeLabel', { from: day(win.from), to: day(win.to) });
  const words: LostWords = {
    w: windowWord(data.period, data.asOf, today),
    now: shown(windows.now),
    before: shown(windows.before),
  };
  const level = coverageLevel(data);
  const covered = data.coverage?.beforeDays ?? 0;

  // Nothing, or under half the earlier window's days, to compare with: no
  // losses to list. Tracking's start is the reason only when it explains it.
  if (level === 'none' || level === 'thin') {
    const first = data.coverage?.firstDay ? day(data.coverage.firstDay) : null;
    const counts = { covered, total: data.days };
    const note =
      first && trackingStartExplains(data)
        ? level === 'none'
          ? t('none', { ...words, first })
          : t('thin', { ...words, ...counts, first })
        : level === 'none'
          ? t('noneGaps', words)
          : t('thinGaps', { ...words, ...counts });
    return (
      <Card className="flex flex-col gap-1.5 rounded-xl px-4 py-3" data-slot="lost-summary">
        <p className="text-sm font-medium" data-slot="lost-coverage">
          {note}
        </p>
        <p className="text-xs text-muted-foreground">{t('range', words)}</p>
      </Card>
    );
  }

  const headline = [
    t('summary.lost', { ...words, losses: summary.losses, prompts: summary.prompts }),
    summary.topRival
      ? t('summary.rival', { rival: summary.topRival.name, count: summary.topRival.count })
      : null,
    summary.topEngine
      ? t('summary.engine', {
          engine: engineName(summary.topEngine.platform),
          count: summary.topEngine.count,
        })
      : null,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <CardImageScope range={t('range', words)} stale={stale}>
      <section
        aria-label={t('sectionLabel')}
        aria-busy={stale}
        className={cn('flex flex-col gap-4 transition-opacity', stale && 'opacity-60')}
      >
        <Card className="flex flex-col gap-1.5 rounded-xl px-4 py-3" data-slot="lost-summary">
          <p className="text-sm font-medium">{summary.losses > 0 ? headline : t('empty', words)}</p>
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            <span data-slot="lost-range">{t('range', words)}</span>
            {words.w === 'day' && <span>{t('notToday', words)}</span>}
            {level === 'partial' && <span>{t('partial', { covered, total: data.days })}</span>}
            {data.lastWeekLost > 0 && (
              <span>
                {t('backLine', { ...words, regained: data.regained, lastWeek: data.lastWeekLost })}
              </span>
            )}
            {data.storedAt && (
              <span>
                {t('storedAt', {
                  time: format.dateTime(new Date(data.storedAt), {
                    month: 'short',
                    day: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  }),
                })}
              </span>
            )}
            {!data.complete && <span>{t('incomplete')}</span>}
            {summary.losses > 0 && (
              <AskWhyInChat
                question={t('askWhyText', { summary: headline })}
                action="lost.askWhy"
              />
            )}
          </p>
        </Card>

        <CardImageRow
          card="lost-figures"
          title={t('sectionLabel')}
          className="grid grid-cols-1 gap-3 sm:grid-cols-3"
        >
          <MetricCard
            main
            label={t('kpi.lost')}
            tooltip={t('kpi.lostTip', words)}
            icon={TrendingDown}
            value={format.number(summary.losses)}
            sub={t('kpi.lostSub', {
              ...words,
              prompts: summary.prompts,
              lastWeek: data.lastWeekLost,
            })}
          />
          <MetricCard
            label={t('kpi.rival')}
            tooltip={t('kpi.rivalTip', words)}
            icon={Swords}
            value={summary.topRival?.name ?? '—'}
            sub={summary.topRival ? t('kpi.rivalSub', { count: summary.topRival.count }) : null}
          />
          <MetricCard
            label={t('kpi.back')}
            tooltip={t('kpi.backTip', words)}
            icon={RotateCcw}
            value={
              data.lastWeekLost > 0
                ? t('kpi.backValue', { regained: data.regained, lastWeek: data.lastWeekLost })
                : '—'
            }
            sub={data.lastWeekLost > 0 ? t('kpi.backSub', words) : t('kpi.backNone', words)}
          />
        </CardImageRow>

        {data.cells.length > 0 && (
          <Card className="gap-0 overflow-hidden rounded-xl p-0" data-slot="lost-table">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
              <div>
                <h2 className="text-sm font-semibold" data-card-image="skip">
                  {t('table.title')}
                </h2>
                <p className="text-xs text-muted-foreground" data-card-image="skip">
                  {t('table.description', words)}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {engines.length > 1 && (
                  <FilterSelect
                    label={t('filters.engine')}
                    value={engine}
                    allLabel={t('filters.allEngines')}
                    options={engines.map((p) => ({ value: p, label: engineName(p) }))}
                    onChange={onEngine}
                  />
                )}
                {rivals.length > 1 && (
                  <FilterSelect
                    label={t('filters.rival')}
                    value={rival}
                    allLabel={t('filters.allRivals')}
                    options={rivals.map((name) => ({ value: name, label: name }))}
                    onChange={onRival}
                  />
                )}
                {rows.length > 0 && <CardImage card="lost-prompts" title={t('table.title')} />}
              </div>
            </div>
            {rows.length === 0 ? (
              <p className="px-4 py-8 text-center text-sm text-muted-foreground">
                {t('table.noMatch')}
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b text-start text-[11px] uppercase tracking-wider text-muted-foreground">
                      <th className="px-4 py-2 text-start font-medium">{t('table.prompt')}</th>
                      <th className="px-3 py-2 text-start font-medium">{t('table.engine')}</th>
                      <th className="px-3 py-2 text-start font-medium">{t('table.beforeNow')}</th>
                      <th className="px-3 py-2 text-start font-medium">{t('table.rival')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row) => {
                      const selected = open !== null && cellKey(row) === cellKey(open);
                      return (
                        <tr
                          key={cellKey(row)}
                          data-slot="lost-row"
                          data-kind={row.kind}
                          aria-selected={selected}
                          tabIndex={0}
                          onClick={() => onCell(cellKey(row))}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              onCell(cellKey(row));
                            }
                          }}
                          className={cn(
                            'cursor-pointer border-b last:border-b-0 outline-none transition-colors hover:bg-accent/40 focus-visible:bg-accent/40',
                            selected && 'bg-accent/60',
                          )}
                        >
                          <td className="max-w-md px-4 py-2.5">
                            <span className="line-clamp-2">{row.text}</span>
                          </td>
                          <td className="px-3 py-2.5 whitespace-nowrap">
                            {engineName(row.platform)}
                          </td>
                          <td className="px-3 py-2.5 whitespace-nowrap">
                            <BeforeNow row={row} />
                          </td>
                          <td className="px-3 py-2.5">
                            {row.rival ? (
                              <span className="font-medium">{row.rival.name}</span>
                            ) : (
                              <span className="text-muted-foreground">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        )}

        {open && (
          <LostCompare
            key={cellKey(open)}
            brandId={brandId}
            cell={open}
            asOf={data.asOf}
            days={data.days}
            region={region}
            words={words}
          />
        )}
      </section>
    </CardImageScope>
  );
}

/** "#2 → Not named" or "#1 → #3", with the kind of loss beside it. */
function BeforeNow({ row }: { row: LostCell }) {
  const t = useTranslations('lost.table');
  const before = placeLabel(row.before) ?? t('named');
  const now = placeLabel(row.now) ?? t('notNamed');
  return (
    <span className="inline-flex items-center gap-2">
      <span className="tabular-nums">
        {before} <span aria-hidden>→</span>
        <span className="sr-only"> {t('to')} </span> <span className="font-medium">{now}</span>
      </span>
      <Badge variant="outline" className="text-[10px] font-normal">
        {row.kind === 'gone' ? t('gone') : t('dropped')}
      </Badge>
    </span>
  );
}
