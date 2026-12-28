'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Loader2, Play } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { InfoTip } from '@/components/settings/info-tip';

/**
 * The last step of every window that adds prompts (owner, 28 Dec 2026): Track
 * now has the AI engines asked right away, Just add leaves the first answers
 * to the next daily run. The (i) says so. `busyLabel`: said on the pressed
 * button while it works, such as an import's count.
 */
export function AddChoice({
  onAdd,
  busy = false,
  disabled = false,
  busyLabel,
}: {
  onAdd: (choice: { start: boolean }) => void;
  busy?: boolean;
  disabled?: boolean;
  busyLabel?: string;
}) {
  const t = useTranslations('prompts.addChoice');
  const [pressed, setPressed] = useState<'track' | 'add'>('track');
  const press = (which: 'track' | 'add') => {
    setPressed(which);
    onAdd({ start: which === 'track' });
  };
  const working = (which: 'track' | 'add') => busy && pressed === which;
  return (
    <div data-slot="add-choice" className="flex flex-wrap items-center justify-end gap-2">
      <InfoTip label={t('aboutLabel')} text={t('about')} />
      <Button
        type="button"
        variant="outline"
        data-action="prompts.justAdd"
        onClick={() => press('add')}
        disabled={busy || disabled}
      >
        {working('add') && <Loader2 className="me-2 h-4 w-4 animate-spin" />}
        {working('add') && busyLabel ? busyLabel : t('justAdd')}
      </Button>
      <Button
        type="button"
        data-action="prompts.addAndTrack"
        onClick={() => press('track')}
        disabled={busy || disabled}
      >
        {working('track') ? (
          <Loader2 className="me-2 h-4 w-4 animate-spin" />
        ) : (
          <Play className="me-2 h-4 w-4" />
        )}
        {working('track') && busyLabel ? busyLabel : t('trackNow')}
      </Button>
    </div>
  );
}
