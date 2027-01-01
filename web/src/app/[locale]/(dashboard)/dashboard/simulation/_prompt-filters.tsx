'use client';

import { useMemo } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { FUNNEL_STAGES } from '@/lib/funnel-stages';
import { regionLabel } from '@/lib/region';
import type { PromptFilters, SimulationPrompt } from '@/lib/simulation/setup';

const ALL = 'all';
const BASES = ['asked', 'guess'] as const;
const DEMANDS = ['high', 'medium', 'low'] as const;

interface Item {
  value: string;
  label: string;
}

/** One filter; not there where it has nothing to choose between. */
export function FilterSelect({
  label,
  value,
  items,
  onChange,
}: {
  label: string;
  value: string;
  items: Item[];
  onChange: (value: string) => void;
}) {
  const t = useTranslations('simulation.filters');
  // One value or none leaves nothing to filter by.
  if (items.length < 2) return null;
  const all = [{ value: ALL, label: t('all') }, ...items];
  return (
    <label className="space-y-1 text-[13px] text-muted-foreground">
      <span className="block">{label}</span>
      <Select
        items={all}
        value={value || ALL}
        onValueChange={(next) => onChange(!next || next === ALL ? '' : next)}
      >
        <SelectTrigger className="w-full pe-3 text-foreground" aria-label={label}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {all.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </label>
  );
}

const byLabel = (a: Item, b: Item) => a.label.localeCompare(b.label);

/** Finds prompts in the brand's own list: a search and filters. */
export function PromptFilterBar({
  prompts,
  filters,
  onChange,
}: {
  prompts: SimulationPrompt[];
  filters: PromptFilters;
  onChange: (next: PromptFilters) => void;
}) {
  const t = useTranslations('simulation.filters');
  const locale = useLocale();
  const tDemand = useTranslations('promptDemand');
  const tBasis = useTranslations('simulation.basis');
  const { topics, bases, demands, regions, tags } = useMemo(() => {
    const names = new Map(prompts.flatMap((p) => (p.topic ? [[p.topic.id, p.topic.name]] : [])));
    const plain = (values: string[]) => [...new Set(values)];
    return {
      topics: [...names].map(([value, label]) => ({ value, label })).sort(byLabel),
      bases: BASES.filter((id) => prompts.some((p) => p.basis?.asked === (id === 'asked'))),
      demands: DEMANDS.filter((level) => prompts.some((p) => p.demand === level)),
      regions: plain(prompts.flatMap((p) => p.region || []))
        .map((value) => ({ value, label: regionLabel(value, locale) }))
        .sort(byLabel),
      tags: plain(prompts.flatMap((p) => p.tags))
        .map((value) => ({ value, label: value }))
        .sort(byLabel),
    };
  }, [prompts, locale]);
  const set = (key: keyof PromptFilters) => (value: string) =>
    onChange({ ...filters, [key]: value });

  return (
    <div className="space-y-3">
      <Input
        type="search"
        value={filters.search}
        onChange={(e) => set('search')(e.target.value)}
        placeholder={t('search')}
        aria-label={t('search')}
      />
      <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,7rem),1fr))] gap-3">
        <FilterSelect
          label={t('opportunity')}
          value={filters.opportunity}
          items={[
            { value: 'missed', label: t('missed') },
            { value: 'named', label: t('named') },
          ]}
          onChange={set('opportunity')}
        />
        <FilterSelect
          label={t('topic')}
          value={filters.topic}
          items={topics}
          onChange={set('topic')}
        />
        <FilterSelect
          label={t('stage')}
          value={filters.stage}
          items={FUNNEL_STAGES.map((value) => ({ value, label: t(`stages.${value}`) }))}
          onChange={set('stage')}
        />
        <FilterSelect
          label={tBasis('filter')}
          value={filters.basis}
          items={bases.map((value) => ({ value, label: tBasis(value) }))}
          onChange={set('basis')}
        />
        <FilterSelect
          label={tDemand('card.title')}
          value={filters.demand}
          items={demands.map((value) => ({ value, label: tDemand(`level.${value}`) }))}
          onChange={set('demand')}
        />
        <FilterSelect
          label={t('country')}
          value={filters.region}
          items={regions}
          onChange={set('region')}
        />
        <FilterSelect label={t('tag')} value={filters.tag} items={tags} onChange={set('tag')} />
      </div>
    </div>
  );
}
