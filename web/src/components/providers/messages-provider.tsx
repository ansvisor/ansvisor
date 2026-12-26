'use client';

import { use, type ReactNode } from 'react';
import { NextIntlClientProvider } from 'next-intl';
import { loadMessages, type Messages } from '@/i18n/messages';
import type { AnyUiLocale } from '@/i18n/locales';

/** Each language's texts, read once per page load (and once per server). */
const loaded = new Map<AnyUiLocale, Promise<Messages>>();

function messagesOf(locale: AnyUiLocale): Promise<Messages> {
  let messages = loaded.get(locale);
  if (!messages) {
    messages = loadMessages(locale).then((texts) => {
      // English that didn't arrive: an error, not a page of raw keys.
      if (!texts) throw new Error('The interface texts could not be loaded');
      return texts;
    });
    // A failed download is asked for again by the next page, not kept.
    messages.catch(() => loaded.delete(locale));
    loaded.set(locale, messages);
  }
  return messages;
}

/**
 * The texts for the client components, from a file of their own per language.
 * As a prop of the layout they were written into every page's HTML, and sent
 * again with every refresh: 1.4 MB the browser could never keep. A file with
 * its content in its name is downloaded once.
 *
 * The page's HTML has the texts in place already; the browser waits for the
 * file only to take the page over.
 */
export function MessagesProvider({
  locale,
  timeZone,
  children,
}: {
  locale: AnyUiLocale;
  /** The server's, so a time reads the same there and here. */
  timeZone: string;
  children: ReactNode;
}) {
  const messages = use(messagesOf(locale));
  return (
    <NextIntlClientProvider locale={locale} messages={messages} timeZone={timeZone}>
      {children}
    </NextIntlClientProvider>
  );
}
