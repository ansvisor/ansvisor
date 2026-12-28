'use client';

import { useEffect } from 'react';
import { useTranslations } from 'next-intl';
import { Plug } from 'lucide-react';
import { NavIcon } from '@/components/layout/nav-icon';
import { FOOT_ROW } from '@/components/layout/nav-item-classes';
import { useConnectAiAppsStore } from '@/stores/use-connect-ai-apps-store';
import { cn } from '@/lib/utils';

/**
 * "MCP", right under Integrations on the sidebar and the
 * phone's menu. Not a page: it opens the Connect AI apps window over the page
 * the person is on. It looks and hovers like the menu's links (today's gray,
 * the owner's call of 29 Nov), and the arrow keys reach it as one of them.
 * With apps connected it says how many ("2 connected") in place of its MCP
 * tag, read when the menu mounts and again whenever the window closes.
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
  const open = useConnectAiAppsStore((s) => s.open);
  const connected = useConnectAiAppsStore((s) => s.connected);
  const refreshConnected = useConnectAiAppsStore((s) => s.refreshConnected);
  useEffect(() => {
    if (!open) void refreshConnected();
  }, [open, refreshConnected]);
  // "MCP", as people call it (the owner's call). What it does, "Connect AI
  // apps", is in its accessible name and the window's title, not a tooltip:
  // like the menu's links it has one only when collapsed to its icon, since a
  // tooltip over the full menu covers it (the owner's call of 29 Nov).
  const name = t('menuLabel');
  const hint = t('title');
  const count = connected ? t('connectedCount', { count: connected }) : null;
  const described = count ? `${name}, ${hint} (${count})` : `${name}, ${hint}`;
  return (
    <button
      type="button"
      data-nav-item="link"
      data-action="connect-ai-apps.open"
      aria-haspopup="dialog"
      aria-label={described}
      title={compact ? (count ? `${name} (${count})` : name) : undefined}
      onClick={() => {
        onOpen?.();
        setOpen(true);
      }}
      className={cn(
        FOOT_ROW,
        'flex w-full items-center gap-3 rounded-md px-2 py-1.5 text-start text-[13px] font-medium text-muted-foreground outline-none transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 focus-visible:ring-ring/50',
        compact && 'justify-center',
        className,
      )}
    >
      <NavIcon icon={Plug} />
      {!compact && (
        <>
          <span className="flex-1 truncate">{name}</span>
          {count && <span className="shrink-0 text-xs">{count}</span>}
        </>
      )}
    </button>
  );
}
