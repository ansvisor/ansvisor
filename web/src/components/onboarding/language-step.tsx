'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { ArrowRight, Check, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { SETUP_ACTION_CLASS } from '@/components/onboarding/setup-step';
import { useRouter } from '@/i18n/navigation';
import { LOCALE_NAMES, type UiLocale } from '@/i18n/locales';
import { setUiLanguage } from '@/lib/actions/ui-language';
import { track } from '@/lib/analytics';
import { cn } from '@/lib/utils';

/**
 * Before setup, for someone who hasn't chosen the language of their screens
 * (owner, 2026-12-27): each language in its own name, the browser's picked
 * already, so most people only press Continue. The page then opens setup in
 * it. Not the brand's target language, which the Brand step asks for.
 */
export function LanguageStep({
  options,
  automatic,
}: {
  options: readonly UiLocale[];
  /** The browser's language among them: the one the page is shown in. */
  automatic: UiLocale;
}) {
  const t = useTranslations('onboarding.language');
  const router = useRouter();
  const [picked, setPicked] = useState(automatic);
  // Stays on after the save: the layout puts setup in this screen's place.
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);

  async function go() {
    setSaving(true);
    setFailed(false);
    try {
      await setUiLanguage(picked);
      track('onboarding_language_picked', { locale: picked, changed: picked !== automatic });
      router.refresh();
    } catch {
      setFailed(true);
      setSaving(false);
    }
  }

  return (
    <div className="flex min-h-[calc(100svh-4rem)] flex-col md:min-h-svh md:px-8 md:pt-16 md:pb-8">
      <div
        data-slot="language-step"
        className="m-auto flex w-full flex-col bg-background p-6 md:max-w-3xl md:rounded-2xl md:border md:p-10 md:shadow-2xl dark:border-white/20"
      >
        <h1 id="language-step-title" className="text-2xl font-bold tracking-tight">
          {t('title')}
        </h1>
        <p className="mt-1.5 text-sm text-muted-foreground">{t('body')}</p>

        <div
          role="radiogroup"
          aria-labelledby="language-step-title"
          className="mt-6 grid grid-cols-2 gap-2 sm:grid-cols-3"
        >
          {options.map((code) => {
            const on = code === picked;
            return (
              <button
                key={code}
                type="button"
                role="radio"
                aria-checked={on}
                lang={code}
                data-locale={code}
                disabled={saving}
                onClick={() => setPicked(code)}
                className={cn(
                  'flex h-11 cursor-pointer items-center justify-between gap-2 rounded-lg border px-3 text-start text-sm font-medium transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-default',
                  on
                    ? 'border-amber-500 bg-amber-50 dark:bg-amber-500/10'
                    : 'bg-card hover:bg-muted/50',
                )}
              >
                {LOCALE_NAMES[code]}
                {on && (
                  <Check
                    className="size-4 shrink-0 text-amber-600 dark:text-amber-400"
                    aria-hidden
                  />
                )}
              </button>
            );
          })}
        </div>

        {failed && (
          <p role="alert" className="mt-4 text-sm text-destructive">
            {t('failed')}
          </p>
        )}

        <div className="mt-6 flex justify-end">
          <Button
            className={cn(SETUP_ACTION_CLASS, 'max-sm:w-full')}
            disabled={saving}
            onClick={() => void go()}
          >
            {t('continue')}
            {saving ? (
              <Loader2 className="animate-spin" data-icon="inline-end" />
            ) : (
              <ArrowRight data-icon="inline-end" className="rtl:rotate-180" />
            )}
          </Button>
        </div>
      </div>
    </div>
  );
}
