'use client';

import type { ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { X } from 'lucide-react';
import { AgentAvatar, type AgentAvatarState } from '@/components/agentic/agent-avatar';
import { stampParts } from '@/components/agentic/result-card';
import { CardImageScope } from '@/components/card-image';
import { RunParts } from '@/components/agentic/run-parts';
import { Button } from '@/components/ui/button';
import { useUserRole } from '@/hooks/use-user-role';
import { Link } from '@/i18n/navigation';
import type { Components } from 'react-markdown';
import { MARKDOWN_COMPONENTS, Markdown } from '@/components/ui/markdown';
import { opensOneAction, remarkActionRefs } from '@/lib/action-center/action-ref';
import { hasLead, remarkCodeActionRefs, remarkFigureColumns } from '@/lib/chat/answer-shape';
import type { ClientRun, ClientRunStatus } from '@/lib/chat/run-state';
import { cn } from '@/lib/utils';
import { AnswerTable, AnswerTableCell, AnswerTableHead } from './answer-table';
import { RunLiveLine } from './run-live-line';
import { RunStepsLine, useDurationWords } from './run-steps-line';
import { dataUsed, listedSteps, statusLine } from './run-view';

const ACTIVE: ClientRunStatus[] = ['queued', 'running'];
/** A run that ended: no live line, even while the stream reconnects. */
const ENDED: ClientRunStatus[] = ['done', 'stopped', 'error', 'paused_cap'];

const WEB = /^https?:\/\//i;

/** A link's text, for its label. */
type TextNode = { type: string; value?: string; children?: TextNode[] };
const textOf = (node?: TextNode): string =>
  node?.type === 'text' ? (node.value ?? '') : (node?.children ?? []).map(textOf).join('');

/**
 * The answer's Markdown. Its text can quote what a read brought in, so a
 * link opens only an http(s) address (in a new tab) or a page of the app;
 * any other address shows as its text. An image shows as its alt text and
 * is never fetched.
 *
 * Each "AC-1497" in the text links to that action (remarkActionRefs), and a
 * link that opens one action opens it in a new tab: a plan names several, and
 * the person checks each and comes back to the answer for the next. A link
 * to a page of the app, the Action Center's own pages included, still opens
 * in this tab, as the place the answer sends the person next.
 */
const ANSWER_MARKDOWN: Partial<Components> = {
  ...MARKDOWN_COMPONENTS,
  a: function AnswerLink({ href, children, node }) {
    const t = useTranslations('chatRun');
    if (href && WEB.test(href)) {
      return (
        <a href={href} target="_blank" rel="noopener noreferrer nofollow" className="underline">
          {children}
        </a>
      );
    }
    if (href && opensOneAction(href)) {
      const text = textOf(node).trim();
      return (
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          data-action="answer.openAction"
          aria-label={text ? t('openAction', { ref: text }) : undefined}
          className="underline"
        >
          {children}
        </a>
      );
    }
    if (href?.startsWith('/dashboard/')) {
      return (
        <a href={href} className="underline">
          {children}
        </a>
      );
    }
    return <>{children}</>;
  },
  img: function AnswerImage({ alt }) {
    return alt ? <span>{alt}</span> : null;
  },
  table: AnswerTable,
  th: AnswerTableHead,
  td: AnswerTableCell,
};

/**
 * After GFM and line breaks: each "AC-1497" in the text links to its action,
 * one in code marks (`AC-12`) too (UX audit CH-10).
 */
const ANSWER_PLUGINS = [remarkCodeActionRefs, remarkActionRefs, remarkFigureColumns];

/** The agent beside the answer (item 12a): it works, waits on the person, or is still. */
const avatarState = (status: ClientRunStatus): AgentAvatarState =>
  status === 'queued' || status === 'running'
    ? 'working'
    : status === 'waiting'
      ? 'waiting'
      : status === 'error'
        ? 'failed'
        : 'idle';

/**
 * An answer as its run works (CHAT-03 "Working state and streaming", items
 * 12a–12h, and "Data used", items 13–14; Chat Wave 1, W1-14), built from the
 * run's events only, the same on the Chat page and in the side panel. Grey
 * lines say what the run does, apart from the answer's white words: on top,
 * one line for the steps done ("✓ Read 3 sources", RunStepsLine), which
 * opens their list, each step's detail a click away; a fact check (W1-21)
 * is one of them. The answer streams in under it; once it stops working,
 * "Data used" names each source, and "Generated … · Data as of …" is
 * stamped in the person's time zone. While the run works, the live line sits at the very end
 * (RunLiveLine): what it does now ("Thinking…", "Reading Citations…",
 * "Writing the answer…"), moving, with the seconds in it from 2 s, and a
 * split step's parts under it; "Reconnecting…" while the stream reconnects
 * (item 21). It goes once the run ends or waits on the person, whose wait
 * the steps line says. What follows the answer (next moves, its actions:
 * `footer`) fades in once the run is done. A run that ended in error says
 * so with a red × and its reason, and Retry (`onRetry`) sends its question
 * again (item 18, W1-15). With reduced motion nothing moves. No tool name,
 * input or ID reaches it: the steps carry the label registry's words.
 */
export function RunAnswer({
  run,
  workingMs,
  timezone,
  brandId,
  reconnecting = false,
  onRetry,
  onUseAnsvisorLimit,
  lead,
  cards,
  footer,
  className,
}: {
  run: ClientRun;
  /** The run's working time, paused while it waits on the person: the caller ticks it. */
  workingMs: number;
  /** The person's time zone, for the stamp. */
  timezone?: string | null;
  /** The chat's brand, for the pictures of its tables and cards; the brand picked without one. */
  brandId?: string;
  /** The stream dropped, and the page is reconnecting (item 21). */
  reconnecting?: boolean;
  /** Retry on a run that ended in error: sends its question again (item 18). */
  onRetry?: () => void;
  /**
   * The own key failed (W4-06): "Use Ansvisor's limit" sends it again on
   * Ansvisor's key, for an Admin, while the AI limit has room. Never by itself.
   */
  onUseAnsvisorLimit?: () => void;
  /** What the answer opens with, over its text (a Why card's figures). */
  lead?: ReactNode;
  /** The run's own cards (an approval, a denial), under the answer. */
  cards?: ReactNode;
  /** What follows a finished answer: next moves and its actions (item 12f). */
  footer?: ReactNode;
  className?: string;
}) {
  const t = useTranslations('chatRun');
  const tStamp = useTranslations('agentic.resultCard');
  const tSteps = useTranslations('agentic.runSteps');
  const tLine = useTranslations('chatRun.stepsLine');
  const { canAdmin } = useUserRole();
  const duration = useDurationWords();
  // The live line: while the run works, or its stream reconnects before it ended.
  const live = ACTIVE.includes(run.status) || (reconnecting && !ENDED.includes(run.status));
  const status = statusLine(run.steps, run.text.length > 0);
  const words = reconnecting ? t('status.reconnecting') : t(`status.${status.key}`, status.values);
  // A split step under way shows its parts with the live line (CHAT-27 item 7).
  const parts = live
    ? [...run.steps].reverse().find((s) => s.status === 'running' && s.parts?.length)?.parts
    : undefined;
  const sources = dataUsed(run.steps);
  const timeZone = timezone ?? undefined;
  // What a screen reader hears, once each time it changes: the live line's
  // words while it works (never its seconds), then how the run ended.
  const announce = live
    ? words
    : run.status === 'waiting'
      ? tLine('waiting')
      : run.status === 'done'
        ? tLine('workedFor', { duration: duration(workingMs) })
        : run.status === 'stopped' || run.status === 'paused_cap'
          ? tLine('stoppedAfter', { duration: duration(workingMs) })
          : run.status === 'error'
            ? tLine('failed')
            : '';

  const stamp = (() => {
    if (!run.generatedAt) return null;
    const at = stampParts(run.generatedAt, timeZone);
    const generated = tStamp('generated', { date: at.date, time: at.time });
    const tip = [tStamp('generatedTip', { full: `${at.date} · ${at.time} ${at.offset}` })];
    if (!run.dataAsOf) return { text: generated, tip: tip.join('\n'), data: null };
    const asOf = stampParts(run.dataAsOf, timeZone);
    tip.push(tStamp('dataAsOfTip', { full: `${asOf.date} · ${asOf.time} ${asOf.offset}` }));
    const data = tStamp('dataAsOf', { date: asOf.date, time: asOf.time });
    return { text: `${generated} · ${data}`, tip: tip.join('\n'), data };
  })();

  return (
    // A table or card of an answer still being written can't be saved yet.
    <CardImageScope
      range={live ? null : (stamp?.data ?? stamp?.text ?? '')}
      stale={false}
      brandId={brandId}
    >
      <div data-slot="run-answer" className={cn('flex gap-2.5', className)}>
        <AgentAvatar size="sm" state={avatarState(run.status)} decorative className="mt-0.5" />
        <div className="min-w-0 flex-1 space-y-2">
          <RunStepsLine status={run.status} steps={run.steps} workingMs={workingMs} />
          {run.text && run.summary?.thoughtMs !== undefined && (
            // "Thought for N s": only when the person shows it (Settings › Chat).
            <p data-slot="run-thought" className="text-xs text-muted-foreground">
              {t('thoughtFor', { seconds: Math.max(1, Math.round(run.summary.thoughtMs / 1000)) })}
            </p>
          )}
          {lead}
          {run.text && (
            // Styled as the app's other AI answers (headings, lists, table cells).
            // A Why card before it is its lead already.
            <div
              data-slot="run-text"
              className={cn(
                'prose prose-sm chat-prose max-w-none dark:prose-invert',
                !lead &&
                  hasLead(run.text) &&
                  '[&>div>p:first-child]:text-[17px] [&>div>p:first-child]:leading-normal [&>div>p:first-child]:font-semibold [&>div>p:first-child]:tracking-[-.01em]',
              )}
            >
              <Markdown components={ANSWER_MARKDOWN} remarkPlugins={ANSWER_PLUGINS}>
                {run.text}
              </Markdown>
            </div>
          )}
          {run.status === 'error' && (
            <div
              data-slot="run-error"
              className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-red-900 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-200"
            >
              <span className="mt-0.5 inline-flex size-4 shrink-0 items-center justify-center rounded-full bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-400">
                <X className="size-3" aria-hidden />
              </span>
              <div className="min-w-0 flex-1">
                {/* The steps line says it already, unless it has no steps. */}
                {(listedSteps(run.steps).length === 0 || !run.errorReason) && (
                  <p className="font-medium">{tSteps('failed')}</p>
                )}
                {run.errorReason && <p>{run.errorReason}</p>}
                {/* The workspace's own key failed (AGENT-OWN-KEY §5.2): only an Admin can fix it. */}
                {run.keyFailed &&
                  (canAdmin ? (
                    <p className="flex flex-wrap gap-x-3">
                      <Link
                        href="/dashboard/settings/ai-providers"
                        data-action="run.fixKey"
                        className="font-medium underline underline-offset-2"
                      >
                        {t('keyFix')}
                      </Link>
                      {onUseAnsvisorLimit && (
                        <button
                          type="button"
                          data-action="run.useAnsvisorLimit"
                          onClick={onUseAnsvisorLimit}
                          className="font-medium underline underline-offset-2"
                        >
                          {t('keyUseAnsvisor')}
                        </button>
                      )}
                    </p>
                  ) : (
                    <p>{t('keyAskAdmin')}</p>
                  ))}
              </div>
              {onRetry && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  data-action="run.retry"
                  onClick={onRetry}
                  className="shrink-0"
                >
                  {t('retry')}
                </Button>
              )}
            </div>
          )}
          {cards}
          {/* While it works, the steps line says what it read; then Data used names it. */}
          {!live && sources.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span className="text-muted-foreground">{t('dataUsed')}</span>
              {sources.map((chip, i) => (
                <span
                  key={`${i}:${chip.label}`}
                  className="rounded-full border px-2 py-0.5 text-foreground/80"
                >
                  {chip.label}
                  {chip.items !== undefined && <> · {tSteps('items', { count: chip.items })}</>}
                </span>
              ))}
            </div>
          )}
          {stamp && (
            <p title={stamp.tip} className="text-xs text-muted-foreground">
              {stamp.text}
            </p>
          )}
          {live && (
            <div data-slot="run-working" className="space-y-1">
              <RunLiveLine words={words} />
              {parts && <RunParts parts={parts} className="mt-0 ps-3.5" />}
            </div>
          )}
          <p aria-live="polite" data-slot="run-announce" className="sr-only">
            {announce}
          </p>
          {run.status === 'done' && footer && (
            <div className="motion-safe:animate-in motion-safe:fade-in motion-safe:duration-200">
              {footer}
            </div>
          )}
        </div>
      </div>
    </CardImageScope>
  );
}
