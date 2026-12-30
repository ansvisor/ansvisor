'use client';

import { useEffect, useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { ArrowLeft, Loader2, Tag } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { StageBadge } from '@/components/prompts/stage-badge';
import { PromptRoomLine } from '@/components/prompts/prompt-room';
import { formatNumber } from '@/lib/format';
import { cn } from '@/lib/utils';
import { keywordImportSourceData } from '@/lib/prompt-suggestion-source';
import type { PromptSuggestion } from '@/lib/actions/prompt-suggestions';
import { getKeywordImport, type KeywordImportGroup } from '@/lib/actions/keyword-imports';

/**
 * A keyword import's review (#3645): its groups, best first, each with its
 * keywords and topic, and under each the prompts written for it, ticked to
 * track. The prompts are the Suggestions list's own rows; nothing is tracked
 * until Track. A group whose prompts were all tracked or dismissed leaves.
 */

/** Keywords a group shows; the rest are counted. */
const KEYWORDS_SHOWN = 6;

export interface ReviewGroup {
  key: string;
  label: string;
  size: number;
  volume: number | null;
  topicMatched: boolean;
  sample: string[];
  prompts: PromptSuggestion[];
}

/**
 * The import's prompts under their groups, in the groups' order; a prompt
 * whose group isn't read (an older API, a group past the first thousand)
 * goes last, under its own group name.
 */
export function reviewGroups(
  importId: string,
  groups: Pick<KeywordImportGroup, 'key' | 'label' | 'size' | 'volume' | 'sample' | 'topicId'>[],
  suggestions: PromptSuggestion[],
): ReviewGroup[] {
  const byKey = new Map<string, ReviewGroup>();
  for (const g of groups) {
    byKey.set(g.key, {
      key: g.key,
      label: g.label,
      size: g.size,
      volume: g.volume,
      topicMatched: Boolean(g.topicId),
      sample: g.sample.map((k) => k.text),
      prompts: [],
    });
  }
  for (const s of suggestions) {
    if (s.keywordImportId !== importId) continue;
    const data = keywordImportSourceData(s);
    if (!data) continue;
    let group = byKey.get(data.group);
    if (!group) {
      group = {
        key: data.group,
        label: data.groupLabel,
        size: data.keywords.length + data.coversMore,
        volume: null,
        topicMatched: false,
        sample: data.keywords,
        prompts: [],
      };
      byKey.set(data.group, group);
    }
    group.prompts.push(s);
  }
  return [...byKey.values()].filter((g) => g.prompts.length > 0);
}

export function KeywordImportReview({
  importId,
  suggestions,
  roomLeft,
  tracking,
  canManage,
  onTrack,
  onClose,
}: {
  importId: string;
  suggestions: PromptSuggestion[];
  roomLeft: number | null;
  tracking: boolean;
  canManage: boolean;
  onTrack: (ids: string[]) => void;
  onClose: () => void;
}) {
  const t = useTranslations('prompts.suggestions.keywordImport.review');
  const [groups, setGroups] = useState<KeywordImportGroup[] | null>(null);
  const [unticked, setUnticked] = useState<Set<string>>(new Set());

  useEffect(() => {
    let cancelled = false;
    void getKeywordImport(importId).then((result) => {
      if (!cancelled) setGroups(result.ok ? result.groups : []);
    });
    return () => {
      cancelled = true;
    };
  }, [importId]);

  const shown = useMemo(
    () => (groups ? reviewGroups(importId, groups, suggestions) : []),
    [importId, groups, suggestions],
  );
  const prompts = shown.flatMap((g) => g.prompts);
  const picked = prompts.filter((p) => !unticked.has(p.id)).map((p) => p.id);

  const toggle = (ids: string[], on: boolean) =>
    setUnticked((prev) => {
      const next = new Set(prev);
      for (const id of ids) {
        if (on) next.delete(id);
        else next.add(id);
      }
      return next;
    });

  return (
    <div data-slot="keyword-import-review">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Button size="sm" variant="ghost" className="gap-1.5" onClick={onClose}>
          <ArrowLeft className="h-3.5 w-3.5" />
          {t('back')}
        </Button>
        <p className="text-sm text-muted-foreground">
          {t('summary', { groups: shown.length, prompts: prompts.length })}
        </p>
      </div>

      {groups === null ? (
        <div className="flex items-center justify-center py-10">
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        </div>
      ) : shown.length === 0 ? (
        <p className="py-8 text-center text-sm text-muted-foreground">{t('empty')}</p>
      ) : (
        <ul className="space-y-3">
          {shown.map((group) => {
            const ids = group.prompts.map((p) => p.id);
            const allOn = ids.every((id) => !unticked.has(id));
            const inGroup = group.prompts.filter((p) => !keywordImportSourceData(p)?.ownTopic);
            const topic = inGroup.find((p) => p.topicName)?.topicName ?? null;
            return (
              <li key={group.key} className="rounded-lg border bg-card" data-slot="review-group">
                <div className="flex flex-wrap items-start gap-x-3 gap-y-1.5 border-b p-3">
                  {canManage && (
                    <Checkbox
                      checked={allOn}
                      onCheckedChange={(on) => toggle(ids, on === true)}
                      aria-label={t('pickGroup', { group: group.label })}
                      className="mt-0.5"
                    />
                  )}
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{group.label}</span>
                      {topic && (
                        <Badge variant="outline" className="gap-1 text-xs font-normal">
                          <Tag className="h-3 w-3 text-muted-foreground" />
                          {topic}
                          <span className="text-muted-foreground">
                            · {group.topicMatched ? t('topicMatched') : t('topicNew')}
                          </span>
                        </Badge>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {group.volume !== null
                        ? t('groupVolume', {
                            count: group.size,
                            volume: formatNumber(group.volume),
                          })
                        : t('groupSize', { count: group.size })}
                    </p>
                    <div className="flex flex-wrap gap-1">
                      {group.sample.slice(0, KEYWORDS_SHOWN).map((k) => (
                        <span
                          key={k}
                          className="rounded-md border bg-muted/40 px-1.5 py-0.5 text-xs text-muted-foreground"
                        >
                          {k}
                        </span>
                      ))}
                      {group.size > KEYWORDS_SHOWN && (
                        <span className="px-1 py-0.5 text-xs text-muted-foreground">
                          {t('moreKeywords', {
                            count: group.size - Math.min(KEYWORDS_SHOWN, group.sample.length),
                          })}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
                <ul className="divide-y">
                  {group.prompts.map((p) => {
                    const source = keywordImportSourceData(p);
                    const covers = source?.keywords ?? [];
                    const on = !unticked.has(p.id);
                    return (
                      <li
                        key={p.id}
                        className="flex items-start gap-3 p-3"
                        data-slot="review-prompt"
                      >
                        {canManage && (
                          <Checkbox
                            checked={on}
                            onCheckedChange={(v) => toggle([p.id], v === true)}
                            aria-label={t('pickPrompt', { prompt: p.suggestedText })}
                            className="mt-0.5"
                          />
                        )}
                        <div className={cn('min-w-0 flex-1 space-y-1', !on && 'opacity-60')}>
                          <p className="text-sm font-medium [overflow-wrap:anywhere]">
                            {p.suggestedText}
                          </p>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {p.funnelStage && <StageBadge stage={p.funnelStage} short />}
                            {source?.ownTopic && p.topicName && (
                              <Badge variant="outline" className="gap-1 text-xs font-normal">
                                <Tag className="h-3 w-3 text-muted-foreground" />
                                {p.topicName}
                              </Badge>
                            )}
                            {covers.length > 0 && (
                              <span className="text-xs text-muted-foreground">
                                {t('covers', { keywords: covers.slice(0, 4).join(', ') })}
                              </span>
                            )}
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </li>
            );
          })}
        </ul>
      )}

      {canManage && prompts.length > 0 && (
        <div className="sticky bottom-0 mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border bg-card p-3 shadow-sm">
          <span className="text-sm font-medium">{t('picked', { count: picked.length })}</span>
          <PromptRoomLine count={picked.length} left={roomLeft} className="text-xs" />
          <div className="ms-auto flex items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                toggle(
                  prompts.map((p) => p.id),
                  picked.length === 0,
                )
              }
            >
              {picked.length === 0 ? t('pickAll') : t('pickNone')}
            </Button>
            <Button
              size="sm"
              className="gap-1.5"
              disabled={picked.length === 0 || tracking}
              onClick={() => onTrack(picked)}
              data-action="suggestions.trackKeywordImport"
            >
              {tracking && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {t('track')}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
