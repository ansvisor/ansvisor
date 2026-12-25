'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import {
  AlertTriangle,
  CalendarDays,
  ChevronDown,
  Download,
  FileUp,
  FileX,
  Shield,
  X,
} from 'lucide-react';
import { TOOL_CARD } from '@/components/public-tools/tool-page';
import { Button } from '@/components/ui/button';
import type { UiLocale } from '@/i18n/locales';
import { AI_BOT_COMPANIES, AI_BOT_NAMES, botName } from '@/lib/ai-bot-names';
import { readBotLog, type BotLogProgress } from '@/lib/bot-logs/read-file';
import {
  BotLogError,
  ERROR_KINDS,
  TYPE_ORDER,
  type Answer,
  type BotLogProblem,
  type BotLogReport,
  type ErrorKind,
  type StuckPage,
} from '@/lib/bot-logs/report';
import { SAMPLE_NAME, sampleLog } from '@/lib/bot-logs/sample';
import { csvLine } from '@/lib/csv';
import { numberFormat } from '@/lib/number-format';
import { publicToolPath } from '@/lib/public-tools/tools';
import { cn } from '@/lib/utils';

type State =
  | { at: 'start'; error?: { name: string; problem: BotLogProblem } }
  | { at: 'reading'; name: string; progress: BotLogProgress }
  | { at: 'result'; name: string; report: BotLogReport };

/** Pages shown of each error, and of the most read. */
const SHOWN_ERRORS = 10;
const SHOWN_PAGES = 8;
/** A log shorter than this may simply have missed the bots. */
const SHORT_MS = 3 * 24 * 60 * 60 * 1000;

const file = (words: ReactNode) => <bdi>{words}</bdi>;
const Code = ({ children }: { children: ReactNode }) => (
  <bdi className="rounded bg-muted px-1 py-0.5 font-mono text-[0.92em] text-foreground">
    {children}
  </bdi>
);
const code = (words: ReactNode) => <Code>{words}</Code>;
const PageName = ({ page, className }: { page: string; className?: string }) => (
  <bdi
    dir="ltr"
    title={page}
    className={cn('block w-fit max-w-full truncate font-mono text-xs', className)}
  >
    {page}
  </bdi>
);

/**
 * The checker itself: a log dropped in or chosen, read in the browser a piece
 * at a time, and what it says about AI bots, the pages they couldn't open
 * first. Nothing is sent or kept. `children` is what the page says until there
 * is a result.
 */
export function BotLogChecker({ children }: { children?: ReactNode }) {
  const t = useTranslations('botLogTool');
  const [state, setState] = useState<State>({ at: 'start' });
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const running = useRef<AbortController | null>(null);
  useEffect(() => () => running.current?.abort(), []);

  const restart = () => {
    running.current?.abort();
    setState({ at: 'start' });
  };
  const read = async (log: Blob, name: string) => {
    running.current?.abort();
    const run = new AbortController();
    running.current = run;
    setState({ at: 'reading', name, progress: { lines: 0, hits: 0, read: 0 } });
    try {
      const report = await readBotLog(log, {
        signal: run.signal,
        onProgress: (progress) => {
          if (!run.signal.aborted) setState({ at: 'reading', name, progress });
        },
      });
      if (report && !run.signal.aborted) setState({ at: 'result', name, report });
    } catch (err) {
      if (run.signal.aborted) return;
      const problem = err instanceof BotLogError ? err.problem : 'unreadable';
      setState({ at: 'start', error: { name, problem } });
    }
  };

  if (state.at === 'result') {
    return <Result name={state.name} report={state.report} onRestart={restart} />;
  }
  if (state.at === 'reading') {
    const { lines, hits, read: part } = state.progress;
    return (
      <>
        <div className={cn(TOOL_CARD, 'space-y-3 px-6 py-8')}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="min-w-0 font-medium break-words" role="status">
              {t.rich('reading.title', { name: state.name, file })}
            </p>
            <Button variant="outline" size="sm" onClick={restart}>
              {t('reading.stop')}
            </Button>
          </div>
          <div
            role="progressbar"
            aria-label={t('reading.label')}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(part * 100)}
            className="h-1.5 overflow-hidden rounded-full bg-muted"
          >
            <div className="h-full rounded-full bg-gold" style={{ width: `${part * 100}%` }} />
          </div>
          <p className="text-xs text-muted-foreground tabular-nums">
            {t('read', { count: lines })} · {t('found', { count: hits })}
          </p>
        </div>
        {children}
      </>
    );
  }
  return (
    <>
      <div className="space-y-4">
        {state.error && (
          <div
            role="alert"
            className="flex items-start gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200"
          >
            <AlertTriangle
              className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-500"
              aria-hidden
            />
            <div className="min-w-0 break-words">
              <p className="font-medium">
                {t.rich(`errors.${state.error.problem}.title`, { name: state.error.name, file })}
              </p>
              <p>{t.rich(`errors.${state.error.problem}.fix`, { code })}</p>
            </div>
          </div>
        )}
        <div
          className={cn(TOOL_CARD, 'p-4')}
          onDragOver={(e) => {
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false);
          }}
          onDrop={(e) => {
            e.preventDefault();
            setOver(false);
            const dropped = e.dataTransfer.files[0];
            if (dropped) void read(dropped, dropped.name);
          }}
        >
          <div
            className={cn(
              'flex flex-col items-center gap-3 rounded-xl border border-dashed px-4 py-12 text-center',
              over && 'border-gold bg-muted/50',
            )}
          >
            <span className="flex size-11 items-center justify-center rounded-full bg-muted">
              <FileUp className="size-5" aria-hidden />
            </span>
            <div>
              <p className="font-medium">{t('drop.title')}</p>
              <p className="text-xs text-muted-foreground">{t('drop.formats')}</p>
            </div>
            <div className="flex flex-wrap justify-center gap-2">
              <Button size="lg" onClick={() => input.current?.click()}>
                {t('drop.choose')}
              </Button>
              <Button
                size="lg"
                variant="outline"
                onClick={() => void read(new Blob([sampleLog()]), SAMPLE_NAME)}
              >
                {t('drop.sample')}
              </Button>
            </div>
            {/* No `accept`: servers name their logs access.log.1, u_ex261224.log, or nothing at all. */}
            <input
              ref={input}
              type="file"
              hidden
              aria-label={t('drop.choose')}
              onChange={(e) => {
                const chosen = e.target.files?.[0];
                e.target.value = '';
                if (chosen) void read(chosen, chosen.name);
              }}
            />
          </div>
        </div>
      </div>
      {children}
    </>
  );
}

function Result({
  name,
  report,
  onRestart,
}: {
  name: string;
  report: BotLogReport;
  onRestart: () => void;
}) {
  const t = useTranslations('botLogTool');
  const locale = useLocale();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  const { hits, stuckPages } = report;
  const days = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' });

  return (
    <>
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h2
              ref={heading}
              tabIndex={-1}
              className="text-xl font-semibold tracking-tight outline-none"
            >
              {!hits
                ? t('lead.none')
                : stuckPages
                  ? t('lead.errors', { count: stuckPages })
                  : t('lead.clean')}
            </h2>
            <p className="text-sm break-words text-muted-foreground">
              <bdi>{name}</bdi> · {t('read', { count: report.lines })} ·{' '}
              {days.formatRange(report.from, report.to)}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={onRestart}>
              {t('another')}
            </Button>
            {hits > 0 && <DownloadButton report={report} />}
          </div>
        </div>
        {hits ? (
          <div className="grid gap-2 sm:grid-cols-3 sm:gap-3">
            <Count
              tone={stuckPages ? 'border-t-red-500' : 'border-t-emerald-500'}
              value={stuckPages}
              label={t('counts.pages', { count: stuckPages })}
            />
            <Count tone="border-t-gold" value={hits} label={t('counts.hits', { count: hits })} />
            <Count
              tone="border-t-gold"
              value={report.bots.length}
              label={t('counts.bots', { count: report.bots.length })}
            />
          </div>
        ) : (
          <NoBots short={report.to - report.from < SHORT_MS} />
        )}
      </section>
      {stuckPages > 0 && <Stuck rows={report.stuck} />}
      {hits > 0 && (
        <>
          <BotsTable bots={report.bots} />
          <div className="grid items-start gap-8 md:grid-cols-3 md:gap-3">
            <PagesTable pages={report.pages} />
            <Answers answers={report.answers} total={hits} />
          </div>
        </>
      )}
    </>
  );
}

function Count({ tone, value, label }: { tone: string; value: number; label: string }) {
  const f = numberFormat(useLocale());
  return (
    <div
      className={cn(
        TOOL_CARD,
        'border-t-2 px-4 py-2.5 max-sm:flex max-sm:items-baseline max-sm:gap-2 sm:py-4',
        tone,
      )}
    >
      <p className="text-2xl font-bold tabular-nums">{f.number(value)}</p>
      <p className="text-xs text-muted-foreground">{label}</p>
    </div>
  );
}

/** Every page, bot and status in the log as a CSV file, what to fix first. */
function DownloadButton({ report }: { report: BotLogReport }) {
  const t = useTranslations('botLogTool');
  const tKinds = useTranslations('traffic.botReport.stuck.kinds');
  const tTypes = useTranslations('audit.robotsBuilder.type');
  const download = () => {
    const lines = [
      (['page', 'bot', 'company', 'type', 'status', 'hits', 'last', 'fix'] as const).map((key) =>
        t(`columns.${key}`),
      ),
      ...report.visits.map((v) => [
        v.page,
        botName(v.bot),
        AI_BOT_COMPANIES[v.bot],
        tTypes(v.type),
        v.status ?? '',
        v.hits,
        new Date(v.last).toISOString().slice(0, 19).replace('T', ' '),
        v.stuck ? tKinds(v.stuck) : '',
      ]),
    ];
    // The mark makes Excel read the letters right.
    const blob = new Blob([`\uFEFF${lines.map(csvLine).join('\r\n')}`], {
      type: 'text/csv;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'ai-bots.csv';
    link.click();
    URL.revokeObjectURL(url);
  };
  return (
    <Button onClick={download}>
      <Download aria-hidden />
      {t('download')}
    </Button>
  );
}

/** The pages bots couldn't open, by what went wrong, and how to fix it. */
function Stuck({ rows }: { rows: StuckPage[] }) {
  const t = useTranslations('botLogTool');
  return (
    <section className="space-y-3">
      <div>
        <h2 className="text-lg font-semibold tracking-tight">{t('fix.title')}</h2>
        <p className="text-sm text-muted-foreground">{t('fix.text')}</p>
      </div>
      <ul className={cn(TOOL_CARD, 'divide-y overflow-hidden')}>
        {ERROR_KINDS.map((kind) => {
          const own = rows.filter((row) => row.kind === kind);
          return own.length > 0 && <StuckKind key={kind} kind={kind} rows={own} />;
        })}
      </ul>
    </section>
  );
}

function StuckKind({ kind, rows }: { kind: ErrorKind; rows: StuckPage[] }) {
  const t = useTranslations('botLogTool');
  const tKinds = useTranslations('traffic.botReport.stuck.kinds');
  return (
    <li className="px-4 py-3 sm:px-6">
      <details className="group/pages" open>
        <summary className="flex cursor-pointer list-none items-start gap-3 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
          <X className="mt-0.5 size-4 shrink-0 text-red-600 dark:text-red-400" aria-hidden />
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-medium">
              {tKinds(kind)} ·{' '}
              {t('fix.pages', { count: new Set(rows.map((row) => row.page)).size })}
            </span>
            <span className="block text-xs text-muted-foreground">{t(`fix.${kind}`)}</span>
          </span>
          <span className="inline-flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
            {t('columns.pages')}
            <ChevronDown
              className="size-3.5 transition-transform group-open/pages:rotate-180"
              aria-hidden
            />
          </span>
        </summary>
        <ul className="ms-7 mt-2 divide-y rounded-lg border px-3 py-1 text-xs">
          {rows.slice(0, SHOWN_ERRORS).map((row) => (
            <li
              key={`${row.page} ${row.type}`}
              className="flex flex-wrap items-center justify-between gap-x-4 gap-y-0.5 py-1.5"
            >
              <PageName page={row.page} className="min-w-0 font-medium" />
              <span className="text-muted-foreground tabular-nums">
                <bdi className={cn(row.type === 'user' && 'font-medium text-foreground')}>
                  {row.bots.map(botName).join(', ')}
                </bdi>
                {` · ${row.status} · `}
                {t('fix.times', { count: row.hits })}
              </span>
            </li>
          ))}
          {rows.length > SHOWN_ERRORS && (
            <li className="py-1.5 text-muted-foreground">
              {t('fix.more', { count: rows.length - SHOWN_ERRORS })}
            </li>
          )}
        </ul>
      </details>
    </li>
  );
}

const HEAD = 'py-2 text-xs font-medium text-muted-foreground';
const EDGE = 'px-4 sm:px-6';

/** The bots that came, by what they come for. */
function BotsTable({ bots }: { bots: BotLogReport['bots'] }) {
  const t = useTranslations('botLogTool');
  const tTypes = useTranslations('audit.robotsBuilder.type');
  const f = numberFormat(useLocale());
  return (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold tracking-tight">{t('bots.title')}</h2>
      <div className={cn(TOOL_CARD, 'overflow-hidden')}>
        <table className="w-full text-sm">
          <thead>
            <tr>
              <th scope="col" className={cn(HEAD, EDGE, 'text-start')}>
                {t('columns.bot')}
              </th>
              <th scope="col" className={cn(HEAD, 'w-40 text-start max-sm:hidden')}>
                {t('columns.company')}
              </th>
              <th scope="col" className={cn(HEAD, 'w-20 text-end max-sm:hidden')}>
                {t('columns.pages')}
              </th>
              <th scope="col" className={cn(HEAD, 'text-end sm:w-24')}>
                {t('columns.hits')}
              </th>
              <th scope="col" className={cn(HEAD, EDGE, 'text-end sm:w-28')}>
                {t('columns.errors')}
              </th>
            </tr>
          </thead>
          {TYPE_ORDER.map((type) => {
            const own = bots.filter((bot) => bot.type === type);
            if (!own.length) return null;
            return (
              <tbody key={type}>
                <tr className="border-t bg-muted/40 text-xs">
                  <th scope="rowgroup" className={cn(EDGE, 'py-2 text-start font-normal')}>
                    <span className="font-semibold">{tTypes(type)}</span>
                    <span className="text-muted-foreground max-sm:block">
                      <span className="max-sm:hidden"> · </span>
                      {t(`bots.${type}`)}
                    </span>
                  </th>
                  <td className="max-sm:hidden" />
                  <td className="max-sm:hidden" />
                  <td className="text-end font-semibold tabular-nums">
                    {f.number(own.reduce((sum, bot) => sum + bot.hits, 0))}
                  </td>
                  <td />
                </tr>
                {own.map((bot) => (
                  <tr key={bot.bot} className="border-t">
                    <td className={cn(EDGE, 'py-2.5')}>
                      <bdi className="font-mono text-xs">{botName(bot.bot)}</bdi>
                    </td>
                    <td className="text-muted-foreground max-sm:hidden">
                      {AI_BOT_COMPANIES[bot.bot]}
                    </td>
                    <td className="text-end tabular-nums max-sm:hidden">{f.number(bot.pages)}</td>
                    <td className="text-end font-semibold tabular-nums">{f.number(bot.hits)}</td>
                    <td
                      className={cn(
                        EDGE,
                        'text-end tabular-nums',
                        bot.errors
                          ? 'font-medium text-red-600 dark:text-red-400'
                          : 'text-muted-foreground',
                      )}
                    >
                      {f.number(bot.errors)}
                    </td>
                  </tr>
                ))}
              </tbody>
            );
          })}
        </table>
      </div>
      <p className="text-xs text-muted-foreground">{t('bots.note')}</p>
    </section>
  );
}

function PagesTable({ pages }: { pages: BotLogReport['pages'] }) {
  const t = useTranslations('botLogTool');
  const f = numberFormat(useLocale());
  return (
    <section className="min-w-0 space-y-3 md:col-span-2">
      <h2 className="text-lg font-semibold tracking-tight">{t('pages.title')}</h2>
      <div className={cn(TOOL_CARD, 'overflow-hidden')}>
        <table className="w-full table-fixed text-sm">
          <thead>
            <tr>
              <th scope="col" className={cn(HEAD, EDGE, 'text-start')}>
                {t('columns.page')}
              </th>
              {TYPE_ORDER.map((type) => (
                <th key={type} scope="col" className={cn(HEAD, 'w-20 ps-1 text-end max-sm:hidden')}>
                  {t(`pages.${type}`)}
                </th>
              ))}
              <th scope="col" className={cn(HEAD, 'w-28 ps-1 pe-4 text-end sm:pe-6')}>
                {t('columns.hits')}
              </th>
            </tr>
          </thead>
          <tbody>
            {pages.slice(0, SHOWN_PAGES).map((row) => (
              <tr key={row.page} className="border-t">
                <td className={cn(EDGE, 'py-2.5')}>
                  <PageName page={row.page} />
                </td>
                {TYPE_ORDER.map((type) => (
                  <td
                    key={type}
                    className="text-end text-muted-foreground tabular-nums max-sm:hidden"
                  >
                    {f.number(row.byType[type])}
                  </td>
                ))}
                <td className="pe-4 text-end font-semibold tabular-nums sm:pe-6">
                  {f.number(row.hits)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {pages.length > SHOWN_PAGES && (
          <p className={cn(EDGE, 'border-t py-2 text-xs text-muted-foreground')}>
            {t('pages.more', { shown: f.number(SHOWN_PAGES), count: f.number(pages.length) })}
          </p>
        )}
      </div>
    </section>
  );
}

const BARS: Record<Answer, string> = {
  opened: 'bg-emerald-500',
  redirected: 'bg-gold',
  blocked: 'bg-red-500',
  missing: 'bg-red-500',
  server: 'bg-red-500',
  other: 'bg-red-500',
  none: 'bg-muted-foreground',
};

/** What the site answered, by the status codes in the log. */
function Answers({ answers, total }: { answers: BotLogReport['answers']; total: number }) {
  const t = useTranslations('botLogTool.answers');
  const tKinds = useTranslations('traffic.botReport.stuck.kinds');
  const f = numberFormat(useLocale());
  const label = (answer: Answer) =>
    answer === 'blocked' || answer === 'missing' || answer === 'server'
      ? tKinds(answer)
      : t(answer);
  return (
    <section className="min-w-0 space-y-3">
      <h2 className="text-lg font-semibold tracking-tight">{t('title')}</h2>
      <ul className={cn(TOOL_CARD, 'space-y-3.5 p-4 text-sm sm:px-6')}>
        {answers.map(({ answer, hits, codes }) => (
          <li key={answer} className="space-y-1.5">
            <div className="flex items-baseline justify-between gap-2">
              <span className="min-w-0">
                {label(answer)}{' '}
                <bdi className="text-xs text-muted-foreground">{codes.join(', ')}</bdi>
              </span>
              <span className="font-semibold tabular-nums">{f.number(hits)}</span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
              <div
                className={cn('h-full min-w-1 rounded-full', BARS[answer])}
                style={{ width: `${(hits / total) * 100}%` }}
              />
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Why a log may name no AI bot, and the ones looked for. */
function NoBots({ short }: { short: boolean }) {
  const t = useTranslations('botLogTool.none');
  const locale = useLocale();
  const reasons = [
    ...(short ? [{ key: 'short', Icon: CalendarDays } as const] : []),
    { key: 'stopped', Icon: Shield } as const,
    { key: 'robots', Icon: FileX } as const,
  ];
  return (
    <>
      <div className={cn(TOOL_CARD, 'overflow-hidden')}>
        <h3 className="bg-muted/40 px-4 py-2 text-xs font-semibold text-muted-foreground sm:px-6">
          {t('title')}
        </h3>
        <ul className="divide-y">
          {reasons.map(({ key, Icon }) => (
            <li key={key} className="flex items-start gap-3 px-4 py-3 sm:px-6">
              <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
              <div className="min-w-0">
                <p className="text-sm font-medium">{t(`${key}.title`)}</p>
                <p className="text-xs text-muted-foreground">
                  {t.rich(`${key}.text`, {
                    link: (words) => (
                      <a
                        href={publicToolPath('robots-txt-builder', locale as UiLocale)}
                        className="underline underline-offset-4 hover:text-foreground"
                      >
                        {words}
                      </a>
                    ),
                  })}
                </p>
              </div>
            </li>
          ))}
        </ul>
      </div>
      <p className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
        {t('looked')}
        {Object.values(AI_BOT_NAMES).map((bot) => (
          <Code key={bot}>{bot}</Code>
        ))}
      </p>
    </>
  );
}
