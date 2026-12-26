'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { InfoTip } from '@/components/settings/info-tip';
import { BulkImportPrompts, type CollectedImport } from '@/components/prompts/bulk-import-prompts';

/**
 * Setup's Topics step, "Coming from another tool?" (#3841): the same upload
 * as Add prompts, which hands its rows to setup's next steps instead of
 * saving them.
 */
export function BringPrompts({
  brandId,
  brandName,
  existingTexts,
  region,
  room,
  initialTool,
  onBring,
}: {
  brandId: string;
  brandName: string;
  /** Prompts on the Prompts step already. */
  existingTexts: string[];
  region: string;
  /** The plan's prompt locations and how many are taken; null when unknown. */
  room: { maxPrompts: number; used: number } | null;
  /** The tool they came from (lib/signup-from.ts), picked to start with. */
  initialTool?: string;
  onBring: (collected: CollectedImport) => void;
}) {
  const t = useTranslations('onboarding.bring');
  const [open, setOpen] = useState(false);
  return (
    <div
      data-slot="setup-bring"
      className="flex items-center gap-3 rounded-lg border bg-card px-4 py-2.5 text-sm shadow-xs"
    >
      <p className="min-w-0 flex-1">
        <span className="font-medium">{t('question')}</span>{' '}
        <span className="text-muted-foreground">{t('body')}</span>
      </p>
      <InfoTip label={t('question')} text={t('tip')} />
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        {t('upload')}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle className="text-base">{t('title')}</DialogTitle>
            <DialogDescription>{t('description')}</DialogDescription>
          </DialogHeader>
          <BulkImportPrompts
            brandId={brandId}
            brandName={brandName}
            existingTexts={existingTexts}
            topics={[]}
            platformChoices={[]}
            modelChoices={[]}
            defaultRegion={region}
            quota={room ? { ...room, planName: '', planId: '' } : null}
            limitActions={null}
            onImported={() => {}}
            onDone={() => setOpen(false)}
            initialTool={initialTool}
            onCollect={(collected) => {
              onBring(collected);
              setOpen(false);
            }}
          />
        </DialogContent>
      </Dialog>
    </div>
  );
}
