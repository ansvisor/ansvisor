'use client';

import { Fragment, type ReactNode } from 'react';
import { ExternalLink } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { Button, buttonVariants } from '@/components/ui/button';
import { Link } from '@/i18n/navigation';
import {
  comparedOn,
  comparedWith,
  silentOn,
  unmetOf,
  wayOf,
  weakestFirst,
  whoChosen,
  whoNamed,
  type AgentCompany,
  type AgentResult,
  type AgentTaskRow,
  type FactKey,
} from '@/lib/simulation/agent-results';
import { cn } from '@/lib/utils';
import { Line, ResultCard, TableOrList, WHO_COLORS, WholeBar } from './_result-parts';

const STUDY = 'https://arxiv.org/html/2606.10907v2';
/** Of 1,000 readers, how many more did it than without the answer (STUDY). */
const LATER = { recommended: [43, 24], named: [18, 11] } as const;

const useT = () => useTranslations('simulation.aiAgents.results');

/** A source's name, the brand's as "You". */
function useName() {
  const t = useTranslations('simulation.results');
  return (company: AgentCompany) => (company.own ? t('you') : company.name);
}

/** The task's words and conditions, in one line. */
function useTaskLine() {
  const t = useTranslations('simulation.aiAgents.check');
  const format = useFormatter();
  return ({ text, budget, days, place, currency }: AgentResult['task']) =>
    [
      text,
      budget && t('budget', { amount: format.number(budget), currency: currency ?? '' }).trim(),
      days && t('days', { days }),
      place,
    ]
      .filter(Boolean)
      .join(' · ');
}

/** Whom the 100 tries chose; for a question, whose page each used the most. */
export function ChosenCard({ result }: { result: AgentResult }) {
  const t = useT();
  const tAll = useTranslations('simulation.results');
  const line = useTaskLine();
  const { kind, outcome } = result;
  const { own, others, rest, nobody } = whoChosen(result);
  return (
    <ResultCard image="agents-chosen" title={t(`${kind}.title`)}>
      <div className="space-y-4">
        <div className="space-y-0.5">
          <p className="text-lg font-semibold">
            {own
              ? t(`${kind}.headline`, { count: own, tries: outcome!.tries })
              : t(`${kind}.none`, { tries: outcome!.tries })}
          </p>
          <p className="break-words text-muted-foreground">
            <bdi>{line(result.task)}</bdi>
          </p>
        </div>
        <WholeBar
          parts={[
            { id: 'own', label: tAll('you'), times: own, color: WHO_COLORS.own },
            ...others.map(({ company, times }, i) => ({
              id: company.id,
              label: company.name,
              note: t(`types.${company.type}`),
              times,
              color: WHO_COLORS.rivals[i],
            })),
            ...(rest
              ? [{ id: 'rest', label: tAll('others'), times: rest, color: WHO_COLORS.others }]
              : []),
            ...(nobody
              ? [
                  {
                    id: 'nobody',
                    label: t(`${kind}.nobody`),
                    times: nobody,
                    color: WHO_COLORS.nobody,
                  },
                ]
              : []),
          ]}
        />
        {kind === 'inform' && (
          <p className="text-[13px] text-muted-foreground">{t('inform.note')}</p>
        )}
      </div>
    </ResultCard>
  );
}

const NAMED = [
  ['recommended', WHO_COLORS.own],
  ['named', 'bg-gold'],
  ['link', 'bg-muted-foreground/40'],
] as const;

/** For a question: whose name the answers carry. Being a source isn't being named. */
export function NamesCard({ result }: { result: AgentResult }) {
  const t = useT();
  const format = useFormatter();
  const nameOf = useName();
  const rows = whoNamed(result);
  const own = rows.find((r) => r.company.own);
  return (
    <ResultCard image="agents-names" title={t('names.title')} hint={t('names.help')}>
      <div className="@container space-y-4">
        <p className="text-lg font-semibold">
          {own?.total
            ? t('names.headline', { count: own.total, recommended: own.recommended })
            : t('names.none')}
        </p>
        <ul aria-hidden className="flex flex-wrap gap-x-5 gap-y-1 text-[13px]">
          {NAMED.map(([how, color]) => (
            <li key={how} className="flex items-center gap-2">
              <span className={cn('size-3 rounded-sm', color)} />
              {t(`names.${how}`)}
            </li>
          ))}
        </ul>
        <ul className="space-y-2.5">
          {rows.map(({ company, total, ...row }) => (
            <li
              key={company.id}
              className="grid grid-cols-[minmax(0,1fr)_3rem] items-center gap-x-3 gap-y-1 @md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)_3rem]"
            >
              <span className="col-span-2 break-words @md:col-span-1">
                <bdi className={cn(company.own && 'font-medium')}>{nameOf(company)}</bdi>
                {!company.own && (
                  <span className="text-[13px] text-muted-foreground">
                    {' '}
                    · {t(`types.${company.type}`)}
                  </span>
                )}
              </span>
              <span
                role="img"
                aria-label={NAMED.map(([how]) => `${t(`names.${how}`)}: ${row[how]}`).join(', ')}
                className="flex h-2.5 overflow-hidden rounded-full bg-muted"
              >
                {NAMED.map(([how, color]) => (
                  <span key={how} className={color} style={{ width: `${row[how]}%` }} />
                ))}
              </span>
              <span className="text-end font-medium tabular-nums">{format.number(total)}</span>
            </li>
          ))}
        </ul>
        {own && own.link > 0 && (
          <p className="text-muted-foreground">{t('names.linkOnly', { count: own.link })}</p>
        )}
      </div>
    </ResultCard>
  );
}

/** For a question: what a study saw readers do afterwards. Never the brand's own forecast. */
export function LaterCard() {
  const t = useT();
  const format = useFormatter();
  const more = (n: number) => `\u2066${format.number(n, { signDisplay: 'always' })}\u2069`;
  return (
    <ResultCard image="agents-later" title={t('later.title')}>
      <div className="space-y-4">
        <p className="text-muted-foreground">{t('later.intro')}</p>
        {(['recommended', 'named'] as const).map((how) => (
          <div key={how} className="space-y-1">
            <h3 className="font-medium">{t(`later.${how}`)}</h3>
            <Line label={t('later.searched')}>
              <strong className="font-medium">{more(LATER[how][0])}</strong>
            </Line>
            <Line label={t('later.visited')}>
              <strong className="font-medium">{more(LATER[how][1])}</strong>
            </Line>
          </div>
        ))}
        <p className="text-[13px] text-muted-foreground">{t('later.note')}</p>
        <p>{t('later.check')}</p>
        <a
          href={STUDY}
          target="_blank"
          rel="noopener noreferrer"
          data-card-image="skip"
          className={buttonVariants({ variant: 'outline', size: 'sm' })}
        >
          {t('later.study')}
          <ExternalLink aria-hidden />
        </a>
      </div>
    </ResultCard>
  );
}

/** What kept the brand's page from the conditions, each with both numbers. */
function useUnmet(result: AgentResult) {
  const t = useT();
  const format = useFormatter();
  const { currency } = result.task;
  const money = (n: number) =>
    format.number(n, {
      ...(currency && { style: 'currency', currency }),
      maximumFractionDigits: 2,
    });
  const days = (count: number) => t('facts.days', { count });
  return unmetOf(result).map((one) =>
    one.fact === 'place'
      ? t('unmet.place', { place: one.place })
      : one.fact === 'price'
        ? t('unmet.price', { price: money(one.has), budget: money(one.most) })
        : t('unmet.speed', { days: days(one.has), most: days(one.most) }),
  );
}

/** How many tries were left after each step, and why the others were lost. */
export function WayCard({ result }: { result: AgentResult }) {
  const t = useT();
  const format = useFormatter();
  const label = useFactLabel(result);
  const { kind, outcome, own, queries } = result;
  const page = result.companies.find((c) => c.id === own);
  const silent = silentOn(result);
  const unmet = useUnmet(result);
  const worded = (step: string) =>
    step === 'search' || step === 'page' ? (`both.${step}` as const) : `${kind}.${step}`;
  const row = (id: string, name: string, left: number, why?: ReactNode) => (
    <li
      key={id}
      className="grid grid-cols-[minmax(0,1fr)_3rem] items-center gap-x-3 gap-y-1 @md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)_3rem]"
    >
      <span className="col-span-2 break-words @md:col-span-1">{name}</span>
      <span aria-hidden className="h-2 overflow-hidden rounded-full bg-muted">
        <span
          className="block h-full rounded-full bg-gold"
          style={{ width: `${(100 * left) / outcome!.tries}%` }}
        />
      </span>
      <span className="text-end font-medium tabular-nums">{format.number(left)}</span>
      {why && <span className="col-span-full text-[13px] text-muted-foreground">{why}</span>}
    </li>
  );
  return (
    <ResultCard image="agents-way" title={t('way.title')} hint={t('way.help')}>
      <div className="@container space-y-4">
        {page?.state && (
          <div className="space-y-2 rounded-lg bg-muted px-3 py-2">
            <p>{t(`state.${page.state}`)}</p>
            <Link
              href="/dashboard/audit"
              data-card-image="skip"
              className={buttonVariants({ variant: 'outline', size: 'sm' })}
            >
              {t('state.audit')}
            </Link>
          </div>
        )}
        <ul className="space-y-3">
          {row('all', t('way.all'), outcome!.tries)}
          {wayOf(result).map(({ step, left, lost }) =>
            row(
              step,
              t(`way.steps.${worded(step)}` as 'way.steps.both.search'),
              left,
              (lost > 0 || (step === 'conditions' && unmet.length > 0)) && (
                <>
                  {lost > 0 &&
                    t(`way.lost.${worded(step)}` as 'way.lost.both.search', { count: lost })}
                  {step === 'conditions' &&
                    unmet.map((why) => <Fragment key={why}> {why}</Fragment>)}
                  {step === 'conditions' && silent.length > 0 && (
                    <> {t('way.silent', { facts: silent.map(label).join(', ') })}</>
                  )}
                </>
              ),
            ),
          )}
        </ul>
        {queries.length > 0 && (
          <p className="text-[13px] break-words text-muted-foreground">
            {t('way.queries')} <bdi>{queries.map((q) => `“${q}”`).join(' · ')}</bdi>
          </p>
        )}
      </div>
    </ResultCard>
  );
}

/** A behaviour's name and what it does, as it was in the run. */
export function useBehaviourWords({ task }: AgentResult) {
  const t = useTranslations('simulation.aiAgents.behaviours');
  return ({ id, name, priorities, decides, wish }: AgentResult['behaviours'][number]) => {
    if (name !== null) {
      return {
        name,
        hint: [
          priorities.map((p) => t(`looks.${p as 'price'}`)).join(', '),
          t(`decides.${decides}`),
          wish,
        ]
          .filter(Boolean)
          .join(' · '),
      };
    }
    const key = (
      task.goal === 'book' && (id === 'fastest' || id === 'returns') ? `${id}Book` : id
    ) as 'fastest';
    return { name: t(`ready.${key}`), hint: t(`ready.${key}Hint`) };
  };
}

/** How often each behaviour chose the brand. */
export function BehavioursCard({ result }: { result: AgentResult }) {
  const t = useT();
  const words = useBehaviourWords(result);
  return (
    <ResultCard image="agents-behaviours" title={t(`${result.kind}.by`)}>
      <ul className="divide-y">
        {result.behaviours.map((behaviour) => {
          const { name, hint } = words(behaviour);
          const tries = result.outcome!.steps[behaviour.id]?.tries ?? 0;
          return (
            <li
              key={behaviour.id}
              className="flex items-baseline justify-between gap-4 py-2.5 first:pt-0 last:pb-0"
            >
              <span className="min-w-0 break-words">
                <bdi className="block font-medium">{name}</bdi>
                <bdi className="block text-[13px] text-muted-foreground">{hint}</bdi>
              </span>
              <span className="shrink-0 font-medium tabular-nums">
                {t('by', { count: wayOf(result, behaviour.id)[3].left, tries })}
              </span>
            </li>
          );
        })}
      </ul>
    </ResultCard>
  );
}

function useFactLabel({ kind, task }: AgentResult) {
  const t = useT();
  return (key: FactKey) => {
    if (key === 'fits') return t(`facts.fits.${kind}`);
    if (key === 'speed' && task.goal === 'book') return t('facts.slot');
    if (key === 'place') return t('facts.place', { place: task.place ?? '' });
    return t(`facts.${key}`);
  };
}

/** What a page says of one thing; what it doesn't say is "Not found", never a guess. */
function FactValue({
  company,
  fact,
  currency,
}: {
  company: AgentCompany;
  fact: FactKey;
  currency: string | null;
}) {
  const t = useT();
  const format = useFormatter();
  const missing = (text: string) => <span className="text-red-700 dark:text-red-400">{text}</span>;
  if (company.state) return missing(t('facts.notOpened'));
  const value = company.facts[fact] ?? null;
  if (value === null) return missing(t('facts.notFound'));
  if (fact === 'name') return t(`facts.names.${value as 'part'}`);
  if (fact === 'price')
    return format.number(value as number, {
      ...(currency && { style: 'currency', currency }),
      maximumFractionDigits: 2,
    });
  if (fact === 'speed') return t('facts.days', { count: value as number });
  if (fact === 'features') return t('facts.details', { count: value as number });
  if (fact === 'rating')
    return t('facts.stars', {
      rating: format.number(value as number, { maximumFractionDigits: 1 }),
    });
  if (fact === 'returns') {
    const { free, days } = value as { free?: boolean; days?: number };
    return [free && t('facts.free'), days && t('facts.days', { count: days })]
      .filter(Boolean)
      .join(', ');
  }
  return t(value === true ? 'facts.yes' : value === 'partly' ? 'facts.partly' : 'facts.no');
}

/** What the agents found on the brand's page and on those it was compared with. */
export function FactsCard({ result }: { result: AgentResult }) {
  const t = useT();
  const nameOf = useName();
  const label = useFactLabel(result);
  const companies = comparedWith(result);
  const facts = comparedOn(result);
  const value = (company: AgentCompany, fact: FactKey) => (
    <FactValue company={company} fact={fact} currency={result.task.currency} />
  );
  return (
    <ResultCard image="agents-facts" title={t('facts.title')} hint={t('facts.help')}>
      <TableOrList
        table={
          <table className="w-full table-fixed text-start">
            <thead>
              <tr className="border-b align-bottom">
                <td />
                {companies.map((c) => (
                  <th
                    key={c.id}
                    scope="col"
                    className="px-2 py-2 text-start font-medium break-words"
                  >
                    <bdi>
                      {/* An address breaks before a dot, not inside a word. */}
                      {nameOf(c)
                        .split(/(?=\.)/)
                        .map((part, i) => (
                          <Fragment key={i}>
                            {i > 0 && <wbr />}
                            {part}
                          </Fragment>
                        ))}
                    </bdi>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y">
              {facts.map((fact) => (
                <tr key={fact} className="align-top">
                  <th
                    scope="row"
                    className="py-2 pe-2 text-start font-normal break-words text-muted-foreground"
                  >
                    {label(fact)}
                  </th>
                  {companies.map((c) => (
                    <td key={c.id} className="px-2 py-2 break-words tabular-nums">
                      {value(c, fact)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        }
        list={
          <ul className="space-y-5">
            {companies.map((c) => (
              <li key={c.id} className="space-y-1.5">
                <h3 className="font-medium break-words">
                  <bdi>{nameOf(c)}</bdi>
                </h3>
                {facts.map((fact) => (
                  <Line key={fact} label={label(fact)}>
                    {value(c, fact)}
                  </Line>
                ))}
              </li>
            ))}
          </ul>
        }
      />
    </ResultCard>
  );
}

/** Why a task has nothing to try, in its own words where they are known. */
export function useReason() {
  const t = useT();
  return (reason: string | null) =>
    t(
      `reasons.${reason === 'no_offer' || reason === 'no_answer' ? reason : 'no_results'}` as const,
    );
}

/** Every task of the run, where the brand does worst first. */
export function TasksCard({
  tasks,
  open,
  onOpen,
}: {
  tasks: AgentTaskRow[];
  /** The one the other cards are about. */
  open: string;
  onOpen: (id: string) => void;
}) {
  const t = useT();
  const tAll = useTranslations('simulation.results');
  const reasonOf = useReason();
  return (
    <ResultCard image="agents-tasks" title={t('all.title')} hint={t('all.help')}>
      <ul className="divide-y">
        {weakestFirst(tasks).map((task) => (
          <li
            key={task.id}
            className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3 first:pt-0 last:pb-0"
          >
            <div className="min-w-0 flex-[1_1_14rem] space-y-0.5">
              <p className="font-medium break-words">
                <bdi>{task.text}</bdi>
              </p>
              <p className="text-[13px] break-words text-muted-foreground">
                {task.found
                  ? [
                      t(`${task.kind}.own`, { count: task.chosen, tries: task.tries }),
                      ...(task.rival
                        ? [t('all.rival', { name: task.rival.name, count: task.rival.chosen })]
                        : []),
                    ].join(' · ')
                  : reasonOf(task.reason)}
              </p>
            </div>
            <Button
              variant="outline"
              size="sm"
              data-card-image="skip"
              disabled={task.id === open}
              aria-label={tAll('openOne', { name: task.text })}
              onClick={() => onOpen(task.id)}
            >
              {tAll('open')}
            </Button>
          </li>
        ))}
      </ul>
    </ResultCard>
  );
}

/** Where to look next: what people do with the same prompts, or who really came. */
export function NextCard({ kind, onPeople }: Pick<AgentResult, 'kind'> & { onPeople: () => void }) {
  const t = useT();
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 rounded-xl bg-card p-5 text-sm ring-1 ring-foreground/10">
      <div className="min-w-0 flex-[1_1_16rem]">
        <p className="font-medium">{t(`${kind}.nextTitle`)}</p>
        <p className="text-muted-foreground">{t(`${kind}.next`)}</p>
      </div>
      {kind === 'choose' ? (
        <Button variant="outline" onClick={onPeople}>
          {t('choose.look')}
        </Button>
      ) : (
        <Link href="/dashboard/traffic" className={buttonVariants({ variant: 'outline' })}>
          {t('inform.look')}
        </Link>
      )}
    </div>
  );
}
