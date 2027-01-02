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
 * The early access example is Nike's, next to Nike's competitors: its texts
 * name Nike where a customer's own results say "you" (`simulation.example`).
 */
export function ExampleWords({ children }: { children: ReactNode }) {
  const locale = useLocale();
  const timeZone = useTimeZone();
  const messages = useMessages() as Texts;
  const worded = useMemo(() => {
    const simulation = messages.simulation as Texts;
    return { ...messages, simulation: replaced(simulation, simulation.example as Texts) };
  }, [messages]);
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
