'use client';

import { useEffect, useMemo, useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { ExternalLink, Plus } from 'lucide-react';
import { AskWhyInChat } from '@/components/brand-visibility/ask-why-in-chat';
import { CardImage } from '@/components/card-image';
import { ReadError } from '@/components/brand-visibility/read-error';
import { NewActionSheet } from '@/components/action-center/new-action-sheet';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useUserRole } from '@/hooks/use-user-role';
import { Link } from '@/i18n/navigation';
import { listBrandMembers, type TeamMember } from '@/lib/actions/team';
import {
  citedPages,
  engineName,
  placeLabel,
  type CitedMark,
  type CitedPage,
  type LostAnswer,
  type LostAnswers,
  type LostCell,
  type LostWords,
} from '@/lib/lost-prompts';
import { cn } from '@/lib/utils';
import { getLostAnswers } from '@/lib/visibility-reads';
import { Highlighted, type MentionNames } from '../../mentions/_mention-parts';

type Read = { status: 'ok'; answers: LostAnswers | null } | { status: 'error' };

const MARK: Record<CitedMark, { glyph: string; className: string }> = {
  added: { glyph: '+', className: 'text-emerald-700 dark:text-emerald-400' },
  removed: { glyph: '−', className: 'text-red-700 dark:text-red-400' },
  kept: { glyph: '•', className: 'text-muted-foreground' },
};

/**
 * The open row of Lost: the prompt on its engine, the earlier window's
 * answer that named the brand beside the latest window's, each cut to the passage
 * around the names (the brand's, and the competitor that took its place),
 * with the pages each cites marked against the other. Create action opens
 * the New action form filled in for this prompt; Ask why in Chat puts the
 * question in Chat's box for the person to send.
 */
export function LostCompare({
  brandId,
  cell,
  asOf,
  days,
  region,
  words,
}: {
  brandId: string;
  cell: LostCell;
  asOf: string;
  /** The window length in days: 1, 7 or 30. */
  days: number;
  region: string | null;
  /** The pair compared and each window's days as shown: "Nov 25 – Dec 1". */
  words: LostWords;
}) {
  const t = useTranslations('lost.compare');
  const tReadOnly = useTranslations('readOnly.actions');
  const { guard } = useUpgradeGate();
  const { canManage } = useUserRole();
  const [read, setRead] = useState<Read | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [adding, setAdding] = useState(false);
  const [members, setMembers] = useState<TeamMember[]>([]);

  useEffect(() => {
    let cancelled = false;
    getLostAnswers(brandId, {
      promptId: cell.promptId,
      platform: cell.platform,
      asOf,
      days,
      region,
      rivalName: cell.rival?.name ?? null,
    })
      .then((answers) => !cancelled && setRead({ status: 'ok', answers }))
      .catch(() => !cancelled && setRead({ status: 'error' }));
    return () => {
      cancelled = true;
    };
  }, [brandId, cell, asOf, days, region, attempt]);

  useEffect(() => {
    if (!adding) return;
    let cancelled = false;
    listBrandMembers(brandId)
      .then((list) => !cancelled && setMembers(list))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [adding, brandId]);

  const engine = engineName(cell.platform);
  const before = placeLabel(cell.before);
  const now = placeLabel(cell.now);
  const draft = useMemo(
    () => ({
      title: t('actionTitle', { prompt: cell.text, engine }),
      why: [
        cell.kind === 'gone'
          ? t('actionWhyGone', {
              ...words,
              engine,
              mentions: cell.before.mentions,
              answers: cell.before.answers,
            })
          : t('actionWhyDropped', {
              ...words,
              engine,
              placeBefore: before ?? '',
              placeNow: now ?? '',
            }),
        cell.rival ? t('actionWhyRival', { rival: cell.rival.name }) : null,
      ]
        .filter(Boolean)
        .join(' '),
      category: 'recover' as const,
      priority: cell.kind === 'gone' ? ('high' as const) : ('medium' as const),
      promptIds: [cell.promptId],
    }),
    [t, words, cell, engine, before, now],
  );
  const question = [
    t('askQuestion', { ...words, engine, prompt: cell.text }),
    cell.rival ? t('askQuestionRival', { rival: cell.rival.name }) : null,
  ]
    .filter(Boolean)
    .join(' ');

  const answers = read?.status === 'ok' ? read.answers : null;
  const pages = useMemo(
    () => citedPages(answers?.before?.citations ?? [], answers?.now?.citations ?? []),
    [answers],
  );
  const names: MentionNames = {
    brand: answers?.brandTerms ?? [],
    competitors: cell.rival ? [cell.rival.name] : [],
  };

  return (
    <Card data-card="box" className="gap-4 rounded-xl px-4 py-4" data-slot="lost-compare">
      <div className="flex flex-wrap items-start justify-between gap-3" data-card-image="skip">
        <div className="min-w-0">
          <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
            {t('selected', { engine })}
          </p>
          <p className="mt-1 text-sm font-semibold">“{cell.text}”</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={`/dashboard/prompts/${cell.promptId}`}
            data-action="lost.openPrompt"
            className={buttonVariants({ size: 'sm', variant: 'outline' })}
          >
            {t('openPrompt')}
          </Link>
          {canManage && (
            <Button
              type="button"
              size="sm"
              className="gap-1.5"
              data-action="lost.createAction"
              onClick={guard(() => setAdding(true), { action: tReadOnly('addActions') })}
            >
              <Plus className="h-4 w-4" aria-hidden />
              {t('createAction')}
            </Button>
          )}
          {(answers?.before || answers?.now) && (
            <CardImage card="lost-answers" title={`“${cell.text}” · ${engine}`} />
          )}
        </div>
      </div>
      <p className="text-xs text-muted-foreground">
        <AskWhyInChat question={question} action="lost.askWhyRow" />
      </p>

      {read === null ? (
        <div className="grid gap-3 md:grid-cols-2">
          <Skeleton className="h-48 rounded-lg" />
          <Skeleton className="h-48 rounded-lg" />
        </div>
      ) : read.status === 'error' ? (
        <ReadError
          compact
          title={t('loadError')}
          onRetry={() => {
            setRead(null);
            setAttempt((n) => n + 1);
          }}
        />
      ) : (
        <>
          <div className="grid gap-3 md:grid-cols-2">
            <AnswerColumn
              title={t('before', { w: words.w, range: words.before })}
              dated={days > 1}
              answer={answers?.before ?? null}
              pages={pages.before}
              names={names}
              side="before"
            />
            <AnswerColumn
              title={t('now', { w: words.w, range: words.now })}
              dated={days > 1}
              answer={answers?.now ?? null}
              pages={pages.now}
              names={names}
              side="now"
            />
          </div>
          <p className="text-xs text-muted-foreground">{t('legend')}</p>
        </>
      )}

      {canManage && (
        <NewActionSheet
          open={adding}
          onOpenChange={setAdding}
          brandId={brandId}
          members={members}
          initial={draft}
          onCreated={() => {}}
        />
      )}
    </Card>
  );
}

function AnswerColumn({
  title,
  dated,
  answer,
  pages,
  names,
  side,
}: {
  title: string;
  /** Whether to add the answer's day: not for a one-day window, whose title names it. */
  dated: boolean;
  answer: LostAnswer | null;
  pages: CitedPage[];
  names: MentionNames;
  side: 'before' | 'now';
}) {
  const t = useTranslations('lost.compare');
  const format = useFormatter();
  return (
    <div className="flex flex-col gap-3 rounded-lg border p-3" data-slot={`lost-answer-${side}`}>
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-xs font-medium text-muted-foreground">
          {answer && dated
            ? `${title} · ${format.dateTime(new Date(answer.createdAt), {
                month: 'short',
                day: 'numeric',
              })}`
            : title}
        </p>
        {answer && (
          <span className="text-xs font-medium">
            {answer.position !== null
              ? t('youAt', { place: `#${answer.position}` })
              : t('youNotNamed')}
          </span>
        )}
      </div>
      {answer ? (
        <>
          <p className="text-sm leading-relaxed">
            <Highlighted text={answer.excerpt} names={names} />
          </p>
          <div>
            <p className="mb-1 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
              {t('citedPages')}
            </p>
            {pages.length === 0 ? (
              <p className="text-xs text-muted-foreground">{t('noCitations')}</p>
            ) : (
              <ul className="space-y-1">
                {pages.map((page) => (
                  <li
                    key={page.label}
                    data-mark={page.mark}
                    className="flex min-w-0 items-center gap-2 text-xs"
                  >
                    <span
                      aria-label={t(`mark.${page.mark}`)}
                      className={cn(
                        'w-3 shrink-0 text-center font-semibold',
                        MARK[page.mark].className,
                      )}
                    >
                      {MARK[page.mark].glyph}
                    </span>
                    <a
                      href={page.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      title={page.title || page.url}
                      className="truncate underline-offset-4 hover:underline"
                    >
                      {page.label}
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <Link
            href={`/dashboard/insights/${answer.id}`}
            data-card-image="skip"
            className="inline-flex items-center gap-1 self-start text-xs font-medium underline-offset-4 hover:underline"
            data-action={`lost.openAnswer.${side}`}
          >
            {t('openAnswer')}
            <ExternalLink className="h-3 w-3" aria-hidden />
          </Link>
        </>
      ) : (
        <p className="text-sm text-muted-foreground">{t('noAnswer')}</p>
      )}
    </div>
  );
}
