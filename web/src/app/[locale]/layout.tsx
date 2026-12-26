import { hasLocale } from 'next-intl';
import { getLocale, getTimeZone } from 'next-intl/server';
import { FormatLocale } from '@/components/providers/format-locale';
import { MessagesProvider } from '@/components/providers/messages-provider';
import { notFound } from 'next/navigation';
import { ThemeProvider } from 'next-themes';
import { DirectionProvider } from '@base-ui/react/direction-provider';
import { isAnyUiLocale, localeDirection } from '@/i18n/locales';
import { routing } from '@/i18n/routing';
import { Toaster } from '@/components/ui/sonner';
import { LightOnce } from '@/components/theme/light-once';

export default async function LocaleLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;

  if (!hasLocale(routing.locales, locale)) {
    notFound();
  }

  // The address's locale is always en; the screen's language is the person's
  // own (i18n/request.ts), and formats follow it.
  const [chosen, timeZone] = await Promise.all([getLocale(), getTimeZone()]);
  const uiLocale = isAnyUiLocale(chosen) ? chosen : routing.defaultLocale;

  return (
    <ThemeProvider attribute="class" defaultTheme="light" enableSystem disableTransitionOnChange>
      {/* Every browser switched to light once (config/theme.ts). */}
      <LightOnce />
      <MessagesProvider locale={uiLocale} timeZone={timeZone}>
        <DirectionProvider direction={localeDirection(uiLocale)}>
          <FormatLocale locale={uiLocale} />
          {children}
          <Toaster richColors position="top-right" />
        </DirectionProvider>
      </MessagesProvider>
    </ThemeProvider>
  );
}
