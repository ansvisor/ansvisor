'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Code } from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { Button } from '@/components/ui/button';
import { buttonVariants } from '@/components/ui/button-variants';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { useUserRole } from '@/hooks/use-user-role';
import type { TrafficSources } from '@/lib/actions/traffic';
import { formatRelative } from '@/lib/format-relative';
import { getTrafficSources } from '@/lib/traffic-reads';
import { snippetStateOf } from '@/lib/traffic-sources';
import { cn } from '@/lib/utils';
import { useBrandStore } from '@/stores/use-brand-store';
import { SnippetDialog } from '../../traffic/_snippet-code';
import { SourceCard } from '../../traffic/_source-card';
import { GoogleSource } from '../../traffic/_sources-strip';

/** Where AI Traffic's sources live, for everything the dialog doesn't hold. */
export const TRAFFIC_PAGE_HREF = '/dashboard/traffic';

/**
 * How to turn AI traffic tracking on, from "What we earned you" when it
 * isn't on yet: the three ways AI visits reach Ansvisor, each with what it
 * adds and its own step, as AI Traffic's Data sources strip has them — the
 * tracking snippet (its code, to copy or e-mail to a developer), and Google
 * Analytics and Google Search Console (Connect, in a popup, here). Only
 * admins and managers can connect a source; anyone else is told so. The
 * sources are read when it opens; `onConnected` lets the card read again.
 */
export function TrafficSetupDialog({
  brandId,
  open,
  onOpenChange,
  onConnected,
  readSources = getTrafficSources,
}: {
  brandId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConnected: () => void;
  /** For tests and previews: how the sources are read. */
  readSources?: typeof getTrafficSources;
}) {
  const t = useTranslations('insights.earned.setup');
  const tSources = useTranslations('traffic.sources');
  const tCommon = useTranslations('common');
  const { canManage } = useUserRole();
  const brand = useBrandStore((s) => s.getActiveBrand());
  const [sources, setSources] = useState<TrafficSources | null>(null);
  const [revision, setRevision] = useState(0);
  const [codeOpen, setCodeOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    let live = true;
    readSources(brandId)
      .then((read) => live && setSources(read))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [brandId, open, revision, readSources]);

  const connected = () => {
    setRevision((n) => n + 1);
    onConnected();
  };
  const domain = brand?.domains.find((d) => d.isPrimary)?.domain ?? brand?.domains[0]?.domain;
  const conversions = brand?.conversionsEnabled ? (brand.conversionsConsent ?? 'wait') : null;
  const snippet = sources ? snippetStateOf(sources) : null;
  const seen = snippet !== null && snippet !== 'not_detected';

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="sm:max-w-xl" data-testid="traffic-setup-dialog">
          <DialogHeader>
            <DialogTitle>{t('title')}</DialogTitle>
            <DialogDescription>{t('intro')}</DialogDescription>
          </DialogHeader>
          {!sources ? (
            <Skeleton className="h-[190px] w-full rounded-xl" />
          ) : (
            <div className="grid gap-px overflow-hidden rounded-xl border bg-border">
              <SourceCard
                tone={seen ? 'on' : 'off'}
                icon={Code}
                title={tSources('snippet')}
                line={
                  snippet === 'active'
                    ? tSources('snippetActive', {
                        when: formatRelative(sources.snippetLastVisitAt, tCommon),
                      })
                    : snippet === 'installed_quiet'
                      ? tSources('snippetQuiet')
                      : t('snippetPitch')
                }
                action={
                  brand?.trackingCode ? (
                    <Button
                      variant={seen ? 'outline' : 'default'}
                      size="sm"
                      className="h-7 gap-1.5 text-xs"
                      onClick={() => setCodeOpen(true)}
                    >
                      <Code className="h-3 w-3" />
                      {seen ? tSources('code') : tSources('install')}
                    </Button>
                  ) : undefined
                }
              />
              <GoogleSource
                provider="google-analytics"
                state={sources.ga}
                domain={domain}
                canConnect={canManage}
                onConnected={connected}
                pitch={t('gaPitch')}
              />
              <GoogleSource
                provider="google-search-console"
                state={sources.gsc}
                domain={domain}
                canConnect={canManage}
                onConnected={connected}
                pitch={t('gscPitch')}
              />
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-muted-foreground">
            <span>{canManage ? t('oneIsEnough') : t('askAdmin')}</span>
            <Link
              href={TRAFFIC_PAGE_HREF}
              className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'rounded-full')}
            >
              {t('open')}
            </Link>
          </div>
        </DialogContent>
      </Dialog>
      <SnippetDialog
        trackingCode={brand?.trackingCode}
        conversions={conversions}
        survey={brand?.surveyEnabled}
        domain={domain}
        open={codeOpen}
        onOpenChange={setCodeOpen}
      />
    </>
  );
}
