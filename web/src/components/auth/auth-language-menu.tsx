'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Check, ChevronDown, Globe } from 'lucide-react';
import { useRouter } from '@/i18n/navigation';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { LOCALE_NAMES, type AnyUiLocale } from '@/i18n/locales';
import { setSignUpUiLanguage } from '@/lib/actions/ui-language';

/** What the language button offers, and the one it shows (getSignUpLanguageState). */
export type AuthLanguages = { options: AnyUiLocale[]; selected: AnyUiLocale };

/**
 * The language button at the top of sign-up and log-in: the language of the
 * screens before signing in. Before the account exists, in the visitor's
 * cookie only (setSignUpUiLanguage), and the page then reloads in it; saved on
 * their profile when they first sign in, unless they already chose one
 * (sign-in-locale.ts). Shown only while more than one language is offered.
 */
export function AuthLanguageMenu({ options, selected }: AuthLanguages) {
  const t = useTranslations('auth');
  const router = useRouter();
  const [language, setLanguage] = useState(selected);
  const [changing, setChanging] = useState(false);

  async function choose(locale: AnyUiLocale) {
    if (locale === language) return;
    const before = language;
    setLanguage(locale);
    setChanging(true);
    try {
      await setSignUpUiLanguage(locale);
      router.refresh();
    } catch {
      setLanguage(before);
      toast.error(t('languageFailed'));
    } finally {
      setChanging(false);
    }
  }

  if (options.length < 2) return null;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        data-slot="auth-language"
        aria-label={t('languageCurrent', { language: LOCALE_NAMES[language] })}
        disabled={changing}
        className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg ps-2.5 pe-3 text-sm font-medium text-muted-foreground outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-60 aria-expanded:bg-muted aria-expanded:text-foreground dark:hover:bg-muted/50 dark:aria-expanded:bg-muted/50"
      >
        <Globe className="size-4" aria-hidden />
        <span lang={language}>{LOCALE_NAMES[language]}</span>
        <ChevronDown className="ms-0.5 size-3.5" aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        {options.map((code) => (
          <DropdownMenuItem
            key={code}
            lang={code}
            data-locale={code}
            disabled={changing}
            onClick={() => void choose(code)}
            className="px-2.5 py-1.5"
          >
            <span className="flex-1">{LOCALE_NAMES[code]}</span>
            {code === language && <Check className="text-primary" aria-hidden />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
