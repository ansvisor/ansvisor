'use client';

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Loader2, Search, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useAiUsage } from '@/components/providers/ai-usage-provider';
import {
  listImportKeywords,
  writePickedKeywords,
  type ImportKeyword,
  type ImportKeywords,
  type KeywordState,
} from '@/lib/actions/keyword-imports';
import { NO_ANSWER } from '@/lib/api-failure';
import { formatNumber } from '@/lib/format';
import {
  MAX_PICKS,
  PER_PICK,
  PROMPT_LENGTHS,
  roundEstimate,
  sharePicks,
  type PerPick,
  type PromptLength,
} from '@/lib/prompts/keyword-spread';
import { Choice, UsageLine, useImportFailure } from './_keyword-groups';

/**
 * Keywords picked from a person's list to have prompts written for, used ones
 * too: a round of groups leaves used keywords out, and here a person takes one
 * again, for up to 100 prompts. The list is read from the API as they search;
 * the ones ticked stay ticked through searches.
 */

const STATES: KeywordState[] = ['all', 'unused', 'used'];
/** How long typing rests before the list is read. */
const SEARCH_MS = 300;
/** From this many prompts a keyword they are written from several angles. */
const MANY = 10;

type Read = { state: 'loading' } | { state: 'unread' } | ({ state: 'read' } & ImportKeywords);

export function KeywordPickStep({
  importId,
  onClose,
  onWriting,
}: {
  importId: string;
  onClose: () => void;
  onWriting: () => void;
}) {
  const t = useTranslations('prompts.suggestions.keywordImport');
  const tSuggestions = useTranslations('prompts.suggestions');
  const failed = useImportFailure();
  const { usage } = useAiUsage();
  const [search, setSearch] = useState('');
  const [state, setState] = useState<KeywordState>('all');
  const [read, setRead] = useState<Read>({ state: 'loading' });
  const [reads, setReads] = useState(0);
  const [picked, setPicked] = useState<string[]>([]);
  const [per, setPer] = useState<PerPick>(10);
  const [length, setLength] = useState<PromptLength>('mix');
  const [busy, setBusy] = useState(false);
  const first = useRef(true);

  useEffect(() => {
    let stopped = false;
    const load = async () => {
      const result = await listImportKeywords(importId, { search, state }).catch(() => null);
      if (stopped) return;
      setRead(result?.ok ? { state: 'read', ...result.list } : { state: 'unread' });
    };
    const timer = window.setTimeout(load, first.current ? 0 : SEARCH_MS);
    first.current = false;
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [importId, search, state, reads]);

  // The plan's cap, once read: a search that fails keeps it.
  const [cap, setCap] = useState(0);
  if (read.state === 'read' && read.prompts !== cap) setCap(read.prompts);

  const counts = sharePicks(picked.length, per, cap);
  const prompts = counts.reduce((sum, n) => sum + n, 0);
  const full = usage && !usage.unlimited ? usage.estimates?.keywordImport5 : undefined;
  const estimate = full !== undefined && prompts > 0 ? roundEstimate(full, counts, cap) : undefined;

  const toggle = (text: string, on: boolean) =>
    setPicked((prev) => (on ? [...prev, text] : prev.filter((k) => k !== text)));

  const write = async () => {
    setBusy(true);
    const keywords = picked.flatMap((text, i) =>
      counts[i] > 0 ? [{ text, prompts: counts[i] }] : [],
    );
    const result = await writePickedKeywords(importId, keywords, length).catch(() => NO_ANSWER);
    setBusy(false);
    if (result.ok) onWriting();
    else failed(result);
  };

  const status = (k: ImportKeyword) => {
    if (k.prompts > 0) return t('pick.written', { count: k.prompts });
    if (k.covered) return t('pick.tracked');
    return k.used ? t('pick.usedRow') : t('pick.unusedRow');
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t('pick.title')}</DialogTitle>
        <DialogDescription>{t('pick.description')}</DialogDescription>
      </DialogHeader>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1 basis-56">
          <Search
            aria-hidden
            className="pointer-events-none absolute start-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            type="search"
            value={search}
            maxLength={200}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('pick.search')}
            aria-label={t('pick.search')}
            className="ps-8"
          />
        </div>
        <Choice
          label={t('pick.show')}
          hideLabel
          options={STATES.map((value) => ({ value, label: t(`pick.states.${value}`) }))}
          value={state}
          onChange={setState}
        />
      </div>

      {read.state === 'read' && read.keywords.length > 0 ? (
        <div>
          <ul
            className="-mx-1 max-h-[min(22rem,34dvh)] divide-y overflow-y-auto border-y px-1"
            data-slot="keyword-pick-list"
          >
            {read.keywords.map((k) => {
              const on = picked.includes(k.text);
              return (
                <li key={k.text}>
                  <label className="flex cursor-pointer items-center gap-3 py-2 text-sm">
                    <Checkbox
                      checked={on}
                      disabled={!on && picked.length >= MAX_PICKS}
                      onCheckedChange={(next) => toggle(k.text, next === true)}
                      aria-label={k.text}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{k.text}</span>
                      <span
                        className={
                          k.used
                            ? 'block text-xs text-emerald-700 dark:text-emerald-400'
                            : 'block text-xs text-muted-foreground'
                        }
                      >
                        {status(k)}
                      </span>
                    </span>
                    {k.volume !== null && (
                      <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                        {t('pick.volume', { volume: formatNumber(k.volume) })}
                      </span>
                    )}
                  </label>
                </li>
              );
            })}
          </ul>
          {read.total > read.keywords.length && (
            <p className="mt-2 text-xs text-muted-foreground">
              {t('pick.shown', {
                shown: formatNumber(read.keywords.length),
                total: formatNumber(read.total),
              })}
            </p>
          )}
        </div>
      ) : (
        <div
          role="status"
          className="flex min-h-24 items-center justify-center gap-2 rounded-lg border p-3 text-sm text-muted-foreground"
        >
          {read.state === 'loading' && <Loader2 className="h-4 w-4 animate-spin" />}
          {read.state === 'read' && t('pick.none')}
          {read.state === 'unread' && (
            <>
              {t('pick.unread')}
              <Button size="sm" variant="outline" onClick={() => setReads((n) => n + 1)}>
                {tSuggestions('retry')}
              </Button>
            </>
          )}
        </div>
      )}

      <div className="space-y-2 rounded-lg border p-3 text-sm">
        <Choice
          label={t('spread.perKeyword')}
          options={PER_PICK.map((value) => ({ value, label: String(value) }))}
          value={per}
          onChange={setPer}
        />
        <Choice
          label={t('spread.length')}
          options={PROMPT_LENGTHS.map((value) => ({ value, label: t(`spread.lengths.${value}`) }))}
          value={length}
          onChange={setLength}
        />
        <p className="text-xs text-muted-foreground">
          {t(per >= MANY ? 'pick.manyHint' : 'pick.fewHint')}
        </p>
      </div>

      {picked.length > 0 && (
        <p className="text-xs text-muted-foreground" data-slot="keyword-pick-sum">
          {picked.length * per > prompts
            ? t('spread.eachNote', {
                keywords: formatNumber(picked.length),
                total: formatNumber(picked.length * per),
                now: formatNumber(prompts),
              })
            : t('pick.sum', { count: picked.length, per })}
        </p>
      )}
      <UsageLine estimate={estimate} />

      <DialogFooter>
        <Button variant="outline" onClick={onClose}>
          {t('close')}
        </Button>
        <Button
          onClick={() => void write()}
          disabled={busy || prompts === 0}
          className="gap-2"
          data-action="suggestions.writePickedKeywords"
        >
          {busy ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Sparkles className="h-3.5 w-3.5" />
          )}
          {t('write', { count: prompts })}
        </Button>
      </DialogFooter>
    </>
  );
}
