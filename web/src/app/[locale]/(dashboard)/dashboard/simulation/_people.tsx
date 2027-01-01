'use client';

import { useState, type ReactNode } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { Check, ChevronLeft, ChevronRight, ExternalLink, HelpCircle, X } from 'lucide-react';
import { Button, buttonVariants } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { GOLD_SELECTED } from '@/components/ui/selected';
import { platformLabel } from '@/config/platform-labels';
import { Link } from '@/i18n/navigation';
import {
  groupOf,
  groupPeople,
  type PeopleGroup,
  type PredictionDetail,
  type ResultNeed,
  type ResultStage,
  type SimulationPeople,
} from '@/lib/simulation/results';
import { reasonText } from '@/lib/simulation/words';
import { cn } from '@/lib/utils';
import { ResultCard, usePrice } from './_result-parts';

type Brand = SimulationPeople['answers'][number]['brands'][number];

/** What a group of customers did, as its heading says it. */
function useHeading(stage: ResultStage) {
  const t = useTranslations('simulation');
  return (key: PeopleGroup) =>
    key === 'kept' || key === 'others' || key === 'none'
      ? t(`path.${stage === 'tofu' ? 'tofu' : 'mofu'}.${key}`)
      : t(`results.outcomes.${key}`);
}

/** The customers as numbers, under where they ended up. A number opens its path. */
export function PeopleCard({
  detail,
  people,
}: {
  detail: PredictionDetail;
  people: SimulationPeople;
}) {
  const t = useTranslations('simulation.path');
  const format = useFormatter();
  const [open, setOpen] = useState<number | null>(null);
  const { stage } = detail;
  const heading = useHeading(stage);

  return (
    <ResultCard image="simulation-people" title={t('title')} hint={t('help')}>
      <p className="mb-4 text-muted-foreground">{t('press')}</p>
      <div className="space-y-4">
        {groupPeople(people.customers, stage).map(({ key, at }) => {
          const own = key === 'own' || key === 'kept';
          return (
            <section key={key} className="space-y-2">
              <h3 className="font-medium">
                {t('group', { name: heading(key), count: format.number(at.length) })}
              </h3>
              <ul className="flex flex-wrap gap-1.5">
                {at.map((i) => (
                  <li key={i}>
                    <button
                      type="button"
                      aria-label={t('customer', {
                        number: format.number(i + 1),
                        name: people.personas[people.customers[i].persona].name,
                      })}
                      onClick={() => setOpen(i)}
                      className={cn(
                        'h-8 min-w-8 cursor-pointer rounded-md px-1.5 text-[13px] tabular-nums transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                        own
                          ? cn(GOLD_SELECTED, 'font-medium')
                          : 'bg-muted hover:bg-muted-foreground/20',
                      )}
                    >
                      {format.number(i + 1)}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
      <Dialog open={open !== null} onOpenChange={(next) => !next && setOpen(null)}>
        {open !== null && (
          <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-2xl">
            <Path detail={detail} people={people} at={open} onMove={setOpen} />
          </DialogContent>
        )}
      </Dialog>
    </ResultCard>
  );
}

function Step({ number, title, children }: { number: number; title: string; children: ReactNode }) {
  const format = useFormatter();
  return (
    <li className="flex gap-3">
      <span
        aria-hidden
        className="flex size-6 shrink-0 items-center justify-center rounded-full bg-muted text-[13px] font-medium"
      >
        {format.number(number)}
      </span>
      <div className="min-w-0 flex-1 space-y-2">
        <h3 className="leading-6 font-medium">{title}</h3>
        {children}
      </div>
    </li>
  );
}

/** What the answer says of one brand, on what matters to this customer. */
function Said({ brand, needs }: { brand: Brand; needs: ResultNeed[] }) {
  const t = useTranslations('simulation.results.facts');
  const price = usePrice();
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1">
      {needs.map((need) => {
        if (need.kind === 'price' && brand.price !== null)
          return (
            <li key={need.id}>
              <bdi>{need.label}</bdi>: {price(need, brand.price)}
            </li>
          );
        const met = brand.needs[need.id];
        const [Icon, tone, said] =
          met == null
            ? ([HelpCircle, 'text-muted-foreground', t('unsaid')] as const)
            : met
              ? ([Check, 'text-green-700 dark:text-green-400', t('met')] as const)
              : ([X, 'text-red-700 dark:text-red-400', t('unmet')] as const);
        return (
          <li key={need.id} className={cn('flex min-w-0 items-start gap-1', tone)}>
            <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span className="min-w-0 break-words">
              <bdi>{need.label}</bdi>: {said}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** One customer, step by step. */
function Path({
  detail,
  people,
  at,
  onMove,
}: {
  detail: PredictionDetail;
  people: SimulationPeople;
  at: number;
  onMove: (at: number) => void;
}) {
  const t = useTranslations('simulation.path');
  const tAll = useTranslations('simulation');
  const format = useFormatter();
  const price = usePrice();
  const { stage, needs } = detail;
  const total = people.customers.length;
  const customer = people.customers[at];
  const persona = people.personas[customer.persona];
  const answer = people.answers[customer.answer];
  const brandOf = new Map(answer.brands.map((b) => [b.id, b]));
  const nameOf = (id: string) => brandOf.get(id)?.name ?? '';
  const needOf = (id?: string | null) => needs.find((n) => n.id === id);
  const matters = persona.matters.flatMap((id) => needOf(id) ?? []);
  const priced = needs.find((n) => n.kind === 'price');
  const heading = useHeading(stage);
  const group = groupOf(customer, stage);
  const closest = nameOf(customer.ranked[0]);

  const about: [string, ReactNode][] = [
    [t('matters'), format.list(matters.map((n) => n.label))],
    [tAll('people.must'), needOf(persona.must)?.label ?? tAll('people.mustNone')],
    ...(priced && customer.budget !== null
      ? [[t('budget'), price(priced, customer.budget)] as [string, ReactNode]]
      : []),
    [tAll('people.reads.label'), tAll(`people.reads.${persona.reads}`)],
    [tAll('people.trusts.label'), tAll(`people.trusts.${persona.trusts}`)],
    [tAll('people.convinced.label'), tAll(`people.convinced.${persona.convinced}`)],
  ];

  const decided = () => {
    if (stage !== 'bofu') {
      const of = stage === 'tofu' ? 'tofu' : 'mofu';
      return customer.kept.length
        ? t(`${of}.decided`, { brands: format.list(customer.kept.map(nameOf)) })
        : t(`${of}.none`);
    }
    if (customer.outcome === 'nobody') return t('decided.nobody');
    if (customer.outcome === 'asked' || customer.outcome === 'kept_looking')
      return t(`decided.${customer.outcome}`, { brand: closest });
    return t('decided.chose', { brand: nameOf(customer.kept[0]) });
  };
  const next = () => {
    const step = customer.next;
    if (step?.kind === 'ask')
      return t('next.ask', { brand: closest, need: needOf(step.needId)?.label ?? '' });
    if (step) return t(`next.${step.kind}`, { brand: nameOf(customer.kept[0]) });
    return t(customer.outcome === 'nobody' ? 'next.stop' : 'next.look');
  };

  return (
    <>
      <DialogHeader className="pe-8">
        <DialogTitle className="break-words">
          {t('customer', { number: format.number(at + 1), name: persona.name })}
        </DialogTitle>
        <DialogDescription className="break-words">{persona.description}</DialogDescription>
        <p
          className={cn(
            'w-fit rounded-full px-2.5 py-0.5 text-[13px] font-medium',
            group === 'own' || group === 'kept' ? GOLD_SELECTED : 'bg-muted',
          )}
        >
          {heading(group)}
        </p>
      </DialogHeader>
      <div className="flex items-center gap-2">
        <Button variant="outline" size="sm" disabled={at === 0} onClick={() => onMove(at - 1)}>
          <ChevronLeft className="rtl:rotate-180" aria-hidden />
          {t('previous')}
        </Button>
        <Button
          variant="outline"
          size="sm"
          disabled={at === total - 1}
          onClick={() => onMove(at + 1)}
        >
          {t('following')}
          <ChevronRight className="rtl:rotate-180" aria-hidden />
        </Button>
        <span className="text-muted-foreground tabular-nums">
          {t('of', { number: format.number(at + 1), total: format.number(total) })}
        </span>
      </div>
      <dl className="grid gap-x-4 gap-y-2 grid-cols-2 rounded-lg bg-muted/50 p-3">
        {about.map(([label, value]) => (
          <div key={label} className="min-w-0">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="font-medium break-words">{value}</dd>
          </div>
        ))}
      </dl>
      <ol className="space-y-5">
        <Step number={1} title={t('steps.read')}>
          <p className="break-words">
            <bdi>{detail.text}</bdi>
          </p>
          <p className="text-muted-foreground">
            {t(answer.brands.length ? 'named' : 'namedNone', {
              platform: platformLabel(detail.platform),
              day: format.dateTime(new Date(answer.answeredAt), { day: 'numeric', month: 'long' }),
            })}
          </p>
          {answer.brands.length > 0 && (
            <ol className="space-y-1">
              {answer.brands.map((b, i) => (
                <li key={b.id} className="flex flex-wrap gap-x-2">
                  <span className={cn('min-w-0 break-words', b.own && 'font-medium')}>
                    {format.number(i + 1)}. <bdi>{b.name}</bdi>
                  </span>
                  <span className="text-muted-foreground">
                    {customer.unseen.includes(b.id)
                      ? t('unseen')
                      : tAll(`results.facts.tell.${b.tell}`)}
                  </span>
                </li>
              ))}
            </ol>
          )}
          <Link
            href={`/dashboard/insights/${answer.id}`}
            target="_blank"
            className={buttonVariants({ variant: 'outline', size: 'sm' })}
          >
            {t('openAnswer')}
            <ExternalLink aria-hidden />
          </Link>
        </Step>
        <Step number={2} title={t('steps.compared')}>
          {customer.ranked.length + customer.ruledOut.length === 0 ? (
            <p>{t('noneLeft')}</p>
          ) : (
            <>
              <p className="text-muted-foreground">{t('order')}</p>
              <ol className="space-y-3">
                {[...customer.ranked, ...customer.ruledOut].map((id, i) => {
                  const brand = brandOf.get(id);
                  if (!brand) return null;
                  const out = i >= customer.ranked.length;
                  return (
                    <li key={id} className="space-y-1">
                      <p className={cn('break-words', brand.own && 'font-medium')}>
                        {!out && `${format.number(i + 1)}. `}
                        <bdi>{brand.name}</bdi>
                        {out && (
                          <span className="text-red-700 dark:text-red-400">
                            {' '}
                            {persona.must === priced?.id &&
                            brand.price !== null &&
                            customer.budget !== null
                              ? tAll('results.reasons.over', { need: priced!.label })
                              : t('ruledOut', { need: needOf(persona.must)?.label ?? '' })}
                          </span>
                        )}
                      </p>
                      <Said brand={brand} needs={matters} />
                    </li>
                  );
                })}
              </ol>
            </>
          )}
        </Step>
        <Step number={3} title={t('steps.decided')}>
          <p className="font-medium break-words">{decided()}</p>
          {customer.reason && (
            <p className="break-words">
              {t('whyNot', { reason: reasonText(tAll, customer.reason, needs) })}
            </p>
          )}
        </Step>
        {stage === 'bofu' && (
          <Step number={4} title={t('steps.next')}>
            <p className="break-words">{next()}</p>
          </Step>
        )}
      </ol>
      <p className="text-muted-foreground">{t('note')}</p>
    </>
  );
}
