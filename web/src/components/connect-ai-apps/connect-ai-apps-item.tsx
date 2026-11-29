'use client';

import { useTranslations } from 'next-intl';
import { Plug } from 'lucide-react';
import { NavIcon } from '@/components/layout/nav-icon';
import { McpTag } from '@/components/connect-ai-apps/connect-ai-apps-dialog';
import { useConnectAiAppsStore } from '@/stores/use-connect-ai-apps-store';
import { cn } from '@/lib/utils';

/**
 * "Connect AI apps" with its MCP tag, right under Chat on the sidebar and the
 * phone's menu. Not a page: it opens the Connect AI apps window over the page
 * the person is on. It looks and hovers like the menu's links (today's gray,
 * the owner's call of 29 Nov), and the arrow keys reach it as one of them.
 */
export function ConnectAiAppsItem({
  compact = false,
  onOpen,
  className,
}: {
  /** Icons only: the collapsed sidebar. Its name is the tooltip. */
  compact?: boolean;
  /** Also called on click: the phone's menu closes behind the window. */
  onOpen?: () => void;
  className?: string;
}) {
  const t = useTranslations('connectAiApps');
  const setOpen = useConnectAiAppsStore((s) => s.setOpen);
  const name = t('menuLabel');
  return (
    <button
      type="button"
      data-nav-item="link"
      data-action="connect-ai-apps.open"
      aria-haspopup="dialog"
      aria-label={compact ? `${name} (${t('mcpTag')})` : undefined}
      title={compact ? `${name} · ${t('mcpTag')}` : undefined}
      onClick={() => {
        onOpen?.();
        setOpen(true);
      }}
      className={cn(
        'flex w-full items-center gap-3 rounded-md px-2 py-1.5 text-start text-[13px] font-medium text-muted-foreground outline-none transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 focus-visible:ring-ring/50',
        compact && 'justify-center',
        className,
      )}
    >
      <NavIcon icon={Plug} />
      {!compact && (
        <>
          <span className="flex-1 truncate">{name}</span>
          <McpTag />
        </>
      )}
    </button>
  );
}
