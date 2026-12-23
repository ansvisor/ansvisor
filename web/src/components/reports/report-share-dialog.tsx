'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Check, Copy, Link2, Loader2 } from 'lucide-react';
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
  createReportShareLink,
  getReportShareLinks,
  revokeReportShareLink,
  type ReportShareLink,
} from '@/lib/actions/report-share';
import {
  DEFAULT_SHARE_LINK_DAYS,
  SHARE_LINK_DAYS,
  shareLinkExpiry,
  type ShareLinkDays,
} from '@/lib/reports/share-link-days';
import { formatDate } from '@/lib/format';
import { cn } from '@/lib/utils';

/**
 * Share a saved report (00599): a read-only link anyone can open without
 * signing in, for 7, 30 or 90 days, until an Admin or a Manager turns it
 * off. A new link's address shows once: only its hash is kept. A pitch
 * project's report (00677, mockup D) offers Until <its deletion day> instead
 * of the choices that would outlast it, picked first: the server ends every
 * link to a pitch by then.
 */
export function ReportShareDialog({
  reportId,
  open,
  onOpenChange,
  pitchDeletesAt = null,
}: {
  reportId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** When the report's brand is a pitch project, the day it is deleted. */
  pitchDeletesAt?: Date | null;
}) {
  const t = useTranslations('reportShare');
  const serverError = useServerErrorText();
  const longest = SHARE_LINK_DAYS[SHARE_LINK_DAYS.length - 1];
  const deletesAt = pitchDeletesAt?.getTime() ?? null;
  const [days, setDays] = useState<ShareLinkDays>(
    deletesAt === null ? DEFAULT_SHARE_LINK_DAYS : longest,
  );
  const [links, setLinks] = useState<ReportShareLink[] | null>(null);
  const [creating, setCreating] = useState(false);
  const [revoking, setRevoking] = useState<string | null>(null);
  const [newUrl, setNewUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setDays(deletesAt === null ? DEFAULT_SHARE_LINK_DAYS : longest);
    setNewUrl(null);
    setCopied(false);
    getReportShareLinks(reportId)
      .then((read) => !cancelled && setLinks(read))
      .catch((err) => {
        console.error('Could not read the report’s share links:', err);
        if (!cancelled) setLinks([]);
      });
    return () => {
      cancelled = true;
    };
  }, [open, reportId, deletesAt, longest]);

  const create = async () => {
    setCreating(true);
    try {
      const made = await createReportShareLink(reportId, days);
      if (!made.ok) {
        toast.error(t(made.failure === 'notAllowed' ? 'notAllowed' : 'createFailed'));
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
      if (!(await revokeReportShareLink(reportId, linkId))) {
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
  // A pitch's choices: the ones ending before it is deleted, then Until that day
  // (the longest choice, which the server ends on that day).
  const choices =
    deletesAt === null
      ? SHARE_LINK_DAYS
      : [
          ...SHARE_LINK_DAYS.filter(
            (option) =>
              option !== longest && shareLinkExpiry(option, new Date(now)).getTime() < deletesAt,
          ),
          longest,
        ];
  const choiceLabel = (option: ShareLinkDays) =>
    deletesAt !== null && option === longest
      ? t('untilDeleted', { date: formatDate(new Date(deletesAt).toISOString()) })
      : t('days', { days: option });

  return (
    <Dialog open={open} onOpenChange={(v) => !creating && onOpenChange(v)}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t('title')}</DialogTitle>
          <DialogDescription>{t('description')}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm text-muted-foreground">{t('lasts')}</span>
            {choices.map((option) => (
              <Button
                key={option}
                type="button"
                size="sm"
                variant={option === days ? 'default' : 'outline'}
                aria-pressed={option === days}
                onClick={() => setDays(option)}
                disabled={creating}
              >
                {choiceLabel(option)}
              </Button>
            ))}
            <Button
              type="button"
              size="sm"
              className="ms-auto gap-2"
              data-action="reports.share.create"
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
                  data-action="reports.share.copy"
                  onClick={() => void copy()}
                >
                  {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                  {t('copy')}
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">{t('copyNow')}</p>
            </div>
          )}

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
                          data-action="reports.share.revoke"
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
        </div>
      </DialogContent>
    </Dialog>
  );
}
