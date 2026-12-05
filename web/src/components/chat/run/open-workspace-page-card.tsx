'use client';

import { useId } from 'react';
import { useTranslations } from 'next-intl';
import { ArrowUpRight, FileText } from 'lucide-react';
import { AgentCard, AgentCardBody, AgentCardHeader } from '@/components/agentic/agent-card';
import { Button } from '@/components/ui/button';

/**
 * Chat offers the page it just read (the owner's request of 2026-12-05,
 * mockup screen 4): under an answer to a question sent with a page picked
 * in Add workspace page, "Open {page} with Chat" opens the page with this
 * chat in the side panel; "Keep chatting here" puts the offer away for that
 * page. Shown only with the side panel on for the person.
 */
export function OpenWorkspacePageCard({
  page,
  onOpen,
  onKeep,
}: {
  page: string;
  onOpen: () => void;
  onKeep: () => void;
}) {
  const t = useTranslations('chatPagePicker.offer');
  const titleId = useId();
  return (
    <AgentCard aria-labelledby={titleId} data-slot="open-workspace-page-card">
      <AgentCardHeader
        titleId={titleId}
        lead={<FileText aria-hidden className="size-4 shrink-0 text-muted-foreground" />}
        title={t('question', { page })}
      />
      <AgentCardBody className="flex flex-wrap items-center gap-2 pt-2.5">
        <Button size="sm" data-action="openWorkspacePage.open" onClick={onOpen}>
          {t('open', { page })}
          <ArrowUpRight aria-hidden className="size-3.5" />
        </Button>
        <Button size="sm" variant="ghost" data-action="openWorkspacePage.keep" onClick={onKeep}>
          {t('keep')}
        </Button>
      </AgentCardBody>
    </AgentCard>
  );
}
