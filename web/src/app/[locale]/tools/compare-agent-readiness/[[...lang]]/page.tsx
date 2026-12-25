import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { ToolPage } from '@/components/public-tools/tool-page';
import { comparisonImage, isComparisonId } from '@/lib/public-tools/compare-readiness';
import { openPublicTool, publicToolMetadata } from '@/lib/public-tools/page';
import { COMPARISON_PARAM } from '@/lib/public-tools/tools';
import { CompareSites } from './_compare';

/**
 * "Which site do AI agents get further on?" (#3848), for anyone, no account
 * needed: two domains in, both readiness levels, what the first has to fix
 * and every check out. A comparison's link (?c=<id>) opens what was shown,
 * reading nothing again; it says no domain in its address, and search engines
 * are told to leave it out.
 */
const SLUG = 'compare-agent-readiness';

type Props = {
  params: Promise<{ lang?: string[] }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

/** The comparison an address opens: null for the tool's own page. */
async function openedIn(searchParams: Props['searchParams']): Promise<string | null> {
  const id = (await searchParams)[COMPARISON_PARAM];
  if (id === undefined) return null;
  return isComparisonId(id) ? id : '';
}

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const locale = openPublicTool((await params).lang);
  const opened = await openedIn(searchParams);
  const t = await getTranslations('compareTool');
  const words = { title: t('title'), description: t('metaDescription') };
  const own = publicToolMetadata(SLUG, locale, words);
  if (opened === null) return own;
  const shared = { ...words, robots: { index: false, follow: false } };
  if (!opened) return shared;
  const images = [{ url: comparisonImage(opened), width: 1200, height: 630 }];
  return {
    ...shared,
    openGraph: { ...words, siteName: 'Ansvisor', type: 'website', images },
    twitter: { ...words, card: 'summary_large_image', images },
  };
}

export default async function CompareToolPage({ params, searchParams }: Props) {
  const locale = openPublicTool((await params).lang);
  const opened = await openedIn(searchParams);
  const t = await getTranslations('compareTool');
  return (
    <ToolPage
      slug={SLUG}
      locale={locale}
      title={t('title')}
      subtitle={t('subtitle')}
      cta={null}
      keeps={COMPARISON_PARAM}
    >
      <CompareSites opened={opened} />
    </ToolPage>
  );
}
