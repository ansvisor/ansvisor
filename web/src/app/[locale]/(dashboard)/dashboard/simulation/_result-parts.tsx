import { Fragment, type ReactNode } from 'react';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { CardImage } from '@/components/card-image';
import { InfoTip } from '@/components/settings/info-tip';
import { regionLabel } from '@/lib/region';
import type { ResultNeed, ResultRow } from '@/lib/simulation/results';
import { cn } from '@/lib/utils';

const TONES = {
  good: 'bg-green-100 text-green-900 dark:bg-green-950/60 dark:text-green-200',
  some: 'bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-200',
  bad: 'bg-red-100 text-red-900 dark:bg-red-950/60 dark:text-red-200',
  none: 'bg-muted text-muted-foreground',
};
export type ChipTone = keyof typeof TONES;

/** A word or two in the color of how things stand. */
export function Chip({ tone, children }: { tone: ChipTone; children: ReactNode }) {
  return (
    <span className={cn('shrink-0 rounded-full px-2.5 py-0.5 text-[13px]', TONES[tone])}>
      {children}
    </span>
  );
}

/** Shares are percents, 0-100. */
export function usePercent() {
  const format = useFormatter();
  return (share: number) =>
    format.number(share / 100, { style: 'percent', maximumFractionDigits: 0 });
}

/** An amount in the need's currency, with its period: "€90 a month". */
export function usePrice() {
  const t = useTranslations('simulation.results.facts');
  const format = useFormatter();
  return (need: ResultNeed, amount: number) => {
    const said = format.number(amount, {
      ...(need.currency ? { style: 'currency', currency: need.currency } : {}),
      maximumFractionDigits: 0,
    });
    return need.period === 'month' || need.period === 'year'
      ? t(`per.${need.period}`, { price: said })
      : said;
  };
}

/**
 * A brand's or a site's name on one line. A long one ends in "…" and is whole
 * in its title, so the numbers beside it stay where they are.
 */
export function Name({ children, className }: { children: string; className?: string }) {
  return (
    <bdi title={children} className={cn('block min-w-0 truncate', className)}>
      {children}
    </bdi>
  );
}

const SHORT = 32;
/** The same for a name inside a sentence with a number. */
export function shortName(name: string) {
  const letters = [...name];
  return letters.length > SHORT ? `${letters.slice(0, SHORT - 1).join('')}…` : name;
}

/** One card of the results. `image` names it in its picture's file name. */
export function ResultCard({
  image,
  title,
  hint,
  children,
}: {
  image: string;
  title: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <section
      data-card=""
      className="space-y-3 rounded-xl bg-card py-5 text-sm text-card-foreground ring-1 ring-foreground/10"
    >
      <div className="flex items-start justify-between gap-2 px-4">
        <h2 className="flex items-center gap-1.5 text-base font-medium">
          <span data-slot="card-title">{title}</span>
          {hint && <InfoTip label={title} text={hint} />}
        </h2>
        <CardImage card={image} />
      </div>
      {/* Its own space at the sides: a picture leaves the card's out. */}
      <div className="px-4">{children}</div>
    </section>
  );
}

/**
 * A table where the card is wide enough for it, and a list of the same where
 * it isn't (a phone, or the Chat panel open), so nothing is off to the side.
 */
export function TableOrList({ table, list }: { table: ReactNode; list: ReactNode }) {
  return (
    <div className="@container">
      <div className="hidden @2xl:block">{table}</div>
      <div className="@2xl:hidden">{list}</div>
    </div>
  );
}

/** A name, its bar and its number: the name over the bar where they don't fit in a row. */
export const BAR_ROW =
  'grid grid-cols-[minmax(0,1fr)_3rem] items-center gap-x-3 gap-y-1 @md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)_3rem]';
export const BAR_LABEL = 'col-span-2 break-words @md:col-span-1';

/** Shares as bars, the own brand's in gold. */
export function ShareBars({
  bars,
}: {
  /** `name`: the label is a brand's name. */
  bars: { id: string; label: string; share: number; own?: boolean; name?: string }[];
}) {
  const percent = usePercent();
  return (
    <ul className="@container space-y-2.5">
      {bars.map((bar) => (
        <li key={bar.id} className={BAR_ROW}>
          <span className={cn(BAR_LABEL, bar.own && 'font-medium')}>
            {bar.name ? <Name>{bar.name}</Name> : bar.label}
          </span>
          <span aria-hidden className="h-2 overflow-hidden rounded-full bg-muted">
            <span
              className={cn(
                'block h-full rounded-full',
                bar.own ? 'bg-gold' : 'bg-muted-foreground/40',
              )}
              style={{ width: `${Math.min(100, bar.share)}%` }}
            />
          </span>
          <span className="text-end font-medium tabular-nums">{percent(bar.share)}</span>
        </li>
      ))}
    </ul>
  );
}

/** Whom it went to: the own brand, the others with the strongest darkest, nobody. */
export const WHO_COLORS = {
  own: 'bg-emerald-600 dark:bg-emerald-500',
  rivals: [
    'bg-red-700 dark:bg-red-500',
    'bg-red-500 dark:bg-red-600',
    'bg-red-400 dark:bg-red-700',
    'bg-red-300 dark:bg-red-800',
  ],
  others: 'bg-red-200 dark:bg-red-900',
  nobody: 'bg-stone-300 dark:bg-stone-600',
};

/** One whole in parts, as a bar with its legend; the part `own` stands out. */
export function WholeBar({
  parts,
}: {
  parts: { id: string; label: string; note?: string; times: number; color: string }[];
}) {
  const format = useFormatter();
  return (
    <>
      <div aria-hidden className="flex h-6 gap-px overflow-hidden rounded-md">
        {parts.map(
          (part) =>
            part.times > 0 && (
              <span
                key={part.id}
                className={part.color}
                style={{ flexGrow: part.times, flexBasis: 0 }}
              />
            ),
        )}
      </div>
      <ul className="flex flex-wrap gap-x-5 gap-y-1.5">
        {parts.map((part) => (
          <li key={part.id} className="flex max-w-full min-w-0 items-center gap-2">
            <span aria-hidden className={cn('size-3 shrink-0 rounded-sm', part.color)} />
            <Name className={cn(part.id === 'own' && 'font-medium')}>{part.label}</Name>
            {part.note && (
              <span className="shrink-0 text-[13px] text-muted-foreground">· {part.note}</span>
            )}
            <span className="shrink-0 font-medium tabular-nums">{format.number(part.times)}</span>
          </li>
        ))}
      </ul>
    </>
  );
}

/** What every result says first: it is a simulation, and unproven so far. */
export function Untested({ text }: { text?: string }) {
  const t = useTranslations('simulation.results');
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[13px] font-medium text-amber-900 dark:bg-amber-950/60 dark:text-amber-200">
        {t('untested')}
      </span>
      <span className="text-muted-foreground">
        {t('notForecast')} {text}
      </span>
    </div>
  );
}

/** A share that opens its result. `label` says what it is where the number alone doesn't. */
export function ShareButton({
  share,
  label,
  onClick,
}: {
  share: number;
  label: string;
  onClick: () => void;
}) {
  const percent = usePercent();
  return (
    <button
      type="button"
      // Its number is the result: it stays in the card's picture.
      data-card-image="keep"
      onClick={onClick}
      aria-label={label}
      className="cursor-pointer rounded-md border px-2 py-1 font-medium tabular-nums transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
    >
      {percent(share)}
    </button>
  );
}

/** One row of a list on a phone: a name, and its value at the end. */
export function Line({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <span className="min-w-0 break-words text-muted-foreground">{label}</span>
      <span className="shrink-0 text-end tabular-nums">{children}</span>
    </div>
  );
}

/** A prompt's topic and countries, in one small line. `more` goes after them. */
export function PromptScope({
  topic,
  regions,
  more = [],
}: Pick<ResultRow, 'topic' | 'regions'> & { more?: string[] }) {
  const locale = useLocale();
  const words = [
    ...(topic ? [topic.name] : []),
    ...regions.map((id) => regionLabel(id, locale)),
    ...more,
  ];
  if (!words.length) return null;
  return (
    <span className="block text-[13px] font-normal break-words text-muted-foreground">
      {words.map((word, i) => (
        <Fragment key={i}>
          {i > 0 && ' · '}
          <bdi>{word}</bdi>
        </Fragment>
      ))}
    </span>
  );
}
