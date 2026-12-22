'use client';

import { AlertCircle, ExternalLink } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Card, CardContent } from '@/components/ui/card';
import { ANSVISOR_BOT_GUIDE, auditFailure } from '@/lib/audit/failure';

/** Where the AnsvisorBot guide says what to do when Site Audit is turned away. */
export const BLOCKED_AUDIT_GUIDE = `${ANSVISOR_BOT_GUIDE}#when-site-audit-is-blocked`;

/**
 * An audit that couldn't read its page, in place of its report: why, in
 * words (lib/audit/failure.ts), rather than "Failed to fetch page (status
 * 403)". A site that turned the read away gets the guide to let Ansvisor in;
 * AI crawlers may be turned away the same way. A failed audit is never
 * charged (it uses none of the plan's audits), and says so. Re-run audit is
 * in the page's header.
 */
export function AuditFailedCard({ error }: { error: string | null }) {
  const t = useTranslations('audit.failure');
  const why = auditFailure(error);
  return (
    <Card data-testid="audit-failed" data-failure={why}>
      <CardContent className="flex flex-col items-center gap-2 py-10 text-center">
        <AlertCircle className="h-7 w-7 text-amber-600 dark:text-amber-500" aria-hidden />
        <h2 className="text-base font-semibold">{t(`${why}.title`)}</h2>
        <p className="max-w-md text-sm text-muted-foreground [overflow-wrap:anywhere]">
          {why === 'other' ? error || t('other.body') : t(`${why}.body`)}
        </p>
        <p className="text-xs text-muted-foreground">{t('notCharged')}</p>
        {why === 'blocked' && (
          <a
            href={BLOCKED_AUDIT_GUIDE}
            target="_blank"
            rel="noopener noreferrer"
            data-action="audit.letAnsvisorIn"
            className="mt-1 inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"
          >
            {t('guide')}
            <ExternalLink className="h-3.5 w-3.5" aria-hidden />
          </a>
        )}
      </CardContent>
    </Card>
  );
}
