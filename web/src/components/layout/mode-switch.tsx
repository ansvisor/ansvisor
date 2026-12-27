'use client';

import { useTranslations } from 'next-intl';
import { LayoutGrid, Sparkles } from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { CHAT_AGENTIC_HREF } from '@/lib/dashboard-navigation';
import { cn } from '@/lib/utils';
import { HeaderIconAction } from '@/components/layout/header-icon-action';
import { NAV_ACTIVE_FILL } from './nav-item-classes';

/**
 * Workspace and Chat, the two modes (the redesign): two icons, each named on
 * hover with what it is for. Workspace comes first, as it is where Ansvisor first opens: Last
 * used (Open Ansvisor in, DEFAULT_OPEN_IN) opens it until the person has been
 * in Chat, and a pick of Workspace always does. Workspace opens the
 * person's home among the areas; Chat opens Chat Home. On Settings neither is
 * shown as current: Settings' menu is in their place.
 */
export function ModeSwitch({
  current,
  vertical = false,
  onNavigate,
}: {
  current: 'chat' | 'workspace' | null;
  vertical?: boolean;
  /** Called when a mode is picked (the mobile menu closes). */
  onNavigate?: () => void;
}) {
  const t = useTranslations('nav');
  const modes = [
    {
      key: 'workspace',
      href: '/dashboard',
      icon: LayoutGrid,
      label: t('modeWorkspace'),
      hint: t('modeWorkspaceHint'),
      active: current === 'workspace',
    },
    {
      key: 'chat',
      href: CHAT_AGENTIC_HREF,
      icon: Sparkles,
      label: t('modeChat'),
      hint: t('modeChatHint'),
      active: current === 'chat',
    },
  ];
  return (
    <div
      role="group"
      aria-label={t('modes')}
      className={cn(
        // No tray: each mode is a plain icon, the chosen one marked as the
        // menu marks its page (owner, 2026-12-02).
        'flex shrink-0 items-center gap-0.5',
        vertical && 'flex-col',
      )}
    >
      {modes.map(({ key, href, icon: Icon, label, hint, active }) => (
        <HeaderIconAction key={key} label={label} hint={hint}>
          <Link
            href={href}
            prefetch={false}
            data-mode={key}
            onClick={onNavigate}
            aria-label={label}
            aria-current={active ? 'true' : undefined}
            className={cn(
              'flex h-7 w-7 items-center justify-center rounded-md transition-colors focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none',
              active
                ? NAV_ACTIVE_FILL
                : 'text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground',
            )}
          >
            <Icon className="h-4 w-4" />
          </Link>
        </HeaderIconAction>
      ))}
    </div>
  );
}
