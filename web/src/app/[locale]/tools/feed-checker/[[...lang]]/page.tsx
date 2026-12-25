import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Globe, Link2, ListChecks, LockKeyhole } from 'lucide-react';
import { ToolPage, TOOL_CARD } from '@/components/public-tools/tool-page';
import { SCHEMA_READ_ON, SCHEMA_URL } from '@/lib/feed-checker/schema';
import { openPublicTool, publicToolMetadata } from '@/lib/public-tools/page';
import { cn } from '@/lib/utils';
import { FeedChecker } from './_feed-checker';

/**
 * The free product feed checker (#3857), for anyone, no account needed: a
 * feed file against what OpenAI's schema asks of every product. It runs in
 * the browser, and the file never leaves it: public-tools-safety.test.ts and
 * this folder's own test keep it that way.
 */
const SLUG = 'feed-checker';

const CHECKS = [
  { key: 'required', Icon: ListChecks },
  { key: 'countries', Icon: Globe },
  { key: 'ids', Icon: Link2 },
] as const;

type Props = { params: Promise<{ lang?: string[] }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = openPublicTool((await params).lang);
  const t = await getTranslations('feedChecker');
  return publicToolMetadata(SLUG, locale, {
    title: t('title'),
    description: t('metaDescription'),
  });
}

export default async function FeedCheckerToolPage({ params }: Props) {
  const locale = openPublicTool((await params).lang);
  const t = await getTranslations('feedChecker');
  const compared = new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeZone: 'UTC' }).format(
    new Date(`${SCHEMA_READ_ON}T00:00:00Z`),
  );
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
      cta={{ title: t('cta.title'), text: t('cta.text') }}
    >
      <FeedChecker />
      <section className="space-y-3">
        <h2 className="text-lg font-semibold tracking-tight">{t('what.title')}</h2>
        <div className="grid gap-3 md:grid-cols-3">
          {CHECKS.map(({ key, Icon }) => (
            <div key={key} className={cn(TOOL_CARD, 'space-y-1 p-4 text-sm')}>
              <h3 className="flex items-center gap-2 font-medium">
                <Icon className="size-4 shrink-0 text-gold-foreground" aria-hidden />
                {t(`what.${key}.title`)}
              </h3>
              <p className="text-muted-foreground">{t(`what.${key}.text`)}</p>
            </div>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">
          {t.rich('schema', {
            date: compared,
            link: (words) => (
              <a
                href={SCHEMA_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="underline underline-offset-4 hover:text-foreground"
              >
                {words}
              </a>
            ),
          })}
        </p>
      </section>
    </ToolPage>
  );
}
