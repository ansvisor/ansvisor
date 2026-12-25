/**
 * How the AI bot report names each bot and type (AT-011). The keys are the
 * bot list's (server/src/lib/ai-bots.json, AT-010): every bot there needs a
 * name and a type here (ai-bot-names.test.ts checks).
 */

export const BOT_TYPES = ['training', 'search', 'user'] as const;
export type BotType = (typeof BOT_TYPES)[number];

export const AI_BOT_NAMES: Record<string, string> = {
  gptbot: 'GPTBot',
  'oai-searchbot': 'OAI-SearchBot',
  'chatgpt-user': 'ChatGPT-User',
  claudebot: 'ClaudeBot',
  'claude-searchbot': 'Claude-SearchBot',
  'claude-user': 'Claude-User',
  perplexitybot: 'PerplexityBot',
  'perplexity-user': 'Perplexity-User',
  duckassistbot: 'DuckAssistBot',
  'mistralai-index': 'MistralAI-Index',
  'mistralai-user': 'MistralAI-User',
};

/**
 * Each bot's type, as the list has it: a training crawler, a search crawler
 * or a fetcher a person's question sends (the robots.txt builder groups by it).
 */
export const AI_BOT_TYPES: Record<string, BotType> = {
  gptbot: 'training',
  'oai-searchbot': 'search',
  'chatgpt-user': 'user',
  claudebot: 'training',
  'claude-searchbot': 'search',
  'claude-user': 'user',
  perplexitybot: 'search',
  'perplexity-user': 'user',
  duckassistbot: 'search',
  'mistralai-index': 'search',
  'mistralai-user': 'user',
};

/** The company that runs each bot, as the list has it. */
export const AI_BOT_COMPANIES: Record<string, string> = {
  gptbot: 'OpenAI',
  'oai-searchbot': 'OpenAI',
  'chatgpt-user': 'OpenAI',
  claudebot: 'Anthropic',
  'claude-searchbot': 'Anthropic',
  'claude-user': 'Anthropic',
  perplexitybot: 'Perplexity',
  'perplexity-user': 'Perplexity',
  duckassistbot: 'DuckDuckGo',
  'mistralai-index': 'Mistral',
  'mistralai-user': 'Mistral',
};

/** A bot's name, or its key when it isn't known. */
export function botName(key: string): string {
  return AI_BOT_NAMES[key] ?? key;
}
