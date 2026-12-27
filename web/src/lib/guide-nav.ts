import { BookOpen } from 'lucide-react';
import type { NavItem } from '@/config/dashboard';

/**
 * Guide, first at the menu's foot, above Reports and MCP (the owner, 27 Dec
 * 2026: someone new must be sure how to use the product before anything
 * else). It is always there: not a section menu access hides, so not in
 * dashboardNav.
 */
export const GUIDE_NAV_ITEM: NavItem = {
  title: 'Guide',
  href: '/dashboard/guide',
  icon: BookOpen,
};
