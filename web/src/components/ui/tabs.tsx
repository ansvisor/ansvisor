'use client';

import { Tabs as TabsPrimitive } from '@base-ui/react/tabs';
import { cva, type VariantProps } from 'class-variance-authority';

import { cn } from '@/lib/utils';

function Tabs({ className, orientation = 'horizontal', ...props }: TabsPrimitive.Root.Props) {
  return (
    <TabsPrimitive.Root
      data-slot="tabs"
      data-orientation={orientation}
      className={cn('group/tabs flex gap-2 data-horizontal:flex-col', className)}
      {...props}
    />
  );
}

const tabsListVariants = cva(
  'group/tabs-list inline-flex w-fit items-center justify-center rounded-lg p-[3px] text-muted-foreground group-data-horizontal/tabs:h-8 group-data-vertical/tabs:h-fit group-data-vertical/tabs:flex-col data-[variant=line]:rounded-none',
  {
    variants: {
      variant: {
        // Light: no band, like the menu; the picked tab is a white chip with a soft
        // edge, so it shows on the stone page and on a white card (owner, 6 Dec 2026).
        default: 'bg-transparent dark:bg-muted',
        line: 'gap-1 bg-transparent',
        // An area's page tabs (components/layout/area-tabs.ts): no frame, a soft fill on the tab shown.
        area: 'gap-1 bg-transparent p-0 group-data-horizontal/tabs:h-auto',
        // A tab's own views under the area tabs (Mentions' Summary / Answers / Perception,
        // Products' views): taller, roomier and the one shown stands out, in the brand's gold (owner, 30 Nov and 29 Dec 2026).
        sub: 'gap-1 bg-transparent p-1 group-data-horizontal/tabs:h-9 dark:bg-muted',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  },
);

function TabsList({
  className,
  variant = 'default',
  ...props
}: TabsPrimitive.List.Props & VariantProps<typeof tabsListVariants>) {
  return (
    <TabsPrimitive.List
      data-slot="tabs-list"
      data-variant={variant}
      className={cn(tabsListVariants({ variant }), className)}
      {...props}
    />
  );
}

function TabsTrigger({ className, ...props }: TabsPrimitive.Tab.Props) {
  return (
    <TabsPrimitive.Tab
      data-slot="tabs-trigger"
      className={cn(
        "relative inline-flex h-[calc(100%-1px)] flex-1 items-center justify-center gap-1.5 rounded-md border border-transparent px-1.5 py-0.5 text-sm font-medium whitespace-nowrap text-foreground/60 transition-all group-data-vertical/tabs:w-full group-data-vertical/tabs:justify-start hover:text-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-1 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50 dark:text-muted-foreground dark:hover:text-foreground dark:group-data-[variant=default]/tabs-list:data-active:shadow-sm group-data-[variant=line]/tabs-list:data-active:shadow-none [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        'group-data-[variant=line]/tabs-list:bg-transparent group-data-[variant=line]/tabs-list:data-active:bg-transparent dark:group-data-[variant=line]/tabs-list:data-active:border-transparent dark:group-data-[variant=line]/tabs-list:data-active:bg-transparent',
        'hover:bg-card/60 dark:hover:bg-transparent group-data-[variant=line]/tabs-list:hover:bg-transparent data-active:bg-card data-active:hover:bg-card data-active:shadow-[0_0_0_1px_rgb(28_26_23/8%),0_1px_2px_rgb(28_26_23/6%)] dark:data-active:shadow-none dark:data-active:hover:bg-input/30 data-active:text-foreground dark:data-active:border-input dark:data-active:bg-input/30 dark:data-active:text-foreground',
        'group-data-[variant=area]/tabs-list:flex-none group-data-[variant=area]/tabs-list:rounded-lg group-data-[variant=area]/tabs-list:px-3 group-data-[variant=area]/tabs-list:py-1.5 group-data-[variant=area]/tabs-list:text-[15px] group-data-[variant=area]/tabs-list:text-muted-foreground group-data-[variant=area]/tabs-list:hover:bg-card/60 dark:group-data-[variant=area]/tabs-list:hover:bg-muted/60 group-data-[variant=area]/tabs-list:data-active:border-transparent group-data-[variant=area]/tabs-list:data-active:bg-card group-data-[variant=area]/tabs-list:data-active:text-foreground group-data-[variant=area]/tabs-list:data-active:shadow-[inset_0_-2px_0_var(--gold),0_0_0_1px_rgb(28_26_23/6%)] dark:group-data-[variant=area]/tabs-list:data-active:shadow-none dark:group-data-[variant=area]/tabs-list:data-active:border-transparent dark:group-data-[variant=area]/tabs-list:data-active:bg-muted',
        // Only "line" shows the underline below. On an area row that scrolls sideways it
        // reached past the row, and Windows drew an up-down scrollbar beside the tabs.
        'group-data-[variant=area]/tabs-list:after:hidden',
        'group-data-[variant=sub]/tabs-list:flex-none group-data-[variant=sub]/tabs-list:px-3.5 group-data-[variant=sub]/tabs-list:text-[14px] group-data-[variant=sub]/tabs-list:data-active:bg-[color-mix(in_oklab,var(--gold)_26%,var(--card))] dark:group-data-[variant=sub]/tabs-list:data-active:bg-[color-mix(in_oklab,var(--gold)_26%,var(--card))] group-data-[variant=sub]/tabs-list:data-active:shadow-[0_0_0_1px_var(--gold)] dark:group-data-[variant=sub]/tabs-list:data-active:shadow-[0_0_0_1px_var(--gold)] group-data-[variant=sub]/tabs-list:data-active:hover:bg-[color-mix(in_oklab,var(--gold)_26%,var(--card))] dark:group-data-[variant=sub]/tabs-list:data-active:hover:bg-[color-mix(in_oklab,var(--gold)_26%,var(--card))] dark:group-data-[variant=sub]/tabs-list:data-active:border-transparent',
        'after:absolute after:bg-foreground after:opacity-0 after:transition-opacity group-data-horizontal/tabs:after:inset-x-0 group-data-horizontal/tabs:after:bottom-[-5px] group-data-horizontal/tabs:after:h-0.5 group-data-vertical/tabs:after:inset-y-0 group-data-vertical/tabs:after:-end-1 group-data-vertical/tabs:after:w-0.5 group-data-[variant=line]/tabs-list:data-active:after:opacity-100',
        className,
      )}
      {...props}
    />
  );
}

function TabsContent({ className, ...props }: TabsPrimitive.Panel.Props) {
  return (
    <TabsPrimitive.Panel
      data-slot="tabs-content"
      className={cn('flex-1 text-sm outline-none', className)}
      {...props}
    />
  );
}

export { Tabs, TabsList, TabsTrigger, TabsContent, tabsListVariants };
