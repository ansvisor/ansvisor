import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { LinkIcon } from 'lucide-react';
import { hitShareLink, readSharedDraft, type SharedDraft } from '@/lib/content/share-link';
import { readReportBranding } from '@/lib/white-label/report-branding';
import type { ReportBranding } from '@/lib/white-label/kit';
import { SharedDraftView } from './_shared-draft-view';

/**
 * A Content draft shared for client approval (00606): opened by anyone with
 * the link, no sign-in. The client reads the draft and approves it or asks
 * for changes. It is read fresh on every visit, so a link turned off or past
 * its date stops working at once; each visit counts toward the link's
 * request limit. Never indexed, and the address (it holds the token) is
 * never sent on as a referrer.
 */
export const dynamic = 'force-dynamic';

type Params = Promise<{ token: string; locale: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'contentApproval.public' });
  return {
    title: t('metaTitle'),
    robots: { index: false, follow: false },
    referrer: 'no-referrer',
  };
}

export default async function SharedDraftPage({ params }: { params: Params }) {
  const { token, locale } = await params;
  const t = await getTranslations({ locale, namespace: 'contentApproval.public' });

  let shared: SharedDraft | null = null;
  let busy = false;
  let failed = false;
  let branding: ReportBranding | null = null;
  try {
    const { supabaseAdmin } = await import('@/lib/supabase/admin');
    shared = await readSharedDraft(token, { db: supabaseAdmin });
    if (shared) {
      busy = !(await hitShareLink(supabaseAdmin, shared.linkId)).ok;
      if (!busy) {
        branding = await readReportBranding(
          supabaseAdmin,
          supabaseAdmin,
          shared.organizationId,
          shared.brandId,
        );
      }
    }
  } catch (err) {
    // A kit that couldn't be read is a failure too: an agency's client must
    // not get the draft in Ansvisor's look by mistake.
    console.error('Shared draft: could not open it:', err);
    failed = true;
  }

  if (failed) return <Notice title={t('failedTitle')} body={t('failedBody')} />;
  if (!shared) return <Notice title={t('unavailableTitle')} body={t('unavailableBody')} />;
  if (busy) return <Notice title={t('busyTitle')} body={t('busyBody')} />;
  return (
    <SharedDraftView
      token={token}
      title={shared.title}
      html={shared.html}
      expiresAt={shared.expiresAt}
      answer={shared.answer}
      branding={branding}
    />
  );
}

function Notice({ title, body }: { title: string; body: string }) {
  return (
    <div className="flex min-h-svh items-center justify-center p-6">
      <div
        data-testid="shared-draft-notice"
        className="flex max-w-md flex-col items-center gap-3 text-center"
      >
        <LinkIcon className="h-8 w-8 text-muted-foreground" />
        <h1 className="text-lg font-semibold">{title}</h1>
        <p className="text-sm text-muted-foreground">{body}</p>
      </div>
    </div>
  );
}
