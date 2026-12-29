'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, Loader2, Minus, Plus, Upload } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { usePlatformConfirm } from '@/components/prompts/platform-confirm';
import { StageBadge } from '@/components/prompts/stage-badge';
import { useWaitingForSpotToast } from '@/components/prompts/waiting-for-spot';
import { useServerErrorText } from '@/hooks/use-server-error';
import {
  finishPromptFill,
  getPromptFill,
  getPromptFillReview,
  getPromptFillSplit,
  startPromptFill,
  type FillReview,
} from '@/lib/actions/prompt-fill';
import { trackAllSuggestions } from '@/lib/actions/prompt-suggestions';
import { suggestionOrigin } from '@/lib/prompt-origin';
import { cellsToText, parseCsv, parsePasted, promptColumn } from '@/lib/prompt-import';
import { cleanPromptText } from '@/lib/prompt-text';
import {
  changeSplit,
  tomorrowCount,
  withOwnList,
  type FillPartState,
  type FillShare,
  type FillSource,
  type FillSplit,
  type PromptFill,
} from '@/lib/prompts/fill';
import { cn } from '@/lib/utils';

/** Each source's colour, on its dot and its part of the bar. */
const TONE: Record<FillSource, string> = {
  catalog: 'bg-amber-500',
  keywords: 'bg-blue-500',
  own: 'bg-foreground',
  gsc: 'bg-rose-500',
  fanout: 'bg-teal-500',
  follow_up: 'bg-violet-500',
};

/** How often the list being written is read again. */
const POLL_MS = 4000;
/** From this many slots on, a press moves five. */
const FIVES_FROM = 100;

type Step = 'loading' | 'failed' | 'split' | 'own' | 'writing' | 'review';

/** Rows of a pasted text or a file as prompts: the "Prompt" column, or the first one. */
export function promptLines(rows: string[][]): string[] {
  const { column, hasHeader } = promptColumn(rows);
  const seen = new Set<string>();
  return rows.slice(hasHeader ? 1 : 0).flatMap((row) => {
    const text = cleanPromptText(row[column] ?? '');
    const key = text?.toLowerCase();
    if (!text || !key || seen.has(key)) return [];
    seen.add(key);
    return [text];
  });
}

function Dot({ source }: { source: FillSource }) {
  return <span aria-hidden className={cn('size-2 shrink-0 rounded-[2px]', TONE[source])} />;
}

function TomorrowTag() {
  const t = useTranslations('playbooks.fill');
  return (
    <span className="rounded-full bg-gold/15 px-2 py-px text-[11px] font-medium text-gold-foreground">
      {t('tomorrow')}
    </span>
  );
}

/**
 * Fill your prompt quota (owner, 2026-12-29): the free slots split over where
 * prompts come from, which the person changes; their own list; the writing,
 * which goes on with the window closed; and the list to review. The ones kept
 * are tracked on the platforms picked then, and none before that. It opens on
 * the last fill where it stands.
 */
export function FillPromptsDialog({
  brandId,
  open,
  onOpenChange,
  onChanged,
}: {
  brandId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** A fill started or its prompts tracked: the playbook is read again. */
  onChanged: () => void;
}) {
  const [step, setStep] = useState<Step>('loading');
  const [split, setSplit] = useState<(FillSplit & { free: number }) | null>(null);
  // The split as the person left it, while they give their own list.
  const [sources, setSources] = useState<FillShare[] | null>(null);
  const [fill, setFill] = useState<PromptFill | null>(null);
  const [review, setReview] = useState<FillReview | null>(null);
  const t = useTranslations('playbooks.fill');

  const loadSplit = async () => {
    setStep('loading');
    setSources(null);
    const read = await getPromptFillSplit(brandId).catch(() => ({ ok: false }) as const);
    if (read.ok) setSplit({ ...read.split, free: read.free });
    setStep(read.ok ? 'split' : 'failed');
  };
  const loadReview = async () => {
    const read = await getPromptFillReview(brandId);
    setReview(read);
    // Nothing found to review still says why, right after the writing.
    setStep('review');
  };

  // Where the last fill stands decides the first screen.
  useEffect(() => {
    if (!open) return;
    let gone = false;
    const start = async () => {
      try {
        const last = await getPromptFill(brandId);
        if (gone) return;
        setFill(last);
        if (last?.status === 'writing') setStep('writing');
        else if (last?.status === 'ready') {
          const read = await getPromptFillReview(brandId);
          if (gone) return;
          setReview(read);
          setStep('review');
        } else {
          const read = await getPromptFillSplit(brandId);
          if (gone) return;
          if (read.ok) setSplit({ ...read.split, free: read.free });
          setStep(read.ok ? 'split' : 'failed');
        }
      } catch (err) {
        console.error('[playbook] could not open the prompt fill:', err);
        if (!gone) setStep('failed');
      }
    };
    void start();
    return () => {
      gone = true;
    };
  }, [open, brandId]);

  // While it is written, read where it stands.
  useEffect(() => {
    if (!open || step !== 'writing') return;
    let gone = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const now = await getPromptFill(brandId);
        if (gone) return;
        setFill(now);
        if (now && now.status !== 'writing') {
          const read = await getPromptFillReview(brandId);
          if (gone) return;
          setReview(read);
          setStep('review');
          return;
        }
      } catch (err) {
        console.error('[playbook] could not read the prompt fill:', err);
      }
      if (!gone) timer = setTimeout(() => void poll(), POLL_MS);
    };
    timer = setTimeout(() => void poll(), POLL_MS);
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [open, step, brandId]);

  const change = (next: boolean) => {
    onOpenChange(next);
    if (!next) {
      // The next opening starts from where the fill stands then.
      setStep('loading');
      setReview(null);
      setSources(null);
      onChanged();
    }
  };

  const write = async (shares: FillShare[], own: string[]) => {
    const mix = Object.fromEntries(shares.map((s) => [s.source, s.count]));
    const later = shares.filter((s) => s.state === 'tomorrow' && s.count > 0).map((s) => s.source);
    const failed = (failure: string) => {
      toast.error(
        failure === 'writing_limit' || failure === 'writing_off'
          ? t('limitNote')
          : failure === 'writing'
            ? t('busy')
            : t('startFailed'),
      );
      if (failure === 'writing') setStep('writing');
    };
    try {
      const started = await startPromptFill(brandId, {
        mix,
        own: own.slice(0, mix.own ?? 0),
        later,
      });
      if (!started.ok) return failed(started.failure);
      setFill({
        runId: '',
        status: 'writing',
        parts: shares
          .filter((s) => s.count > 0)
          .map((s) => ({
            source: s.source,
            want: s.count,
            state: s.state === 'tomorrow' ? 'tomorrow' : 'waiting',
            ids: [],
          })),
      });
      setStep('writing');
    } catch (err) {
      console.error('[playbook] could not start the prompt fill:', err);
      failed('failed');
    }
  };

  return (
    <Dialog open={open} onOpenChange={change}>
      <DialogContent
        className="flex max-h-[90vh] flex-col gap-0 p-0 sm:max-w-2xl"
        data-slot="fill-prompts"
        data-step={step}
      >
        {step === 'loading' && (
          <>
            <Head title={t('loading')} />
            <div className="flex h-64 items-center justify-center">
              <Loader2 className="size-5 animate-spin text-muted-foreground" />
            </div>
          </>
        )}
        {step === 'failed' && (
          <>
            <Head title={t('loadFailed')} />
            <Foot>
              <Button onClick={() => void loadSplit()}>{t('retry')}</Button>
            </Foot>
          </>
        )}
        {step === 'split' && split && (
          <SplitStep
            split={split}
            start={sources ?? split.sources}
            onNext={(next) => {
              setSources(next);
              if (next.some((s) => s.source === 'own' && s.count > 0)) setStep('own');
              else return write(next, []);
            }}
          />
        )}
        {step === 'own' && sources && (
          <OwnStep
            count={sources.find((s) => s.source === 'own')?.count ?? 0}
            onBack={() => setStep('split')}
            onNext={(lines) => write(withOwnList(sources, lines.length), lines)}
          />
        )}
        {step === 'writing' && fill && <WritingStep fill={fill} />}
        {step === 'review' && (
          <ReviewStep
            key={`${review?.fill.runId}-${review?.suggestions.length}`}
            brandId={brandId}
            review={review}
            onAgain={() => void loadSplit()}
            onReload={() => void loadReview()}
            onDone={() => change(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function Head({ title, about }: { title: string; about?: React.ReactNode }) {
  return (
    <DialogHeader className="px-5 pt-5 pb-3">
      <DialogTitle className="pe-6">{title}</DialogTitle>
      {about ? <DialogDescription>{about}</DialogDescription> : null}
    </DialogHeader>
  );
}

function Foot({ note, children }: { note?: string; children: React.ReactNode }) {
  return (
    <DialogFooter className="mx-0 mb-0 flex-row flex-wrap items-center gap-2 border-t px-5 py-3">
      {note ? (
        <span className="me-auto min-w-0 text-xs text-muted-foreground sm:max-w-[60%]">{note}</span>
      ) : null}
      {children}
    </DialogFooter>
  );
}

function SplitStep({
  split,
  start,
  onNext,
}: {
  split: FillSplit & { free: number };
  /** The counts to open on: the split's, or as the person left them. */
  start: FillShare[];
  onNext: (sources: FillShare[]) => Promise<void> | void;
}) {
  const t = useTranslations('playbooks.fill');
  const [sources, setSources] = useState(start);
  const [touched, setTouched] = useState<ReadonlySet<FillSource>>(new Set());
  const [busy, setBusy] = useState(false);
  const step = split.total >= FIVES_FROM ? 5 : 1;

  if (split.total === 0) {
    return <Head title={t('noFreeTitle')} about={t('noFree')} />;
  }

  const move = (source: FillSource, by: number) => {
    const next = new Set(touched).add(source);
    setSources(changeSplit(sources, source, by, next));
    setTouched(next);
  };
  const later = sources.some((s) => s.state === 'tomorrow' && s.count > 0);

  return (
    <>
      <Head
        title={t('title', { count: split.total })}
        about={
          split.free > split.total
            ? `${t('capped', { free: split.free, count: split.total })} ${t('about')}`
            : t('about')
        }
      />
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-5 pb-3">
        <div className="flex h-2 gap-0.5 overflow-hidden rounded-full" aria-hidden>
          {sources
            .filter((s) => s.count > 0)
            .map((s) => (
              <span
                key={s.source}
                className={cn('h-full', TONE[s.source], s.state === 'tomorrow' && 'opacity-50')}
                style={{ flexGrow: s.count, flexBasis: 0 }}
              />
            ))}
        </div>
        {later && (
          <p className="rounded-lg border border-gold/35 bg-gold/12 px-3 py-2 text-sm">
            {t('tomorrowNote')}
          </p>
        )}
        <ul className="divide-y">
          {sources.map((s) => {
            const name = t(`sources.${s.source}.name`);
            const closed = s.state === 'closed';
            return (
              <li key={s.source} className="flex items-center gap-3 py-2.5" data-source={s.source}>
                <Dot source={s.source} />
                <div className={cn('min-w-0 flex-1', closed && 'text-muted-foreground')}>
                  <div className="flex flex-wrap items-center gap-1.5 text-sm font-medium">
                    {name}
                    {s.state === 'tomorrow' && <TomorrowTag />}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {closed ? t(`closed.${s.source}`) : t(`sources.${s.source}.about`)}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <Button
                    variant="outline"
                    size="icon-sm"
                    aria-label={t('less', { source: name })}
                    disabled={busy || s.count === 0}
                    onClick={() => move(s.source, -step)}
                  >
                    <Minus />
                  </Button>
                  <span className="w-8 text-center text-sm font-medium tabular-nums" data-count>
                    {s.count}
                  </span>
                  <Button
                    variant="outline"
                    size="icon-sm"
                    aria-label={t('more', { source: name })}
                    disabled={
                      busy || closed || s.count >= Math.min(split.total, s.most ?? split.total)
                    }
                    onClick={() => move(s.source, step)}
                  >
                    <Plus />
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      </div>
      <Foot note={t('splitFoot')}>
        {sources.some((s, i) => s.count !== split.sources[i]?.count) && (
          <Button
            variant="ghost"
            disabled={busy}
            onClick={() => {
              setSources(split.sources);
              setTouched(new Set());
            }}
          >
            {t('reset')}
          </Button>
        )}
        <Button
          disabled={busy}
          data-action="fill-next"
          onClick={async () => {
            setBusy(true);
            await onNext(sources);
            setBusy(false);
          }}
        >
          {busy && <Loader2 className="animate-spin" />}
          {t('next')}
        </Button>
      </Foot>
    </>
  );
}

function OwnStep({
  count,
  onBack,
  onNext,
}: {
  count: number;
  onBack: () => void;
  onNext: (lines: string[]) => Promise<void>;
}) {
  const t = useTranslations('playbooks.fill');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const id = useId();
  const lines = useMemo(() => promptLines(parsePasted(text)), [text]);

  const readFile = async (picked: File) => {
    try {
      const name = picked.name.toLowerCase();
      let rows: string[][];
      if (name.endsWith('.xlsx')) {
        const { readSheet } = await import('read-excel-file/browser');
        rows = cellsToText((await readSheet(picked)) as unknown[][]);
      } else {
        const read = await picked.text();
        rows = name.endsWith('.csv') ? parseCsv(read) : parsePasted(read);
      }
      const found = promptLines(rows);
      if (found.length === 0) throw new Error('no prompts');
      setText(found.join('\n'));
    } catch {
      toast.error(t('ownBadFile'));
    }
  };
  const next = async (use: string[]) => {
    setBusy(true);
    await onNext(use);
    setBusy(false);
  };

  return (
    <>
      <Head title={t('ownTitle')} about={t('ownAbout', { count })} />
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-5 pb-3">
        <Textarea
          id={id}
          aria-label={t('ownTitle')}
          className="h-56 resize-none"
          placeholder={t('ownPlaceholder')}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <div className="flex min-h-8 flex-wrap items-center gap-2 text-sm">
          <input
            ref={file}
            type="file"
            hidden
            accept=".xlsx,.csv,.txt"
            onChange={(e) => {
              const picked = e.target.files?.[0];
              e.target.value = '';
              if (picked) void readFile(picked);
            }}
          />
          <Button variant="outline" size="sm" onClick={() => file.current?.click()}>
            <Upload />
            {t('ownFile')}
          </Button>
          {lines.length > 0 && (
            <span className="text-muted-foreground" data-own-count={lines.length}>
              {lines.length > count
                ? t('ownOver', { count: lines.length, used: count })
                : t('ownCount', { count: lines.length })}
            </span>
          )}
        </div>
      </div>
      <Foot>
        <Button variant="ghost" className="me-auto" disabled={busy} onClick={onBack}>
          {t('back')}
        </Button>
        <Button variant="outline" disabled={busy} onClick={() => void next([])}>
          {t('ownSkip')}
        </Button>
        <Button
          disabled={busy || lines.length === 0}
          data-action="fill-own"
          onClick={() => void next(lines.slice(0, count))}
        >
          {busy && <Loader2 className="animate-spin" />}
          {t('next')}
        </Button>
      </Foot>
    </>
  );
}

const ENDED: readonly FillPartState[] = ['ready', 'reviewed'];

function WritingStep({ fill }: { fill: PromptFill }) {
  const t = useTranslations('playbooks.fill');
  return (
    <>
      <Head title={t('writingTitle')} about={t('writingAbout')} />
      <ul className="min-h-0 flex-1 divide-y overflow-y-auto px-5 pb-5">
        {fill.parts.map((p) => (
          <li key={p.source} className="flex items-center gap-3 py-2.5 text-sm" data-part={p.state}>
            <Dot source={p.source} />
            <span className="min-w-0 flex-1 font-medium">{t(`sources.${p.source}.name`)}</span>
            <span className="flex shrink-0 items-center gap-1.5 text-muted-foreground tabular-nums">
              {p.state === 'writing' ? (
                <>
                  <Loader2 aria-hidden className="size-3.5 animate-spin" />
                  {t('written', { count: p.ids.length, total: p.want })}
                </>
              ) : ENDED.includes(p.state) ? (
                <>
                  <Check aria-hidden className="size-3.5 text-emerald-600 dark:text-emerald-400" />
                  {t('found', { count: p.ids.length })}
                </>
              ) : p.state === 'tomorrow' ? (
                <TomorrowTag />
              ) : (
                t(`state.${p.state as 'waiting' | 'empty' | 'limit' | 'failed'}`)
              )}
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}

function ReviewStep({
  brandId,
  review,
  onAgain,
  onReload,
  onDone,
}: {
  brandId: string;
  review: FillReview | null;
  onAgain: () => void;
  onReload: () => void;
  onDone: () => void;
}) {
  const t = useTranslations('playbooks.fill');
  const { askPlatforms } = usePlatformConfirm();
  const waitingToast = useWaitingForSpotToast();
  const serverError = useServerErrorText();
  const suggestions = useMemo(() => review?.suggestions ?? [], [review]);
  // No more start ticked than the plan has room for.
  const [picked, setPicked] = useState<ReadonlySet<string>>(
    () => new Set(suggestions.slice(0, review?.free ?? 0).map((s) => s.id)),
  );
  const [only, setOnly] = useState<FillSource | null>(null);
  const [busy, setBusy] = useState(false);
  const sourceOf = useMemo(
    () => new Map((review?.fill.parts ?? []).flatMap((p) => p.ids.map((id) => [id, p.source]))),
    [review],
  );

  const parts = review?.fill.parts ?? [];
  const later = review ? tomorrowCount(review.fill) : 0;
  // Slots the last writing left free: what was asked for and not found.
  const asked = parts.filter((p) => p.state !== 'tomorrow' && p.state !== 'reviewed');
  const short = asked.reduce((sum, p) => sum + Math.max(0, p.want - p.ids.length), 0);
  const notes = [
    later > 0 && t('laterNote', { count: later }),
    parts.some((p) => p.state === 'limit') && t('limitNote'),
    parts.some((p) => p.state === 'failed') && t('failedNote'),
    short > 0 &&
      !parts.some((p) => p.state === 'limit' || p.state === 'failed') &&
      t('freeNote', { count: short }),
  ].filter(Boolean);

  if (suggestions.length === 0) {
    return (
      <>
        <Head title={t('nothingTitle')} about={notes.join(' ') || t('nothing')} />
        <Foot>
          <Button variant="outline" onClick={onAgain}>
            {t('again')}
          </Button>
        </Foot>
      </>
    );
  }

  const counts = new Map<FillSource, number>();
  for (const s of suggestions) {
    const source = sourceOf.get(s.id);
    if (source) counts.set(source, (counts.get(source) ?? 0) + 1);
  }
  const shown = only ? suggestions.filter((s) => sourceOf.get(s.id) === only) : suggestions;
  const toggle = (id: string) =>
    setPicked((was) => {
      const next = new Set(was);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const trackPicked = async () => {
    const ids = suggestions.filter((s) => picked.has(s.id)).map((s) => s.id);
    const engines = await askPlatforms(ids.length);
    if (!engines || !review) return;
    setBusy(true);
    try {
      const result = await trackAllSuggestions(ids, { ...engines, start: true });
      if (result.error) {
        toast.error(serverError({ error: result.error, code: result.code }, t('trackFailed')));
        // Some may be in: the list as it is now.
        onReload();
        return;
      }
      await finishPromptFill(brandId, review.fill.runId).catch((err) =>
        console.error('[playbook] the reviewed list was not noted:', err),
      );
      const waiting = result.waitingIds?.length ?? 0;
      if (!waitingToast('playbook', result.trackedIds.length - waiting, waiting)) {
        toast.success(t('tracked', { count: result.trackedIds.length }), {
          description: later > 0 ? t('laterNote', { count: later }) : undefined,
        });
      }
      onDone();
    } catch (err) {
      console.error('[playbook] could not track the prompts:', err);
      toast.error(t('trackFailed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Head
        title={t('reviewTitle', { count: suggestions.length })}
        about={notes.join(' ') || t('reviewAbout')}
      />
      <div className="flex flex-wrap gap-1.5 px-5 pb-3">
        {[null, ...counts.keys()].map((source) => (
          <button
            key={source ?? 'all'}
            type="button"
            aria-pressed={only === source}
            onClick={() => setOnly(source)}
            className={cn(
              'flex min-h-7 max-w-full items-center gap-1.5 rounded-full border px-2.5 py-1 text-start text-xs',
              only === source ? 'border-gold bg-gold/12 font-medium' : 'text-muted-foreground',
            )}
          >
            {source && <Dot source={source} />}
            {source ? t(`sources.${source}.name`) : t('all')}
            <span className="tabular-nums">{source ? counts.get(source) : suggestions.length}</span>
          </button>
        ))}
      </div>
      <ul className="min-h-0 flex-1 divide-y overflow-y-auto border-t px-5">
        {shown.map((s) => {
          const source = sourceOf.get(s.id);
          const detail = suggestionOrigin({ source: s.source, source_data: s.sourceData })?.detail;
          return (
            <li key={s.id}>
              <label className="flex cursor-pointer items-start gap-3 py-2.5" data-suggestion>
                <Checkbox
                  className="mt-0.5"
                  checked={picked.has(s.id)}
                  disabled={busy}
                  onCheckedChange={() => toggle(s.id)}
                />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium break-words">{s.suggestedText}</span>
                  {source && (
                    <span className="mt-0.5 flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
                      <Dot source={source} />
                      <span className="truncate">
                        {t(`sources.${source}.name`)}
                        {detail ? `: ${detail}` : ''}
                      </span>
                    </span>
                  )}
                </span>
                {s.topicName && (
                  <span className="max-w-32 shrink-0 truncate pt-0.5 text-xs text-muted-foreground max-sm:hidden">
                    {s.topicName}
                  </span>
                )}
                {s.funnelStage && <StageBadge stage={s.funnelStage} short />}
              </label>
            </li>
          );
        })}
      </ul>
      <Foot
        note={
          picked.size > (review?.free ?? 0)
            ? t('overFree', { count: review?.free ?? 0 })
            : t('restStay')
        }
      >
        <Button variant="ghost" disabled={busy} onClick={onAgain}>
          {t('again')}
        </Button>
        <Button
          disabled={busy || picked.size === 0}
          data-action="fill-track"
          onClick={() => void trackPicked()}
        >
          {busy && <Loader2 className="animate-spin" />}
          {t('track', { count: picked.size })}
        </Button>
      </Foot>
    </>
  );
}
