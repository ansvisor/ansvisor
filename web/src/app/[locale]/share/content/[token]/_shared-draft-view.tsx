'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Check, Loader2, MessageSquareText } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  answerSharedDraft,
  type AnswerSharedDraftResult,
} from '@/lib/actions/content-share-answer';
import {
  CLIENT_COMMENT_MAX,
  CLIENT_NAME_MAX,
  type ClientAnswer,
  type ClientDecision,
} from '@/lib/content/client-approval';
import type { ReportBranding } from '@/lib/white-label/kit';
import { formatDate, formatDateTime } from '@/lib/format';
import { siteConfig } from '@/config/site';
import { cn } from '@/lib/utils';

/** The draft as it reads: the editor's prose, its links opening in a new tab. */
const PAGE_CLASS = cn(
  'prose prose-neutral max-w-none dark:prose-invert',
  'prose-a:font-normal prose-a:text-blue-600 prose-a:underline dark:prose-a:text-blue-400',
  '[&_table]:w-full [&_td]:border [&_td]:px-2 [&_td]:py-1 [&_th]:border [&_th]:px-2 [&_th]:py-1',
  '[&_td>p]:my-0 [&_th>p]:my-0 [&_li>p]:my-0',
);

type Failure = Extract<AnswerSharedDraftResult, { ok: false }>['failure'] | 'failed';

const FAILURE_KEY: Record<Failure, string> = {
  invalid: 'failedInvalid',
  unavailable: 'failedUnavailable',
  rateLimited: 'failedRateLimited',
  readOnly: 'failedReadOnly',
  failed: 'failedSend',
};

/**
 * A shared draft as the client sees it (00606): the page, in the agency's
 * white label when it has one, and their answer at the end: approve it, or
 * ask for changes with a comment. Only an optional name is asked, never an
 * e-mail. The last answer given through this link shows above the choice.
 */
export function SharedDraftView({
  token,
  title,
  html,
  expiresAt,
  answer: firstAnswer,
  branding,
}: {
  token: string;
  title: string;
  html: string;
  expiresAt: string;
  answer: ClientAnswer | null;
  branding: ReportBranding | null;
}) {
  const t = useTranslations('contentApproval.public');
  const [answer, setAnswer] = useState<ClientAnswer | null>(firstAnswer);
  const [decision, setDecision] = useState<ClientDecision | null>(null);
  const [comment, setComment] = useState('');
  const [name, setName] = useState('');
  const [sending, setSending] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [sent, setSent] = useState(false);

  const needsComment = decision === 'changes_requested' && !comment.trim();

  const send = async () => {
    if (!decision || needsComment) return;
    setSending(true);
    setFailure(null);
    try {
      const result = await answerSharedDraft(token, { decision, comment, name });
      if (!result.ok) {
        setFailure(result.failure);
        return;
      }
      setAnswer(result.answer);
      setSent(true);
      setDecision(null);
      setComment('');
    } catch (err) {
      console.error('Shared draft: the answer could not be sent:', err);
      setFailure('failed');
    } finally {
      setSending(false);
    }
  };

  const company = branding?.companyName ?? null;

  return (
    <div className="mx-auto max-w-3xl space-y-8 p-6 md:p-10">
      <header className="space-y-4">
        {branding && (branding.logo || company) && (
          <div className="flex min-h-10 items-center gap-4">
            {branding.logo ? (
              // eslint-disable-next-line @next/next/no-img-element -- the logo itself, as a data URL
              <img
                src={branding.logo}
                alt={company ?? ''}
                className="max-h-10 max-w-48 object-contain"
              />
            ) : (
              <span className="font-semibold">{company}</span>
            )}
          </div>
        )}
        <div className="space-y-2 rounded-lg border bg-muted/40 p-4 text-sm">
          <p>{company ? t('introFrom', { company }) : t('intro')}</p>
          <p className="text-muted-foreground">
            {t('expires', { date: formatDate(expiresAt) })}{' '}
            <a href="#answer" className="font-medium text-foreground underline">
              {t('jumpToAnswer')}
            </a>
          </p>
        </div>
        <h1 className="text-3xl font-bold tracking-tight">{title || t('untitled')}</h1>
      </header>

      <article className={PAGE_CLASS} dangerouslySetInnerHTML={{ __html: html }} />

      <section
        id="answer"
        aria-labelledby="answer-title"
        className="scroll-mt-6 space-y-4 rounded-lg border bg-card p-5"
      >
        <div className="space-y-1">
          <h2 id="answer-title" className="text-lg font-semibold">
            {t('answerTitle')}
          </h2>
          <p className="text-sm text-muted-foreground">{t('answerHint')}</p>
        </div>

        {answer && (
          <p
            data-testid="shared-draft-answer"
            role="status"
            className={cn(
              'flex items-start gap-2 rounded-md border px-3 py-2 text-sm',
              answer.decision === 'approved'
                ? 'border-green-500/30 bg-green-500/10 text-green-700 dark:text-green-400'
                : 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400',
            )}
          >
            {answer.decision === 'approved' ? (
              <Check className="mt-0.5 h-4 w-4 shrink-0" />
            ) : (
              <MessageSquareText className="mt-0.5 h-4 w-4 shrink-0" />
            )}
            <span>
              {sent
                ? t(answer.decision === 'approved' ? 'sentApproved' : 'sentChanges')
                : t(answer.decision === 'approved' ? 'lastApproved' : 'lastChanges', {
                    date: formatDateTime(answer.createdAt),
                  })}{' '}
              {t('answerAgain')}
            </span>
          </p>
        )}

        <div role="radiogroup" aria-label={t('answerTitle')} className="flex flex-wrap gap-2">
          {(['approved', 'changes_requested'] as const).map((option) => (
            <Button
              key={option}
              type="button"
              role="radio"
              aria-checked={decision === option}
              variant={decision === option ? 'default' : 'outline'}
              className="gap-2"
              onClick={() => {
                setDecision(option);
                setFailure(null);
              }}
              disabled={sending}
              data-action={`sharedDraft.${option}`}
            >
              {option === 'approved' ? (
                <Check className="h-4 w-4" />
              ) : (
                <MessageSquareText className="h-4 w-4" />
              )}
              {t(option === 'approved' ? 'approve' : 'requestChanges')}
            </Button>
          ))}
        </div>

        {decision && (
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="shared-draft-comment">
                {t(decision === 'approved' ? 'commentOptional' : 'commentLabel')}
              </Label>
              <Textarea
                id="shared-draft-comment"
                value={comment}
                onChange={(event) => setComment(event.target.value)}
                maxLength={CLIENT_COMMENT_MAX}
                placeholder={t(
                  decision === 'approved' ? 'approvePlaceholder' : 'changesPlaceholder',
                )}
                aria-required={decision === 'changes_requested'}
                className="min-h-28"
                disabled={sending}
              />
              {decision === 'changes_requested' && (
                <p className="text-xs text-muted-foreground">{t('commentRequired')}</p>
              )}
            </div>
            <div className="space-y-2">
              <Label htmlFor="shared-draft-name">{t('nameLabel')}</Label>
              <Input
                id="shared-draft-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                maxLength={CLIENT_NAME_MAX}
                autoComplete="off"
                className="max-w-xs"
                disabled={sending}
              />
              <p className="text-xs text-muted-foreground">{t('nameHint')}</p>
            </div>
            <Button
              type="button"
              onClick={() => void send()}
              disabled={sending || needsComment}
              className="gap-2"
              data-action="sharedDraft.send"
            >
              {sending && <Loader2 className="h-4 w-4 animate-spin" />}
              {t('send')}
            </Button>
          </div>
        )}

        {failure && (
          <p role="alert" className="text-sm text-destructive">
            {t(FAILURE_KEY[failure])}
          </p>
        )}
      </section>

      <footer className="border-t pt-4 text-xs text-muted-foreground">
        {branding ? (
          branding.footerText
        ) : (
          <a
            href={`${siteConfig.url}/?ref=shared-draft`}
            target="_blank"
            rel="noopener noreferrer"
            className="hover:text-foreground hover:underline"
          >
            {t('byAnsvisor')}
          </a>
        )}
      </footer>
    </div>
  );
}
