'use client';

import { useEffect, useMemo, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { TabHeaderActions, useBrandRead } from '@/components/brand-visibility/shell-context';
import { useChatPageContext } from '@/components/chat/panel/chat-panel-context';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { rangeChipLabel } from '@/lib/chat/page-context';
import { formatWindowBound } from '../insights/kpi-format';
import { CardImageScope } from '@/components/card-image';
import type { ChatPageView } from '@/lib/chat/page-view';
import {
  DEFAULT_MENTIONS_FILTERS,
  DEFAULT_MENTIONS_TAB,
  MENTIONS_TABS,
  mentionsStateParams,
  readMentionsState,
  type MentionsFilters,
  type MentionsTab,
} from '@/lib/mentions-filters';
import { mentionsPlatformOptions } from '@/lib/brand-visibility';
import { POSITION_PLATFORMS } from '@/lib/prompt-positions';
import { formatRegionDisplay } from '@/lib/region';
import { writeUrlParams } from '@/lib/url-state';
import { getBrandFilterOptions, getCompetitors, getTopics } from '@/lib/visibility-reads';
import { useBrandStore } from '@/stores/use-brand-store';
import type { Competitor, Topic } from '@/types';
import { MentionsFilterBar } from './_filter-bar';
import { MentionsHeaderActions } from './_header-actions';
import { MentionsListTab } from './_mentions-tab';
import { MentionsOverviewTab } from './_overview';
import { MentionsPerceptionTab } from './_perception';
import { useMentionsExport } from './_use-mentions-export';

/**
 * Brand Visibility's Mentions tab (was the Mentions & Sentiment page, MS-05):
 * where AI mentions the brand, how it describes it, and what to do about it —
 * built from the answers tracking already stores, so opening the tab or
 * changing a filter never calls an LLM.
 *
 * Top-down as the spec orders it: Copy summary and Export CSV in the shared
 * header (beside Reports), its own tabs, then the filters every one of them
 * shares, then the tab's content. Tab and filters live in the URL. Chat's
 * side panel sees the tab's name, dates and filters, three questions about
 * it, and its trend chart and platform table (W1-08).
 */
export default function MentionsPage() {
  const t = useTranslations('mentions');
  const tBrandVisibility = useTranslations('brandVisibility');
  const activeBrandId = useBrandStore((s) => s.activeBrandId);
  const activeBrand = useBrandStore((s) => s.brands.find((b) => b.id === s.activeBrandId));
  const brandName = activeBrand?.name ?? '';
  const brandDomains = useMemo(
    () => (activeBrand?.domains ?? []).map((d) => d.domain).filter(Boolean),
    [activeBrand],
  );

  const [tab, setTab] = useState<MentionsTab>(DEFAULT_MENTIONS_TAB);
  const [filters, setFilters] = useState<MentionsFilters>(DEFAULT_MENTIONS_FILTERS);
  // Read after mount (window isn't available during the server render), as
  // Citations does; the URL is written only once it has been read.
  const [urlRead, setUrlRead] = useState(false);
  // What Chat's side panel sees of the Mentions tab's table, which keeps its own sort.
  const [tableView, setTableView] = useState<ChatPageView | null>(null);
  useEffect(() => {
    const state = readMentionsState(new URLSearchParams(window.location.search));
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one read of the URL after mount
    setTab(state.tab);
    setFilters(state.filters);
    setUrlRead(true);
  }, []);
  useEffect(() => {
    if (urlRead) writeUrlParams(mentionsStateParams(tab, filters));
  }, [urlRead, tab, filters]);

  // The filters' choices, read once the URL is, beside the tab's own read
  // (they are fetches, run side by side), and kept for the brand: the other
  // tabs read the same ones.
  const readFor = urlRead ? activeBrandId : null;
  const filterOptions = useBrandRead('filterOptions', readFor, getBrandFilterOptions);
  const keptTopics = useBrandRead('topics', readFor, getTopics);
  const keptCompetitors = useBrandRead('competitors', readFor, getCompetitors);
  const regions = useMemo(
    () => [...(filterOptions?.regions ?? [])].sort((a, b) => a.localeCompare(b)),
    [filterOptions],
  );
  const platforms = useMemo(
    () => mentionsPlatformOptions(filterOptions, filters.platform),
    [filterOptions, filters.platform],
  );
  const topics = useMemo<Topic[]>(() => keptTopics ?? [], [keptTopics]);
  const competitors = useMemo<Competitor[]>(() => keptCompetitors ?? [], [keptCompetitors]);

  const tRange = useTranslations('chatPanel.range');
  const tFilters = useTranslations('mentions.filters');
  const locale = useLocale();
  const tTrend = useTranslations('mentions.overview.trend');
  const tPlatforms = useTranslations('mentions.overview.platforms');
  const platformName = POSITION_PLATFORMS.find((p) => p.id === filters.platform)?.label;
  const topicName = topics.find((topic) => topic.id === filters.topic)?.name;
  useChatPageContext(
    activeBrandId
      ? {
          pageName: tBrandVisibility('pageName.mentions'),
          dateRange: {
            from: filters.range === 'custom' ? filters.from : filters.range,
            to: filters.range === 'custom' ? filters.to : null,
            label: rangeChipLabel(filters.range, filters, (key, values) => tRange(key, values)),
          },
          filters: [
            {
              key: 'platform',
              label: platformName ?? tFilters('allPlatforms'),
              value: filters.platform,
            },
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
          suggestions: [t('chat.leastPlatform'), t('chat.insteadOfUs'), t('chat.actions')],
          referenceables: [
            { type: 'chart', id: 'mentions-trend', label: tTrend('title') },
            { type: 'table', id: 'mentions-by-platform', label: tPlatforms('title') },
          ],
          // And what else it shows (the owner's plan, item 8): the open tab, the search, and on
          // the Mentions tab its table's sort, the answers on screen and how many match.
          view: {
            tab,
            ...(filters.q.trim() ? { search: filters.q.trim() } : {}),
            ...(tab === 'mentions' && tableView ? tableView : {}),
          },
        }
      : null,
  );

  const exporter = useMentionsExport({
    brandId: activeBrandId ?? '',
    brand: brandName,
    slug: activeBrand?.slug ?? '',
    filters,
    topics,
    competitors,
  });

  if (!activeBrandId) {
    return (
      <div className="flex min-h-[400px] items-center justify-center">
        <p className="text-muted-foreground">{t('selectBrand')}</p>
      </div>
    );
  }

  const imageRange = rangeChipLabel(
    filters.range,
    {
      from: filters.from && formatWindowBound(filters.from, locale),
      to: filters.to && formatWindowBound(filters.to, locale),
    },
    (key, values) => tRange(key, values),
  );

  return (
    <CardImageScope range={imageRange}>
      <div className="space-y-6">
        {urlRead && (
          <TabHeaderActions>
            <MentionsHeaderActions tab={tab} exporter={exporter} />
          </TabHeaderActions>
        )}

        <Tabs value={tab} onValueChange={(v) => setTab(v as MentionsTab)}>
          <TabsList variant="sub" aria-label={t('tabs.label')}>
            {MENTIONS_TABS.map((id) => (
              <TabsTrigger key={id} value={id}>
                {t(`tabs.${id}`)}
              </TabsTrigger>
            ))}
          </TabsList>

          <div className="mt-4">
            <MentionsFilterBar
              filters={filters}
              onChange={(patch) => setFilters((prev) => ({ ...prev, ...patch }))}
              platforms={platforms}
              regions={regions}
              topics={topics}
              searchPlaceholder={
                tab === 'perception'
                  ? t('filters.searchPlaceholderPerception')
                  : tab === 'overview'
                    ? t('filters.searchPlaceholderSummary')
                    : undefined
              }
              // Every tab's search is a small icon that opens it (owner, 22 Dec 2026).
              searchIcon={
                tab === 'perception'
                  ? t('filters.searchPerception')
                  : tab === 'overview'
                    ? t('filters.searchSummary')
                    : t('filters.searchAnswers')
              }
            />
          </div>

          <TabsContent value="overview" className="mt-4">
            {/* Read once the URL's filters are in, so the first read is the right one. */}
            {urlRead && (
              <MentionsOverviewTab
                brandId={activeBrandId}
                brand={brandName}
                filters={filters}
                // "See all" on What AI says about you: the Mentions tab on that tone.
                onSeeTone={(sentiment) => {
                  writeUrlParams({ sentiment });
                  setTab('mentions');
                }}
              />
            )}
          </TabsContent>
          <TabsContent value="mentions" className="mt-4">
            {urlRead && (
              <MentionsListTab
                brandId={activeBrandId}
                filters={filters}
                competitors={competitors}
                brandDomains={brandDomains}
                showCountry={regions.length > 1}
                exporter={exporter}
                onChatView={setTableView}
              />
            )}
          </TabsContent>
          <TabsContent value="perception" className="mt-4">
            {urlRead && (
              <MentionsPerceptionTab brandId={activeBrandId} brand={brandName} filters={filters} />
            )}
          </TabsContent>
        </Tabs>
      </div>
    </CardImageScope>
  );
}
