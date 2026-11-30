'use client';

import { useEffect, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Search, X } from 'lucide-react';
import { TabDateRange } from '@/components/brand-visibility/tab-date-range';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { PROMPT_RANGE_PRESETS } from '@/config/prompt-options';
import { POSITION_PLATFORMS } from '@/lib/prompt-positions';
import { formatRegionDisplay } from '@/lib/region';
import type { MentionsFilters } from '@/lib/mentions-filters';
import type { Topic } from '@/types';

const ALL = '__all__';

/**
 * The filter bar every Mentions & Sentiment tab shares (MS-05): the date
 * range (its buttons on Visibility's tabs row, TabDateRange; a custom
 * range's dates here), AI platform, country, topic and a search over the
 * prompts' text.
 * The brand is the app's active brand, chosen in the sidebar. A tab may word
 * the search its own way (Perception: "Search keywords…"); it still matches
 * the prompts' text. Answers shows the search as a full-width field; a tab
 * that passes `searchIcon` shows it as a small search button that opens the
 * field in place (and stays open while it holds words).
 */
export function MentionsFilterBar({
  filters,
  onChange,
  regions,
  topics,
  searchPlaceholder,
  searchIcon,
}: {
  filters: MentionsFilters;
  onChange: (patch: Partial<MentionsFilters>) => void;
  regions: string[];
  topics: Topic[];
  /** The search box's hint; "Search prompts…" when not given. */
  searchPlaceholder?: string;
  /**
   * Shows the search as an icon button with this name (its aria-label and
   * hover tooltip, e.g. "Filter by prompt text"); a full field when not given.
   */
  searchIcon?: string;
}) {
  const t = useTranslations('mentions.filters');
  const locale = useLocale();
  const platformItems = [
    { value: ALL, label: t('allPlatforms') },
    ...POSITION_PLATFORMS.map((p) => ({ value: p.id as string, label: p.label as string })),
  ];
  const regionItems = [
    { value: ALL, label: t('allCountries') },
    ...regions.map((r) => ({ value: r, label: formatRegionDisplay(r, locale) })),
  ];
  const topicItems = [
    { value: ALL, label: t('allTopics') },
    ...topics.map((topic) => ({ value: topic.id, label: topic.name })),
  ];
  const pick = (v: string | null) => (!v || v === ALL ? '' : v);

  return (
    <div className="flex flex-wrap items-end gap-3">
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
        value={filters.platform || ALL}
        items={platformItems}
        onChange={(v) => onChange({ platform: pick(v) })}
        className="w-44"
      />
      {regions.length > 1 && (
        <FilterSelect
          label={t('country')}
          value={filters.region || ALL}
          items={regionItems}
          onChange={(v) => onChange({ region: pick(v) })}
          className="w-44"
        />
      )}
      {topics.length > 0 && (
        <FilterSelect
          label={t('topic')}
          value={filters.topic || ALL}
          items={topicItems}
          onChange={(v) => onChange({ topic: pick(v) })}
          className="w-44"
        />
      )}

      {searchIcon ? (
        <CollapsedSearch
          // A fresh button per tab: one opened on Summary isn't left open on Perception.
          key={searchIcon}
          label={searchIcon}
          value={filters.q}
          onChange={(q) => onChange({ q })}
          placeholder={searchPlaceholder ?? t('searchPlaceholder')}
        />
      ) : (
        <div className="min-w-48 flex-1">
          <label
            htmlFor="mentions-search"
            className="mb-1.5 block text-xs font-medium text-muted-foreground"
          >
            {t('search')}
          </label>
          <div className="relative">
            <Search className="absolute top-2.5 start-2.5 h-3.5 w-3.5 text-muted-foreground" />
            <Input
              id="mentions-search"
              value={filters.q}
              onChange={(e) => onChange({ q: e.target.value })}
              placeholder={searchPlaceholder ?? t('searchPlaceholder')}
              className="h-8 ps-8 text-xs"
            />
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * The search as a small icon button, named by `label` (aria-label and hover
 * tooltip). A click opens the field in its place, focused; it stays open
 * while it holds words, so a link with `?q=best` arrives with it open, and
 * once the person is in it. Escape on an empty field, or the ×, closes it
 * again (the × also clears the words), and the focus goes back to the button.
 */
function CollapsedSearch({
  label,
  value,
  onChange,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
}) {
  const t = useTranslations('mentions.filters');
  const [opened, setOpened] = useState(false);
  const open = opened || value !== '';
  // Where the focus goes once the field opens or closes: into the field
  // opened by a click, back to the button when the person closes it. A field
  // open on arrival (words in the link) takes no focus.
  const focusNext = useRef<'field' | 'button' | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const fieldRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const target = focusNext.current;
    focusNext.current = null;
    if (target === 'field') fieldRef.current?.focus();
    else if (target === 'button') buttonRef.current?.focus();
  }, [open]);
  const close = () => {
    focusNext.current = 'button';
    setOpened(false);
    if (value !== '') onChange('');
  };

  if (!open) {
    return (
      <Tooltip>
        <TooltipTrigger
          delay={300}
          closeDelay={0}
          render={
            <Button
              ref={buttonRef}
              type="button"
              variant="outline"
              size="icon"
              aria-label={label}
              onClick={() => {
                focusNext.current = 'field';
                setOpened(true);
              }}
              className="text-muted-foreground hover:text-foreground"
            />
          }
        >
          <Search className="h-3.5 w-3.5" aria-hidden />
        </TooltipTrigger>
        <TooltipContent>{label}</TooltipContent>
      </Tooltip>
    );
  }
  return (
    <div className="relative w-60 max-w-full">
      <Search
        className="absolute top-2.5 start-2.5 h-3.5 w-3.5 text-muted-foreground"
        aria-hidden
      />
      <Input
        ref={fieldRef}
        id="mentions-search"
        aria-label={label}
        value={value}
        // Once the person is in it, emptying the words doesn't fold it away.
        onFocus={() => setOpened(true)}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && e.currentTarget.value === '') {
            e.preventDefault();
            close();
          }
        }}
        placeholder={placeholder}
        className="h-8 ps-8 pe-8 text-xs"
      />
      <button
        type="button"
        aria-label={t('closeSearch')}
        title={t('closeSearch')}
        onClick={close}
        className="absolute top-1.5 end-1.5 inline-flex h-5 w-5 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
      >
        <X className="h-3.5 w-3.5" aria-hidden />
      </button>
    </div>
  );
}

export function FilterSelect({
  label,
  value,
  items,
  onChange,
  className,
}: {
  label: string;
  value: string;
  items: { value: string; label: string }[];
  onChange: (value: string | null) => void;
  className?: string;
}) {
  return (
    <div>
      <label className="mb-1.5 block text-xs font-medium text-muted-foreground">{label}</label>
      <Select value={value} onValueChange={(v) => onChange(v as string | null)} items={items}>
        <SelectTrigger className={`h-8 text-xs ${className ?? ''}`} aria-label={label}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {items.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
