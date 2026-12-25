import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { ToolPage } from '@/components/public-tools/tool-page';
import { openPublicTool, publicToolMetadata } from '@/lib/public-tools/page';
import { ReadinessCheck } from './_check';

/**
 * "Is your site ready for AI agents?" (#3833), for anyone, no account needed:
 * a domain in, its agent readiness level and the first three fixes out. The
 * API reads the site and holds the limits (server lib/public-readiness); the
 * domain goes in no address and to no analytics.
 */
const SLUG = 'agent-readiness';

type Props = { params: Promise<{ lang?: string[] }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = openPublicTool((await params).lang);
  const t = await getTranslations('readinessTool');
  return publicToolMetadata(SLUG, locale, {
    title: t('title'),
    description: t('metaDescription'),
  });
}

export default async function AgentReadinessToolPage({ params }: Props) {
  const locale = openPublicTool((await params).lang);
  const t = await getTranslations('readinessTool');
  return (
    <ToolPage slug={SLUG} locale={locale} title={t('title')} subtitle={t('subtitle')}>
      <ReadinessCheck />
    </ToolPage>
  );
}
