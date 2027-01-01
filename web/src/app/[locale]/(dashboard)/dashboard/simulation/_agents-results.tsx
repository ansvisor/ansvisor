'use client';

import { useEffect, useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { getAgentResult } from '@/lib/actions/simulation-agents';
import { viewerTimeZone } from '@/lib/time-zone';
import { shortUrl } from '@/lib/simulation/results';
import {
  weakestFirst,
  type AgentResult,
  type AgentResults,
  type AgentTaskRow,
} from '@/lib/simulation/agent-results';
import { noResultText } from '@/lib/simulation/agent-words';
import {
  BehavioursCard,
  ChosenCard,
  FactsCard,
  LaterCard,
  NamesCard,
  NextCard,
  TasksCard,
  WayCard,
} from './_agents-result-cards';
import { AgentsDownload } from './_agents-download';
import { AgentMap } from './_agents-map';
import { AgentPageView } from './_agents-page';
import { AgentSuggestions, AgentWhatIfView } from './_agents-suggestions';
import { PageTabs } from './_page-tabs';
import { PromptPicker } from './_prompt-picker';
import { Untested } from './_result-parts';

const PARTS = ['summary', 'suggestions', 'whatIf'] as const;
type Part = 'page' | (typeof PARTS)[number];

/** One task's result, read again for another task. Undefined while it is read, null when it can't be. */
function useAgentResult(brandId: string, { id, found }: AgentTaskRow) {
  const [read, setRead] = useState<{ id: string; data: AgentResult | null } | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!found) return;
    let current = true;
    getAgentResult(brandId, id)
      .catch(() => null)
      .then((data) => {
        if (current) setRead({ id, data });
      });
    return () => {
      current = false;
    };
  }, [brandId, id, found, attempt]);
  return {
    result: read?.id === id ? read.data : undefined,
    retry: () => {
      setRead(null);
      setAttempt((n) => n + 1);
    },
  };
}

/** What the AI agents did with each task of one run. */
export function AgentResultsView({
  brandId,
  results: { runs, run, tasks, bases = {}, pages = [], made: before },
  first = null,
  map,
  onTab,
  onRun,
  onPeople,
}: {
  brandId: string;
  results: AgentResults;
  /** The task to open with, where one was asked for. */
  first?: string | null;
  /** The journey map instead of the results, for the same task. */
  map: boolean;
  onTab: (tab: 'results' | 'map') => void;
  /** Another finished run, or one task of it. */
  onRun: (id: string, task?: string) => void;
  /** To the customers' side. */
  onPeople: () => void;
}) {
  const t = useTranslations('simulation.aiAgents');
  const tAll = useTranslations('simulation');
  const format = useFormatter();
  const [part, setPart] = useState<Part>(
    // A run made for a page opens with the page.
    !first && pages[0] && pages[0].tasks * 2 > tasks.length ? 'page' : 'summary',
  );
  const [pageUrl, setPageUrl] = useState(pages[0]?.url);
  const [behaviour, setBehaviour] = useState('*');
  const [picked, setPicked] = useState<string | null>(first);
  const task = tasks.find((one) => one.id === picked) ?? weakestFirst(tasks)[0];
  /** The actions made of suggestions: those read with the results, and the ones made since. */
  const [since, setMade] = useState<Readonly<Record<string, string>>>({});
  const made = { ...before, ...since };
  const { result, retry } = useAgentResult(brandId, task);

  /** The page's results are of every run: no run and no task is picked there. */
  const onPage = !map && part === 'page';

  const runItems = runs.map((one) => ({
    value: one.id,
    label: `${format.dateTime(new Date(one.finished_at), {
      dateStyle: 'medium',
      timeStyle: 'short',
      // Two runs of one day are told apart by the clock on the person's wall.
      timeZone: viewerTimeZone(),
    })} · ${t('tasks.count', { count: one.tasks_total })}`,
  }));
  const keep = (key: string, actionId: string) => setMade((was) => ({ ...was, [key]: actionId }));
  const toTop = () => window.scrollTo?.({ top: 0 });
  const open = (id: string) => {
    setPicked(id);
    toTop();
  };
  const openPart = (id: Part) => {
    setPart(id);
    onTab('results');
    toTop();
  };
  const openWay = (id: string) => {
    setBehaviour(id);
    onTab('map');
    toTop();
  };

  return (
    <>
      {!map && (
        <PageTabs
          label={tAll('tabs.results')}
          pages={[
            ...(pages.length ? [{ id: 'page' as const, name: t('page.tab') }] : []),
            ...PARTS.map((id) => ({ id, name: tAll(`tabs.${id}`) })),
          ]}
          open={part}
          onOpen={setPart}
        />
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Untested />
        <AgentsDownload
          brandId={brandId}
          run={run}
          tasks={tasks}
          bases={bases}
          page={onPage ? pageUrl : undefined}
        />
      </div>
      {onPage && pages.length > 1 && (
        <label className="block max-w-sm space-y-1 text-[13px] text-muted-foreground">
          <span className="block">{t('page.which')}</span>
          <Select
            items={pages.map(({ url }) => ({ value: url, label: shortUrl(url) }))}
            value={pageUrl}
            onValueChange={(url) => url && setPageUrl(url)}
          >
            <SelectTrigger className="w-full pe-3 text-foreground" aria-label={t('page.which')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {pages.map(({ url }) => (
                <SelectItem key={url} value={url}>
                  <bdi dir="ltr">{shortUrl(url)}</bdi>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </label>
      )}
      {!onPage && runs.length > 1 && (
        <label className="block max-w-sm space-y-1 text-[13px] text-muted-foreground">
          <span className="block">{t('results.which')}</span>
          <Select items={runItems} value={run.id} onValueChange={(id) => id && onRun(id)}>
            <SelectTrigger className="w-full pe-3 text-foreground" aria-label={t('results.which')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {runItems.map((item) => (
                <SelectItem key={item.value} value={item.value}>
                  {item.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </label>
      )}
      {!onPage && tasks.length > 1 && (
        <PromptPicker
          prompts={tasks.map((one) => ({
            key: one.id,
            promptId: one.promptId,
            region: '',
            text: one.text,
            topic: {
              id: one.kind,
              name: t(one.kind === 'inform' ? 'tasks.question' : 'pick.task'),
            },
            regions: [],
            tags: [],
            platforms: { all: one.id },
          }))}
          id={task.id}
          onPick={setPicked}
          platforms={false}
          scope={false}
        />
      )}
      {onPage && pageUrl ? (
        <AgentPageView
          brandId={brandId}
          url={pageUrl}
          made={made}
          onMade={keep}
          onOpen={(id, runId) => {
            if (runId !== run.id) return onRun(runId, id);
            setPart('summary');
            open(id);
          }}
        />
      ) : !task.found ? (
        <div className="space-y-1 rounded-xl bg-card p-5 text-sm ring-1 ring-foreground/10">
          <p className="break-words text-muted-foreground">
            <bdi>{task.text}</bdi>
          </p>
          <p className="text-base font-medium">{t('results.noResult')}</p>
          <p>
            {noResultText(tAll, task.reason)} {t('results.notCounted')}
          </p>
        </div>
      ) : result === undefined ? (
        <Skeleton className="h-96 w-full rounded-xl" />
      ) : !result?.outcome ? (
        <div
          role="alert"
          className="space-y-3 rounded-xl bg-card p-5 text-sm ring-1 ring-foreground/10"
        >
          <p>{tAll('results.loadFailed')}</p>
          <Button variant="outline" onClick={retry}>
            {tAll('retry')}
          </Button>
        </div>
      ) : map ? (
        <AgentMap
          result={result}
          behaviour={behaviour}
          onBehaviour={setBehaviour}
          onSuggestions={() => openPart('suggestions')}
        />
      ) : part === 'suggestions' ? (
        <AgentSuggestions brandId={brandId} result={result} made={made} onMade={keep} />
      ) : part === 'whatIf' ? (
        <AgentWhatIfView key={result.id} brandId={brandId} result={result} />
      ) : (
        <>
          <ChosenCard result={result} />
          {result.kind === 'inform' && (
            <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
              <NamesCard result={result} />
              <LaterCard />
            </div>
          )}
          <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
            <WayCard result={result} />
            <BehavioursCard result={result} onWay={openWay} />
          </div>
          <FactsCard result={result} />
        </>
      )}
      {!map && part === 'summary' && (
        <>
          {tasks.length > 1 && (
            <TasksCard tasks={tasks} bases={bases} open={task.id} onOpen={open} />
          )}
          <NextCard
            kind={task.kind}
            onPeople={onPeople}
            onSuggestions={task.found ? () => openPart('suggestions') : null}
          />
        </>
      )}
    </>
  );
}
