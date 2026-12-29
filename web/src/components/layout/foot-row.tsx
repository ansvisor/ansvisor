'use client';

import { ConnectAiAppsItem } from '@/components/connect-ai-apps/connect-ai-apps-item';
import { FootNavLink, IntegrationsNavLink } from '@/components/layout/foot-nav-link';
import { CHAT_FOOT_ITEM, INTEGRATIONS_FOOT_ITEM } from '@/lib/dashboard-navigation';
import { GUIDE_NAV_ITEM } from '@/lib/guide-nav';

/** One row of the menu's foot by its name in the person's layout: Guide, Chat, Integrations or MCP. */
export function FootRow({
  id,
  compact,
  onNavigate,
  className,
}: {
  id: string;
  compact?: boolean;
  /** Also called on click: the phone's menu closes. */
  onNavigate?: () => void;
  className?: string;
}) {
  const props = { compact, onNavigate, className };
  if (id === GUIDE_NAV_ITEM.href) return <FootNavLink item={GUIDE_NAV_ITEM} highlight {...props} />;
  if (id === CHAT_FOOT_ITEM.href) return <FootNavLink item={CHAT_FOOT_ITEM} {...props} />;
  if (id === INTEGRATIONS_FOOT_ITEM.href) return <IntegrationsNavLink {...props} />;
  return <ConnectAiAppsItem compact={compact} onOpen={onNavigate} className={className} />;
}
