'use client';

import { useFormatter, useTranslations } from 'next-intl';
import { AIProviderAvatar, resolveAIProvider } from '@/components/ai-provider-avatar';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { platformFilterLabel, type PlatformOption } from '@/lib/prompt-platform-filter';
import { FilterText, filterTriggerClass } from './_filter-trigger';

/** The menu's "every platform" choice. */
const ALL = 'all';

function PlatformLogo({ id, className }: { id: string; className?: string }) {
  return <AIProviderAvatar provider={resolveAIProvider(id, id)} plain className={className} />;
}

/**
 * Tracked Prompts' platform filter (owner, 22 Dec 2026): one AI platform's
 * prompts, with its figures only. Single choice; the menu lists the
 * platforms the plan includes that the prompts track, each with its logo and
 * how many prompts track it. Picked, the trigger shows the platform.
 */
export function PlatformFilter({
  value,
  options,
  onChange,
}: {
  /** The platform picked; null for all. */
  value: string | null;
  options: PlatformOption[];
  onChange: (platform: string | null) => void;
}) {
  const t = useTranslations('prompts.platformFilter');
  const format = useFormatter();
  const items = [
    { value: ALL, label: t('all') },
    ...options.map((o) => ({ value: o.id, label: o.label })),
  ];
  return (
    <div className="inline-flex w-full" data-platform-filter>
      <Select
        value={value ?? ALL}
        onValueChange={(v) => onChange(!v || v === ALL ? null : String(v))}
        items={items}
      >
        <SelectTrigger
          className={filterTriggerClass(value !== null)}
          aria-label={t('label')}
          title={t('title')}
        >
          <SelectValue>
            {(v) =>
              !v || v === ALL ? (
                <FilterText name={t('label')} />
              ) : (
                <FilterText
                  name={t('label')}
                  value={
                    <>
                      <PlatformLogo id={String(v)} className="h-3 w-3" />
                      <span>{platformFilterLabel(String(v))}</span>
                    </>
                  }
                />
              )
            }
          </SelectValue>
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL}>{t('all')}</SelectItem>
          {options.length > 0 && <SelectSeparator />}
          {options.map((option) => (
            <SelectItem key={option.id} value={option.id} data-platform-option={option.id}>
              <PlatformLogo id={option.id} className="h-3.5 w-3.5" />
              <span>{option.label}</span>
              <span className="text-xs text-muted-foreground tabular-nums">
                {t('count', { count: format.number(option.count) })}
              </span>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
