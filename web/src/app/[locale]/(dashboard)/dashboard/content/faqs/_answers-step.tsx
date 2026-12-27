'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import {
  ChevronDown,
  CircleCheck,
  Download,
  ExternalLink,
  Link2,
  Pencil,
  Radio,
  Send,
  TriangleAlert,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { LoadingDots } from '@/components/ui/loading-dots';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import { useRouter } from '@/i18n/navigation';
import {
  FAQ_TARGETS,
  checkFaqsLive,
  downloadFaqs,
  editFaqAnswer,
  readFaqTargets,
  sendFaqs,
  writeFaqAnswer,
  type FaqItem,
  type FaqSet,
  type FaqTarget,
  type FaqsResult,
} from '@/lib/content/faqs-client';
import { noteExport } from '@/lib/activity-log/note-transfer';
import { cn } from '@/lib/utils';
import {
  NumberDot,
  PageBanner,
  PageRail,
  RailAndPanel,
  Working,
  saveHtml,
  useFaqsFailure,
  useReason,
} from './_parts';
import type { StepProps } from './_steps';
import { useSets } from './_use-sets';

const chosenOf = (set: FaqSet) => set.items.filter((i) => i.kind === 'chosen');
const readyOf = (set: FaqSet) => chosenOf(set).filter((i) => i.answerState === 'ready');
const neededOf = (set: FaqSet) => chosenOf(set).filter((i) => i.answerState === 'needed');
/** Answers open when the page is first shown; the rest open on a click. */
const OPEN = 3;

/**
 * Steps 3 and 4: the answers of approved questions, to check, download or
 * send to the site as a draft; then the pages whose draft is there. Nothing
 * is published from here.
 */
export function AnswersStep({
  brandId,
  canManage,
  go,
  onChange,
  setId,
  sent,
}: StepProps & { setId: string; sent: boolean }) {
  const t = useTranslations('content.faqs');
  const tActions = useTranslations('readOnly.actions');
  const fail = useFaqsFailure();
  const reason = useReason();
  const router = useRouter();
  const { guard } = useUpgradeGate();
  const { sets, failed, reload, replace } = useSets(
    brandId,
    sent ? ['sent'] : ['approved', 'ready', 'sending'],
  );
  const [targets, setTargets] = useState<Record<string, FaqTarget | null> | null>(null);
  const [activeId, setActiveId] = useState(setId);
  const [busy, setBusy] = useState<string | null>(null);
  // The pages sent from here and not done yet: when none is left, step 4 opens.
  const sending = useRef<Set<string>>(new Set());

  useEffect(() => {
    let live = true;
    void readFaqTargets(brandId).then((r) => live && r.ok && setTargets(r.value.targets));
    return () => {
      live = false;
    };
  }, [brandId]);

  useEffect(() => {
    if (!sets || !sending.current.size) return;
    const mine = sending.current;
    const still = sets.some((s) => mine.has(s.id) && s.status === 'sending');
    if (still) return;
    const back = sets.filter((s) => mine.has(s.id) && s.status === 'ready').length;
    const done = mine.size - back;
    sending.current = new Set();
    onChange();
    if (back) toast.error(t('answers.notSent', { count: back }));
    if (done) {
      toast.success(t('sent.toast', { count: done }));
      if (!back) go('sent');
    }
  }, [sets, go, onChange, t]);

  if (sets === null) {
    return failed ? (
      <p className="py-10 text-center text-sm text-destructive">{t('errors.failed')}</p>
    ) : (
      <Skeleton className="h-96 w-full" />
    );
  }
  if (!sets.length) {
    return (
      <Card className="items-center py-14 text-center">
        <p className="text-sm text-muted-foreground">{t(sent ? 'sent.empty' : 'answers.empty')}</p>
        <Button variant="outline" onClick={() => go(sent ? 'answers' : 'questions')}>
          {t(sent ? 'steps.answers' : 'steps.questions')}
        </Button>
      </Card>
    );
  }

  const active = sets.find((s) => s.id === activeId) ?? sets[0];
  const targetOf = (set: FaqSet) => targets?.[set.id] ?? null;
  const full = sets.filter((s) => s.status !== 'approved' && readyOf(s).length > 0);
  const sendable = full.filter((s) => s.status === 'ready' && targetOf(s));
  const ready = sets.reduce((sum, s) => sum + readyOf(s).length, 0);
  const needed = sets.reduce((sum, s) => sum + neededOf(s).length, 0);

  const gated = (run: () => Promise<unknown>) =>
    guard(() => void run(), { action: tActions('faqs') });

  const download = (ids: string[], key: string) => async () => {
    setBusy(key);
    const result = await downloadFaqs(brandId, ids);
    setBusy(null);
    if (!result.ok) return fail(result);
    saveHtml(result.value);
    noteExport(brandId, 'content', 'html');
    reload();
  };
  const send = (ids: string[], key: string) =>
    gated(async () => {
      setBusy(key);
      const result = await sendFaqs(brandId, ids);
      setBusy(null);
      if (!result.ok) return fail(result);
      sending.current = new Set(ids);
      onChange();
      if (sent) go('answers', ids[0]);
      else reload();
    });
  const check = (id: string) =>
    gated(async () => {
      setBusy('check');
      const result = await checkFaqsLive(brandId, [id]);
      setBusy(null);
      if (!result.ok) return fail(result);
      if (result.value.published) {
        toast.success(t('sent.live'));
        go('result', id);
      } else toast.info(t(result.value.unread ? 'sent.unread' : 'sent.notLive'));
    });
  const change = async (run: () => Promise<FaqsResult<{ set: FaqSet | null }>>) => {
    const result = await run();
    if (result.ok) replace(result.value.set);
    else fail(result);
    return result.ok;
  };

  const target = sent ? active.target : targetOf(active);
  const name = (value: FaqTarget) => t(`targets.${value}`);
  const kinds = FAQ_TARGETS.filter((k) => sets.some((s) => s.target === k));
  const ids = full.map((s) => s.id).slice(0, 50);
  const working = active.status === 'approved' || active.status === 'sending';

  return (
    <div>
      {sent ? (
        <div
          role="status"
          className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-emerald-900 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-200"
        >
          <CircleCheck aria-hidden className="size-5 shrink-0" />
          <div className="min-w-0 flex-1 basis-60">
            <p className="text-sm font-semibold">
              {kinds.length === 1
                ? t('sent.title', { count: sets.length, target: name(kinds[0]) })
                : t('sent.titleMixed', { count: sets.length })}
            </p>
            <p className="text-xs">{t('sent.unchanged')}</p>
          </div>
          <Button variant="outline" disabled={busy !== null} onClick={download(ids, 'all')}>
            <Download aria-hidden />
            {t('downloadAll')}
          </Button>
        </div>
      ) : (
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl bg-card px-4 py-3 ring-1 ring-foreground/10">
          <div className="min-w-0 flex-1 basis-60">
            <p className="text-sm font-semibold">
              {t('answers.total', { pages: sets.length, ready, needed })}
            </p>
            <p className="text-xs text-muted-foreground">
              {targets === null
                ? null
                : sendable.length || sets.some((s) => targetOf(s))
                  ? t('answers.asDraft')
                  : t('answers.downloadOnly')}
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            <Button
              variant="outline"
              disabled={busy !== null || !full.length}
              onClick={download(ids, 'all')}
            >
              <Download aria-hidden />
              {t('downloadAll')}
            </Button>
            {canManage && sets.some((s) => targetOf(s)) && (
              <Button
                disabled={busy !== null || !sendable.length}
                onClick={() => send(sendable.map((s) => s.id).slice(0, 50), 'sendAll')()}
              >
                {busy === 'sendAll' ? <LoadingDots /> : <Send aria-hidden />}
                {t('answers.sendAll')}
              </Button>
            )}
          </div>
        </div>
      )}
      <RailAndPanel
        rail={
          <PageRail
            sets={sets}
            activeId={active.id}
            onPick={setActiveId}
            note={(set) =>
              sent ? (
                <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                  <CircleCheck aria-hidden className="size-3.5" />
                  {t('states.sent')}
                </span>
              ) : set.status === 'ready' ? (
                set.error ? (
                  <span className="text-red-700 dark:text-red-400">{t('answers.sendFailed')}</span>
                ) : (
                  t('answers.count', { ready: readyOf(set).length, needed: neededOf(set).length })
                )
              ) : (
                <Working>{t(`states.${set.status}`)}</Working>
              )
            }
          />
        }
      >
        <Card className="gap-0 overflow-hidden py-0">
          <PageBanner page={active.page} label={t('answers.forPage')}>
            {!working && (
              <Button
                variant="outline"
                disabled={busy !== null || !readyOf(active).length}
                onClick={download([active.id], 'one')}
              >
                <Download aria-hidden />
                {t('download')}
              </Button>
            )}
            {!working && canManage && (sent || active.downloadedAt) && (
              <Button
                variant="outline"
                disabled={busy !== null}
                title={t('sent.checkHint')}
                data-guide="faq-check"
                onClick={check(active.id)}
              >
                {busy === 'check' ? <LoadingDots /> : <Radio aria-hidden />}
                {t('sent.check')}
              </Button>
            )}
            {!working && canManage && target && (
              <Button
                variant={sent ? 'outline' : 'default'}
                disabled={busy !== null || !readyOf(active).length}
                onClick={() => send([active.id], 'send')()}
              >
                {busy === 'send' ? <LoadingDots /> : <Send aria-hidden />}
                {t(sent ? 'sent.again' : 'answers.send')}
              </Button>
            )}
            {sent && active.target === 'shopify' ? (
              <Button onClick={() => router.push('/dashboard/settings/integrations')}>
                <CircleCheck aria-hidden />
                {t('sent.approveThere')}
              </Button>
            ) : (
              sent &&
              active.target &&
              active.externalUrl && (
                <Button onClick={() => window.open(active.externalUrl!, '_blank', 'noopener')}>
                  <ExternalLink aria-hidden />
                  {t('sent.open', { target: name(active.target) })}
                </Button>
              )
            )}
          </PageBanner>
          {working ? (
            <div className="space-y-1 px-4 py-14 text-center text-sm">
              <p className="font-medium">
                <Working>{t(`states.${active.status}`)}</Working>
              </p>
              <p className="text-muted-foreground">{t('questions.preparingHint')}</p>
            </div>
          ) : (
            <>
              {!sent && active.error && (
                <Note>
                  {reason(active.error)} {t('answers.canDownload')}
                </Note>
              )}
              {!active.error && targets !== null && (
                <p className="border-b px-4 py-2 text-xs text-muted-foreground">
                  {target ? t(`goesTo.${target}`) : t('goesTo.none')}
                  {sent && active.jsonLdSent === false && ` ${t('sent.noJsonLd')}`}
                </p>
              )}
              <ul key={active.id} className="divide-y" data-guide="faq-answers">
                {chosenOf(active).map((item, i) => (
                  <Answer
                    key={item.id}
                    n={i + 1}
                    item={item}
                    openAtFirst={i < OPEN}
                    canManage={canManage}
                    gated={gated}
                    onSave={(value) => change(() => editFaqAnswer(item.id, value))}
                    onFact={(value) => change(() => writeFaqAnswer(item.id, value))}
                  />
                ))}
              </ul>
            </>
          )}
        </Card>
      </RailAndPanel>
    </div>
  );
}

function Note({ children }: { children: ReactNode }) {
  return (
    <p
      role="status"
      className="flex items-start gap-2 border-b border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200"
    >
      <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
      <span>{children}</span>
    </p>
  );
}

function Answer({
  n,
  item,
  openAtFirst,
  canManage,
  gated,
  onSave,
  onFact,
}: {
  n: number;
  item: FaqItem;
  openAtFirst: boolean;
  canManage: boolean;
  gated: (run: () => Promise<unknown>) => () => void;
  onSave: (value: string) => Promise<boolean>;
  onFact: (value: string) => Promise<boolean>;
}) {
  const t = useTranslations('content.faqs');
  const needed = item.answerState !== 'ready';
  const [open, setOpen] = useState(openAtFirst);
  const [value, setValue] = useState<string | null>(null);
  const [fact, setFact] = useState('');
  const [saving, setSaving] = useState(false);

  const save = gated(async () => {
    setSaving(true);
    if (await onSave(value ?? '')) setValue(null);
    setSaving(false);
  });
  const write = gated(async () => {
    setSaving(true);
    if (await onFact(fact)) setFact('');
    setSaving(false);
  });

  const shown = needed || open || value !== null;
  return (
    <li className="flex items-start gap-3 px-4 py-3">
      <NumberDot n={n} />
      <div className="min-w-0 flex-1">
        {needed ? (
          <p className="text-sm font-semibold">{item.question}</p>
        ) : (
          <button
            type="button"
            aria-expanded={shown}
            onClick={() => setOpen(!open)}
            className="flex w-full cursor-pointer items-start justify-between gap-2 rounded-sm text-start text-sm font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {item.question}
            <ChevronDown
              aria-hidden
              className={cn(
                'mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform',
                shown && 'rotate-180',
              )}
            />
          </button>
        )}
        {needed ? (
          <div className="mt-2 rounded-lg border border-amber-200 bg-amber-50 p-3 dark:border-amber-900/50 dark:bg-amber-950/30">
            <p className="text-xs text-amber-900 dark:text-amber-200">{t('answers.needed')}</p>
            {canManage && (
              <form
                className="mt-2 flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  write();
                }}
              >
                <Input
                  value={fact}
                  onChange={(e) => setFact(e.target.value)}
                  maxLength={500}
                  aria-label={t('answers.factFor', { question: item.question })}
                  placeholder={t('answers.factExample')}
                  className="min-w-0 flex-1 bg-card"
                />
                <Button type="submit" variant="outline" disabled={!fact.trim() || saving}>
                  {saving && <LoadingDots />}
                  {t('add')}
                </Button>
              </form>
            )}
          </div>
        ) : value !== null ? (
          <div className="mt-2 space-y-2">
            <Textarea
              autoFocus
              aria-label={t('answers.answer')}
              value={value}
              maxLength={1000}
              rows={4}
              onChange={(e) => setValue(e.target.value)}
            />
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" disabled={saving} onClick={save}>
                {t('save')}
              </Button>
              <Button size="sm" variant="ghost" disabled={saving} onClick={() => setValue(null)}>
                {t('cancel')}
              </Button>
              {!value.trim() && (
                <span className="text-xs text-muted-foreground">{t('answers.emptied')}</span>
              )}
            </div>
          </div>
        ) : (
          shown && (
            <>
              <p className="mt-1 text-sm whitespace-pre-line">{item.answer}</p>
              {item.answerSource && (
                <p className="mt-1.5 flex items-center gap-1 text-xs text-muted-foreground">
                  <Link2 aria-hidden className="size-3" />
                  {t('answers.source', { source: t(`answerSources.${item.answerSource}`) })}
                </p>
              )}
            </>
          )
        )}
      </div>
      {canManage && !needed && value === null && shown && (
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label={t('answers.editNamed', { question: item.question })}
          onClick={() => setValue(item.answer ?? '')}
        >
          <Pencil aria-hidden />
        </Button>
      )}
    </li>
  );
}
