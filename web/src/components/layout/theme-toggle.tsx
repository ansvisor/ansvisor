'use client';

import { useCallback, useSyncExternalStore } from 'react';
import { useTranslations } from 'next-intl';
import { useTheme } from 'next-themes';
import { Moon, Sun } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FootHint } from '@/components/layout/foot-hint';

const emptySubscribe = () => () => {};

/**
 * Switches the dashboard between light and dark, in the sidebar's bottom row
 * and the mobile menu. Light is the default (the ThemeProvider in
 * [locale]/layout.tsx); next-themes remembers the choice per browser. The
 * theme isn't known before mount, so it shows the light state until then,
 * as the logo does. `hint` shows two words over it on hover (the sidebar's
 * bottom row, as its neighbours) in place of the browser's own label; the
 * button keeps its name for screen readers either way.
 */
export function ThemeToggle({ className, hint = false }: { className?: string; hint?: boolean }) {
  const t = useTranslations('nav');
  const { resolvedTheme, setTheme } = useTheme();
  const mounted = useSyncExternalStore(
    emptySubscribe,
    useCallback(() => true, []),
    useCallback(() => false, []),
  );
  const dark = mounted && resolvedTheme === 'dark';
  const label = dark ? t('switchToLight') : t('switchToDark');

  const button = (
    <Button
      variant="ghost"
      size="icon-sm"
      className={className}
      onClick={() => setTheme(dark ? 'light' : 'dark')}
      aria-label={label}
      title={hint ? undefined : label}
    >
      {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
    </Button>
  );
  if (!hint) return button;
  return <FootHint text={t(dark ? 'hints.light' : 'hints.dark')}>{button}</FootHint>;
}
