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
 */

import { useCallback, useId, useMemo, useRef, useState } from 'react';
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
import { useTranslations } from 'next-intl';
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
import { cn } from '@/lib/utils';
import { toCsv } from '@/lib/csv';
import { formatNumber } from '@/lib/format';
import { importPrompts } from '@/lib/actions/prompt';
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
  rowsForCsv,
  type ImportRow,
} from '@/lib/prompt-import';
import type { Topic } from '@/types';
import { PlatformChips, type PlatformChoice } from '@/components/prompts/platform-chips';

interface Props {
  brandId: string;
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
}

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
  existingTexts,
  topics,
  platformChoices,
  modelChoices,
  defaultRegion,
  quota,
  limitActions,
  onImported,
  onDone,
}: Props) {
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

  const preview = useMemo(
    () => (sheet ? buildPreview(sheet, { existingTexts, freeSlots: -1 }) : null),
    [sheet, existingTexts],
  );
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
  // Rows that will wait for a spot: one location each, past the free slots.
  const waitingRows =
    planSlots !== -1 && preview ? Math.max(0, activeImportable.length - planSlots) : 0;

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
      setSheet(null);
      setSkippedRows(new Set());
      setSource('file');
      setPasted('');
      setFileName(file.name);
      const name = file.name.toLowerCase();
      try {
        if (name.endsWith('.csv')) {
          setSheet(parseCsv(await file.text()));
        } else if (name.endsWith('.xlsx')) {
          // Loaded on demand: the reader is only needed when someone imports.
          const { readSheet } = await import('read-excel-file/browser');
          setSheet(cellsToText((await readSheet(file)) as unknown[][]));
        } else {
          setReadError(t('chooseFile'));
        }
      } catch {
        setReadError(t('unreadable'));
      }
    },
    [t],
  );

  /** The paste box's text, read as the file's rows would be. */
  const readPasted = (text: string) => {
    setPasted(text);
    setReadError(null);
    setFileName(null);
    const rows = parsePasted(text);
    setSkippedRows(new Set());
    setSheet(rows.length > 0 ? rows : null);
    setSource(rows.length > 0 ? 'paste' : null);
  };

  const topicItems = [
    { value: NO_TOPIC, label: t('noTopic') },
    ...topics.map((topic) => ({ value: topic.id, label: topic.name })),
  ];
  const topic = topics.find((item) => item.id === topicId) ?? null;

  const overRows = preview?.rows.filter((r) => r.status === 'over_limit') ?? [];
  const errorRows = preview?.rows.filter((r) => r.status === 'error') ?? [];
  const totalCandidates = (preview?.counts.valid ?? 0) + overRows.length;

  const handleImport = async () => {
    if (!preview || activeImportable.length === 0 || importing || engines.length === 0) return;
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
      regions: [defaultRegion],
    }));
    const done: ImportSummary = {
      added: 0,
      waiting: 0,
      duplicates: preview.counts.duplicates + skippedSimilarCount,
      errors: preview.counts.errors,
      notRead: preview.truncated,
      analysisStarted: false,
      failure: null,
    };
    setProgress({ done: 0, total: rows.length });
    try {
      for (const [n, chunk] of chunks(rows, IMPORT_CHUNK_SIZE).entries()) {
        let result: Awaited<ReturnType<typeof importPrompts>>;
        try {
          result = await importPrompts(brandId, chunk);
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
        setProgress({ done: (n + 1) * IMPORT_CHUNK_SIZE, total: rows.length });
      }
      const saved = done.added + done.waiting;
      if (saved === 0 && done.failure) {
        // Nothing went in: the error, as before, and the preview stays.
        toast.error(done.failure);
        return;
      }
      if (done.waiting > 0) trackSavedWaiting('import', done.waiting);
      setSummary(done);
      if (saved > 0) onImported();
    } finally {
      setImporting(false);
      setProgress(null);
    }
  };

  const linkClass =
    'inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground';

  if (summary) {
    const lines = [
      { key: 'added', count: summary.added },
      { key: 'waiting', count: summary.waiting },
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
        <div className="flex justify-end">
          <Button type="button" onClick={onDone}>
            {t('summary.done')}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex items-start gap-2 rounded-md bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        <p>
          {t.rich('intro', {
            b: (chunks) => <span className="font-medium text-foreground">{chunks}</span>,
          })}
        </p>
      </div>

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
              'flex flex-1 cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border border-dashed px-4 py-6 text-center text-sm transition-colors',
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
              {t('perRow', { max: formatNumber(MAX_IMPORT_ROWS) })}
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
            className="max-h-40 min-h-24 flex-1 overflow-y-auto"
          />
          <p className="text-xs text-muted-foreground">
            {t('pasteHint', { max: formatNumber(MAX_IMPORT_ROWS) })}
          </p>
        </div>
      </div>

      <button
        type="button"
        onClick={() => downloadCsv('prompts-template.csv', toCsv(TEMPLATE_ROWS, FILE_HEADERS))}
        className={linkClass}
      >
        <Download className="h-3.5 w-3.5" />
        {t('template')}
      </button>

      {readError && <p className="text-xs text-red-600 dark:text-red-400">{readError}</p>}

      {preview && (
        <>
          <p className="text-sm">
            {t.rich('counts', {
              valid: preview.counts.valid,
              duplicates: preview.counts.duplicates,
              errors: preview.counts.errors,
              b: (chunks) => <span className="font-medium">{chunks}</span>,
            })}
            {quota && quota.maxPrompts !== -1 && (
              <span className="text-muted-foreground">
                {' '}
                {t('inUse', { used: quota.used, max: quota.maxPrompts })}
              </span>
            )}
          </p>
          {preview.truncated > 0 && (
            <p className="text-xs text-amber-700 dark:text-amber-400">
              {t(source === 'paste' ? 'truncatedLines' : 'truncated', {
                max: formatNumber(MAX_IMPORT_ROWS),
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

          <div className="max-h-64 overflow-auto rounded-md border">
            <table className="w-full text-xs">
              <thead className="sticky top-0 bg-muted text-start text-muted-foreground">
                <tr>
                  <th className="w-12 px-2 py-1.5 font-medium">{t('head.row')}</th>
                  <th className="px-2 py-1.5 font-medium">{t('head.prompt')}</th>
                  <th className="w-40 px-2 py-1.5 font-medium">{t('head.status')}</th>
                </tr>
              </thead>
              <tbody>
                {preview.rows.slice(0, PREVIEW_ROWS).map((r) => {
                  const near = nearMatches.get(r.row);
                  const isSkippedSimilar = near !== undefined && skippedRows.has(r.row);
                  return (
                    <tr key={r.row} className="border-t align-top">
                      <td className="px-2 py-1.5 tabular-nums text-muted-foreground">{r.row}</td>
                      <td className="px-2 py-1.5 break-words">
                        {r.text || '—'}
                        {(r.topic || r.tags.length > 0) && (
                          <p className="mt-0.5 text-[11px] text-muted-foreground">
                            {[r.topic, r.tags.join(', ')].filter(Boolean).join(' · ')}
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
                          className={cn(
                            'text-[10px]',
                            isSkippedSimilar
                              ? STATUS_BADGE.duplicate.className
                              : STATUS_BADGE[r.status].className,
                          )}
                        >
                          {isSkippedSimilar ? t('similar.skipped') : t(`status.${r.status}`)}
                        </Badge>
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
          {preview.rows.length > PREVIEW_ROWS && (
            <p className="text-xs text-muted-foreground">
              {t('previewFirst', {
                shown: formatNumber(PREVIEW_ROWS),
                total: formatNumber(preview.rows.length),
              })}
            </p>
          )}

          <PlatformChips
            label={t('platforms')}
            choices={engineChoices}
            picked={engines}
            onChange={setEngines}
            disabled={importing}
          />

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-3">
              {overRows.length > 0 && (
                <button
                  type="button"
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
            <Button
              type="button"
              onClick={handleImport}
              disabled={importing || activeImportable.length === 0 || engines.length === 0}
            >
              {importing ? (
                <Loader2 className="me-2 h-4 w-4 animate-spin" />
              ) : (
                <Upload className="me-2 h-4 w-4" />
              )}
              {progress
                ? t('progress', {
                    done: formatNumber(Math.min(progress.done, progress.total)),
                    total: formatNumber(progress.total),
                  })
                : t('importButton', { count: activeImportable.length })}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
