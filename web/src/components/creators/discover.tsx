'use client';

import { useMemo, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Check, ChevronDown, Search } from 'lucide-react';
import { CardImage } from '@/components/card-image';
import { PlatformsCell } from '@/components/citations/source-cells';
import { InfoTip } from '@/components/settings/info-tip';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { GOLD_BUTTON, GOLD_SELECTED } from '@/components/ui/selected';
import type { CreatorRow, CreatorsPage } from '@/lib/actions/creators';
import type { CreatorChannelId } from '@/lib/creators/address';
import { isGap, isRising } from '@/lib/creators/group';
import { numberFormat } from '@/lib/number-format';
import { cn } from '@/lib/utils';
import {
  CreatorFace,
  CreatorTag,
  CreatorTrend,
  FollowButton,
  KindTag,
  type CreatorActions,
} from './parts';

const FILTERS = ['all', 'gap', 'rising', 'tells'] as const;
type Filter = (typeof FILTERS)[number];

/** Rows shown before "Show all". */
const SHOWN = 50;

const gapOf = (c: CreatorRow) => isGap({ named: c.named, topRival: c.rivals[0]?.answers ?? 0 });
const PASSES: Record<Filter, (c: CreatorRow) => boolean> = {
  all: () => true,
  gap: gapOf,
  rising: (c) => isRising(c.trend),
  tells: (c) => c.tellsBrand,
};

/** Influencers › Discover: everyone the brand's AI answers cite, most cited first. */
export function CreatorsDiscover({
  page,
  actions,
  onOpen,
}: {
  page: CreatorsPage;
  actions: CreatorActions | null;
  onOpen: (creator: CreatorRow) => void;
}) {
  const t = useTranslations('creators');
  const locale = useLocale();
  const f = numberFormat(locale);
  const [filter, setFilter] = useState<Filter>('all');
  const [channel, setChannel] = useState<CreatorChannelId | 'all'>('all');
  const [query, setQuery] = useState('');
  const [moreOpen, setMoreOpen] = useState(false);
  const [whole, setWhole] = useState(false);

  // Who is cited in these days; someone only followed is under Following.
  const cited = useMemo(() => page.creators.filter((c) => c.answers > 0), [page]);
  const needle = query.trim().toLocaleLowerCase(locale);
  // The platforms' counts are of these, so a button's number is the rows it opens.
  const matching = cited.filter(
    (c) =>
      PASSES[filter](c) &&
      (!needle || `${c.label} ${c.topic ?? ''}`.toLocaleLowerCase(locale).includes(needle)),
  );
  const on = (id: CreatorChannelId) => matching.filter((c) => c.channel === id).length;
  const shown = channel === 'all' ? matching : matching.filter((c) => c.channel === channel);
  const has = (key: Filter) => key === 'all' || cited.some(PASSES[key]);
  /** A filter with nobody on the picked platform goes back to every platform. */
  const pickFilter = (key: Filter) => {
    setFilter(key);
    if (!cited.some((c) => PASSES[key](c) && c.channel === channel)) setChannel('all');
  };
  // With no days before to compare with, nobody can be rising.
  const filters = FILTERS.filter((key) => key !== 'rising' || cited.some((c) => c.trend !== null));
  const rows = whole ? shown : shown.slice(0, SHOWN);
  const { open, more, none } = page.channels;
  const picked = more.find((c) => c.id === channel);

  return (
    <>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(12rem,1fr))] gap-3">
        {(['all', 'gap', 'tells'] as const).map((key) => (
          <button
            key={key}
            type="button"
            aria-pressed={filter === key}
            data-creator-figure={key}
            disabled={!has(key)}
            onClick={() => pickFilter(key)}
            className={cn(
              'rounded-xl border bg-card p-4 text-start enabled:hover:bg-muted/50',
              filter === key && cn('border-transparent', GOLD_SELECTED),
            )}
          >
            <span className="block text-2xl font-bold tabular-nums">
              {f.number(cited.filter(PASSES[key]).length)}
            </span>
            <span className="text-sm font-normal text-muted-foreground">{t(`figures.${key}`)}</span>
          </button>
        ))}
      </div>

      <section data-card="box" className="@container rounded-xl border bg-card">
        <div className="flex flex-wrap items-center gap-2 border-b p-3" data-card-image="skip">
          <div role="group" aria-label={t('filters.label')} className="flex flex-wrap gap-1.5">
            {filters.map((key) => (
              <Button
                key={key}
                size="sm"
                variant="outline"
                aria-pressed={filter === key}
                className={cn(filter === key && GOLD_BUTTON)}
                disabled={!has(key)}
                data-creator-filter={key}
                onClick={() => pickFilter(key)}
              >
                {t(`filters.${key}`)}
              </Button>
            ))}
          </div>
          <div className="relative ms-auto min-w-40 flex-1 sm:max-w-60">
            <Search
              className="pointer-events-none absolute start-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden
            />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('search')}
              aria-label={t('search')}
              className="h-8 ps-8"
            />
          </div>
          <CardImage card="influencers" title={() => t('title')} />
        </div>

        <div
          role="group"
          aria-label={t('channels.label')}
          className="flex flex-wrap gap-1.5 border-b p-3"
          data-card-image="skip"
        >
          <Button
            size="sm"
            variant="outline"
            aria-pressed={channel === 'all'}
            className={cn(channel === 'all' && GOLD_BUTTON)}
            onClick={() => setChannel('all')}
          >
            {t('channels.all')}
          </Button>
          {open.map((c) => (
            <Button
              key={c.id}
              size="sm"
              variant="outline"
              data-creator-channel={c.id}
              aria-pressed={channel === c.id}
              className={cn(channel === c.id && GOLD_BUTTON)}
              disabled={channel !== c.id && on(c.id) === 0}
              onClick={() => setChannel(c.id)}
            >
              {c.name}
              <span className="font-normal text-muted-foreground tabular-nums">
                {f.number(on(c.id))}
              </span>
            </Button>
          ))}
          <Popover open={moreOpen} onOpenChange={setMoreOpen}>
            <PopoverTrigger
              render={
                <Button
                  size="sm"
                  variant="outline"
                  data-creator-channels-more
                  className={cn(picked && GOLD_BUTTON)}
                />
              }
            >
              {picked?.name ?? t('channels.more')}
              <ChevronDown aria-hidden />
            </PopoverTrigger>
            <PopoverContent align="start" className="w-64 p-2">
              {more.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  data-creator-channel={c.id}
                  aria-pressed={channel === c.id}
                  disabled={channel !== c.id && on(c.id) === 0}
                  onClick={() => {
                    setChannel(c.id);
                    setMoreOpen(false);
                  }}
                  className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-start text-sm enabled:hover:bg-muted disabled:opacity-50"
                >
                  {c.name}
                  <span className="flex items-center gap-2 text-muted-foreground tabular-nums">
                    {f.number(on(c.id))}
                    {channel === c.id && <Check className="size-4" aria-hidden />}
                  </span>
                </button>
              ))}
              {none.length > 0 && (
                <p
                  className={cn(
                    'px-2 text-xs text-muted-foreground',
                    more.length > 0 ? 'mt-1 border-t pt-2' : 'py-1',
                  )}
                >
                  {t('channels.none', { names: none.join(', ') })}
                </p>
              )}
            </PopoverContent>
          </Popover>
        </div>

        {rows.length === 0 ? (
          <p className="p-8 text-center text-sm text-muted-foreground">
            {cited.length === 0 ? t('none.body') : t('none.filter')}
          </p>
        ) : (
          <div role="table" aria-label={t('title')} className="text-sm">
            <div
              role="row"
              className="hidden items-center gap-4 border-b px-4 py-2.5 font-medium text-muted-foreground @4xl:grid"
              style={{ gridTemplateColumns: COLUMNS }}
            >
              <span role="columnheader">{t('table.who')}</span>
              <span role="columnheader">{t('table.answers')}</span>
              <span role="columnheader">{t('table.together')}</span>
              <span role="columnheader" className="flex items-center gap-1">
                {t('table.change')}
                <InfoTip label={t('table.change')} text={t('table.changeHint')} />
              </span>
              <span role="columnheader" className="sr-only">
                {t('open')}
              </span>
            </div>
            {rows.map((creator) => (
              <CreatorLine
                key={creator.key}
                creator={creator}
                actions={actions}
                onOpen={onOpen}
                count={f.number(creator.answers)}
              />
            ))}
          </div>
        )}
        {shown.length > SHOWN && (
          <div className="border-t p-3" data-card-image="skip">
            <Button
              size="sm"
              variant="outline"
              className={GOLD_BUTTON}
              data-creators-all
              onClick={() => setWhole(!whole)}
            >
              {whole ? t('showLess') : t('showAll', { count: shown.length })}
            </Button>
          </div>
        )}
      </section>
      <p className="text-xs text-muted-foreground">{t('footnote')}</p>
    </>
  );
}

const COLUMNS = 'minmax(0, 2.2fr) minmax(5rem, 0.7fr) minmax(0, 1.6fr) 7.5rem 14rem';

function CreatorLine({
  creator,
  actions,
  onOpen,
  count,
}: {
  creator: CreatorRow;
  actions: CreatorActions | null;
  onOpen: (creator: CreatorRow) => void;
  count: string;
}) {
  const t = useTranslations('creators');
  const where = [creator.channelName, ...creator.joined.map((j) => j.channelName)].join(' + ');
  return (
    <div
      role="row"
      data-creator={creator.key}
      className="flex flex-wrap items-center gap-x-4 gap-y-3 border-b px-4 py-3 last:border-0 @4xl:grid"
      style={{ gridTemplateColumns: COLUMNS }}
    >
      <div role="cell" className="w-full min-w-0">
        <div className="flex items-center gap-3">
          <CreatorFace label={creator.label} />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <button
                type="button"
                onClick={() => onOpen(creator)}
                className="line-clamp-2 min-w-0 text-start font-medium break-words hover:underline"
              >
                {creator.label}
              </button>
              <KindTag kind={creator.kind} />
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
              <span>{[where, creator.topic].filter(Boolean).join(' · ')}</span>
              <PlatformsCell models={creator.models} />
            </div>
          </div>
        </div>
      </div>
      <div role="cell">
        <b className="tabular-nums">{count}</b>
        <span className="block text-xs text-muted-foreground">
          {t('table.inPrompts', { count: creator.prompts })}
        </span>
      </div>
      <div role="cell" className="flex min-w-0 flex-wrap gap-1.5">
        {creator.rivals.map((rival) => (
          <CreatorTag key={rival.name}>
            {rival.name} {rival.answers}
          </CreatorTag>
        ))}
        <span
          className={cn(
            'rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap',
            creator.named > 0
              ? 'border-emerald-600/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300'
              : 'border-red-500/40 bg-red-500/10 text-red-800 dark:text-red-300',
          )}
        >
          {t('table.you', { count: creator.named })}
        </span>
      </div>
      <div role="cell">
        <CreatorTrend trend={creator.trend} />
      </div>
      <div role="cell" className="flex gap-2 @4xl:justify-end" data-card-image="skip">
        {actions && <FollowButton creator={creator} onFollow={actions.follow} />}
        <Button
          size="sm"
          aria-label={t('openName', { name: creator.label })}
          data-creator-open={creator.key}
          onClick={() => onOpen(creator)}
        >
          {t('open')}
        </Button>
      </div>
    </div>
  );
}
