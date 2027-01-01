'use client';

import { useEffect, useState, type DragEvent } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { Bell } from 'lucide-react';
import Link from 'next/link';
import { CardImage } from '@/components/card-image';
import { Button, buttonVariants } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import type { CreatorResult, CreatorRow } from '@/lib/actions/creators';
import {
  CREATOR_STAGES,
  RESULT_DAYS,
  RESULT_MIN_ANSWERS,
  stagesOf,
  type CreatorStage,
} from '@/lib/creators/group';
import { getCreatorResults } from '@/lib/visibility-reads';
import { cn } from '@/lib/utils';
import { CreatorFace, CreatorTag, CreatorTrend, type CreatorActions } from './parts';

function Empty({ children }: { children: React.ReactNode }) {
  return (
    <p className="rounded-xl border bg-card p-8 text-center text-sm text-muted-foreground">
      {children}
    </p>
  );
}

/** Whether the followed's new pieces come in the person's Monday summary, and the way to change it. */
export function CreatorsMonday({ on, onTurnOn }: { on: boolean; onTurnOn: () => Promise<void> }) {
  const t = useTranslations('creators.monday');
  const [busy, setBusy] = useState(false);
  return (
    <div
      data-slot="creators-monday"
      className="flex flex-wrap items-center gap-3 rounded-xl border bg-card p-4"
    >
      <Bell className="size-4 shrink-0 text-gold" aria-hidden />
      <p className="min-w-48 flex-1 text-sm">{on ? t('on') : t('off')}</p>
      {on ? (
        <Link
          href="/dashboard/settings?tab=notifications"
          className={buttonVariants({ size: 'sm', variant: 'outline' })}
        >
          {t('settings')}
        </Link>
      ) : (
        <Button
          size="sm"
          variant="outline"
          disabled={busy}
          data-creators-monday-on
          onClick={() => {
            setBusy(true);
            void onTurnOn().finally(() => setBusy(false));
          }}
        >
          {t('turnOn')}
        </Button>
      )}
    </div>
  );
}

/** Influencers › Following: who the team follows, with what changed this week. */
export function CreatorsFollowing({
  creators,
  onOpen,
}: {
  creators: CreatorRow[];
  onOpen: (creator: CreatorRow) => void;
}) {
  const t = useTranslations('creators');
  if (creators.length === 0) return <Empty>{t('none.following')}</Empty>;
  return (
    <ul className="space-y-2">
      {creators.map((creator) => (
        <li
          key={creator.key}
          data-creator={creator.key}
          className="flex flex-wrap items-center gap-3 rounded-xl border bg-card p-4"
        >
          <CreatorFace label={creator.label} />
          <div className="min-w-48 flex-1">
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 font-medium break-words">
              {creator.label}
              <CreatorTag>{t(`stages.${creator.follow!.stage}`)}</CreatorTag>
            </p>
            <p className="text-sm text-muted-foreground">
              {creator.week + creator.weekBefore > 0
                ? t('news.week', { count: creator.week, before: creator.weekBefore })
                : t('news.quiet')}
            </p>
          </div>
          <CreatorTrend trend={creator.trend} />
          <Button
            size="sm"
            variant="outline"
            aria-label={t('openName', { name: creator.label })}
            onClick={() => onOpen(creator)}
          >
            {t('open')}
          </Button>
        </li>
      ))}
    </ul>
  );
}

/** What a dragged card carries: its creator's key. */
const DRAG_TYPE = 'application/x-creator';

/**
 * Influencers › Contact: the followed, by how far the contact is. A card moves
 * on with its one next step, or to any column of its kind by dragging it.
 */
export function CreatorsBoard({
  creators,
  actions,
  onOpen,
}: {
  creators: CreatorRow[];
  actions: CreatorActions | null;
  onOpen: (creator: CreatorRow) => void;
}) {
  const t = useTranslations('creators');
  const [dragged, setDragged] = useState<CreatorRow | null>(null);
  // The column the dragged card is over, outlined while it is.
  const [dropOn, setDropOn] = useState<CreatorStage | null>(null);
  if (creators.length === 0) return <Empty>{t('none.following')}</Empty>;
  const endDrag = () => {
    setDragged(null);
    setDropOn(null);
  };
  const moveTo = (creator: CreatorRow, stage: CreatorStage) => {
    const { stage: from, liveOn } = creator.follow!;
    if (from === stage) return;
    // Back to Live after a slip: the publish day set before stays.
    actions?.change(creator, { stage, ...(stage === 'live' && liveOn && { liveOn }) });
  };
  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(11rem,1fr))] gap-3">
      {CREATOR_STAGES.map((stage) => {
        const here = creators.filter((c) => c.follow!.stage === stage);
        // A community has fewer stages: it can't be dropped on the others.
        const takes = dragged !== null && stagesOf(dragged.kind).includes(stage);
        return (
          <section
            key={stage}
            data-creator-column={stage}
            className={cn(
              'rounded-xl border bg-muted/30 p-3 transition-opacity',
              dragged && !takes && 'opacity-50',
              dropOn === stage && 'ring-2 ring-primary/40',
            )}
            onDragOver={(event: DragEvent) => {
              if (!takes) return;
              event.preventDefault();
              event.dataTransfer.dropEffect = 'move';
              if (dropOn !== stage) setDropOn(stage);
            }}
            onDragLeave={(event: DragEvent) => {
              if (!event.currentTarget.contains(event.relatedTarget as Node | null))
                setDropOn(null);
            }}
            onDrop={(event: DragEvent) => {
              if (!takes) return;
              event.preventDefault();
              moveTo(dragged, stage);
              endDrag();
            }}
          >
            <h2 className="flex justify-between text-sm font-semibold">
              {t(`stages.${stage}`)}
              <span className="text-muted-foreground tabular-nums">{here.length}</span>
            </h2>
            <div className="mt-3 space-y-2">
              {here.map((creator) => {
                const stages = stagesOf(creator.kind);
                const next = stages[stages.indexOf(stage) + 1] as
                  | Exclude<CreatorStage, 'following'>
                  | undefined;
                return (
                  <div
                    key={creator.key}
                    data-creator-card={creator.key}
                    draggable={actions !== null}
                    onDragStart={(event) => {
                      event.dataTransfer.setData(DRAG_TYPE, creator.key);
                      event.dataTransfer.effectAllowed = 'move';
                      setDragged(creator);
                    }}
                    onDragEnd={endDrag}
                    className={cn(
                      'space-y-2 rounded-lg border bg-card p-3 text-sm',
                      actions && 'cursor-grab active:cursor-grabbing',
                    )}
                  >
                    <button
                      type="button"
                      className="block text-start font-medium break-words hover:underline"
                      onClick={() => onOpen(creator)}
                    >
                      {creator.label}
                    </button>
                    <p className="text-xs break-words text-muted-foreground">
                      {creator.follow!.note ||
                        t('board.answers', {
                          channel: creator.channelName,
                          count: creator.answers,
                        })}
                    </p>
                    {actions && next && (
                      <Button
                        size="sm"
                        variant="outline"
                        data-creator-next={next}
                        className="h-auto min-h-8 whitespace-normal"
                        onClick={() => moveTo(creator, next)}
                      >
                        {t(`next.${next}`)}
                      </Button>
                    )}
                  </div>
                );
              })}
              {here.length === 0 && (
                <p className="py-3 text-center text-xs text-muted-foreground">{t('board.empty')}</p>
              )}
            </div>
          </section>
        );
      })}
    </div>
  );
}

const share = (side: { answers: number; named: number }) =>
  side.answers > 0 ? Math.round((side.named / side.answers) * 100) : 0;

/** Influencers › Results: the answers citing a published creator, before and after the day it went out. */
export function CreatorsResults({
  brandId,
  creators,
  onOpen,
}: {
  brandId: string;
  creators: CreatorRow[];
  onOpen: (creator: CreatorRow) => void;
}) {
  const t = useTranslations('creators');
  // A changed publish day compares other days.
  const live = creators.filter((c) => c.follow!.stage === 'live');
  const readKey = [brandId, ...live.map((c) => `${c.key}@${c.follow!.liveOn}`)].join('|');
  const [read, setRead] = useState<{ key: string; data: CreatorResult[] | null } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const any = live.length > 0;

  useEffect(() => {
    if (!any) return;
    let cancelled = false;
    getCreatorResults(brandId).then(
      (data) => !cancelled && setRead({ key: readKey, data }),
      (err) => {
        console.error('Failed to load influencer results:', err);
        if (!cancelled) setRead({ key: readKey, data: null });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [any, brandId, readKey, attempt]);

  if (!any) return <Empty>{t('none.results')}</Empty>;
  const current = read?.key === readKey ? read : null;
  if (!current) return <Skeleton className="h-56 w-full rounded-xl" />;
  if (!current.data) {
    return (
      <div role="alert" className="flex flex-wrap items-center gap-3 text-sm">
        {t('loadFailed')}
        <Button
          size="sm"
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
  return (
    <div className="space-y-3">
      {current.data.map((result) => (
        <ResultCard
          key={result.key}
          result={result}
          onOpen={() => {
            const creator = live.find((c) => c.key === result.key);
            if (creator) onOpen(creator);
          }}
        />
      ))}
    </div>
  );
}

function ResultCard({ result, onOpen }: { result: CreatorResult; onOpen: () => void }) {
  const t = useTranslations('creators.results');
  const tPage = useTranslations('creators');
  const format = useFormatter();
  if (!result.liveOn) {
    return (
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4 text-sm">
        {t('noDay', { name: result.label })}
        <Button size="sm" variant="outline" onClick={onOpen}>
          {tPage('open')}
        </Button>
      </section>
    );
  }
  const { before, after } = result;
  const enough = before.answers >= RESULT_MIN_ANSWERS && after.answers >= RESULT_MIN_ANSWERS;
  return (
    <section
      data-card="box"
      data-creator-result={result.key}
      className="rounded-xl border bg-card p-4"
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-xs text-muted-foreground">
            {t('published', {
              name: result.label,
              date: format.dateTime(new Date(`${result.liveOn}T12:00:00`), {
                day: 'numeric',
                month: 'long',
              }),
            })}
          </p>
          <h2 className="mt-1 text-lg font-semibold">
            {enough ? t('up', { before: share(before), after: share(after) }) : t('early')}
          </h2>
        </div>
        <CardImage card="influencer-result" title={result.label} range="" />
      </div>
      <div className="mt-4 space-y-3 text-sm">
        {(
          [
            [t('before'), before, 'bg-muted-foreground/50'],
            [t('after', { days: Math.min(result.days, RESULT_DAYS) }), after, 'bg-emerald-600'],
          ] as const
        ).map(([label, side, color]) => (
          <div key={label}>
            <div className="flex flex-wrap justify-between gap-x-3">
              <span>{label}</span>
              <span className="text-muted-foreground tabular-nums">
                {t('count', { percent: share(side), named: side.named, answers: side.answers })}
              </span>
            </div>
            <div className="mt-1 h-2 overflow-hidden rounded-full bg-muted">
              <div
                className={cn('h-full rounded-full', color)}
                style={{ width: `${share(side)}%` }}
              />
            </div>
          </div>
        ))}
      </div>
      <p className="mt-4 text-sm text-muted-foreground">{t('note')}</p>
    </section>
  );
}
