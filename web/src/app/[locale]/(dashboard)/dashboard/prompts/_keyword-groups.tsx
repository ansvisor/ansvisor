'use client';

import { useCallback, useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Loader2, Sparkles } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { SEGMENT_OFF, SEGMENT_ON } from '@/components/ui/segmented';
import { InfoTip } from '@/components/settings/info-tip';
import { StageBadge } from '@/components/prompts/stage-badge';
import { useAiUsage } from '@/components/providers/ai-usage-provider';
import { useFailureToast } from '@/hooks/use-failure-toast';
import {
  getKeywordImport,
  writeKeywordGroups,
  type KeywordGroupPick,
  type KeywordImport,
  type KeywordImportResult,
  type KeywordRound,
  type KeywordRoundGroup,
} from '@/lib/actions/keyword-imports';
import { NO_ANSWER } from '@/lib/api-failure';
import { isWritingRefusal } from '@/lib/prompts/writing-limits';
import { percentLabel } from '@/lib/billing/ai-usage';
import { formatNumber } from '@/lib/format';
import { FUNNEL_STAGES, type FunnelStage } from '@/lib/funnel-stages';
import { STAGE_TONE } from '@/lib/label-tones';
import {
  GROUPS_CHANGED,
  IMPORTS_PER_DAY,
  IMPORTS_PER_DAY_USED,
  ROUNDS_PER_DAY,
  ROUNDS_PER_DAY_USED,
} from '@/lib/prompts/keyword-import-rounds';
import {
  PER_KEYWORD,
  PROMPT_LENGTHS,
  SPREADS,
  roundEstimate,
  roundSizes,
  spreadPrompts,
  usualRound,
  type PerKeyword,
  type PromptLength,
  type Spread,
} from '@/lib/prompts/keyword-spread';
import { cn } from '@/lib/utils';
import { CatalogSelect } from './_keyword-catalog';
import { PromptRulesLine } from './_prompt-rules';
import { WritingLimitLine, useWritingLimit } from './_writing-limit';

/**
 * The step before any prompt is written from a person's keywords (00731):
 * the groups the next round would write, each with a few of its keywords, its
 * topic, for a store what it is about in the catalog (00734), its funnel
 * stage and the prompts it gets. The person picks how the prompts are shared
 * (00758), unticks a group or changes those, and
 * Write is the first click that uses AI. The first round and each "Write
 * next" go through it; until then the import waits here.
 */

/** How often a running import is read. */
export const POLL_MS = 3_000;

/** The failure of an import's call, as a toast; its own refusals in their words. */
export function useImportFailure() {
  const t = useTranslations('prompts.suggestions.keywordImport');
  const failureToast = useFailureToast();
  const { refused } = useWritingLimit();
  return useCallback(
    (result: Exclude<KeywordImportResult<object>, { ok: true }>) => {
      if (isWritingRefusal(result.failure)) {
        refused(result.failure);
      } else if (result.failure === ROUNDS_PER_DAY_USED) {
        toast.error(t('roundsUsed', { count: ROUNDS_PER_DAY }));
      } else if (result.failure === IMPORTS_PER_DAY_USED) {
        toast.error(t('importsUsed', { count: IMPORTS_PER_DAY }));
      } else if (result.failure === GROUPS_CHANGED) {
        toast.error(t('groupsChanged'));
      } else {
        failureToast(result.failure);
      }
    },
    [t, failureToast, refused],
  );
}

type Read =
  | { state: 'loading' }
  | { state: 'unread' }
  | { state: 'read'; import: KeywordImport; round: KeywordRound | null };

export function KeywordGroupsStep({
  brandId,
  importId,
  onBack,
  onClose,
  onWriting,
}: {
  brandId: string;
  importId: string;
  /** Back to the list, while the window still holds it. */
  onBack?: () => void;
  onClose: () => void;
  onWriting: () => void;
}) {
  const t = useTranslations('prompts.suggestions.keywordImport');
  const tSuggestions = useTranslations('prompts.suggestions');
  const failed = useImportFailure();
  const [read, setRead] = useState<Read>({ state: 'loading' });
  const [reads, setReads] = useState(0);

  // Read until its grouping (or the round running) is over.
  useEffect(() => {
    let stopped = false;
    let timer: number | undefined;
    const load = async () => {
      const result = await getKeywordImport(importId).catch(() => null);
      if (stopped) return;
      if (!result?.ok) {
        setRead((prev) => (prev.state === 'read' ? prev : { state: 'unread' }));
      } else {
        setRead({ state: 'read', import: result.import, round: result.round });
        if (!result.import.running) return;
      }
      timer = window.setTimeout(load, POLL_MS);
    };
    void load();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [importId, reads]);

  const write = async (groups: KeywordGroupPick[], options: WriteOptions) => {
    const result = await writeKeywordGroups(importId, groups, options).catch(() => NO_ANSWER);
    if (result.ok) {
      onWriting();
      return;
    }
    failed(result);
    if (result.failure === GROUPS_CHANGED) {
      setRead({ state: 'loading' });
      setReads((n) => n + 1);
    }
  };

  const leave = (
    <Button variant="outline" onClick={onBack ?? onClose}>
      {onBack ? t('back') : t('close')}
    </Button>
  );

  if (read.state === 'read' && read.round && read.round.groups.length > 0) {
    return (
      <Groups
        // Its ticks start anew with each offer read.
        key={reads}
        brandId={brandId}
        current={read.import}
        round={read.round}
        leave={leave}
        onWrite={write}
      />
    );
  }

  const running = read.state === 'loading' || (read.state === 'read' && read.import.running);
  const message =
    read.state === 'unread'
      ? t('groupsUnread')
      : read.state === 'read' && read.import.status === 'failed'
        ? t('groupsFailed')
        : read.state === 'read' && read.import.groups + read.import.groupsWritten === 0
          ? t('allCovered')
          : t('nothingLeft');
  return (
    <>
      <DialogHeader>
        <DialogTitle>{t('title')}</DialogTitle>
        <DialogDescription>{running ? t('groupingHint') : message}</DialogDescription>
      </DialogHeader>
      {running && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-lg border p-3 text-sm"
          data-slot="keyword-groups-wait"
        >
          <Loader2 className="h-4 w-4 shrink-0 animate-spin text-muted-foreground" />
          {t('groupingTitle')}
        </div>
      )}
      <DialogFooter>
        {leave}
        {read.state === 'unread' && (
          <Button
            onClick={() => {
              setRead({ state: 'loading' });
              setReads((n) => n + 1);
            }}
          >
            {tSuggestions('retry')}
          </Button>
        )}
      </DialogFooter>
    </>
  );
}

/** The value of a group on Auto in its select. */
const AUTO = 'auto';
/** Before a new topic's name in a group's topic select. */
const NEW_TOPIC = 'new:';

type WriteOptions = Parameters<typeof writeKeywordGroups>[2];

/** One of a few, side by side, as the window's other choices. */
export function Choice<T extends string | number>({
  label,
  hideLabel = false,
  options,
  value,
  onChange,
}: {
  label: string;
  /** Read out only, where the choices say it. */
  hideLabel?: boolean;
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      {!hideLabel && <span className="min-w-24 text-muted-foreground">{label}</span>}
      <div
        role="group"
        aria-label={label}
        className="inline-flex min-h-8 flex-wrap rounded-lg border bg-transparent p-0.5 dark:bg-muted/40"
      >
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            aria-pressed={value === option.value}
            onClick={() => onChange(option.value)}
            className={cn(
              'min-w-9 rounded-md px-3 py-0.5 tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              value === option.value ? SEGMENT_ON + ' font-medium' : SEGMENT_OFF,
            )}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}

/** What a round takes of the month's AI usage, in percent; nothing without a meter. */
export function UsageLine({ estimate }: { estimate: number | undefined }) {
  const t = useTranslations('prompts.suggestions.keywordImport');
  const { usage } = useAiUsage();
  if (estimate === undefined || !usage) return null;
  return (
    <p
      className="rounded-lg border bg-muted/40 px-3 py-2 text-xs text-muted-foreground"
      data-slot="keyword-import-usage"
    >
      {t.rich(estimate >= 1 ? 'usage' : 'usageSmall', {
        estimate: `${Math.round(estimate)}%`,
        used: percentLabel(usage.percentUsed ?? 0),
        trial: usage.trial ? 'yes' : 'no',
        b: (chunks) => <span className="font-medium text-foreground">{chunks}</span>,
      })}
    </p>
  );
}

function Groups({
  brandId,
  current,
  round,
  leave,
  onWrite,
}: {
  brandId: string;
  current: KeywordImport;
  round: KeywordRound;
  leave: React.ReactNode;
  onWrite: (groups: KeywordGroupPick[], options: WriteOptions) => Promise<void>;
}) {
  const t = useTranslations('prompts.suggestions.keywordImport');
  const { usage } = useAiUsage();
  const [groups, setGroups] = useState<KeywordRoundGroup[]>(round.groups);
  const [busy, setBusy] = useState(false);
  // How the round's prompts are shared, how many, and how long they are (00758).
  const cap = round.prompts ?? round.max * current.promptsPerGroup;
  const [spread, setSpread] = useState<Spread>('auto');
  const [total, setTotal] = useState(() => usualRound(cap));
  const [perKeyword, setPerKeyword] = useState<PerKeyword>(1);
  const [length, setLength] = useState<PromptLength>('mix');

  const change = (id: string, fields: Partial<KeywordRoundGroup>) =>
    setGroups((prev) => prev.map((g) => (g.id === id ? { ...g, ...fields } : g)));

  const kept = groups.filter((g) => g.ticked);
  const each = spread === 'each';
  const counts = spreadPrompts(kept, { spread, total: each ? cap : total, perKeyword });
  const promptsOf = new Map(kept.map((g, i) => [g.id, counts[i]]));
  const prompts = counts.reduce((sum, n) => sum + n, 0);
  const asked = kept.reduce((sum, g) => sum + (g.distinct ?? g.size), 0);
  // The "other" group is counted only when there is no group besides it.
  const real = groups.some((g) => !g.other);
  const offered = groups.filter((g) => !real || !g.other).length;
  const waiting = Math.max(0, current.groupsWaiting - offered);
  const onAuto = kept.filter((g) => g.stage === null).length;

  // The new topics the list makes: over all its rounds, and picked here.
  const newTopics = [
    ...new Set([...round.newTopics, ...groups.filter((g) => !g.topicId).map((g) => g.topicName)]),
  ];
  const topicCount = (own: boolean) =>
    new Set(kept.filter((g) => Boolean(g.topicId) === own).map((g) => g.topicId ?? g.topicName))
      .size;

  // What these groups take of the month's AI usage (customer priorities item 9).
  const full = usage && !usage.unlimited ? usage.estimates?.keywordImport5 : undefined;
  const estimate = full !== undefined && prompts > 0 ? roundEstimate(full, counts, cap) : undefined;

  const write = async () => {
    setBusy(true);
    const given = new Map(round.groups.map((g) => [g.id, g]));
    await onWrite(
      kept.map(({ id, stage, topicId, topicName, catalog }) => {
        const before = given.get(id);
        const pick: KeywordGroupPick = { id, stage, prompts: promptsOf.get(id) ?? 0 };
        if (before?.topicId !== topicId || before.topicName !== topicName) {
          if (topicId) pick.topicId = topicId;
          else pick.newTopic = topicName;
        }
        if (catalog?.id !== before?.catalog?.id) {
          pick.catalog = catalog ? { kind: catalog.kind, id: catalog.id } : null;
        }
        return pick;
      }),
      { ...(each && { perKeyword }), length },
    );
    setBusy(false);
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle className="flex items-center gap-1.5">
          {t('groupsTitle', { groups: current.groupsWaiting, keywords: current.keywords })}
          <InfoTip
            label={t('infoLabel')}
            text={[
              t('topicAbout', { max: round.maxNewTopics }),
              ...(round.catalog ? [t('catalogAbout')] : []),
              t('autoAbout'),
              t('infoLimit', { rounds: ROUNDS_PER_DAY }),
            ]}
          />
        </DialogTitle>
        <DialogDescription>
          {t('groupsDescription')}
          {current.covered > 0 && ` ${t('coveredNote', { count: current.covered })}`}
        </DialogDescription>
      </DialogHeader>

      <div className="space-y-2 rounded-lg border p-3 text-sm" data-slot="keyword-spread">
        <Choice
          label={t('spread.label')}
          options={SPREADS.map((value) => ({ value, label: t(`spread.${value}`) }))}
          value={spread}
          onChange={setSpread}
        />
        <p className="text-xs text-muted-foreground">{t(`spread.${spread}Hint`)}</p>
        {each ? (
          <Choice
            label={t('spread.perKeyword')}
            options={PER_KEYWORD.map((value) => ({ value, label: String(value) }))}
            value={perKeyword}
            onChange={setPerKeyword}
          />
        ) : (
          <Choice
            label={t('spread.thisRound')}
            options={roundSizes(cap).map((value) => ({
              value,
              label: t('spread.prompts', { count: value }),
            }))}
            value={total}
            onChange={setTotal}
          />
        )}
        <Choice
          label={t('spread.length')}
          options={PROMPT_LENGTHS.map((value) => ({ value, label: t(`spread.lengths.${value}`) }))}
          value={length}
          onChange={setLength}
        />
      </div>

      <div className="flex flex-wrap items-center gap-2 text-sm">
        <label className="flex items-center gap-2 font-medium">
          <Checkbox
            checked={
              kept.length === groups.length ? true : kept.length > 0 ? 'indeterminate' : false
            }
            aria-label={t('allGroups')}
            onCheckedChange={(on) =>
              setGroups((prev) => prev.map((g) => ({ ...g, ticked: on === true })))
            }
          />
          <span data-slot="keyword-topics">
            {t('picked', {
              groups: kept.length,
              own: topicCount(true),
              fresh: topicCount(false),
            })}
          </span>
        </label>
        <span className="ms-auto flex flex-wrap items-center gap-1.5" data-slot="keyword-stages">
          {FUNNEL_STAGES.map((stage) => {
            const count = kept.filter((g) => g.stage === stage).length;
            return count > 0 && <StageBadge key={stage} stage={stage} count={count} />;
          })}
          {onAuto > 0 && (
            <Badge variant="outline" className="text-xs font-normal text-muted-foreground">
              {t('autoCount', { count: onAuto })}
            </Badge>
          )}
        </span>
      </div>

      <ul
        className="-mx-1 max-h-[min(24rem,36dvh)] divide-y overflow-y-auto border-y px-1"
        data-slot="keyword-groups"
      >
        {groups.map((group) => {
          const label = group.other ? t('otherGroup') : group.label;
          return (
            <li
              key={group.id}
              className={cn(
                'flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5',
                // A store's rows have one more select: on one line from 1024 px.
                round.catalog ? 'lg:flex-nowrap' : 'md:flex-nowrap',
              )}
              data-slot="keyword-group"
            >
              <Checkbox
                checked={group.ticked}
                onCheckedChange={(on) => change(group.id, { ticked: on === true })}
                aria-label={t('keepGroup', { group: label })}
              />
              <div className={cn('min-w-0 flex-1 basis-48', !group.ticked && 'opacity-60')}>
                {/* The count goes under a name it has no room beside: the name stays readable. */}
                <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
                  <span className="max-w-full truncate font-medium">{label}</span>
                  <span className="text-xs text-muted-foreground">
                    {group.volume !== null && group.volume > 0
                      ? t('review.groupVolume', {
                          count: group.size,
                          volume: formatNumber(group.volume),
                        })
                      : t('review.groupSize', { count: group.size })}
                  </span>
                </p>
                <p
                  className="truncate text-xs text-muted-foreground"
                  title={group.sample.join(', ')}
                >
                  {group.sample.join(', ')}
                </p>
              </div>
              <div
                className={cn(
                  'flex w-full gap-2 ps-7',
                  round.catalog
                    ? 'flex-wrap lg:w-auto lg:flex-nowrap lg:ps-0'
                    : 'md:w-auto md:ps-0',
                )}
              >
                <TopicSelect
                  group={group}
                  topics={round.topics}
                  newTopics={
                    newTopics.includes(group.ownTopic) || newTopics.length >= round.maxNewTopics
                      ? newTopics
                      : [...newTopics, group.ownTopic]
                  }
                  label={t('topicOf', { group: label })}
                  onChange={(topic) => change(group.id, topic)}
                />
                {round.catalog && (
                  <CatalogSelect
                    brandId={brandId}
                    item={group.catalog ?? null}
                    label={t('catalogOf', { group: label })}
                    onChange={(catalog) => change(group.id, { catalog })}
                    className="w-44 min-w-0 lg:shrink-0"
                  />
                )}
                {round.stages.length === 1 ? (
                  <StageBadge stage={round.stages[0]} />
                ) : (
                  <StageSelect
                    stage={group.stage}
                    stages={round.stages}
                    label={t('stageOf', { group: label })}
                    onChange={(stage) => change(group.id, { stage })}
                  />
                )}
              </div>
              <span
                className="ms-7 shrink-0 text-xs whitespace-nowrap tabular-nums text-muted-foreground md:ms-0 md:w-20 md:text-end"
                data-slot="keyword-group-prompts"
              >
                {promptsOf.get(group.id)
                  ? t('spread.prompts', { count: promptsOf.get(group.id) ?? 0 })
                  : t('spread.later')}
              </span>
            </li>
          );
        })}
      </ul>

      {each && asked * perKeyword > prompts && (
        <p className="text-xs text-muted-foreground" data-slot="keyword-each-note">
          {t('spread.eachNote', {
            keywords: formatNumber(asked),
            total: formatNumber(asked * perKeyword),
            now: formatNumber(prompts),
          })}
        </p>
      )}
      {waiting > 0 && (
        <p className="text-xs text-muted-foreground">{t('moreWait', { count: waiting })}</p>
      )}
      <PromptRulesLine brandId={brandId} />
      <WritingLimitLine asked={prompts} read />
      <UsageLine estimate={estimate} />

      <DialogFooter>
        {leave}
        <Button
          onClick={() => void write()}
          disabled={busy || prompts === 0}
          className="gap-2"
          data-action="suggestions.writeKeywordGroups"
        >
          {busy ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Sparkles className="h-3.5 w-3.5" />
          )}
          {t('write', { count: prompts })}
        </Button>
      </DialogFooter>
    </>
  );
}

/** A group's topic: one of the brand's, or a new one of the list, marked New. */
function TopicSelect({
  group,
  topics,
  newTopics,
  label,
  onChange,
}: {
  group: KeywordRoundGroup;
  topics: KeywordRound['topics'];
  newTopics: string[];
  label: string;
  onChange: (topic: { topicId: string | null; topicName: string }) => void;
}) {
  const t = useTranslations('prompts.suggestions.keywordImport');
  const tSuggestions = useTranslations('prompts.suggestions');
  // One the brand has by now is picked as the brand's.
  const taken = new Set(topics.map((topic) => topic.name.toLowerCase()));
  const fresh = newTopics.filter((name) => !taken.has(name.toLowerCase()));
  const value = group.topicId ?? `${NEW_TOPIC}${group.topicName}`;
  return (
    <Select
      items={[
        ...topics.map((topic) => ({ value: topic.id, label: topic.name })),
        ...fresh.map((name) => ({ value: `${NEW_TOPIC}${name}`, label: name })),
      ]}
      value={value}
      onValueChange={(next) => {
        if (!next) return;
        const own = topics.find((topic) => topic.id === next);
        onChange(
          own
            ? { topicId: own.id, topicName: own.name }
            : { topicId: null, topicName: next.slice(NEW_TOPIC.length) },
        );
      }}
    >
      <SelectTrigger
        size="sm"
        aria-label={label}
        title={group.topicName}
        className="w-44 min-w-0 text-xs md:shrink-0"
      >
        <SelectValue>
          <span className="truncate">{group.topicName}</span>
          {!group.topicId && (
            <Badge variant="secondary" className="h-4 shrink-0 px-1 text-[10.5px] font-medium">
              {tSuggestions('from.new')}
            </Badge>
          )}
        </SelectValue>
      </SelectTrigger>
      <SelectContent>
        {topics.length > 0 && (
          <SelectGroup>
            <SelectLabel>{t('yourTopics')}</SelectLabel>
            {topics.map((topic) => (
              <SelectItem key={topic.id} value={topic.id}>
                {topic.name}
              </SelectItem>
            ))}
          </SelectGroup>
        )}
        {fresh.length > 0 && (
          <SelectGroup>
            <SelectLabel>{t('newTopics')}</SelectLabel>
            {fresh.map((name) => (
              <SelectItem key={name} value={`${NEW_TOPIC}${name}`}>
                {name}
              </SelectItem>
            ))}
          </SelectGroup>
        )}
      </SelectContent>
    </Select>
  );
}

/** A group's stage, in the stage's tone; Auto leaves it to the model. */
function StageSelect({
  stage,
  stages,
  label,
  onChange,
}: {
  stage: FunnelStage | null;
  stages: FunnelStage[];
  label: string;
  onChange: (stage: FunnelStage | null) => void;
}) {
  const t = useTranslations('prompts.suggestions.keywordImport');
  const tFunnel = useTranslations('insights.funnel');
  const items = [
    ...stages.map((s) => ({
      value: s as string,
      label: tFunnel('stageLabel', {
        name: tFunnel(`stage.${s}.name`),
        code: tFunnel(`stage.${s}.code`),
      }),
    })),
    { value: AUTO, label: t('stageAuto') },
  ];
  return (
    <Select
      items={items}
      value={stage ?? AUTO}
      onValueChange={(value) => onChange(stages.find((s) => s === value) ?? null)}
    >
      <SelectTrigger
        size="sm"
        aria-label={label}
        className={cn('w-44 min-w-0 text-xs md:shrink-0', stage && STAGE_TONE[stage])}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {items.map((item) => (
          <SelectItem key={item.value} value={item.value}>
            {item.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
