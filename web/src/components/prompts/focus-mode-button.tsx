'use client';

import { useEffect } from 'react';
import { useTranslations } from 'next-intl';
import { Maximize2, Minimize2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { escapeLeavesFocus } from '@/lib/prompts/table-focus';

/**
 * The Tracked table's focus mode switch, beside its search button (owner,
 * 24 Dec 2026). Off, an icon like the search button; on, "Exit" with its
 * key, Esc, in sight, so the way back is never hidden. From md up only: on
 * a phone the page is the table already.
 */
export function FocusModeButton({
  on,
  onChange,
}: {
  on: boolean;
  onChange: (on: boolean) => void;
}) {
  const t = useTranslations('prompts.focusMode');

  // Esc leaves it, unless a popup or a field has it first (escapeLeavesFocus).
  useEffect(() => {
    if (!on) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (escapeLeavesFocus(event, document)) onChange(false);
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => document.removeEventListener('keydown', onKeyDown, true);
  }, [on, onChange]);

  return (
    <Tooltip>
      <TooltipTrigger
        delay={300}
        closeDelay={0}
        render={
          <Button
            type="button"
            variant="outline"
            size={on ? 'default' : 'icon'}
            aria-pressed={on}
            aria-label={on ? t('exitLabel') : t('enter')}
            data-action="prompts.focusMode"
            onClick={() => onChange(!on)}
            className="hidden shrink-0 gap-1.5 text-muted-foreground hover:text-foreground md:inline-flex"
          />
        }
      >
        {on ? (
          <>
            <Minimize2 className="h-3.5 w-3.5" aria-hidden />
            <span className="text-xs">{t('exit')}</span>
            <kbd className="rounded-[4px] border px-1 font-sans text-[11px] font-normal text-muted-foreground">
              {t('escKey')}
            </kbd>
          </>
        ) : (
          <Maximize2 className="h-3.5 w-3.5" aria-hidden />
        )}
      </TooltipTrigger>
      <TooltipContent side="bottom">{on ? t('exitHint') : t('enterHint')}</TooltipContent>
    </Tooltip>
  );
}
