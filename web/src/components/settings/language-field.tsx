'use client';

import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { SuggestTranslationLink } from '@/components/settings/suggest-translation';
import { useUiLanguage } from '@/hooks/use-ui-language';
import { LOCALE_NAMES, type AnyUiLocale } from '@/i18n/locales';

/**
 * The name a language is listed with: its own (Türkçe, Deutsch), with no
 * mark for those still being translated.
 */
export function useLanguageLabel() {
  return (locale: AnyUiLocale) => LOCALE_NAMES[locale];
}

/** Automatic's value in the dropdown: the person picked no language (null). */
const AUTOMATIC = 'automatic';

/**
 * Settings › Language & time › Language (LOC-005): the language of the
 * person's own screens, never the workspace's and never a brand's content
 * language. A dropdown (the redesign, 2026-11-30, in place of the long open
 * list): Automatic first, then each language in its own name. Saved as it is
 * picked.
 */
export function LanguageField() {
  const t = useTranslations('settings.language');
  const label = useLanguageLabel();
  const { state, saving, pick } = useUiLanguage();

  async function choose(locale: AnyUiLocale | null) {
    if (locale === (state?.selected ?? null)) return;
    const saved = await pick(locale);
    if (saved) toast.success(t('saved'));
    else toast.error(t('saveFailed'));
  }

  const items = state
    ? [
        { value: AUTOMATIC, label: t('automatic', { language: LOCALE_NAMES[state.automatic] }) },
        ...state.options.map((locale) => ({ value: locale, label: label(locale) })),
      ]
    : [];

  return (
    <div className="space-y-2" data-slot="account-language">
      <Label id="ui-language-label" htmlFor="ui-language">
        {t('label')}
      </Label>
      {state ? (
        <Select
          items={items}
          value={state.selected ?? AUTOMATIC}
          onValueChange={(value) => {
            if (typeof value !== 'string') return;
            void choose(value === AUTOMATIC ? null : (value as AnyUiLocale));
          }}
          disabled={saving}
        >
          <SelectTrigger id="ui-language" aria-labelledby="ui-language-label" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {items.map((item) => (
              <SelectItem key={item.value} value={item.value} data-locale={item.value}>
                {item.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : (
        <Skeleton className="h-8 w-full" />
      )}
      <p className="text-xs text-muted-foreground">{t('hint')}</p>
      {state && !state.preview && state.options.length === 1 && (
        <p className="text-xs text-muted-foreground">{t('moreSoon')}</p>
      )}
      {state?.preview && <p className="text-xs text-muted-foreground">{t('preview')}</p>}
      {/* Only in a language but English (LOC-009). */}
      <SuggestTranslationLink />
    </div>
  );
}
