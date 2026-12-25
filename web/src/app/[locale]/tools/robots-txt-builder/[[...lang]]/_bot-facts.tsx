import { useTranslations } from 'next-intl';
import { TOOL_CARD } from '@/components/public-tools/tool-page';
import type { BotType } from '@/lib/ai-bot-names';
import { ROBOTS_BOTS } from '@/lib/robots-builder';
import { cn } from '@/lib/utils';

/**
 * Who runs each bot, and whether it follows robots.txt, as its company's own
 * documentation says (read 2026-12-25):
 * - OpenAI: developers.openai.com/api/docs/bots ("robots.txt rules may not
 *   apply" to ChatGPT-User)
 * - Anthropic: support.claude.com, article 8896518
 * - Perplexity: docs.perplexity.ai, Perplexity Crawlers (Perplexity-User
 *   "generally ignores robots.txt rules")
 * - DuckDuckGo: duckduckgo.com help pages, DuckAssistBot
 * - Mistral: docs.mistral.ai/robots
 * - Google: developers.google.com, Google's common crawlers (Google-Extended)
 */
export const BOT_FACTS: Record<
  string,
  { company: string; follows: 'yes' | 'notAlways' | 'usuallyNot' }
> = {
  gptbot: { company: 'OpenAI', follows: 'yes' },
  'oai-searchbot': { company: 'OpenAI', follows: 'yes' },
  'chatgpt-user': { company: 'OpenAI', follows: 'notAlways' },
  claudebot: { company: 'Anthropic', follows: 'yes' },
  'claude-searchbot': { company: 'Anthropic', follows: 'yes' },
  'claude-user': { company: 'Anthropic', follows: 'yes' },
  perplexitybot: { company: 'Perplexity', follows: 'yes' },
  'perplexity-user': { company: 'Perplexity', follows: 'usuallyNot' },
  duckassistbot: { company: 'DuckDuckGo', follows: 'yes' },
  'mistralai-index': { company: 'Mistral', follows: 'yes' },
  'mistralai-user': { company: 'Mistral', follows: 'yes' },
  'google-extended': { company: 'Google', follows: 'yes' },
};

/** The builder's own order. */
const TYPES: BotType[] = ['search', 'user', 'training'];

/** What each bot the builder lists does: a table, or on a narrow screen one block a bot. */
export function BotFacts() {
  const t = useTranslations('robotsTool.bots');
  const tBuilder = useTranslations('audit.robotsBuilder');
  return (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold tracking-tight">{t('title')}</h2>
      <div className={cn(TOOL_CARD, 'px-4 py-1')}>
        <table className="w-full text-sm max-md:block">
          <thead className="max-md:sr-only">
            <tr className="border-b text-xs text-muted-foreground">
              {(['bot', 'company', 'does', 'follows'] as const).map((key) => (
                <th
                  key={key}
                  scope="col"
                  className="px-3 py-2.5 text-start font-medium first:ps-0 last:pe-0"
                >
                  {t(key)}
                </th>
              ))}
            </tr>
          </thead>
          {TYPES.map((type) => (
            <tbody key={type} className="max-md:block last:[&>tr:last-child]:border-b-0">
              <tr className="max-md:block">
                <th
                  colSpan={4}
                  scope="rowgroup"
                  className="pt-4 pb-1 text-start text-xs font-semibold max-md:block"
                >
                  {tBuilder(`type.${type}`)}
                </th>
              </tr>
              {ROBOTS_BOTS.filter((b) => b.type === type).map((bot) => {
                const { company, follows } = BOT_FACTS[bot.key];
                return (
                  <tr
                    key={bot.key}
                    className="border-b align-top max-md:flex max-md:flex-wrap max-md:gap-x-2 max-md:py-2.5 md:[&_td]:px-3 md:[&_td]:py-2.5"
                  >
                    <td className="font-mono text-[13px] font-medium whitespace-nowrap md:!ps-0">
                      <bdi>{bot.token}</bdi>
                    </td>
                    <td className="text-muted-foreground">{company}</td>
                    <td className="max-md:w-full max-md:pt-1">{t(`what.${bot.key}`)}</td>
                    <td
                      className={cn(
                        'max-md:pt-1 max-md:text-xs md:!pe-0',
                        follows === 'yes'
                          ? 'text-muted-foreground'
                          : 'font-medium text-amber-700 dark:text-amber-400',
                      )}
                    >
                      <span className="md:hidden">{t('follows')} </span>
                      {t(`followsAnswer.${follows}`)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          ))}
        </table>
      </div>
    </section>
  );
}
