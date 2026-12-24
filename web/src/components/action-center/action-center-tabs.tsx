'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { Check } from 'lucide-react';
import { Link, usePathname } from '@/i18n/navigation';
import { TabDot, useTabDots } from '@/components/layout/tab-dots';
import { AREA_TABS, areaTabClass } from '@/components/layout/area-tabs';
import {
  ACTION_CENTER_TABS,
  AGENTS_SECTION,
  actionCenterTabOf,
  agentsWaitingOn,
  type ActionCenterTabKey,
} from '@/lib/action-center/tabs';
import type { AgentListItem } from '@/lib/chat/agents';
import { useChatAgentic } from '@/components/providers/chat-agentic-provider';
import { useHiddenMenuSections } from '@/components/providers/menu-access-provider';
import { useFeatureGate } from '@/hooks/use-feature-gate';
import { useBrandStore } from '@/stores/use-brand-store';
import { orderTabs, usePlaybookDone } from '@/lib/playbooks/done-tab';
import { FirstRunNote } from './first-run-note';

/** The last count read, shown at once on the next page while it is read again. */
let lastAgentsWaiting = 0;

/**
 * The Action Center's section nav: Playbook | Today | Actions | Signals | Agents |
 * History, each a page of its own, so each is linkable and the browser's
 * back button works across them. History is the tab on
 * KPIs, one of its views; Needs review is reached from Today. Agents is
 * Agent Center, there only with the new Chat on, a plan with agents and its
 * section on the person's menu (menu access). Actions and Signals carry no
 * count: a number that differed from their lists' read as wrong, and the
 * menu's dots say when something is new or waiting. Agents counts the
 * person's agents whose newest run waits on them, as Agents › Your agents
 * shows them: best-effort, read on each page change, a failed read showing
 * nothing. A plain number inside the tab, beside its name, as Prompts' tabs
 * show theirs (owner, 12 Dec 2026: over the tab's corner it read as spilling
 * out of it); the last one read shows at once on the next page, so the row
 * moves at most on the first. The menu's green and yellow dots keep their
 * colours to themselves. The first run's note sits under
 * it while a new brand's first analysis goes on. A playbook with every step
 * done moves to the row's end with a tick (lib/playbooks/done-tab.ts).
 *
 * `actions` sit at the row's right (the redesign's header): the page's date
 * range, its secondary actions as icons named on hover, and at most one word
 * button.
 */
export function ActionCenterTabs({ actions }: { actions?: ReactNode } = {}) {
  const pathname = usePathname();
  // The menu's dot for each tab (Actions' yellow, Agents' red), as its submenu showed it.
  const dots = useTabDots();
  const t = useTranslations('actionCenter.tabs');
  const chatAgentic = useChatAgentic();
  const { canUse } = useFeatureGate();
  const hiddenSections = useHiddenMenuSections();
  const agentsOn = chatAgentic && canUse('ai_agent') && !hiddenSections.has(AGENTS_SECTION);

  // The person's agents, as Agents › Your agents lists them: those whose run waits on them.
  const [agentsWaiting, setAgentsWaiting] = useState(lastAgentsWaiting);
  useEffect(() => {
    if (!agentsOn) return;
    let cancelled = false;
    fetch('/api/chat/agents?view=mine', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((body: { ok?: boolean; agents?: AgentListItem[] } | null) =>
        body?.ok && Array.isArray(body.agents) ? agentsWaitingOn(body.agents) : 0,
      )
      .catch(() => 0)
      .then((waiting) => {
        lastAgentsWaiting = waiting;
        if (!cancelled) setAgentsWaiting(waiting);
      });
    return () => {
      cancelled = true;
    };
  }, [agentsOn, pathname]);

  const counts: Partial<Record<ActionCenterTabKey, number>> = {
    agents: agentsOn ? agentsWaiting : 0,
  };
  const brandId = useBrandStore((s) => s.activeBrandId);
  const playbookDone = usePlaybookDone(brandId);
  const current = actionCenterTabOf(pathname);
  const tabs = orderTabs(
    ACTION_CENTER_TABS.filter((tab) => tab.key !== 'agents' || agentsOn),
    playbookDone,
  );

  const nav = (
    <nav className={AREA_TABS} aria-label={t('label')}>
      {tabs.map((tab) => {
        const isActive = tab.key === current;
        const counted = tab.key in counts;
        const count = counts[tab.key] ?? 0;
        return (
          <Link
            key={tab.key}
            href={tab.href}
            aria-current={isActive ? 'page' : undefined}
            className={areaTabClass(isActive)}
          >
            {t(tab.key)}
            {tab.key === 'playbook' && playbookDone && (
              <Check
                data-playbook-done
                aria-label={t('playbookDone')}
                className="ms-1 h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400"
              />
            )}
            {counted && count > 0 && (
              <span
                data-count={tab.key}
                className="text-xs font-normal tabular-nums text-muted-foreground"
              >
                {count}
              </span>
            )}
            <TabDot dot={dots.dotOf(tab.href)} />
          </Link>
        );
      })}
    </nav>
  );

  return (
    <>
      {actions ? (
        <div
          data-slot="action-center-tabs-row"
          className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2"
        >
          <div className="min-w-0 max-w-full">{nav}</div>
          <div
            data-slot="action-center-actions"
            className="flex shrink-0 flex-wrap items-center gap-1"
          >
            {actions}
          </div>
        </div>
      ) : (
        nav
      )}
      {/* Under the tabs on every section: they all fill in from the first run. */}
      <FirstRunNote />
    </>
  );
}
