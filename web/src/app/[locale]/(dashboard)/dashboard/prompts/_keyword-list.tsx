'use client';

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Loader2, Plus, Search, Sparkles, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import { TablePager } from '@/components/table-pager';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useAiUsage } from '@/components/providers/ai-usage-provider';
import {
  listBrandKeywords,
  removeBrandKeywords,
  writePickedKeywords,
  type ImportKeyword,
  type ImportKeywords,
  type KeywordState,
} from '@/lib/actions/keyword-imports';
import { NO_ANSWER } from '@/lib/api-failure';
import { formatNumber } from '@/lib/format';
import {
  KEYWORDS_PAGE,
  MAX_PICKS,
  PER_PICK,
  PROMPT_LENGTHS,
  roundEstimate,
  sharePicks,
  type PerPick,
  type PromptLength,
} from '@/lib/prompts/keyword-spread';
import { Choice, UsageLine, useImportFailure } from './_keyword-groups';
import { PromptRulesLine } from './_prompt-rules';
import { WritingLimitLine } from './_writing-limit';

/**
 * The brand's keywords, over every list it sent: how many are used and how
 * many wait, more added (`onAdd`), some taken out, and prompts written for the
 * ones ticked, used ones too, which a round of groups leaves out. The list is
 * read from the API a page at a time; the ones ticked stay ticked through
 * searches and pages. With no keyword yet it says so (`onEmpty`).
 */

const STATES: KeywordState[] = ['all', 'unused', 'used'];
/** How long typing rests before the list is read. */
const SEARCH_MS = 300;
/** From this many prompts a keyword they are written from several angles. */
const MANY = 10;

type Read = { state: 'loading' } | { state: 'unread' } | ({ state: 'read' } & ImportKeywords);

export function KeywordListStep({
  brandId,
  onAdd,
  onEmpty,
  onClose,
  onWriting,
}: {
  brandId: string;
  onAdd: () => void;
  onEmpty: () => void;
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
  const [page, setPage] = useState(0);
  const [reads, setReads] = useState(0);
  const [picked, setPicked] = useState<string[]>([]);
  const [per, setPer] = useState<PerPick>(5);
  const [length, setLength] = useState<PromptLength>('mix');
  const [busy, setBusy] = useState<'write' | 'remove' | null>(null);
  const first = useRef(true);
  const empty = useRef(onEmpty);
  useEffect(() => {
    empty.current = onEmpty;
  }, [onEmpty]);

  useEffect(() => {
    let stopped = false;
    const load = async () => {
      const result = await listBrandKeywords(brandId, { search, state, page }).catch(() => null);
      if (stopped) return;
      if (result?.ok && result.list.all === 0) {
        empty.current();
        return;
      }
      // The page's last keywords went: back to the one before it.
      if (result?.ok && result.list.keywords.length === 0 && page > 0) {
        setPage(0);
        return;
      }
      setRead(result?.ok ? { state: 'read', ...result.list } : { state: 'unread' });
    };
    const timer = window.setTimeout(load, first.current ? 0 : SEARCH_MS);
    first.current = false;
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [brandId, search, state, page, reads]);

  // The plan's cap, once read: a search that fails keeps it.
  const [cap, setCap] = useState(0);
  if (read.state === 'read' && read.prompts !== cap) setCap(read.prompts);

  const counts = sharePicks(picked.length, per, cap);
  const prompts = counts.reduce((sum, n) => sum + n, 0);
  const full = usage && !usage.unlimited ? usage.estimates?.keywordImport5 : undefined;
  const estimate = full !== undefined && prompts > 0 ? roundEstimate(full, counts, cap) : undefined;

  const list = read.state === 'read' ? read : null;
  const shown = list?.keywords ?? [];
  const pageTicked = shown.length > 0 && shown.every((k) => picked.includes(k.text));
  const togglePage = (on: boolean) =>
    setPicked((prev) => {
      const texts = shown.map((k) => k.text);
      const others = prev.filter((text) => !texts.includes(text));
      return on ? [...others, ...texts].slice(0, MAX_PICKS) : others;
    });
  const toggle = (text: string, on: boolean) =>
    setPicked((prev) => (on ? [...prev, text] : prev.filter((k) => k !== text)));

  const remove = async (texts: string[]) => {
    setBusy('remove');
    const result = await removeBrandKeywords(brandId, texts).catch(() => NO_ANSWER);
    setBusy(null);
    if (!result.ok) {
      failed(result);
      return;
    }
    toast.success(t('pick.removed', { count: result.removed }));
    setPicked((prev) => prev.filter((text) => !texts.includes(text)));
    setReads((n) => n + 1);
  };

  const write = async () => {
    if (!list?.importId) return;
    setBusy('write');
    const keywords = picked.flatMap((text, i) =>
      counts[i] > 0 ? [{ text, prompts: counts[i] }] : [],
    );
    const result = await writePickedKeywords(list.importId, keywords, length).catch(
      () => NO_ANSWER,
    );
    setBusy(null);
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
        <DialogDescription data-slot="keyword-list-counts" className="min-h-5 tabular-nums">
          {list &&
            t('pick.counts', { all: list.all, used: list.used, waiting: list.all - list.used })}
        </DialogDescription>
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
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(0);
            }}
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
          onChange={(next) => {
            setState(next);
            setPage(0);
          }}
        />
        <Button variant="outline" onClick={onAdd} className="gap-1.5" data-action="keywords.add">
          <Plus className="h-3.5 w-3.5" />
          {t('pick.add')}
        </Button>
      </div>

      {list && shown.length > 0 ? (
        <div>
          <label className="flex cursor-pointer items-center gap-3 border-t py-2 text-xs text-muted-foreground">
            <Checkbox
              checked={pageTicked}
              onCheckedChange={(next) => togglePage(next === true)}
              aria-label={t('pick.selectPage')}
            />
            {t('pick.selectPage')}
          </label>
          <ul
            className="max-h-[min(22rem,34dvh)] divide-y overflow-y-auto border-y"
            data-slot="keyword-pick-list"
          >
            {shown.map((k) => {
              const on = picked.includes(k.text);
              return (
                <li key={k.text} className="flex items-center gap-1">
                  <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 py-2 text-sm">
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
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    className="shrink-0 text-muted-foreground"
                    aria-label={t('pick.removeOne', { keyword: k.text })}
                    title={t('pick.remove')}
                    disabled={busy !== null || list.running}
                    onClick={() => void remove([k.text])}
                  >
                    <X className="h-3.5 w-3.5" />
                  </Button>
                </li>
              );
            })}
          </ul>
          <TablePager
            page={page}
            totalPages={Math.ceil(list.total / KEYWORDS_PAGE)}
            total={list.total}
            start={page * KEYWORDS_PAGE}
            end={page * KEYWORDS_PAGE + shown.length}
            onPage={setPage}
          />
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
          {t(per >= MANY ? 'pick.manyHint' : 'pick.fewHint')} {t('pick.description')}
        </p>
      </div>

      {list?.running && (
        <p role="status" className="text-xs text-amber-700 dark:text-amber-400">
          {t('pick.writing')}
        </p>
      )}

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
      <PromptRulesLine brandId={brandId} />
      <WritingLimitLine asked={prompts} read />
      <UsageLine estimate={estimate} />

      <DialogFooter className="sm:items-center">
        {picked.length > 0 ? (
          <>
            <p className="text-sm font-medium sm:me-auto" data-slot="keyword-list-selected">
              {t('pick.selected', { count: picked.length })}
            </p>
            <Button
              variant="outline"
              className="gap-2"
              onClick={() => void remove(picked)}
              disabled={busy !== null || !list || list.running}
              data-action="keywords.remove"
            >
              {busy === 'remove' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Trash2 className="h-3.5 w-3.5" />
              )}
              {t('pick.remove')}
            </Button>
          </>
        ) : (
          <Button variant="outline" onClick={onClose}>
            {t('close')}
          </Button>
        )}
        <Button
          onClick={() => void write()}
          disabled={busy !== null || prompts === 0 || !list?.importId || list.running}
          className="gap-2"
          data-action="suggestions.writePickedKeywords"
        >
          {busy === 'write' ? (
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
