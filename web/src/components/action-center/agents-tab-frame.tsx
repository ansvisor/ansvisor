'use client';

import { useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { ActionCenterHeader } from './action-center-header';
import { ActionCenterTabs } from './action-center-tabs';
import { AgentsTabSlotContext } from './agents-tab-slot';

/**
 * Agent Center's pages as Action Center › Agents: the Action Center's title
 * with this tab's line under it, as every tab shows it (the redesign), and
 * the Action Center's tabs above them, at their own addresses
 * (/dashboard/agents and the pages under it), so links, menu access and
 * Chat's routes to them don't change. A page's own header actions (Agent
 * Center's Ask Chat to make one and New agent) land at the tabs' right
 * through AgentsTabActions.
 */
export function AgentsTabFrame({ children }: { children: ReactNode }) {
  const t = useTranslations('actionCenter.header');
  const tTabs = useTranslations('actionCenter.tabs');
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  return (
    <AgentsTabSlotContext.Provider value={slot}>
      <div className="space-y-6" data-frame="action-center">
        <ActionCenterHeader page={tTabs('agents')} subtitle={t('agentsSubtitle')} />
        <ActionCenterTabs
          actions={<div ref={setSlot} data-slot="agents-actions" className="contents" />}
        />
        <div>{children}</div>
      </div>
    </AgentsTabSlotContext.Provider>
  );
}
