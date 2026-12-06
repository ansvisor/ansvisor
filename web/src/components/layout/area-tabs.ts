import { cn } from '@/lib/utils';

/**
 * An area's page tabs, in the redesign's style (after Resend's): no frame and
 * no underline, room around each tab, a soft fill on the tab shown. One
 * place for it: SectionTabs, the Action Center's, Visibility's and Prompts'
 * tabs, and TabsList's variant "area" all draw from here.
 */
export const AREA_TABS = 'flex flex-wrap items-center gap-1';

/**
 * The tab shown: in light mode a white card on the stone page with the
 * logo's gold under it (owner, 6 Dec 2026); dark mode keeps the soft fill.
 */
export const AREA_TAB_ON =
  'bg-card text-foreground shadow-[inset_0_-2px_0_var(--gold),0_0_0_1px_rgb(28_26_23/6%)] dark:bg-muted dark:shadow-none';

/** One tab's look: shown, or not (muted, filled softly on hover). */
export function areaTabClass(active: boolean, className?: string) {
  return cn(
    'relative inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-[15px] font-medium whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none',
    active
      ? AREA_TAB_ON
      : 'text-muted-foreground hover:bg-card/60 hover:text-foreground dark:hover:bg-muted/60',
    className,
  );
}
