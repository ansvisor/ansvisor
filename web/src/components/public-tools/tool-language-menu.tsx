'use client';

import { useTranslations } from 'next-intl';
import { Check, ChevronDown, Globe } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { buttonVariants } from '@/components/ui/button-variants';
import { LOCALE_NAMES, TRANSLATED_LOCALES, type UiLocale } from '@/i18n/locales';
import { publicToolPath, type PublicToolSlug } from '@/lib/public-tools/tools';

/** A tool's languages, each a link to its own address: nothing is saved about the visitor. */
export function ToolLanguageMenu({ slug, locale }: { slug: PublicToolSlug; locale: UiLocale }) {
  const t = useTranslations('auth');
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={t('languageCurrent', { language: LOCALE_NAMES[locale] })}
        className={buttonVariants({ variant: 'ghost', className: 'text-muted-foreground' })}
      >
        <Globe aria-hidden />
        <span lang={locale} className="max-sm:hidden">
          {LOCALE_NAMES[locale]}
        </span>
        <ChevronDown className="size-3.5 max-sm:hidden" aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        {TRANSLATED_LOCALES.map((code) => (
          <DropdownMenuItem
            key={code}
            lang={code}
            className="px-2.5 py-1.5"
            render={<a href={publicToolPath(slug, code)} hrefLang={code} />}
          >
            <span className="flex-1">{LOCALE_NAMES[code]}</span>
            {code === locale && <Check className="text-primary" aria-hidden />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
