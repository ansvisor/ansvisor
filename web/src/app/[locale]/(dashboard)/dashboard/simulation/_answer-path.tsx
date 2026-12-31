'use client';

import dynamic from 'next/dynamic';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { ArrowLeft, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import type { DialogPreset } from '@/components/content/new-content-dialog';
import { usePlatformsOnce } from '@/components/prompts/platform-confirm';
import { useTopicFirstDialog } from '@/components/prompts/topic-first';
import { useWaitingForSpotToast } from '@/components/prompts/waiting-for-spot';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import { InfoTip } from '@/components/settings/info-tip';
import { Button } from '@/components/ui/button';
import { buttonVariants } from '@/components/ui/button-variants';
import { GOLD_SELECTED } from '@/components/ui/selected';
import { Skeleton } from '@/components/ui/skeleton';
import { platformLabel } from '@/config/platform-labels';
import { Link } from '@/i18n/navigation';
import { trackFanoutQuery } from '@/lib/actions/fanout';
import { getAnswerPath } from '@/lib/actions/simulation-path';
import { siteTypeOf } from '@/lib/content/page-types';
import {
  hasPath,
  missedOn,
  missingOn,
  PATH_MOVES,
  siteGaps,
  type AnswerPath,
  type PathMove,
  type PathQuestion,
  type PathSearch,
} from '@/lib/simulation/answer-path';
import { standingLevel, type Standing, type StandingLevel } from '@/lib/simulation/next-questions';
import {
  pathWorkbook,
  placeText,
  sourcesText,
  standingText,
} from '@/lib/simulation/answer-path-file';
import { promptsOf, shortUrl, triedIn, type ResultRow } from '@/lib/simulation/results';
import { orderPlatforms } from '@/lib/simulation/setup';
import { isNoTopics } from '@/lib/topics-required';
import { cn } from '@/lib/utils';
import { useBrandStore } from '@/stores/use-brand-store';
import { FileMenu, useSimulationFiles } from './_files';
import { PromptPicker } from './_prompt-picker';
import { ResultCard, usePercent } from './_result-parts';

// Loads only when a draft is started.
const NewContentDialog = dynamic(
  () => import('@/components/content/new-content-dialog').then((m) => m.NewContentDialog),
  { ssr: false },
);

const OUTREACH = '/dashboard/citations?list=outreach';

const TONES = {
  good: 'bg-green-100 text-green-900 dark:bg-green-950/60 dark:text-green-200',
  some: 'bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-200',
  bad: 'bg-red-100 text-red-900 dark:bg-red-950/60 dark:text-red-200',
  none: 'bg-muted text-muted-foreground',
};
function Chip({ tone, children }: { tone: keyof typeof TONES; children: ReactNode }) {
  return (
    <span className={cn('shrink-0 rounded-full px-2.5 py-0.5 text-[13px]', TONES[tone])}>
      {children}
    </span>
  );
}

export interface PathRead {
  /** Undefined while it is read, null when it can't be. */
  path: AnswerPath | null | undefined;
  retry: () => void;
  /** A question just tracked from here. */
  onTracked: (text: string, how: 'tracked' | 'waiting') => void;
}

/** One prompt's way into the answers, read once for its result and its own screen. */
export function useAnswerPath(brandId: string, rows: ResultRow[]): PathRead {
  const promptKey = rows.length && hasPath(rows) ? rows[0].promptKey : null;
  const [read, setRead] = useState<{ promptKey: string; path: AnswerPath | null } | null>(null);
  const [attempt, setAttempt] = useState(0);
  // As one text: the rows themselves are new at every draw.
  const asked = JSON.stringify({
    platforms: rows.map((r) => r.platform),
    gone: [
      ...new Set(
        rows.flatMap((r) => r.page.pages.flatMap((p) => (p.state === 'gone' ? [p.url] : []))),
      ),
    ],
  });
  useEffect(() => {
    if (!promptKey) return;
    let current = true;
    getAnswerPath(brandId, promptKey, JSON.parse(asked))
      .catch(() => null)
      .then((path) => {
        if (current) setRead({ promptKey, path });
      });
    return () => {
      current = false;
    };
  }, [brandId, promptKey, asked, attempt]);

  return {
    path: read?.promptKey === promptKey ? read?.path : undefined,
    retry: () => {
      setRead(null);
      setAttempt((n) => n + 1);
    },
    onTracked: (text, how) =>
      setRead((was) => {
        if (!was?.path) return was;
        const tracked: Standing = { answers: 0, present: 0, rival: null, fresh: how };
        const questions = was.path.questions.map((q) => (q.text === text ? { ...q, tracked } : q));
        return { ...was, path: { ...was.path, questions } };
      }),
  };
}

/** Where the answers leave the brand out, in one or two sentences. */
function useMissedText() {
  const t = useTranslations('simulation.answerPath');
  const format = useFormatter();
  return (rows: ResultRow[]) => {
    const missed = missedOn(rows);
    return (['absent', 'passing'] as const)
      .flatMap((key) =>
        missed[key].length
          ? t(`lead.${key}`, {
              count: missed[key].length,
              platforms: format.list(orderPlatforms(missed[key]).map(platformLabel)),
            })
          : [],
      )
      .join(' ');
  };
}

/** On one prompt's result: what is known of the way in, and the button to it. */
export function PathCard({
  rows,
  read: { path },
  onOpen,
}: {
  /** The prompt's, on every platform. */
  rows: ResultRow[];
  read: PathRead;
  onOpen: () => void;
}) {
  const t = useTranslations('simulation.answerPath');
  const missedText = useMissedText();
  if (!hasPath(rows)) return null;
  const tracked = path?.questions.flatMap((q) => (q.tracked?.answers ? [q.tracked] : []));
  const gaps = path && siteGaps(path.searches);
  const facts: [string, string][] = path
    ? [
        [
          t('card.questions'),
          tracked!.length
            ? t('card.questionsPresent', {
                count: path.questions.length,
                tracked: tracked!.length,
                present: tracked!.filter((s) => s.present > 0).length,
              })
            : t('card.questionsCount', { count: path.questions.length }),
        ],
        ...(gaps!.of
          ? [
              [
                t('card.searches'),
                t('card.searchesOf', { count: gaps!.missing, total: gaps!.of }),
              ] as [string, string],
            ]
          : []),
        ...(path.move ? [[t('card.move'), t(`moves.${path.move}.title`)] as [string, string]] : []),
      ]
    : [];
  return (
    <ResultCard image="simulation-answer-path" title={t('title')}>
      <div className="space-y-4">
        <p className="font-medium">{missedText(rows)}</p>
        {path === undefined && <Skeleton className="h-10 w-full" />}
        {facts.length > 0 && (
          <dl className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,13rem),1fr))] gap-4">
            {facts.map(([label, value]) => (
              <div key={label}>
                <dt className="text-[13px] text-muted-foreground">{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        )}
        <Button size="sm" data-card-image="skip" onClick={onOpen}>
          {t('open')}
        </Button>
      </div>
    </ResultCard>
  );
}

/** Prompts listed before "show all". */
const LISTED = 5;

/** On the results: the prompts at least one platform's answers leave the brand out of. */
export function UnnamedPrompts({
  rows,
  onOpen,
}: {
  /** One stage's. */
  rows: ResultRow[];
  onOpen: (promptKey: string) => void;
}) {
  const t = useTranslations('simulation.answerPath');
  const format = useFormatter();
  const [all, setAll] = useState(false);
  const prompts = promptsOf(rows).flatMap(({ key, text, byPlatform }) => {
    const of = [...byPlatform.values()];
    const { absent } = missedOn(of);
    return absent.length && hasPath(of) ? [{ key, text, absent }] : [];
  });
  if (!prompts.length) return null;
  prompts.sort((a, b) => b.absent.length - a.absent.length);
  return (
    <ResultCard image="simulation-unnamed" title={t('list.title')} hint={t('list.help')}>
      <ul className="divide-y">
        {prompts.slice(0, all ? undefined : LISTED).map(({ key, text, absent }) => (
          <li
            key={key}
            className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3 first:pt-0 last:pb-0"
          >
            <div className="min-w-0 flex-[1_1_14rem]">
              <p className="font-medium break-words">
                <bdi>{text}</bdi>
              </p>
              <p className="text-[13px] text-muted-foreground">
                {format.list(orderPlatforms(absent).map(platformLabel))}
              </p>
            </div>
            <Button
              variant="outline"
              size="sm"
              data-card-image="skip"
              aria-label={t('openOne', { prompt: text })}
              onClick={() => onOpen(key)}
            >
              {t('open')}
            </Button>
          </li>
        ))}
      </ul>
      {!all && prompts.length > LISTED && (
        <Button
          variant="outline"
          size="sm"
          className="mt-4"
          data-card-image="skip"
          onClick={() => setAll(true)}
        >
          {t('list.all', { count: prompts.length })}
        </Button>
      )}
    </ResultCard>
  );
}

/** What to do about a prompt whose answers don't name the brand. */
export function AnswerPathView({
  brandId,
  rows,
  all,
  read,
  onPick,
  onBack,
}: {
  brandId: string;
  /** The prompt's, on every platform. */
  rows: ResultRow[];
  /** The run's, to switch between. */
  all: ResultRow[];
  read: PathRead;
  /** Another prompt, by one of its results. */
  onPick: (id: string) => void;
  onBack: () => void;
}) {
  const t = useTranslations('simulation.answerPath');
  const tPage = useTranslations('simulation');
  const missedText = useMissedText();
  const prompts = useMemo(() => triedIn(all), [all]);
  const { path } = read;
  const missed = hasPath(rows);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Button variant="outline" size="sm" onClick={onBack}>
          <ArrowLeft className="rtl:rotate-180" aria-hidden />
          {tPage('steps.back')}
        </Button>
        <h2 className="text-base font-medium">{t('title')}</h2>
      </div>
      <PromptPicker prompts={prompts} id={rows[0].id} onPick={onPick} platforms={false} />
      <div className="space-y-1 rounded-xl bg-card p-4 text-sm ring-1 ring-foreground/10">
        <p className="text-base font-medium">{missed ? missedText(rows) : t('nothing')}</p>
        <p className="text-muted-foreground">{t(missed ? 'lead.next' : 'nothingNext')}</p>
      </div>
      {missed && path === undefined && <Skeleton className="h-96 w-full rounded-xl" />}
      {missed && path === null && (
        <div
          role="alert"
          className="space-y-3 rounded-xl bg-card p-5 text-sm ring-1 ring-foreground/10"
        >
          <p>{tPage('results.loadFailed')}</p>
          <Button variant="outline" onClick={read.retry}>
            {tPage('retry')}
          </Button>
        </div>
      )}
      {missed && path && (
        <>
          <div className="@container">
            <div className="grid items-start gap-4 @4xl:grid-cols-2">
              <Questions brandId={brandId} path={path} onTracked={read.onTracked} />
              <Searches path={path} />
            </div>
          </div>
          <Move key={path.prompt.id} brandId={brandId} path={path} />
          <ResultCard image="simulation-path-after" title={t('after.title')}>
            <ol className="list-decimal space-y-2 ps-5">
              <li>{t('after.measured')}</li>
              <li>{t('after.again')}</li>
            </ol>
            <p className="mt-3 text-muted-foreground">{t('after.note')}</p>
          </ResultCard>
        </>
      )}
    </div>
  );
}

const ROW = 'flex flex-wrap items-start justify-between gap-x-4 gap-y-2 py-3 first:pt-0 last:pb-0';

/** A line of a list: what it is, a detail under it and how it stands at the end. */
function Row({
  title,
  detail,
  children,
}: {
  title: string;
  detail: ReactNode;
  children?: ReactNode;
}) {
  return (
    <li className={ROW}>
      <div className="min-w-0 flex-[1_1_14rem]">
        <p className="font-medium break-words">
          <bdi>{title}</bdi>
        </p>
        <p className="text-[13px] break-words text-muted-foreground">{detail}</p>
      </div>
      {children}
    </li>
  );
}

const LEVEL_TONES: Record<StandingLevel, keyof typeof TONES> = {
  strong: 'good',
  few: 'some',
  absent: 'bad',
  unknown: 'none',
};

function Questions({
  brandId,
  path,
  onTracked,
}: {
  brandId: string;
  path: AnswerPath;
  onTracked: PathRead['onTracked'];
}) {
  const t = useTranslations('simulation.answerPath');
  const tActions = useTranslations('readOnly.actions');
  const { guard } = useUpgradeGate();
  const once = usePlatformsOnce(brandId);
  const topicFirst = useTopicFirstDialog();
  const showWaiting = useWaitingForSpotToast();
  const [adding, setAdding] = useState<string | null>(null);

  const track = async ({ text, sources }: PathQuestion) => {
    const engines = await once.pick(1);
    if (!engines) return;
    setAdding(text);
    try {
      const added = await trackFanoutQuery(brandId, text, engines, {
        source: sources[0] === 'google' ? 'paa' : 'chatgpt',
        topic: path.topic?.name,
      });
      if ('error' in added) {
        if (isNoTopics(added)) topicFirst.show();
        else toast.error(t('questions.failed'));
        return;
      }
      showWaiting('fanout', 0, added.waiting ? 1 : 0);
      onTracked(text, added.waiting ? 'waiting' : 'tracked');
    } catch (err) {
      console.error('Tracking a next question failed:', err);
      toast.error(t('questions.failed'));
    } finally {
      setAdding(null);
    }
  };
  const onTrack = guard((question: PathQuestion) => void track(question), {
    action: tActions('trackPrompts'),
  });

  const stands = ({ tracked }: PathQuestion) => {
    if (!tracked) return t('questions.untracked');
    if (tracked.fresh === 'tracked') return t('questions.first');
    if (tracked.fresh === 'waiting') return t('questions.waiting');
    if (!tracked.answers) return t('questions.noAnswers');
    return [
      t('questions.answers', { count: tracked.answers }),
      ...(tracked.rival ? [t('rival', { name: tracked.rival })] : []),
    ].join(' · ');
  };
  return (
    <ResultCard
      image="simulation-path-questions"
      title={t('questions.title')}
      hint={t('questions.help')}
    >
      {path.questions.length ? (
        <ul className="divide-y">
          {path.questions.map((question) => (
            <Row
              key={question.text}
              title={question.text}
              detail={`${sourcesText(question.sources)} · ${stands(question)}`}
            >
              {question.tracked ? (
                <Chip tone={LEVEL_TONES[standingLevel(question.tracked)]}>
                  {standingText(t, question.tracked)}
                </Chip>
              ) : (
                <Button
                  variant="outline"
                  size="sm"
                  data-card-image="skip"
                  disabled={adding !== null}
                  aria-label={t('questions.trackOne', { question: question.text })}
                  onClick={() => onTrack(question)}
                >
                  {adding === question.text && <Loader2 className="animate-spin" aria-hidden />}
                  {t('questions.track')}
                </Button>
              )}
            </Row>
          ))}
        </ul>
      ) : (
        <p className="text-muted-foreground">{t('questions.none')}</p>
      )}
      {topicFirst.dialog}
    </ResultCard>
  );
}

const PLACE_TONES: Record<PathSearch['place'], keyof typeof TONES> = {
  here: 'good',
  elsewhere: 'some',
  absent: 'bad',
  unchecked: 'none',
};

function Searches({ path }: { path: AnswerPath }) {
  const t = useTranslations('simulation.answerPath');
  return (
    <ResultCard
      image="simulation-path-searches"
      title={t('searches.title')}
      hint={[
        t('searches.help'),
        ...(path.checked ? [t('searches.checked', { count: path.checked })] : []),
      ].join(' ')}
    >
      {path.searches.length ? (
        <>
          <ul className="divide-y">
            {path.searches.map((search) => (
              <Row
                key={search.query}
                title={search.query}
                detail={
                  <>
                    {t('searches.count', { count: search.answers })}
                    {search.url && (
                      <>
                        {' · '}
                        <bdi dir="ltr" className="break-all">
                          {shortUrl(search.url)}
                        </bdi>
                      </>
                    )}
                  </>
                }
              >
                <Chip tone={PLACE_TONES[search.place]}>{placeText(t, search.place)}</Chip>
              </Row>
            ))}
          </ul>
          {!path.checked && (
            <p className="mt-3 text-[13px] text-muted-foreground">{t('searches.unchecked')}</p>
          )}
        </>
      ) : (
        <p className="text-muted-foreground">{t('searches.none')}</p>
      )}
    </ResultCard>
  );
}

function Move({ brandId, path }: { brandId: string; path: AnswerPath }) {
  const t = useTranslations('simulation.answerPath');
  const tKind = useTranslations('citations.categories');
  const tActions = useTranslations('readOnly.actions');
  const percent = usePercent();
  const { guard } = useUpgradeGate();
  const files = useSimulationFiles(brandId);
  const brand = useBrandStore((s) => s.brands.find((b) => b.id === brandId));
  const [move, setMove] = useState<PathMove>(path.move ?? 'page');
  const [draft, setDraft] = useState<DialogPreset | null>(null);
  const start = guard((preset: DialogPreset) => setDraft(preset), {
    action: tActions('createContent'),
  });

  const { page, topic, prompt } = path;
  const reason: Record<PathMove, () => string> = {
    page: () =>
      t(page?.cited ? 'reason.pageCited' : 'reason.pageFits', { count: missingOn(path).length }),
    article: () => t('reason.article', { count: path.known }),
    sources: () => t('reason.sources', { share: percent(path.sourceShare ?? 0) }),
  };
  const saveExcel = async () => {
    const { sheets, rows } = pathWorkbook(path, t, (kind) => tKind(kind), {
      rightToLeft: files.rightToLeft,
    });
    await files.saveExcel('answer-path', sheets, rows);
  };
  return (
    <ResultCard image="simulation-path-move" title={t('move.title')}>
      <div className="@container space-y-4">
        <div className="grid gap-2 @xl:grid-cols-3" role="group" aria-label={t('move.title')}>
          {PATH_MOVES.map((id) => (
            <button
              key={id}
              type="button"
              aria-pressed={id === move}
              onClick={() => setMove(id)}
              className={cn(
                'min-w-0 cursor-pointer rounded-xl border px-3 py-2.5 text-start transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                id === move ? cn('border-transparent', GOLD_SELECTED) : 'hover:bg-muted',
              )}
            >
              <span className="block font-medium break-words">{t(`moves.${id}.title`)}</span>
              <span className="block text-[13px] break-words opacity-75">
                {id === path.move ? t('move.suggested') : t(`moves.${id}.hint`)}
              </span>
            </button>
          ))}
        </div>
        {(move === path.move || !path.move) && (
          <p className="rounded-lg bg-muted px-3 py-2">
            {path.move ? reason[path.move]() : t('move.unknown')}
          </p>
        )}
        {move === 'page' &&
          (page ? (
            <>
              <div>
                <p>{t('page.add')}</p>
                <p className="font-medium break-all">
                  <a
                    href={page.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    dir="ltr"
                    className="underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  >
                    {shortUrl(page.url)}
                  </a>
                </p>
                {!page.checked && <p className="text-muted-foreground">{t('page.unchecked')}</p>}
              </div>
              <Contents path={path} searches={missingOn(path)} />
              <End note={t('draft.note')}>
                <Button
                  data-card-image="skip"
                  onClick={() =>
                    start({
                      kind: 'prompt',
                      id: prompt.id,
                      text: prompt.text,
                      method: 'optimize',
                      page: { url: page.url, title: page.title, cited: page.cited },
                    })
                  }
                >
                  {t('draft.page')}
                </Button>
              </End>
            </>
          ) : (
            <p className="text-muted-foreground">{t('page.none')}</p>
          ))}
        {move === 'article' && (
          <>
            <div>
              <p className="font-medium break-words">
                <bdi>{topic?.name ?? prompt.text}</bdi>
              </p>
              <p className="text-muted-foreground">
                {topic && topic.prompts > 1
                  ? t('article.topic', { count: topic.prompts })
                  : t('article.one')}
              </p>
            </div>
            <Contents path={path} searches={path.searches} />
            {path.links.length > 0 && (
              <div className="space-y-1.5">
                <h3 className="font-medium">{t('article.links')}</h3>
                <dl className="divide-y">
                  {path.links.map((link) => (
                    <div
                      key={link.reader}
                      className="grid gap-x-4 gap-y-0.5 py-2 @xl:grid-cols-[14rem_minmax(0,1fr)]"
                    >
                      <dt className="text-muted-foreground">
                        {t(`article.reader.${link.reader}`)}
                      </dt>
                      <dd className="min-w-0">
                        <p className="break-words">
                          <bdi>{link.title}</bdi>
                        </p>
                        <p className="text-[13px] break-all text-muted-foreground">
                          <bdi dir="ltr">{shortUrl(link.url)}</bdi>
                        </p>
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>
            )}
            <End note={t('draft.note')}>
              <Button
                data-card-image="skip"
                onClick={() =>
                  start(
                    topic
                      ? { kind: 'topic', id: topic.id, text: topic.name }
                      : { kind: 'prompt', id: prompt.id, text: prompt.text, method: 'create' },
                  )
                }
              >
                {t('draft.article')}
              </Button>
            </End>
          </>
        )}
        {move === 'sources' && <Sources path={path} />}
        <div data-card-image="skip">
          <FileMenu
            label={t('file.button')}
            choices={[
              {
                kind: 'xlsx',
                title: t('file.table'),
                hint: t('file.tableHint'),
                make: saveExcel,
              },
            ]}
          />
        </div>
      </div>
      {draft && (
        <NewContentDialog
          open
          onOpenChange={(open) => !open && setDraft(null)}
          brandId={brandId}
          siteType={siteTypeOf(brand ?? {})}
          preset={draft}
        />
      )}
    </ResultCard>
  );
}

/** What the text should cover: AI's searches as its sections, people's questions as its FAQ. */
function Contents({ path, searches }: { path: AnswerPath; searches: PathSearch[] }) {
  const t = useTranslations('simulation.answerPath');
  const lists = [
    { id: 'sections', texts: searches.map((s) => s.query) },
    { id: 'faq', texts: path.questions.map((q) => q.text) },
  ] as const;
  if (lists.every((l) => !l.texts.length)) {
    return <p className="text-muted-foreground">{t('contents.none')}</p>;
  }
  return (
    <div className="grid gap-4 @xl:grid-cols-2">
      {lists.map(
        ({ id, texts }) =>
          texts.length > 0 && (
            <div key={id} className="space-y-1.5">
              <h3 className="flex items-center gap-1.5 font-medium">
                {t(`contents.${id}`)}
                <InfoTip label={t(`contents.${id}`)} text={t(`contents.${id}Help`)} />
              </h3>
              <ul className="list-disc space-y-1 ps-5">
                {texts.map((text) => (
                  <li key={text} className="break-words">
                    <bdi>{text}</bdi>
                  </li>
                ))}
              </ul>
            </div>
          ),
      )}
    </div>
  );
}

function End({ note, children }: { note: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-lg bg-muted px-3 py-2">
      <p className="min-w-0 flex-[1_1_14rem] text-muted-foreground">{note}</p>
      {children}
    </div>
  );
}

function Sources({ path: { sources } }: { path: AnswerPath }) {
  const t = useTranslations('simulation.answerPath');
  const tKind = useTranslations('citations.categories');
  if (!sources.length) return <p className="text-muted-foreground">{t('sources.none')}</p>;
  return (
    <>
      <div className="space-y-2">
        <p>{t('sources.lead')}</p>
        <ul className="divide-y">
          {sources.map(({ site, kind, answers, named, rival }) => (
            <Row
              key={site}
              title={site}
              detail={[
                tKind(kind),
                t('sources.count', { count: answers }),
                ...(rival ? [t('rival', { name: rival })] : []),
              ].join(' · ')}
            >
              <Chip tone={named ? 'some' : 'bad'}>
                {named
                  ? t('sources.named', { count: named, total: answers })
                  : t('sources.unnamed')}
              </Chip>
            </Row>
          ))}
        </ul>
      </div>
      <div className="space-y-1.5">
        <h3 className="font-medium">{t('sources.what')}</h3>
        <ul className="list-disc space-y-1 ps-5">
          <li>{t('sources.blogs')}</li>
          <li>{t('sources.forums')}</li>
        </ul>
      </div>
      <End note={t('sources.note')}>
        <Link href={OUTREACH} data-card-image="skip" className={buttonVariants()}>
          {t('sources.open')}
        </Link>
      </End>
    </>
  );
}
