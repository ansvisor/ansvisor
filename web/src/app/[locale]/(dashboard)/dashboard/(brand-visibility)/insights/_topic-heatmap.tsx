'use client';

import { useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { CardImage } from '@/components/card-image';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { numberFormat } from '@/lib/number-format';
import { HEAT_PILL, amberHeat } from '@/lib/heat-pill';
import { topicHeatmap, type TopicCompetitors } from '@/lib/insights-topics';
import { TONE_TEXT } from './kpi-format';
import { useRowsBeside } from './_rows-beside';

/** Rows shown before "Show all", at least: more when the card beside is taller. */
const VISIBLE_ROWS = 6;
/** The height of "Show all" with its margin. */
const SHOW_ALL_HEIGHT = 32;

/**
 * "Topics vs competitors" (VIS-010), as in the v2 mockup: a row per topic,
 * a column for you and each competitor on the trend (pinned, or the
 * strongest four), each cell the topic's Visibility score as an amber pill,
 * stronger the higher it is (the same pills as You vs. rivals, owner 21 Dec
 * 2026), and the gap to the topic's leader. A cell opens the topic. The card
 * is as tall as the one beside it, and shows the topics that fit there (owner,
 * 29 Dec 2026).
 */
export function TopicHeatmap({
  topics,
  columns,
  filter,
  className,
}: {
  topics: TopicCompetitors[];
  /** You first, then the competitors on the trend: `'you'` or a competitor id. */
  columns: { key: string; name: string }[];
  /** The page's AI model filter again, at the card's top right. */
  filter?: React.ReactNode;
  className?: string;
}) {
  const t = useTranslations('insights.topicMap');
  const f = numberFormat(useLocale());
  /** A gap with one decimal, so the column lines up: "−29.0", "−20.3". */
  const gapText = (gap: number) => `−${f.number(Math.abs(gap), 1)}`;
  // Expanded for this data only: another brand or range starts folded.
  const [expandedFor, setExpandedFor] = useState<TopicCompetitors[] | null>(null);
  const expanded = expandedFor === topics;

  const rows = topicHeatmap(
    topics,
    columns.map((c) => c.key),
  );
  const { card, body, fit } = useRowsBeside(rows.length, VISIBLE_ROWS, SHOW_ALL_HEIGHT);
  const visible = expanded ? rows.length : fit;
  // Against the best score of every row, so folding doesn't shift the pills.
  const max = Math.max(0, ...rows.flatMap((r) => r.scores));
  return (
    <Card ref={card} className={cn('self-stretch', className)}>
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="text-sm font-medium">{t('title')}</CardTitle>
          <div className="flex min-w-0 items-center gap-1.5">
            {filter}
            <CardImage card="topics-vs-competitors" />
          </div>
        </div>
      </CardHeader>
      <CardContent className="@container overflow-x-auto">
        {/* Fixed layout: every brand column gets the same width, as in the mockup. */}
        <table className="w-full min-w-[520px] table-fixed text-sm" aria-label={t('tableLabel')}>
          <thead>
            <tr className="border-b text-[11px] uppercase tracking-wide text-muted-foreground">
              <th className="w-[26%] py-2 pe-3 text-start font-medium @2xl:w-[30%]">
                {t('topic')}
              </th>
              {columns.map((c) => (
                <th key={c.key} className="px-1 py-2 text-center align-bottom font-medium">
                  {/* A brand as it writes itself, not in capitals, which made
                      "PROFOUND" too wide for a narrow card (sidebar and Chat
                      open); up to two lines, broken between words. */}
                  <span
                    data-slot="heatmap-brand"
                    className={cn('line-clamp-2', c.key !== 'you' && 'normal-case tracking-normal')}
                    title={c.name}
                  >
                    {c.key === 'you' ? t('you') : c.name}
                  </span>
                </th>
              ))}
              <th className="w-16 py-2 ps-2 text-end align-bottom font-medium @2xl:w-24">
                {t('gap')}
              </th>
            </tr>
          </thead>
          <tbody ref={body}>
            {rows.map((row, place) => (
              <tr
                key={row.topicId}
                hidden={place >= visible}
                className={cn(
                  'border-b',
                  place === Math.min(visible, rows.length) - 1 && 'border-b-0',
                )}
              >
                <td className="py-1.5 pe-3 font-medium" title={row.name}>
                  {/* The whole name, broken between words: one line cut a
                      long topic to "AI visibility softwa…" on a narrow card. */}
                  <Link
                    href={`/dashboard/prompts/topics/${row.topicId}`}
                    data-slot="heatmap-topic"
                    className="break-words hover:underline"
                  >
                    {row.name}
                  </Link>
                </td>
                {row.scores.map((value, i) => (
                  <td key={columns[i].key} className="px-1 py-1.5 text-center">
                    {/* The topic name is the keyboard stop; cells are a mouse shortcut to it. */}
                    <Link
                      href={`/dashboard/prompts/topics/${row.topicId}`}
                      tabIndex={-1}
                      title={t('openTopic', { topic: row.name })}
                      data-slot="topic-cell"
                      style={amberHeat(value, max)}
                      className={cn(
                        HEAT_PILL,
                        'transition-opacity hover:opacity-80',
                        // Too few answers to read much into: shown, but faded.
                        row.status === 'lowSample' && 'opacity-50',
                      )}
                    >
                      {f.number(value, 1)}
                    </Link>
                  </td>
                ))}
                <td
                  className={cn(
                    'whitespace-nowrap py-1.5 ps-2 text-end font-semibold tabular-nums',
                    row.status === 'lead'
                      ? TONE_TEXT.good
                      : row.status === 'behind'
                        ? TONE_TEXT.bad
                        : 'text-xs font-normal text-muted-foreground',
                  )}
                >
                  {row.status === 'lead'
                    ? t('lead')
                    : row.status === 'behind'
                      ? gapText(row.gap!)
                      : t('lowSample')}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length > fit && (
          <button
            type="button"
            onClick={() => setExpandedFor(expanded ? null : topics)}
            className="mt-1.5 w-full py-1 text-center text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
          >
            {expanded ? t('showLess') : t('showAll', { count: f.number(rows.length) })}
          </button>
        )}
      </CardContent>
    </Card>
  );
}
