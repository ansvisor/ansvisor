'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Check, Copy, Link2, Loader2 } from 'lucide-react';
import { FilterSelect } from '@/components/brand-visibility/filter-select';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useServerErrorText } from '@/hooks/use-server-error';
import {
  createDashboardShareLink,
  getDashboardShareLinks,
  revokeDashboardShareLink,
  type DashboardShareLink,
} from '@/lib/actions/dashboard-share';
import { DASHBOARD_RANGES, type DashboardRange } from '@/lib/dashboards/schema';
import {
  DEFAULT_SHARE_LINK_DAYS,
  SHARE_LINK_DAYS,
  type ShareLinkDays,
} from '@/lib/reports/share-link-days';
import { formatDate } from '@/lib/format';
import { cn } from '@/lib/utils';

/**
 * A public link to a dashboard (#3643): anyone with it sees the dashboard,
 * live and read-only, without signing in, for 7, 30 or 90 days or until an
 * Admin or a Manager turns it off. The person making it picks the date
 * ranges the viewer may switch between, the one it opens on, and whether
 * the viewer may download a widget's CSV. A new link's address shows once.
 */
export function DashboardShareDialog({
  dashboardId,
  open,
  onOpenChange,
}: {
  dashboardId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useTranslations('dashboards.share');
  const tr = useTranslations('dashboards');
  const tLink = useTranslations('reportShare');
  const serverError = useServerErrorText();
  const [days, setDays] = useState<ShareLinkDays>(DEFAULT_SHARE_LINK_DAYS);
  const [ranges, setRanges] = useState<DashboardRange[]>(['7d', '30d', '90d']);
  const [initial, setInitial] = useState<DashboardRange>('30d');
  const [allowCsv, setAllowCsv] = useState(false);
  const [links, setLinks] = useState<DashboardShareLink[] | null>(null);
  const [creating, setCreating] = useState(false);
  const [revoking, setRevoking] = useState<string | null>(null);
  const [newUrl, setNewUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setNewUrl(null);
    setCopied(false);
    getDashboardShareLinks(dashboardId)
      .then((read) => !cancelled && setLinks(read))
      .catch((err) => {
        console.error('Could not read the dashboard’s share links:', err);
        if (!cancelled) setLinks([]);
      });
    return () => {
      cancelled = true;
    };
  }, [open, dashboardId]);

  const toggleRange = (range: DashboardRange, on: boolean) => {
    const next = DASHBOARD_RANGES.filter((r) => (r === range ? on : ranges.includes(r)));
    if (next.length === 0) return;
    setRanges(next);
    if (!next.includes(initial)) setInitial(next[0]);
  };

  const create = async () => {
    setCreating(true);
    try {
      const made = await createDashboardShareLink(dashboardId, {
        days,
        policy: { ranges, initial },
        allowCsv,
      });
      if (!made.ok) {
        toast.error(made.failure === 'notAllowed' ? t('notAllowed') : tLink('createFailed'));
        return;
      }
      setNewUrl(`${window.location.origin}${made.path}`);
      setCopied(false);
      setLinks((current) => [made.link, ...(current ?? [])]);
    } catch (err) {
      toast.error(serverError(err, tLink('createFailed')));
    } finally {
      setCreating(false);
    }
  };

  const copy = async () => {
    if (!newUrl) return;
    try {
      await navigator.clipboard.writeText(newUrl);
      setCopied(true);
      toast.success(tLink('copied'));
    } catch {
      toast.error(tLink('copyFailed'));
    }
  };

  const revoke = async (linkId: string) => {
    setRevoking(linkId);
    try {
      if (!(await revokeDashboardShareLink(dashboardId, linkId))) {
        toast.error(tLink('revokeFailed'));
        return;
      }
      const now = new Date().toISOString();
      setLinks((current) =>
        (current ?? []).map((link) => (link.id === linkId ? { ...link, revokedAt: now } : link)),
      );
      toast.success(tLink('revoked'));
    } catch (err) {
      toast.error(serverError(err, tLink('revokeFailed')));
    } finally {
      setRevoking(null);
    }
  };

  const now = Date.now();
  const rangeNames = (list: DashboardRange[]) => list.map((r) => tr(`ranges.${r}`)).join(', ');

  return (
    <Dialog open={open} onOpenChange={(v) => !creating && onOpenChange(v)}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t('title')}</DialogTitle>
          <DialogDescription>{t('description')}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-2">
            <p className="text-sm font-medium">{t('ranges')}</p>
            <div className="flex flex-wrap items-center gap-3">
              {DASHBOARD_RANGES.map((range) => (
                <Label key={range} className="flex items-center gap-1.5 text-sm font-normal">
                  <Checkbox
                    checked={ranges.includes(range)}
                    disabled={creating || (ranges.length === 1 && ranges[0] === range)}
                    onCheckedChange={(on) => toggleRange(range, on === true)}
                  />
                  {tr(`ranges.${range}`)}
                </Label>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <FilterSelect
                label={t('opensOn')}
                value={initial}
                options={ranges.map((r) => ({ value: r, label: tr(`ranges.${r}`) }))}
                onChange={(v) => v && setInitial(v as DashboardRange)}
              />
              <Label className="flex items-center gap-1.5 text-sm font-normal">
                <Checkbox
                  checked={allowCsv}
                  disabled={creating}
                  onCheckedChange={(on) => setAllowCsv(on === true)}
                />
                {t('allowCsv')}
              </Label>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm text-muted-foreground">{tLink('lasts')}</span>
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
                {tLink('days', { days: option })}
              </Button>
            ))}
            <Button
              type="button"
              size="sm"
              className="ms-auto gap-2"
              data-action="dashboards.share.create"
              onClick={() => void create()}
              disabled={creating}
            >
              {creating ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Link2 className="h-4 w-4" />
              )}
              {tLink('create')}
            </Button>
          </div>

          {newUrl && (
            <div className="space-y-2 rounded-md border bg-muted/40 p-3">
              <div className="flex gap-2">
                <Input
                  readOnly
                  value={newUrl}
                  aria-label={tLink('newLink')}
                  className="font-mono text-xs"
                />
                <Button
                  type="button"
                  variant="outline"
                  className="shrink-0 gap-2"
                  data-action="dashboards.share.copy"
                  onClick={() => void copy()}
                >
                  {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                  {tLink('copy')}
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">{tLink('copyNow')}</p>
            </div>
          )}

          <div className="space-y-2">
            <p className="text-sm font-medium">{t('links')}</p>
            {links === null ? (
              <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
            ) : links.length === 0 ? (
              <p className="text-sm text-muted-foreground">{tLink('none')}</p>
            ) : (
              <ul className="divide-y rounded-md border">
                {links.map((link) => {
                  const expired = Date.parse(link.expiresAt) <= now;
                  const live = !link.revokedAt && !expired;
                  return (
                    <li key={link.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                      <span className={cn('min-w-0 flex-1', !live && 'text-muted-foreground')}>
                        {tLink('made', { date: formatDate(link.createdAt) })}
                        {' · '}
                        {link.revokedAt
                          ? tLink('off')
                          : expired
                            ? tLink('expired')
                            : tLink('expires', { date: formatDate(link.expiresAt) })}
                        <span className="block text-xs text-muted-foreground">
                          {t('summary', { ranges: rangeNames(link.policy.ranges) })}
                          {link.allowCsv ? ` · ${t('csvOn')}` : ''}
                        </span>
                      </span>
                      {live && (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          data-action="dashboards.share.revoke"
                          onClick={() => void revoke(link.id)}
                          disabled={revoking === link.id}
                        >
                          {revoking === link.id && (
                            <Loader2 className="me-2 h-4 w-4 animate-spin" />
                          )}
                          {tLink('turnOff')}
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
