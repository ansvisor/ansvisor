import type { Metadata } from 'next';
import { Geist, Geist_Mono, Inter, Plus_Jakarta_Sans } from 'next/font/google';
import { getLocale } from 'next-intl/server';
import { localeDirection } from '@/i18n/locales';
import { PostHogProvider } from '@/components/providers/posthog-provider';
import { PageAnalytics } from '@/components/analytics/page-analytics';
import { Ga4Script } from '@/components/analytics/ga4-script';
import './globals.css';

const geistSans = Geist({
  variable: '--font-geist-sans',
  subsets: ['latin'],
});

const geistMono = Geist_Mono({
  variable: '--font-geist-mono',
  subsets: ['latin'],
});

const inter = Inter({
  variable: '--font-inter',
  subsets: ['latin'],
});

const jakarta = Plus_Jakarta_Sans({
  variable: '--font-jakarta',
  subsets: ['latin'],
});

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL || 'https://app.ansvisor.com'),
  title: {
    default: 'Ansvisor',
    template: '%s | Ansvisor',
  },
  description:
    "Monitor, analyze, and optimize your brand's visibility in AI-powered search engines.",
  openGraph: {
    title: 'Ansvisor',
    description:
      'Track how AI search engines mention your brand — ChatGPT, Gemini, Google AI, Claude.',
    url: '/',
    siteName: 'Ansvisor',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Ansvisor',
    description:
      'Track how AI search engines mention your brand — ChatGPT, Gemini, Google AI, Claude.',
  },
  // The product app at app.ansvisor.com should not appear in search results;
  // ansvisor.com (the Webflow marketing site) is the indexable surface.
  robots: {
    index: false,
    follow: false,
    googleBot: {
      index: false,
      follow: false,
    },
  },
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // The language and its direction (rtl is ready for Arabic, which is off
  // until the app has RTL support: see localeDirection).
  const locale = await getLocale().catch(() => 'en');
  return (
    <html
      lang={locale}
      dir={localeDirection(locale)}
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable} ${inter.variable} ${jakarta.variable}`}
    >
      <body suppressHydrationWarning className="font-sans antialiased">
        <PostHogProvider />
        <Ga4Script />
        {children}
        <PageAnalytics />
      </body>
    </html>
  );
}
