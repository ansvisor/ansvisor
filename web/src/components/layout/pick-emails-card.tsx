'use client';

import { useCallback, useSyncExternalStore } from 'react';
import { useTranslations } from 'next-intl';
import { Mail, X } from 'lucide-react';
import { Button, buttonVariants } from '@/components/ui/button';
import { Link } from '@/i18n/navigation';

/** Settings › Notifications, where the e-mails are picked. */
export const PICK_EMAILS_HREF = '/dashboard/settings?tab=notifications';

const dismissKey = (userId: string) => `pick-emails-dismissed:${userId}`;

/** Fires when this tab dismisses the card; `storage` covers the other tabs. */
const DISMISSED_EVENT = 'pick-emails-dismissed';

function subscribe(onChange: () => void) {
  window.addEventListener('storage', onChange);
  window.addEventListener(DISMISSED_EVENT, onChange);
  return () => {
    window.removeEventListener('storage', onChange);
    window.removeEventListener(DISMISSED_EVENT, onChange);
  };
}

function readDismissed(userId: string): boolean {
  try {
    return window.localStorage.getItem(dismissKey(userId)) !== null;
  } catch {
    // Private mode: shown, and dismissed until the page is opened again.
    return false;
  }
}

/**
 * "Pick the e-mails you want": a one-line card across the top of the
 * dashboard for someone who has saved no e-mail choice, whose optional
 * e-mails are all off (owner 2026-12-25, #3817), with the way to Settings ›
 * Notifications. Dismissed for good in this browser by its X or by following
 * the link, and gone once they save. Hidden on the server's render, so a
 * dismissed card never flashes.
 */
export function PickEmailsCard({ userId, show }: { userId: string; show: boolean }) {
  const t = useTranslations('pickEmails');
  const dismissed = useSyncExternalStore(
    subscribe,
    () => readDismissed(userId),
    () => true,
  );

  const dismiss = useCallback(() => {
    try {
      window.localStorage.setItem(dismissKey(userId), new Date().toISOString());
    } catch {
      // Private mode: it stays up until the page is opened again.
    }
    window.dispatchEvent(new Event(DISMISSED_EVENT));
  }, [userId]);

  if (!show || dismissed) return null;

  return (
    <div
      role="status"
      data-slot="pick-emails-card"
      className="flex items-center gap-3 border-b bg-card px-4 py-1.5 text-sm"
    >
      <Mail className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
      <p className="min-w-0 flex-1 truncate text-muted-foreground">{t('text')}</p>
      <Link
        href={PICK_EMAILS_HREF}
        onClick={dismiss}
        data-action="pick-emails.open"
        className={buttonVariants({ variant: 'outline', size: 'sm', className: 'h-7 shrink-0' })}
      >
        {t('open')}
      </Link>
      <Button
        variant="ghost"
        size="icon-sm"
        className="shrink-0"
        onClick={dismiss}
        aria-label={t('dismiss')}
      >
        <X className="h-4 w-4" />
      </Button>
    </div>
  );
}
