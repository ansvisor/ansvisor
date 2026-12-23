'use client';

import { useTranslations } from 'next-intl';
import { Plus, X } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface PlatformChoice {
  id: string;
  label: string;
}

/**
 * The platforms new prompts are tracked on, shown before anything starts
 * (owner, 2026-12-23): every one the plan includes starts picked, each a
 * chip with an × to drop it; a dropped one stays below as "+ name" to bring
 * back. Used by Track All, a keyword import's Track and Bulk import.
 */
export function PlatformChips({
  label,
  choices,
  picked,
  onChange,
  disabled = false,
}: {
  label: string;
  choices: readonly PlatformChoice[];
  picked: readonly string[];
  onChange: (picked: string[]) => void;
  disabled?: boolean;
}) {
  const t = useTranslations('prompts.platformChips');
  const on = choices.filter((c) => picked.includes(c.id));
  const off = choices.filter((c) => !picked.includes(c.id));
  return (
    <div data-slot="platform-chips">
      <p className="mb-1.5 text-xs font-medium text-muted-foreground">{label}</p>
      <div className="flex flex-wrap gap-1.5">
        {on.map((c) => (
          <span
            key={c.id}
            data-picked
            className="inline-flex items-center gap-1 rounded-full border border-primary/40 bg-primary/10 py-0.5 ps-2.5 pe-1 text-xs text-foreground"
          >
            {c.label}
            <button
              type="button"
              disabled={disabled}
              aria-label={t('remove', { name: c.label })}
              onClick={() => onChange(picked.filter((id) => id !== c.id))}
              className="rounded-full p-0.5 text-muted-foreground hover:bg-primary/15 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
            >
              <X className="h-3 w-3" aria-hidden />
            </button>
          </span>
        ))}
        {off.map((c) => (
          <button
            key={c.id}
            type="button"
            disabled={disabled}
            aria-label={t('add', { name: c.label })}
            onClick={() => onChange([...picked, c.id])}
            className={cn(
              'inline-flex items-center gap-1 rounded-full border border-dashed px-2.5 py-0.5 text-xs text-muted-foreground',
              'hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50',
            )}
          >
            <Plus className="h-3 w-3" aria-hidden />
            {c.label}
          </button>
        ))}
      </div>
      {on.length === 0 && (
        <p className="mt-1.5 text-xs text-amber-700 dark:text-amber-300">{t('none')}</p>
      )}
    </div>
  );
}
