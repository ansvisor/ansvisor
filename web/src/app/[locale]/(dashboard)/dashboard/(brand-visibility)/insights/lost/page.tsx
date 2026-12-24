'use client';

import { useEffect, useMemo, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { FilterSelect } from '@/components/brand-visibility/filter-select';
import { ReadError } from '@/components/brand-visibility/read-error';
import { readKey } from '@/components/brand-visibility/read-cache';
import { useBrandRead, useBrandVisibilityShell } from '@/components/brand-visibility/shell-context';
import { MentionsSkeleton } from '@/components/brand-visibility/tab-skeleton';
import { useChatPageContext } from '@/components/chat/panel/chat-panel-context';
import { formatRegionDisplay } from '@/lib/region';
import { LOST_PERIODS, type LostPeriod, type LostPrompts } from '@/lib/lost-prompts';
import { readUrlChoice, readUrlParam, writeUrlParams } from '@/lib/url-state';
import { getBrandFilterOptions, getLostPrompts, getTopics } from '@/lib/visibility-reads';
import { useBrandStore } from '@/stores/use-brand-store';
import type { Topic } from '@/types';
import { LostView } from './_lost-view';

type Filters = { region: string; topic: string };

type Loaded =
  | { brandId: string; key: string; status: 'ok'; data: LostPrompts | null }
  | { brandId: string; key: string; status: 'error' };

/**
 * Visibility › Lost (development plan, item 5): the prompts the brand lost on
 * an engine in the period picked (today against yesterday, the last 7 days
 * against the 7 before, or the last 30 against the 30 before), who took its
 * place, and the two answers side by side. Read from the daily rollups and
 * the stored answers, so opening it never calls an LLM. The period, country
 * and topic live in the URL (and carry from the other tabs), and so do the
 * engine, the competitor and the row open.
 */
export default function LostPage() {
  const t = useTranslations('lost');
  const tFilters = useTranslations('mentions.filters');
  const tBrandVisibility = useTranslations('brandVisibility');
  const locale = useLocale();
  const brandId = useBrandStore((s) => s.activeBrandId);
  const { cache, shown, refreshes } = useBrandVisibilityShell();

  const [filters, setFilters] = useState<Filters>({ region: '', topic: '' });
  const [period, setPeriod] = useState<LostPeriod>('week');
  const [engine, setEngine] = useState('');
  const [rival, setRival] = useState('');
  const [cell, setCell] = useState('');
  const [urlRead, setUrlRead] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one read of the URL after mount
    setFilters({ region: readUrlParam('region'), topic: readUrlParam('topic') });
    setPeriod(readUrlChoice('period', LOST_PERIODS, 'week'));
    setEngine(readUrlParam('engine'));
    setRival(readUrlParam('rival'));
    setCell(readUrlParam('cell'));
    setUrlRead(true);
  }, []);
  useEffect(() => {
    if (urlRead) writeUrlParams({ ...filters, period, engine, rival, cell }, { period: 'week' });
  }, [urlRead, filters, period, engine, rival, cell]);

  const readFor = urlRead ? brandId : null;
  const filterOptions = useBrandRead('filterOptions', readFor, getBrandFilterOptions);
  const keptTopics = useBrandRead('topics', readFor, getTopics);
  const regions = useMemo(
    () => [...(filterOptions?.regions ?? [])].sort((a, b) => a.localeCompare(b)),
    [filterOptions],
  );
  const topics = useMemo<Topic[]>(() => keptTopics ?? [], [keptTopics]);

  const key = brandId && urlRead ? readKey('lostPrompts', brandId, filters, period) : null;
  const [read, setRead] = useState<Loaded | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!key || !brandId) return;
    let cancelled = false;
    getLostPrompts(brandId, {
      region: filters.region || null,
      topicId: filters.topic || null,
      period,
    })
      .then((data) => {
        cache.set(key, data);
        if (!cancelled) setRead({ brandId, key, status: 'ok', data });
      })
      .catch(() => {
        if (!cancelled) setRead({ brandId, key, status: 'error' });
      });
    return () => {
      cancelled = true;
    };
  }, [brandId, key, filters, period, attempt, refreshes, cache]);

  // This read's list; until it is back, the one kept for these filters.
  const fresh = read?.key === key && read.status === 'ok';
  const kept = key && !fresh ? cache.get<LostPrompts | null>(key) : undefined;
  const loaded: Loaded | null =
    key && brandId && kept !== undefined ? { brandId, key, status: 'ok', data: kept } : read;
  const showing = loaded?.status === 'ok' && loaded.brandId === brandId;
  useEffect(() => {
    if (showing) shown();
  }, [showing, shown]);

  const topicName = topics.find((topic) => topic.id === filters.topic)?.name;
  useChatPageContext(
    brandId
      ? {
          pageName: tBrandVisibility('pageName.lost'),
          filters: [
            { key: 'period', label: t(`period.${period}`), value: period },
            ...(filters.region
              ? [
                  {
                    key: 'region',
                    label: formatRegionDisplay(filters.region, locale),
                    value: filters.region,
                  },
                ]
              : []),
            ...(filters.topic && topicName
              ? [{ key: 'topic', label: topicName, value: filters.topic }]
              : []),
          ],
          suggestions: [t('chat.why'), t('chat.who'), t('chat.winBack')],
        }
      : null,
  );

  if (!brandId) {
    return (
      <div className="flex min-h-[400px] items-center justify-center">
        <p className="text-muted-foreground">{t('selectBrand')}</p>
      </div>
    );
  }

  const filterBar = (
    <div className="flex flex-wrap items-end gap-2">
      <FilterSelect
        label={t('period.label')}
        value={period}
        className="max-w-none"
        options={LOST_PERIODS.map((value) => ({ value, label: t(`period.${value}`) }))}
        onChange={(value) => {
          setPeriod(value as LostPeriod);
          // The row open belongs to the period it was picked in.
          setCell('');
        }}
      />
      {regions.length > 1 && (
        <FilterSelect
          label={tFilters('country')}
          value={filters.region}
          allLabel={tFilters('allCountries')}
          options={regions.map((r) => ({ value: r, label: formatRegionDisplay(r, locale) }))}
          display={(r) => formatRegionDisplay(r, locale)}
          onChange={(region) => setFilters((prev) => ({ ...prev, region }))}
        />
      )}
      {topics.length > 0 && (
        <FilterSelect
          label={tFilters('topic')}
          value={filters.topic}
          allLabel={tFilters('allTopics')}
          options={topics.map((topic) => ({ value: topic.id, label: topic.name }))}
          onChange={(topic) => setFilters((prev) => ({ ...prev, topic }))}
        />
      )}
    </div>
  );

  let body: React.ReactNode;
  if (!loaded || loaded.brandId !== brandId) body = <MentionsSkeleton />;
  else if (loaded.status === 'error') {
    body =
      loaded.key === key ? (
        <ReadError
          title={t('loadError')}
          onRetry={() => {
            setRead(null);
            setAttempt((n) => n + 1);
          }}
        />
      ) : (
        <MentionsSkeleton />
      );
  } else if (!loaded.data) {
    body = <p className="py-10 text-center text-sm text-muted-foreground">{t('unavailable')}</p>;
  } else {
    body = (
      <LostView
        key={brandId}
        brandId={brandId}
        data={loaded.data}
        region={filters.region || null}
        stale={loaded.key !== key}
        engine={engine}
        onEngine={setEngine}
        rival={rival}
        onRival={setRival}
        cell={cell}
        onCell={setCell}
      />
    );
  }

  return (
    <div className="space-y-4">
      {filterBar}
      {body}
    </div>
  );
}
