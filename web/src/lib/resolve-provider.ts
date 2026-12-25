import { PLATFORM_LABELS } from '@/config/platform-labels';

/**
 * The AI platform an answer belongs to, by the name the Overview shows, from
 * the model and platform it was stored with. A plain module: the Insights
 * reads and Chosen first group by it.
 */

const MODEL_TO_PROVIDER: Record<string, string> = {
  'gpt-5-chat-latest': 'ChatGPT',
  'gpt-5-mini': 'ChatGPT',
  'gpt-4o': 'ChatGPT',
  'claude-sonnet-5': 'Claude',
  'claude-sonnet-4-6': 'Claude',
  'claude-opus-4-6': 'Claude',
  'gemini-2.5-pro': 'Gemini',
  'gemini-2.5-flash': 'Gemini',
};

// The scrapers by their engine's name; the OpenAI API platform groups with ChatGPT.
const SCRAPER_PROVIDER: Record<string, string> = {
  chatgpt: 'ChatGPT',
  'chatgpt-web': PLATFORM_LABELS['chatgpt-web'],
  'google-aio': PLATFORM_LABELS['google-aio'],
  'google-aimode': PLATFORM_LABELS['google-aimode'],
  'copilot-web': PLATFORM_LABELS['copilot-web'],
  'grok-web': PLATFORM_LABELS['grok-web'],
  'perplexity-web': PLATFORM_LABELS['perplexity-web'],
  'gemini-web': PLATFORM_LABELS['gemini-web'],
  'meta-ai-web': PLATFORM_LABELS['meta-ai-web'],
};

export function resolveProvider(
  modelUsed: string | null | undefined,
  platform?: string | null,
): string {
  if (platform && SCRAPER_PROVIDER[platform]) return SCRAPER_PROVIDER[platform];
  if (!modelUsed) return 'Unknown';
  const mapped = MODEL_TO_PROVIDER[modelUsed];
  if (mapped) return mapped;
  if (modelUsed.startsWith('gpt-')) return 'ChatGPT';
  if (modelUsed.startsWith('claude-')) return 'Claude';
  if (modelUsed.startsWith('gemini-')) return 'Gemini';
  if (modelUsed.startsWith('sonar')) return 'Perplexity';
  if (modelUsed.startsWith('grok')) return 'Grok';
  return modelUsed;
}
