'use client';

import { useMemo, type ReactNode } from 'react';
import { NextIntlClientProvider, useLocale, useMessages, useTimeZone } from 'next-intl';

type Texts = { [key: string]: string | Texts };

/** `over`'s texts in place of the same ones of `texts`. */
function replaced(texts: Texts, over: Texts): Texts {
  const all = { ...texts };
  for (const [key, value] of Object.entries(over)) {
    const was = all[key];
    all[key] = typeof value === 'string' || typeof was !== 'object' ? value : replaced(was, value);
  }
  return all;
}

/**
 * An early access area's example is Nike's, next to Nike's competitors: its
 * texts name Nike where a customer's own results say "you"
 * (`simulation.example`, `ads.example`).
 */
export function ExampleWords({
  area,
  children,
}: {
  area: 'simulation' | 'ads';
  children: ReactNode;
}) {
  const locale = useLocale();
  const timeZone = useTimeZone();
  const messages = useMessages() as Texts;
  const worded = useMemo(() => {
    const texts = messages[area] as Texts;
    return { ...messages, [area]: replaced(texts, texts.example as Texts) };
  }, [messages, area]);
  return (
    <NextIntlClientProvider
      locale={locale}
      timeZone={timeZone}
      messages={worded as ReturnType<typeof useMessages>}
    >
      {children}
    </NextIntlClientProvider>
  );
}
