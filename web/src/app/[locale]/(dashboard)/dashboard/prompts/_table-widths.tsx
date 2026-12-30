'use client';

import { useMemo } from 'react';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { formatDate, intlLocaleOf } from '@/lib/format';
import { FUNNEL_STAGES } from '@/lib/funnel-stages';
import {
  ACTIONS_COLUMN,
  PROMPT_COLUMN_MIN,
  promptColumnWidths,
  type PromptColumnWords,
} from '@/lib/prompt-column-widths';
import {
  firstAnswerColumn,
  parseLocationColumn,
  type TableColumnId,
} from '@/lib/prompt-table-columns';
import { regionLabel } from '@/lib/region';
import { weeklyDayDate } from '@/lib/weekly-tracking';

const WEEKDAYS = [0, 1, 2, 3, 4, 5, 6];
/** A long day of each month: "Sep 28, 2026" is wider than "May 28, 2026". */
const DATES = Array.from({ length: 12 }, (_, month) => new Date(2026, month, 28).toISOString());

/** The shown columns' widths, and the least the whole table takes. */
export function useTableWidths(
  columns: readonly TableColumnId[],
  { firstDays = false }: { firstDays?: boolean } = {},
): { widths: number[]; minWidth: number } {
  const t = useTranslations('prompts');
  const tFunnel = useTranslations('insights.funnel');
  const tCommon = useTranslations('common');
  const format = useFormatter();
  const locale = intlLocaleOf(useLocale());
  const key = columns.join(',');
  return useMemo(() => {
    const ids = (key ? key.split(',') : []) as TableColumnId[];
    const days = WEEKDAYS.map((day) =>
      format.dateTime(weeklyDayDate(day), { weekday: 'short', timeZone: 'UTC' }),
    );
    const words: PromptColumnWords = {
      heading: (id) => t(id === 'added' ? 'columns.added' : `columns.labels.${id}`),
      location: (id) => {
        const loc = parseLocationColumn(id);
        return loc ? [t(`locations.metrics.${loc.metric}`), regionLabel(loc.region, locale)] : [];
      },
      statuses: [t('status.active'), t('status.new'), t('status.paused'), t('waiting.status')],
      stages: FUNNEL_STAGES.map((stage) => tFunnel(`stage.${stage}.code`)),
      morePlatforms: t('table.morePlatforms', { count: 10 }),
      frequencies: [
        ...[1, 2, 3, 4].map((count) => t('frequency.cellDaily', { count })),
        ...days.map((day) => t('frequency.cellWeekly', { day })),
      ],
      workStatuses: (['todo', 'in_progress', 'done', 'set'] as const).map((status) =>
        t(`workStatus.${status}`),
      ),
      cited: t('table.cited', { cited: 10, total: 10 }),
      demandNone: t('columns.demandNone'),
      analyzing: t('volumeInsights.analyzing'),
      dates: DATES.map((date) => formatDate(date, locale)),
      lastRuns: [
        tCommon('relative.justNow'),
        tCommon('relative.minutesAgo', { m: 59 }),
        tCommon('relative.hoursAgo', { h: 23 }),
        tCommon('relative.daysAgo', { d: 29 }),
      ],
      nextRuns: days.map((day) => t('frequency.next', { day })),
      pending: [
        t('locations.pending'),
        t('locations.arriving'),
        t('locations.paused'),
        t('locations.noEngine'),
        t('waiting.cell'),
      ],
      seeAnswer: firstDays ? t('firstResults.seeAnswer') : null,
    };
    const widths = promptColumnWidths(ids, firstAnswerColumn(ids), words);
    const minWidth = widths.reduce((sum, width) => sum + width, PROMPT_COLUMN_MIN + ACTIONS_COLUMN);
    return { widths, minWidth };
  }, [key, firstDays, t, tFunnel, tCommon, format, locale]);
}

/** Sets the table's column widths (`table-fixed`): Prompt has none, so it takes the room left. */
export function TableWidths({ widths }: { widths: readonly number[] }) {
  return (
    <colgroup>
      <col />
      {widths.map((width, i) => (
        <col key={i} style={{ width }} />
      ))}
      <col style={{ width: ACTIONS_COLUMN }} />
    </colgroup>
  );
}
