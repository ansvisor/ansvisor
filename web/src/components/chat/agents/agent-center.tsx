'use client';

import { useContext, useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Lock, Plus, Sparkles } from 'lucide-react';
import { AgentsTabActions } from '@/components/action-center/agents-tab-slot';
import { AskAdminButton } from '@/components/chat-access/ask-admin-button';
import { HeaderIconAction } from '@/components/layout/header-icon-action';
import { RoleContext } from '@/components/providers/role-provider';
import { buttonVariants } from '@/components/ui/button-variants';
import { Link } from '@/i18n/navigation';
import { track } from '@/lib/analytics';
import type { AgentPreset, PresetLock } from '@/lib/chat/agents/catalog';
import { writesAgents } from '@/lib/chat/agent-view';
import { composeHref } from '@/lib/chat/compose-param';
import { isDemoSelected } from '@/lib/demo/demo-brand';
import { cn } from '@/lib/utils';
import { useBrandStore } from '@/stores/use-brand-store';
import { useChatPageContext } from '@/components/chat/panel/chat-panel-context';
import type { ChatPageView } from '@/lib/chat/page-view';
import { AgentsList, type AgentsSummary } from './agents-list';
import { ChatMadeAgents } from './chat-made-agents';
import { useAgentWords } from './agent-words';
import { ReadyAgents } from './ready-agents';

/**
 * Action Center › Agents (CHAT-21 §B; AGENTS plan §1; mockup Agents.dc.html),
 * under the Action Center's header and tabs: no title or tabs of its own.
 * **Your agents** first, the brand on screen's agents that the person may
 * see (agents-list.tsx), with Mine · Workspace · Paused · Archived inside it
 * and beside it how many there are, archived ones left out, then that
 * brand's recurring work made in Chat (chat-made-agents.tsx). **Ready to
 * use** under it, the ready-to-use agents (ready-agents.tsx). Ask Chat to make one opens Chat with its box filled
 * (the person reads it and sends it); New agent stays, beside it. Both sit at
 * the Action Center tabs' right (the redesign's header): Ask Chat as an icon
 * named on hover, New agent the one word button. Analysts and Agency
 * partners read, with a line that says so and Ask your Admin.
 */

export function AgentCenter({
  locks = {},
  workAreas = [],
  presets,
  now: nowProp,
  timeZone,
}: {
  /** Ready presets whose mode the workspace's plan or Settings › Chat keeps closed. */
  locks?: Record<string, PresetLock>;
  /** The person's work areas: Ready to use puts the agents made for them first. */
  workAreas?: readonly string[];
  /** The ready-to-use agents as this install offers them (presetsOnInstall), from the server. */
  presets?: readonly AgentPreset[];
  now?: Date;
  timeZone?: string;
}) {
  const t = useTranslations('chatAgents.center');
  const tList = useTranslations('chatAgents.list');
  const tRoles = useTranslations('chatAccess.roleNames');
  const { role } = useContext(RoleContext);
  const writer = writesAgents(role);
  const [summary, setSummary] = useState<AgentsSummary | null>(null);
  const brandId = useBrandStore((s) => s.activeBrandId);
  // Before the brands load, no brand on screen isn't known to mean none.
  const brandKnown = useBrandStore((s) => s.loaded || s.activeBrandId !== null);
  // The demo brand's sample agents never count toward the plan (00475), which
  // the count's tip is about, so on the demo brand there is none.
  const demoSelected = useBrandStore(isDemoSelected);
  // The cards' triggers read the same on any clock: one for the page.
  const now = useMemo(() => nowProp ?? new Date(), [nowProp]);
  const words = useAgentWords(now, timeZone);

  const count = summary && !demoSelected && (
    <span
      data-slot="agents-count"
      title={tList('countTip', {
        total: summary.total,
        active: summary.active,
        limit: summary.activeLimit === null ? 'none' : String(summary.activeLimit),
      })}
      className="rounded-md bg-muted px-1.5 text-[11.5px] font-medium text-foreground/70 tabular-nums"
    >
      {summary.total}
    </span>
  );
  const readOnly = !writer && (
    <div
      role="note"
      data-slot="agents-read-only"
      className="mb-3 grid grid-cols-[16px_minmax(0,1fr)_auto] items-center gap-2.5 rounded-xl border bg-muted/50 px-3.5 py-2.5 text-[13px]"
    >
      <Lock className="size-4 text-muted-foreground" aria-hidden />
      <div className="min-w-0">
        <b className="font-semibold">{tList('readOnly.title', { role: tRoles(role) })}</b>
        <em className="ms-1.5 text-muted-foreground not-italic">{tList('readOnly.detail')}</em>
      </div>
      <AskAdminButton asked={tList('readOnly.asked')} ruleKind="role" />
    </div>
  );
  const ready = (
    <ReadyAgents
      locks={locks}
      writer={writer}
      words={words}
      workAreas={workAreas}
      presets={presets}
    />
  );
  // Chat's side panel sees the page (the owner's plan of 2026-11-16, step 9): Your agents' tab,
  // search and the agents listed, as the list hands them up.
  const tTabs = useTranslations('actionCenter.tabs');
  const [chatView, setChatView] = useState<ChatPageView | null>(null);
  useChatPageContext({ pageName: tTabs('agents'), view: chatView ?? {} });
  const yours = (
    <AgentsList now={nowProp} timeZone={timeZone} onSummary={setSummary} onChatView={setChatView} />
  );

  return (
    <div className="max-w-[1100px]" data-layout="action-center">
      {writer && (
        <AgentsTabActions>
          <HeaderIconAction label={t('askChat')} hint={t('askChatTip')}>
            <Link
              href={composeHref(t('askChatText'))}
              data-action="agents.askChat"
              aria-label={t('askChat')}
              onClick={() => track('agents_ask_chat_clicked')}
              className={cn(
                buttonVariants({ variant: 'ghost', size: 'icon' }),
                'text-muted-foreground',
              )}
            >
              <Sparkles aria-hidden />
            </Link>
          </HeaderIconAction>
          <Link
            href="/dashboard/agents/new"
            data-action="agents.new"
            className={cn(buttonVariants(), 'ms-1')}
          >
            <Plus aria-hidden />
            {tList('newAgent')}
          </Link>
        </AgentsTabActions>
      )}
      {readOnly}
      <section
        aria-labelledby="agent-center-yours-title"
        data-slot="agent-center-yours"
        className="mb-8"
      >
        <h2
          id="agent-center-yours-title"
          className="flex items-center gap-2 text-[17px] font-semibold"
        >
          {t('tabs.yours')}
          {count}
        </h2>
        {yours}
        {/* Recurring work made in Chat, as agents of its own kind (owner's decision, option A). */}
        {brandKnown && <ChatMadeAgents key={brandId} brandId={brandId} now={nowProp} />}
      </section>
      <section aria-labelledby="agent-center-ready-title" data-slot="agent-center-ready">
        <h2 id="agent-center-ready-title" className="text-[17px] font-semibold">
          {t('tabs.ready')}
        </h2>
        {ready}
      </section>
    </div>
  );
}
