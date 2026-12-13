'use client';

import { useEffect, useState, type MouseEvent, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { ExternalLink } from 'lucide-react';
import { buttonVariants } from '@/components/ui/button-variants';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import { getConversionStatus } from '@/lib/actions/conversion-status';
import { conversionTestUrl, type ConversionStatus } from '@/lib/conversion-status';
import { formatRelative } from '@/lib/format-relative';
import { getPlatformName } from '@/lib/traffic-platforms';
import { cn } from '@/lib/utils';
import type { Brand } from '@/types';

type Tone = 'ok' | 'warn' | 'none';

const DOT: Record<Tone, string> = {
  ok: 'bg-emerald-600 dark:bg-emerald-400',
  warn: 'bg-amber-600 dark:bg-amber-400',
  none: 'bg-muted-foreground/40',
};

type State =
  | { status: 'loading' }
  | { status: 'ready'; read: ConversionStatus }
  | { status: 'failed' };

const strong = (chunks: ReactNode) => <span className="font-medium text-foreground">{chunks}</span>;
const page = (chunks: ReactNode) => (
  <code className="rounded bg-muted px-1 py-0.5 text-[11px] break-all">{chunks}</code>
);

function Row({
  title,
  tone,
  children,
  action,
}: {
  title: string;
  tone: Tone;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex items-start gap-3" data-slot="conversion-status-row">
      <span aria-hidden className={cn('mt-1.5 size-2 shrink-0 rounded-full', DOT[tone])} />
      <div className="min-w-0 flex-1 space-y-0.5">
        <p className="text-sm font-medium">{title}</p>
        <div className="space-y-0.5 text-xs text-muted-foreground">{children}</div>
      </div>
      {action}
    </div>
  );
}

/**
 * Brand settings › Tracking › Conversions from AI visits, at the top while
 * conversions are on (00615): whether they work. The tag on the site (when
 * the server last took an event from the tag with conversions), the latest
 * conversion from an AI visit with the last 30 days' count, and the latest
 * test, with a Test link that opens the brand's site with ansvisor_test=1:
 * the snippet then follows that tab as an AI visitor and sends a test,
 * never counted. Read with the member's own client when the card opens and
 * again when its tab is shown, as after a test in the other tab. A
 * read-only workspace's Test opens the upgrade dialog instead.
 */
export function ConversionTrackingStatus({ brand }: { brand: Brand }) {
  const t = useTranslations('brands.settings.conversions.status');
  const tCommon = useTranslations('common');
  const tActions = useTranslations('readOnly.actions');
  const { isLocked, openUpgrade } = useUpgradeGate();
  const [state, setState] = useState<State>({ status: 'loading' });
  const [visits, setVisits] = useState(0);

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') setVisits((n) => n + 1);
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);

  useEffect(() => {
    let live = true;
    getConversionStatus(brand.id)
      .then((read) => {
        if (live) setState({ status: 'ready', read });
      })
      .catch((err: unknown) => {
        console.error('[conversion-status] read failed', err);
        // A refresh that fails keeps what was read.
        if (live) setState((prev) => (prev.status === 'ready' ? prev : { status: 'failed' }));
      });
    return () => {
      live = false;
    };
  }, [brand.id, visits]);

  const domain = brand.domains.find((d) => d.isPrimary)?.domain ?? brand.domains[0]?.domain;
  const testUrl = conversionTestUrl(domain);
  const openTest = (event: MouseEvent<HTMLAnchorElement>) => {
    if (!isLocked) return;
    event.preventDefault();
    openUpgrade(tActions('testConversions'));
  };

  const read = state.status === 'ready' ? state.read : null;
  const pending = state.status === 'loading' ? t('checking') : '—';

  return (
    <div
      role="group"
      aria-label={t('label')}
      className="space-y-3 rounded-lg border bg-card p-4"
      data-slot="conversion-status"
    >
      {state.status === 'failed' && <p className="text-xs text-muted-foreground">{t('failed')}</p>}

      <Row title={t('tag')} tone={!read ? 'none' : read.tagSeenAt ? 'ok' : 'warn'}>
        <p>
          {!read
            ? pending
            : read.tagSeenAt
              ? t('tagSeen', { when: formatRelative(read.tagSeenAt, tCommon) })
              : t('tagNotSeen')}
        </p>
      </Row>

      <Row title={t('last')} tone={read?.lastConversion ? 'ok' : 'none'}>
        {!read ? (
          <p>{pending}</p>
        ) : (
          <>
            <p>
              {read.lastConversion
                ? t.rich('lastConversion', {
                    when: formatRelative(read.lastConversion.at, tCommon),
                    goal: t(`goals.${read.lastConversion.goal}`),
                    path: read.lastConversion.path,
                    source: getPlatformName(read.lastConversion.source),
                    b: strong,
                    page,
                  })
                : t('noConversion')}
            </p>
            <p>{t('count', { count: read.conversionCount })}</p>
          </>
        )}
      </Row>

      <Row
        title={t('test')}
        tone={read?.test ? 'ok' : 'none'}
        action={
          testUrl ? (
            <a
              href={testUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={t('testButtonLabel')}
              onClick={openTest}
              className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'shrink-0')}
            >
              {t('testButton')}
              <ExternalLink aria-hidden data-icon="inline-end" />
            </a>
          ) : null
        }
      >
        <p>
          {read?.test
            ? t.rich('testReceived', {
                when: formatRelative(read.test.at, tCommon),
                goal: t(`goals.${read.test.goal}`),
                path: read.test.path,
                b: strong,
                page,
              })
            : t('testHelp')}
        </p>
        {!testUrl && <p>{t('noDomain')}</p>}
      </Row>
    </div>
  );
}
