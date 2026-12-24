'use client';

import { useTranslations } from 'next-intl';
import { Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useBrandShine } from '@/hooks/use-brand-shine';
import { usePathname } from '@/i18n/navigation';
import { cn } from '@/lib/utils';
import { shortcutLabel, useIsMac } from '../chat-shortcuts';
import { useChatPanel } from './chat-panel-context';

/**
 * "Ask Chat" at the top right of every app page's header (CHAT-01 item 13,
 * mockup `#s-panel-app` `.askbtn`): opens and closes the side panel, with
 * its key beside it, a soft gold tint while the panel is closed and filled
 * dark while it is open. Nothing where the
 * panel isn't: Chat's own routes, the Content Editor, the Chat flag off, or
 * the person turned Ask Chat on pages off. On Action Center › Today, where
 * asking Chat is the page's main job, it is the screen's one shining button
 * (`hero`) while the panel is closed.
 */

/** Today's page, where Ask Chat is the main button. */
const TODAY_PATH = /\/dashboard\/action-center(\/today)?\/?$/;
export function AskChatButton({ className }: { className?: string }) {
  const t = useTranslations('chatPanel');
  const panel = useChatPanel();
  const isMac = useIsMac();
  const pathname = usePathname();
  const hero = Boolean(panel?.available) && !panel?.open && TODAY_PATH.test(pathname ?? '');
  const filled = Boolean(panel?.open) || hero;
  // The brand's white light with gold edges crosses the tinted button when the
  // pointer comes onto it (only the pointer, never on its own).
  const { onPointerEnter, ...shine } = useBrandShine('ask-chat-button', !filled, false);
  if (!panel?.available) return null;
  const keys = shortcutLabel('panel', isMac);
  return (
    <Button
      type="button"
      data-action="panel.open"
      variant={panel.open ? 'default' : hero ? 'hero' : 'outline'}
      aria-pressed={panel.open}
      aria-controls="chat-side-panel"
      aria-keyshortcuts="Control+J Meta+J"
      onClick={panel.toggle}
      onPointerEnter={filled ? undefined : onPointerEnter}
      {...shine}
      className={cn(
        'shrink-0',
        // Closed on an ordinary page: a soft gold tint, so it stands out from
        // the header's plain outline buttons; the brand's light crosses it on hover.
        !filled &&
          'brand-shine border-gold/70 bg-gold/15 hover:bg-gold/20 dark:border-gold/40 dark:bg-gold/10 dark:hover:bg-gold/15',
        className,
      )}
    >
      <Sparkles aria-hidden className={cn(!filled && 'text-gold-foreground dark:text-gold')} />
      {t('askChat')}
      <kbd
        className={cn(
          'ms-0.5 rounded-[4px] border px-1 font-sans text-[11px] font-normal',
          filled
            ? 'border-primary-foreground/30 text-primary-foreground/80'
            : 'border-gold/60 text-gold-foreground dark:border-gold/40 dark:text-gold',
        )}
      >
        {keys}
      </kbd>
    </Button>
  );
}
