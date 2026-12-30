'use client';

import { engineLabels, usePlatformsOnce } from '@/components/prompts/platform-confirm';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useFormatter, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Link } from '@/i18n/navigation';
import {
  trackFanoutQuery,
  classifyFanoutIntents,
  type QueryFanoutData,
  type FanoutSubQuery,
} from '@/lib/actions/fanout';
import { noteExport } from '@/lib/activity-log/note-transfer';
import { readQueryFanout } from '@/lib/prompts-reads';
import { INTENT_LABELS, INTENT_COLORS } from '@/config/intent-labels';
import type { PromptRange } from '@/config/prompt-options';
import { PlatformsCell } from '@/components/citations/source-cells';
import { cn } from '@/lib/utils';
import { CardImage } from '@/components/card-image';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Input } from '@/components/ui/input';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Check, ChevronRight, Plus, Loader2, Search } from 'lucide-react';
import {
  SHORT_PAGE_SIZE_OPTIONS,
  TablePager,
  usePageSize,
  usePagination,
} from '@/components/table-pager';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import { useTopicFirstDialog } from '@/components/prompts/topic-first';
import { useWaitingForSpotToast } from '@/components/prompts/waiting-for-spot';
import { PromptRoomLeft, usePromptRoom } from '@/components/prompts/prompt-room';
import { isNoTopics } from '@/lib/topics-required';
import { toCsv } from '@/lib/csv';
import { exportFileName } from '@/lib/white-label/export-name';
import { useBrandStore } from '@/stores/use-brand-store';
import {
  FanoutEngineNotices,
  FanoutEngineStrip,
  FanoutInfo,
  PromptEnginesCell,
  platformLabel,
} from './_fanout-engines';
import { FanoutWords } from './_fanout-words';
import { PromptsExportButton } from './_prompts-header';

type View = 'frequency' | 'by-prompt';

interface PromptGroup {
  prompt: { id: string; text: string };
  subQueries: FanoutSubQuery[];
  /** Tracked answers for this prompt in the window (the coverage denominator). */
  totalRuns: number;
  /** Of those, how many triggered at least one live search. */
  runsWithFanout: number;
  /** Platforms that answered it, and those whose answers shared searches. */
  platforms: string[];
  fanoutPlatforms: string[];
}

type QueryFanoutTabProps = {
  brandId: string;
  /** Window shared with the rest of the Prompts page (#686). */
  range: PromptRange | null;
  rangeLabel: string;
  onTracked?: () => void | Promise<void>;
  /** "Add a topic" on a brand without one: the page's Topics tab, with Add Topic open. */
  onAddTopic?: () => void;
  /** The Prompts header's slot for a tab's own buttons: Export CSV goes there. */
  actionsSlot?: HTMLElement | null;
  /** The range preset's name, for the export's file name (24h, 7d, custom…). */
  rangePreset?: string;
  /** The page's period (24h … Custom), in the card by its views (owner, 24 Dec 2026). */
  dateRange?: React.ReactNode;
};

export const FANOUT_EXPORT_HEADERS = [
  'sub_query',
  'platforms',
  'times_searched',
  'sourced_prompt_count',
  'sourced_prompts',
  'intent',
  'tracked',
];

/**
 * The export's rows: every sub-query the list holds under its current
 * filters (range, engine chip, search), not just the page on screen. Intent
 * is the one classified so far; one still on its way is left blank.
 */
export function fanoutExportRows(
  subQueries: readonly FanoutSubQuery[],
  intents: Record<string, string>,
): Record<string, string | number>[] {
  return subQueries.map((sq) => {
    const intent = intents[intentKey(sq.query)];
    return {
      sub_query: sq.query,
      platforms: sq.engines.map(platformLabel).join('; '),
      times_searched: sq.timesSearched,
      sourced_prompt_count: sq.sourcedPrompts.length,
      sourced_prompts: sq.sourcedPrompts.map((p) => p.text).join(' | '),
      intent: intent ? (INTENT_LABELS[intent] ?? intent) : '',
      tracked: sq.tracked ? 'yes' : 'no',
    };
  });
}

/**
 * Background intent-classification batch size (#431). One request per chunk:
 * a chunk of 20 cold queries is at most ~4 LLM waves on the server
 * (concurrency 6), comfortably inside the action's 20s fetch timeout —
 * classifying the whole observed set in one request was not (120 cold
 * queries ≈ 40s+, aborted, badges never arrived that session).
 */
const INTENT_CHUNK_SIZE = 20;

/**
 * How many of the most searched are classified ahead of being looked at. A
 * large brand has tens of thousands of searches a week, a request per twenty
 * of them; the rest are classified as their page or prompt is opened.
 */
const INTENTS_AHEAD = 200;

/** A range read earlier is shown again as it was, without a new read, for this long. */
const RANGE_KEPT_MS = 5 * 60_000;

/**
 * A sub-query as the server keys its intent (normalizeIntentQuery, #333):
 * whitespace collapsed, trimmed, lower-cased, at most 512 characters. A
 * lower-case-only key missed a query with doubled spaces.
 */
export function intentKey(query: string): string {
  return query.replace(/\s+/g, ' ').trim().toLowerCase().slice(0, 512);
}

/** The rows a list opens with; people can pick more, kept in this browser. */
const FANOUT_PAGE_SIZE = 10;

/**
 * Server-action failures reach the client with Next's production-masked
 * message ("An error occurred in the Server Components render… A digest
 * property is included…"), which is meaningless to users (#427). Surface the
 * real message only when it survived; otherwise fall back to a friendly one.
 */
function userErrorMessage(err: unknown, fallback: string): string {
  if (
    err instanceof Error &&
    err.message &&
    !/^An error occurred in the Server/i.test(err.message)
  ) {
    return err.message;
  }
  return fallback;
}

export function QueryFanoutTab({
  brandId,
  range,
  rangeLabel,
  onTracked,
  onAddTopic,
  actionsSlot = null,
  rangePreset = 'range',
  dateRange = null,
}: QueryFanoutTabProps) {
  const [data, setData] = useState<QueryFanoutData | null>(null);
  // Which brand and range `data` holds; another one is on its way while they differ.
  const [shown, setShown] = useState<{ brandId: string; range: PromptRange | null } | null>(null);
  const [addingKey, setAddingKey] = useState<string | null>(null);
  // Intent is keyed by the lower-cased sub-query (matches the server cache key).
  const [intents, setIntents] = useState<Record<string, string>>({});
  const [view, setView] = useState<View>('by-prompt');
  const [searchText, setSearchText] = useState('');
  // The engine chip picked above the lists; null shows every engine.
  const [engine, setEngine] = useState<string | null>(null);
  // A read-only workspace (plan not active): Track opens the upgrade dialog
  // instead, and the intents (an AI call the API refuses then) aren't asked.
  const { guard, isLocked } = useUpgradeGate();
  const t = useTranslations('prompts.fanout');
  // The words for the platforms kept, shared with Prompt Suggestions.
  const tPicks = useTranslations('prompts.suggestions.firstPrompts');
  const format = useFormatter();
  const tHeader = useTranslations('prompts.header');
  const tActions = useTranslations('readOnly.actions');
  const brandSlug = useBrandStore(
    (s) => s.brands.find((brand) => brand.id === brandId)?.slug ?? null,
  );
  // A brand with no topic yet: Track asks for one first.
  const topicFirst = useTopicFirstDialog({ onAddTopic });
  const showWaiting = useWaitingForSpotToast();
  // The plan's prompt locations left, read once for the tab and again after a
  // Track: each + uses one, past them it's saved waiting (UX-01).
  const room = usePromptRoom(brandId);

  // Mirror of `intents` for the async classification chain (avoids stale
  // closures), plus a run counter so a reload/brand switch/unmount cancels
  // the previous chain instead of racing it.
  const intentsRef = useRef<Record<string, string>>({});
  const intentRunRef = useRef(0);
  // The ranges read so far, by brand and preset, and the read last asked for.
  const readsRef = useRef(new Map<string, { at: number; data: QueryFanoutData }>());
  const loadRunRef = useRef(0);

  // The first read of a brand has nothing to show yet. A new range keeps the
  // last one's rows in place, dimmed, until its own arrive: the page used to
  // fold up and unfold at every switch.
  const loading = shown?.brandId !== brandId;
  const refreshing = !loading && shown?.range !== range;

  const filteredSubQueries = useMemo<FanoutSubQuery[]>(() => {
    if (!data) return [];
    const lower = searchText.toLowerCase();
    return data.subQueries.filter(
      (sq) =>
        (!engine || sq.engines.includes(engine)) &&
        (!searchText || sq.query.toLowerCase().includes(lower)),
    );
  }, [data, searchText, engine]);

  // Both views' rows per page.
  const [pageSize, setPageSize] = usePageSize(
    'ansvisor.fanouts.pageSize',
    FANOUT_PAGE_SIZE,
    SHORT_PAGE_SIZE_OPTIONS,
  );

  // Shared pager for the HighFrequencyView — reset whenever brandId, view, the engine or the search term changes.
  const pager = usePagination(
    filteredSubQueries.length,
    // resetKey: changing brand, switching away from/back to frequency view, picking an engine or typing a search term resets to page 0
    `${brandId}::${view}::${engine}::${searchText}::${pageSize}`,
    pageSize,
  );

  /**
   * Classify intents progressively (#431): the visible page's queries first
   * (the list is frequency-sorted, which is exactly page order), then the
   * rest in background chunks, merging each chunk into state as it resolves.
   * Never awaited by the table load — badges fill in; rows never wait.
   */
  const classifyProgressively = useCallback(async (queries: string[]) => {
    const run = ++intentRunRef.current;
    const pending = queries.filter((q) => !(intentKey(q) in intentsRef.current));
    if (pending.length === 0) return;

    const chunks: string[][] = [pending.slice(0, FANOUT_PAGE_SIZE)];
    for (let i = FANOUT_PAGE_SIZE; i < pending.length; i += INTENT_CHUNK_SIZE) {
      chunks.push(pending.slice(i, i + INTENT_CHUNK_SIZE));
    }

    // A failed or timed-out chunk is asked once more at the end: the server
    // keeps what it classified meanwhile, so the second ask is mostly cached.
    const failed: string[][] = [];
    for (const [pass, list] of [
      [0, chunks],
      [1, failed],
    ] as const) {
      for (const chunk of list) {
        if (intentRunRef.current !== run) return;
        try {
          const map = await classifyFanoutIntents(chunk);
          if (intentRunRef.current !== run) return;
          intentsRef.current = { ...intentsRef.current, ...map };
          setIntents(intentsRef.current);
        } catch {
          // Its rows keep the "—" placeholder; the next chunk still gets its shot.
          if (pass === 0) failed.push(chunk);
        }
      }
    }
  }, []);

  /**
   * A prompt opened in By prompt: its sub-queries go first, apart from the
   * background run (which follows the High frequency order), so the rows on
   * screen fill in at once.
   */
  const classifyOpened = useCallback(async (queries: string[]) => {
    const pending = queries.filter((q) => !(intentKey(q) in intentsRef.current));
    for (let i = 0; i < pending.length; i += INTENT_CHUNK_SIZE) {
      try {
        const map = await classifyFanoutIntents(pending.slice(i, i + INTENT_CHUNK_SIZE));
        intentsRef.current = { ...intentsRef.current, ...map };
        setIntents(intentsRef.current);
      } catch {
        // Its rows keep the "—"; opened again, they are asked again.
      }
    }
  }, []);

  const load = useCallback(
    async (options?: { fresh?: boolean }) => {
      const run = ++loadRunRef.current;
      const key = `${brandId}|${rangePreset}|${rangePreset === 'custom' ? `${range?.from}|${range?.to}` : ''}`;
      const show = (result: QueryFanoutData) => {
        setData(result);
        setShown({ brandId, range });
        if (!isLocked)
          void classifyProgressively(result.subQueries.slice(0, INTENTS_AHEAD).map((s) => s.query));
      };
      // After a Track every range has changed.
      if (options?.fresh) readsRef.current.clear();
      const kept = readsRef.current.get(key);
      if (kept && Date.now() - kept.at < RANGE_KEPT_MS) return show(kept.data);
      try {
        const result = await readQueryFanout(brandId, {
          days: range?.days,
          from: range?.from,
          to: range?.to,
          fresh: options?.fresh,
        });
        if (loadRunRef.current !== run) return;
        readsRef.current.set(key, { at: Date.now(), data: result });
        show(result);
      } catch (err) {
        if (loadRunRef.current !== run) return;
        console.error('[fanout] load failed', err);
        toast.error(t('loadFailed'));
        // A refresh after a Track keeps what is on screen.
        if (options?.fresh) return;
        setData({
          subQueries: [],
          totalObserved: 0,
          promptCoverage: [],
          engines: [],
          truncated: false,
        });
        setShown({ brandId, range });
      }
    },
    [brandId, range, rangePreset, classifyProgressively, isLocked, t],
  );

  useEffect(() => {
    void load();
    // Cancel the in-flight read and classification chain on unmount/brand switch.
    return () => {
      loadRunRef.current += 1;
      intentRunRef.current += 1;
    };
  }, [load]);

  useEffect(() => {
    setSearchText('');
    setEngine(null);
  }, [brandId, range]);

  useEffect(() => {
    setSearchText('');
  }, [view]);

  // Seed from the server's coverage list so every prompt with a run in the
  // window gets a row — including the ones the engines never searched for,
  // which the sub-query → prompts inversion alone can't produce. Then invert
  // sub-query → prompts to hang each prompt's observed fan-out off its row.
  const byPrompt = useMemo<PromptGroup[]>(() => {
    if (!data) return [];
    const map = new Map<string, PromptGroup>();
    for (const c of data.promptCoverage) {
      map.set(c.id, {
        prompt: { id: c.id, text: c.text },
        subQueries: [],
        totalRuns: c.totalRuns,
        runsWithFanout: c.runsWithFanout,
        platforms: c.platforms,
        fanoutPlatforms: c.fanoutPlatforms,
      });
    }
    for (const sq of data.subQueries) {
      for (const p of sq.sourcedPrompts) {
        // Defensive: a sourced prompt should always have a coverage entry.
        if (!map.has(p.id)) {
          map.set(p.id, {
            prompt: p,
            subQueries: [],
            totalRuns: 0,
            runsWithFanout: 0,
            platforms: [],
            fanoutPlatforms: [],
          });
        }
        map.get(p.id)!.subQueries.push(sq);
      }
    }
    // Text is the final key so the order is fully determined: without it, rows
    // tied on both counts could reshuffle between renders and appear to jump
    // pages. The server hands `promptCoverage` over unsorted by design.
    return [...map.values()].sort(
      (a, b) =>
        b.subQueries.length - a.subQueries.length ||
        b.totalRuns - a.totalRuns ||
        a.prompt.text.localeCompare(b.prompt.text),
    );
  }, [data]);

  const filteredByPrompt = useMemo<PromptGroup[]>(() => {
    const lower = searchText.toLowerCase();
    const groups = searchText
      ? byPrompt.filter((group) => group.prompt.text.toLowerCase().includes(lower))
      : byPrompt;
    if (!engine) return groups;
    // With an engine picked, a prompt shows that engine's searches only, and
    // a prompt it shared none for drops out.
    return groups
      .map((group) => ({
        ...group,
        subQueries: group.subQueries.filter((sq) => sq.engines.includes(engine)),
      }))
      .filter((group) => group.subQueries.length > 0);
  }, [byPrompt, searchText, engine]);

  // The By-prompt list now covers every tracked prompt with a run in the
  // window, not just those with observed fan-out, so it needs its own pager.
  const byPromptPager = usePagination(
    filteredByPrompt.length,
    `${brandId}::${view}::${engine}::${searchText}::${pageSize}`,
    pageSize,
  );

  // The High frequency page on screen, for the ones past those classified
  // ahead; a moment later, so typing a search doesn't ask at every letter. Of
  // a long page only its first ones, as many as are classified ahead.
  useEffect(() => {
    if (isLocked || loading || view !== 'frequency') return;
    const rows = filteredSubQueries
      .slice(pager.start, Math.min(pager.end, pager.start + INTENTS_AHEAD))
      .map((sq) => sq.query);
    const timer = setTimeout(() => void classifyOpened(rows), 600);
    return () => clearTimeout(timer);
  }, [isLocked, loading, view, filteredSubQueries, pager.start, pager.end, classifyOpened]);

  // Asked with the first search tracked, kept for the next ones.
  const once = usePlatformsOnce(brandId);
  async function handleTrack(query: string) {
    // The platforms first (owner, 2026-12-23): nothing starts until picked.
    const engines = await once.pick(1);
    if (!engines) return;
    setAddingKey(query.toLowerCase());
    try {
      const result = await trackFanoutQuery(brandId, query, engines);
      if ('error' in result) {
        if (isNoTopics(result)) topicFirst.show();
        else toast.error(result.error);
        return;
      }
      if (!showWaiting('fanout', 0, result.waiting ? 1 : 0)) {
        toast.success(t('tracked'), {
          description: tPicks('platforms', {
            platforms: format.list(engineLabels(engines), { type: 'conjunction' }),
          }),
          action: { label: tPicks('change'), onClick: () => void once.change() },
        });
      }
      room.reload();
      setData((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          subQueries: prev.subQueries.map((sq) => {
            if (sq.query.toLowerCase() === query.toLowerCase()) {
              return {
                ...sq,
                tracked: true,
                trackedPromptId: result.promptId,
              };
            }
            return sq;
          }),
        };
      });
      await load({ fresh: true });
      await onTracked?.();
    } catch (err) {
      console.error('[fanout] track failed', err);
      toast.error(userErrorMessage(err, t('trackFailed')));
    } finally {
      setAddingKey(null);
    }
  }

  // Only truly empty when there is nothing to say in EITHER view. Gating on
  // sub-queries alone hid the By-prompt table for any brand whose engines never
  // fan out (ChatGPT-only, say) — which is exactly the brand whose 0 / N rows
  // are the useful answer.
  const isEmpty = !data || (data.subQueries.length === 0 && data.promptCoverage.length === 0);

  // Export CSV: every sub-query under the tab's filters, the High frequency
  // list in full (By prompt shows the same searches, grouped).
  const canExport = !loading && !refreshing && filteredSubQueries.length > 0;
  const handleExportCsv = useCallback(async () => {
    if (!canExport) return;
    const csv = toCsv(fanoutExportRows(filteredSubQueries, intents), FANOUT_EXPORT_HEADERS);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const date = new Date().toISOString().slice(0, 10);
    link.href = url;
    link.download = await exportFileName(
      `${brandSlug ?? 'brand'}_fanouts_${rangePreset}_${date}.csv`,
    );
    link.click();
    URL.revokeObjectURL(url);
    noteExport(brandId, 'fanouts', 'csv', filteredSubQueries.length);
  }, [brandId, brandSlug, canExport, filteredSubQueries, intents, rangePreset]);

  return (
    <div className="space-y-4">
      {actionsSlot &&
        createPortal(
          <PromptsExportButton
            onExport={() => void handleExportCsv()}
            disabled={!canExport}
            reason={t('exportHint')}
          />,
          actionsSlot,
        )}
      {loading ? (
        // The folded Words card's place, so the list doesn't move when it comes.
        <Skeleton className="h-[76px] w-full rounded-xl" data-slot="fanout-words-loading" />
      ) : (
        data && !isEmpty && <FanoutWords brandId={brandId} data={data} />
      )}
      <Card aria-busy={loading || refreshing}>
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-1">
              <CardTitle className="text-sm font-medium">{tHeader('tabs.fanout')}</CardTitle>
              {/* The view's full explanation and where the searches come from, on
                hover or focus; the line under the title says it in short. */}
              <FanoutInfo
                label={t('about')}
                paragraphs={[
                  view === 'by-prompt'
                    ? t('byPromptLong')
                    : t('frequencyLong', { range: rangeLabel }),
                  t('sourceNote'),
                ]}
              />
            </div>
            <div className="flex flex-wrap items-end justify-end gap-2">
              <div className="contents" data-card-image="skip">
                {dateRange}
              </div>
              {(loading || !isEmpty) && (
                <div
                  role="group"
                  aria-label={tHeader('tabs.fanout')}
                  className="flex rounded-md border p-0.5"
                >
                  <button
                    type="button"
                    aria-pressed={view === 'by-prompt'}
                    className={cn(
                      'rounded px-3 py-1 text-xs font-medium transition-colors',
                      view === 'by-prompt'
                        ? 'bg-background text-foreground shadow-sm'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                    onClick={() => setView('by-prompt')}
                  >
                    {t('byPrompt')}
                  </button>
                  <button
                    type="button"
                    aria-pressed={view === 'frequency'}
                    className={cn(
                      'rounded px-3 py-1 text-xs font-medium transition-colors',
                      view === 'frequency'
                        ? 'bg-background text-foreground shadow-sm'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                    onClick={() => setView('frequency')}
                  >
                    {t('highFrequency')}
                  </button>
                </div>
              )}
              {(loading || !isEmpty) && <CardImage card="query-fanouts" />}
            </div>
          </div>
          <p className="text-xs text-muted-foreground" data-fanout-intro>
            {view === 'by-prompt' ? t('byPromptShort') : t('frequencyShort', { range: rangeLabel })}
          </p>
          {(loading || !isEmpty) && <PromptRoomLeft left={room.left} className="block" />}
        </CardHeader>
        <CardContent
          className={cn('transition-opacity', refreshing && 'opacity-60')}
          data-refreshing={refreshing || undefined}
        >
          {!loading && data && data.engines.length > 0 && (
            <div className="mb-4 space-y-2.5">
              <FanoutEngineStrip
                engines={data.engines}
                totalSubQueries={data.totalObserved}
                selected={engine}
                onSelect={setEngine}
              />
              <FanoutEngineNotices engines={data.engines} />
            </div>
          )}
          {loading ? (
            <div className="space-y-2">
              {/* The engine chips, the search box, then a page of rows. */}
              <Skeleton className="h-7 w-2/3" />
              <Skeleton className="h-8 w-60" />
              {Array.from({ length: FANOUT_PAGE_SIZE }).map((_, i) => (
                <Skeleton key={i} className="h-9 w-full" />
              ))}
            </div>
          ) : isEmpty ? (
            <EmptyState />
          ) : view === 'frequency' ? (
            <HighFrequencyView
              subQueries={filteredSubQueries}
              intents={intents}
              addingKey={addingKey}
              full={room.left === 0}
              pager={pager}
              pageSize={pageSize}
              onPageSize={setPageSize}
              rangeLabel={rangeLabel}
              engine={engine}
              onTrack={guard(handleTrack, { action: tActions('trackPrompts') })}
              searchText={searchText}
              onSearchChange={setSearchText}
            />
          ) : (
            <ByPromptView
              groups={filteredByPrompt}
              intents={intents}
              onOpen={isLocked ? undefined : (queries) => void classifyOpened(queries)}
              addingKey={addingKey}
              full={room.left === 0}
              pager={byPromptPager}
              pageSize={pageSize}
              onPageSize={setPageSize}
              rangeLabel={rangeLabel}
              engine={engine}
              onTrack={guard(handleTrack, { action: tActions('trackPrompts') })}
              searchText={searchText}
              onSearchChange={setSearchText}
            />
          )}
          {!loading && data?.truncated && (
            <p className="pt-3 text-[11px] text-muted-foreground">{t('truncated')}</p>
          )}
          {topicFirst.dialog}
        </CardContent>
      </Card>
    </div>
  );
}

function EmptyState() {
  const t = useTranslations('prompts.fanout');
  return (
    <div className="flex flex-col items-center gap-2 py-12 text-center">
      <Search className="h-8 w-8 text-muted-foreground/50" />
      <p className="text-sm font-medium">{t('emptyTitle')}</p>
      <p className="max-w-md text-xs text-muted-foreground">{t('emptyBody')}</p>
    </div>
  );
}

/** An engine is picked and shared nothing in the window. */
function EngineEmptyState({ engine, rangeLabel }: { engine: string; rangeLabel: string }) {
  const t = useTranslations('prompts.fanout');
  const label = platformLabel(engine);
  return (
    <div className="flex flex-col items-center gap-2 py-12 text-center">
      <Search className="h-8 w-8 text-muted-foreground/50" />
      <p className="text-sm font-medium">
        {t('engineEmptyTitle', { engine: label, range: rangeLabel })}
      </p>
      <p className="max-w-md text-xs text-muted-foreground">
        {t('engineEmptyBody', { engine: label })}
      </p>
    </div>
  );
}

/** Zero-row state for a filtered list — the search matched nothing. */
function NoMatches({ label }: { label: string }) {
  return (
    <div className="flex flex-col items-center gap-2 py-12 text-center">
      <Search className="h-8 w-8 text-muted-foreground/50" />
      <p className="text-sm font-medium">{label}</p>
    </div>
  );
}

function HighFrequencyView({
  subQueries,
  intents,
  addingKey,
  full,
  pager,
  pageSize,
  onPageSize,
  rangeLabel,
  engine,
  onTrack,
  searchText,
  onSearchChange,
}: {
  subQueries: FanoutSubQuery[];
  intents: Record<string, string>;
  addingKey: string | null;
  /** The plan's prompt locations are all in use: a + saves it waiting. */
  full: boolean;
  pager: ReturnType<typeof usePagination>;
  pageSize: number;
  onPageSize: (size: number) => void;
  rangeLabel: string;
  engine: string | null;
  onTrack: (query: string) => void;
  searchText: string;
  onSearchChange: (text: string) => void;
}) {
  const t = useTranslations('prompts.fanout');
  const tVolumes = useTranslations('prompts.volumeInsights');
  const pageRows = subQueries.slice(pager.start, pager.end);

  return (
    // A container, so the sourced-prompt chips narrow with the card.
    <div className="@container space-y-4">
      <FanoutSearchInput
        value={searchText}
        onChange={onSearchChange}
        placeholder={t('searchSubQueries')}
      />
      {subQueries.length === 0 ? (
        // Unfiltered and still empty means nothing fanned out at all — the tab
        // no longer gates on that, so this view has to explain it itself.
        searchText ? (
          <NoMatches label={t('noSubQueryMatch')} />
        ) : engine ? (
          <EngineEmptyState engine={engine} rangeLabel={rangeLabel} />
        ) : (
          <EmptyState />
        )
      ) : (
        <>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('columns.subQuery')}</TableHead>
                <TableHead className="w-[160px]">{t('columns.engine')}</TableHead>
                <TableHead className="w-[120px] text-end whitespace-normal">
                  {t('columns.timesSearched')}
                </TableHead>
                <TableHead className="w-[220px]">{t('columns.sourcedPrompts')}</TableHead>
                <TableHead className="w-[130px]">{tVolumes('intent')}</TableHead>
                <TableHead className="w-[64px] text-end">{t('columns.track')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {pageRows.map((sq) => {
                const key = sq.query.toLowerCase();
                return (
                  <TableRow key={key} data-guide="fanout-row">
                    <TableCell className={TEXT_CELL}>{sq.query}</TableCell>
                    <TableCell>
                      <PlatformsCell models={sq.engines} />
                    </TableCell>
                    <TableCell className="text-end tabular-nums">{sq.timesSearched}</TableCell>
                    <TableCell>
                      <SourcedPrompts prompts={sq.sourcedPrompts} />
                    </TableCell>
                    <TableCell>
                      <IntentBadge intent={intents[intentKey(sq.query)]} />
                    </TableCell>
                    <TableCell className="text-end">
                      <TrackCell sq={sq} adding={addingKey === key} full={full} onTrack={onTrack} />
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
          <TablePager
            page={pager.page}
            totalPages={pager.totalPages}
            total={subQueries.length}
            start={pager.start}
            end={pager.end}
            onPage={pager.setPage}
            pageSize={pageSize}
            onPageSize={onPageSize}
            pageSizes={SHORT_PAGE_SIZE_OPTIONS}
          />
        </>
      )}
    </div>
  );
}

function FanoutSearchInput({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (text: string) => void;
  placeholder: string;
}) {
  return (
    <div className="relative w-60" data-card-image="skip">
      <Search className="absolute start-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
      <Input
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="ps-8 h-8 text-xs"
      />
    </div>
  );
}

function ByPromptView({
  groups,
  intents,
  addingKey,
  full,
  pager,
  pageSize,
  onPageSize,
  rangeLabel,
  engine,
  onTrack,
  searchText,
  onSearchChange,
  onOpen,
}: {
  groups: PromptGroup[];
  intents: Record<string, string>;
  /** A prompt opened: its sub-queries' intents are asked first. */
  onOpen?: (queries: string[]) => void;
  addingKey: string | null;
  /** The plan's prompt locations are all in use: a + saves it waiting. */
  full: boolean;
  pager: ReturnType<typeof usePagination>;
  pageSize: number;
  onPageSize: (size: number) => void;
  rangeLabel: string;
  engine: string | null;
  onTrack: (query: string) => void;
  searchText: string;
  onSearchChange: (text: string) => void;
}) {
  const t = useTranslations('prompts.fanout');
  const tVolumes = useTranslations('prompts.volumeInsights');
  const tCommon = useTranslations('common');
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const pageRows = groups.slice(pager.start, pager.end);

  function toggle(id: string) {
    const opening = !expanded.has(id);
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    if (opening && onOpen) {
      const group = groups.find((g) => g.prompt.id === id);
      if (group) onOpen(group.subQueries.map((sq) => sq.query));
    }
  }

  return (
    <div className="space-y-4">
      <FanoutSearchInput
        value={searchText}
        onChange={onSearchChange}
        placeholder={tCommon('searchPrompts')}
      />
      {groups.length === 0 ? (
        searchText ? (
          <NoMatches label={t('noPromptMatch')} />
        ) : engine ? (
          <EngineEmptyState engine={engine} rangeLabel={rangeLabel} />
        ) : (
          <NoMatches label={t('noAnswersInRange', { range: rangeLabel })} />
        )
      ) : (
        <>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-[28px]">
                  <span className="sr-only">{t('toggleColumn')}</span>
                </TableHead>
                <TableHead>{tCommon('prompt')}</TableHead>
                <TableHead className="w-[150px]" title={t('enginesLegend')}>
                  {t('engines')}
                </TableHead>
                <TableHead className="w-[170px] text-end whitespace-normal">
                  {t('columns.answersWithFanout')}
                </TableHead>
                <TableHead className="w-[110px] text-end whitespace-normal">
                  {t('columns.subQueries')}
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {pageRows.map(
                ({ prompt, subQueries, totalRuns, runsWithFanout, platforms, fanoutPlatforms }) => {
                  // Nothing fanned out — there is no panel to open, so the row
                  // stays inert rather than expanding into an empty box.
                  const expandable = subQueries.length > 0;
                  const isOpen = expandable && expanded.has(prompt.id);
                  return (
                    <Fragment key={prompt.id}>
                      <TableRow
                        data-guide="fanout-row"
                        className={cn(expandable && 'cursor-pointer select-none')}
                        onClick={expandable ? () => toggle(prompt.id) : undefined}
                      >
                        <TableCell className="pe-0">
                          {expandable && (
                            // The whole row is clickable for the mouse, but a
                            // <tr> can't carry button semantics without breaking
                            // the table for screen readers — so the toggle itself
                            // is the real, focusable control.
                            <button
                              type="button"
                              aria-expanded={isOpen}
                              aria-label={t(isOpen ? 'hideFanout' : 'showFanout', {
                                prompt: prompt.text,
                              })}
                              className="flex items-center rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                              onClick={(e) => {
                                e.stopPropagation();
                                toggle(prompt.id);
                              }}
                            >
                              <ChevronRight
                                className={cn(
                                  'h-4 w-4 text-muted-foreground transition-transform duration-150',
                                  isOpen && 'rotate-90',
                                )}
                              />
                            </button>
                          )}
                        </TableCell>
                        <TableCell className={TEXT_CELL}>{prompt.text}</TableCell>
                        <TableCell>
                          <PromptEnginesCell
                            platforms={platforms}
                            fanoutPlatforms={fanoutPlatforms}
                          />
                        </TableCell>
                        <TableCell className="text-end">
                          <FanoutCoverageCell
                            totalRuns={totalRuns}
                            runsWithFanout={runsWithFanout}
                          />
                        </TableCell>
                        <TableCell className="text-end">
                          <Badge variant="secondary" className="tabular-nums text-[10px]">
                            {subQueries.length}
                          </Badge>
                        </TableCell>
                      </TableRow>
                      {isOpen && (
                        <TableRow key={`${prompt.id}-expanded`} className="hover:bg-transparent">
                          <TableCell />
                          <TableCell colSpan={4} className="pb-3 pt-0">
                            <div className="rounded-md border">
                              <Table>
                                <TableHeader>
                                  <TableRow>
                                    <TableHead>{t('columns.subQuery')}</TableHead>
                                    <TableHead className="w-[160px]">
                                      {t('columns.engine')}
                                    </TableHead>
                                    <TableHead className="w-[120px] text-end whitespace-normal">
                                      {t('columns.timesSearched')}
                                    </TableHead>
                                    <TableHead className="w-[130px] ps-6">
                                      {tVolumes('intent')}
                                    </TableHead>
                                    <TableHead className="w-[64px] text-end">
                                      {t('columns.track')}
                                    </TableHead>
                                  </TableRow>
                                </TableHeader>
                                <TableBody>
                                  {subQueries.map((sq) => {
                                    const key = sq.query.toLowerCase();
                                    return (
                                      <TableRow key={key} className="align-middle">
                                        <TableCell className={cn(TEXT_CELL, 'align-middle')}>
                                          {sq.query}
                                        </TableCell>
                                        <TableCell className="align-middle">
                                          <PlatformsCell models={sq.engines} />
                                        </TableCell>
                                        <TableCell className="align-middle text-end tabular-nums">
                                          {sq.timesSearched}
                                        </TableCell>
                                        <TableCell className="align-middle ps-6">
                                          <IntentBadge intent={intents[intentKey(sq.query)]} />
                                        </TableCell>
                                        <TableCell className="align-middle text-end">
                                          <TrackCell
                                            sq={sq}
                                            adding={addingKey === key}
                                            full={full}
                                            onTrack={onTrack}
                                          />
                                        </TableCell>
                                      </TableRow>
                                    );
                                  })}
                                </TableBody>
                              </Table>
                            </div>
                          </TableCell>
                        </TableRow>
                      )}
                    </Fragment>
                  );
                },
              )}
            </TableBody>
          </Table>
          <TablePager
            page={pager.page}
            totalPages={pager.totalPages}
            total={groups.length}
            start={pager.start}
            end={pager.end}
            onPage={pager.setPage}
            pageSize={pageSize}
            onPageSize={onPageSize}
            pageSizes={SHORT_PAGE_SIZE_OPTIONS}
          />
        </>
      )}
    </div>
  );
}

/**
 * A prompt's or sub-query's text: it wraps by words. Table cells don't wrap
 * on their own, so with the sidebar and Chat open a long prompt pushed the
 * table past the card and hid the numbers (owner, 24 Dec 2026). A long token
 * such as "site:developers.google.com/search/docs" may break inside itself;
 * the 9rem floor keeps ordinary words whole.
 */
const TEXT_CELL = 'min-w-36 font-medium whitespace-normal wrap-anywhere';

function TrackCell({
  sq,
  adding,
  full,
  onTrack,
}: {
  sq: FanoutSubQuery;
  adding: boolean;
  full: boolean;
  onTrack: (query: string) => void;
}) {
  const t = useTranslations('prompts.fanout');
  const tRoom = useTranslations('prompts.room');
  if (sq.tracked) {
    return (
      <Badge
        variant="outline"
        className="gap-1 text-[10px] text-emerald-600 dark:text-emerald-400"
        render={
          sq.trackedPromptId ? (
            <Link href={`/dashboard/prompts/${sq.trackedPromptId}`} />
          ) : undefined
        }
      >
        <Check className="h-3 w-3" />
        {t('trackedBadge')}
      </Badge>
    );
  }

  return (
    <Button
      variant="ghost"
      size="icon"
      className="h-7 w-7"
      disabled={adding}
      onClick={(e) => {
        e.stopPropagation();
        onTrack(sq.query);
      }}
      aria-label={t('trackQuery', { query: sq.query })}
      data-guide="track-search"
      // A full plan: said before the click that it's saved waiting.
      title={full ? tRoom('savedWaiting') : undefined}
    >
      {adding ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
    </Button>
  );
}

function SourcedPrompts({ prompts }: { prompts: { id: string; text: string }[] }) {
  if (prompts.length === 0) {
    return <span className="text-xs text-muted-foreground">—</span>;
  }
  const shown = prompts.slice(0, 2);
  const rest = prompts.slice(2);
  return (
    <div className="flex flex-wrap items-center gap-1">
      {shown.map((p) => (
        <Link
          key={p.id}
          href={`/dashboard/prompts/${p.id}`}
          title={p.text}
          className="max-w-28 truncate rounded bg-muted @3xl:max-w-[160px] px-1.5 py-0.5 text-[11px] text-muted-foreground hover:text-foreground"
        >
          {p.text}
        </Link>
      ))}
      {rest.length > 0 && (
        <span
          className="text-[11px] text-muted-foreground"
          title={rest.map((p) => p.text).join('\n')}
        >
          +{rest.length}
        </span>
      )}
    </div>
  );
}

/**
 * How much of a prompt's tracked volume actually triggered a live search.
 * Without the denominator "8 sub-queries" is unreadable: 8 out of 10 answers is
 * a prompt the engines research every time; 8 out of 500 is one they don't.
 */
function FanoutCoverageCell({
  totalRuns,
  runsWithFanout,
}: {
  totalRuns: number;
  runsWithFanout: number;
}) {
  const t = useTranslations('prompts.fanout');
  if (totalRuns === 0) return <span className="text-xs text-muted-foreground">—</span>;

  const pct = (runsWithFanout / totalRuns) * 100;
  // Rounding must not overstate the extremes in either direction: a real but
  // tiny signal isn't "0%", and 199/200 isn't the complete coverage "100%"
  // would claim.
  const label = pct > 0 && pct < 1 ? '<1%' : pct > 99 && pct < 100 ? '>99%' : `${Math.round(pct)}%`;

  return (
    <span
      className="text-xs text-muted-foreground tabular-nums"
      title={t('coverageTooltip', { total: totalRuns, withFanout: runsWithFanout })}
    >
      {runsWithFanout} / {totalRuns} · {label}
    </span>
  );
}

function IntentBadge({ intent }: { intent?: string }) {
  const t = useTranslations('prompts.intent');
  // Intents load on-demand (async, cached server-side); show a placeholder
  // until this row's classification resolves.
  if (!intent) return <span className="text-xs text-muted-foreground">—</span>;

  return (
    <Badge
      variant="outline"
      className={cn('text-[10px] whitespace-nowrap', INTENT_COLORS[intent] ?? '')}
    >
      {INTENT_LABELS[intent] ? t(intent) : intent}
    </Badge>
  );
}
