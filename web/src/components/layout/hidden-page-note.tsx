'use client';

import { useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { EyeOff } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useMenuLayout } from '@/components/providers/menu-layout-provider';
import { dashboardNav } from '@/config/dashboard';
import { usePathname } from '@/i18n/navigation';
import {
  activeChildHref,
  CHAT_HREF,
  getDashboardNavLabel,
  isNavItemActive,
} from '@/lib/dashboard-navigation';
import { childRowId, showRow } from '@/lib/menu-layout';

/** On a page the person hid from their own menu: that it is, and a button that puts it back. */
export function HiddenPageNote() {
  const tNav = useTranslations('nav');
  const t = useTranslations('nav.arrange');
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const { layout, change } = useMenuLayout();
  if (layout.hidden.length === 0) return null;
  const item = dashboardNav
    .flatMap((group) => group.items)
    .find((each) => each.href !== CHAT_HREF && isNavItemActive(each, pathname));
  if (!item) return null;
  const current = activeChildHref(item.children ?? [], pathname, search);
  const child = item.children?.find((each) => each.href === current);
  const rows = [item.href, ...(child ? [childRowId(item, child)] : [])].filter((row) =>
    layout.hidden.includes(row),
  );
  if (rows.length === 0) return null;
  const label = getDashboardNavLabel(
    child && rows.includes(childRowId(item, child)) ? child.title : item.title,
    tNav,
  );
  return (
    <div
      data-slot="hidden-page-note"
      className="flex items-center gap-2 border-b bg-card px-4 py-1.5 text-[13px]"
    >
      <EyeOff className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      <p className="min-w-0 flex-1">{t('pageHidden')}</p>
      <Button
        size="sm"
        variant="outline"
        className="shrink-0"
        onClick={() => change(rows.reduce(showRow, layout), t('shownNow', { label }))}
      >
        {t('show')}
      </Button>
    </div>
  );
}
