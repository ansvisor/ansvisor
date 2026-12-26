'use client';

import { useTranslations } from 'next-intl';
import { ArrowRight } from 'lucide-react';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { InfoTip } from '@/components/settings/info-tip';
import { cn } from '@/lib/utils';
import {
  IMPORT_FIELDS,
  columnExample,
  setColumnField,
  type ColumnMatch,
  type ImportField,
} from '@/lib/tool-import';

/** The select's value for a column that isn't brought. */
const SKIP = 'skip';

/**
 * Bulk import from another tool (#3841): each of the file's columns with an
 * example, and what it holds. What the names say is picked to start with.
 */
export function ImportMatchColumns({
  sheet,
  match,
  onChange,
  disabled = false,
}: {
  sheet: string[][];
  match: ColumnMatch;
  onChange: (match: ColumnMatch) => void;
  disabled?: boolean;
}) {
  const t = useTranslations('prompts.bulkImport.match');
  const items = [...IMPORT_FIELDS, SKIP].map((value) => ({
    value,
    label: t(`fields.${value as ImportField | typeof SKIP}`),
  }));

  return (
    <div data-slot="import-match">
      <p className="mb-1.5 flex items-center gap-1 text-xs font-medium text-muted-foreground">
        {t('title')}
        <InfoTip label={t('title')} text={t('tip')} />
      </p>
      <ul className="max-h-80 divide-y overflow-y-auto rounded-lg border border-foreground/20 bg-card shadow-xs">
        {match.headers.map((header, column) => {
          const name = header.trim() || t('unnamed', { number: column + 1 });
          const example = columnExample(sheet, match, column);
          const field = match.fields[column] ?? SKIP;
          return (
            <li
              key={column}
              className="flex flex-col gap-1.5 px-3 py-2 sm:flex-row sm:items-center sm:gap-3"
            >
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium break-words">{name}</p>
                {example && (
                  <p className="truncate text-xs text-muted-foreground" title={example}>
                    {example}
                  </p>
                )}
              </div>
              <ArrowRight
                className="hidden size-3.5 shrink-0 text-muted-foreground sm:block rtl:rotate-180"
                aria-hidden
              />
              <Select
                items={items}
                value={field}
                onValueChange={(value) =>
                  onChange(
                    setColumnField(
                      match,
                      column,
                      !value || value === SKIP ? null : (value as ImportField),
                    ),
                  )
                }
                disabled={disabled}
              >
                <SelectTrigger
                  aria-label={t('holds', { column: name })}
                  className={cn(
                    'w-full border-foreground/20 bg-card shadow-xs sm:w-48 dark:bg-card',
                    field === SKIP && 'text-muted-foreground',
                  )}
                >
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
            </li>
          );
        })}
      </ul>
    </div>
  );
}
