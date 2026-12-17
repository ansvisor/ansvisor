import type { CSSProperties } from 'react';
import { ENGINE_NAMES, platformLabel } from '@/config/platform-labels';
import { cn } from '@/lib/utils';

/** The engines with a mark of their own. */
type KnownAIProvider =
  | 'openai'
  | 'anthropic'
  | 'google'
  | 'googleAio'
  | 'googleAiMode'
  | 'perplexity'
  | 'copilot'
  | 'xai'
  | 'meta'
  | 'naver'
  | 'wenxin';

/**
 * An engine with a mark, or `other:{id}` for a platform or model not known
 * here: it shows its own name's initial, never another engine's mark.
 */
export type AIProviderKey = KnownAIProvider | `other:${string}`;

/**
 * Each platform's mark lives in `/public/platforms/` as an SVG with a square
 * viewBox cut close to the mark's bounds, so every logo fills its box the
 * same way. Only its shape counts: it is drawn as a mask in one colour.
 */
const AI_PROVIDER_META: Record<KnownAIProvider, { label: string; icon: string }> = {
  openai: { label: 'ChatGPT', icon: '/platforms/chatgpt.svg' },
  anthropic: { label: 'Claude', icon: '/platforms/claude.svg' },
  google: { label: 'Gemini', icon: '/platforms/gemini.svg' },
  googleAio: { label: 'Google AI Overviews', icon: '/platforms/google.svg' },
  // AI Mode runs on Gemini, so it shows the Gemini mark.
  googleAiMode: { label: 'Google AI Mode', icon: '/platforms/gemini.svg' },
  perplexity: { label: 'Perplexity', icon: '/platforms/perplexity.svg' },
  copilot: { label: 'Microsoft Copilot', icon: '/platforms/copilot.svg' },
  xai: { label: 'Grok', icon: '/platforms/grok.svg' },
  meta: { label: 'Meta AI', icon: '/platforms/meta.svg' },
  naver: { label: ENGINE_NAMES['naver-web'], icon: '/platforms/naver.svg' },
  wenxin: { label: ENGINE_NAMES['wenxin-web'], icon: '/platforms/wenxin.svg' },
};

const OTHER = 'other:';

/**
 * The engine a platform id, model id or engine name belongs to, or null.
 * Case doesn't count, so a name ("ChatGPT with ads", "Claude Sonnet 5")
 * reads as its id does.
 */
function knownProvider(id: string): KnownAIProvider | null {
  // An API platform's name ("Gemini API") is its engine's.
  const key = id.toLowerCase().replace(/ api$/, '');

  // ChatGPT's app, Shopping and ads, and OpenAI's models (gpt-…, o3, o4-mini).
  if (
    key.startsWith('chatgpt') ||
    key.startsWith('gpt-') ||
    key.startsWith('openai') ||
    /^o\d/.test(key)
  ) {
    return 'openai';
  }
  if (key.startsWith('claude')) return 'anthropic';
  if (key.startsWith('perplexity') || key.startsWith('sonar')) return 'perplexity';
  if (key.startsWith('copilot') || key === 'microsoft copilot' || key === 'bing ai mode') {
    return 'copilot';
  }
  if (key.startsWith('grok')) return 'xai';
  if (
    key === 'google ai overviews' ||
    key === 'google ai overview' ||
    key === 'google-aio' ||
    key === 'google-ai-overviews'
  ) {
    return 'googleAio';
  }
  if (
    key === 'google ai mode' ||
    key === 'google-ai-mode' ||
    key === 'google-aimode' ||
    key === 'ai-mode'
  ) {
    return 'googleAiMode';
  }
  if (key.startsWith('gemini') || key === 'google gemini') return 'google';
  if (key.startsWith('meta-ai') || key === 'meta ai' || key.startsWith('llama-')) return 'meta';
  if (key.startsWith('naver')) return 'naver';
  // Baidu's Wenxin app answers with its ERNIE models.
  if (key.startsWith('wenxin') || key.startsWith('ernie')) return 'wenxin';
  // The Gemini app names its model without "Gemini": its answers come with
  // "3.1 Flash-Lite", "3.5 Flash-Lite" or "4 Hydrogen" (Anakin, Dec 2026).
  // No other engine reports a bare version number and a name.
  if (/^\d+(\.\d+)* [a-z]/.test(key)) return 'google';
  return null;
}

/**
 * The engine whose mark to show. The platform decides when there is one;
 * the model only stands in without it. One not known here is `other:{id}`,
 * drawn as its name's initial: it must not pass for ChatGPT.
 */
export function resolveAIProvider(model: string, platform?: string): AIProviderKey {
  const id = platform || model;
  return knownProvider(id) ?? `${OTHER}${id}`;
}

export function getAIProviderDisplayName(provider: AIProviderKey): string {
  if (provider.startsWith(OTHER)) return platformLabel(provider.slice(OTHER.length));
  return AI_PROVIDER_META[provider as KnownAIProvider].label;
}

/** The first letter or digit of a name, for a platform without a mark. */
function initialOf(name: string): string {
  return name.match(/[\p{L}\p{N}]/u)?.[0]?.toUpperCase() ?? '?';
}

/**
 * The logo as a CSS mask over the text colour, so every mark is drawn in one
 * colour that follows the theme (black on light, white on dark).
 */
function logoMask(icon: string): CSSProperties {
  const image = `url(${icon})`;
  return {
    maskImage: image,
    WebkitMaskImage: image,
    maskSize: 'contain',
    WebkitMaskSize: 'contain',
    maskPosition: 'center',
    WebkitMaskPosition: 'center',
    maskRepeat: 'no-repeat',
    WebkitMaskRepeat: 'no-repeat',
  };
}

export function AIProviderAvatar({
  provider,
  className,
  plain = false,
}: {
  provider: AIProviderKey;
  /** Size and colour; the logo takes the text colour (`text-foreground` by default). */
  className?: string;
  /**
   * Just the logo, filling the box, for rows where it stands beside the
   * platform's name. Otherwise a round badge with the logo at 60% inside.
   */
  plain?: boolean;
}) {
  const label = getAIProviderDisplayName(provider);

  // A platform without a mark: its initial in a round badge, plain or not.
  if (provider.startsWith(OTHER)) {
    return (
      <span
        title={label}
        aria-label={label}
        className={cn(
          'flex h-5 w-5 shrink-0 items-center justify-center rounded-full border bg-background text-[10px] font-bold text-foreground',
          className,
        )}
      >
        {initialOf(label)}
      </span>
    );
  }

  const { icon } = AI_PROVIDER_META[provider as KnownAIProvider];
  return (
    <span
      title={label}
      aria-label={label}
      className={cn(
        'flex h-5 w-5 shrink-0 items-center justify-center text-foreground',
        !plain && 'rounded-full border bg-background',
        className,
      )}
    >
      <span
        aria-hidden="true"
        className={cn('block bg-current', plain ? 'h-full w-full' : 'h-3/5 w-3/5')}
        style={logoMask(icon)}
      />
    </span>
  );
}
