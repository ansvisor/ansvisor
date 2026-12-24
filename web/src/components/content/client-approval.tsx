'use client';

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Check, Copy, Link2, Loader2, MessageSquareText } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useServerErrorText } from '@/hooks/use-server-error';
import {
  createDraftShareLink,
  getDraftClientReviews,
  getDraftShareLinks,
  revokeDraftShareLink,
  type DraftShareLink,
} from '@/lib/actions/content-share';
import {
  DEFAULT_SHARE_LINK_DAYS,
  SHARE_LINK_DAYS,
  type ShareLinkDays,
} from '@/lib/reports/share-link-days';
import type { ClientApproval, ClientDecision, ClientReview } from '@/lib/content/client-approval';
import { formatDate, formatDateTime } from '@/lib/format';
import { cn } from '@/lib/utils';

/**
 * Client approval for Content drafts (00606): a link an Admin or a Manager
 * sends to a client, who reads the draft without signing in and approves it
 * or asks for changes. Its answer shows beside the draft's status, in the
 * editor and the Library; it never changes the status.
 */

const DECISION_BADGE: Record<ClientDecision, string> = {
  approved: 'border-green-500/30 bg-green-500/10 text-green-600 dark:text-green-400',
  changes_requested: 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400',
};

function DecisionIcon({ decision }: { decision: ClientDecision }) {
  return decision === 'approved' ? (
    <Check aria-hidden="true" />
  ) : (
    <MessageSquareText aria-hidden="true" />
  );
}

/**
 * A draft's client approval (its latest answer), as a badge beside its
 * status: Approved green, Changes requested amber. With `onClick`, a button
 * that opens the answers.
 */
export function ClientApprovalBadge({
  approval,
  onClick,
}: {
  approval: ClientApproval;
  onClick?: () => void;
}) {
  const t = useTranslations('contentApproval');
  const hint = t('badgeHint', { date: formatDateTime(approval.at) });
  const className = cn(DECISION_BADGE[approval.decision], onClick && 'cursor-pointer');
  const label = t(`decision.${approval.decision}`);
  if (!onClick) {
    return (
      <Badge
        variant="outline"
        className={className}
        title={hint}
        data-testid="client-approval-badge"
      >
        <DecisionIcon decision={approval.decision} />
        {label}
      </Badge>
    );
  }
  return (
    <Badge
      variant="outline"
      className={className}
      title={hint}
      data-testid="client-approval-badge"
      render={<button type="button" onClick={onClick} />}
    >
      <DecisionIcon decision={approval.decision} />
      {label}
    </Badge>
  );
}

/**
 * The draft's approval links and its client's answers. Admins and Managers
 * make a link for 7, 30 or 90 days (its address shown once: only its hash
 * is kept) and turn one off; everyone who can read the draft reads the
 * answers. `onApproval` gets the latest answer as it is read.
 */
export function ClientApprovalDialog({
  draftId,
  open,
  onOpenChange,
  canManage,
  archived,
  onApproval,
}: {
  draftId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  canManage: boolean;
  archived: boolean;
  onApproval?: (approval: ClientApproval | null) => void;
}) {
  const t = useTranslations('contentApproval');
  const serverError = useServerErrorText();
  const [days, setDays] = useState<ShareLinkDays>(DEFAULT_SHARE_LINK_DAYS);
  const [links, setLinks] = useState<DraftShareLink[] | null>(null);
  const [reviews, setReviews] = useState<ClientReview[] | null>(null);
  const [reviewsFailed, setReviewsFailed] = useState(false);
  const [creating, setCreating] = useState(false);
  const [revoking, setRevoking] = useState<string | null>(null);
  const [newUrl, setNewUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  // The latest answer goes up as it is read; a new callback doesn't read again.
  const onApprovalRef = useRef(onApproval);
  useEffect(() => {
    onApprovalRef.current = onApproval;
  }, [onApproval]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setNewUrl(null);
    setCopied(false);
    setReviewsFailed(false);
    getDraftClientReviews(draftId)
      .then((read) => {
        if (cancelled) return;
        setReviews(read);
        onApprovalRef.current?.(
          read[0] ? { decision: read[0].decision, at: read[0].createdAt } : null,
        );
      })
      .catch((err) => {
        console.error('Could not read the draft’s client answers:', err);
        if (cancelled) return;
        setReviews([]);
        setReviewsFailed(true);
      });
    if (canManage) {
      getDraftShareLinks(draftId)
        .then((read) => !cancelled && setLinks(read))
        .catch((err) => {
          console.error('Could not read the draft’s approval links:', err);
          if (!cancelled) setLinks([]);
        });
    }
    return () => {
      cancelled = true;
    };
  }, [open, draftId, canManage]);

  const create = async () => {
    setCreating(true);
    try {
      const made = await createDraftShareLink(draftId, days);
      if (!made.ok) {
        toast.error(
          t(
            made.failure === 'notAllowed'
              ? 'notAllowed'
              : made.failure === 'archived'
                ? 'archived'
                : 'createFailed',
          ),
        );
        return;
      }
      setNewUrl(`${window.location.origin}${made.path}`);
      setCopied(false);
      setLinks((current) => [made.link, ...(current ?? [])]);
    } catch (err) {
      toast.error(serverError(err, t('createFailed')));
    } finally {
      setCreating(false);
    }
  };

  const copy = async () => {
    if (!newUrl) return;
    try {
      await navigator.clipboard.writeText(newUrl);
      setCopied(true);
      toast.success(t('copied'));
    } catch {
      toast.error(t('copyFailed'));
    }
  };

  const revoke = async (linkId: string) => {
    setRevoking(linkId);
    try {
      if (!(await revokeDraftShareLink(draftId, linkId))) {
        toast.error(t('revokeFailed'));
        return;
      }
      const now = new Date().toISOString();
      setLinks((current) =>
        (current ?? []).map((link) => (link.id === linkId ? { ...link, revokedAt: now } : link)),
      );
      toast.success(t('revoked'));
    } catch (err) {
      toast.error(serverError(err, t('revokeFailed')));
    } finally {
      setRevoking(null);
    }
  };

  // A link's state is read when the list draws: it changes in days, not renders.
  const now = Date.now();

  return (
    <Dialog open={open} onOpenChange={(v) => !creating && onOpenChange(v)}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t('title')}</DialogTitle>
          <DialogDescription>{t('description')}</DialogDescription>
        </DialogHeader>

        <div className="max-h-[60vh] space-y-5 overflow-y-auto">
          {canManage &&
            (archived ? (
              <p className="text-sm text-muted-foreground">{t('archived')}</p>
            ) : (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm text-muted-foreground">{t('lasts')}</span>
                  {SHARE_LINK_DAYS.map((option) => (
                    <Button
                      key={option}
                      type="button"
                      size="sm"
                      variant={option === days ? 'default' : 'outline'}
                      aria-pressed={option === days}
                      onClick={() => setDays(option)}
                      disabled={creating}
                    >
                      {t('days', { days: option })}
                    </Button>
                  ))}
                  <Button
                    type="button"
                    size="sm"
                    className="ms-auto gap-2"
                    data-action="content.approval.create"
                    onClick={() => void create()}
                    disabled={creating}
                  >
                    {creating ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Link2 className="h-4 w-4" />
                    )}
                    {t('create')}
                  </Button>
                </div>

                {newUrl && (
                  <div className="space-y-2 rounded-md border bg-muted/40 p-3">
                    <div className="flex gap-2">
                      <Input
                        readOnly
                        value={newUrl}
                        aria-label={t('newLink')}
                        className="font-mono text-xs"
                      />
                      <Button
                        type="button"
                        variant="outline"
                        className="shrink-0 gap-2"
                        data-action="content.approval.copy"
                        onClick={() => void copy()}
                      >
                        {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                        {t('copy')}
                      </Button>
                    </div>
                    <p className="text-xs text-muted-foreground">{t('copyNow')}</p>
                  </div>
                )}
              </div>
            ))}

          {canManage && (
            <div className="space-y-2">
              <p className="text-sm font-medium">{t('links')}</p>
              {links === null ? (
                <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
              ) : links.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t('none')}</p>
              ) : (
                <ul className="divide-y rounded-md border">
                  {links.map((link) => {
                    const expired = Date.parse(link.expiresAt) <= now;
                    const live = !link.revokedAt && !expired;
                    return (
                      <li key={link.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                        <span className={cn('flex-1', !live && 'text-muted-foreground')}>
                          {t('made', { date: formatDate(link.createdAt) })}
                          {' · '}
                          {link.revokedAt
                            ? t('off')
                            : expired
                              ? t('expired')
                              : t('expires', { date: formatDate(link.expiresAt) })}
                        </span>
                        {live && (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            data-action="content.approval.revoke"
                            onClick={() => void revoke(link.id)}
                            disabled={revoking === link.id}
                          >
                            {revoking === link.id && (
                              <Loader2 className="me-2 h-4 w-4 animate-spin" />
                            )}
                            {t('turnOff')}
                          </Button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}

          <div className="space-y-2">
            <p className="text-sm font-medium">{t('answers')}</p>
            {reviews === null ? (
              <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
            ) : reviewsFailed ? (
              <p className="text-sm text-destructive">{t('answersFailed')}</p>
            ) : reviews.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t('noAnswers')}</p>
            ) : (
              <ul className="space-y-2" data-testid="client-answers">
                {reviews.map((review) => (
                  <li key={review.id} className="space-y-1 rounded-md border p-3 text-sm">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="outline" className={DECISION_BADGE[review.decision]}>
                        <DecisionIcon decision={review.decision} />
                        {t(`decision.${review.decision}`)}
                      </Badge>
                      <span className="text-xs text-muted-foreground">
                        {review.reviewerName
                          ? t('answeredBy', {
                              name: review.reviewerName,
                              date: formatDateTime(review.createdAt),
                            })
                          : t('answeredAt', { date: formatDateTime(review.createdAt) })}
                      </span>
                    </div>
                    {review.comment && (
                      <p className="break-words whitespace-pre-line">{review.comment}</p>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
