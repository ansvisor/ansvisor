'use client';

import { useId, useRef, useState, useTransition, type ReactNode } from 'react';
import { ChevronLeft, FileText, Loader2 } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { AddChoice } from '@/components/prompts/add-choice';
import { usePlatformConfirm } from '@/components/prompts/platform-confirm';
import { useTopicFirstDialog } from '@/components/prompts/topic-first';
import { useWaitingForSpotToast } from '@/components/prompts/waiting-for-spot';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useServerErrorText } from '@/hooks/use-server-error';
import { getSuggestionSourceStates } from '@/lib/actions/integrations';
import { getLocationQuota, importPrompts, type LocationQuota } from '@/lib/actions/prompt';
import { findPagePrompts, readTargetPage, type PageFailure } from '@/lib/actions/simulation-page';
import type { SuggestionPicks } from '@/lib/prompts/suggestion-source';
import { isStopped } from '@/lib/simulation/access';
import type { SimulationAllowance } from '@/lib/simulation/allowance';
import { shortUrl } from '@/lib/simulation/results';
import {
  PAGE_COUNTS,
  basisFor,
  countFor,
  spotsFor,
  type PageCount,
  type PagePick,
  type PagePrompt,
  type TargetPage,
} from '@/lib/simulation/target-page';
import { isNoTopics } from '@/lib/topics-required';
import { cn } from '@/lib/utils';
import { SuggestionPicksDialog, type PickTab } from '../prompts/_suggestion-picks';
import { useSourceName } from './_basis';
import { Choice } from './_choice';
import { BuyPacks, usePackOffer, type Buying } from './_packs';
import { PickedBar, StepNav } from './_setup-parts';

const NO_PICKS: SuggestionPicks = { categories: [], products: [], pages: [] };
/** Prompts shown before Show all. */
const ROWS = 12;
const STEPS = ['page', 'prompts', 'track', 'last'] as const;
type StepId = (typeof STEPS)[number];

/** What it keeps of itself while packs are bought (_resume.ts). */
interface KeptTarget {
  step: StepId;
  address: string;
  page: TargetPage | null;
  count: PageCount;
  found: { prompts: PagePrompt[]; asked: number } | null;
  off: number[];
  quota: LocationQuota | null;
}

/** Opens the start from a page, among the other ways to pick prompts. */
export function StartFromPage({ onOpen }: { onOpen: () => void }) {
  const t = useTranslations('simulation.targetPage');
  return (
    <Choice on={false} onClick={onOpen} className="flex-col items-start justify-start gap-0.5">
      <span className="font-medium">{t('card')}</span>
      <span className="text-xs font-normal text-muted-foreground">{t('cardHint')}</span>
    </Choice>
  );
}

/**
 * A simulation that starts from one of the brand's own pages: the page is
 * given, prompts are found for it, and those the person keeps are tracked
 * under the page's name. Nothing here starts a simulation: customers need the
 * AI answers first, and for AI agents (`side`) the set-up's own start opens
 * with the prompts (`onTracked`).
 */
export function TargetPageSetup({
  brandId,
  side,
  allowance,
  kept: place,
  onBack,
  onTracked,
  onAgents,
}: {
  brandId: string;
  side: 'people' | 'agents';
  allowance: SimulationAllowance | null | undefined;
  /** As it was left, back from buying packs. */
  kept?: unknown;
  onBack: () => void;
  /** The prompts tracked now, those with a basis first. */
  onTracked: (ids: string[]) => void;
  /** On to the AI agents with them; absent where there are none. */
  onAgents?: (ids: string[]) => void;
}) {
  const t = useTranslations('simulation.targetPage');
  const tPeople = useTranslations('simulation');
  const tAdd = useTranslations('prompts.addDialog');
  const tFailure = useTranslations('apiFailure');
  const tReadOnly = useTranslations('readOnly.actions');
  const serverError = useServerErrorText();
  const format = useFormatter();
  const sourceName = useSourceName();
  const { guard } = useUpgradeGate();
  const { askPlatforms } = usePlatformConfirm();
  const showWaiting = useWaitingForSpotToast();
  const topicFirst = useTopicFirstDialog();
  const addressId = useId();
  const heading = useRef<HTMLHeadingElement>(null);

  const was = place as KeptTarget | undefined;
  const [step, setStep] = useState<StepId>(was?.step ?? 'page');
  const [address, setAddress] = useState(was?.address ?? '');
  const [picker, setPicker] = useState<PickTab[] | null>(null);
  const [page, setPage] = useState<TargetPage | null>(was?.page ?? null);
  const [count, setCount] = useState<PageCount>(was?.count ?? 10);
  /** What was found, and how many were asked for; null before. */
  const [found, setFound] = useState<KeptTarget['found']>(was?.found ?? null);
  const [off, setOff] = useState<ReadonlySet<number>>(() => new Set(was?.off));
  const [all, setAll] = useState(false);
  const [quota, setQuota] = useState<LocationQuota | null>(was?.quota ?? null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ ids: string[]; now: boolean } | null>(null);
  const [reading, read] = useTransition();
  const [finding, find] = useTransition();
  const [saving, setSaving] = useState(false);

  const prompts = found?.prompts ?? [];
  const kept = prompts.filter((_, i) => !off.has(i));
  const free = quota && quota.maxPrompts !== -1 ? Math.max(0, quota.maxPrompts - quota.used) : null;
  const { fits, waiting } = spotsFor(kept.length, free);
  const at = STEPS.indexOf(step);

  const failureText = (failure: PageFailure) =>
    failure === 'bad_address' ||
    failure === 'other_site' ||
    failure === 'no_page' ||
    failure === 'writing_limit' ||
    failure === 'writing_off'
      ? t(`failed.${failure}`)
      : isStopped(failure)
        ? tPeople(`startFailed.${failure}`)
        : tFailure(failure);

  const open = (id: StepId) => {
    setStep(id);
    setError(null);
    requestAnimationFrame(() => heading.current?.focus());
  };

  const readPage = guard(
    (pick: PagePick) => {
      setError(null);
      read(async () => {
        const got = await readTargetPage(brandId, pick).catch(
          () => ({ ok: false, failure: 'failed' }) as const,
        );
        if (!got.ok) return setError(failureText(got.failure));
        setPage(got.page);
        setAddress(got.page.url);
        setCount(countFor(got.page.kind));
        setFound(null);
      });
    },
    { action: tReadOnly('trackPrompts') },
  );
  const openPicker = async () => {
    // Every site has pages; a store's catalog comes first where it was read.
    const states = await getSuggestionSourceStates(brandId).catch(() => null);
    const catalog = states?.catalog?.sellsOnline && states.catalog.synced;
    setPicker(catalog ? ['categories', 'products', 'pages'] : ['pages']);
  };
  const findPrompts = () => {
    if (!page) return;
    setError(null);
    find(async () => {
      const [got, room] = await Promise.all([
        findPagePrompts(brandId, page, count).catch(
          () => ({ ok: false, failure: 'failed' }) as const,
        ),
        // Without it nothing is said of the spots: the save checks the plan itself.
        getLocationQuota(brandId).catch(() => null),
      ]);
      if (!got.ok) return setError(failureText(got.failure));
      if (!got.prompts.length) return setError(t('failed.none'));
      setQuota(room);
      setFound({ prompts: got.prompts, asked: count });
      setOff(new Set());
      setAll(false);
      open('prompts');
    });
  };

  const save = async (start: boolean) => {
    if (!page || !kept.length || saving) return;
    const engines = await askPlatforms(kept.length);
    if (!engines) return;
    setSaving(true);
    setError(null);
    try {
      const region = quota?.region ?? (await getLocationQuota(brandId)).region;
      const result = await importPrompts(
        brandId,
        kept.map((p, idx) => ({
          idx,
          text: p.text,
          topic: page.title,
          platforms: engines.platforms,
          models: engines.models,
          regions: region ? [region] : [],
          funnelStage: p.stage,
          addedFrom: { source: p.source, ...(p.detail && { detail: p.detail }) },
        })),
        'manual',
        { start, page: page.url },
      );
      if ('error' in result) {
        if (isNoTopics(result)) topicFirst.show();
        else setError(serverError(result, result.error));
        return;
      }
      if (!result.promptIds.length) return setError(tAdd('noneAdded'));
      const waits = new Set(result.waitingIdx);
      const ids = result.promptIds.filter((_, i) => !waits.has(result.importedIdx[i]));
      showWaiting('dialog', ids.length, waits.size);
      setDone({ ids, now: start && result.analysisStarted });
      if (side === 'agents' && !waits.size) toast.success(t('done.title', { count: ids.length }));
      onTracked(ids);
    } catch {
      setError(tAdd('addFailed'));
    } finally {
      setSaving(false);
    }
  };

  const selected = t('selected', { count: kept.length });
  const notes: Record<StepId, string> = {
    page: page?.title ?? t('steps.pageNote'),
    prompts: found ? selected : t('steps.promptsNote'),
    track: found ? selected : t('steps.trackNote'),
    last: t(side === 'people' ? 'steps.answersNote' : 'steps.startNote'),
  };
  const names: Record<StepId, string> = {
    page: t('steps.page'),
    prompts: tPeople('steps.prompts'),
    track: t('steps.track'),
    last: side === 'people' ? t('steps.answers') : tPeople('steps.start'),
  };
  const reachable: Record<StepId, boolean> = {
    page: !done,
    prompts: Boolean(found) && !done,
    track: Boolean(found) && kept.length > 0 && !done,
    // The agents' start opens by itself, once they are tracked.
    last: side === 'people' && Boolean(found) && fits > 0,
  };
  const title: Record<StepId, string> = {
    page: t('page.title'),
    prompts: t('prompts.title', { count: prompts.length, page: page?.title ?? '' }),
    track: t('track.title'),
    last: done ? t('done.title', { count: done.ids.length }) : t('answers.title'),
  };
  const help: Record<StepId, string> = {
    page: t('page.help'),
    prompts: t('prompts.help'),
    track: t('track.help'),
    last: done ? t(done.now ? 'done.now' : 'done.tonight') : t('answers.help'),
  };
  const busy = reading || finding || saving;
  /** What keeps this step from going on. */
  const blocking =
    step === 'prompts' && !kept.length
      ? tPeople('pickPrompt')
      : step === 'track' && !fits
        ? t('track.noSpot')
        : null;
  const left = allowance?.limit || allowance?.packs ? allowance.left : null;
  const offer = usePackOffer();
  const buying: Buying = {
    brandId,
    from: side,
    keep: () => ({
      page: side === 'people' ? 'new' : 'setup',
      target: { step, address, page, count, found, off: [...off], quota } satisfies KeptTarget,
    }),
  };

  let shown = all ? prompts.length : ROWS;
  const groups = [true, false].map((asked) => {
    const of = prompts
      .map((prompt, i) => ({ prompt, i }))
      .filter(({ prompt }) => basisFor(prompt).asked === asked);
    const rows = of.slice(0, Math.max(0, shown));
    shown -= rows.length;
    return { asked, total: of.length, rows };
  });

  return (
    <>
      {!done && (
        <Button variant="outline" size="sm" disabled={busy} onClick={onBack}>
          <ChevronLeft className="rtl:rotate-180" aria-hidden />
          {tPeople('prompts.own')}
        </Button>
      )}
      <StepNav
        steps={STEPS.map((id, i) => ({
          id,
          name: names[id],
          note: notes[id],
          done: i < at,
          disabled: id !== step && (busy || !reachable[id]),
        }))}
        current={step}
        onOpen={open}
      />
      <section className="flex min-h-[26rem] flex-col rounded-xl bg-card text-sm text-card-foreground ring-1 ring-foreground/10">
        <div className="flex-1 space-y-4 p-5">
          <div>
            <h2
              ref={heading}
              tabIndex={-1}
              className="scroll-mt-32 text-base font-medium break-words outline-none"
            >
              {title[step]}
            </h2>
            <p className="text-muted-foreground">{help[step]}</p>
          </div>

          {step === 'page' && (
            <>
              <form
                noValidate
                className="space-y-1.5"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (address.trim() && !busy) readPage({ url: address.trim() });
                }}
              >
                <Label htmlFor={addressId}>{t('page.address')}</Label>
                <div className="flex flex-wrap gap-2">
                  <Input
                    id={addressId}
                    type="url"
                    dir="ltr"
                    value={address}
                    disabled={busy}
                    placeholder="https://"
                    onChange={(e) => {
                      setAddress(e.target.value);
                      setError(null);
                      // What was read is another page's.
                      setPage(null);
                      setFound(null);
                    }}
                    className="min-w-0 flex-[1_1_14rem]"
                  />
                  <Button
                    type="submit"
                    variant={page ? 'outline' : 'default'}
                    disabled={busy || !address.trim()}
                  >
                    {reading && <Loader2 className="animate-spin" aria-hidden />}
                    {t(reading ? 'page.reading' : 'page.read')}
                  </Button>
                </div>
              </form>
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted px-3 py-2">
                <p className="min-w-0 flex-[1_1_12rem]">{t('page.or')}</p>
                <Button variant="outline" disabled={busy} onClick={() => void openPicker()}>
                  {t('page.pick')}
                </Button>
              </div>
              {page && (
                <>
                  <div className="flex items-start gap-3 rounded-lg border border-gold px-3 py-2">
                    <FileText
                      className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                      aria-hidden
                    />
                    <p className="min-w-0 flex-1">
                      <span className="block font-medium break-words">
                        <bdi>{page.title}</bdi>
                      </span>
                      <span dir="ltr" className="block break-all text-muted-foreground">
                        {shortUrl(page.url)}
                      </span>
                      <span className="block text-[13px] text-muted-foreground">
                        {t(page.read ? `kinds.${page.kind}` : 'page.unread')}
                      </span>
                    </p>
                  </div>
                  <div className="space-y-2">
                    <p className="font-medium">{t('count.title')}</p>
                    <div className="grid gap-2 sm:grid-cols-3">
                      {PAGE_COUNTS.map((n) => (
                        <Choice
                          key={n}
                          on={count === n}
                          disabled={busy}
                          onClick={() => setCount(n)}
                          className="flex-col items-start justify-start gap-0.5"
                        >
                          <span className="font-medium tabular-nums">{format.number(n)}</span>
                          <span className="text-xs font-normal text-muted-foreground">
                            {t(`count.for${n}`)}
                            {countFor(page.kind) === n && ` · ${t('count.recommended')}`}
                          </span>
                        </Choice>
                      ))}
                    </div>
                    {page.kind !== 'category' && count === 100 && (
                      <p className="text-[13px] text-muted-foreground">{t('count.alike')}</p>
                    )}
                  </div>
                </>
              )}
            </>
          )}

          {step === 'prompts' && found && (
            <>
              <PickedBar
                text={selected}
                note={[
                  prompts.length < found.asked && t('prompts.fewer', { count: found.asked }),
                  t('prompts.leftOut'),
                ]
                  .filter(Boolean)
                  .join(' ')}
              >
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!off.size}
                  onClick={() => setOff(new Set())}
                >
                  {tPeople('prompts.all')}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!kept.length}
                  onClick={() => setOff(new Set(prompts.keys()))}
                >
                  {tPeople('prompts.clear')}
                </Button>
              </PickedBar>
              {groups.map(
                ({ asked, total, rows }) =>
                  rows.length > 0 && (
                    <div key={String(asked)}>
                      <h3 className="font-medium">
                        {t(asked ? 'prompts.asked' : 'prompts.guess', { count: total })}
                      </h3>
                      <p className="text-[13px] text-muted-foreground">
                        {t(asked ? 'prompts.askedHelp' : 'prompts.guessHelp')}
                      </p>
                      <ul className="divide-y">
                        {rows.map(({ prompt, i }) => (
                          <li key={i}>
                            <label className="flex cursor-pointer items-start gap-3 py-2.5">
                              <Checkbox
                                className="mt-0.5"
                                checked={!off.has(i)}
                                onCheckedChange={(on) =>
                                  setOff((was) => {
                                    const next = new Set(was);
                                    if (on) next.delete(i);
                                    else next.add(i);
                                    return next;
                                  })
                                }
                              />
                              <span className="min-w-0 flex-1">
                                <span className="block break-words">
                                  <bdi>{prompt.text}</bdi>
                                </span>
                                {prompt.detail && (
                                  <span className="block text-[13px] break-words text-muted-foreground">
                                    {t.rich('prompts.search', {
                                      search: prompt.detail,
                                      q: (chunks) => <bdi>{chunks}</bdi>,
                                    })}
                                    {' · '}
                                    {sourceName(prompt.source)}
                                  </span>
                                )}
                              </span>
                            </label>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ),
              )}
              {!all && prompts.length > ROWS && (
                <Button variant="outline" size="sm" onClick={() => setAll(true)}>
                  {t('prompts.showAll', { count: prompts.length })}
                </Button>
              )}
            </>
          )}

          {step === 'track' && page && (
            <>
              <dl className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,12rem),1fr))] gap-2">
                <Figure name={t('track.prompts')} value={format.number(kept.length)}>
                  {t('track.every')}
                </Figure>
                {quota && (
                  <Figure name={t('track.spots')} value={format.number(fits)}>
                    {free === null
                      ? t('track.noLimit')
                      : t('track.free', { count: free, left: free - fits })}
                  </Figure>
                )}
              </dl>
              {waiting > 0 && fits > 0 && <p>{t('track.waiting', { fits, rest: waiting })}</p>}
              <div className="rounded-lg bg-muted px-3 py-2">
                <p className="font-medium break-words">{t('track.topic', { topic: page.title })}</p>
                <p className="text-[13px] text-muted-foreground">{t('track.topicHelp')}</p>
              </div>
            </>
          )}

          {step === 'last' && !done && (
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-lg bg-muted px-3 py-2">
              <div className="min-w-0 flex-[1_1_14rem]">
                {left !== null && (
                  <p className="font-medium">{t('answers.uses', { count: fits, left })}</p>
                )}
                <p className="text-[13px] text-muted-foreground">
                  {left !== null &&
                    left < fits &&
                    `${offer === 'buy' ? tPeople('packs.short', { count: fits - left }) : t('answers.short', { left })} `}
                  {t('answers.later')}
                </p>
              </div>
              {left !== null && <BuyPacks {...buying} need={Math.max(0, fits - left)} />}
            </div>
          )}
          {done && side === 'people' && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-muted px-3 py-2">
                <p className="min-w-0 flex-[1_1_14rem]">
                  <span className="block font-medium">{t('done.next')}</span>
                  <span className="block text-[13px] text-muted-foreground">
                    {t('done.where', { topic: page?.title ?? '' })}
                  </span>
                </p>
                <Button variant="outline" onClick={onBack}>
                  {t('done.back')}
                </Button>
              </div>
              {onAgents && done.ids.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-gold px-3 py-2">
                  <p className="min-w-0 flex-[1_1_14rem]">
                    <span className="block font-medium">{t('done.agents')}</span>
                    <span className="block text-[13px] text-muted-foreground">
                      {t('done.agentsHelp')}
                    </span>
                  </p>
                  <Button onClick={() => onAgents(done.ids)}>{t('done.toAgents')}</Button>
                </div>
              )}
            </>
          )}
        </div>

        {!done && (
          <footer className="sticky -bottom-6 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-b-xl border-t bg-card px-5 py-3">
            {(error || blocking) && (
              <p
                role={error ? 'alert' : undefined}
                className={cn('w-full text-[13px]', error && 'text-destructive')}
              >
                {error || blocking}
              </p>
            )}
            <p className="w-full text-[13px] text-muted-foreground" aria-live="polite">
              {step === 'page'
                ? t(finding ? 'page.findingHelp' : 'page.free')
                : step === 'track'
                  ? t('track.stop')
                  : step === 'last'
                    ? t('answers.nothing')
                    : null}
            </p>
            {at > 0 && (
              <Button variant="outline" disabled={busy} onClick={() => open(STEPS[at - 1])}>
                {tPeople('steps.back')}
              </Button>
            )}
            <div className="ms-auto">
              {step === 'page' ? (
                <Button disabled={!page || busy} onClick={findPrompts}>
                  {finding && <Loader2 className="animate-spin" aria-hidden />}
                  {t(finding ? 'page.finding' : 'page.find')}
                </Button>
              ) : step === 'last' ? (
                <AddChoice busy={saving} disabled={!fits} onAdd={({ start }) => void save(start)} />
              ) : step === 'track' && side === 'agents' ? (
                <Button disabled={saving || !fits} onClick={() => void save(false)}>
                  {saving && <Loader2 className="animate-spin" aria-hidden />}
                  {t('track.go')}
                </Button>
              ) : (
                <Button disabled={Boolean(blocking)} onClick={() => open(STEPS[at + 1])}>
                  {tPeople('steps.next')}
                </Button>
              )}
            </div>
          </footer>
        )}
      </section>
      {picker && (
        <SuggestionPicksDialog
          brandId={brandId}
          tabs={picker}
          initial={NO_PICKS}
          single={{
            title: t('picker.title'),
            description: t('picker.help'),
            action: t('page.read'),
          }}
          onCancel={() => setPicker(null)}
          onFind={({ categories: [category], products: [product], pages: [path] }) => {
            setPicker(null);
            if (category) readPage({ categoryId: category.id });
            else if (product) readPage({ productId: product.id });
            else if (path) readPage({ path: path.path });
          }}
        />
      )}
      {topicFirst.dialog}
    </>
  );
}

function Figure({ name, value, children }: { name: string; value: string; children: ReactNode }) {
  return (
    <div className="rounded-lg border px-3 py-2">
      <dt className="text-[13px] text-muted-foreground">{name}</dt>
      <dd>
        <span className="block text-lg font-semibold tabular-nums">{value}</span>
        <span className="block text-[13px] text-muted-foreground">{children}</span>
      </dd>
    </div>
  );
}
