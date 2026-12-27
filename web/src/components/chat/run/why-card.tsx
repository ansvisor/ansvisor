'use client';

import { useRef, useState, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import type { WhyAnswer } from '@/lib/chat/why/answer';
import { whyLead, type ChatWhy, type ChatWhyCause } from '@/lib/chat/why/view';
import { intlLocaleOf } from '@/lib/format';
import { platformName } from '@/lib/signals/names';
import { Link } from '@/i18n/navigation';
import type { MovedPrompt } from '@/lib/chat/why/moved';
import { cn } from '@/lib/utils';

/**
 * A Why did it move card, which its answer opens with (CHAT-22 §1 item 4):
 * the metric now and before; one sentence on what is most of the change;
 * when the prompts or engines changed, the value on the same ones; "What
 * explains the …", each cause with its share of the change and, opened, its
 * prompts (cited before, cited now, the day); who answers name most; a few
 * answers, each a click away in the evidence drawer; then, folded, how it
 * was measured. Only what the
 * run kept: no ids, and the words are the app's. Engine weather and the
 * cards to attach or follow up aren't in Wave 2.
 */

/** A day as kept (YYYY-MM-DD); anything else, from a row an older version kept, isn't one. */
const isDay = (iso: string | null | undefined): iso is string =>
  typeof iso === 'string' && /^\d{4}-\d{2}-\d{2}/.test(iso) && !Number.isNaN(Date.parse(iso));
/** A day in the interface language: "Nov 3". */
const day = (iso: string, locale: string) =>
  isDay(iso)
    ? new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString(intlLocaleOf(locale), {
        month: 'short',
        day: 'numeric',
        timeZone: 'UTC',
      })
    : '';
const span = (period: { from: string; to: string }, locale: string) =>
  !isDay(period.from) || !isDay(period.to)
    ? '—'
    : period.from === period.to
      ? day(period.from, locale)
      : `${day(period.from, locale)} – ${day(period.to, locale)}`;
const one = (value: number) => (Math.round(Math.abs(value) * 10) / 10).toString();
/** A change with its sign, none at zero ("0", never "+0" or "−0"). */
const signed = (value: number) => {
  const size = one(value);
  return size === '0' ? size : `${value < 0 ? '−' : '+'}${size}`;
};

/**
 * A cause's row (mockup `.czh`): its share, its words, how sure, the caret.
 * On a narrow card (the side panel) the confidence goes, as the mockup's.
 */
const ROW = 'grid-cols-[56px_minmax(0,1fr)_18px] @xl:grid-cols-[72px_minmax(0,1fr)_132px_18px]';

/** High, Medium and Low confidence (mockup `.conf.hi/.md/.lo`). */
const CONFIDENCE: Record<ChatWhyCause['confidence'], string> = {
  high: 'bg-green-50 text-green-700 dark:bg-green-950/40 dark:text-green-400',
  medium: 'bg-muted text-muted-foreground',
  low: 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-400',
};

/** A page's path for a cause's title ("/blog/what-is-aeo"), or the page when it has none. */
const pathOf = (page: string | undefined) => {
  if (!page) return '';
  const slash = page.indexOf('/');
  const path = slash >= 0 ? page.slice(slash) : '';
  return path && path !== '/' ? path : page;
};

export function WhyCard({ runId, why }: { runId: string; why: ChatWhy }) {
  const t = useTranslations('chatWhy');
  const locale = useLocale();
  const [open, setOpen] = useState<number | null>(null);
  const [drawer, setDrawer] = useState<{ prompt: string } | null>(null);
  const [answer, setAnswer] = useState<WhyAnswer | 'loading' | 'failed' | null>(null);
  // The answer asked for last: an earlier one that comes back later is dropped.
  const asking = useRef<AbortController | null>(null);

  const metric = t(`metrics.${why.metric}`);
  const label =
    why.engines.length === 1
      ? t('metricOn', { engine: platformName(why.engines[0]), metric })
      : t('metricAll', { metric });
  // A score change is a plain number (#3815): only positions carry a unit.
  const unit = why.unit === 'pts' ? '' : t(`units.${why.unit}`);
  const withUnit = (n: string) => (unit ? `${n} ${unit}` : n);
  const declined = why.direction === 'declined';
  const delta = why.delta === null ? null : withUnit(signed(why.delta));
  // For the average position a lower number is better.
  const lowerIsBetter = why.metric === 'avg_position';
  // A move within the normal swing is neither good nor bad news.
  const toneOf = (before: number, now: number) =>
    Math.abs(now - before) <= 2 * (why.se ?? 0) || now === before
      ? 'flat'
      : now < before !== lowerIsBetter
        ? 'worse'
        : 'better';
  // Rates read against the larger of the four: a small one's fall still shows.
  const barMax = Math.max(
    why.valueA ?? 0,
    why.valueB ?? 0,
    why.same?.a ?? 0,
    why.same?.b ?? 0,
    lowerIsBetter ? 1 : 10,
  );

  async function openAnswer(cause: number | 'answers', row: number, prompt: string) {
    asking.current?.abort();
    const ask = new AbortController();
    asking.current = ask;
    setDrawer({ prompt });
    setAnswer('loading');
    try {
      const res = await fetch(`/api/chat/runs/${runId}/why/${why.n}/${cause}/${row}`, {
        signal: ask.signal,
      });
      const body = res.ok ? ((await res.json()) as { answer?: WhyAnswer }) : null;
      if (!ask.signal.aborted) setAnswer(body?.answer ?? 'failed');
    } catch {
      if (!ask.signal.aborted) setAnswer('failed');
    }
  }

  function closeDrawer() {
    asking.current?.abort();
    setDrawer(null);
  }

  const lead = whyLead(why);
  // An event from before these parts had none of them.
  const same = why.same ?? null;
  const prompts = why.prompts ?? { added: 0, removed: 0 };
  const answers = why.answers ?? [];
  const platforms = (why.moved?.platforms ?? []).filter((p) => p.before !== null || p.now !== null);
  const score = why.metric === 'visibility_score';

  return (
    <section
      aria-label={t('aria')}
      data-action="why.card"
      className="@container rounded-xl border bg-card p-4 text-[13px] leading-normal"
    >
      <div className="flex flex-wrap justify-between gap-x-3 text-xs text-muted-foreground">
        <span>{label}</span>
        {isDay(why.periodB.from) && isDay(why.periodA.from) && (
          <span>
            {t('versus', { now: span(why.periodB, locale), before: span(why.periodA, locale) })}
          </span>
        )}
      </div>
      <div className="mt-0.5 flex flex-wrap items-baseline gap-x-2 tabular-nums">
        <b className="text-[26px] leading-tight font-semibold tracking-tight">
          {why.valueB ?? '—'}
        </b>
        {score && why.valueB !== null && <span className="text-muted-foreground">/100</span>}
        <span className="text-muted-foreground">{t('was', { value: why.valueA ?? '—' })}</span>
        {delta && why.direction !== 'flat' && (
          <span
            className={cn(
              'font-medium',
              declined ? 'text-red-600 dark:text-red-400' : 'text-green-700 dark:text-green-400',
            )}
          >
            {declined ? '▼' : '▲'} {withUnit(one(why.delta!))}
          </span>
        )}
      </div>

      <p className="mt-2 text-[15px] leading-snug font-semibold">{t(`lead.${lead}`)}</p>
      {lead === 'swing' && why.se !== null && (
        <p className="mt-0.5 text-muted-foreground">
          {t('withinSwing', { band: withUnit(one(2 * why.se)) })}
        </p>
      )}
      {lead === 'early' && isDay(why.compareFrom) && (
        <p className="mt-0.5 text-muted-foreground">
          {t('compareFrom', { day: day(why.compareFrom, locale) })}
        </p>
      )}
      {(prompts.added > 0 || prompts.removed > 0) && (
        <p className="mt-0.5 text-muted-foreground">{t('promptsChanged', prompts)}</p>
      )}
      {why.partial && <p className="mt-0.5 text-muted-foreground">{t('partial')}</p>}

      {same && why.valueA !== null && why.valueB !== null && (
        <Part title={t('beforeNow')}>
          <Meter
            label={t('allPrompts')}
            value={why.valueB}
            max={barMax}
            text={`${why.valueA} → ${why.valueB}`}
            tone={toneOf(why.valueA, why.valueB)}
          />
          <Meter
            label={t('samePrompts')}
            value={same.b}
            max={barMax}
            text={`${same.a} → ${same.b}`}
            tone={toneOf(same.a, same.b)}
          />
        </Part>
      )}

      {/* One platform is the headline itself. */}
      {platforms.length > 1 && (
        <Part title={t('byPlatform')}>
          {platforms.slice(0, MOVED_PLATFORMS).map((platform) => (
            <Meter
              key={platform.slug}
              label={platformName(platform.slug)}
              href={answersHref(platform.slug)}
              value={platform.now ?? 0}
              max={Math.max(
                lowerIsBetter ? 1 : 10,
                ...platforms.flatMap((p) => [p.before ?? 0, p.now ?? 0]),
              )}
              text={`${platform.before ?? '—'} → ${platform.now ?? '—'}`}
              tone={
                platform.before === null || platform.now === null
                  ? 'flat'
                  : toneOf(platform.before, platform.now)
              }
            />
          ))}
        </Part>
      )}

      {why.moved && (
        <>
          <MovedPrompts
            title={t(why.moved.by === 'cited' ? 'lostCited' : 'lostNamed', {
              count: why.moved.lost.total,
            })}
            prompts={why.moved.lost.prompts}
            lost
          />
          <MovedPrompts
            title={t(why.moved.by === 'cited' ? 'wonCited' : 'wonNamed', {
              count: why.moved.gained.total,
            })}
            prompts={why.moved.gained.prompts}
          />
        </>
      )}

      {delta && (why.causes.length > 0 || why.remainder.points !== 0) && (
        <Part title={t('explains', { delta })}>
          <div className="divide-y rounded-lg border">
            {why.causes.map((cause, i) => (
              <CauseRow
                key={`${cause.kind}-${i}`}
                id={`why-${why.n}-${i}`}
                cause={cause}
                unit={unit}
                open={open === i}
                onToggle={() => setOpen(open === i ? null : i)}
                onAnswer={(row, prompt) => void openAnswer(i, row, prompt)}
              />
            ))}
            {why.remainder.points !== 0 && (
              <div className={cn('grid items-center gap-3 px-3 py-2', ROW)}>
                <Share share={why.remainder.share} points={why.remainder.points} />
                <span className="min-w-0">{t(`kinds.${why.remainder.kind}`)}</span>
              </div>
            )}
          </div>
        </Part>
      )}

      {why.named && why.named.rivals.length > 0 && (
        <Part title={t('namedMost', { days: span(why.named, locale) })}>
          {why.named.rivals.map((rival) => (
            <Meter
              key={rival.name}
              label={rival.name}
              value={rival.rate}
              text={sharesText(rival.before, rival.rate)}
            />
          ))}
          <Meter
            label={t('you')}
            value={why.named.you}
            text={sharesText(why.named.before?.you, why.named.you)}
            strong
          />
        </Part>
      )}

      {answers.length > 0 && (
        <Part title={t('answersToOpen')}>
          <ul className="divide-y">
            {answers.map((item, i) => (
              <li key={i}>
                <button
                  type="button"
                  data-action="why.openEvidence"
                  onClick={() => void openAnswer('answers', i, item.prompt)}
                  className="flex w-full items-center justify-between gap-3 rounded-md py-2 text-start hover:bg-muted/50"
                >
                  <span className="min-w-0 break-words">{item.prompt}</span>
                  <span
                    className={cn(
                      'shrink-0 rounded-full px-2 py-0.5 text-[11px] whitespace-nowrap',
                      item.position === null
                        ? 'bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-400'
                        : item.position === 1
                          ? CONFIDENCE.high
                          : CONFIDENCE.low,
                    )}
                  >
                    {item.position === null ? t('notNamed') : t('place', { place: item.position })}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </Part>
      )}

      <details className="group mt-3 border-t pt-2.5 text-xs text-muted-foreground">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-2 hover:text-foreground [&::-webkit-details-marker]:hidden">
          {t('measured')}
          <ChevronDown
            className="size-3.5 transition-transform group-open:rotate-180"
            aria-hidden
          />
        </summary>
        <p className="mt-2">
          {t('totalSub', {
            runs: why.runs.a + why.runs.b,
            cells: why.runs.cells,
            kind: why.metric === 'visibility' ? 'prompts' : 'pairs',
          })}
        </p>
        <dl className="mt-1.5 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
          <dt>{span(why.periodA, locale)}</dt>
          <dd>{t('periodValue', { value: why.valueA ?? '—', runs: why.runs.a })}</dd>
          <dt>{span(why.periodB, locale)}</dt>
          <dd>{t('periodValue', { value: why.valueB ?? '—', runs: why.runs.b })}</dd>
          <dt>{t('band')}</dt>
          <dd>{why.se === null ? t('notEnoughData') : `±${withUnit(one(2 * why.se))}`}</dd>
          <dt>{t('sample')}</dt>
          <dd>{t('sampleValue', { stable: why.stableCells, excluded: why.excludedCells })}</dd>
        </dl>
        <p className="mt-1.5">{t('detection')}</p>
      </details>

      <Sheet open={drawer !== null} onOpenChange={(next) => !next && closeDrawer()}>
        <SheetContent side="end" className="w-full sm:max-w-[420px]">
          {drawer && (
            <>
              <SheetHeader>
                <SheetTitle className="truncate">{drawer.prompt}</SheetTitle>
                <SheetDescription>{t('answerSub')}</SheetDescription>
              </SheetHeader>
              <div className="px-4">
                {answer === 'loading' && (
                  <p className="text-[12.5px] text-muted-foreground">{t('loading')}</p>
                )}
                {answer === 'failed' && (
                  <p className="text-[12.5px] text-muted-foreground">{t('answerFailed')}</p>
                )}
                {answer && typeof answer === 'object' && (
                  <div className="mb-2 rounded-xl border px-[11px] py-[9px] text-[12.5px] leading-normal">
                    <div className="mb-1 flex items-center gap-2 text-[11.5px] text-muted-foreground">
                      <b className="font-medium text-foreground">{platformName(answer.engine)}</b>
                      <span>{day(answer.date, locale)}</span>
                    </div>
                    {answer.passage.map((part, i) =>
                      part.mark ? (
                        <mark
                          key={i}
                          className="rounded-sm bg-amber-100 px-0.5 text-amber-900 dark:bg-amber-500/25 dark:text-amber-200"
                        >
                          {part.text}
                        </mark>
                      ) : (
                        <span key={i}>{part.text}</span>
                      ),
                    )}
                    {answer.citations.map((citation, i) => (
                      <span
                        key={`${i}-${citation.url}`}
                        title={citation.url}
                        className={cn(
                          'mt-1 block truncate font-mono text-[11.5px]',
                          citation.own ? 'text-foreground' : 'text-muted-foreground',
                        )}
                      >
                        ↗ {citation.url}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </SheetContent>
      </Sheet>
    </section>
  );
}

/** Platforms shown, the most moved first. */
const MOVED_PLATFORMS = 5;

const answersHref = (platform: string) =>
  `/dashboard/prompts?platform=${encodeURIComponent(platform)}`;

/** "20% → 34%", or the later share alone when the earlier one wasn't read. */
const sharesText = (before: number | undefined, now: number) =>
  before === undefined ? `${now}%` : `${before}% → ${now}%`;

/** The prompts whose answers stopped (or started) naming the brand; nothing without any. */
function MovedPrompts({
  title,
  prompts,
  lost = false,
}: {
  title: string;
  prompts: MovedPrompt[];
  lost?: boolean;
}) {
  const t = useTranslations('chatWhy');
  if (prompts.length === 0) return null;
  return (
    <Part title={title}>
      <ul className="divide-y">
        {prompts.map((row) => (
          <li key={`${row.prompt}-${row.slug}`} className="py-1.5 break-words">
            <span className="block">{row.prompt}</span>
            <span className="block text-xs text-muted-foreground">
              <Link
                href={answersHref(row.slug)}
                className="underline underline-offset-2 hover:text-foreground"
              >
                {platformName(row.slug)}
              </Link>
              {` · ${row.hits_before}/${row.answers_before} → ${row.hits_now}/${row.answers_now}`}
              {row.rival && ` · ${t(lost ? 'rivalGained' : 'rivalFell', { rival: row.rival })}`}
            </span>
          </li>
        ))}
      </ul>
    </Part>
  );
}

/** A titled part of the card. */
function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="mt-3.5 border-t pt-3">
      <h4 className="mb-2 text-xs font-normal text-muted-foreground">{title}</h4>
      {children}
    </div>
  );
}

const TONES = {
  worse: 'bg-red-600 dark:bg-red-400',
  better: 'bg-green-600 dark:bg-green-400',
  flat: 'bg-muted-foreground',
} as const;

/** A named value with its bar. */
function Meter({
  label,
  value,
  max = 100,
  text,
  tone = 'flat',
  strong = false,
  href,
}: {
  label: string;
  /** Where its answers are. */
  href?: string;
  value: number;
  max?: number;
  text: string;
  tone?: keyof typeof TONES;
  strong?: boolean;
}) {
  return (
    <div className="mb-1.5 grid grid-cols-[minmax(0,7rem)_minmax(0,1fr)_auto] items-center gap-2.5 last:mb-0">
      <span className={cn('truncate', strong && 'font-semibold')} title={label}>
        {href ? (
          <Link href={href} className="underline-offset-2 hover:underline">
            {label}
          </Link>
        ) : (
          label
        )}
      </span>
      <i aria-hidden="true" className="block h-2 overflow-hidden rounded-full bg-muted">
        <i
          className={cn('block h-full rounded-full', strong ? 'bg-foreground' : TONES[tone])}
          style={{ width: `${Math.min(100, Math.max(0, (100 * value) / max))}%` }}
        />
      </i>
      <span className="font-medium whitespace-nowrap tabular-nums">{text}</span>
    </div>
  );
}

/** A cause's share of the change, with its bar; an offset or a part without a share as its points. */
function Share({ share, points }: { share: number | null; points: number }) {
  return (
    <span>
      <b className="block text-sm tabular-nums">{share === null ? signed(points) : `${share}%`}</b>
      <i className="relative mt-1 block h-1.5 overflow-hidden rounded-full bg-muted">
        <i
          className="absolute inset-y-0 start-0 rounded-full bg-foreground"
          style={{ width: `${share ?? 0}%` }}
        />
      </i>
    </span>
  );
}

function CauseRow({
  id,
  cause,
  unit,
  open,
  onToggle,
  onAnswer,
}: {
  id: string;
  cause: ChatWhyCause;
  unit: string;
  open: boolean;
  onToggle: () => void;
  onAnswer: (row: number, prompt: string) => void;
}) {
  const t = useTranslations('chatWhy');
  const locale = useLocale();
  const page = pathOf(cause.urls[0]);
  const kind = t(`kinds.${cause.kind}`, { page });
  // Who entered or left, by name.
  const title = cause.rivals?.length ? `${kind} · ${cause.rivals.join(', ')}` : kind;
  const confidence = t(`confidence.${cause.confidence}`);
  const now = cause.rows.find((row) => row.now)?.now;
  const citing = cause.rows.filter((row) => row.now === now).length;
  const sub = [
    t('about', { points: unit ? `${one(cause.points)} ${unit}` : one(cause.points) }),
    cause.offset ? t('offset') : null,
    now && (cause.kind === 'lost_citation_to_competitor' || cause.kind === 'lost_citation')
      ? t('nowCite', { count: citing, page: now })
      : null,
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <div>
      <button
        type="button"
        data-action="why.toggleCause"
        aria-expanded={open}
        aria-controls={id}
        onClick={onToggle}
        className={cn('grid w-full items-center gap-3 px-3 py-2 text-start hover:bg-muted/40', ROW)}
      >
        <Share share={cause.share} points={cause.points} />
        <span className="min-w-0">
          <b className="block font-medium break-words" title={title}>
            {title}
          </b>
          <em className="block text-xs break-words text-muted-foreground not-italic" title={sub}>
            {sub}
          </em>
          {/* A narrow card (the side panel) says how sure under the words. */}
          <span
            className={cn(
              'mt-1 inline-block rounded-full px-2 py-0.5 text-[11px] whitespace-nowrap @xl:hidden',
              CONFIDENCE[cause.confidence],
            )}
          >
            {confidence}
          </span>
        </span>
        <span
          className={cn(
            'hidden rounded-full px-2 py-0.5 text-center text-[11px] whitespace-nowrap @xl:block',
            CONFIDENCE[cause.confidence],
          )}
        >
          {confidence}
        </span>
        <ChevronDown
          aria-hidden
          className={cn(
            'size-3.5 text-muted-foreground transition-transform',
            open && 'rotate-180',
          )}
        />
      </button>
      <div id={id} hidden={!open} className="px-3 pb-3">
        {cause.rows.length > 0 ? (
          <div
            role="table"
            aria-label={title}
            className="overflow-hidden rounded-xl border text-[12.5px]"
          >
            <div
              role="row"
              className="hidden grid-cols-[minmax(0,1.35fr)_minmax(0,1.35fr)_minmax(0,1.25fr)_52px_74px] items-center gap-2.5 bg-muted/50 @xl:grid px-2.5 py-[7px] text-[11px] tracking-[.3px] text-muted-foreground uppercase"
            >
              <span role="columnheader">{t('prompt')}</span>
              <span role="columnheader">{t('citedBefore')}</span>
              <span role="columnheader">{t('citedNow')}</span>
              <span role="columnheader">{t('date')}</span>
              <span role="columnheader">
                <span className="sr-only">{t('answer')}</span>
              </span>
            </div>
            {cause.rows.map((row, i) => (
              <div
                key={i}
                role="row"
                className="grid gap-x-2.5 gap-y-1 border-t first:border-t-0 @xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1.35fr)_minmax(0,1.25fr)_52px_74px] @xl:items-center @xl:first:border-t px-2.5 py-[7px]"
              >
                <span
                  role="cell"
                  className="font-medium @xl:truncate @xl:font-normal"
                  title={row.prompt}
                >
                  {row.prompt}
                </span>
                <span role="cell" className="truncate" title={row.before ?? undefined}>
                  <span className="text-xs text-muted-foreground @xl:hidden">
                    {t('citedBefore')}:{' '}
                  </span>
                  <code className="text-[11.5px] text-muted-foreground">
                    {row.before ?? t('notCited')}
                  </code>
                </span>
                <span role="cell" className="truncate" title={row.now ?? undefined}>
                  <span className="text-xs text-muted-foreground @xl:hidden">
                    {t('citedNow')}:{' '}
                  </span>
                  <code className="text-[11.5px] text-muted-foreground">
                    {row.now ?? t('notCited')}
                  </code>
                </span>
                <span role="cell" className="truncate">
                  {row.date ? day(row.date, locale) : ''}
                </span>
                <span role="cell">
                  {row.answer && (
                    <button
                      type="button"
                      data-action="why.openEvidence"
                      aria-label={t('openAnswer', { prompt: row.prompt })}
                      onClick={() => onAnswer(i, row.prompt)}
                      className="rounded-full border px-2.5 py-0.5 text-xs hover:border-foreground"
                    >
                      {t('answer')}
                    </button>
                  )}
                </span>
              </div>
            ))}
          </div>
        ) : (
          <div className="text-[12.5px] text-muted-foreground">{t('noRows')}</div>
        )}
      </div>
    </div>
  );
}
