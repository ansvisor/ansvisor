import { cn } from '@/lib/utils';

/**
 * An area's page tabs, in the redesign's style (after Resend's): no frame and
 * no underline, room around each tab, a soft fill on the tab shown. One
 * place for it: SectionTabs, the Action Center's, Visibility's and Prompts'
 * tabs, and TabsList's variant "area" all draw from here.
 */
export const AREA_TABS = 'flex flex-wrap items-center gap-1';

/** One tab's look: shown, or not (muted, filled softly on hover). */
export function areaTabClass(active: boolean, className?: string) {
  return cn(
    'relative inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-[15px] font-medium whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none',
    active
      ? 'bg-muted text-foreground'
      : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground',
    className,
  );
}
