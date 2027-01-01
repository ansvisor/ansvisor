'use client';

import { useEffect, useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { NewActionSheet, type NewActionDraft } from '@/components/action-center/new-action-sheet';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import { Button, buttonVariants } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { useUserRole } from '@/hooks/use-user-role';
import { Link } from '@/i18n/navigation';
import { listBrandMembers, type TeamMember } from '@/lib/actions/team';
import { tryAgentChanges } from '@/lib/actions/simulation-agents';
import {
  EFFECTS,
  sitesToBeOn,
  actionKey,
  missingOf,
  suggestedOf,
  type AgentResult,
  type AgentWhatIf,
  type TryKey,
} from '@/lib/simulation/agent-results';
import { changePage, changeWords, suggestionWords, unmetText } from '@/lib/simulation/agent-words';
import { shortUrl } from '@/lib/simulation/results';
import { cn } from '@/lib/utils';
import { ChosenBar, useNumbers } from './_agents-result-cards';
import { Chip, ResultCard } from './_result-parts';

const TONES = { high: 'good', medium: 'some', low: 'none' } as const;
/** The Action Center's own limits for a title and a reason. */
const MAX_TITLE = 120;
const MAX_WHY = 600;

export function Item({
  verb,
  title,
  why,
  page,
  effect,
  onAdd,
  actionId,
}: {
  verb: string;
  title: string;
  why: string;
  page?: string | null;
  effect?: (typeof EFFECTS)[keyof typeof EFFECTS];
  /** Null for who can't add to the Action Center. */
  onAdd: (() => void) | null;
  /** The action made of it. */
  actionId?: string;
}) {
  const t = useTranslations('simulation');
  return (
    <li className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 py-3 first:pt-0 last:pb-0">
      <div className="min-w-0 flex-[1_1_14rem] space-y-0.5">
        <p className="font-medium break-words">
          <span className="me-2 inline-block rounded-md bg-muted px-2 py-0.5 text-[13px]">
            {verb}
          </span>
          <bdi>{title}</bdi>
        </p>
        <p className="text-[13px] break-words text-muted-foreground">{why}</p>
        {page && (
          <p className="break-all">
            <bdi dir="ltr">{shortUrl(page)}</bdi>
          </p>
        )}
      </div>
      <div className="flex items-center gap-2">
        {effect && <Chip tone={TONES[effect]}>{t(`jobs.effect.${effect}`)}</Chip>}
        {onAdd && actionId && (
          <Link
            href={`/dashboard/action-center/actions?action=${actionId}`}
            data-card-image="skip"
            aria-label={t('aiAgents.results.suggestions.openOne', { name: title })}
            className={buttonVariants({ variant: 'outline', size: 'sm' })}
          >
            {t('aiAgents.results.suggestions.open')}
          </Link>
        )}
        {onAdd && !actionId && (
          <Button
            variant="outline"
            size="sm"
            data-card-image="skip"
            aria-label={t('aiAgents.results.suggestions.addOne', { name: title })}
            onClick={onAdd}
          >
            {t('aiAgents.results.suggestions.add')}
          </Button>
        )}
      </div>
    </li>
  );
}

/** The form a suggestion goes to the Action Center with. `add` is null for who can't. */
export function useAddAction(brandId: string, onMade: (key: string, actionId: string) => void) {
  const tReadOnly = useTranslations('readOnly.actions');
  const { canManage } = useUserRole();
  const { guard } = useUpgradeGate();
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [draft, setDraft] = useState<NewActionDraft | null>(null);
  const [adding, setAdding] = useState(false);
  /** The suggestion the open form is for. */
  const [from, setFrom] = useState('');

  useEffect(() => {
    if (!adding) return;
    let current = true;
    listBrandMembers(brandId)
      .then((list) => current && setMembers(list))
      // Without them an action is only added for nobody yet.
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [brandId, adding]);

  return {
    add: (key: string, next: NewActionDraft) =>
      canManage
        ? guard(
            () => {
              setDraft({
                ...next,
                key,
                title: next.title?.slice(0, MAX_TITLE),
                why: next.why?.slice(0, MAX_WHY),
                category: 'growth',
              });
              setFrom(key);
              setAdding(true);
            },
            { action: tReadOnly('addActions') },
          )
        : null,
    sheet: canManage && (
      <NewActionSheet
        open={adding}
        onOpenChange={setAdding}
        brandId={brandId}
        members={members}
        initial={draft}
        onCreated={({ actionId }) => onMade(from, actionId)}
      />
    ),
  };
}

/** What to do to be chosen more, the most effect first. Each can go to the Action Center. */
export function AgentSuggestions({
  brandId,
  result,
  made,
  onMade,
}: {
  brandId: string;
  result: AgentResult;
  /** The actions made so far, by `keyOf`. */
  made: Readonly<Record<string, string>>;
  onMade: (key: string, actionId: string) => void;
}) {
  const t = useTranslations('simulation');
  const keyOf = (suggestion: string) => actionKey(`${result.id}:${suggestion}`);
  const { add: addAction, sheet } = useAddAction(brandId, onMade);
  const add = (key: string, next: NewActionDraft) =>
    addAction(key, { ...next, promptIds: result.promptId ? [result.promptId] : [] });
  const numbers = useNumbers();
  const { kind, changes } = result;
  const suggested = suggestedOf(result);
  const missing = missingOf(result);
  const sites = sitesToBeOn(result);

  return (
    <>
      <ResultCard
        image="agents-suggestions"
        title={t(`aiAgents.results.suggestions.title.${kind}`)}
        hint={t('aiAgents.results.suggestions.help')}
      >
        {!suggested.length && (
          <p className={cn('break-words text-muted-foreground', missing.length > 0 && 'mb-3')}>
            {t(`aiAgents.results.suggestions.${changes ? 'empty' : 'older'}`)}{' '}
            {changes && unmetText(t, numbers, result).join(' ')}
          </p>
        )}
        {suggested.length + missing.length > 0 && (
          <ul className="divide-y">
            {suggested.map((one) => {
              const { change, effect } = one;
              const words = suggestionWords(t, result, one);
              const page = changePage(result, change);
              return (
                <Item
                  key={change}
                  {...words}
                  page={page}
                  effect={EFFECTS[effect]}
                  actionId={made[keyOf(change)]}
                  onAdd={add(keyOf(change), {
                    title: `${words.verb}: ${words.title}`,
                    why: `${words.why} ${result.task.text}`,
                    priority: EFFECTS[effect],
                    pages: page ? [page] : [],
                  })}
                />
              );
            })}
            {missing.map(({ change }) => {
              const { verb, title } = changeWords(t, result, change);
              const page = changePage(result, change);
              return (
                <Item
                  key={change}
                  verb={verb}
                  title={title}
                  why={t('aiAgents.results.suggestions.alone')}
                  page={page}
                  actionId={made[keyOf(change)]}
                  onAdd={add(keyOf(change), {
                    title: `${verb}: ${title}`,
                    why: result.task.text,
                    priority: 'low',
                    pages: page ? [page] : [],
                  })}
                />
              );
            })}
          </ul>
        )}
      </ResultCard>
      {sites.length > 0 && (
        <ResultCard
          image="agents-sites"
          title={t('aiAgents.results.sites.title')}
          hint={t('aiAgents.results.sites.help')}
        >
          <ul className="divide-y">
            {sites.map(({ company, times }) => {
              const why = `${t(`aiAgents.results.types.${company.type}`)} · ${t(
                'aiAgents.results.sites.count',
                { count: times, tries: result.outcome!.tries },
              )}`;
              return (
                <Item
                  key={company.id}
                  verb={t('jobs.verbs.list')}
                  title={company.name}
                  why={why}
                  actionId={made[keyOf(company.id)]}
                  onAdd={add(keyOf(company.id), {
                    title: `${t('jobs.verbs.list')}: ${company.name}`,
                    why: `${why}. ${result.task.text}`,
                  })}
                />
              );
            })}
          </ul>
        </ResultCard>
      )}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 rounded-xl bg-card p-5 text-sm ring-1 ring-foreground/10">
        <div className="min-w-0 flex-[1_1_16rem]">
          <p className="font-medium">{t('aiAgents.results.audit.title')}</p>
          <p className="text-muted-foreground">{t('aiAgents.results.audit.text')}</p>
        </div>
        <Link href="/dashboard/audit" className={buttonVariants({ variant: 'outline' })}>
          {t('aiAgents.results.state.audit')}
        </Link>
      </div>
      {sheet}
    </>
  );
}

/** One number now and with the changes, side by side. */
function NowThen({ label, now, then }: { label: string; now: number; then: number | null }) {
  const t = useTranslations('simulation.whatIf');
  const format = useFormatter();
  const side = (title: string, n: number) => (
    <div className="min-w-0 flex-[1_1_7rem]">
      <p className="text-[13px] text-muted-foreground">{title}</p>
      <p className="text-3xl font-semibold tabular-nums">{format.number(n)}</p>
    </div>
  );
  return (
    <div className="space-y-1">
      <h3 className="font-medium">{label}</h3>
      <div className="flex flex-wrap gap-4">
        {side(t('now'), now)}
        {then !== null && side(t('then'), then)}
      </div>
    </div>
  );
}

/** "What if the page said this?": the same tries again, with the ticks made on the brand's side. */
export function AgentWhatIfView({ brandId, result }: { brandId: string; result: AgentResult }) {
  const t = useTranslations('simulation');
  const numbers = useNumbers();
  const [on, setOn] = useState<TryKey[]>([]);
  const [read, setRead] = useState<{ key: string; data: AgentWhatIf | null } | null>(null);
  // The last numbers stay while the new ones are worked out.
  const [shown, setShown] = useState<AgentWhatIf | null>(null);
  const [attempt, setAttempt] = useState(0);
  const key = JSON.stringify([on, attempt]);
  const { id, kind, changes, overBudget, outcome } = result;
  const { currency } = result.task;

  useEffect(() => {
    const [picked] = JSON.parse(key) as [TryKey[]];
    if (!picked.length) return;
    let current = true;
    tryAgentChanges(brandId, id, picked)
      .catch(() => null)
      .then((data) => {
        if (!current) return;
        setRead({ key, data });
        if (data) setShown(data);
      });
    return () => {
      current = false;
    };
  }, [brandId, id, key]);

  const tries: { change: TryKey; title: string; why: string }[] = [
    ...(changes ?? []).map(({ change }) => ({ change, ...changeWords(t, result, change) })),
    // Last, and never ticked with the others: it is no advice.
    ...(overBudget
      ? [
          {
            change: 'budget' as const,
            title: t('aiAgents.results.whatIf.price', {
              budget: numbers.money(overBudget.budget, currency),
            }),
            why: t('aiAgents.results.whatIf.priceToday', {
              price: numbers.money(overBudget.price, currency),
            }),
          },
        ]
      : []),
  ];
  const rest = (changes ?? []).map((c) => c.change).filter((c) => !on.includes(c));

  if (!tries.length) {
    return (
      <p className="text-sm text-muted-foreground">
        {t(`aiAgents.results.suggestions.${changes ? 'empty' : 'older'}`)}
      </p>
    );
  }
  const failed = on.length > 0 && read?.key === key && !read.data;
  const waiting = on.length > 0 && read?.key !== key;
  const after = on.length ? (shown?.after ?? null) : null;
  const own = result.own!;
  const names = outcome!.names?.[own];

  return (
    <ResultCard
      image="agents-what-if"
      title={t('aiAgents.results.whatIf.title')}
      hint={t('aiAgents.results.whatIf.help')}
    >
      <div className="@container">
        <div className="grid grid-cols-1 gap-6 @2xl:grid-cols-2">
          <div className="space-y-3">
            <ul className="divide-y">
              {tries.map(({ change, title, why }) => {
                return (
                  <li key={change}>
                    <label className="flex cursor-pointer items-start gap-3 py-2.5">
                      <Checkbox
                        className="mt-0.5"
                        data-card-image="keep"
                        checked={on.includes(change)}
                        onCheckedChange={() =>
                          setOn((was) =>
                            was.includes(change)
                              ? was.filter((c) => c !== change)
                              : [...was, change],
                          )
                        }
                      />
                      <span className="min-w-0 flex-1 break-words">
                        <bdi className="block font-medium">{title}</bdi>
                        <span className="block text-[13px] text-muted-foreground">{why}</span>
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
            <div className="flex flex-wrap gap-2" data-card-image="skip">
              {rest.length > 0 && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setOn((was) => [...was, ...rest])}
                >
                  {t('whatIf.all')}
                </Button>
              )}
              {on.length > 0 && (
                <Button variant="outline" size="sm" onClick={() => setOn([])}>
                  {t('whatIf.reset')}
                </Button>
              )}
            </div>
          </div>
          <div className={cn('space-y-5', waiting && 'opacity-60')} aria-live="polite">
            {failed ? (
              <div role="alert" className="space-y-3">
                <p>{t('whatIf.failed')}</p>
                <Button variant="outline" size="sm" onClick={() => setAttempt((n) => n + 1)}>
                  {t('whatIf.again')}
                </Button>
              </div>
            ) : (
              <>
                <NowThen
                  label={t(`aiAgents.results.whatIf.${kind}`, { tries: outcome!.tries })}
                  now={outcome!.chosen[own] ?? 0}
                  then={after?.chosen ?? null}
                />
                {names && (
                  <NowThen
                    label={t('aiAgents.results.whatIf.named')}
                    now={names.recommended + names.named}
                    then={after?.named ?? null}
                  />
                )}
                <ChosenBar
                  result={result}
                  outcome={after ? { chosen: after.sums, nobody: after.nobody } : outcome}
                />
                {!on.length && <p className="text-muted-foreground">{t('whatIf.pick')}</p>}
              </>
            )}
          </div>
        </div>
      </div>
      <p className="mt-4 text-[13px] text-muted-foreground">
        {t('aiAgents.results.whatIf.estimate')}
      </p>
    </ResultCard>
  );
}
