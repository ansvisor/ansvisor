'use client';

import { useState, useSyncExternalStore, type ComponentType } from 'react';
import { useTranslations } from 'next-intl';
import {
  CirclePlay,
  ChartColumn,
  ChartLine,
  FileChartColumn,
  FileText,
  Gauge,
  Globe,
  Lock,
  PlayCircle,
  Target,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { NavGroupHeading } from '@/components/layout/nav-group-heading';
import {
  FOOT_HIGHLIGHT,
  NAV_ACTIVE,
  NAV_ACTIVE_PARENT,
  NAV_HOVER,
  NAV_ITEM,
} from '@/components/layout/nav-item-classes';
import { ThemeToggle } from '@/components/layout/theme-toggle';
import { buttonVariants } from '@/components/ui/button-variants';
import type { DemoPeriod, PublicDemoSnapshot } from '@/lib/public-demo/snapshot';
import { cn } from '@/lib/utils';
import { GuideDemoView } from './_guide';
import { DemoLockProvider, useDemoLock, type LockedThing } from './_lock';
import { DEMO_SECTIONS, DemoLogo, type DemoSection, type DemoViewProps } from './_parts';
import { ActionsView, CitationsView, CompetitorsView, PromptsView, VisibilityView } from './_views';

const VIEWS: Record<DemoSection, ComponentType<DemoViewProps>> = {
  visibility: VisibilityView,
  prompts: PromptsView,
  competitors: CompetitorsView,
  citations: CitationsView,
  actions: ActionsView,
  guide: GuideDemoView,
};

const subscribeToHash = (onChange: () => void) => {
  window.addEventListener('hashchange', onChange);
  return () => window.removeEventListener('hashchange', onChange);
};

/** The page the address names (/demo#prompts), so a link and the Back button work; else Visibility. */
function useSection(): DemoSection {
  const hash = useSyncExternalStore(
    subscribeToHash,
    () => window.location.hash.slice(1),
    () => '',
  );
  return DEMO_SECTIONS.find((s) => s === hash) ?? 'visibility';
}

function OpenItem({
  section,
  current,
  icon: Icon,
  label,
  parent,
  highlight = false,
}: {
  section: DemoSection;
  current: DemoSection;
  icon?: LucideIcon;
  label: string;
  /** An area's own line over its pages, one of which is shown. */
  parent?: boolean;
  /** Set apart in gold, as the app's menu has Guide. */
  highlight?: boolean;
}) {
  const active = section === current;
  return (
    <a
      href={`#${section}`}
      aria-current={active && !parent ? 'page' : undefined}
      className={cn(
        NAV_ITEM,
        parent ? NAV_ACTIVE_PARENT : active ? NAV_ACTIVE : cn('text-muted-foreground', NAV_HOVER),
        highlight && FOOT_HIGHLIGHT,
      )}
    >
      {Icon && <Icon className="size-4 shrink-0" aria-hidden />}
      {label}
    </a>
  );
}

function LockedItem({
  what,
  icon: Icon,
  label,
}: {
  what: LockedThing;
  icon?: LucideIcon;
  label: string;
}) {
  const lock = useDemoLock();
  return (
    <button
      type="button"
      onClick={() => lock(what)}
      className={cn(NAV_ITEM, NAV_HOVER, 'w-full cursor-pointer text-start text-muted-foreground')}
    >
      {Icon && <Icon className="size-4 shrink-0" aria-hidden />}
      <span className="min-w-0 flex-1">{label}</span>
      <Lock className="size-3 shrink-0 opacity-60" aria-hidden />
    </button>
  );
}

function Logo() {
  return (
    <>
      {/* eslint-disable-next-line @next/next/no-img-element -- the app's own SVG */}
      <img src="/logo_light_gold.svg" alt="Ansvisor" className="h-6 dark:hidden" />
      {/* eslint-disable-next-line @next/next/no-img-element -- the app's own SVG */}
      <img src="/logo_dark_gold.svg" alt="Ansvisor" className="hidden h-6 dark:block" />
    </>
  );
}

function DemoMenu({ snapshot, section }: { snapshot: PublicDemoSnapshot; section: DemoSection }) {
  const t = useTranslations('publicDemo');
  const tNav = useTranslations('nav');
  const inVisibility = section === 'visibility' || section === 'citations';
  return (
    <aside className="menu-surface hidden w-60 shrink-0 flex-col border-e bg-sidebar lg:flex">
      <div className="flex h-14 shrink-0 items-center justify-between border-b px-4">
        <Logo />
        <ThemeToggle />
      </div>
      <div className="flex items-center gap-2.5 border-b px-4 py-3">
        <DemoLogo src={snapshot.brand.logoUrl} />
        <span className="min-w-0">
          <span className="block truncate text-sm font-semibold">{snapshot.brand.name}</span>
          <span className="block text-[11px] text-muted-foreground">{t('brandNote')}</span>
        </span>
      </div>
      <nav className="min-h-0 flex-1 space-y-5 overflow-y-auto px-2 py-4" aria-label={t('menu')}>
        <div className="space-y-0.5">
          <NavGroupHeading
            group="Analytics"
            label={tNav('analytics')}
            hint={tNav('analyticsHint')}
            className="px-2"
          />
          <OpenItem
            section="visibility"
            current={section}
            icon={ChartColumn}
            label={tNav('insights')}
            parent={inVisibility}
          />
          <div className="ms-4 space-y-0.5 border-s ps-2">
            <OpenItem section="visibility" current={section} label={tNav('overview')} />
            <LockedItem what="mentions" label={tNav('mentions')} />
            <OpenItem section="citations" current={section} label={tNav('citations')} />
          </div>
          <OpenItem section="prompts" current={section} icon={Globe} label={tNav('prompts')} />
          <OpenItem
            section="competitors"
            current={section}
            icon={Users}
            label={tNav('competitors')}
          />
          <LockedItem what="traffic" icon={ChartLine} label={tNav('traffic')} />
          <LockedItem what="reports" icon={FileChartColumn} label={tNav('reports')} />
        </div>
        <div className="space-y-0.5">
          <NavGroupHeading
            group="Execution"
            label={tNav('execution')}
            hint={tNav('executionHint')}
            className="px-2"
          />
          <OpenItem
            section="actions"
            current={section}
            icon={Target}
            label={tNav('actionCenter')}
          />
          <LockedItem what="content" icon={FileText} label={tNav('content')} />
          <LockedItem what="audit" icon={Gauge} label={tNav('audit')} />
        </div>
      </nav>
      {/* At the menu's foot, as in the app. */}
      <div className="shrink-0 space-y-0.5 border-t px-2 py-2">
        <OpenItem
          section="guide"
          current={section}
          icon={CirclePlay}
          label={tNav('guide')}
          highlight
        />
      </div>
      {/* Side by side, or one over the other where a language needs the room. */}
      <div className="flex shrink-0 flex-wrap gap-2 border-t p-3">
        <Link
          href="/sign-in"
          className={buttonVariants({ variant: 'outline', className: 'flex-auto' })}
        >
          {t('signIn')}
        </Link>
        <Link href="/sign-up" className={buttonVariants({ className: 'flex-auto' })}>
          {t('startFree')}
        </Link>
      </div>
    </aside>
  );
}

/** Narrow screens: the logo and Sign in, then the open pages in one row that scrolls. */
function DemoMobileMenu({ section }: { section: DemoSection }) {
  const t = useTranslations('publicDemo');
  const tNav = useTranslations('nav');
  const labels: Record<DemoSection, string> = {
    visibility: tNav('insights'),
    prompts: tNav('prompts'),
    competitors: tNav('competitors'),
    citations: tNav('citations'),
    actions: tNav('actionCenter'),
    guide: tNav('guide'),
  };
  return (
    <div className="menu-surface shrink-0 border-b bg-sidebar lg:hidden">
      <div className="flex h-12 items-center gap-2 px-4">
        <Logo />
        <ThemeToggle className="ms-auto" />
        <Link href="/sign-in" className={buttonVariants({ variant: 'outline', size: 'sm' })}>
          {t('signIn')}
        </Link>
      </div>
      <nav className="flex gap-1 overflow-x-auto px-3 pb-2" aria-label={t('menu')}>
        {DEMO_SECTIONS.map((s) => (
          <a
            key={s}
            href={`#${s}`}
            aria-current={s === section ? 'page' : undefined}
            className={cn(
              NAV_ITEM,
              'shrink-0 whitespace-nowrap',
              s === section ? NAV_ACTIVE : 'text-muted-foreground',
            )}
          >
            {labels[s]}
          </a>
        ))}
      </nav>
    </div>
  );
}

/** The slim bar over every page: this is sample data, and yours is a sign-up away. */
function DemoBar({ brand }: { brand: string }) {
  const t = useTranslations('publicDemo');
  return (
    <div
      data-slot="public-demo-bar"
      className="flex shrink-0 items-center gap-2.5 border-b border-[#33302a] bg-[#1c1a17] px-4 py-2 text-[13px] text-[#f4f1ea] sm:px-6"
    >
      <PlayCircle className="size-4 shrink-0 text-gold" aria-hidden />
      <p className="min-w-0 flex-1">
        <strong className="font-semibold">{t('bar.sample')}</strong>{' '}
        <span className="hidden sm:inline">{t('bar.madeUp', { brand })} </span>
        {t('bar.yours')}
      </p>
      <Link
        href="/sign-up"
        className="glow-shine shrink-0 rounded-lg bg-[#f4f1ea] px-3.5 py-1.5 font-semibold text-[#1c1a17] hover:bg-[#f4f1ea]/90 focus-visible:ring-3 focus-visible:ring-gold/50 focus-visible:outline-none"
      >
        {t('startFree')}
      </Link>
    </div>
  );
}

/**
 * The public demo (#3839): the app's menu around some of its pages and the Guide, drawn from
 * the snapshot it is given. Pages change in the browser only; what the demo
 * doesn't do opens the sign-up dialog (DemoLockProvider).
 */
export function PublicDemo({ snapshot }: { snapshot: PublicDemoSnapshot }) {
  const section = useSection();
  const [period, setPeriod] = useState<DemoPeriod>(7);
  const View = VIEWS[section];
  return (
    <DemoLockProvider>
      <div className="flex h-dvh flex-col overflow-hidden bg-background lg:flex-row">
        <DemoMenu snapshot={snapshot} section={section} />
        <DemoMobileMenu section={section} />
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <DemoBar brand={snapshot.brand.name} />
          {/* A page of its own each, so the next one starts at its top. */}
          <main key={section} className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
            <div className="@container mx-auto max-w-7xl space-y-4">
              <View snapshot={snapshot} period={period} onPeriod={setPeriod} />
            </div>
          </main>
        </div>
      </div>
    </DemoLockProvider>
  );
}
