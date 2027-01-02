'use client';

import { useEffect, useId, useState, useTransition } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import {
  ArrowRight,
  AtSign,
  BadgeCheck,
  Tag,
  ThumbsUp,
  Trophy,
  type LucideIcon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { GOLD_SELECTED } from '@/components/ui/selected';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import { useUserRole } from '@/hooks/use-user-role';
import {
  deleteSimulationTry,
  getSimulationWhatIf,
  saveSimulationTry,
} from '@/lib/actions/simulation';
import {
  OUTCOMES,
  type Outcome,
  type PredictionDetail,
  type ResultStage,
  type SavedTry,
} from '@/lib/simulation/results';
import {
  sameChoice,
  verdictOf,
  type WhatIf,
  type WhatIfId,
  type WhatIfSide,
} from '@/lib/simulation/what-if';
import { changeText } from '@/lib/simulation/words';
import { cn } from '@/lib/utils';
import { HundredAgents } from './_hundred';
import { ResultCard, usePercent, WHO_COLORS } from './_result-parts';

/** Typing a price asks once, not at every digit. */
const TYPING_MS = 500;

export const priceOf = (text: string) => {
  const n = Number(text);
  return text.trim() && Number.isFinite(n) && n > 0 ? n : null;
};

/** What is ticked and typed: it stays while the prompt or the platform changes. */
export interface WhatIfDraft {
  on: WhatIfId[];
  text: string;
}
export const NO_DRAFT: WhatIfDraft = { on: [], text: '' };

const ICONS: Record<string, LucideIcon> = { name: AtSign, recommend: ThumbsUp, first: Trophy };
/** A change's own picture, gold once it is ticked. */
function ChangeIcon({ id, on }: { id: WhatIfId | 'price'; on: boolean }) {
  const Icon = id === 'price' ? Tag : (ICONS[id] ?? BadgeCheck);
  return (
    <span
      aria-hidden
      className={cn(
        'flex size-8 shrink-0 items-center justify-center rounded-lg transition-colors',
        on ? 'bg-gold text-stone-950' : 'bg-muted text-muted-foreground',
      )}
    >
      <Icon className="size-4" />
    </span>
  );
}

/** What each outcome is drawn in: the brand green, a competitor red, the rest in greys. */
const OUTCOME_COLORS: Record<Outcome, string> = {
  own: WHO_COLORS.own,
  rival: WHO_COLORS.rivals[1],
  asked: 'bg-stone-400 dark:bg-stone-500',
  kept_looking: 'bg-stone-300 dark:bg-stone-600',
  nobody: 'bg-stone-200 dark:bg-stone-700',
};

/** One side's outcomes as one whole. */
function OutcomeBar({ title, side }: { title: string; side: WhatIfSide }) {
  return (
    <div className="space-y-1">
      <p className="text-[13px] text-muted-foreground">{title}</p>
      <div aria-hidden className="flex h-5 gap-px overflow-hidden rounded-md bg-muted">
        {OUTCOMES.map((id) => (
          <span
            key={id}
            className={cn(
              'transition-[width] duration-300 motion-reduce:transition-none',
              OUTCOME_COLORS[id],
            )}
            style={{ width: `${side.outcomes[id] ?? 0}%` }}
          />
        ))}
      </div>
    </div>
  );
}

/** One side of the comparison: how many customers, and the likely range. */
function Side({ title, side, stage }: { title: string; side: WhatIfSide; stage: ResultStage }) {
  const t = useTranslations('simulation.results');
  const percent = usePercent();
  return (
    <div className="min-w-0 flex-[1_1_8rem]">
      <p className="text-[13px] text-muted-foreground">{title}</p>
      <p className="text-3xl font-semibold tabular-nums">{percent(side.share)}</p>
      <p className="font-medium">{t(`${stage}.you`)}</p>
      {side.low !== null && side.high !== null && (
        <p className="text-[13px] text-muted-foreground">
          {t('range', { low: percent(side.low), high: percent(side.high) })}
        </p>
      )}
    </div>
  );
}

function Compared({
  before,
  after,
  stage,
}: {
  before: WhatIfSide;
  after: WhatIfSide;
  stage: ResultStage;
}) {
  const t = useTranslations('simulation.whatIf');
  const tResults = useTranslations('simulation.results');
  const percent = usePercent();
  return (
    <>
      <div className="flex flex-wrap gap-4">
        <Side title={t('now')} side={before} stage={stage} />
        <Side title={t('then')} side={after} stage={stage} />
      </div>
      <HundredAgents share={before.share} after={after.share} />
      <p className="font-medium">{t(`verdict.${verdictOf(before, after)}`)}</p>
      {stage === 'bofu' && (
        <>
          <OutcomeBar title={t('now')} side={before} />
          <OutcomeBar title={t('then')} side={after} />
          <ul className="space-y-1">
            {OUTCOMES.map((id) => (
              <li key={id} className="flex items-baseline justify-between gap-4">
                <span className="flex min-w-0 items-center gap-2 text-muted-foreground">
                  <span
                    aria-hidden
                    className={cn('size-3 shrink-0 rounded-sm', OUTCOME_COLORS[id])}
                  />
                  <span className="min-w-0 break-words">{tResults(`outcomes.${id}`)}</span>
                </span>
                <span className="shrink-0 tabular-nums">
                  {t('fromTo', {
                    from: percent(before.outcomes[id] ?? 0),
                    to: percent(after.outcomes[id] ?? 0),
                  })}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

/**
 * "What if the answers said this?": tick what they would say of the brand,
 * and the same customers decide again.
 */
export function WhatIfCard({
  brandId,
  detail,
  draft: { on, text },
  onDraft,
}: {
  brandId: string;
  detail: PredictionDetail;
  draft: WhatIfDraft;
  onDraft: (draft: WhatIfDraft) => void;
}) {
  const t = useTranslations('simulation.whatIf');
  const tAll = useTranslations('simulation');
  const tReadOnly = useTranslations('readOnly.actions');
  const { canManage } = useUserRole();
  const { guard } = useUpgradeGate();
  const format = useFormatter();
  const [tries, setTries] = useState(detail.tries);
  const [problem, setProblem] = useState<'full' | 'saveFailed' | null>(null);
  const [saving, startSaving] = useTransition();
  const [price, setPrice] = useState(() => priceOf(text));
  const [read, setRead] = useState<{ key: string; data: WhatIf | null } | null>(null);
  // The last numbers stay while the new ones are worked out.
  const [shown, setShown] = useState<WhatIf | null>(null);
  const [attempt, setAttempt] = useState(0);
  const priceId = useId();
  const percent = usePercent();
  const key = JSON.stringify([on, price, attempt]);

  useEffect(() => {
    const timer = setTimeout(() => setPrice(priceOf(text)), TYPING_MS);
    return () => clearTimeout(timer);
  }, [text]);

  useEffect(() => {
    let current = true;
    const [ids, amount] = JSON.parse(key) as [WhatIfId[], number | null];
    getSimulationWhatIf(brandId, detail.id, { on: ids, price: amount })
      .catch(() => null)
      .then((data) => {
        if (!current) return;
        setRead({ key, data });
        if (data) setShown(data);
      });
    return () => {
      current = false;
    };
  }, [brandId, detail.id, key]);

  const failed = read?.key === key && !read.data;
  const waiting = read?.key !== key;
  const options = shown?.options ?? [];
  const priced = detail.needs.find((n) => n.kind === 'price' && n.currency);
  if (shown && !options.length && !priced) return null;

  // Isolated, so the sign stays before the number in an RTL language.
  const effect = (count: number) =>
    count === 0
      ? t('noEffect')
      : t('effect', {
          count,
          number: `\u2066${format.number(count, { signDisplay: 'always' })}\u2069`,
        });
  // Ticks of another prompt that these answers have no room for are only kept.
  const made = on.filter((id) => options.some((o) => o.id === id));
  const setOn = (ids: WhatIfId[]) => onDraft({ on: ids, text });
  const toggle = (id: WhatIfId) =>
    setOn(on.includes(id) ? on.filter((x) => x !== id) : [...on, id]);
  const show = (saved: SavedTry) => {
    onDraft({ on: saved.on, text: saved.price === null ? '' : String(saved.price) });
    setPrice(saved.price);
  };
  const kept = tries.some((saved) => sameChoice(saved, { on: made, price }));
  const save = guard(
    () => {
      setProblem(null);
      startSaving(async () => {
        const result = await saveSimulationTry(brandId, detail.id, { on: made, price }).catch(
          () => ({ ok: false, failure: 'failed' }) as const,
        );
        if (result.ok)
          setTries((was) => [...was.filter((m) => m.id !== result.saved.id), result.saved]);
        else setProblem(result.failure === 'full' ? 'full' : 'saveFailed');
      });
    },
    { action: tReadOnly('saveTry') },
  );
  const remove = (id: string) =>
    guard(
      () => {
        setProblem(null);
        startSaving(async () => {
          const result = await deleteSimulationTry(brandId, id).catch(
            () => ({ ok: false }) as const,
          );
          if (result.ok) setTries((was) => was.filter((m) => m.id !== id));
          else setProblem('saveFailed');
        });
      },
      { action: tReadOnly('saveTry') },
    )();
  const some = made.length > 0 || text !== '';
  const pair = shown?.pair;
  const alone = Math.max(0, ...options.map((o) => o.effect));

  return (
    <ResultCard image="simulation-what-if" title={t('title')} hint={t('help')}>
      <div className="@container space-y-5">
        {pair && !pair.on.every((id) => on.includes(id)) && (
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-lg bg-muted px-3 py-2">
            <span className="flex gap-1">
              {pair.on.map((id) => (
                <ChangeIcon key={id} id={id} on />
              ))}
            </span>
            <p className="min-w-0 flex-[1_1_16rem]">
              <span className="block text-[13px] text-muted-foreground">{t('pair')}</span>
              <span className="block font-medium break-words">
                <bdi>{pair.on.map((id) => changeText(tAll, id, detail.needs)).join(' + ')}</bdi>
              </span>
            </p>
            <p className="sr-only">
              {t('fromTo', { from: percent(detail.share), to: percent(pair.share) })}
            </p>
            <p aria-hidden className="flex items-center gap-2 text-lg font-semibold tabular-nums">
              <span className="text-muted-foreground">{percent(detail.share)}</span>
              <ArrowRight aria-hidden className="size-4 text-muted-foreground rtl:rotate-180" />
              <span className="text-emerald-700 dark:text-emerald-400">{percent(pair.share)}</span>
            </p>
            <Button
              variant="outline"
              size="sm"
              data-card-image="skip"
              onClick={() => onDraft({ on: pair.on, text })}
            >
              {t('try')}
            </Button>
          </div>
        )}
        <div className="grid gap-5 @2xl:grid-cols-2">
          <div className="space-y-3">
            <p className="text-muted-foreground">{t('intro')}</p>
            <ul className="space-y-2">
              {options.map((option) => (
                <li key={option.id}>
                  <label
                    className={cn(
                      'flex cursor-pointer items-center gap-3 rounded-lg border p-2.5 transition-colors',
                      on.includes(option.id)
                        ? cn('border-transparent', GOLD_SELECTED)
                        : 'hover:bg-muted/50',
                    )}
                  >
                    <Checkbox
                      data-card-image="keep"
                      checked={on.includes(option.id)}
                      onCheckedChange={() => toggle(option.id)}
                    />
                    <ChangeIcon id={option.id} on={on.includes(option.id)} />
                    <span className="min-w-0 flex-1 space-y-1.5 break-words">
                      <bdi className="block">{changeText(tAll, option.id, detail.needs)}</bdi>
                      <span
                        aria-hidden
                        className="block h-1.5 overflow-hidden rounded-full bg-muted-foreground/15"
                      >
                        <span
                          className="block h-full rounded-full bg-emerald-600 dark:bg-emerald-500"
                          style={{
                            width: `${alone ? (100 * Math.max(0, option.effect)) / alone : 0}%`,
                          }}
                        />
                      </span>
                    </span>
                    <span
                      className={cn(
                        'max-w-[45%] text-end text-[13px] tabular-nums',
                        option.effect > 0 ? 'font-medium' : 'text-muted-foreground',
                      )}
                    >
                      {effect(option.effect)}
                    </span>
                  </label>
                </li>
              ))}
              {priced && (
                <li className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-lg border p-2.5">
                  <ChangeIcon id="price" on={price !== null} />
                  <label htmlFor={priceId} className="min-w-0 flex-[1_1_9rem]">
                    {t(`price.${priced.period ?? 'once'}`, { currency: priced.currency! })}
                  </label>
                  <Input
                    id={priceId}
                    data-card-image="keep"
                    type="number"
                    min={0}
                    step="any"
                    value={text}
                    onChange={(e) => onDraft({ on, text: e.target.value })}
                    className="w-28"
                  />
                  {price !== null && shown?.priceEffect != null && (
                    <span className="text-[13px] tabular-nums">{effect(shown.priceEffect)}</span>
                  )}
                </li>
              )}
            </ul>
            <div className="flex flex-wrap gap-2" data-card-image="skip">
              {options.some((o) => !on.includes(o.id)) && (
                <Button variant="outline" size="sm" onClick={() => setOn(options.map((o) => o.id))}>
                  {t('all')}
                </Button>
              )}
              {some && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    onDraft(NO_DRAFT);
                    setPrice(null);
                  }}
                >
                  {t('reset')}
                </Button>
              )}
            </div>
          </div>

          <div className={cn('space-y-4', waiting && shown && 'opacity-60')} aria-live="polite">
            {failed ? (
              <div role="alert" className="space-y-3">
                <p>{t('failed')}</p>
                <Button variant="outline" size="sm" onClick={() => setAttempt((n) => n + 1)}>
                  {t('again')}
                </Button>
              </div>
            ) : shown?.after ? (
              <>
                <Compared before={shown.before} after={shown.after} stage={detail.stage} />
                {canManage && (
                  <Button
                    variant="outline"
                    size="sm"
                    data-card-image="skip"
                    disabled={kept || saving || waiting}
                    onClick={save}
                  >
                    {t(kept ? 'saved' : 'save')}
                  </Button>
                )}
              </>
            ) : (
              shown && (
                <>
                  <Side title={t('now')} side={shown.before} stage={detail.stage} />
                  <HundredAgents share={shown.before.share} />
                  <p className="text-muted-foreground">
                    {t(options.length > 1 && alone < 3 ? 'tryTogether' : 'pick')}
                  </p>
                </>
              )
            )}
          </div>
        </div>
      </div>
      {problem && (
        <p role="alert" className="mt-4 text-destructive">
          {t(problem)}
        </p>
      )}
      {tries.length > 0 && (
        <div className="mt-5 border-t pt-4">
          <h3 className="font-medium">{t('savedTitle')}</h3>
          <ul className="divide-y">
            {tries.map((made) => (
              <li key={made.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
                <div className="min-w-0 flex-[1_1_14rem]">
                  <p className="break-words">
                    <bdi>
                      {[
                        ...made.on.map((id) => changeText(tAll, id, detail.needs)),
                        ...(made.price === null || !priced
                          ? []
                          : [
                              t('savedPrice', {
                                price: format.number(made.price, {
                                  style: 'currency',
                                  currency: priced.currency!,
                                  maximumFractionDigits: 2,
                                }),
                              }),
                            ]),
                      ].join(' · ')}
                    </bdi>
                  </p>
                  <p className="font-medium tabular-nums">
                    {t('fromTo', {
                      from: percent(detail.share),
                      to: percent(made.after.share),
                    })}
                  </p>
                </div>
                <div className="flex gap-2" data-card-image="skip">
                  <Button variant="outline" size="sm" onClick={() => show(made)}>
                    {t('show')}
                  </Button>
                  {canManage && (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={saving}
                      onClick={() => remove(made.id)}
                    >
                      {t('remove')}
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="mt-4 text-[13px] text-muted-foreground">{t('honest')}</p>
    </ResultCard>
  );
}
