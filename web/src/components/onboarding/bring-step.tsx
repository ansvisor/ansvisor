'use client';

import type { ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { BulkImportPrompts, type CollectedImport } from '@/components/prompts/bulk-import-prompts';
import { SetupStep } from '@/components/onboarding/setup-step';
import { Button } from '@/components/ui/button';
import type { ImportTool } from '@/lib/import-tools';

const bold = (chunks: ReactNode) => <b className="font-semibold text-foreground">{chunks}</b>;

/**
 * Setup's import, opened by itself before the topics for someone who came
 * from a tool's compare page (#3842): the same upload as Topics' "Coming from
 * another tool?", with their tool picked. Skip goes on to the topics.
 */
export function BringStep({
  tool,
  brandId,
  brandName,
  region,
  room,
  onBack,
  onSkip,
  onBring,
}: {
  tool: ImportTool;
  brandId: string;
  brandName: string;
  region: string;
  /** The plan's prompt locations and how many are taken; null when unknown. */
  room: { maxPrompts: number; used: number } | null;
  onBack: () => void;
  onSkip: () => void;
  onBring: (collected: CollectedImport) => void;
}) {
  const t = useTranslations('onboarding.bring');
  const tBar = useTranslations('onboarding.setupBar');
  return (
    <BulkImportPrompts
      brandId={brandId}
      brandName={brandName}
      existingTexts={NO_TEXTS}
      topics={[]}
      platformChoices={[]}
      modelChoices={[]}
      defaultRegion={region}
      quota={room ? { ...room, planName: '', planId: '' } : null}
      limitActions={null}
      onImported={() => {}}
      onDone={() => {}}
      initialTool={tool.id}
      onCollect={onBring}
      frame={({ form, action, prompts, competitors }) => (
        <SetupStep
          onBack={onBack}
          summary={
            <span data-slot="setup-bring-count">
              {!action
                ? t('notSaved')
                : prompts > 0
                  ? t.rich('fromFile', { count: prompts, b: bold })
                  : tBar.rich('competitorsSelected', { count: competitors, b: bold })}
            </span>
          }
          action={
            <>
              <Button
                type="button"
                variant="outline"
                className="h-10 px-4 text-[15px]"
                onClick={onSkip}
              >
                {t('skip')}
              </Button>
              {action}
            </>
          }
        >
          <div data-slot="setup-bring-step" className="mx-auto w-full max-w-3xl space-y-6">
            <div>
              <h1 className="text-2xl font-bold tracking-tight">
                {t('stepTitle', { tool: tool.name })}
              </h1>
              <p className="mt-1 text-sm text-muted-foreground">{t('stepIntro')}</p>
            </div>
            {form}
          </div>
        </SetupStep>
      )}
    />
  );
}

/** Nothing is on the Prompts step yet: one list, the same every render. */
const NO_TEXTS: string[] = [];
