import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { LockKeyhole } from 'lucide-react';
import { RobotsBuilder } from '@/components/audit/robots-builder';
import { ToolPage, TOOL_CARD } from '@/components/public-tools/tool-page';
import { openPublicTool, publicToolMetadata } from '@/lib/public-tools/page';
import { cn } from '@/lib/utils';
import { BotFacts } from './_bot-facts';

/**
 * The robots.txt builder for AI bots (#3838), for anyone, no account needed:
 * Site Audit's own builder, always open, over what each bot does. It runs in
 * the browser, and what a visitor pastes never leaves it:
 * public-tools-safety.test.ts keeps it that way.
 */
const SLUG = 'robots-txt-builder';

type Props = { params: Promise<{ lang?: string[] }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = openPublicTool((await params).lang);
  const t = await getTranslations('robotsTool');
  return publicToolMetadata(SLUG, locale, {
    title: t('title'),
    description: t('metaDescription'),
  });
}

export default async function RobotsBuilderToolPage({ params }: Props) {
  const locale = openPublicTool((await params).lang);
  const t = await getTranslations('robotsTool');
  return (
    <ToolPage
      slug={SLUG}
      locale={locale}
      title={t('title')}
      subtitle={t('subtitle')}
      note={
        <p className="flex items-center gap-1.5 text-sm font-medium">
          <LockKeyhole className="size-4 shrink-0 text-gold-foreground" aria-hidden />
          {t('private')}
        </p>
      }
    >
      <div className="text-muted-foreground">
        <RobotsBuilder alwaysOpen />
      </div>
      <BotFacts />
      <section className="space-y-3">
        <h2 className="text-lg font-semibold tracking-tight">{t('know.title')}</h2>
        <div className="grid gap-3 md:grid-cols-3">
          {(['place', 'firewall', 'promise'] as const).map((key) => (
            <div key={key} className={cn(TOOL_CARD, 'space-y-1 p-4 text-sm')}>
              <h3 className="font-medium">{t(`know.${key}.title`)}</h3>
              <p className="text-muted-foreground">{t(`know.${key}.text`)}</p>
            </div>
          ))}
        </div>
      </section>
    </ToolPage>
  );
}
