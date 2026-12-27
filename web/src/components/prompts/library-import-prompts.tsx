'use client';

/**
 * Add prompt → From the library (#3532): the open prompt library's sets by
 * industry (/prompts/library, read from lib/prompt-library/library.json).
 * Pick an industry, preview its prompts with {brand} filled from the brand's
 * name and {category} from what the person types here (what the brand
 * sells), tick the ones that fit and add them. They go in through
 * importPrompts, the same locked call as Bulk import: the plan's limit holds
 * (what is past it is saved waiting for a spot), texts the brand already
 * tracks are left out, and each prompt keeps the funnel stage the library
 * gives it. Nothing is added until Add is clicked.
 */

import { useEffect, useId, useMemo, useState } from 'react';
import { AlertCircle, Info, Loader2, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { useLocale, useTranslations } from 'next-intl';
import { useServerErrorText } from '@/hooks/use-server-error';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { siteConfig } from '@/config/site';
import { importPrompts } from '@/lib/actions/prompt';
import { FUNNEL_STAGES, type FunnelStage } from '@/lib/funnel-stages';
import {
  MAX_CATEGORY_LENGTH,
  fillLibrarySet,
  libraryImportRows,
  loadPromptLibrary,
  type PromptLibrary,
} from '@/lib/prompt-library/library';
import type { Topic } from '@/types';
import { PlatformChips, type PlatformChoice } from '@/components/prompts/platform-chips';
import { StageBadge } from '@/components/prompts/stage-badge';
import { useWaitingForSpotToast } from '@/components/prompts/waiting-for-spot';

interface Props {
  brandId: string;
  /** Fills {brand}. */
  brandName: string;
  /** Prompt texts the brand already tracks: those can't be picked again. */
  existingTexts: string[];
  /** The brand's topics, one of which every picked prompt may go under. */
  topics: Topic[];
  /** The plan's platforms and models: all picked to start, each a chip to drop. */
  platformChoices: readonly PlatformChoice[];
  modelChoices: readonly PlatformChoice[];
  /** The brand's location, given to every added prompt. */
  defaultRegion: string;
  /** The plan's tracked-location cap and usage; null when unknown. */
  quota: { maxPrompts: number; used: number } | null;
  /** Upgrade / Contact us, as the Add prompt limit message shows them. */
  limitActions: React.ReactNode;
  /** Prompts were saved: the list reads them again. */
  onImported: () => void;
  /** The add is over: the dialog closes. */
  onDone: () => void;
}

/** The topic select's first choice: each prompt keeps the library's topic. */
const LIBRARY_TOPICS = '__library__';
/** The stage filter's "All stages". */
const ALL_STAGES = 'all';

export function LibraryImportPrompts({
  brandId,
  brandName,
  existingTexts,
  topics,
  platformChoices,
  modelChoices,
  defaultRegion,
  quota,
  limitActions,
  onImported,
  onDone,
}: Props) {
  const t = useTranslations('prompts.library');
  const tAdd = useTranslations('prompts.addDialog');
  const tWaiting = useTranslations('prompts.waiting');
  const tFunnel = useTranslations('insights.funnel');
  const locale = useLocale();
  const serverError = useServerErrorText();
  const showWaiting = useWaitingForSpotToast();
  const categoryId = useId();

  const [library, setLibrary] = useState<PromptLibrary | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [setId, setSetId] = useState<string | null>(null);
  // What the brand sells, in the person's words: a brand keeps no such field.
  const [category, setCategory] = useState('');
  const [topicId, setTopicId] = useState(LIBRARY_TOPICS);
  const [stage, setStage] = useState<FunnelStage | typeof ALL_STAGES>(ALL_STAGES);
  // The picked prompts, by their place in the set.
  const [picked, setPicked] = useState<Set<number>>(() => new Set());
  const engineChoices = useMemo(
    () => [...platformChoices, ...modelChoices],
    [platformChoices, modelChoices],
  );
  const [engines, setEngines] = useState<string[]>(() => engineChoices.map((c) => c.id));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Read once this tab is shown: the dialog's other tabs never load it.
  useEffect(() => {
    let cancelled = false;
    loadPromptLibrary()
      .then((loaded) => !cancelled && setLibrary(loaded))
      .catch(() => !cancelled && setLoadFailed(true));
    return () => {
      cancelled = true;
    };
  }, []);

  const set = library?.sets.find((s) => s.id === setId) ?? null;
  const prompts = useMemo(
    () => (set ? fillLibrarySet(set, { brand: brandName, category }, existingTexts) : []),
    [set, brandName, category, existingTexts],
  );
  const shown = stage === ALL_STAGES ? prompts : prompts.filter((p) => p.stage === stage);
  const shownReady = shown.filter((p) => p.status === 'ready');
  // A prompt that stopped being ready (the category was cleared) isn't added.
  const toAdd = prompts.filter((p) => p.status === 'ready' && picked.has(p.index));
  const allShownPicked = shownReady.length > 0 && shownReady.every((p) => picked.has(p.index));
  const trackedCount = prompts.filter((p) => p.status === 'tracked').length;
  const needsCategory = prompts.some((p) => p.status === 'needs_category');

  const planSlots =
    !quota || quota.maxPrompts === -1 ? -1 : Math.max(0, quota.maxPrompts - quota.used);
  const waitingRows = planSlots === -1 ? 0 : Math.max(0, toAdd.length - planSlots);

  const languageName = useMemo(() => {
    if (!set) return '';
    try {
      return new Intl.DisplayNames([locale], { type: 'language' }).of(set.language) ?? set.language;
    } catch {
      return set.language;
    }
  }, [set, locale]);

  const toggle = (indexes: number[], on: boolean) => {
    setPicked((prev) => {
      const next = new Set(prev);
      for (const index of indexes) {
        if (on) next.add(index);
        else next.delete(index);
      }
      return next;
    });
    setError(null);
  };

  const pickSet = (id: string | null) => {
    setSetId(id);
    setPicked(new Set());
    setStage(ALL_STAGES);
    setError(null);
  };

  // An industry kept in more than one language names its language too.
  const sets = library?.sets ?? [];
  const setItems = sets.map((s) => ({
    value: s.id,
    label: sets.some((other) => other.id !== s.id && other.industry === s.industry)
      ? `${s.industry} (${s.language})`
      : s.industry,
  }));
  const topicItems = [
    { value: LIBRARY_TOPICS, label: t('libraryTopics') },
    ...topics.map((topic) => ({ value: topic.id, label: topic.name })),
  ];
  const topic = topics.find((item) => item.id === topicId) ?? null;

  const handleAdd = async () => {
    if (toAdd.length === 0 || saving || engines.length === 0) return;
    setSaving(true);
    setError(null);
    try {
      const rows = libraryImportRows(toAdd, {
        topic: topic ? { id: topic.id, name: topic.name } : null,
        platforms: platformChoices.filter((c) => engines.includes(c.id)).map((c) => c.id),
        models: modelChoices.filter((c) => engines.includes(c.id)).map((c) => c.id),
        region: defaultRegion,
      });
      const result = await importPrompts(brandId, rows, 'library');
      if ('error' in result) {
        setError(serverError(result, result.error));
        return;
      }
      const added = result.importedIdx.length;
      const skipped = rows.length - added;
      const waiting = result.waitingIdx?.length ?? 0;
      if (added === 0) {
        setError(tAdd('noneAdded'));
        return;
      }
      if (!showWaiting('library', added - waiting, waiting)) {
        toast.success(
          skipped
            ? tAdd('addedSkipped', { count: added, skipped })
            : tAdd('added', { count: added }),
          { description: result.analysisStarted ? tAdd('analyzingNow') : tAdd('nextRun') },
        );
      }
      onImported();
      onDone();
    } catch {
      setError(tAdd('addFailed'));
    } finally {
      setSaving(false);
    }
  };

  if (loadFailed) {
    return (
      <p role="alert" className="text-sm text-red-600 dark:text-red-400">
        {t('loadFailed')}
      </p>
    );
  }

  const stageChoices = [
    { value: ALL_STAGES, label: t('allStages') },
    ...FUNNEL_STAGES.map((s) => ({ value: s, label: tFunnel(`stage.${s}.name`) })),
  ] as const;

  return (
    <div className="space-y-3" data-slot="library-import">
      <div className="flex items-start gap-2 rounded-md bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        <p>
          {t('intro')}{' '}
          <a
            href={`${siteConfig.links.github}/tree/main/prompts/library`}
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium text-foreground underline underline-offset-2"
          >
            {t('contribute')}
          </a>
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <div>
          <p className="mb-1.5 text-xs font-medium text-muted-foreground">{t('industry')}</p>
          <Select
            items={setItems}
            value={setId}
            onValueChange={(v) => pickSet(v ? String(v) : null)}
            disabled={saving || !library}
          >
            <SelectTrigger className="w-full" aria-label={t('industry')}>
              <SelectValue placeholder={t('industryPlaceholder')} />
            </SelectTrigger>
            <SelectContent>
              {setItems.map((item) => (
                <SelectItem key={item.value} value={item.value}>
                  {item.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div>
          <label
            htmlFor={categoryId}
            className="mb-1.5 block text-xs font-medium text-muted-foreground"
          >
            {t('category')}
          </label>
          <Input
            id={categoryId}
            aria-describedby={`${categoryId}-hint`}
            value={category}
            maxLength={MAX_CATEGORY_LENGTH}
            onChange={(e) => {
              setCategory(e.target.value);
              setError(null);
            }}
            placeholder={
              set?.categoryExample
                ? t('categoryExample', { example: set.categoryExample })
                : t('categoryPlaceholder')
            }
            disabled={saving}
          />
        </div>
        <div>
          <p className="mb-1.5 text-xs font-medium text-muted-foreground">{t('topic')}</p>
          <Select
            items={topicItems}
            value={topicId}
            onValueChange={(v) => setTopicId(v ? String(v) : LIBRARY_TOPICS)}
            disabled={saving}
          >
            <SelectTrigger className="w-full" aria-label={t('topic')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {topicItems.map((item) => (
                <SelectItem key={item.value} value={item.value}>
                  {item.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      <p id={`${categoryId}-hint`} className="text-xs text-muted-foreground">
        {t('categoryHint')}
      </p>

      {set && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm">
              <span className="font-medium">
                {t('setInfo', { count: prompts.length, language: languageName })}
              </span>
              {trackedCount > 0 && (
                <span className="text-muted-foreground">
                  {' '}
                  {t('trackedCount', { count: trackedCount })}
                </span>
              )}
            </p>
            <div role="group" aria-label={t('stageFilter')} className="flex flex-wrap gap-1">
              {stageChoices.map((choice) => (
                <button
                  key={choice.value}
                  type="button"
                  aria-pressed={stage === choice.value}
                  onClick={() => setStage(choice.value)}
                  className={cn(
                    'rounded-full border px-2.5 py-0.5 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    stage === choice.value
                      ? 'border-primary/40 bg-primary/10 text-foreground'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  {choice.label}
                </button>
              ))}
            </div>
          </div>

          {needsCategory && (
            <p className="text-xs text-amber-700 dark:text-amber-400">{t('needsCategory')}</p>
          )}

          <div className="rounded-md border">
            <label className="flex items-center gap-2 border-b bg-muted/50 px-3 py-2 text-xs font-medium text-muted-foreground">
              <Checkbox
                checked={allShownPicked}
                disabled={saving || shownReady.length === 0}
                onCheckedChange={(on) =>
                  toggle(
                    shownReady.map((p) => p.index),
                    on === true,
                  )
                }
                aria-label={t('selectAll')}
              />
              <span>{t('selected', { count: toAdd.length })}</span>
            </label>
            <ul className="max-h-56 divide-y overflow-y-auto">
              {shown.map((prompt) => {
                const ready = prompt.status === 'ready';
                const on = ready && picked.has(prompt.index);
                return (
                  <li key={prompt.index} className="flex items-start gap-2 px-3 py-2 text-sm">
                    <Checkbox
                      checked={on}
                      disabled={saving || !ready}
                      onCheckedChange={(v) => toggle([prompt.index], v === true)}
                      aria-label={t('pickPrompt', { prompt: prompt.text })}
                      className="mt-0.5"
                    />
                    <div className={cn('min-w-0 flex-1', !ready && 'opacity-60')}>
                      <p className="[overflow-wrap:anywhere]">{prompt.text}</p>
                      {(topic ?? prompt.topic) && (
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {topic ? topic.name : prompt.topic}
                        </p>
                      )}
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <StageBadge stage={prompt.stage} short />
                      {!ready && (
                        <Badge
                          variant="outline"
                          className="border-muted-foreground/30 text-[10px] text-muted-foreground"
                        >
                          {t(`status.${prompt.status}`)}
                        </Badge>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>

          {waitingRows > 0 && (
            <div className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm dark:border-amber-900/50 dark:bg-amber-950/30">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-500" />
              <div className="space-y-2">
                <p className="text-amber-900 dark:text-amber-200">
                  {tWaiting('overNote', { count: waitingRows })}
                </p>
                <div className="flex flex-wrap gap-2">{limitActions}</div>
              </div>
            </div>
          )}

          <PlatformChips
            label={t('platforms')}
            choices={engineChoices}
            picked={engines}
            onChange={setEngines}
            disabled={saving}
          />

          {error && (
            <p role="alert" className="text-xs text-red-600 dark:text-red-400">
              {error}
            </p>
          )}

          <div className="flex justify-end">
            <Button
              type="button"
              onClick={handleAdd}
              disabled={saving || toAdd.length === 0 || engines.length === 0}
            >
              {saving ? (
                <Loader2 className="me-2 h-4 w-4 animate-spin" />
              ) : (
                <Plus className="me-2 h-4 w-4" />
              )}
              {t('addButton', { count: toAdd.length })}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
