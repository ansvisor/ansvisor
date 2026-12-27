import { CirclePlay } from 'lucide-react';
import type { NavItem } from '@/config/dashboard';

/**
 * Guide, first at the menu's foot, above Chat and MCP (the owner, 27 Dec
 * 2026: someone new must be sure how to use the product before anything
 * else). Its icon says there are clips to watch. It is always there: not a section menu access hides, so not in
 * dashboardNav.
 */
export const GUIDE_NAV_ITEM: NavItem = {
  title: 'Guide',
  href: '/dashboard/guide',
  icon: CirclePlay,
};
