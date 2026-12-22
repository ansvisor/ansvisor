import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { LinkIcon } from 'lucide-react';
import { readSharedReport, type SharedReport } from '@/lib/reports/share-link';
import { readReportBranding } from '@/lib/white-label/report-branding';
import type { ReportBranding } from '@/lib/white-label/kit';
import { SharedReportView } from './_shared-report-view';

/**
 * A shared report (00599): read-only, opened by anyone with the link, no
 * sign-in. It is read fresh on every visit, so a link turned off or past
 * its date stops working at once. Never indexed, and the address (it holds
 * the token) is never sent on as a referrer.
 */
export const dynamic = 'force-dynamic';

type Params = Promise<{ token: string; locale: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'reportShare.public' });
  return {
    title: t('metaTitle'),
    robots: { index: false, follow: false },
    referrer: 'no-referrer',
  };
}

export default async function SharedReportPage({ params }: { params: Params }) {
  const { token, locale } = await params;
  const t = await getTranslations({ locale, namespace: 'reportShare.public' });

  let shared: SharedReport | null;
  let branding: ReportBranding | null = null;
  try {
    shared = await readSharedReport(token);
    if (shared) {
      const { supabaseAdmin } = await import('@/lib/supabase/admin');
      branding = await readReportBranding(
        supabaseAdmin,
        supabaseAdmin,
        shared.organizationId,
        shared.report.brandId,
      );
    }
  } catch (err) {
    // A kit that couldn't be read is a failure too: an agency's client must
    // not get the report in Ansvisor's look by mistake.
    console.error('Shared report: could not open it:', err);
    return <Notice title={t('failedTitle')} body={t('failedBody')} />;
  }

  if (!shared) return <Notice title={t('unavailableTitle')} body={t('unavailableBody')} />;
  return <SharedReportView report={shared.report} branding={branding} />;
}

function Notice({ title, body }: { title: string; body: string }) {
  return (
    <div className="flex min-h-svh items-center justify-center p-6">
      <div
        data-testid="shared-report-notice"
        className="flex max-w-md flex-col items-center gap-3 text-center"
      >
        <LinkIcon className="h-8 w-8 text-muted-foreground" />
        <h1 className="text-lg font-semibold">{title}</h1>
        <p className="text-sm text-muted-foreground">{body}</p>
      </div>
    </div>
  );
}
