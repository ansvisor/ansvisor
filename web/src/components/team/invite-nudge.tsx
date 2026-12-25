'use client';

import { useContext, useEffect, useRef, useState, type FormEvent } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Copy, UserPlus } from 'lucide-react';
import { usePathname } from '@/i18n/navigation';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { RoleContext } from '@/components/providers/role-provider';
import { useDemoBrand } from '@/components/providers/demo-brand-provider';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import { useCaughtErrorText, useServerErrorText } from '@/hooks/use-server-error';
import { hideCard } from '@/lib/actions/user-brand-state';
import { inviteFromNudge, readInviteNudge } from '@/lib/actions/invite-nudge';
import {
  INVITE_NUDGE_FIRST_PAGE_MS,
  INVITE_NUDGE_KEY,
  inviteNudgeMayAsk,
  inviteNudgeSnoozeUntil,
  type InviteFinding,
} from '@/lib/invite-nudge';
import { getPlatformName, isNamedPlatform } from '@/lib/traffic-platforms';
import { useBrandStore } from '@/stores/use-brand-store';

/** Asked once per browser session and brand: the server read is the same until then. */
const askedKey = (brandId: string) => `ansvisor.invite-nudge.asked:${brandId}`;

function askedThisSession(brandId: string): boolean {
  try {
    return window.sessionStorage.getItem(askedKey(brandId)) === '1';
  } catch {
    return false;
  }
}

function markAsked(brandId: string) {
  try {
    window.sessionStorage.setItem(askedKey(brandId), '1');
  } catch {
    // Private mode: asked again on the next page load, which the hide still stops.
  }
}

/**
 * "Share this with a teammate" (#3809, lib/invite-nudge.ts): a small popup,
 * once, after the workspace's first real finding, that invites a colleague
 * by e-mail through the member invite. Only for an Admin or a Manager, never
 * read-only or on the demo brand (the server checks it all again), and never
 * on the first page opened: asked for once someone moves to another page or
 * stays a while. Not now, Esc or a click outside keep the 14-day snooze;
 * the × or Don't show again hide it for good.
 */
export function InviteNudge() {
  const t = useTranslations('inviteNudge');
  const tTeamErrors = useTranslations('settings.teamErrors');
  const serverError = useServerErrorText();
  const caughtError = useCaughtErrorText();
  const { role } = useContext(RoleContext);
  const { isDemo } = useDemoBrand();
  const { isLocked } = useUpgradeGate();
  const brandId = useBrandStore((s) => s.activeBrandId);
  const pathname = usePathname();

  const pagesSeen = useRef(new Set<string>());
  const [stayedLong, setStayedLong] = useState(false);
  const [finding, setFinding] = useState<{ brandId: string; finding: InviteFinding } | null>(null);
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [sending, setSending] = useState(false);
  const [inviteLink, setInviteLink] = useState<string | null>(null);

  const mayInvite = role === 'admin' || role === 'manager';
  const eligible = mayInvite && !isDemo && !isLocked && brandId !== null;

  useEffect(() => {
    const timer = window.setTimeout(() => setStayedLong(true), INVITE_NUDGE_FIRST_PAGE_MS);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    pagesSeen.current.add(pathname);
  }, [pathname]);

  useEffect(() => {
    if (!eligible || !brandId || finding) return;
    if (!inviteNudgeMayAsk(pagesSeen.current.size, stayedLong ? INVITE_NUDGE_FIRST_PAGE_MS : 0)) {
      return;
    }
    if (askedThisSession(brandId)) return;
    markAsked(brandId);
    let cancelled = false;
    void readInviteNudge(brandId).then((found) => {
      if (cancelled || !found) return;
      // Another brand was picked meanwhile: its own turn comes.
      if (useBrandStore.getState().activeBrandId !== brandId) return;
      setFinding({ brandId, finding: found });
      setOpen(true);
      // Shown once: it stays away for the snooze unless it is answered.
      void hideCard(brandId, INVITE_NUDGE_KEY, inviteNudgeSnoozeUntil(new Date()));
    });
    return () => {
      cancelled = true;
    };
  }, [eligible, brandId, pathname, stayedLong, finding]);

  if (!finding) return null;

  function close() {
    setOpen(false);
  }

  function hideForGood() {
    if (finding) void hideCard(finding.brandId, INVITE_NUDGE_KEY, null);
    setOpen(false);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!finding) return;
    if (!email.trim()) {
      toast.error(t('emailRequired'));
      return;
    }
    setSending(true);
    try {
      const result = await inviteFromNudge(finding.brandId, email.trim());
      if ('error' in result) {
        toast.error(
          result.code && result.code !== 'not_found'
            ? tTeamErrors(result.code)
            : serverError(result, result.error),
        );
        return;
      }
      void hideCard(finding.brandId, INVITE_NUDGE_KEY, null);
      if (result.emailSent) {
        toast.success(t('sent'));
        setOpen(false);
      } else {
        setInviteLink(result.inviteLink);
      }
    } catch (error) {
      toast.error(caughtError(error, t('failed')));
    } finally {
      setSending(false);
    }
  }

  async function copyLink() {
    if (!inviteLink) return;
    await navigator.clipboard.writeText(inviteLink).catch(() => {});
    toast.success(t('linkCopied'));
  }

  const found = finding.finding;
  const title =
    found.kind === 'rival'
      ? t('rivalTitle', { rival: found.rival, count: found.prompts })
      : found.kind === 'lost'
        ? t('lostTitle', { count: found.prompts })
        : found.platform && isNamedPlatform(found.platform)
          ? t('visitTitle', { platform: getPlatformName(found.platform) })
          : t('visitTitleUnnamed');

  return (
    <Dialog
      open={open}
      onOpenChange={(next, details) => {
        if (next) setOpen(true);
        // The × hides it for good; Esc and a click outside are Not now.
        else if (details?.reason === 'close-press') hideForGood();
        else close();
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{t('share')}</DialogDescription>
        </DialogHeader>
        {inviteLink ? (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">{t('noEmail')}</p>
            <div className="flex items-center gap-2">
              <Input
                readOnly
                value={inviteLink}
                aria-label={t('link')}
                className="ph-no-capture flex-1 text-xs"
              />
              <Button variant="outline" size="sm" onClick={copyLink} aria-label={t('copy')}>
                <Copy className="h-4 w-4" />
              </Button>
            </div>
            <DialogFooter>
              <Button onClick={close}>{t('done')}</Button>
            </DialogFooter>
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="invite-nudge-email">{t('email')}</Label>
              <div className="flex gap-2">
                <Input
                  id="invite-nudge-email"
                  type="email"
                  autoComplete="off"
                  placeholder={t('emailPlaceholder')}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  disabled={sending}
                  className="ph-no-capture min-w-0 flex-1"
                />
                <Button type="submit" disabled={sending} className="shrink-0">
                  <UserPlus className="me-1.5 h-4 w-4" />
                  {t('invite')}
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">{t('asAnalyst')}</p>
            </div>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={hideForGood} disabled={sending}>
                {t('never')}
              </Button>
              <Button type="button" variant="outline" onClick={close} disabled={sending}>
                {t('notNow')}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
