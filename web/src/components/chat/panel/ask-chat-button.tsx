'use client';

import { useTranslations } from 'next-intl';
import { Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { usePathname } from '@/i18n/navigation';
import { cn } from '@/lib/utils';
import { shortcutLabel, useIsMac } from '../chat-shortcuts';
import { useChatPanel } from './chat-panel-context';

/**
 * "Ask Chat" at the top right of every app page's header (CHAT-01 item 13,
 * mockup `#s-panel-app` `.askbtn`): opens and closes the side panel, with
 * its key beside it, filled dark while the panel is open. Nothing where the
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
  if (!panel?.available) return null;
  const hero = !panel.open && TODAY_PATH.test(pathname ?? '');
  const filled = panel.open || hero;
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
      className={cn('shrink-0', className)}
    >
      <Sparkles aria-hidden />
      {t('askChat')}
      <kbd
        className={cn(
          'ms-0.5 rounded-[4px] border px-1 font-sans text-[11px] font-normal',
          filled
            ? 'border-primary-foreground/30 text-primary-foreground/80'
            : 'text-muted-foreground',
        )}
      >
        {keys}
      </kbd>
    </Button>
  );
}
