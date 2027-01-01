'use client';

import { useMemo, useState, type ReactNode } from 'react';
import { Headset, Plus, Search, SearchCheck } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { AddChoice } from '@/components/prompts/add-choice';
import { usePlatformConfirm } from '@/components/prompts/platform-confirm';
import { useTopicFirstDialog } from '@/components/prompts/topic-first';
import { useWaitingForSpotToast } from '@/components/prompts/waiting-for-spot';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { useServerErrorText } from '@/hooks/use-server-error';
import { getLocationQuota, importPrompts, type LocationQuota } from '@/lib/actions/prompt';
import { readQuestions } from '@/lib/simulation/own-questions';
import { isNoTopics } from '@/lib/topics-required';

const HINTS = [
  { id: 'site', icon: Search },
  { id: 'support', icon: Headset },
  { id: 'google', icon: SearchCheck },
] as const;

/** The questions just saved: those tracked, and those the plan has no room for. */
export interface AddedQuestions {
  ids: string[];
  waiting: number;
}

/**
 * "Add my questions": what the person's customers ask, a question a line. They
 * are saved as Add prompt's list is, so the plan's limit, the duplicates and
 * the roles are its own. `note` says what comes after; `onAdded` has the rest.
 */
export function OwnQuestions({
  brandId,
  tracked,
  note,
  done,
  onAdded,
}: {
  brandId: string;
  /** The texts the brand tracks. */
  tracked: readonly string[];
  note: string;
  /** What is said once they are tracked. */
  done: (ids: readonly string[]) => string;
  onAdded: (added: AddedQuestions) => void;
}) {
  const t = useTranslations('simulation.questions');
  const tAdd = useTranslations('prompts.addDialog');
  const tReadOnly = useTranslations('readOnly.actions');
  const serverError = useServerErrorText();
  const { guard } = useUpgradeGate();
  const { askPlatforms } = usePlatformConfirm();
  const showWaiting = useWaitingForSpotToast();
  const topicFirst = useTopicFirstDialog();
  const [open, setOpen] = useState(false);
  const [written, setWritten] = useState('');
  const [quota, setQuota] = useState<LocationQuota | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { texts, known, tooLong, over } = useMemo(
    () => readQuestions(written, tracked),
    [written, tracked],
  );
  const room =
    quota && quota.maxPrompts !== -1 ? Math.max(0, quota.maxPrompts - quota.used) : Infinity;
  const fits = Math.min(texts.length, room);

  const show = guard(
    () => {
      setOpen(true);
      setError(null);
      // Without it the box works: the save checks the plan itself.
      getLocationQuota(brandId).then(setQuota, () => setQuota(null));
    },
    { action: tReadOnly('trackPrompts') },
  );
  const close = () => {
    setOpen(false);
    setWritten('');
    setError(null);
  };

  const save = async ({ start }: { start: boolean }) => {
    if (!texts.length || saving) return;
    const engines = await askPlatforms(texts.length);
    if (!engines) return;
    setSaving(true);
    setError(null);
    try {
      const region = quota?.region ?? (await getLocationQuota(brandId)).region;
      const result = await importPrompts(
        brandId,
        texts.map((text, idx) => ({
          idx,
          text,
          topic: null,
          platforms: engines.platforms,
          models: engines.models,
          regions: region ? [region] : [],
        })),
        'manual',
        { start },
      );
      if ('error' in result) {
        if (isNoTopics(result)) topicFirst.show();
        else setError(serverError(result, result.error));
        return;
      }
      const waits = new Set(result.waitingIdx);
      const ids = result.promptIds.filter((_, i) => !waits.has(result.importedIdx[i]));
      if (!result.promptIds.length) {
        setError(tAdd('noneAdded'));
        return;
      }
      showWaiting('dialog', ids.length, waits.size);
      if (!waits.size) toast.success(done(ids));
      close();
      onAdded({ ids, waiting: waits.size });
    } catch {
      setError(tAdd('addFailed'));
    } finally {
      setSaving(false);
    }
  };

  const lines: ReactNode[] = [
    texts.length > 0 && t('count', { count: texts.length }),
    texts.length > 0 && fits < texts.length && t('fits', { fits, rest: texts.length - fits }),
    known > 0 && t('known', { count: known }),
    tooLong > 0 && t('tooLong', { count: tooLong }),
    over > 0 && t('over', { count: over }),
  ].filter(Boolean);

  return (
    <section className="space-y-3 rounded-lg border border-gold p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-[1_1_14rem]">
          <h3 className="font-medium">{t('title')}</h3>
          <p className="text-muted-foreground">{t('help')}</p>
        </div>
        <Button
          variant="outline"
          aria-expanded={open}
          disabled={saving}
          onClick={open ? close : show}
        >
          {!open && <Plus aria-hidden />}
          {t(open ? 'cancel' : 'open')}
        </Button>
      </div>
      {open && (
        <>
          <ul className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,11rem),1fr))] gap-2">
            {HINTS.map(({ id, icon: Icon }) => (
              <li key={id} className="flex items-start gap-2 rounded-lg bg-muted px-3 py-2">
                <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
                <span className="min-w-0">
                  <span className="block font-medium break-words">{t(`hints.${id}.title`)}</span>
                  <span className="block text-[13px] break-words text-muted-foreground">
                    {t(`hints.${id}.ask`)}
                  </span>
                </span>
              </li>
            ))}
          </ul>
          <Textarea
            value={written}
            onChange={(e) => {
              setWritten(e.target.value);
              setError(null);
            }}
            rows={5}
            disabled={saving}
            placeholder={t('placeholder')}
            aria-label={t('placeholder')}
          />
          <div className="space-y-0.5 text-[13px] text-muted-foreground">
            <p aria-live="polite">{lines.join(' ')}</p>
            <p>{note}</p>
            <p>{t('personal')}</p>
          </div>
          {error && (
            <p role="alert" className="text-red-600 dark:text-red-400">
              {error}
            </p>
          )}
          <AddChoice busy={saving} disabled={!texts.length} onAdd={(choice) => void save(choice)} />
        </>
      )}
      {topicFirst.dialog}
    </section>
  );
}
