'use client';

/**
 * Add prompt → Bulk import (PROMPT-005): read an .xlsx or .csv of prompts in
 * the browser (a Prompt column, with optional Topic and Tags columns), or
 * prompts pasted one per line, preview every row (valid, duplicate, error),
 * then import the valid ones in chunks of IMPORT_CHUNK_SIZE, one locked
 * server call each, so a file of 10,000 prompts goes in (scale plan PR 10).
 * A row's own topic wins over the one picked here (none by default); location
 * is set afterwards from each prompt's Edit. When it is done, a summary says
 * what was added, what waits for a spot and what was skipped.
 *
 * "Coming from another tool?" (#3841) reads another AI visibility tool's
 * file, any tool's, the same way: its columns are matched by name and can be
 * corrected (lib/tool-import), and it brings countries and competitors too,
 * never past scores. In brand setup (`onCollect`) nothing is saved here: the
 * rows go to setup's own steps, which save them.
 */

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Info,
  Loader2,
  Upload,
} from 'lucide-react';
import { toast } from 'sonner';
import { useLocale, useTranslations } from 'next-intl';
import { useServerErrorText } from '@/hooks/use-server-error';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { noteTransfer } from '@/lib/activity-log/note-transfer';
import { cn } from '@/lib/utils';
import { toCsv } from '@/lib/csv';
import { formatNumber } from '@/lib/format';
import { importPrompts } from '@/lib/actions/prompt';
import { analyzeNewPrompts } from '@/lib/actions/tracking';
import { createPromptSimilarityIndex, type NearDuplicateMatch } from '@/lib/prompt-similarity';
import { trackSavedWaiting } from '@/components/prompts/waiting-for-spot';
import {
  FILE_HEADERS,
  IMPORT_CHUNK_SIZE,
  MAX_IMPORT_ROWS,
  MAX_PROMPT_LENGTH,
  TEMPLATE_ROWS,
  buildPreview,
  cellsToText,
  chunks,
  parseCsv,
  parsePasted,
  previewRows,
  rowsForCsv,
  waitingRowsOf,
  type ImportRow,
} from '@/lib/prompt-import';
import { IMPORT_TOOLS } from '@/lib/import-tools';
import {
  OTHER_TOOL,
  matchColumns,
  readToolRows,
  type ColumnMatch,
  type ImportField,
  type ToolCompetitor,
} from '@/lib/tool-import';
import { addCompetitors, getCompetitors } from '@/lib/actions/competitor';
import { hasCompetitor } from '@/lib/competitor-list';
import { track } from '@/lib/analytics';
import { SearchSelect } from '@/components/dashboard/search-select';
import { InfoTip } from '@/components/settings/info-tip';
import { ImportMatchColumns } from '@/components/prompts/import-match-columns';
import { ImportCompetitors } from '@/components/prompts/import-competitors';
import { regionLabel } from '@/lib/region';
import type { Topic } from '@/types';
import { SETUP_ACTION_CLASS } from '@/components/onboarding/setup-step';
import { AddChoice } from '@/components/prompts/add-choice';
import { PlatformChips, type PlatformChoice } from '@/components/prompts/platform-chips';
import { TABLE_SURFACE } from '@/components/ui/table-surface';

/** What setup takes from a file: the ticked rows, nothing saved yet. */
export interface CollectedImport {
  prompts: { text: string; topic: string | null; tags: string[]; regions: string[] }[];
  competitors: ToolCompetitor[];
}

interface Props {
  brandId: string;
  /** Left out of a file's competitors: other tools list your own brand among them. */
  brandName?: string;
  /** Prompt texts the brand already tracks, for duplicate detection. */
  existingTexts: string[];
  /** The brand's topics, one of which the batch may take. */
  topics: Topic[];
  /**
   * The plan's platforms and models: all picked to start, shown as chips to
   * drop before importing (owner, 2026-12-23), given to every imported prompt.
   */
  platformChoices: readonly PlatformChoice[];
  modelChoices: readonly PlatformChoice[];
  /** The brand's location, given to every imported prompt. */
  defaultRegion: string;
  /** The plan's tracked-location cap and usage; null when unknown. */
  quota: { maxPrompts: number; used: number; planName: string; planId: string } | null;
  /** Upgrade / Contact us, as the Add prompt limit message shows them. */
  limitActions: React.ReactNode;
  /** Prompts were saved: the list reads them again. */
  onImported: () => void;
  /** The summary's Done: the dialog closes. */
  onDone: () => void;
  /** The tool picked to start with (an IMPORT_TOOLS id); none: your own list. */
  initialTool?: string;
  /**
   * Brand setup: the rows go here instead of being saved. The platforms
   * aren't asked: setup tracks every prompt on the plan's, and says which.
   */
  onCollect?: (collected: CollectedImport) => void;
  /**
   * Setup's import step: lays out the form itself, with its main button
   * (none until something can be added) apart, to stay in view in the bar.
   */
  frame?: (parts: {
    form: React.ReactNode;
    action: React.ReactNode;
    prompts: number;
    competitors: number;
  }) => React.ReactNode;
}

/** The places to act on, white on any card, as setup's other fields (owner, 25 Dec 2026). */
const FIELD_CLASS = 'border-foreground/20 bg-card shadow-xs dark:bg-card';

/** Your own list, with no other tool: Bulk import as it always was. */
const OWN_LIST = 'own';
/** Rows setup takes from one file: a starting set, listed whole on its Prompts step. */
export const SETUP_IMPORT_ROWS = 500;
/** Competitors saved per server call. */
const COMPETITOR_CHUNK_SIZE = 25;

/** Rows the preview table shows; the counts above it cover the whole file. */
const PREVIEW_ROWS = 500;

/** What an import did, shown once it ends. */
interface ImportSummary {
  /** Saved and tracked from now on. */
  added: number;
  /** Saved waiting for a spot: the plan's prompt locations ran out. */
  waiting: number;
  /** Skipped: already tracked, or repeated in the file. */
  duplicates: number;
  /** Skipped: empty, or too long. */
  errors: number;
  /** Past MAX_IMPORT_ROWS, not read. */
  notRead: number;
  competitors: number;
  /** Ticked competitors that couldn't be saved. */
  competitorsFailed: number;
  analysisStarted: boolean;
  /** Why it stopped before the end; the chunks before it stay saved. */
  failure: string | null;
}

function downloadCsv(name: string, csv: string) {
  // BOM so Excel opens UTF-8 (Turkish characters) correctly.
  const blob = new Blob([`﻿${csv}`], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

/** The topic select's "No topic": the batch gets none, as a file always did. */
const NO_TOPIC = '__none__';

/** The preview's filters, in the order shown. */
const STATUSES = ['valid', 'duplicate', 'over_limit', 'error'] as const;

/** Each status's look; its name is prompts.bulkImport.status.<status>. */
const STATUS_BADGE: Record<ImportRow['status'], { className: string }> = {
  valid: {
    className: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
  },
  duplicate: {
    className: 'border-muted-foreground/30 text-muted-foreground',
  },
  error: {
    className: 'border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300',
  },
  over_limit: {
    className: 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300',
  },
};

/**
 * Why a row is skipped, as the reader's language says it: from the row's
 * status (buildPreview's reasons, which the errors CSV keeps in English).
 */
function reasonKey(row: ImportRow): 'empty' | 'tooLong' | 'duplicate' | null {
  if (row.status === 'duplicate') return 'duplicate';
  if (row.status === 'error') return row.text ? 'tooLong' : 'empty';
  return null;
}

export function BulkImportPrompts({
  brandId,
  brandName,
  existingTexts,
  topics,
  platformChoices,
  modelChoices,
  defaultRegion,
  quota,
  limitActions,
  onImported,
  onDone,
  initialTool,
  onCollect,
  frame,
}: Props) {
  const locale = useLocale();
  const collecting = !!onCollect;
  const maxRows = collecting ? SETUP_IMPORT_ROWS : MAX_IMPORT_ROWS;
  const [tool, setTool] = useState(
    () =>
      IMPORT_TOOLS.find((item) => item.id === initialTool)?.id ??
      (collecting ? OTHER_TOOL : OWN_LIST),
  );
  const fromTool = tool !== OWN_LIST;
  // What the file's columns hold, for another tool's file.
  const [match, setMatch] = useState<ColumnMatch | null>(null);
  const [matchOpen, setMatchOpen] = useState(false);
  const [droppedCompetitors, setDroppedCompetitors] = useState<Set<string>>(() => new Set());
  const [trackedCompetitors, setTrackedCompetitors] = useState<ToolCompetitor[] | null>(null);
  const [statusFilter, setStatusFilter] = useState<ImportRow['status'] | null>(null);
  const [sheet, setSheet] = useState<string[][] | null>(null);
  // Where the rows came from: a file, or the paste box. The latest one wins.
  const [source, setSource] = useState<'file' | 'paste' | null>(null);
  const [pasted, setPasted] = useState('');
  const [topicId, setTopicId] = useState(NO_TOPIC);
  const engineChoices = useMemo(
    () => [...platformChoices, ...modelChoices],
    [platformChoices, modelChoices],
  );
  const [engines, setEngines] = useState<string[]>(() => engineChoices.map((c) => c.id));
  const pasteId = useId();
  const [fileName, setFileName] = useState<string | null>(null);
  const [readError, setReadError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [summary, setSummary] = useState<ImportSummary | null>(null);
  const [skippedRows, setSkippedRows] = useState<Set<number>>(() => new Set());
  const inputRef = useRef<HTMLInputElement>(null);

  const planSlots =
    !quota || quota.maxPrompts === -1 ? -1 : Math.max(0, quota.maxPrompts - quota.used);
  // The rows past the plan's limit are imported too, saved waiting for a
  // spot, so the preview holds none back.
  const tWaiting = useTranslations('prompts.waiting');
  const t = useTranslations('prompts.bulkImport');
  const serverError = useServerErrorText();

  const toolRows = useMemo(
    () => (sheet && match ? readToolRows(sheet, match, { locale, brandName, maxRows }) : null),
    [sheet, match, locale, brandName, maxRows],
  );
  const preview = useMemo(() => {
    const ctx = { existingTexts, freeSlots: -1 };
    if (!sheet) return null;
    if (!match || !toolRows) return buildPreview(sheet, ctx);
    if (!match.fields.includes('prompt')) return null;
    return previewRows(toolRows.prompts, ctx, {
      truncated: toolRows.truncated,
      extraColumns: false,
    });
  }, [sheet, match, toolRows, existingTexts]);

  // The brand's competitors, read once a file names some: they come unticked.
  const namesCompetitors = (toolRows?.competitors.length ?? 0) > 0;
  useEffect(() => {
    if (collecting || !namesCompetitors) return;
    let cancelled = false;
    getCompetitors(brandId)
      .then((list) => {
        if (!cancelled) setTrackedCompetitors(list);
      })
      // The server skips the ones tracked already either way.
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [brandId, collecting, namesCompetitors]);
  const isTrackedCompetitor = useCallback(
    (item: ToolCompetitor) =>
      !!trackedCompetitors && hasCompetitor(trackedCompetitors, item.name, item.domain),
    [trackedCompetitors],
  );
  const pickedCompetitors = useMemo(
    () =>
      (toolRows?.competitors ?? []).filter(
        (item) => !droppedCompetitors.has(item.name) && !isTrackedCompetitor(item),
      ),
    [toolRows, droppedCompetitors, isTrackedCompetitor],
  );

  /** A new file or paste, or another tool picked: everything decided about the last goes. */
  const loadSheet = useCallback((rows: string[][] | null, forTool: string) => {
    const next = rows && forTool !== OWN_LIST ? matchColumns(rows, forTool) : null;
    setSheet(rows);
    setMatch(next);
    // A file known by its headers is matched already; any other is shown to be checked.
    setMatchOpen(!!next && !next.preset);
    setSkippedRows(new Set());
    setDroppedCompetitors(new Set());
    setStatusFilter(null);
  }, []);
  const nearMatches = useMemo(() => {
    const map = new Map<number, NearDuplicateMatch>();
    if (!preview) return map;
    const index = createPromptSimilarityIndex(existingTexts);
    for (const row of preview.rows) {
      if (row.status !== 'valid') continue;
      const match = index.findMatch(row.text);
      if (match) map.set(row.row, match);
      index.add(row.text);
    }
    return map;
  }, [preview, existingTexts]);
  const activeImportable = useMemo(
    () => (preview ? preview.importable.filter((r) => !skippedRows.has(r.row)) : []),
    [preview, skippedRows],
  );
  const skippedSimilarCount = preview ? preview.importable.length - activeImportable.length : 0;
  // Rows that will wait for a spot: one location per country, past the free slots.
  const waiting = useMemo(
    () => waitingRowsOf(activeImportable, planSlots),
    [activeImportable, planSlots],
  );
  const waitingRows = waiting.size;
  /** A row's status as shown: past the plan's limit, or skipped as a similar one, included. */
  const shownStatus = useCallback(
    (row: ImportRow): ImportRow['status'] =>
      row.status !== 'valid'
        ? row.status
        : skippedRows.has(row.row)
          ? 'duplicate'
          : waiting.has(row.row)
            ? 'over_limit'
            : 'valid',
    [skippedRows, waiting],
  );
  const statusCounts = useMemo(() => {
    const counts = { valid: 0, duplicate: 0, error: 0, over_limit: 0 };
    for (const row of preview?.rows ?? []) counts[shownStatus(row)] += 1;
    return counts;
  }, [preview, shownStatus]);
  const shownRows = useMemo(
    () => (preview?.rows ?? []).filter((r) => !statusFilter || shownStatus(r) === statusFilter),
    [preview, statusFilter, shownStatus],
  );

  // Rows past the preview's first PREVIEW_ROWS have no Skip of their own:
  // this skips (or adds back) every similar row at once.
  const allSimilarSkipped =
    nearMatches.size > 0 && [...nearMatches.keys()].every((row) => skippedRows.has(row));
  const toggleSkipAllSimilar = () =>
    setSkippedRows(allSimilarSkipped ? new Set() : new Set(nearMatches.keys()));

  const toggleSkipRow = (rowNum: number) => {
    setSkippedRows((prev) => {
      const next = new Set(prev);
      if (next.has(rowNum)) next.delete(rowNum);
      else next.add(rowNum);
      return next;
    });
  };

  const readFile = useCallback(
    async (file: File) => {
      setReadError(null);
      loadSheet(null, tool);
      setSource('file');
      setPasted('');
      setFileName(file.name);
      const name = file.name.toLowerCase();
      try {
        if (name.endsWith('.csv')) {
          loadSheet(parseCsv(await file.text()), tool);
        } else if (name.endsWith('.xlsx')) {
          // Loaded on demand: the reader is only needed when someone imports.
          const { readSheet } = await import('read-excel-file/browser');
          loadSheet(cellsToText((await readSheet(file)) as unknown[][]), tool);
        } else {
          setReadError(t('chooseFile'));
        }
      } catch {
        setReadError(t('unreadable'));
      }
    },
    [t, tool, loadSheet],
  );

  /** The paste box's text, read as the file's rows would be. */
  const readPasted = (text: string) => {
    setPasted(text);
    setReadError(null);
    setFileName(null);
    const rows = parsePasted(text);
    loadSheet(rows.length > 0 ? rows : null, tool);
    setSource(rows.length > 0 ? 'paste' : null);
  };

  const pickTool = (next: string) => {
    setTool(next);
    loadSheet(sheet, next);
  };
  const toolItems = [
    ...(collecting ? [] : [{ id: OWN_LIST, name: t('tool.own') }]),
    ...IMPORT_TOOLS,
    { id: OTHER_TOOL, name: t('tool.other') },
  ].map(({ id, name }) => ({ value: id, label: name, search: name }));

  const topicItems = [
    { value: NO_TOPIC, label: t('noTopic') },
    ...topics.map((topic) => ({ value: topic.id, label: topic.name })),
  ];
  const topic = topics.find((item) => item.id === topicId) ?? null;

  const overRows = preview?.rows.filter((r) => r.status === 'over_limit') ?? [];
  const errorRows = preview?.rows.filter((r) => r.status === 'error') ?? [];
  const totalCandidates = (preview?.counts.valid ?? 0) + overRows.length;

  const handleImport = async ({ start = true }: { start?: boolean } = {}) => {
    if (importing || !canImport) return;
    if (onCollect) {
      onCollect({
        prompts: activeImportable.map((r) => ({
          text: r.text,
          topic: r.topic ?? topic?.name ?? null,
          tags: r.tags,
          regions: r.regions ?? [],
        })),
        competitors: pickedCompetitors,
      });
      return;
    }
    setImporting(true);
    const rows = activeImportable.map((r, idx) => ({
      idx,
      text: r.text,
      // A row's own topic wins; else the one picked for the batch, by its id.
      topic: r.topic ?? topic?.name ?? null,
      ...(!r.topic && topic ? { topicId: topic.id } : {}),
      ...(r.tags.length > 0 ? { tags: r.tags } : {}),
      platforms: platformChoices.filter((c) => engines.includes(c.id)).map((c) => c.id),
      models: modelChoices.filter((c) => engines.includes(c.id)).map((c) => c.id),
      regions: r.regions?.length ? r.regions : [defaultRegion],
    }));
    const done: ImportSummary = {
      added: 0,
      waiting: 0,
      duplicates: (preview?.counts.duplicates ?? 0) + skippedSimilarCount,
      errors: preview?.counts.errors ?? 0,
      notRead: preview?.truncated ?? 0,
      competitors: 0,
      competitorsFailed: 0,
      analysisStarted: false,
      failure: null,
    };
    setProgress({ done: 0, total: rows.length });
    // A long file goes in parts, and starts once they are all in: each start is
    // one of the day's runs, and the second would meet the wait between two.
    const parts = rows.length > IMPORT_CHUNK_SIZE;
    const saved: string[] = [];
    try {
      for (const [n, chunk] of chunks(rows, IMPORT_CHUNK_SIZE).entries()) {
        let result: Awaited<ReturnType<typeof importPrompts>>;
        try {
          result = await importPrompts(brandId, chunk, 'import', { start: start && !parts });
        } catch {
          result = { error: t('failed') };
        }
        if ('error' in result) {
          done.failure = serverError(result, result.error);
          break;
        }
        const waiting = result.waitingIdx?.length ?? 0;
        done.added += result.importedIdx.length - waiting;
        done.waiting += waiting;
        done.duplicates += result.duplicates ?? 0;
        done.analysisStarted ||= result.analysisStarted;
        const waits = new Set(result.waitingIdx);
        const { importedIdx } = result;
        saved.push(...result.promptIds.filter((_, i) => !waits.has(importedIdx[i])));
        setProgress({ done: (n + 1) * IMPORT_CHUNK_SIZE, total: rows.length });
      }
      if (start && parts && saved.length > 0) {
        const run = await analyzeNewPrompts(brandId, saved).catch(() => ({ started: false }));
        done.analysisStarted = run.started;
      }
      const savedCount = done.added + done.waiting;
      // After the prompts, and not when they stopped half-way: the same file is imported again.
      if (!done.failure) {
        for (const chunk of chunks(pickedCompetitors, COMPETITOR_CHUNK_SIZE)) {
          const result = await addCompetitors(brandId, chunk).catch(() => null);
          if (result?.ok) {
            done.competitors += result.added.length;
            done.competitorsFailed += result.skipped.filter((s) => s.reason === 'failed').length;
          } else if (result?.reason !== 'duplicate') {
            done.competitorsFailed += chunk.length;
          }
        }
      }
      if (done.competitors > 0) {
        noteTransfer({
          direction: 'import',
          brandId,
          kind: 'competitors',
          rows: done.competitors,
        });
      }
      if (fromTool) {
        track('prompts_brought_from_tool', {
          tool,
          recognized: !!match?.preset,
          prompts: savedCount,
          competitors: done.competitors,
        });
      }
      if (savedCount === 0 && done.failure) {
        // Nothing went in: the error, as before, and the preview stays.
        toast.error(done.failure);
        return;
      }
      if (done.waiting > 0) trackSavedWaiting('import', done.waiting);
      setSummary(done);
      if (savedCount > 0) onImported();
    } finally {
      setImporting(false);
      setProgress(null);
    }
  };

  const canImport =
    activeImportable.length > 0 ? collecting || engines.length > 0 : pickedCompetitors.length > 0;
  /** A file of competitors alone needs no prompt column; a topic or a country beside them says it has prompts. */
  const competitorFile =
    namesCompetitors &&
    !match?.fields.some((field) => field === 'topic' || field === 'tags' || field === 'country');
  /** What the matched columns bring, named for the line that says so. */
  const broughtFields = [...new Set(match?.fields ?? [])]
    .filter((field): field is ImportField => field !== null)
    .map((field) => t(`match.fields.${field}`));

  /** Another file after this one: many tools keep the competitors apart. */
  const startOver = () => {
    setSummary(null);
    setFileName(null);
    setPasted('');
    setSource(null);
    setReadError(null);
    loadSheet(null, tool);
  };

  const linkClass =
    'inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground';

  if (summary) {
    const lines = [
      { key: 'added', count: summary.added },
      { key: 'waiting', count: summary.waiting },
      { key: 'competitors', count: summary.competitors },
      { key: 'competitorsFailed', count: summary.competitorsFailed },
      { key: 'duplicates', count: summary.duplicates },
      { key: 'errors', count: summary.errors },
      { key: 'notRead', count: summary.notRead },
    ] as const;
    return (
      <div className="space-y-3" data-testid="bulk-import-summary">
        <div
          className={cn(
            'flex items-start gap-2.5 rounded-lg border p-3 text-sm',
            summary.failure
              ? 'border-amber-200 bg-amber-50 dark:border-amber-900/50 dark:bg-amber-950/30'
              : 'border-emerald-200 bg-emerald-50 dark:border-emerald-900/50 dark:bg-emerald-950/30',
          )}
        >
          {summary.failure ? (
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-500" />
          ) : (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
          )}
          <div className="space-y-1">
            <p className="font-medium">
              {t(summary.failure ? 'summary.stopped' : 'summary.title')}
            </p>
            {summary.failure && (
              <p className="text-amber-900 dark:text-amber-200">
                {summary.failure} {t('summary.again')}
              </p>
            )}
          </div>
        </div>
        <ul className="space-y-1 text-sm">
          {lines
            .filter((line) => line.key === 'added' || line.count > 0)
            .map((line) => (
              <li key={line.key} className="flex justify-between gap-4 border-b py-1.5">
                <span className="text-muted-foreground">{t(`summary.${line.key}`)}</span>
                <span className="font-medium tabular-nums">{formatNumber(line.count)}</span>
              </li>
            ))}
        </ul>
        {summary.waiting > 0 && (
          <div className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm dark:border-amber-900/50 dark:bg-amber-950/30">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-500" />
            <div className="space-y-2">
              <p className="text-amber-900 dark:text-amber-200">
                {tWaiting('body', { count: summary.waiting })}
              </p>
              <div className="flex flex-wrap gap-2">{limitActions}</div>
            </div>
          </div>
        )}
        {summary.added > 0 && (
          <p className="text-xs text-muted-foreground">
            {summary.analysisStarted ? t('analyzing') : t('nextRun')}
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          {fromTool && (
            <Button type="button" variant="outline" onClick={startOver}>
              {t('summary.another')}
            </Button>
          )}
          <Button type="button" onClick={onDone}>
            {t('summary.done')}
          </Button>
        </div>
      </div>
    );
  }

  const progressLabel = progress
    ? t('progress', {
        done: formatNumber(Math.min(progress.done, progress.total)),
        total: formatNumber(progress.total),
      })
    : undefined;
  // Setup starts the brand's first run itself, and competitors alone start none.
  const action =
    !frame && !collecting && activeImportable.length > 0 ? (
      <AddChoice
        onAdd={(choice) => void handleImport(choice)}
        busy={importing}
        disabled={!canImport}
        busyLabel={progressLabel}
      />
    ) : (
      <Button
        type="button"
        onClick={() => void handleImport()}
        disabled={importing || !canImport}
        className={cn(frame && SETUP_ACTION_CLASS)}
      >
        {importing ? (
          <Loader2 className="me-2 h-4 w-4 animate-spin" />
        ) : (
          !frame && <Upload className="me-2 h-4 w-4" />
        )}
        {progressLabel ?? t(collecting ? 'add' : 'import')}
      </Button>
    );

  const form = (
    <div className="space-y-3">
      <div>
        <p className="mb-1.5 flex items-center gap-1 text-xs font-medium text-muted-foreground">
          {t('tool.label')}
          <InfoTip label={t('tool.label')} text={t('tool.tip')} />
        </p>
        <SearchSelect
          options={toolItems}
          value={tool}
          onChange={pickTool}
          searchPlaceholder={t('tool.search')}
          emptyText={t('tool.none')}
          disabled={importing}
          slot="import-tool"
          className={cn('w-full', FIELD_CLASS)}
          aria-label={t('tool.label')}
        />
      </div>

      {!fromTool && (
        <div className="flex items-start gap-2 rounded-md bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <p>
            {t.rich('intro', {
              b: (chunks) => <span className="font-medium text-foreground">{chunks}</span>,
            })}
          </p>
        </div>
      )}

      {!collecting && (
        <div>
          <label className="mb-1.5 block text-xs font-medium text-muted-foreground">
            {t('topic')}
          </label>
          <Select
            items={topicItems}
            value={topicId}
            onValueChange={(v) => setTopicId(v ? String(v) : NO_TOPIC)}
            disabled={importing}
          >
            <SelectTrigger className="w-full sm:w-72" aria-label={t('topic')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {topicItems.map((item) => (
                <SelectItem key={item.value} value={item.value}>
                  {item.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <p className="text-xs font-medium text-muted-foreground">{t('fileLabel')}</p>
          <div
            role="button"
            tabIndex={0}
            onClick={() => inputRef.current?.click()}
            onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && inputRef.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              const file = e.dataTransfer.files?.[0];
              if (file) void readFile(file);
            }}
            className={cn(
              'flex flex-1 cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-foreground/30 bg-card shadow-xs px-4 py-6 text-center text-sm transition-colors',
              dragging ? 'border-primary bg-primary/5' : 'hover:bg-muted/50',
            )}
          >
            {fileName && !readError ? (
              <FileSpreadsheet className="h-6 w-6 text-muted-foreground" />
            ) : (
              <Upload className="h-6 w-6 text-muted-foreground" />
            )}
            <p className="font-medium">{fileName ?? t('drop')}</p>
            <p className="text-xs text-muted-foreground">
              {fromTool && sheet && match && source === 'file'
                ? t('tool.fileSize', {
                    rows: Math.max(0, sheet.length - match.headerRow - 1),
                    columns: match.headers.length,
                  })
                : t('perRow', { max: formatNumber(maxRows) })}
            </p>
            <input
              ref={inputRef}
              type="file"
              accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void readFile(file);
                e.target.value = '';
              }}
            />
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor={pasteId} className="text-xs font-medium text-muted-foreground">
            {t('pasteLabel')}
          </label>
          <Textarea
            id={pasteId}
            value={pasted}
            onChange={(e) => readPasted(e.target.value)}
            placeholder={t('pastePlaceholder')}
            disabled={importing}
            className={cn('max-h-40 min-h-24 flex-1 overflow-y-auto', FIELD_CLASS)}
          />
          <p className="text-xs text-muted-foreground">
            {t('pasteHint', { max: formatNumber(maxRows) })}
          </p>
        </div>
      </div>

      {!fromTool && (
        <button
          type="button"
          data-own-file
          onClick={() => downloadCsv('prompts-template.csv', toCsv(TEMPLATE_ROWS, FILE_HEADERS))}
          className={linkClass}
        >
          <Download className="h-3.5 w-3.5" />
          {t('template')}
        </button>
      )}

      {readError && <p className="text-xs text-red-600 dark:text-red-400">{readError}</p>}

      {sheet && match && !matchOpen && (
        <div
          className={cn(
            'flex items-start gap-2 rounded-lg border px-3 py-2 text-xs text-muted-foreground',
            FIELD_CLASS,
          )}
        >
          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
          <p className="min-w-0 flex-1">
            <span className="font-medium text-foreground">
              {match.preset
                ? t('match.known', {
                    tool: IMPORT_TOOLS.find((item) => item.id === match.preset?.tool)?.name ?? '',
                  })
                : t('match.done')}
            </span>{' '}
            {t('match.brings', { fields: broughtFields.join(', ') })}
          </p>
          <button
            type="button"
            onClick={() => setMatchOpen(true)}
            disabled={importing}
            className="shrink-0 font-medium text-foreground underline underline-offset-2"
          >
            {t('match.change')}
          </button>
        </div>
      )}
      {sheet && match && matchOpen && (
        <ImportMatchColumns
          sheet={sheet}
          match={match}
          disabled={importing}
          onChange={(next) => {
            setMatch(next);
            setSkippedRows(new Set());
            setStatusFilter(null);
          }}
        />
      )}
      {sheet && match && !preview && !competitorFile && (
        <p className="text-xs text-amber-700 dark:text-amber-400">{t('match.pickPrompt')}</p>
      )}

      {preview && (
        <>
          <div className="flex flex-wrap items-center gap-1.5" data-guide="import-statuses">
            {[null, ...STATUSES]
              .filter((status) => !status || status === 'valid' || statusCounts[status] > 0)
              .map((status) => (
                <button
                  key={status ?? 'all'}
                  type="button"
                  aria-pressed={statusFilter === status}
                  onClick={() => setStatusFilter(status)}
                  className={cn(
                    'rounded-full border bg-card px-2.5 py-0.5 text-xs whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    statusFilter === status
                      ? 'border-foreground bg-muted font-medium text-foreground'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  {status ? t(`status.${status}`) : t('all')}{' '}
                  <span className="tabular-nums">
                    {formatNumber(status ? statusCounts[status] : preview.rows.length)}
                  </span>
                </button>
              ))}
            {quota && quota.maxPrompts !== -1 && (
              <span className="text-xs text-muted-foreground">
                {t('inUse', { used: quota.used, max: quota.maxPrompts })}
              </span>
            )}
          </div>
          {toolRows && toolRows.joined > 0 && (
            <p className="text-xs text-muted-foreground">
              {t('match.joined', { count: toolRows.joined })}
            </p>
          )}
          {toolRows && toolRows.unknownCountries > 0 && (
            <p className="text-xs text-muted-foreground">
              {t('match.unknownCountries', { count: toolRows.unknownCountries })}
            </p>
          )}
          {preview.truncated > 0 && (
            <p className="text-xs text-amber-700 dark:text-amber-400">
              {t(source === 'paste' ? 'truncatedLines' : 'truncated', {
                max: formatNumber(maxRows),
                more: formatNumber(preview.truncated),
              })}
            </p>
          )}
          {preview.extraColumns && (
            <p className="text-xs text-muted-foreground">{t('extraColumns')}</p>
          )}
          {nearMatches.size > 0 && (
            <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-500" />
              <p className="min-w-0 flex-1">{t('similar.notice', { count: nearMatches.size })}</p>
              <button
                type="button"
                onClick={toggleSkipAllSimilar}
                disabled={importing}
                className="shrink-0 font-medium underline underline-offset-2 hover:text-amber-700 dark:hover:text-amber-100"
              >
                {t(allSimilarSkipped ? 'similar.addAll' : 'similar.skipAll')}
              </button>
            </div>
          )}

          {waitingRows > 0 && (
            <div className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm dark:border-amber-900/50 dark:bg-amber-950/30">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-500" />
              <div className="space-y-2">
                <p className="text-amber-900 dark:text-amber-200">
                  {tWaiting('overNote', { count: waitingRows })}
                </p>
                <div className="flex flex-wrap gap-2">{limitActions}</div>
              </div>
            </div>
          )}

          {overRows.length > 0 && quota && (
            <div className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm dark:border-amber-900/50 dark:bg-amber-950/30">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-500" />
              <div className="space-y-2">
                <p className="text-amber-900 dark:text-amber-200">
                  {preview.counts.valid === 0
                    ? t('noneImportable', {
                        plan: quota.planName,
                        max: quota.maxPrompts,
                        used: quota.used,
                      })
                    : t('someImportable', {
                        valid: preview.counts.valid,
                        total: totalCandidates,
                        plan: quota.planName,
                        max: quota.maxPrompts,
                        used: quota.used,
                        count: overRows.length,
                        row: overRows[0].row,
                      })}{' '}
                  {t('toAddMore', { starter: quota.planId === 'starter' ? 'yes' : 'no' })}
                </p>
                <div className="flex flex-wrap gap-2">{limitActions}</div>
              </div>
            </div>
          )}

          <div
            className={cn('max-h-64 overflow-auto rounded-lg border', TABLE_SURFACE, FIELD_CLASS)}
          >
            <table className="w-full text-xs">
              <thead className="sticky top-0 bg-muted text-start text-muted-foreground">
                <tr>
                  <th className="w-12 px-2 py-1.5 font-medium">{t('head.row')}</th>
                  <th className="px-2 py-1.5 font-medium">{t('head.prompt')}</th>
                  <th className="w-40 px-2 py-1.5 font-medium">{t('head.status')}</th>
                </tr>
              </thead>
              <tbody>
                {shownRows.slice(0, PREVIEW_ROWS).map((r) => {
                  const near = nearMatches.get(r.row);
                  const shown = shownStatus(r);
                  const isSkippedSimilar = near !== undefined && skippedRows.has(r.row);
                  return (
                    <tr key={r.row} className="border-t align-top">
                      <td className="px-2 py-1.5 tabular-nums text-muted-foreground">{r.row}</td>
                      <td className="px-2 py-1.5 break-words">
                        {r.text || '—'}
                        {(r.topic || r.tags.length > 0 || !!r.regions?.length) && (
                          <p className="mt-0.5 text-[11px] text-muted-foreground">
                            {[
                              r.topic,
                              r.tags.join(', '),
                              r.regions?.map((code) => regionLabel(code, locale)).join(', '),
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </p>
                        )}
                        {near && (
                          <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-amber-700 dark:text-amber-400">
                            <span>{t('similar.label', { match: near.text })}</span>
                            <button
                              type="button"
                              onClick={() => toggleSkipRow(r.row)}
                              disabled={importing}
                              className="font-medium underline underline-offset-2 hover:text-amber-900 dark:hover:text-amber-200"
                            >
                              {t(isSkippedSimilar ? 'similar.addAnyway' : 'similar.skip')}
                            </button>
                          </div>
                        )}
                      </td>
                      <td className="px-2 py-1.5">
                        <Badge
                          variant="outline"
                          className={cn('text-[10px]', STATUS_BADGE[shown].className)}
                        >
                          {isSkippedSimilar ? t('similar.skipped') : t(`status.${shown}`)}
                        </Badge>
                        {shown === 'over_limit' && (
                          <p className="mt-0.5 text-[11px] text-muted-foreground">
                            {t('reason.waits')}
                          </p>
                        )}
                        {reasonKey(r) && (
                          <p className="mt-0.5 text-[11px] text-muted-foreground">
                            {t(`reason.${reasonKey(r)}`, { max: MAX_PROMPT_LENGTH })}
                          </p>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {shownRows.length > PREVIEW_ROWS && (
            <p className="text-xs text-muted-foreground">
              {t('previewFirst', {
                shown: formatNumber(PREVIEW_ROWS),
                total: formatNumber(shownRows.length),
              })}
            </p>
          )}
        </>
      )}

      {toolRows && namesCompetitors && (
        <ImportCompetitors
          competitors={toolRows.competitors}
          isTracked={isTrackedCompetitor}
          dropped={droppedCompetitors}
          onToggle={(name) =>
            setDroppedCompetitors((prev) => {
              const next = new Set(prev);
              if (!next.delete(name)) next.add(name);
              return next;
            })
          }
          leftOut={toolRows.competitorsLeftOut}
          disabled={importing}
        />
      )}

      {(preview || namesCompetitors) && (
        <>
          {preview && !collecting && (
            <PlatformChips
              label={t('platforms')}
              choices={engineChoices}
              picked={engines}
              onChange={setEngines}
              disabled={importing}
            />
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-3">
              {overRows.length > 0 && (
                <button
                  type="button"
                  data-own-file
                  onClick={() =>
                    downloadCsv(
                      'prompts-not-imported.csv',
                      toCsv(rowsForCsv(overRows, false), FILE_HEADERS),
                    )
                  }
                  className={linkClass}
                >
                  <Download className="h-3.5 w-3.5" />
                  {t('downloadNotImported')}
                </button>
              )}
              {errorRows.length > 0 && (
                <button
                  type="button"
                  data-own-file
                  onClick={() =>
                    downloadCsv(
                      'prompts-errors.csv',
                      toCsv(rowsForCsv(errorRows, true), [...FILE_HEADERS, 'reason']),
                    )
                  }
                  className={linkClass}
                >
                  <Download className="h-3.5 w-3.5" />
                  {t('downloadErrors')}
                </button>
              )}
            </div>
            <p className="min-w-48 flex-1 text-xs text-muted-foreground">
              {[
                activeImportable.length > 0 &&
                  t('willSave', {
                    count: activeImportable.length,
                    tracked: activeImportable.length - waitingRows,
                    waiting: waitingRows,
                  }),
                pickedCompetitors.length > 0 &&
                  t('competitors.willAdd', { count: pickedCompetitors.length }),
              ]
                .filter(Boolean)
                .join(' ')}
            </p>
            {!frame && action}
          </div>
        </>
      )}
    </div>
  );

  if (!frame) return form;
  return frame({
    form,
    action: canImport ? action : null,
    prompts: activeImportable.length,
    competitors: pickedCompetitors.length,
  });
}
