import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Bot, FileText, LockKeyhole, TriangleAlert } from 'lucide-react';
import { ToolPage, TOOL_CARD } from '@/components/public-tools/tool-page';
import { openPublicTool, publicToolMetadata } from '@/lib/public-tools/page';
import { cn } from '@/lib/utils';
import { BotLogChecker } from './_bot-log-checker';

/**
 * The free AI bot log checker (#3837), for anyone, no account needed: which AI
 * bots an access log names, and the pages that gave them an error. It runs in
 * the browser, and the file never leaves it: public-tools-safety.test.ts and
 * this folder's own test keep it that way.
 */
const SLUG = 'ai-bot-log-checker';

const SHOWS = [
  { key: 'stuck', Icon: TriangleAlert },
  { key: 'bots', Icon: Bot },
  { key: 'pages', Icon: FileText },
] as const;

/** Where a server keeps its log unless told otherwise: names and addresses, the same in every language. */
const PLACES = [
  ['nginx', '/var/log/nginx/access.log'],
  ['Apache', '/var/log/apache2/access.log'],
  ['cPanel', 'Metrics › Raw Access'],
  ['IIS', 'C:\\inetpub\\logs\\LogFiles'],
] as const;

type Props = { params: Promise<{ lang?: string[] }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = openPublicTool((await params).lang);
  const t = await getTranslations('botLogTool');
  return publicToolMetadata(SLUG, locale, {
    title: t('title'),
    description: t('metaDescription'),
  });
}

export default async function BotLogToolPage({ params }: Props) {
  const locale = openPublicTool((await params).lang);
  const t = await getTranslations('botLogTool');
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
      <BotLogChecker>
        <section className="space-y-3">
          <h2 className="text-lg font-semibold tracking-tight">{t('what.title')}</h2>
          <div className="grid gap-3 md:grid-cols-3">
            {SHOWS.map(({ key, Icon }) => (
              <div key={key} className={cn(TOOL_CARD, 'space-y-1 p-4 text-sm')}>
                <h3 className="flex items-center gap-2 font-medium">
                  <Icon className="size-4 shrink-0 text-gold-foreground" aria-hidden />
                  {t(`what.${key}.title`)}
                </h3>
                <p className="text-muted-foreground">{t(`what.${key}.text`)}</p>
              </div>
            ))}
          </div>
        </section>
        <section className="space-y-3">
          <h2 className="text-lg font-semibold tracking-tight">{t('where')}</h2>
          <ul className={cn(TOOL_CARD, 'divide-y px-4 py-1 text-sm sm:px-6')}>
            {PLACES.map(([server, place]) => (
              <li
                key={server}
                className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 py-2"
              >
                <span className="font-medium">{server}</span>
                <bdi dir="ltr" className="font-mono text-xs break-all text-muted-foreground">
                  {place}
                </bdi>
              </li>
            ))}
          </ul>
        </section>
      </BotLogChecker>
    </ToolPage>
  );
}
