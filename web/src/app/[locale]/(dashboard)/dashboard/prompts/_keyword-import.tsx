'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Check, FileUp, Loader2, Square, Upload, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { SEGMENT_OFF, SEGMENT_ON } from '@/components/ui/segmented';
import { InfoTip } from '@/components/settings/info-tip';
import { cn } from '@/lib/utils';
import { formatNumber } from '@/lib/format';
import { FUNNEL_STAGES, type SuggestionStage } from '@/lib/funnel-stages';
import {
  decodeKeywordBytes,
  keywordCells,
  readKeywordText,
  readKeywords,
  type KeywordFile,
} from '@/lib/keyword-import';
import {
  createKeywordImport,
  getKeywordImport,
  sendKeywordImportChunk,
  startKeywordImport,
  stopKeywordImport,
  writeNextKeywordGroups,
  type KeywordImport,
  type KeywordImportResult,
} from '@/lib/actions/keyword-imports';
import { getLatestKeywordImport } from '@/lib/prompt-tab-reads';
import { ROUNDS_PER_DAY, ROUNDS_PER_DAY_USED } from '@/lib/prompts/keyword-import-rounds';
import { useFailureToast } from '@/hooks/use-failure-toast';
import { useAiUsage } from '@/components/providers/ai-usage-provider';
import { percentLabel } from '@/lib/billing/ai-usage';

/**
 * Prompts › Suggestions › Import (#3645): a keyword file, or a pasted list,
 * turned into prompt suggestions. The file is read here, in the browser, and
 * its keywords sent in parts; the API groups them with no model and writes a
 * few prompts for each of the top groups in the background. The card above
 * the list follows the import until it is done.
 */

/** Keywords a part sends: small enough for a server action's 1 MB body. */
const SEND_SIZE = 2_500;
/** How often the card reads a running import. */
const POLL_MS = 3_000;

type Mode = 'file' | 'paste';

/** The failure of an import's call, as a toast; the rounds refusal its own. */
function useImportFailure() {
  const t = useTranslations('prompts.suggestions.keywordImport');
  const failureToast = useFailureToast();
  return useCallback(
    (result: Exclude<KeywordImportResult<object>, { ok: true }>) => {
      if (result.failure === ROUNDS_PER_DAY_USED) {
        toast.error(t('roundsUsed', { count: ROUNDS_PER_DAY }));
      } else {
        failureToast(result.failure);
      }
    },
    [t, failureToast],
  );
}

async function readFile(file: File): Promise<KeywordFile> {
  if (/\.xlsx$/i.test(file.name)) {
    const { readSheet } = await import('read-excel-file/browser');
    const rows = (await readSheet(file)) as unknown[][];
    return readKeywords(rows.map((row) => row.map((cell) => (cell == null ? '' : String(cell)))));
  }
  const text = decodeKeywordBytes(new Uint8Array(await file.arrayBuffer()));
  return readKeywords(keywordCells(text));
}

export function KeywordImportDialog({
  brandId,
  language,
  open,
  onOpenChange,
  onStarted,
}: {
  brandId: string;
  /** The page's language when it isn't the brand's; the brand's otherwise. */
  language?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onStarted: () => void;
}) {
  const t = useTranslations('prompts.suggestions.keywordImport');
  const tFunnel = useTranslations('insights.funnel');
  const failed = useImportFailure();
  const { usage } = useAiUsage();
  const [mode, setMode] = useState<Mode>('file');
  const [fileName, setFileName] = useState<string | null>(null);
  const [pasted, setPasted] = useState('');
  const [read, setRead] = useState<KeywordFile | null>(null);
  const [reading, setReading] = useState(false);
  const [unreadable, setUnreadable] = useState(false);
  const [perGroup, setPerGroup] = useState<3 | 5>(5);
  const [stage, setStage] = useState<SuggestionStage>('balanced');
  const [sending, setSending] = useState<{ sent: number; total: number } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const reset = () => {
    setFileName(null);
    setPasted('');
    setRead(null);
    setUnreadable(false);
    setSending(null);
  };

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setReading(true);
    setUnreadable(false);
    setFileName(file.name);
    try {
      setRead(await readFile(file));
    } catch {
      setRead(null);
      setUnreadable(true);
    } finally {
      setReading(false);
    }
  };

  const onPaste = (text: string) => {
    setPasted(text);
    setRead(text.trim() ? readKeywordText(text) : null);
  };

  const keywords = read?.keywords ?? [];
  // What a round takes of the month's AI usage, as Write this says it (customer
  // priorities item 9): the plan's cap per import, at the count picked.
  const estimate =
    usage && !usage.unlimited
      ? usage.estimates?.[perGroup === 3 ? 'keywordImport3' : 'keywordImport5']
      : undefined;

  const handleImport = async () => {
    if (keywords.length === 0) return;
    const parts = Math.ceil(keywords.length / SEND_SIZE);
    setSending({ sent: 0, total: parts });
    const created = await createKeywordImport({
      brandId,
      fileName: mode === 'file' ? (fileName ?? undefined) : undefined,
      language,
      stage,
      promptsPerGroup: perGroup,
    });
    if (!created.ok) {
      setSending(null);
      failed(created);
      return;
    }
    for (let seq = 0; seq < parts; seq++) {
      const part = keywords.slice(seq * SEND_SIZE, (seq + 1) * SEND_SIZE);
      const sent = await sendKeywordImportChunk(created.id, seq, part);
      if (!sent.ok) {
        setSending(null);
        failed(sent);
        return;
      }
      setSending({ sent: seq + 1, total: parts });
    }
    const started = await startKeywordImport(created.id);
    setSending(null);
    if (!started.ok) {
      failed(started);
      return;
    }
    reset();
    onOpenChange(false);
    onStarted();
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (sending) return;
        if (!next) reset();
        onOpenChange(next);
      }}
    >
      <DialogContent className="sm:max-w-xl" data-slot="keyword-import-dialog">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-1.5">
            {t('title')}
            <InfoTip label={t('infoLabel')} text={[t('info'), t('infoLimit')]} />
          </DialogTitle>
          <DialogDescription>{t('description')}</DialogDescription>
        </DialogHeader>

        <div
          role="group"
          aria-label={t('title')}
          className="inline-flex h-8 w-fit rounded-lg border bg-transparent p-0.5 text-sm dark:bg-muted/40"
        >
          {(['file', 'paste'] as const).map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={mode === m}
              onClick={() => {
                setMode(m);
                reset();
              }}
              className={cn(
                'rounded-md px-3 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                mode === m ? SEGMENT_ON + ' font-medium' : SEGMENT_OFF,
              )}
            >
              {t(m === 'file' ? 'modeFile' : 'modePaste')}
            </button>
          ))}
        </div>

        {mode === 'file' ? (
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              void onFile(e.dataTransfer.files?.[0]);
            }}
            className="flex w-full items-center gap-3 rounded-xl border border-dashed bg-muted/30 p-4 text-start transition-colors hover:bg-muted/50"
          >
            {reading ? (
              <Loader2 className="h-5 w-5 shrink-0 animate-spin text-muted-foreground" />
            ) : (
              <FileUp className="h-5 w-5 shrink-0 text-muted-foreground" />
            )}
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium">
                {fileName ?? t('dropTitle')}
              </span>
              <span className="block text-xs text-muted-foreground">{t('dropHint')}</span>
            </span>
            <input
              ref={inputRef}
              type="file"
              className="hidden"
              accept=".csv,.tsv,.txt,.xlsx,text/csv,text/plain,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              onChange={(e) => {
                void onFile(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
          </button>
        ) : (
          <textarea
            value={pasted}
            onChange={(e) => onPaste(e.target.value)}
            rows={6}
            placeholder={t('pastePlaceholder')}
            aria-label={t('modePaste')}
            className="w-full rounded-lg border bg-transparent p-3 text-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        )}

        {unreadable && <p className="text-sm text-destructive">{t('unreadable')}</p>}
        {read && keywords.length === 0 && !unreadable && (
          <p className="text-sm text-destructive">{t('noKeywords')}</p>
        )}
        {read && keywords.length > 0 && (
          <div className="rounded-lg border p-3 text-sm" data-slot="keyword-import-summary">
            <p className="font-medium">{t('summary', { count: keywords.length })}</p>
            <p className="text-xs text-muted-foreground">
              {t('summaryRows', {
                rows: formatNumber(read.rows),
                repeated: read.repeated,
                skipped: read.skipped,
              })}
            </p>
            <p className="text-xs text-muted-foreground">
              {read.volumeHeader
                ? t('volumeColumn', { column: read.volumeHeader })
                : t('noVolumeColumn')}
            </p>
            {read.truncated > 0 && (
              <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">
                {t('truncated', { count: read.truncated })}
              </p>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
          <div className="flex items-center gap-2">
            <span className="text-muted-foreground">{t('perGroup')}</span>
            <div
              role="group"
              aria-label={t('perGroup')}
              className="inline-flex h-8 rounded-lg border bg-transparent p-0.5 dark:bg-muted/40"
            >
              {([3, 5] as const).map((n) => (
                <button
                  key={n}
                  type="button"
                  aria-pressed={perGroup === n}
                  onClick={() => setPerGroup(n)}
                  className={cn(
                    'min-w-9 rounded-md px-2.5 tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    perGroup === n ? SEGMENT_ON + ' font-medium' : SEGMENT_OFF,
                  )}
                >
                  {n}
                </button>
              ))}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-muted-foreground">{t('stage')}</span>
            <Select value={stage} onValueChange={(v) => setStage(v as SuggestionStage)}>
              <SelectTrigger size="sm" className="w-44" aria-label={t('stage')}>
                <SelectValue>
                  {(value) =>
                    value === 'balanced' || !value
                      ? t('stageMixed')
                      : tFunnel(`stage.${value as (typeof FUNNEL_STAGES)[number]}.name`)
                  }
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="balanced">{t('stageMixed')}</SelectItem>
                {FUNNEL_STAGES.map((s) => (
                  <SelectItem key={s} value={s}>
                    {tFunnel(`stage.${s}.name`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        <p className="text-xs text-muted-foreground">{t('usageNote')}</p>
        {estimate !== undefined && usage && (
          <p
            className="rounded-lg border bg-muted/40 px-3 py-2 text-xs text-muted-foreground"
            data-slot="keyword-import-usage"
          >
            {t.rich(estimate >= 1 ? 'usage' : 'usageSmall', {
              estimate: `${Math.round(estimate)}%`,
              used: percentLabel(usage.percentUsed ?? 0),
              trial: usage.trial ? 'yes' : 'no',
              b: (chunks) => <span className="font-medium text-foreground">{chunks}</span>,
            })}
          </p>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={!!sending}>
            {t('cancel')}
          </Button>
          <Button
            onClick={() => void handleImport()}
            disabled={keywords.length === 0 || !!sending || reading}
            className="gap-2"
            data-action="suggestions.importKeywords"
          >
            {sending ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Upload className="h-3.5 w-3.5" />
            )}
            {sending ? t('sending', { sent: sending.sent, total: sending.total }) : t('import')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** The latest import shown dismissed in this browser, so a closed card stays closed. */
const dismissedKey = (brandId: string) => `ansvisor.keywordImport.dismissed.${brandId}`;

/**
 * The brand's latest import, above the Suggestions list: grouping and writing
 * as they run, with Stop; once done, what was written, Review to see its prompts
 * under their groups, and Write next for the next groups. `reloadKey` changes when an
 * import starts here. `onWritten` reloads the list as a round ends.
 */
export function KeywordImportCard({
  brandId,
  reloadKey,
  canManage,
  onWritten,
  onReview,
}: {
  brandId: string;
  reloadKey: number;
  canManage: boolean;
  onWritten: () => void;
  onReview: (importId: string) => void;
}) {
  const t = useTranslations('prompts.suggestions.keywordImport');
  const failed = useImportFailure();
  const [current, setCurrent] = useState<KeywordImport | null>(null);
  const [busy, setBusy] = useState(false);
  const wasRunning = useRef(false);

  const load = useCallback(async () => {
    // Unread, the card stays as it is: the list doesn't need it.
    const result = await getLatestKeywordImport(brandId).catch(() => null);
    if (!result?.ok) return;
    const latest = result.import;
    if (latest && window.localStorage.getItem(dismissedKey(brandId)) === latest.id) {
      setCurrent(latest.running ? latest : null);
      return;
    }
    setCurrent(latest);
  }, [brandId]);

  useEffect(() => {
    wasRunning.current = false;
    void load();
  }, [load, reloadKey]);

  // A running import is read again every few seconds until it is done.
  useEffect(() => {
    if (!current?.running) return;
    const id = current.id;
    const timer = window.setInterval(async () => {
      const result = await getKeywordImport(id);
      if (result.ok) setCurrent(result.import);
    }, POLL_MS);
    return () => window.clearInterval(timer);
  }, [current?.id, current?.running]);

  // A round that ends reloads the list and says what it wrote.
  useEffect(() => {
    if (!current) return;
    if (current.running) {
      wasRunning.current = true;
      return;
    }
    if (!wasRunning.current) return;
    wasRunning.current = false;
    onWritten();
    if (current.promptsWritten > 0) {
      toast.success(t('doneToast', { count: current.promptsWritten }), {
        action: { label: t('reviewButton'), onClick: () => onReview(current.id) },
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current?.running, current?.id]);

  if (!current) return null;

  const left = Math.max(0, current.groups - current.groupsWritten);
  const stop = async () => {
    setBusy(true);
    const result = await stopKeywordImport(current.id);
    setBusy(false);
    if (!result.ok) failed(result);
  };
  const next = async () => {
    setBusy(true);
    const result = await writeNextKeywordGroups(current.id);
    setBusy(false);
    if (!result.ok) {
      failed(result);
      return;
    }
    const read = await getKeywordImport(current.id);
    if (read.ok) setCurrent(read.import);
  };
  const dismiss = () => {
    window.localStorage.setItem(dismissedKey(brandId), current.id);
    setCurrent(null);
  };

  const step =
    current.status === 'uploading' || current.status === 'grouping'
      ? t('stepGrouping', { count: current.keywords })
      : t('stepWriting', { written: current.groupsWritten, groups: current.groups });

  return (
    <div className="mb-4 rounded-lg border bg-card p-3 text-sm" data-slot="keyword-import-card">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        {current.running ? (
          <Loader2 className="h-4 w-4 shrink-0 animate-spin text-muted-foreground" />
        ) : (
          <Check className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
        )}
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium">
            {current.running
              ? t('runningTitle', { file: current.fileName ?? t('pastedList') })
              : t('doneTitle', { count: current.promptsWritten, groups: current.groupsWritten })}
          </p>
          <p className="text-xs text-muted-foreground">
            {current.running
              ? step
              : t('doneDetail', {
                  keywords: current.keywords,
                  covered: current.covered,
                  groups: current.groups,
                })}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {current.running && canManage && (
            <Button size="sm" variant="outline" className="gap-1.5" onClick={stop} disabled={busy}>
              <Square className="h-3 w-3" />
              {t('stop')}
            </Button>
          )}
          {!current.running && current.promptsWritten > 0 && (
            <Button size="sm" variant="outline" onClick={() => onReview(current.id)}>
              {t('reviewButton')}
            </Button>
          )}
          {!current.running && canManage && current.status === 'ready' && left > 0 && (
            <Button size="sm" onClick={next} disabled={busy} className="gap-1.5">
              {busy && <Loader2 className="h-3 w-3 animate-spin" />}
              {t('writeNext')}
            </Button>
          )}
          {!current.running && (
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={t('close')}
              onClick={dismiss}
              className="text-muted-foreground"
            >
              <X className="h-3.5 w-3.5" />
            </Button>
          )}
        </div>
      </div>
      {!current.running && current.stopReason === 'ai_limit' && (
        <p className="mt-2 text-xs text-amber-700 dark:text-amber-400">{t('aiLimit')}</p>
      )}
      {!current.running && current.stopReason === 'stopped' && (
        <p className="mt-2 text-xs text-muted-foreground">{t('stopped')}</p>
      )}
      {!current.running && (current.status === 'failed' || current.stopReason === 'failed') && (
        <p className="mt-2 text-xs text-destructive">{t('failed')}</p>
      )}
      {!current.running && current.status === 'ready' && left > 0 && (
        <p className="mt-2 text-xs text-muted-foreground">
          {t('groupsLeft', { count: left, rounds: ROUNDS_PER_DAY })}
        </p>
      )}
    </div>
  );
}
