import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { isCloud } from '@/config/plans';
import { publicDemoSnapshot } from '@/lib/public-demo/snapshot';
import { PublicDemo } from './_public-demo';

/**
 * The public demo (#3839): the sample brand, read-only, for people who haven't
 * signed up. Everything it shows is in a file that ships with the app, so it
 * needs no account and reads no session, database or server action.
 * public-demo-safety.test.ts keeps it that way: it fails when anything this
 * page imports, however far down, could reach one. Like the demo brand, it's
 * part of Ansvisor Cloud: a self-hosted install has no such page.
 */
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('publicDemo');
  return { title: t('metaTitle'), description: t('metaDescription') };
}

export default function PublicDemoPage() {
  if (!isCloud()) notFound();
  return <PublicDemo snapshot={publicDemoSnapshot()} />;
}
