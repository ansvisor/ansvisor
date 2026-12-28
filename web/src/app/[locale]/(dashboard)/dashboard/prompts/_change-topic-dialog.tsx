'use client';

import { useEffect, useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useServerErrorText } from '@/hooks/use-server-error';
import { movePromptsToTopic } from '@/lib/actions/prompt-topic';
import { getTopics } from '@/lib/actions/topic';
import { TOPIC_NAME_CHARS } from '@/lib/topic-names';
import type { Prompt, Topic } from '@/types';

/** The list's last choice: a topic the brand doesn't have yet. */
const NEW_TOPIC = '__new__';

/**
 * Puts the selected prompts, or one row's, under another of the brand's
 * topics or a new one. Their tracking and results stay; only the topic they
 * count under changes.
 */
export function ChangeTopicDialog({
  open,
  onOpenChange,
  brandId,
  prompts,
  promptIds,
  onDone,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  brandId: string;
  /** The rows the table shows; the change is for those of `promptIds` it includes. */
  prompts: Prompt[];
  promptIds: ReadonlySet<string>;
  onDone: () => void;
}) {
  const t = useTranslations('prompts.bulkTopic');
  const tList = useTranslations('prompts.suggestions');
  const serverError = useServerErrorText();
  const [topics, setTopics] = useState<Topic[] | null>(null);
  const [choice, setChoice] = useState('');
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const targets = useMemo(() => prompts.filter((p) => promptIds.has(p.id)), [prompts, promptIds]);

  useEffect(() => {
    if (!open) return undefined;
    let cancelled = false;
    getTopics(brandId).then(
      (rows) => {
        if (!cancelled) setTopics(rows);
      },
      () => {
        if (cancelled) return;
        // A new topic can still be named.
        setTopics([]);
        setError(t('loadFailed'));
      },
    );
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, brandId]);

  const making = choice === NEW_TOPIC;
  const newName = name.trim();
  // The prompts already there don't move.
  const moving = making ? targets.length : targets.filter((p) => p.topicId !== choice).length;
  const ready = making ? newName.length > 0 : choice !== '' && moving > 0;
  const nameOf = (id: unknown) =>
    id === NEW_TOPIC
      ? t('newTopic')
      : (topics?.find((topic) => topic.id === id)?.name ?? tList('selectTopic'));

  const save = async () => {
    if (!ready || saving) return;
    setSaving(true);
    setError(null);
    try {
      const result = await movePromptsToTopic(
        brandId,
        targets.map((p) => p.id),
        making ? { name: newName } : { topicId: choice },
      );
      if ('error' in result) {
        setError(serverError(result, result.error));
        return;
      }
      toast.success(t('done', { count: result.updated, topic: result.topic.name }));
      onOpenChange(false);
      onDone();
    } catch {
      // A thrown action (a network cut, a server 500) would otherwise show nothing.
      setError(t('saveFailed'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t('title')}</DialogTitle>
          <DialogDescription>{t('lead', { count: targets.length })}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label>{tList('topic')}</Label>
            <Select
              value={choice || null}
              onValueChange={(value) => {
                setChoice(String(value ?? ''));
                setError(null);
              }}
              disabled={saving || topics === null}
            >
              <SelectTrigger className="w-full" aria-label={tList('topic')}>
                <SelectValue>{(value) => nameOf(value)}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {(topics ?? []).map((topic) => (
                  <SelectItem key={topic.id} value={topic.id}>
                    {topic.name}
                  </SelectItem>
                ))}
                <SelectItem value={NEW_TOPIC}>{t('newTopic')}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {making && (
            <div className="space-y-1.5">
              <Label htmlFor="change-topic-name">{t('newName')}</Label>
              <Input
                id="change-topic-name"
                autoFocus
                value={name}
                maxLength={TOPIC_NAME_CHARS}
                disabled={saving}
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter') return;
                  e.preventDefault();
                  void save();
                }}
              />
            </div>
          )}
          {choice !== '' && !making && moving === 0 && (
            <p className="text-xs text-muted-foreground">{t('same', { count: targets.length })}</p>
          )}
          {error && (
            <p role="alert" className="text-xs text-red-500">
              {error}
            </p>
          )}
        </div>
        <DialogFooter>
          <Button type="button" onClick={() => void save()} disabled={!ready || saving}>
            {saving && <Loader2 className="me-1.5 h-3.5 w-3.5 animate-spin" />}
            {t('save', { count: moving })}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
