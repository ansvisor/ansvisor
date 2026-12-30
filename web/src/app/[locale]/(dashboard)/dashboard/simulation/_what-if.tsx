'use client';

import { useEffect, useId, useState, useTransition } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import { useUserRole } from '@/hooks/use-user-role';
import {
  deleteSimulationTry,
  getSimulationWhatIf,
  saveSimulationTry,
} from '@/lib/actions/simulation';
import {
  OUTCOMES,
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
import { ResultCard, usePercent } from './_result-parts';

/** Typing a price asks once, not at every digit. */
const TYPING_MS = 500;

const priceOf = (text: string) => {
  const n = Number(text);
  return text.trim() && Number.isFinite(n) && n > 0 ? n : null;
};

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
      <p className="font-medium">{t(`verdict.${verdictOf(before, after)}`)}</p>
      {stage === 'bofu' && (
        <ul className="space-y-1">
          {OUTCOMES.map((id) => (
            <li key={id} className="flex items-baseline justify-between gap-4">
              <span className="min-w-0 break-words text-muted-foreground">
                {tResults(`outcomes.${id}`)}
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
      )}
    </>
  );
}

/**
 * "What if the answers said this?": tick what they would say of the brand,
 * and the same customers decide again.
 */
export function WhatIfCard({ brandId, detail }: { brandId: string; detail: PredictionDetail }) {
  const t = useTranslations('simulation.whatIf');
  const tAll = useTranslations('simulation');
  const tReadOnly = useTranslations('readOnly.actions');
  const { canManage } = useUserRole();
  const { guard } = useUpgradeGate();
  const format = useFormatter();
  const [tries, setTries] = useState(detail.tries);
  const [problem, setProblem] = useState<'full' | 'saveFailed' | null>(null);
  const [saving, startSaving] = useTransition();
  const [on, setOn] = useState<WhatIfId[]>([]);
  const [text, setText] = useState('');
  const [price, setPrice] = useState<number | null>(null);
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

  // Isolated, so the sign stays before the number in a right-to-left language.
  const effect = (count: number) =>
    count === 0
      ? t('noEffect')
      : t('effect', {
          count,
          number: `\u2066${format.number(count, { signDisplay: 'always' })}\u2069`,
        });
  const toggle = (id: WhatIfId) =>
    setOn((was) => (was.includes(id) ? was.filter((x) => x !== id) : [...was, id]));
  const show = (made: SavedTry) => {
    setOn(made.on);
    setText(made.price === null ? '' : String(made.price));
    setPrice(made.price);
  };
  const kept = tries.some((made) => sameChoice(made, { on, price }));
  const save = guard(
    () => {
      setProblem(null);
      startSaving(async () => {
        const result = await saveSimulationTry(brandId, detail.id, { on, price }).catch(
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
  const some = on.length > 0 || text !== '';
  const alone = Math.max(0, ...options.map((o) => o.effect));

  return (
    <ResultCard image="simulation-what-if" title={t('title')} hint={t('help')}>
      <div className="@container">
        <div className="grid gap-5 @2xl:grid-cols-2">
          <div className="space-y-3">
            <p className="text-muted-foreground">{t('intro')}</p>
            <ul className="divide-y">
              {options.map((option) => (
                <li key={option.id}>
                  <label className="flex cursor-pointer items-center gap-3 py-2.5">
                    <Checkbox
                      data-card-image="keep"
                      checked={on.includes(option.id)}
                      onCheckedChange={() => toggle(option.id)}
                    />
                    <span className="min-w-0 flex-1 break-words">
                      <bdi>{changeText(tAll, option.id, detail.needs)}</bdi>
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
                <li className="flex flex-wrap items-center gap-x-3 gap-y-1.5 py-2.5">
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
                    onChange={(e) => setText(e.target.value)}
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
                    setOn([]);
                    setText('');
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
