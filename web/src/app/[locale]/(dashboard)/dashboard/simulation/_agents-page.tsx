'use client';

import { useEffect, useState } from 'react';
import { FileText } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { Button, buttonVariants } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useUserRole } from '@/hooks/use-user-role';
import { Link } from '@/i18n/navigation';
import { getAgentPage } from '@/lib/actions/simulation-agents';
import { getPageTraffic } from '@/lib/actions/simulation-page-traffic';
import { integrationPanelPath } from '@/lib/integration-links';
import {
  EFFECTS,
  actionKey,
  isLost,
  type AgentPageResult,
  type PageChange,
} from '@/lib/simulation/agent-results';
import { sharedChangeWords, sharedMissingWords } from '@/lib/simulation/agent-words';
import { gainOf, type PageTraffic } from '@/lib/simulation/page-gain';
import { shortUrl } from '@/lib/simulation/results';
import { TasksCard, useNumbers } from './_agents-result-cards';
import { Item, useAddAction } from './_agents-suggestions';
import { ResultCard, shortName } from './_result-parts';

/** Prompts listed until all of them are asked for. */
const LISTED = 8;
/** As many prompts as an action can be about, with its page. */
const MOST_PROMPTS = 15;

interface Read {
  url: string;
  page: AgentPageResult | null;
  /** Null without Analytics; undefined when it couldn't be read. */
  traffic: PageTraffic | null | undefined;
}

/** What the AI agents did with every prompt of one page, each by its latest result. */
export function AgentPageView({
  brandId,
  url,
  made,
  onMade,
  onOpen,
}: {
  brandId: string;
  url: string;
  /** The actions made of suggestions so far. */
  made: Readonly<Record<string, string>>;
  onMade: (key: string, actionId: string) => void;
  /** One prompt's own result, in the run it is of. */
  onOpen: (id: string, runId: string) => void;
}) {
  const t = useTranslations('simulation');
  const [read, setRead] = useState<Read | null>(null);
  const [attempt, setAttempt] = useState(0);
  const { add, sheet } = useAddAction(brandId, onMade);

  useEffect(() => {
    let current = true;
    // Both at once, so that nothing is pushed down once the second is there.
    Promise.all([
      getAgentPage(brandId, url).catch(() => null),
      getPageTraffic(brandId, url).catch(() => undefined),
    ]).then(([page, traffic]) => {
      if (current) setRead({ url, page, traffic });
    });
    return () => {
      current = false;
    };
  }, [brandId, url, attempt]);

  if (read?.url !== url) return <Skeleton className="h-96 w-full rounded-xl" />;
  const { page, traffic } = read;
  if (!page) {
    return (
      <div
        role="alert"
        className="space-y-3 rounded-xl bg-card p-5 text-sm ring-1 ring-foreground/10"
      >
        <p>{t('results.loadFailed')}</p>
        <Button
          variant="outline"
          onClick={() => {
            setRead(null);
            setAttempt((n) => n + 1);
          }}
        >
          {t('retry')}
        </Button>
      </div>
    );
  }
  const { tasks, buying, average, winner, changes, missing, bases = {} } = page;
  const withResult = tasks.filter((task) => task.found).length;
  const runOf = new Map(tasks.map((task) => [task.id, task.runId]));
  const lost = tasks.filter(isLost);
  const rest = tasks.filter((task) => !isLost(task));
  const choosing = new Set(tasks.filter((t) => t.kind === 'choose').map((t) => t.promptId));
  /** Suggestions there are, but none for a prompt that ends in a choice. */
  const learnOnly =
    changes.length > 0 && !changes.some((one) => one.promptIds.some((id) => choosing.has(id)));

  const item = (
    one: Omit<PageChange, 'effect'>,
    words: { verb: string; title: string; why: string },
    effect?: (typeof EFFECTS)[keyof typeof EFFECTS],
  ) => {
    const key = actionKey(`${page.url}:${one.change}:${one.kind}:${one.place}:${one.url}`);
    return (
      <Item
        key={key}
        {...words}
        page={one.url}
        effect={effect}
        actionId={made[key]}
        onAdd={add(key, {
          title: `${words.verb}: ${words.title}`,
          why: words.why,
          priority: effect ?? 'low',
          promptIds: one.promptIds.slice(0, MOST_PROMPTS),
          pages: [one.url ?? page.url],
        })}
      />
    );
  };

  return (
    <>
      <section className="space-y-3 rounded-xl bg-card px-4 py-5 text-sm ring-1 ring-foreground/10">
        <div className="flex items-start gap-3">
          <FileText aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          <div className="min-w-0">
            <p className="font-medium break-all">
              <bdi dir="ltr">{shortUrl(page.url)}</bdi>
            </p>
            <p className="text-[13px] text-muted-foreground">
              {t('aiAgents.page.based', { count: tasks.length })}
            </p>
          </div>
        </div>
        <div className="space-y-1">
          <p className="text-lg font-medium">
            {average === null
              ? t('aiAgents.page.noAverage')
              : t('aiAgents.page.average', { count: average })}
          </p>
          <p className="break-words text-muted-foreground">
            {[
              ...(winner
                ? [
                    t('aiAgents.page.winner', {
                      name: shortName(winner.name),
                      count: winner.tasks,
                      total: buying,
                    }),
                  ]
                : []),
              ...(average !== null && tasks.some((task) => task.kind === 'inform')
                ? [t('aiAgents.page.questions')]
                : []),
            ].join(' ')}
          </p>
        </div>
      </section>
      {average !== null && <GainCard rise={page.rise} learnOnly={learnOnly} traffic={traffic} />}
      {lost.length > 0 && (
        <TasksCard
          tasks={lost}
          bases={bases}
          onOpen={(id) => onOpen(id, runOf.get(id)!)}
          title={t('aiAgents.page.lose.title')}
          hint={t('aiAgents.page.lose.help')}
          most={LISTED}
        />
      )}
      {changes.length + missing.length > 0 && (
        <ResultCard
          image="agents-page-suggestions"
          title={t('aiAgents.page.first.title')}
          hint={t('aiAgents.page.first.help')}
        >
          <ul className="divide-y">
            {changes.map((one) =>
              item(one, sharedChangeWords(t, one, withResult), EFFECTS[one.effect]),
            )}
            {missing.map((one) => item(one, sharedMissingWords(t, one)))}
          </ul>
        </ResultCard>
      )}
      {rest.length > 0 && (
        <TasksCard
          tasks={rest}
          bases={bases}
          onOpen={(id) => onOpen(id, runOf.get(id)!)}
          title={t('aiAgents.page.rest.title')}
          hint={t('aiAgents.page.rest.help')}
          most={LISTED}
        />
      )}
      {sheet}
    </>
  );
}

/** What AI brings to the page today, and what more it could: never without the brand's own data. */
function GainCard({
  rise,
  learnOnly,
  traffic,
}: {
  rise: AgentPageResult['rise'];
  learnOnly: boolean;
  traffic: PageTraffic | null | undefined;
}) {
  const t = useTranslations('simulation.aiAgents.page.gain');
  const format = useFormatter();
  const numbers = useNumbers();
  const { canManage } = useUserRole();
  const risen = rise && rise.from > 0 && rise.to > rise.from ? rise : null;

  if (!traffic) {
    return (
      <ResultCard image="agents-page-gain" title={t('title')}>
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 rounded-lg bg-muted px-3 py-3">
          <div className="min-w-0 flex-[1_1_16rem]">
            {risen && <p className="font-medium">{t('rise', { ...risen })}</p>}
            <p className={risen ? 'text-[13px] text-muted-foreground' : undefined}>
              {t(traffic === null ? 'connectText' : 'failed')}
            </p>
          </div>
          {traffic === null && canManage && (
            <Link
              href={integrationPanelPath('google-analytics')}
              data-card-image="skip"
              className={buttonVariants({ size: 'sm' })}
            >
              {t('connect')}
            </Link>
          )}
        </div>
      </ResultCard>
    );
  }

  const { visits, sells, sales, revenue, keyEvents, currency } = traffic;
  const money = (amount: number) =>
    format.number(amount, {
      ...(currency && { style: 'currency', currency }),
      maximumFractionDigits: 0,
    });
  const gain = gainOf(rise, traffic);
  const counted = sells ? t('sales', { count: sales }) : t('keyEvents', { count: keyEvents });
  const said = (n: number) => ('of' in gain && gain.of === 'money' ? money(n) : numbers.number(n));
  return (
    <ResultCard image="agents-page-gain" title={t('title')} hint={t('help')}>
      <div className="@container space-y-3">
        <div className="grid grid-cols-1 gap-3 @lg:grid-cols-2">
          <div className="space-y-0.5 rounded-lg border px-3 py-2.5">
            <p className="text-[13px] text-muted-foreground">{t('today')}</p>
            <p className="text-lg font-medium tabular-nums">
              {sells && revenue > 0 ? money(revenue) : counted}
            </p>
            <p className="text-[13px] text-muted-foreground">
              {[t('visits', { count: visits }), ...(sells && revenue > 0 ? [counted] : [])].join(
                ' · ',
              )}
              {'. '}
              {t('real')}
            </p>
          </div>
          {'of' in gain && (
            <div className="space-y-0.5 rounded-lg border border-gold px-3 py-2.5">
              <p className="text-[13px] text-muted-foreground">
                {t(gain.of === 'keyEvents' ? 'moreKeyEvents' : 'moreSales')}
              </p>
              <p className="text-lg font-medium tabular-nums">
                <bdi dir={gain.of === 'money' ? 'auto' : 'ltr'}>
                  {gain.least < gain.most && gain.least >= 1
                    ? `+${said(gain.least)} – ${said(gain.most)}`
                    : `+${said(gain.most)}`}
                </bdi>
              </p>
              <p className="text-[13px] text-muted-foreground">{t('estimate')}</p>
            </div>
          )}
        </div>
        <p className="text-[13px] text-muted-foreground">
          {'of' in gain
            ? [
                t(gain.of === 'keyEvents' ? 'howKeyEvents' : 'howSales', { ...rise! }),
                ...(gain.few ? [t('few')] : []),
              ].join(' ')
            : [
                ...(risen ? [t('rise', { ...risen })] : []),
                t(`none.${gain.none === 'noRise' && learnOnly ? 'noRiseLearn' : gain.none}`),
              ].join(' ')}
        </p>
      </div>
    </ResultCard>
  );
}
