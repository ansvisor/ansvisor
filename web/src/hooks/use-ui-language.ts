'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from '@/i18n/navigation';
import type { AnyUiLocale } from '@/i18n/locales';
import { getUiLanguageState, setUiLanguage, type UiLanguageState } from '@/lib/actions/ui-language';

/**
 * The person's interface language and the way to change it (LOC-005), for
 * Settings › Language and the account menu. Read once `enabled`; `pick`
 * saves it and refreshes the page, so the screen reloads in the new language
 * at once. Null picks Automatic. A pick needs no read first: the account menu
 * lists the languages at once, before `state` is in.
 */
export function useUiLanguage(enabled = true) {
  const router = useRouter();
  const [state, setState] = useState<UiLanguageState | null>(null);
  const [saving, setSaving] = useState(false);
  // Counts the picks, so a read that began before one doesn't put the old pick back.
  const picks = useRef(0);

  useEffect(() => {
    if (!enabled) return;
    let current = true;
    const before = picks.current;
    getUiLanguageState().then(
      (read) => {
        if (current && picks.current === before) setState(read);
      },
      // Unread, the list stays empty: the page still works in its language.
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [enabled]);

  const pick = useCallback(
    async (locale: AnyUiLocale | null): Promise<boolean> => {
      const before = state;
      picks.current += 1;
      if (state) setState({ ...state, selected: locale });
      setSaving(true);
      try {
        await setUiLanguage(locale);
        router.refresh();
        return true;
      } catch {
        setState(before);
        return false;
      } finally {
        setSaving(false);
      }
    },
    [router, state],
  );

  return { state, saving, pick };
}
