import { cookies, headers } from 'next/headers';
import { getRequestConfig } from 'next-intl/server';
import { canPreviewLocales } from '@/lib/i18n/preview';
import { chooseLocale } from '@/lib/i18n/resolve-locale';
import { UI_LOCALE_COOKIE, parseUiLocaleCookie } from '@/lib/i18n/ui-locale-cookie';
import { TOOL_LOCALE_HEADER } from '@/lib/public-tools/tools';
import { isUiLocale } from './locales';
import { loadMessages } from './messages';

/**
 * The language of the screen is the person's own (LOC-005), not the address's:
 * the address always says en (or nothing), so the locale comes from their
 * cookie, then their browser. A language, or a key, with no text yet shows
 * English (loadMessages). The free public tools are the exception: search
 * engines read them, so their address names the language (the proxy's header).
 */
export default getRequestConfig(async () => {
  const [cookieStore, headerStore] = await Promise.all([cookies(), headers()]);
  const toolLocale = headerStore.get(TOOL_LOCALE_HEADER);
  if (isUiLocale(toolLocale)) {
    return { locale: toolLocale, messages: await loadMessages(toolLocale) };
  }
  const locale = await chooseLocale({
    picked: parseUiLocaleCookie(cookieStore.get(UI_LOCALE_COOKIE)?.value)?.locale ?? null,
    acceptLanguage: headerStore.get('accept-language'),
    canPreview: canPreviewLocales,
  });

  return { locale, messages: await loadMessages(locale) };
});
