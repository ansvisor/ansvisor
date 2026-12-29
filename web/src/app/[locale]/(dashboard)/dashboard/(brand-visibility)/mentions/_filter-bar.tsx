'use client';

import { useLocale, useTranslations } from 'next-intl';
import { FilterSelect } from '@/components/brand-visibility/filter-select';
import { TabDateRange } from '@/components/brand-visibility/tab-date-range';
import { CollapsedSearch } from '@/components/ui/collapsed-search';
import { PROMPT_RANGE_PRESETS } from '@/config/prompt-options';
import { formatRegionDisplay } from '@/lib/region';
import type { MentionsFilters } from '@/lib/mentions-filters';
import type { Topic } from '@/types';

/**
 * The filter bar every Mentions & Sentiment tab shares (MS-05): the date
 * range (its buttons on Visibility's tabs row, TabDateRange; a custom
 * range's dates here), AI platform, country, topic and a search over the
 * prompts' text. The three choices are compact buttons with their name
 * inside ("Platform: All"), as on the Overview (the redesign).
 * The brand is the app's active brand, chosen in the sidebar. A tab may word
 * the search its own way (Perception: "Search keywords…"); it still matches
 * the prompts' text. Every tab shows the search as a small search button,
 * named by `searchIcon`, that opens the field in place (and stays open while
 * it holds words; owner, 22 Dec 2026: no full-width searches).
 */
export function MentionsFilterBar({
  filters,
  onChange,
  platforms,
  regions,
  topics,
  searchPlaceholder,
  searchIcon,
}: {
  filters: MentionsFilters;
  onChange: (patch: Partial<MentionsFilters>) => void;
  /** The brand's own platforms (mentionsPlatformOptions), not every one there is. */
  platforms: { value: string; label: string }[];
  regions: string[];
  topics: Topic[];
  /** The search box's hint; "Search prompts…" when not given. */
  searchPlaceholder?: string;
  /** The search button's name: its aria-label and hover tooltip, e.g. "Filter by prompt text". */
  searchIcon: string;
}) {
  const t = useTranslations('mentions.filters');
  const locale = useLocale();

  return (
    <div className="flex flex-wrap items-end gap-2" data-guide="mentions-filters">
      <TabDateRange
        value={filters.range}
        presets={PROMPT_RANGE_PRESETS}
        onChange={(range) => onChange({ range })}
        from={filters.from}
        to={filters.to}
        onFromChange={(from) => onChange({ from })}
        onToChange={(to) => onChange({ to })}
      />

      <FilterSelect
        label={t('platform')}
        value={filters.platform}
        allLabel={t('allPlatforms')}
        options={platforms}
        onChange={(platform) => onChange({ platform })}
      />
      {regions.length > 1 && (
        <FilterSelect
          label={t('country')}
          value={filters.region}
          allLabel={t('allCountries')}
          options={regions.map((r) => ({ value: r, label: formatRegionDisplay(r, locale) }))}
          display={(r) => formatRegionDisplay(r, locale)}
          onChange={(region) => onChange({ region })}
        />
      )}
      {topics.length > 0 && (
        <FilterSelect
          label={t('topic')}
          value={filters.topic}
          allLabel={t('allTopics')}
          options={topics.map((topic) => ({ value: topic.id, label: topic.name }))}
          onChange={(topic) => onChange({ topic })}
        />
      )}

      <CollapsedSearch
        // A fresh button per tab: one opened on Summary isn't left open on Perception.
        key={searchIcon}
        id="mentions-search"
        label={searchIcon}
        closeLabel={t('closeSearch')}
        value={filters.q}
        onChange={(q) => onChange({ q })}
        placeholder={searchPlaceholder ?? t('searchPlaceholder')}
      />
    </div>
  );
}
