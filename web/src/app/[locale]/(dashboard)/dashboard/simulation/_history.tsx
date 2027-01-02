'use client';

import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { ChevronDown } from 'lucide-react';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import { InfoTip } from '@/components/settings/info-tip';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { PageLoading } from '@/components/ui/page-loading';
import { useKeptRead } from '@/hooks/use-kept-read';
import { getSimulationHistory } from '@/lib/actions/simulation';
import {
  historyKey,
  historyShare,
  historyTables,
  historyWorkbook,
  inPlatformOrder,
  type HistoryAsk,
  type HistoryPage,
  type HistoryRow,
} from '@/lib/simulation/history';
import { basisOf, type BasisById } from '@/lib/simulation/basis';
import { cn } from '@/lib/utils';
import { BasisMark } from './_basis';
import { FileMenu, useFileWords, useSimulationFiles } from './_files';
import { PlatformRows } from './_platform-rows';
import { PromptScope, usePercent } from './_result-parts';
import { PickedBar } from './_setup-parts';

const ALL = 'all';
/** The pause before a search is asked for. */
const TYPING_MS = 300;
/** Prompts asked for at once for a file. */
const FILE_PAGE = 100;

/** Nothing searched or picked: what it opens on. */
const ALL_PROMPTS: HistoryAsk = { search: '', topic: '' };
const readFirst = (brandId: string) => getSimulationHistory(brandId, ALL_PROMPTS);

/**
 * Every prompt that was simulated, one row each: its latest result, and in
 * place, when opened, each platform's and every run's day. Admins and
 * managers can take one, or several, to the set-up to run them again.
 */
export function HistoryView({
  brandId,
  limit,
  notDone,
  onAgain,
  onRest,
}: {
  brandId: string;
  /** Prompts one simulation takes. */
  limit: number;
  /** Tracked prompts no simulation was run for; null when it isn't known. */
  notDone: number | null;
  /** Goes to the set-up's last step with these prompts, each in its country; null for whoever can't run one now. */
  onAgain: ((promptIds: string[]) => void) | null;
  /** Goes to the set-up, where the ones not simulated are picked from. */
  onRest: () => void;
}) {
  const t = useTranslations('simulation');
  const tReadOnly = useTranslations('readOnly.actions');
  const format = useFormatter();
  const percent = usePercent();
  const { guard } = useUpgradeGate();
  const files = useSimulationFiles(brandId);
  const fileWords = useFileWords();
  const list = useRef<HTMLUListElement>(null);

  const [typed, setTyped] = useState('');
  const [ask, setAsk] = useState(ALL_PROMPTS);
  const [asked, setRead] = useState<{ ask: HistoryAsk; page: HistoryPage } | null>(null);
  // What it opens on is kept for the next visit; a search is read as it is asked.
  const first = useKeptRead('simulation-history', readFirst, [brandId]);
  const [askFailed, setFailed] = useState(false);
  const [more, setMore] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [open, setOpen] = useState<string | null>(null);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());

  useEffect(() => {
    const timer = setTimeout(
      () => setAsk((was) => (was.search === typed.trim() ? was : { ...was, search: typed.trim() })),
      TYPING_MS,
    );
    return () => clearTimeout(timer);
  }, [typed]);

  useEffect(() => {
    if (ask === ALL_PROMPTS) return;
    let current = true;
    getSimulationHistory(brandId, ask).then(
      (page) => {
        if (!current) return;
        setRead({ ask, page });
        setFailed(false);
      },
      () => {
        if (current) setFailed(true);
      },
    );
    return () => {
      current = false;
    };
  }, [brandId, ask, attempt]);

  const day = useCallback(
    (at: string) =>
      format.dateTime(new Date(at), { day: 'numeric', month: 'short', year: 'numeric' }),
    [format],
  );

  const read = asked ?? (first.value ? { ask: ALL_PROMPTS, page: first.value } : null);
  const failed = askFailed || first.failed;
  const page = read?.page;
  const showMore = async () => {
    if (!read?.page.next) return;
    setMore(true);
    try {
      const next = await getSimulationHistory(brandId, read.ask, read.page.next);
      setRead((was) =>
        // Another search answered meanwhile.
        (was?.ask ?? ALL_PROMPTS) === read.ask
          ? {
              ask: read.ask,
              page: {
                ...next,
                rows: [...read.page.rows, ...next.rows],
                bases: { ...read.page.bases, ...next.bases },
              },
            }
          : was,
      );
    } catch {
      setFailed(true);
    } finally {
      setMore(false);
    }
  };

  /** Everything the search and the topic find, not only what is on screen. */
  const readAll = async () => {
    const rows: HistoryRow[] = [];
    const bases: BasisById = {};
    for (let from: number | null = 0; from !== null; ) {
      const part: HistoryPage = await getSimulationHistory(brandId, ask, from, FILE_PAGE);
      rows.push(...part.rows);
      Object.assign(bases, part.bases);
      from = part.next;
    }
    return { rows, bases };
  };
  const rest = `simulated-prompts_${new Date().toISOString().slice(0, 10)}`;

  const again = (ids: string[]) =>
    guard(() => onAgain?.(ids), { action: tReadOnly('startSimulation') })();

  const move = (event: KeyboardEvent<HTMLButtonElement>) => {
    const way = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (!way) return;
    event.preventDefault();
    const rows = [...list.current!.querySelectorAll<HTMLButtonElement>('button[data-row]')];
    const next = rows[rows.indexOf(event.currentTarget) + way];
    if (!next) return;
    next.focus();
    // The open row comes along.
    if (open !== null) setOpen(next.dataset.row!);
  };

  if (failed && !page) {
    return (
      <div
        role="alert"
        className="space-y-3 rounded-xl bg-card p-5 text-sm ring-1 ring-foreground/10"
      >
        <p>{t('results.loadFailed')}</p>
        <Button
          variant="outline"
          onClick={() => {
            setFailed(false);
            first.retry();
            setAttempt((n) => n + 1);
          }}
        >
          {t('retry')}
        </Button>
      </div>
    );
  }
  if (!page) return <PageLoading />;

  const topics = [
    { value: ALL, label: t('history.topics') },
    ...page.topics.map(({ id, name }) => ({ value: id, label: name })),
  ];
  const full = picked.size >= limit;
  const filtered = Boolean(ask.search || ask.topic);

  return (
    <section className="space-y-4 rounded-xl bg-card p-4 text-sm text-card-foreground ring-1 ring-foreground/10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-1.5 text-base font-medium">
          {t('history.title')}
          <InfoTip label={t('history.title')} text={t('history.help')} />
        </h2>
        <FileMenu
          label={t('history.download')}
          choices={[
            {
              kind: 'pdf',
              title: t('history.list'),
              hint: t(files.hasPdf ? 'history.listHint' : 'download.noPdf'),
              off: !files.hasPdf || !page.total,
              make: async () => {
                const { rows, bases } = await readAll();
                await files.savePdf(rest, async (branding) => {
                  const { tablesPdf } = await import('./_report-pdf');
                  return tablesPdf(
                    {
                      title: t('history.title'),
                      brand: files.brandName,
                      days: t('history.count', { count: rows.length }),
                      notes: [t('results.notForecast'), t('download.invented')],
                      tables: historyTables(rows, bases, { ...fileWords, day }),
                    },
                    t('download.notHere'),
                    branding,
                  );
                });
              },
            },
            {
              kind: 'xlsx',
              title: t('history.table'),
              hint: t('history.tableHint'),
              off: !page.total,
              make: async () => {
                const { rows, bases } = await readAll();
                await files.saveExcel(
                  rest,
                  historyWorkbook(
                    rows,
                    bases,
                    { ...fileWords, day },
                    { rightToLeft: files.rightToLeft },
                  ),
                  rows.length,
                );
              },
            },
          ]}
        />
      </div>
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_14rem]">
        <Input
          type="search"
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          placeholder={t('filters.search')}
          aria-label={t('filters.search')}
        />
        <Select
          items={topics}
          value={ask.topic || ALL}
          onValueChange={(next) =>
            setAsk((was) => ({ ...was, topic: !next || next === ALL ? '' : next }))
          }
        >
          <SelectTrigger className="w-full pe-3" aria-label={t('filters.topic')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {topics.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                {item.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <PickedBar
        text={
          picked.size
            ? t('prompts.picked', { count: picked.size, limit })
            : filtered || !notDone
              ? t('history.count', { count: page.total })
              : t('history.countBoth', { count: page.total, rest: notDone })
        }
      >
        {onAgain && picked.size > 0 && (
          <>
            <Button size="sm" onClick={() => again([...picked])}>
              {t('history.againPicked')}
            </Button>
            <Button variant="outline" size="sm" onClick={() => setPicked(new Set())}>
              {t('prompts.clear')}
            </Button>
          </>
        )}
        {onAgain && !picked.size && Boolean(notDone) && (
          <Button variant="outline" size="sm" onClick={onRest}>
            {t('history.rest')}
          </Button>
        )}
      </PickedBar>
      {failed && <p role="alert">{t('results.loadFailed')}</p>}
      {page.rows.length ? (
        <ul ref={list} className="divide-y">
          {page.rows.map((row) => {
            const key = historyKey(row);
            const [first] = row.results;
            const { again: unit } = row;
            const on = unit !== null && picked.has(unit);
            const isOpen = open === key;
            return (
              <li key={key} className="@container py-3">
                <div className="flex flex-wrap items-start gap-x-3 gap-y-2 @2xl:flex-nowrap">
                  {onAgain && (
                    <Checkbox
                      className="mt-1"
                      aria-label={t('history.pick', { name: first.text })}
                      checked={on}
                      disabled={!unit || (full && !on)}
                      onCheckedChange={() => {
                        const next = new Set(picked);
                        if (!next.delete(unit!)) next.add(unit!);
                        setPicked(next);
                      }}
                    />
                  )}
                  <button
                    type="button"
                    data-row={key}
                    aria-expanded={isOpen}
                    onClick={() => setOpen(isOpen ? null : key)}
                    onKeyDown={move}
                    className="flex min-w-[calc(100%-1.75rem)] flex-1 cursor-pointer flex-wrap items-start gap-x-4 gap-y-1 rounded-md text-start @2xl:min-w-0 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  >
                    <span className="min-w-0 flex-[1_1_14rem]">
                      <span className="block font-medium break-words">
                        <bdi>{first.text}</bdi>
                      </span>
                      <PromptScope
                        topic={first.topic}
                        regions={first.regions}
                        more={[t(`results.stages.${first.stage}`)]}
                      />
                      <BasisMark basis={basisOf(row, page.bases ?? {})} />
                    </span>
                    <span className="w-32">
                      <span className="block font-semibold tabular-nums">
                        {percent(historyShare(row))}
                      </span>
                      <span className="block text-[13px] text-muted-foreground">
                        {t(`results.${first.stage}.you`)}
                      </span>
                    </span>
                    <span className="w-28">
                      <span className="block">{day(row.dates[0])}</span>
                      <span className="block text-[13px] text-muted-foreground">
                        {t('history.times', { count: row.times })}
                      </span>
                    </span>
                    <ChevronDown
                      className={cn(
                        'mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform',
                        isOpen && 'rotate-180',
                      )}
                      aria-hidden
                    />
                  </button>
                  {onAgain && (
                    <Button
                      variant="outline"
                      size="sm"
                      className="ms-7 @2xl:ms-0"
                      disabled={!unit}
                      aria-label={t('history.againOne', { name: first.text })}
                      onClick={() => again([unit!])}
                    >
                      {t('history.again')}
                    </Button>
                  )}
                </div>
                {isOpen && (
                  <div className="mt-3 space-y-2">
                    <PlatformRows rows={inPlatformOrder(row.results)} />
                    <p className="text-[13px] text-muted-foreground">
                      {t('history.dates', { dates: row.dates.map(day).join(' · ') })}
                    </p>
                    {!unit && (
                      <p className="text-[13px] text-muted-foreground">
                        {t(row.promptId ? 'history.goneHere' : 'history.gone')}
                      </p>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="py-2 text-muted-foreground">
          {t(filtered ? 'prompts.none' : 'results.none')}
        </p>
      )}
      {page.next !== null && (
        <Button variant="outline" size="sm" disabled={more} onClick={() => void showMore()}>
          {t('prompts.more')}
        </Button>
      )}
    </section>
  );
}
