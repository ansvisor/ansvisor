'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Check, ChevronDown, ChevronRight, MoreHorizontal, X } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { CopiedFrom } from '@/components/onboarding/setup-copy';
import { cn } from '@/lib/utils';
import { StageBadge } from '@/components/prompts/stage-badge';
import type { TopicPromptPicks } from '@/lib/onboarding-prompt-picks';

// A topic's suggested prompts, each ticked or not: a checklist.
type TopicPromptsData = TopicPromptPicks;

export function TopicAccordion({
  data,
  name = data.topic,
  defaultOpen = false,
  onRemoveTopic,
  onAddPrompt,
  onTogglePrompt,
  onPickAll,
  onClear,
  canPickAll = true,
}: {
  data: TopicPromptsData;
  /** What the topic is called, where it isn't its own name (prompts under none). */
  name?: string;
  defaultOpen?: boolean;
  onRemoveTopic: () => void;
  onAddPrompt: (prompt: string) => void;
  onTogglePrompt: (index: number) => void;
  /** Select all in the header: ticks the topic's prompts, within the plan's room. */
  onPickAll?: () => void;
  /** Clear in the header: unticks the topic's prompts. */
  onClear?: () => void;
  /** False when Select all would tick nothing: all ticked, or no room left. */
  canPickAll?: boolean;
}) {
  const t = useTranslations('onboarding.prompts');
  const [open, setOpen] = useState(defaultOpen);
  const [newPrompt, setNewPrompt] = useState('');
  const picked = data.prompts.filter((p) => p.picked).length;

  const handleAdd = () => {
    const trimmed = newPrompt.trim();
    if (trimmed.length >= 10) {
      onAddPrompt(trimmed);
      setNewPrompt('');
    }
  };

  return (
    <div className="border-b last:border-b-0">
      <div className="flex items-center gap-3 py-3 px-1">
        <button
          type="button"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          className="flex items-center gap-2 flex-1 text-start text-sm"
        >
          {open ? (
            <ChevronDown className="h-4 w-4 text-muted-foreground shrink-0" aria-hidden />
          ) : (
            <ChevronRight className="h-4 w-4 text-muted-foreground shrink-0" aria-hidden />
          )}
          <span className="font-medium">{name}</span>
          <span className="text-xs text-muted-foreground">
            {t('topicCount', { picked, total: data.prompts.length })}
          </span>
        </button>
        {onPickAll && (
          <Button
            size="sm"
            variant="ghost"
            className="h-7 px-2 text-xs"
            onClick={onPickAll}
            disabled={!canPickAll}
            aria-label={t('selectTopic', { topic: name })}
          >
            {t('selectAll')}
          </Button>
        )}
        {onClear && (
          <Button
            size="sm"
            variant="ghost"
            className="h-7 px-2 text-xs"
            onClick={onClear}
            disabled={picked === 0}
            aria-label={t('clearTopic', { topic: name })}
          >
            {t('clear')}
          </Button>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger
            aria-label={t('topicActions', { topic: name })}
            className="p-1 rounded hover:bg-muted text-muted-foreground"
          >
            <MoreHorizontal className="h-4 w-4" aria-hidden />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem
              className="text-destructive focus:text-destructive"
              onClick={onRemoveTopic}
            >
              {t('removeTopic')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {open && (
        <div className="ps-7 pb-3 space-y-1.5">
          {data.prompts.map((p, idx) => (
            <label
              key={idx}
              data-slot="prompt-pick"
              className={cn(
                'flex cursor-pointer items-center gap-2.5 rounded-md border px-3 py-2',
                // A ticked prompt white with a darker edge, an unticked one faint.
                p.picked ? 'border-foreground/25 bg-card' : 'text-muted-foreground',
              )}
            >
              <Checkbox checked={p.picked} onCheckedChange={() => onTogglePrompt(idx)} />
              <span className="text-sm flex-1">
                {p.text}
                {p.was && <CopiedFrom was={p.was} />}
              </span>
              {/* The funnel stage it was written for (owner, 11 Dec 2026). */}
              {p.stage && <StageBadge stage={p.stage} />}
              {p.fromFile && (
                <Badge variant="outline" className="shrink-0 text-[10px] text-muted-foreground">
                  {t('fromFile')}
                </Badge>
              )}
            </label>
          ))}
          <div className="flex items-center gap-2 mt-2">
            <Input
              aria-label={t('newPromptLabel', { topic: name })}
              placeholder={t('newPromptPlaceholder')}
              value={newPrompt}
              onChange={(e) => setNewPrompt(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleAdd()}
              className="text-sm h-9"
            />
            <Button
              size="sm"
              variant="ghost"
              onClick={handleAdd}
              disabled={newPrompt.trim().length < 10}
              className="h-9 px-2"
              aria-label={t('addPrompt')}
            >
              <Check className="h-4 w-4" aria-hidden />
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setNewPrompt('')}
              className="h-9 px-2"
              aria-label={t('clearNewPrompt')}
            >
              <X className="h-4 w-4" aria-hidden />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
