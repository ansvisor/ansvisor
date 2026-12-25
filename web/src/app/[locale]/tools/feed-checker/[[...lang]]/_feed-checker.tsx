'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  Download,
  FileUp,
  X,
} from 'lucide-react';
import { TOOL_CARD } from '@/components/public-tools/tool-page';
import { Button } from '@/components/ui/button';
import { csvLine } from '@/lib/csv';
import {
  EXAMPLES,
  MAX_LISTED,
  type FeedReport,
  type Problem,
  type ProblemItem,
} from '@/lib/feed-checker/check';
import { checkFeedFile, type FeedProgress } from '@/lib/feed-checker/read-file';
import { FeedFileError, type FeedFileProblem } from '@/lib/feed-checker/records';
import { SAMPLE_FEED, SAMPLE_NAME } from '@/lib/feed-checker/sample';
import { numberFormat } from '@/lib/number-format';
import { cn } from '@/lib/utils';

type State =
  | { at: 'start'; error?: { name: string; problem: FeedFileProblem } }
  | { at: 'reading'; name: string; progress: FeedProgress }
  | { at: 'result'; name: string; report: FeedReport };

const SCOPES = ['file', 'products', 'check'] as const;
const Code = ({ children }: { children: ReactNode }) => (
  <bdi className="rounded bg-muted px-1 py-0.5 font-mono text-[0.92em] break-words">{children}</bdi>
);
const code = (words: ReactNode) => <Code>{words}</Code>;

/** The words for a problem, on the page and in the file to download. */
function useProblemWords() {
  const t = useTranslations('feedChecker');
  const locale = useLocale();
  const country = new Intl.DisplayNames(locale, { type: 'region' });
  return {
    title: (problem: Problem) =>
      problem.kind === 'missing' || problem.kind === 'address'
        ? t.rich(`problems.${problem.kind}.title`, { field: problem.field!, code })
        : problem.kind === 'rename'
          ? t('problems.rename.title', { count: problem.names!.length })
          : t(`problems.${problem.kind}.title`),
    plainTitle: (problem: Problem) =>
      problem.kind === 'missing' || problem.kind === 'address'
        ? t.markup(`problems.${problem.kind}.title`, { field: problem.field!, code: (w) => w })
        : problem.kind === 'rename'
          ? t('problems.rename.title', { count: problem.names!.length })
          : t(`problems.${problem.kind}.title`),
    fix: (problem: Problem) =>
      problem.kind === 'missing'
        ? t.rich(`fields.${problem.field!}`, { code })
        : t.rich(`problems.${problem.kind}.fix`, { code }),
    found: ({ found, countries }: ProblemItem) =>
      countries
        ? `${countries.map((c) => country.of(c) ?? c).join(', ')} · ${found}`
        : found || t('notGiven'),
  };
}

/**
 * The checker itself: a file dropped in or chosen, read in the browser a
 * piece at a time, and what OpenAI's schema would find wrong with it, the
 * whole file's problems first. Nothing is sent or kept.
 */
export function FeedChecker() {
  const t = useTranslations('feedChecker');
  const [state, setState] = useState<State>({ at: 'start' });
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const running = useRef<AbortController | null>(null);
  useEffect(() => () => running.current?.abort(), []);

  const restart = () => {
    running.current?.abort();
    setState({ at: 'start' });
  };
  const read = async (file: Blob, name: string) => {
    running.current?.abort();
    const run = new AbortController();
    running.current = run;
    setState({ at: 'reading', name, progress: { products: 0, read: 0 } });
    try {
      const report = await checkFeedFile(file, name, {
        signal: run.signal,
        onProgress: (progress) => {
          if (!run.signal.aborted) setState({ at: 'reading', name, progress });
        },
      });
      if (report && !run.signal.aborted) setState({ at: 'result', name, report });
    } catch (err) {
      if (run.signal.aborted) return;
      const problem = err instanceof FeedFileError ? err.problem : 'unreadable';
      setState({ at: 'start', error: { name, problem } });
    }
  };

  if (state.at === 'result') {
    return <Result name={state.name} report={state.report} onRestart={restart} />;
  }
  if (state.at === 'reading') {
    const { products, read: part } = state.progress;
    return (
      <div className={cn(TOOL_CARD, 'space-y-3 px-6 py-8')}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="min-w-0 font-medium break-words" role="status">
            {t.rich('reading.title', { name: state.name, file: (w) => <bdi>{w}</bdi> })}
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
          {t('read', { count: products })}
        </p>
      </div>
    );
  }
  return (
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
              {t.rich(`errors.${state.error.problem}.title`, {
                name: state.error.name,
                file: (w) => <bdi>{w}</bdi>,
              })}
            </p>
            <p>{t(`errors.${state.error.problem}.fix`)}</p>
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
          const file = e.dataTransfer.files[0];
          if (file) void read(file, file.name);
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
              onClick={() => void read(new Blob([SAMPLE_FEED]), SAMPLE_NAME)}
            >
              {t('drop.sample')}
            </Button>
          </div>
          <input
            ref={input}
            type="file"
            hidden
            aria-label={t('drop.choose')}
            accept=".csv,.tsv,.txt,.xml,.jsonl,.ndjson,.json"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) void read(file, file.name);
            }}
          />
        </div>
      </div>
    </div>
  );
}

function Result({
  name,
  report,
  onRestart,
}: {
  name: string;
  report: FeedReport;
  onRestart: () => void;
}) {
  const t = useTranslations('feedChecker');
  const tCountries = useTranslations('shopping.feedCountries');
  const locale = useLocale();
  const f = numberFormat(locale);
  const words = useProblemWords();
  const { problems, format, products, wrong, toCheck } = report;
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);

  const [first] = problems;
  const wholeFile = problems.filter((p) => p.scope === 'file').length;
  const row = (item: ProblemItem) =>
    t(`row.${format === 'tsv' ? 'csv' : format}`, { row: f.number(item.row) });
  const lead = !first
    ? t('first.ok')
    : first.scope === 'file' &&
        (first.kind === 'missing' || first.kind === 'rename' || first.kind === 'format')
      ? t.rich(`first.${first.kind}`, { field: first.field ?? '', code })
      : t(first.scope === 'check' ? 'first.check' : 'first.products');

  const download = () => {
    const lines = [
      (['row', 'id', 'title', 'problem', 'found', 'right'] as const).map((key) => t(`list.${key}`)),
      ...problems.flatMap((problem) => {
        const title = words.plainTitle(problem);
        if (problem.names) {
          return problem.names.map(({ from, to }) => [t('scope.file'), '', '', title, from, to]);
        }
        if (problem.scope === 'file') return [[t('scope.file'), '', '', title, '', '']];
        return problem.items.map((item) => [
          item.row,
          item.id,
          item.title,
          title,
          words.found(item),
          item.meant ?? '',
        ]);
      }),
    ];
    // The mark makes Excel read the letters right.
    const blob = new Blob([`\uFEFF${lines.map(csvLine).join('\r\n')}`], {
      type: 'text/csv;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'feed-check.csv';
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2
            ref={heading}
            tabIndex={-1}
            className="text-xl font-semibold tracking-tight outline-none"
          >
            {lead}
          </h2>
          <p className="text-sm break-words text-muted-foreground">
            <bdi>{name}</bdi> · {t('read', { count: products })}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={onRestart}>
            {t('another')}
          </Button>
          {first && (
            <Button onClick={download}>
              <Download aria-hidden />
              {t('download')}
            </Button>
          )}
        </div>
      </div>
      {first ? (
        <>
          <div className="grid gap-2 sm:grid-cols-3 sm:gap-3">
            <Count tone="red" value={wholeFile} label={t('counts.file', { count: wholeFile })} />
            <Count tone="red" value={wrong} label={t('counts.products', { count: wrong })} />
            <Count tone="amber" value={toCheck} label={t('counts.check', { count: toCheck })} />
          </div>
          <div className={cn(TOOL_CARD, 'overflow-hidden')}>
            {SCOPES.map((scope) => {
              const own = problems.filter((p) => p.scope === scope);
              if (!own.length) return null;
              return (
                <section key={scope} className="border-b last:border-b-0">
                  <h3 className="bg-muted/40 px-4 py-2 text-xs font-semibold text-muted-foreground sm:px-6">
                    {t(`scope.${scope}`)}
                  </h3>
                  <ul className="divide-y">
                    {own.map((problem) => (
                      <ProblemRow
                        key={`${problem.kind}-${problem.field}`}
                        problem={problem}
                        title={words.title(problem)}
                        fix={words.fix(problem)}
                        row={row}
                        found={words.found}
                      />
                    ))}
                  </ul>
                </section>
              );
            })}
          </div>
          {problems.some((p) => p.scope !== 'file' && p.products > MAX_LISTED) && (
            <p className="text-xs text-muted-foreground">{t('listed', { count: MAX_LISTED })}</p>
          )}
        </>
      ) : (
        <div className={cn(TOOL_CARD, 'flex items-start gap-3 p-5 text-sm')}>
          <CheckCircle2
            className="mt-0.5 size-4 shrink-0 text-emerald-600 dark:text-emerald-400"
            aria-hidden
          />
          <p>{t('allGood')}</p>
        </div>
      )}
      <p className="text-xs text-muted-foreground">{tCountries('usOnly')}</p>
    </section>
  );
}

function Count({ tone, value, label }: { tone: 'red' | 'amber'; value: number; label: string }) {
  const f = numberFormat(useLocale());
  return (
    <div
      className={cn(
        TOOL_CARD,
        'border-t-2 px-4 py-2.5 max-sm:flex max-sm:items-baseline max-sm:gap-2 sm:py-4',
        value === 0
          ? 'border-t-emerald-500'
          : tone === 'red'
            ? 'border-t-red-500'
            : 'border-t-amber-500',
      )}
    >
      <p className="text-2xl font-bold tabular-nums">{f.number(value)}</p>
      <p className="text-xs text-muted-foreground">{label}</p>
    </div>
  );
}

function ProblemRow({
  problem,
  title,
  fix,
  row,
  found,
}: {
  problem: Problem;
  title: ReactNode;
  fix: ReactNode;
  row: (item: ProblemItem) => string;
  found: (item: ProblemItem) => string;
}) {
  const t = useTranslations('feedChecker');
  const { scope, products, names, items } = problem;
  const examples = scope === 'file' ? [] : items.slice(0, EXAMPLES);
  const Icon = scope === 'check' ? AlertTriangle : X;
  const head = (
    <>
      <Icon
        className={cn(
          'mt-0.5 size-4 shrink-0',
          scope === 'check'
            ? 'text-amber-600 dark:text-amber-500'
            : 'text-red-600 dark:text-red-400',
        )}
        aria-hidden
      />
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium">
          {title}
          {!names && <> · {t('products', { count: products })}</>}
        </span>
        <span className="block text-xs text-muted-foreground">{fix}</span>
      </span>
    </>
  );
  if (!names && !examples.length) {
    return <li className="flex items-start gap-3 px-4 py-3 sm:px-6">{head}</li>;
  }
  return (
    <li className="px-4 py-3 sm:px-6">
      <details className="group/examples" open={Boolean(names)}>
        <summary className="flex cursor-pointer list-none items-start gap-3 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
          {head}
          <span className="inline-flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
            {t('examples')}
            <ChevronDown
              className="size-3.5 transition-transform group-open/examples:rotate-180"
              aria-hidden
            />
          </span>
        </summary>
        <ul className="ms-7 mt-2 divide-y rounded-lg border px-3 py-1 text-xs">
          {names?.map(({ from, to }) => (
            <li key={from} className="flex flex-wrap items-center gap-1.5 py-1.5">
              <Code>{from}</Code>
              <ArrowRight className="size-3 text-muted-foreground rtl:rotate-180" aria-hidden />
              <Code>{to}</Code>
            </li>
          ))}
          {examples.map((item) => (
            <li
              key={item.row}
              className="flex flex-wrap items-center justify-between gap-x-4 gap-y-0.5 py-1.5"
            >
              <span className="max-w-full min-w-0 truncate font-medium" title={item.title}>
                {row(item)}
                {(item.title || item.id) && (
                  <>
                    {' · '}
                    <bdi>{item.title || item.id}</bdi>
                  </>
                )}
              </span>
              <span className="flex max-w-full min-w-0 flex-wrap items-center gap-1.5 text-muted-foreground">
                <bdi className="max-w-full truncate">{found(item)}</bdi>
                {item.meant && (
                  <>
                    <ArrowRight className="size-3 rtl:rotate-180" aria-hidden />
                    <Code>{item.meant}</Code>
                  </>
                )}
              </span>
            </li>
          ))}
          {products > examples.length && !names && (
            <li className="py-1.5 text-muted-foreground">
              {t('more', { count: products - examples.length })}
            </li>
          )}
        </ul>
      </details>
    </li>
  );
}
