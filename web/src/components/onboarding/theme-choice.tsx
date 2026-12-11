'use client';

import { useCallback, useSyncExternalStore } from 'react';
import { useTranslations } from 'next-intl';
import { useTheme } from 'next-themes';
import { Moon, Sun } from 'lucide-react';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';

const emptySubscribe = () => () => {};

/**
 * Light or dark, in onboarding's corner: a new person starts on
 * NEW_USER_THEME (light) with no menu yet to find the sun/moon button in.
 * A click switches at once and is kept like the menu's button keeps it
 * (next-themes, per browser). Two icons only, so nothing reaches the card:
 * where to change it later shows on hover. Never blocks a step.
 */
export function ThemeChoice({ className }: { className?: string }) {
  const t = useTranslations('onboarding.theme');
  const { resolvedTheme, setTheme } = useTheme();
  const mounted = useSyncExternalStore(
    emptySubscribe,
    useCallback(() => true, []),
    useCallback(() => false, []),
  );
  const current = mounted ? resolvedTheme : undefined;
  const options = [
    { value: 'light', label: t('light'), Icon: Sun },
    { value: 'dark', label: t('dark'), Icon: Moon },
  ] as const;

  return (
    <Tooltip>
      <TooltipTrigger
        delay={300}
        closeDelay={0}
        render={
          <div
            data-slot="theme-choice"
            role="radiogroup"
            aria-label={t('label')}
            className={cn(
              'inline-flex rounded-full border bg-background/90 p-0.5 shadow-sm backdrop-blur',
              className,
            )}
          />
        }
      >
        {options.map(({ value, label, Icon }) => {
          const on = current === value;
          return (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={on}
              aria-label={label}
              onClick={() => setTheme(value)}
              className={cn(
                'inline-flex size-7 items-center justify-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50',
                on
                  ? 'bg-foreground text-background'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <Icon className="h-3.5 w-3.5" aria-hidden />
            </button>
          );
        })}
      </TooltipTrigger>
      <TooltipContent side="bottom" className="max-w-56">
        {t('hint')}
      </TooltipContent>
    </Tooltip>
  );
}
