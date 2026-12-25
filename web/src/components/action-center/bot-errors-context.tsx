'use client';

import { useTranslations } from 'next-intl';
import { ExternalLink } from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { formatDateTime, formatNumber } from '@/lib/format';

const TYPES = ['user', 'search', 'training'] as const;

/**
 * What a bot error action is about (#3834): the page, the error, the bots
 * that got it, how often and when last, as they were when it was added.
 */
export function BotErrorsContext({ payload }: { payload: Record<string, unknown> }) {
  const t = useTranslations('actionCenter.actionsPage.drawer.botErrors');
  const tBots = useTranslations('traffic.botReport');
  const tStuck = useTranslations('traffic.botReport.stuck');
  const type = TYPES.find((value) => value === payload.botType);
  const bots = Array.isArray(payload.bots)
    ? payload.bots.filter((bot): bot is string => typeof bot === 'string')
    : [];
  const lines: [string, string | null][] = [
    [tBots('columns.page'), typeof payload.page === 'string' ? payload.page : null],
    [tStuck('columns.error'), Number(payload.status) ? String(payload.status) : null],
    [
      tStuck('columns.bot'),
      [bots.join(', '), type && tBots(`types.${type}`)].filter(Boolean).join(' · ') || null,
    ],
    [tStuck('columns.times'), Number(payload.hits) ? formatNumber(Number(payload.hits)) : null],
    [
      tStuck('columns.last'),
      typeof payload.lastAt === 'string' ? formatDateTime(payload.lastAt) : null,
    ],
  ];

  return (
    <section className="space-y-3">
      <div>
        <p className="text-xs font-medium text-muted-foreground">{t('source')}</p>
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <span>{tStuck('title')}</span>
          <Link
            href="/dashboard/traffic?tab=bots"
            className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
          >
            {t('open')}
            <ExternalLink className="h-3 w-3" />
          </Link>
        </div>
      </div>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1">
        {lines.map(([label, value]) =>
          value ? (
            <div key={label} className="contents">
              <dt className="text-xs text-muted-foreground">{label}</dt>
              <dd className="min-w-0 break-words">{value}</dd>
            </div>
          ) : null,
        )}
      </dl>
      <p className="text-xs text-muted-foreground">{t('check')}</p>
    </section>
  );
}
