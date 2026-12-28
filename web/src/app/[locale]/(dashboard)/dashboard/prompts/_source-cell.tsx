'use client';

import { useCallback } from 'react';
import { useTranslations } from 'next-intl';
import {
  BarChart3,
  Building2,
  CircleDashed,
  FileUp,
  Library,
  Link2,
  ListTree,
  MessageCircleQuestion,
  MessageSquare,
  MessagesSquare,
  PencilLine,
  Plug,
  Rocket,
  ScanSearch,
  SearchCheck,
  Shield,
  ShoppingBag,
  Tag,
  Target,
  Upload,
  type LucideIcon,
} from 'lucide-react';
import { LABEL_ICON } from '@/lib/label-tones';
import type { PromptOrigin, PromptOriginId } from '@/lib/prompt-origin';
import { cn } from '@/lib/utils';

/** Each source's icon and colour: a suggestion's as Prompt Suggestions has them (_suggestion-row). */
const ORIGIN_ICON: Record<PromptOriginId, { icon: LucideIcon; tone?: string }> = {
  manual: { icon: PencilLine },
  import: { icon: Upload },
  library: { icon: Library },
  setup: { icon: Rocket },
  topic: { icon: Tag, tone: LABEL_ICON.yours },
  url: { icon: Link2 },
  gsc: { icon: SearchCheck, tone: LABEL_ICON.searchConsole },
  ga: { icon: BarChart3, tone: LABEL_ICON.analytics },
  chatgpt: { icon: MessageCircleQuestion, tone: LABEL_ICON.chatGptFollowUp },
  fanout: { icon: ScanSearch, tone: LABEL_ICON.chatGptFollowUp },
  fan_outs: { icon: ListTree },
  gap: { icon: Target, tone: LABEL_ICON.gap },
  catalog: { icon: ShoppingBag, tone: LABEL_ICON.yours },
  keyword_import: { icon: FileUp, tone: LABEL_ICON.yours },
  business_hub: { icon: Building2, tone: LABEL_ICON.businessHub },
  data_set: { icon: Library, tone: LABEL_ICON.dataSet },
  paa: { icon: MessagesSquare, tone: LABEL_ICON.googleSearches },
  agents: { icon: Shield },
  chat: { icon: MessageSquare },
  mcp: { icon: Plug },
  unknown: { icon: CircleDashed },
};

/** Each source's name, under `prompts`: Prompt Suggestions' own where it has one. */
const ORIGIN_NAME: Record<PromptOriginId, string> = {
  manual: 'origin.names.manual',
  import: 'origin.names.import',
  library: 'origin.names.library',
  setup: 'origin.names.setup',
  topic: 'origin.names.topic',
  url: 'origin.names.url',
  gsc: 'suggestions.filters.gsc',
  ga: 'suggestions.filters.ga',
  chatgpt: 'suggestions.chatGptFollowUp.filter',
  fanout: 'suggestions.chatGptFanout.filter',
  fan_outs: 'header.tabs.fanouts',
  gap: 'suggestions.gap.filter',
  catalog: 'suggestions.catalog.badge',
  keyword_import: 'suggestions.keywordImport.filter',
  business_hub: 'suggestions.businessHub.filter',
  data_set: 'suggestions.dataSet.filter',
  paa: 'origin.names.paa',
  agents: 'suggestions.exportAgentsSource',
  chat: 'origin.names.chat',
  mcp: 'origin.names.mcp',
  unknown: 'origin.names.unknown',
};

/** A source in words: its name, and the line under it when there is one. */
export function usePromptOriginText() {
  const t = useTranslations('prompts');
  const name = useCallback((source: PromptOriginId) => t(ORIGIN_NAME[source]), [t]);
  const detail = useCallback(
    ({ source, detail, count, kind }: PromptOrigin): string | null => {
      if (source === 'chatgpt' && count) return t('origin.suggestedAfter', { count });
      if (source === 'fanout' && count) return t('suggestions.chatGptFanout.searchedIn', { count });
      if (!detail) return null;
      return kind ? t(`origin.${kind}`, { name: detail }) : detail;
    },
    [t],
  );
  return { name, detail };
}

export function PromptOriginIcon({
  source,
  className,
}: {
  source: PromptOriginId;
  className?: string;
}) {
  const { icon: Icon, tone = 'text-muted-foreground' } = ORIGIN_ICON[source];
  return <Icon className={cn('shrink-0', tone, className)} aria-hidden />;
}

/**
 * Tracked Prompts' Source cell (owner, 2026-12-28): where the prompt was
 * added from, and what it came from in a muted line under it. Each line is
 * cut with an ellipsis, never wrapped; the whole text is its title.
 */
export function SourceCell({
  origin,
  loading,
}: {
  /** Undefined when it isn't known yet, or can't be read. */
  origin: PromptOrigin | undefined;
  loading: boolean;
}) {
  const text = usePromptOriginText();
  if (!origin) {
    return <span className="text-xs text-muted-foreground">{loading ? '…' : '—'}</span>;
  }
  const name = text.name(origin.source);
  const detail = text.detail(origin);
  return (
    <div className="max-w-52" data-prompt-source={origin.source}>
      <div className="flex items-center gap-1.5 text-xs">
        <PromptOriginIcon source={origin.source} className="h-3.5 w-3.5" />
        <span className="truncate" title={name}>
          {name}
        </span>
      </div>
      {detail && (
        <p className="truncate ps-5 text-[11px] text-muted-foreground" title={detail}>
          {detail}
        </p>
      )}
    </div>
  );
}
