'use client';

import { useTranslations } from 'next-intl';
import {
  ArrowRight,
  BarChart3,
  Gauge,
  Link2,
  MessageCircle,
  PenLine,
  Target,
  type LucideIcon,
} from 'lucide-react';
import { useHiddenMenuSections } from '@/components/providers/menu-access-provider';

const ROW = 'flex w-full items-center gap-2.5 rounded-lg border px-2.5 py-2 text-start';

function RowText({ icon: Icon, name, hint }: { icon: LucideIcon; name: string; hint: string }) {
  return (
    <>
      <Icon className="size-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="block font-medium text-foreground">{name}</span>
        <span className="block text-xs">{hint}</span>
      </span>
    </>
  );
}

const TABS = [
  { key: 'overview', section: null, icon: BarChart3 },
  { key: 'mentions', section: 'mentions', icon: MessageCircle },
  { key: 'citations', section: 'citations', icon: Link2 },
] as const;

/** Visibility's tabs, a line each: what each one answers. */
export function TabRows() {
  const t = useTranslations('onboardingGuide.tabs');
  const tTabs = useTranslations('brandVisibility.tabs');
  const hidden = useHiddenMenuSections();
  return (
    <ul className="mt-2 space-y-1.5">
      {TABS.filter(({ section }) => !section || !hidden.has(section)).map(({ key, icon }) => (
        <li key={key} className={ROW}>
          <RowText icon={icon} name={tTabs(key)} hint={t(key)} />
        </li>
      ))}
    </ul>
  );
}

/** Where the work is done, the Action Center first. */
const WORK = [
  { key: 'actionCenter', section: 'action-center', icon: Target, href: '/dashboard/action-center' },
  { key: 'content', section: 'content', icon: PenLine, href: '/dashboard/content' },
  { key: 'audit', section: 'audit', icon: Gauge, href: '/dashboard/audit' },
] as const;

/** The areas of WORK that are on this person's menu. */
export function useWorkAreas() {
  const hidden = useHiddenMenuSections();
  return WORK.filter((area) => !hidden.has(area.section));
}

/** From the results to the work: pick an area, and its page opens. */
export function WorkRows({ onPick }: { onPick: (href: string) => void }) {
  const t = useTranslations('onboardingGuide.execution');
  const tNav = useTranslations('nav');
  return (
    <div className="mt-2 space-y-1.5">
      {useWorkAreas().map(({ key, icon, href }) => (
        <button
          key={key}
          type="button"
          onClick={() => onPick(href)}
          className={`${ROW} transition-colors outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring`}
        >
          <RowText icon={icon} name={tNav(key)} hint={t(key)} />
          <ArrowRight className="size-3.5 shrink-0 rtl:rotate-180" aria-hidden />
        </button>
      ))}
    </div>
  );
}
