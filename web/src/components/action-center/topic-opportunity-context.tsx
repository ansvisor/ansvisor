'use client';

import { useTranslations } from 'next-intl';
import { ExternalLink } from 'lucide-react';
import { Link } from '@/i18n/navigation';

/**
 * What an Opportunities topic sent from Insights is about (VIS-011): its
 * source, the topic with a link to it, the plan it follows and the prompts
 * suggested when it was sent. Copied onto the action at send time, so it still
 * reads after the suggestions are refreshed. Without their guessed AI searches
 * (owner, 2026-12-14).
 */
export function TopicOpportunityContext({ payload }: { payload: Record<string, unknown> }) {
  const t = useTranslations('actionCenter.actionsPage.drawer.topicOpportunity');
  const topicId = typeof payload.topicId === 'string' ? payload.topicId : null;
  const topicName = typeof payload.topicName === 'string' ? payload.topicName : null;
  const plan = payload.plan === 'G05' ? 'planExpand' : payload.plan === 'G16' ? 'planNew' : null;
  const suggestions: string[] = Array.isArray(payload.suggestions)
    ? (payload.suggestions as Record<string, unknown>[]).flatMap((s) =>
        typeof s?.text === 'string' ? [s.text] : [],
      )
    : [];

  return (
    <section className="space-y-3">
      <div>
        <p className="text-xs font-medium text-muted-foreground">{t('source')}</p>
        <p className="mt-1">{t('sourceValue')}</p>
      </div>
      {topicName && (
        <div>
          <p className="text-xs font-medium text-muted-foreground">{t('topic')}</p>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <span>{topicName}</span>
            {topicId && (
              <Link
                href={`/dashboard/prompts/topics/${topicId}`}
                className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
              >
                {t('openTopic')}
                <ExternalLink className="h-3 w-3" />
              </Link>
            )}
          </div>
        </div>
      )}
      {plan && (
        <div>
          <p className="text-xs font-medium text-muted-foreground">{t('plan')}</p>
          <p className="mt-1">{t(plan)}</p>
        </div>
      )}
      {suggestions.length > 0 && (
        <div>
          <p className="text-xs font-medium text-muted-foreground">{t('suggested')}</p>
          <ul className="mt-1.5 space-y-1 text-xs">
            {suggestions.map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
