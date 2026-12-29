'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Check, FileUp, Layers, ListChecks, Loader2, Square, X } from 'lucide-react';
import { NoKeywordList } from '@/components/onboarding-guide/first-week-welcome';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { SEGMENT_OFF, SEGMENT_ON } from '@/components/ui/segmented';
import { InfoTip } from '@/components/settings/info-tip';
import { cn } from '@/lib/utils';
import { formatNumber } from '@/lib/format';
import { FUNNEL_STAGES, type FunnelStage } from '@/lib/funnel-stages';
import { STAGE_TONE } from '@/lib/label-tones';
import { readKeywordText, type KeywordFile } from '@/lib/keyword-import';
import {
  createKeywordImport,
  getKeywordImport,
  sendKeywordImportChunk,
  startKeywordImport,
  stopKeywordImport,
  type KeywordImport,
} from '@/lib/actions/keyword-imports';
import { NO_ANSWER } from '@/lib/api-failure';
import { getLatestKeywordImport } from '@/lib/prompt-tab-reads';
import { ROUNDS_PER_DAY } from '@/lib/prompts/keyword-import-rounds';
import { readKeywordFile } from '@/lib/keyword-file';
import { KeywordGroupsStep, POLL_MS, useImportFailure } from './_keyword-groups';
import { KeywordListStep } from './_keyword-list';

/**
 * Prompts › Suggestions › Find New Prompts › Your own keywords (#3645,
 * 00731): the brand's keywords (_keyword-list.tsx), and with none yet, or to
 * add more, a pasted list or a keyword file, turned into prompt suggestions.
 * The list is read here, in the browser, and its keywords sent in parts; the
 * API groups them with no model, the window shows the groups
 * (_keyword-groups.tsx), and only the ones kept are written, in the
 * background. The card above the list follows the import until it is done.
 */

/** Keywords a part sends: small enough for a server action's 1 MB body. */
const SEND_SIZE = 2_500;
type Mode = 'file' | 'paste';

export function KeywordImportDialog({
  brandId,
  language,
  importId = null,
  open,
  onOpenChange,
  onStarted,
}: {
  brandId: string;
  /** The page's language when it isn't the brand's; the brand's otherwise. */
  language?: string;
  /** An import whose groups wait: the window opens on them; without one, on the brand's keywords. */
  importId?: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Grouping or writing began: the card reads the import anew. */
  onStarted: () => void;
}) {
  const t = useTranslations('prompts.suggestions.keywordImport');
  const tFunnel = useTranslations('insights.funnel');
  const failed = useImportFailure();
  const stagesId = useId();
  const pasteHintId = useId();
  // The list sent from this window, while its groups show.
  const [sentId, setSentId] = useState<string | null>(null);
  // The brand's keywords, or the step that adds some: `first` when it has none yet.
  const [step, setStep] = useState<'list' | 'add' | 'first'>('list');
  const [mode, setMode] = useState<Mode>('paste');
  const [fileName, setFileName] = useState<string | null>(null);
  const [pasted, setPasted] = useState('');
  const [read, setRead] = useState<KeywordFile | null>(null);
  const [reading, setReading] = useState(false);
  const [unreadable, setUnreadable] = useState(false);
  // Auto takes a group's stage from its keywords; ticked ones hold it to those.
  const [auto, setAuto] = useState(true);
  const [ticked, setTicked] = useState<FunnelStage[]>([...FUNNEL_STAGES]);
  const [sending, setSending] = useState<{ sent: number; total: number } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const reset = () => {
    setSentId(null);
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
      setRead(await readKeywordFile(file));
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
  // One stage stays ticked: prompts are written for something.
  const toggleStage = (stage: FunnelStage) =>
    setTicked((prev) => {
      const next = FUNNEL_STAGES.filter((s) => (s === stage) !== prev.includes(s));
      return next.length > 0 ? next : prev;
    });

  const handleGroup = async () => {
    if (keywords.length === 0) return;
    const parts = Math.ceil(keywords.length / SEND_SIZE);
    setSending({ sent: 0, total: parts });
    const created = await createKeywordImport({
      brandId,
      fileName: mode === 'file' ? (fileName ?? undefined) : undefined,
      language,
      stages: auto ? [...FUNNEL_STAGES] : ticked,
    }).catch(() => NO_ANSWER);
    if (!created.ok) {
      setSending(null);
      failed(created);
      return;
    }
    for (let seq = 0; seq < parts; seq++) {
      const part = keywords.slice(seq * SEND_SIZE, (seq + 1) * SEND_SIZE);
      const sent = await sendKeywordImportChunk(created.id, seq, part).catch(() => NO_ANSWER);
      if (!sent.ok) {
        setSending(null);
        failed(sent);
        return;
      }
      setSending({ sent: seq + 1, total: parts });
    }
    const started = await startKeywordImport(created.id).catch(() => NO_ANSWER);
    setSending(null);
    if (!started.ok) {
      failed(started);
      return;
    }
    setSentId(created.id);
    onStarted();
  };

  const close = () => {
    if (sending) return;
    reset();
    setStep('list');
    onOpenChange(false);
  };
  const writing = () => {
    close();
    onStarted();
  };
  const shownId = sentId ?? importId;

  if (shownId) {
    return (
      <Dialog open={open} onOpenChange={(next) => !next && close()}>
        <DialogContent
          // A store's groups have their catalog item beside the topic.
          className="sm:max-w-3xl lg:has-data-[slot=keyword-catalog]:max-w-[min(64rem,calc(100%-2rem))]"
          data-slot="keyword-import-dialog"
        >
          <KeywordGroupsStep
            key={shownId}
            brandId={brandId}
            importId={shownId}
            onBack={sentId ? () => setSentId(null) : undefined}
            onClose={close}
            onWriting={writing}
          />
        </DialogContent>
      </Dialog>
    );
  }

  if (step === 'list') {
    return (
      <Dialog open={open} onOpenChange={(next) => !next && close()}>
        <DialogContent className="sm:max-w-3xl" data-slot="keyword-import-dialog">
          <KeywordListStep
            key={brandId}
            brandId={brandId}
            onAdd={() => setStep('add')}
            onEmpty={() => setStep('first')}
            onClose={close}
            onWriting={writing}
          />
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? onOpenChange(true) : close())}>
      <DialogContent
        // On a low screen it scrolls: its × and Group were off the screen.
        className="max-h-[calc(100dvh-1rem)] overflow-y-auto sm:max-w-xl"
        data-slot="keyword-import-dialog"
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-1.5">
            {t('title')}
            <InfoTip
              label={t('infoLabel')}
              text={[t('info'), t('infoVolume'), t('infoLimit', { rounds: ROUNDS_PER_DAY })]}
            />
          </DialogTitle>
          <DialogDescription>
            {t('description')}
            {step === 'add' && ` ${t('pick.addHint')}`}
          </DialogDescription>
        </DialogHeader>

        <div
          role="group"
          aria-label={t('title')}
          className="inline-flex h-8 w-fit rounded-lg border bg-transparent p-0.5 text-sm dark:bg-muted/40"
        >
          {(['paste', 'file'] as const).map((m) => (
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
          <div className="space-y-1.5">
            <textarea
              value={pasted}
              onChange={(e) => onPaste(e.target.value)}
              rows={6}
              // Empty, with the caret in it: example words in grey read as a list
              // already there, and a click seemed to do nothing (owner, 29 Dec 2026).
              autoFocus
              aria-label={t('modePaste')}
              aria-describedby={pasteHintId}
              className="block w-full rounded-lg border bg-transparent p-3 text-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
            <p id={pasteHintId} className="text-xs text-muted-foreground">
              {t('pasteHint')}{' '}
              {t('pasteExample', { words: t('pastePlaceholder').split('\n').join(' · ') })}
            </p>
          </div>
        )}

        {/* Always there, and as tall empty as full: coming up at the first letter it
            made the window grow and jump (owner, 29 Dec 2026). */}
        <div
          className="grid items-center rounded-lg border p-3 text-sm *:col-start-1 *:row-start-1"
          data-slot="keyword-import-summary"
        >
          {/* Keeps the room of a full one, also where its lines wrap. */}
          <div aria-hidden className="invisible">
            <p className="font-medium">{t('summary', { count: 1 })}</p>
            <p className="text-xs">{t('summaryRows', { rows: '1', repeated: 0, skipped: 0 })}</p>
            <p className="text-xs">{t('noVolumeColumn')}</p>
          </div>
          {unreadable || (read && keywords.length === 0) ? (
            <p className="text-destructive">{t(unreadable ? 'unreadable' : 'noKeywords')}</p>
          ) : !read ? (
            <p className="text-xs text-muted-foreground">{t('summaryEmpty')}</p>
          ) : (
            <div data-slot="keyword-import-read">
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
        </div>

        <div className="space-y-2 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <span id={stagesId} className="text-muted-foreground">
              {t('stage')}
            </span>
            <div
              role="group"
              aria-labelledby={stagesId}
              className="inline-flex h-8 rounded-lg border bg-transparent p-0.5 dark:bg-muted/40"
            >
              {([true, false] as const).map((value) => (
                <button
                  key={String(value)}
                  type="button"
                  aria-pressed={auto === value}
                  onClick={() => setAuto(value)}
                  className={cn(
                    'rounded-md px-3 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    auto === value ? SEGMENT_ON + ' font-medium' : SEGMENT_OFF,
                  )}
                >
                  {t(value ? 'stageAuto' : 'stagePick')}
                </button>
              ))}
            </div>
          </div>
          {auto ? (
            <p className="text-xs text-muted-foreground">{t('stageAutoHint')}</p>
          ) : (
            <div
              role="group"
              aria-labelledby={stagesId}
              className="flex flex-wrap items-center gap-1.5"
              data-slot="keyword-stage-picks"
            >
              {FUNNEL_STAGES.map((stage) => {
                const on = ticked.includes(stage);
                return (
                  <button
                    key={stage}
                    type="button"
                    data-stage={stage}
                    aria-pressed={on}
                    title={tFunnel(`stage.${stage}.hint`)}
                    onClick={() => toggleStage(stage)}
                    className={cn(
                      'inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      on ? STAGE_TONE[stage] : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {on && <Check aria-hidden className="h-3 w-3" />}
                    {tFunnel('stageLabel', {
                      name: tFunnel(`stage.${stage}.name`),
                      code: tFunnel(`stage.${stage}.code`),
                    })}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {step !== 'add' && <NoKeywordList brandId={brandId} onLeave={close} />}
        <DialogFooter>
          <Button
            variant="outline"
            onClick={step === 'add' ? () => (reset(), setStep('list')) : close}
            disabled={!!sending}
          >
            {t(step === 'add' ? 'back' : 'cancel')}
          </Button>
          <Button
            onClick={() => void handleGroup()}
            disabled={keywords.length === 0 || !!sending || reading}
            className="gap-2"
            data-action="suggestions.groupKeywords"
          >
            {sending ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Layers className="h-3.5 w-3.5" />
            )}
            {sending ? t('sending', { sent: sending.sent, total: sending.total }) : t('group')}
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
 * as they run, with Stop; its groups while they wait to be checked; once
 * written, Review to see its prompts under their groups, and Write next for
 * the next groups. Check and Write next open the groups' step (`onGroups`),
 * Your keywords the brand's list (`onList`).
 * `reloadKey` changes when work starts here. `onWritten` reloads the list as
 * a round ends.
 */
export function KeywordImportCard({
  brandId,
  reloadKey,
  canManage,
  onWritten,
  onReview,
  onGroups,
  onList,
}: {
  brandId: string;
  reloadKey: number;
  canManage: boolean;
  onWritten: () => void;
  onReview: (importId: string) => void;
  onGroups: (importId: string) => void;
  onList: () => void;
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
    if (current.promptsWritten > 0) {
      onWritten();
      toast.success(t('doneToast', { count: current.promptsWritten }), {
        action: { label: t('reviewButton'), onClick: () => onReview(current.id) },
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current?.running, current?.id]);

  // A list whose sending broke off has nothing to show.
  if (!current || (current.status === 'uploading' && !current.running)) return null;

  const left = current.status === 'ready' ? current.groupsWaiting : 0;
  // Grouped and not written yet: its groups wait to be checked.
  const toCheck = !current.running && left > 0 && current.groupsWritten === 0;
  if (toCheck && !canManage) return null;
  // Every keyword is in a tracked prompt already: no group was made.
  const allCovered =
    current.status === 'ready' && current.groups + current.groupsWritten + left === 0;
  // Its keywords in use: covered by a tracked prompt, or written for already.
  const used = Math.min(current.keywords, current.covered + current.used);
  const showsUse = !current.running && !toCheck && !allCovered && current.keywords > 0;
  const stop = async () => {
    setBusy(true);
    const result = await stopKeywordImport(current.id);
    setBusy(false);
    if (!result.ok) failed(result);
  };
  const dismiss = () => {
    window.localStorage.setItem(dismissedKey(brandId), current.id);
    setCurrent(null);
  };

  const step =
    current.status === 'uploading' || current.status === 'grouping'
      ? t('groupingTitle')
      : t('stepWriting', { written: current.groupsWritten, groups: current.groups });

  return (
    <div className="mb-4 rounded-lg border bg-card p-3 text-sm" data-slot="keyword-import-card">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        {current.running ? (
          <Loader2 className="h-4 w-4 shrink-0 animate-spin text-muted-foreground" />
        ) : toCheck ? (
          <ListChecks className="h-4 w-4 shrink-0 text-muted-foreground" />
        ) : (
          <Check className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
        )}
        <div className="min-w-0 flex-1">
          <p className="font-medium">
            {current.running
              ? t('runningTitle', { file: current.fileName ?? t('pastedList') })
              : toCheck
                ? t('groupsTitle', { groups: left, keywords: current.keywords })
                : allCovered
                  ? t('allCovered')
                  : t('doneTitle', {
                      count: current.promptsWritten,
                      groups: current.groupsWritten,
                    })}
          </p>
          <p className="text-xs text-muted-foreground">
            {current.running
              ? step
              : toCheck
                ? t('checkHint')
                : t('doneDetail', { keywords: current.keywords, groups: current.groups })}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {current.running && current.status === 'writing' && canManage && (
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
          {canManage && current.status === 'ready' && !current.running && current.keywords > 0 && (
            <Button size="sm" variant="outline" onClick={onList}>
              {t('pick.open')}
            </Button>
          )}
          {canManage && left > 0 && !current.running && (
            <Button size="sm" onClick={() => onGroups(current.id)}>
              {toCheck ? t('check') : t('writeNext')}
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
        <p className="mt-2 text-xs text-destructive">
          {current.status === 'failed' ? t('groupsFailed') : t('failed')}
        </p>
      )}
      {showsUse && (
        <div className="mt-3 space-y-1.5 text-xs text-muted-foreground" data-slot="keyword-use">
          <div aria-hidden className="h-1.5 overflow-hidden rounded-full bg-muted">
            <div
              className="h-full rounded-full bg-emerald-600 dark:bg-emerald-400"
              style={{ width: `${(used / current.keywords) * 100}%` }}
            />
          </div>
          <p className="flex flex-wrap gap-x-4 gap-y-1">
            <span className="inline-flex items-center gap-1.5">
              <span
                aria-hidden
                className="h-2 w-2 rounded-full bg-emerald-600 dark:bg-emerald-400"
              />
              {t('keywordsUsed', { count: used })}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden className="h-2 w-2 rounded-full border bg-muted" />
              {t('keywordsWaiting', { count: current.keywords - used })}
            </span>
          </p>
          {left > 0 && <p>{t('nextHint', { rounds: ROUNDS_PER_DAY })}</p>}
        </div>
      )}
    </div>
  );
}
