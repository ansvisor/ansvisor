'use client';

import type { ReactNode } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { ChevronLeft, ChevronRight, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { platformLabel } from '@/config/platform-labels';
import { sourcesText } from '@/lib/simulation/answer-path-file';
import {
  isKnown,
  stateOf,
  STEPS,
  type JourneyQuestion,
  type QuestionState,
} from '@/lib/simulation/journey';
import { stateText } from '@/lib/simulation/journey-file';
import { orderPlatforms } from '@/lib/simulation/setup';
import { STATE_TONES } from './_answer-path';
import { Chip } from './_result-parts';

/** Why there is nothing to say of a question's answers. */
const NOTHING: Partial<Record<QuestionState, 'untracked' | 'first' | 'waiting' | 'noAnswers'>> = {
  untracked: 'untracked',
  tracked: 'first',
  waiting: 'waiting',
  unknown: 'noAnswers',
  paused: 'noAnswers',
};

/** One question of the map in detail, beside it. Escape closes it, and the focus goes back. */
export function JourneyPanel({
  questions,
  at,
  onAt,
  onPlan,
  onTrack,
  onSimulate,
  adding,
}: {
  questions: JourneyQuestion[];
  /** The question's place; null while it is closed. */
  at: number | null;
  onAt: (at: number | null) => void;
  onPlan: (question: JourneyQuestion) => void;
  /** Null where it can't be. */
  onTrack: (question: JourneyQuestion) => (() => void) | null;
  onSimulate: (question: JourneyQuestion) => (() => void) | null;
  adding: boolean;
}) {
  const t = useTranslations('simulation.journey');
  const question = at === null ? null : questions[at];
  return (
    <Sheet open={Boolean(question)} onOpenChange={(open) => !open && onAt(null)}>
      {question && (
        <SheetContent className="overflow-y-auto p-5 data-[side=right]:w-full data-[side=right]:sm:max-w-md">
          <Content
            question={question}
            track={onTrack(question)}
            simulate={onSimulate(question)}
            adding={adding}
            onPlan={() => onPlan(question)}
          />
          <div className="mt-auto flex justify-end gap-2 border-t pt-4">
            <Button
              variant="outline"
              size="icon-sm"
              disabled={at === 0}
              aria-label={t('panel.previous')}
              onClick={() => onAt(at! - 1)}
            >
              <ChevronLeft className="rtl:rotate-180" aria-hidden />
            </Button>
            <Button
              variant="outline"
              size="icon-sm"
              disabled={at === questions.length - 1}
              aria-label={t('panel.next')}
              onClick={() => onAt(at! + 1)}
            >
              <ChevronRight className="rtl:rotate-180" aria-hidden />
            </Button>
          </div>
        </SheetContent>
      )}
    </Sheet>
  );
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <h3 className="font-medium">{title}</h3>
      {children}
    </section>
  );
}

function Content({
  question,
  track,
  simulate,
  adding,
  onPlan,
}: {
  question: JourneyQuestion;
  track: (() => void) | null;
  simulate: (() => void) | null;
  adding: boolean;
  onPlan: () => void;
}) {
  const t = useTranslations('simulation.journey');
  const tPath = useTranslations('simulation.answerPath');
  const format = useFormatter();
  const { step, sources, standing, platforms, rivalAnswers, site, result } = question;
  const state = stateOf(question);
  const nothing = NOTHING[state];
  return (
    <>
      <div className="space-y-2 pe-8">
        <p className="text-[13px] text-muted-foreground">
          {format.number(STEPS.indexOf(step) + 1)}. {t(`steps.${step}`)}
        </p>
        <SheetTitle className="break-words">
          <bdi>{question.text}</bdi>
        </SheetTitle>
        <div className="flex flex-wrap items-center gap-2">
          <Chip tone={STATE_TONES[state]}>{stateText(t, question)}</Chip>
          <span className="text-[13px] text-muted-foreground">
            {t('panel.source', { source: sourcesText(sources) })}
          </span>
        </div>
      </div>
      {nothing && (
        <div className="space-y-3">
          <p>{tPath(`questions.${nothing}`)}</p>
          {track && (
            <Button disabled={adding} onClick={track}>
              {adding && <Loader2 className="animate-spin" aria-hidden />}
              {tPath('questions.track')}
            </Button>
          )}
        </div>
      )}
      {isKnown(question) && (
        <>
          <Part title={t('panel.visibility')}>
            <ul className="space-y-2">
              {orderPlatforms(platforms.map((p) => p.id)).map((id) => {
                const { answers, present } = platforms.find((p) => p.id === id)!;
                return (
                  <li key={id}>
                    <span className="flex justify-between gap-3">
                      <span className="min-w-0 break-words">{platformLabel(id)}</span>
                      <span className="shrink-0 tabular-nums">
                        {t('of', { count: present, total: answers })}
                      </span>
                    </span>
                    <span
                      aria-hidden
                      className="mt-1 block h-2 overflow-hidden rounded-full bg-muted"
                    >
                      <span
                        className="block h-full rounded-full bg-gold"
                        style={{ width: `${(100 * present) / answers}%` }}
                      />
                    </span>
                  </li>
                );
              })}
            </ul>
            <dl className="divide-y">
              {(
                [
                  [
                    'rival',
                    standing!.rival &&
                      `${standing!.rival} · ${t('of', { count: rivalAnswers, total: standing!.answers })}`,
                  ],
                  ['site', site],
                ] as const
              ).map(
                ([key, value]) =>
                  value && (
                    <div
                      key={key}
                      className="flex flex-wrap justify-between gap-x-4 gap-y-0.5 py-2"
                    >
                      <dt className="text-muted-foreground">{t(`panel.${key}`)}</dt>
                      <dd className="min-w-0 font-medium break-words">
                        <bdi>{value}</bdi>
                      </dd>
                    </div>
                  ),
              )}
            </dl>
          </Part>
          <Part title={t('panel.how')}>
            <p>{t(state === 'strong' ? 'panel.strong' : 'panel.howHelp')}</p>
            {state !== 'strong' && (
              <Button variant="outline" onClick={onPlan}>
                {tPath('open')}
              </Button>
            )}
          </Part>
        </>
      )}
      {(result || isKnown(question)) && (
        <Part title={t('averages.title')}>
          {result ? (
            <>
              <p className="font-medium">
                {t(`agents.${result.stage}`, { count: Math.round(result.share) })}
              </p>
              {result.rival && (
                <p className="text-muted-foreground">
                  {t('averages.rival', {
                    name: result.rival.name,
                    count: Math.round(result.rival.share),
                  })}
                </p>
              )}
            </>
          ) : (
            <p className="text-muted-foreground">{t('panel.notSimulated')}</p>
          )}
          {simulate && <Button onClick={simulate}>{t('simulate')}</Button>}
        </Part>
      )}
    </>
  );
}
