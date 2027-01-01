import {
  unmetOf,
  type AgentChange,
  type AgentCompany,
  type AgentResult,
  type ChangeKey,
  type FactKey,
  type PageChange,
  type RunBehaviour,
} from './agent-results';
import type { SimulationText } from './words';

/** How the AI agents' results are worded, on the screen and in files alike. */

export interface Numbers {
  number: (n: number) => string;
  /** With one decimal at most. */
  rating: (n: number) => string;
  money: (amount: number, currency: string | null) => string;
}

/** What is compared, by its name. */
export function factLabel(t: SimulationText, { kind, task }: AgentResult, key: FactKey): string {
  if (key === 'fits') return t(`aiAgents.results.facts.fits.${kind}`);
  if (key === 'speed' && task.goal === 'book') return t('aiAgents.results.facts.slot');
  if (key === 'place') return t('aiAgents.results.facts.place', { place: task.place ?? '' });
  return t(`aiAgents.results.facts.${key}`);
}

/** What a page says of one thing; `missing` when it doesn't, or wasn't opened. Never a guess. */
export function factText(
  t: SimulationText,
  { rating, money }: Pick<Numbers, 'rating' | 'money'>,
  { state, facts }: AgentCompany,
  fact: FactKey,
  currency: string | null,
): { text: string; missing?: true } {
  if (state) return { text: t('aiAgents.results.facts.notOpened'), missing: true };
  const value = facts[fact] ?? null;
  if (value === null) return { text: t('aiAgents.results.facts.notFound'), missing: true };
  const days = (count: number) => t('aiAgents.results.facts.days', { count });
  if (fact === 'name') return { text: t(`aiAgents.results.facts.names.${value as 'part'}`) };
  if (fact === 'price') return { text: money(value as number, currency) };
  if (fact === 'speed') return { text: days(value as number) };
  if (fact === 'features')
    return { text: t('aiAgents.results.facts.details', { count: value as number }) };
  if (fact === 'rating')
    return { text: t('aiAgents.results.facts.stars', { rating: rating(value as number) }) };
  if (fact === 'returns') {
    const { free, days: within } = value as { free?: boolean; days?: number };
    const said = [free && t('aiAgents.results.facts.free'), within && days(within)];
    return { text: said.filter(Boolean).join(', ') };
  }
  const answer = value === true ? 'yes' : value === 'partly' ? 'partly' : 'no';
  return { text: t(`aiAgents.results.facts.${answer}`) };
}

/** What kept the brand's page from the conditions, each with both numbers. */
export function unmetText(
  t: SimulationText,
  { money }: Pick<Numbers, 'money'>,
  result: AgentResult,
): string[] {
  const { currency } = result.task;
  const days = (count: number) => t('aiAgents.results.facts.days', { count });
  return unmetOf(result).map((one) =>
    one.fact === 'place'
      ? t('aiAgents.results.unmet.place', { place: one.place })
      : one.fact === 'price'
        ? t('aiAgents.results.unmet.price', {
            price: money(one.has, currency),
            budget: money(one.most, currency),
          })
        : t('aiAgents.results.unmet.speed', { days: days(one.has), most: days(one.most) }),
  );
}

/** The conditions of a task, in one line. */
export const conditionsText = (
  t: SimulationText,
  { number }: Pick<Numbers, 'number'>,
  {
    budget,
    days,
    place,
    currency,
  }: Pick<AgentResult['task'], 'budget' | 'days' | 'place' | 'currency'>,
): string =>
  [
    budget &&
      t('aiAgents.check.budget', { amount: number(budget), currency: currency ?? '' }).trim(),
    days && t('aiAgents.check.days', { days }),
    place,
  ]
    .filter(Boolean)
    .join(' · ');

/** Why a task has nothing to try. */
export const noResultText = (t: SimulationText, reason: string | null): string =>
  t(
    `aiAgents.results.reasons.${reason === 'no_offer' || reason === 'no_answer' ? reason : 'no_results'}` as const,
  );

/** What to do on the brand's side: the verb, the thing, and why. */
export function changeWords(
  t: SimulationText,
  result: AgentResult,
  change: ChangeKey,
): { verb: string; title: string; why: string } {
  const own = result.companies.find((c) => c.own);
  if (change === 'found') {
    const seen = own && result.outcome ? (result.outcome.steps['*'].reached[own.id]?.[0] ?? 0) : 0;
    return {
      verb: t('jobs.verbs.write'),
      title: t('aiAgents.results.changes.found', {
        query: result.queries[0] ?? result.task.text,
      }),
      why: t('aiAgents.results.way.lost.both.search', {
        count: (result.outcome?.tries ?? 0) - seen,
      }),
    };
  }
  return pageChangeWords(t, {
    change,
    kind: result.kind,
    book: result.task.goal === 'book',
    place: result.task.place,
    state: own?.state ?? null,
  });
}

/** The same for a change made on a page there is. */
function pageChangeWords(
  t: SimulationText,
  {
    change,
    kind,
    book,
    place,
    state,
  }: Pick<PageChange, 'change' | 'kind' | 'book' | 'place' | 'state'>,
) {
  const title = (key: string) =>
    t(`aiAgents.results.changes.${key}` as 'aiAgents.results.changes.price');
  if (change === 'open')
    return {
      verb: t('jobs.verbs.check'),
      title: title('open'),
      why: t(`aiAgents.results.state.${state ?? 'unread'}`),
    };
  const why = t(`aiAgents.results.why.${change === 'name' ? 'name' : 'missing'}`);
  const verb = t('jobs.verbs.add');
  if (change === 'fits') return { verb, title: title(`fits.${kind ?? 'choose'}`), why };
  if (change === 'speed' && book) return { verb, title: title('slot'), why };
  if (change === 'place')
    return { verb, title: t('aiAgents.results.changes.place', { place: place ?? '' }), why };
  return { verb, title: title(change), why };
}

/** A change several prompts of a page share, and in how many it helps. */
export function sharedChangeWords(
  t: SimulationText,
  one: Omit<PageChange, 'effect'>,
  total: number,
) {
  const helps = t('aiAgents.page.first.helps', { count: one.tasks, total });
  if (one.change === 'found')
    return {
      verb: t('jobs.verbs.write'),
      title: t('aiAgents.results.changes.found', { query: one.query ?? '' }),
      why: helps,
    };
  const words = pageChangeWords(t, one);
  return { ...words, why: [words.why, helps, ...elsewhereWords(t, one)].join(' ') };
}

const elsewhereWords = (t: SimulationText, { elsewhere }: Pick<PageChange, 'elsewhere'>) =>
  elsewhere ? [t('aiAgents.page.first.elsewhere')] : [];

/** What a page lacks, with no effect promised. */
export function sharedMissingWords(t: SimulationText, one: Omit<PageChange, 'effect'>) {
  const why = [t('aiAgents.results.suggestions.alone'), ...elsewhereWords(t, one)].join(' ');
  return { ...pageChangeWords(t, one), why };
}

/** A change as a suggestion: it says so where it only helps beside the others. */
export function suggestionWords(
  t: SimulationText,
  result: AgentResult,
  { change, more }: AgentChange,
) {
  const words = changeWords(t, result, change);
  return more > 0
    ? words
    : { ...words, why: `${words.why} ${t('aiAgents.results.suggestions.together')}` };
}

/** The page a change is made on; null where a new one is written. */
export const changePage = (result: AgentResult, change: ChangeKey): string | null =>
  change === 'found' ? null : (result.companies.find((c) => c.own)?.url ?? null);

/** A behaviour's name and what it does, as it was in the run. */
export function behaviourWords(
  t: SimulationText,
  { goal }: Pick<AgentResult['task'], 'goal'>,
  { id, name, priorities, decides, wish }: RunBehaviour,
): { name: string; hint: string } {
  if (name !== null) {
    return {
      name,
      hint: [
        priorities.map((p) => t(`aiAgents.behaviours.looks.${p as 'price'}`)).join(', '),
        t(`aiAgents.behaviours.decides.${decides}`),
        wish,
      ]
        .filter(Boolean)
        .join(' · '),
    };
  }
  const key = (
    goal === 'book' && (id === 'fastest' || id === 'returns') ? `${id}Book` : id
  ) as 'fastest';
  return {
    name: t(`aiAgents.behaviours.ready.${key}`),
    hint: t(`aiAgents.behaviours.ready.${key}Hint`),
  };
}
