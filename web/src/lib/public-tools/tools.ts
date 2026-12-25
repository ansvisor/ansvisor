import {
  DEFAULT_LOCALE,
  TRANSLATED_LOCALES,
  type AnyUiLocale,
  type UiLocale,
} from '@/i18n/locales';
import { stripLocalePrefix } from '@/i18n/strip-locale';

/**
 * The free public tools (/tools/<slug>, no account needed), in one list: a new
 * tool adds itself here, and with that
 *
 * - search engines may open it (app/robots.ts, publicToolMetadata), while the
 *   rest of the app stays closed to them;
 * - it has an address per language, /tools/<slug> in English and
 *   /tools/<slug>/tr and so on (the proxy hands the language to request.ts);
 * - PostHog, Vercel Analytics and Google Analytics stay off on it;
 * - public-tools-safety.test.ts follows everything its page loads.
 *
 * Its words for search engines are in words.ts and toolSearch (messages), and
 * its share image comes from scripts/tool-share-images.mjs.
 *
 * Its page is app/[locale]/tools/<slug>/[[...lang]]/page.tsx: see the
 * robots.txt builder's. A plain module: the proxy, the server and the browser
 * all read it.
 */
export interface PublicTool {
  slug: string;
  /**
   * What the page may reach. `nothing`: it runs in the browser alone, and what
   * a visitor types never leaves it. `public-api`: it may also call our own
   * /api/public/ routes, which check and limit what they are sent.
   */
  reaches: 'nothing' | 'public-api';
}

export const PUBLIC_TOOLS = [
  { slug: 'robots-txt-builder', reaches: 'nothing' },
  { slug: 'agent-readiness', reaches: 'public-api' },
  { slug: 'compare-agent-readiness', reaches: 'public-api' },
  { slug: 'feed-checker', reaches: 'nothing' },
  { slug: 'ai-bot-log-checker', reaches: 'nothing' },
] as const satisfies readonly PublicTool[];

export type PublicToolSlug = (typeof PUBLIC_TOOLS)[number]['slug'];

/** A kept comparison's id in its address, /tools/compare-agent-readiness?c=<id> (#3848). */
export const COMPARISON_PARAM = 'c';

/** Under it, nothing but the tools: web/vercel.json leaves its noindex header off here. */
export const PUBLIC_TOOLS_PREFIX = '/tools/';

/** The request header the proxy puts a tool address's language in (i18n/request.ts reads it). */
export const TOOL_LOCALE_HEADER = 'x-ansvisor-tool-locale';

/** A tool's address in a language: English has none in it, the others their code in lower case. */
export function publicToolPath(slug: PublicToolSlug, locale: AnyUiLocale = DEFAULT_LOCALE): string {
  const path = `${PUBLIC_TOOLS_PREFIX}${slug}`;
  return (TRANSLATED_LOCALES as readonly string[]).includes(locale) && locale !== DEFAULT_LOCALE
    ? `${path}/${locale.toLowerCase()}`
    : path;
}

/** A tool's address in every language, and the one for any other: what hreflang names. */
export function publicToolLanguages(slug: PublicToolSlug): Record<string, string> {
  return {
    ...Object.fromEntries(TRANSLATED_LOCALES.map((code) => [code, publicToolPath(slug, code)])),
    'x-default': publicToolPath(slug, DEFAULT_LOCALE),
  };
}

/** The folder in public/ of the tools' share images, drawn by scripts/tool-share-images.mjs. */
export const SHARE_IMAGES = '/og/tools/';

/** The picture a link to a tool shows when shared: 1200×630, one for every language. */
export function toolShareImage(slug: PublicToolSlug): string {
  return `${SHARE_IMAGES}${slug}.png`;
}

/** The language the last part of a tool's address names; null when it names none. */
export function toolLocaleOf(segments: readonly string[] | undefined): UiLocale | null {
  if (!segments || segments.length === 0) return DEFAULT_LOCALE;
  if (segments.length > 1) return null;
  return (
    TRANSLATED_LOCALES.find(
      (code) => code !== DEFAULT_LOCALE && code.toLowerCase() === segments[0],
    ) ?? null
  );
}

/** The tool and language an address names, with or without the /en prefix; null for any other. */
export function publicToolAt(
  pathname: string | null | undefined,
): { slug: PublicToolSlug; locale: UiLocale } | null {
  if (!pathname) return null;
  const path = stripLocalePrefix(pathname).replace(/\/$/, '');
  if (!path.startsWith(PUBLIC_TOOLS_PREFIX)) return null;
  const [slug, ...rest] = path.slice(PUBLIC_TOOLS_PREFIX.length).split('/');
  const tool = PUBLIC_TOOLS.find((t) => t.slug === slug);
  const locale = toolLocaleOf(rest);
  return tool && locale ? { slug: tool.slug, locale } : null;
}

/** Whether analytics stay off at an address: a tool's own, and anything else under /tools/. */
export function isPublicToolPath(pathname: string | null | undefined): boolean {
  return Boolean(pathname && stripLocalePrefix(pathname).startsWith(PUBLIC_TOOLS_PREFIX));
}
