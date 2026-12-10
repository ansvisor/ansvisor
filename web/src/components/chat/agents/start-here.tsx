'use client';

import { useId } from 'react';
import { useTranslations } from 'next-intl';
import { AgentAvatar } from '@/components/agentic/agent-avatar';
import { InfoTip } from '@/components/settings/info-tip';
import { buttonVariants } from '@/components/ui/button-variants';
import { Link } from '@/i18n/navigation';
import { presetAnchor, type AgentPreset } from '@/lib/chat/agents/catalog';
import { cn } from '@/lib/utils';

/**
 * Ready to use's "Start here" row (start-here.ts): three agents for the
 * brand on screen's site type, above the filters and the full list, which
 * stay as they are. A card's name opens its full card in the list below,
 * which says what it does and what a plan's lock means; Use opens New agent
 * filled with it, for Admins and Managers, as the full card does. Why these three
 * sits behind the (i). While the brands load, the row keeps its place, so
 * the list doesn't move when it comes.
 */
export function StartHere({
  presets,
  siteType,
  loading,
  writer,
}: {
  presets: readonly AgentPreset[];
  siteType: string | null;
  loading: boolean;
  writer: boolean;
}) {
  const t = useTranslations('chatAgents.ready');
  const tAgents = useTranslations('chatAgents');
  const titleId = useId();
  if (!loading && presets.length === 0) return null;

  return (
    <section data-slot="start-here" aria-labelledby={titleId} className="mt-3">
      <div className="mb-2 flex items-center gap-1.5">
        <h3
          id={titleId}
          className="text-xs font-medium tracking-wider text-muted-foreground uppercase"
        >
          {t('startHere.title')}
        </h3>
        {!loading && siteType && t.has(`businessTypes.${siteType}`) && (
          <InfoTip
            label={t('startHere.tipLabel')}
            text={t('startHere.tip', { type: t(`businessTypes.${siteType}`) })}
          />
        )}
      </div>
      <div className="grid gap-2 sm:grid-cols-3">
        {loading
          ? [0, 1, 2].map((i) => (
              <div
                key={i}
                aria-hidden
                data-slot="start-here-placeholder"
                className="h-16 animate-pulse rounded-[12px] bg-muted"
              />
            ))
          : presets.map((preset) => {
              const name = tAgents(`presets.${preset.id}.name`);
              const description = tAgents(`presets.${preset.id}.description`);
              return (
                <div
                  key={preset.id}
                  data-slot="start-here-card"
                  // Not data-preset: that names the full card in the list below.
                  data-start-here={preset.id}
                  className="flex h-16 min-w-0 items-center gap-2.5 rounded-[12px] border bg-card px-3"
                >
                  <AgentAvatar tone="muted" decorative />
                  {/* The name gets the room: up to two lines, so a long name reads
                      in full. What the agent does is on its full card below. */}
                  <a
                    href={`#${presetAnchor(preset.id)}`}
                    data-action="agents.startHereOpen"
                    title={description}
                    className="line-clamp-2 min-w-0 flex-1 rounded-sm text-sm leading-5 font-semibold focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  >
                    {name}
                  </a>
                  {writer && (
                    <Link
                      href={`/dashboard/agents/new?preset=${preset.id}`}
                      data-action="agents.startHereUse"
                      aria-label={t('useLabel', { name })}
                      className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'shrink-0')}
                    >
                      {t('startHere.use')}
                    </Link>
                  )}
                </div>
              );
            })}
      </div>
    </section>
  );
}
