'use client';

import Image from 'next/image';
import { useTranslations } from 'next-intl';
import { useBrandShine } from '@/hooks/use-brand-shine';
import { siteConfig } from '@/config/site';
import { cn } from '@/lib/utils';

/**
 * The logo in a small rounded square, above the title on sign-up and log-in.
 * The auth pages' logos carry the logo dot's gold (#E3B66A, 2026-12-05). The
 * menu's brand light crosses it, over the logo, once a session and each time
 * the pointer comes onto it, and it opens the website in a new tab (owner,
 * 2026-12-16).
 */
export function AuthMark() {
  const t = useTranslations('auth');
  const shine = useBrandShine('auth');
  const logo = 'size-8 shrink-0';

  return (
    <a
      href={siteConfig.links.website}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={t('logoLink')}
      data-slot="auth-mark"
      className="brand-shine brand-shine-over flex size-13 items-center justify-center overflow-hidden rounded-[14px] border bg-background outline-none transition-colors hover:border-foreground/20 focus-visible:ring-3 focus-visible:ring-ring/50"
      {...shine}
    >
      <Image
        src="/logo_light_gold.svg"
        alt=""
        width={32}
        height={32}
        className={cn(logo, 'dark:hidden')}
        priority
      />
      <Image
        src="/logo_dark_gold.svg"
        alt=""
        width={32}
        height={32}
        className={cn(logo, 'hidden dark:block')}
        priority
      />
    </a>
  );
}
