'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Loader2, Lock, Pencil, Plus, RotateCw, Tag, Trash2 } from 'lucide-react';
import { createTopic, getTopics, updateTopic } from '@/lib/actions/topic';
import { TOPIC_NAME_CHARS } from '@/lib/topic-names';
import type { Topic } from '@/types';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import { useCaughtErrorText } from '@/hooks/use-server-error';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';

/** A topic as the sheet hands it to the tab's delete. */
export interface TopicRef {
  id: string;
  name: string;
}

/**
 * Manage topics on the Topics tab itself (the owner's ask, 2026-11-30), in
 * place of the brand's separate Topics page: Add topic at the top, then the
 * brand's topics, each renamed in place (pencil; Enter or leaving the field
 * saves, Esc cancels) or deleted (trash, through the tab's own confirmation
 * and Undo). It reads and writes with the brand page's topic actions
 * (getTopics, createTopic, updateTopic), and the tab reads its data again
 * after each change. Admins and managers change topics, as on the brand
 * page; other roles read the list. A read-only workspace opens the upgrade
 * dialog instead of writing.
 */
export function TopicsManageSheet({
  open,
  onOpenChange,
  brandId,
  canManage,
  focusAdd,
  hidden,
  version,
  onChanged,
  onDelete,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  brandId: string;
  canManage: boolean;
  /** Opened from Add topic: the add field takes the focus. */
  focusAdd: boolean;
  /** Topics deleted on the tab (waiting out their Undo, or gone): left out of the list. */
  hidden: ReadonlySet<string>;
  /** Changes when a delete lands, so an open sheet reads the list again. */
  version: number;
  /** A topic was added or renamed: the tab reads its data again. */
  onChanged: () => void;
  /** Trash on a row: the tab's confirmation, then its Undo. */
  onDelete: (topic: TopicRef) => void;
  /** The tab's delete confirmation, opened over the sheet as its child. */
  children?: ReactNode;
}) {
  const t = useTranslations('topics');
  const tManage = useTranslations('topics.manage');
  const common = useTranslations('common');
  const tActions = useTranslations('readOnly.actions');
  const { guard } = useUpgradeGate();
  const caughtText = useCaughtErrorText();

  const [topics, setTopics] = useState<Topic[]>([]);
  const [status, setStatus] = useState<'loading' | 'error' | 'ready'>('loading');
  const [newName, setNewName] = useState('');
  const [adding, setAdding] = useState(false);
  // The topic being renamed and the name typed so far.
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const [savingId, setSavingId] = useState<string | null>(null);
  // A row whose pencil takes the focus back after a rename ended from the keyboard.
  const [refocusId, setRefocusId] = useState<string | null>(null);
  const addRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const pencils = useRef(new Map<string, HTMLButtonElement>());
  // Set once a rename ended, so the field's blur as it goes doesn't save again.
  const renameEnded = useRef(false);
  const saving = useRef(false);
  const requestRef = useRef(0);

  // Only the latest read fills the list. Once read, a later read keeps it on
  // screen until the new one is back.
  const load = useCallback(async () => {
    const request = ++requestRef.current;
    setStatus((current) => (current === 'ready' ? current : 'loading'));
    try {
      const data = await getTopics(brandId);
      if (request !== requestRef.current) return;
      setTopics(data);
      setStatus('ready');
    } catch (err) {
      if (request !== requestRef.current) return;
      console.error('Failed to load topics', err);
      setStatus('error');
    }
  }, [brandId]);

  useEffect(() => {
    if (open) void load();
  }, [open, load, version]);

  useEffect(() => {
    if (!refocusId) return;
    pencils.current.get(refocusId)?.focus();
    setRefocusId(null);
  }, [refocusId]);

  const handleOpenChange = (next: boolean) => {
    if (!next) {
      // Closed, a half-typed name or rename is dropped, as the Add Topic dialog did.
      renameEnded.current = true;
      setEditing(null);
      setNewName('');
    }
    onOpenChange(next);
  };

  const handleAdd = async () => {
    if (adding) return;
    const name = newName.trim();
    if (!name) return;
    // A topic waiting out its Undo window still exists.
    if (topics.some((topic) => topic.name.toLowerCase() === name.toLowerCase())) {
      toast.error(t('topicAlreadyExists'));
      return;
    }
    setAdding(true);
    try {
      const added = await createTopic(brandId, name);
      setTopics((prev) => [...prev, added]);
      setNewName('');
      toast.success(t('topicAdded', { name: added.name }));
      onChanged();
    } catch (err) {
      toast.error(caughtText(err, t('failedToAddTopic')));
    } finally {
      setAdding(false);
      // Ready for the next one.
      addRef.current?.focus();
    }
  };
  const add = guard(handleAdd, { action: tActions('addTopics') });

  const startRename = guard(
    (topic: Topic) => {
      renameEnded.current = false;
      setEditing({ id: topic.id, name: topic.name });
    },
    { action: tActions('editTopics') },
  );

  const endRename = (topicId: string, fromKeyboard: boolean) => {
    renameEnded.current = true;
    setEditing(null);
    if (fromKeyboard) setRefocusId(topicId);
  };

  const saveRename = async (topic: Topic, fromKeyboard: boolean) => {
    if (!editing || editing.id !== topic.id || saving.current) return;
    const name = editing.name.trim();
    // Nothing to save: an empty name or the same one leaves the topic as it was.
    if (!name || name === topic.name) {
      endRename(topic.id, fromKeyboard);
      return;
    }
    if (
      topics.some(
        (other) => other.id !== topic.id && other.name.toLowerCase() === name.toLowerCase(),
      )
    ) {
      toast.error(t('topicAlreadyExists'));
      return;
    }
    saving.current = true;
    setSavingId(topic.id);
    try {
      const updated = await updateTopic(topic.id, name);
      setTopics((prev) => prev.map((row) => (row.id === topic.id ? updated : row)));
      endRename(topic.id, fromKeyboard);
      toast.success(tManage('renamed', { name: updated.name }));
      onChanged();
    } catch (err) {
      toast.error(caughtText(err, tManage('renameFailed')));
    } finally {
      saving.current = false;
      setSavingId(null);
    }
  };

  const remove = (topic: Topic) =>
    guard(() => onDelete({ id: topic.id, name: topic.name }), {
      action: tActions('deleteTopics'),
    })();

  const shown = topics.filter((topic) => !hidden.has(topic.id));

  return (
    <Sheet open={open} onOpenChange={handleOpenChange}>
      <SheetContent
        className="flex flex-col gap-0 p-0 data-[side=right]:w-full data-[side=right]:sm:max-w-md"
        initialFocus={focusAdd && canManage ? addRef : listRef}
      >
        <SheetHeader className="border-b p-5 pe-12">
          <SheetTitle className="font-semibold">{t('manageTopics')}</SheetTitle>
          <SheetDescription>{tManage('description')}</SheetDescription>
        </SheetHeader>

        {canManage ? (
          <div className="flex gap-2 border-b p-5" data-slot="topics-manage-add">
            <Input
              ref={addRef}
              aria-label={t('addTopic')}
              placeholder={t('addTopicPlaceholder')}
              maxLength={TOPIC_NAME_CHARS}
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== 'Enter' || e.nativeEvent.isComposing || !newName.trim()) return;
                e.preventDefault();
                void add();
              }}
              className="h-9 flex-1"
            />
            <Button
              type="button"
              onClick={() => void add()}
              disabled={adding || !newName.trim()}
              className="h-9 shrink-0 gap-1.5"
            >
              {adding ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
              {tManage('add')}
            </Button>
          </div>
        ) : (
          // Other roles read the topics; the database refuses their writes,
          // so the reason shows instead of a form that would fail.
          <div className="m-5 mb-0 flex items-start gap-3 rounded-lg border bg-muted/40 p-3 text-sm">
            <Lock className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
            <div>
              <p className="font-medium">{tManage('readOnlyTitle')}</p>
              <p className="mt-1 text-muted-foreground">{tManage('readOnlyBody')}</p>
            </div>
          </div>
        )}

        <div ref={listRef} tabIndex={-1} className="flex-1 overflow-y-auto p-5 outline-none">
          {status === 'loading' ? (
            <div className="space-y-2" aria-busy="true">
              {Array.from({ length: 4 }).map((_, i) => (
                <Skeleton key={i} className="h-11" />
              ))}
            </div>
          ) : status === 'error' ? (
            <div className="py-10 text-center text-sm">
              <p className="font-medium">{t('loadError')}</p>
              <Button
                className="mt-3 gap-2"
                size="sm"
                variant="outline"
                onClick={() => void load()}
              >
                <RotateCw className="h-4 w-4" />
                {common('retry')}
              </Button>
            </div>
          ) : shown.length === 0 ? (
            <div className="rounded-lg border border-dashed py-8 text-center text-sm text-muted-foreground">
              {tManage('empty')}
            </div>
          ) : (
            <>
              <p className="mb-2 text-xs font-medium text-muted-foreground">
                {tManage('count', { count: shown.length })}
              </p>
              <ul className="space-y-1.5">
                {shown.map((topic) => {
                  const isEditing = editing?.id === topic.id;
                  return (
                    <li
                      key={topic.id}
                      className="flex min-h-11 items-center gap-2 rounded-lg border px-3 py-1.5"
                    >
                      <Tag className="h-4 w-4 shrink-0 text-muted-foreground" />
                      {isEditing ? (
                        <>
                          <Input
                            aria-label={tManage('renameInput', { name: topic.name })}
                            maxLength={TOPIC_NAME_CHARS}
                            value={editing.name}
                            onChange={(e) => setEditing({ id: topic.id, name: e.target.value })}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                                e.preventDefault();
                                void saveRename(topic, true);
                              } else if (e.key === 'Escape' && !e.nativeEvent.isComposing) {
                                // Cancels the rename only: the sheet stays open.
                                e.preventDefault();
                                e.stopPropagation();
                                endRename(topic.id, true);
                              }
                            }}
                            onBlur={() => {
                              if (!renameEnded.current) void saveRename(topic, false);
                            }}
                            disabled={savingId === topic.id}
                            className="h-8 flex-1 text-sm"
                            autoFocus
                          />
                          {savingId === topic.id && (
                            <Loader2 className="h-4 w-4 shrink-0 animate-spin text-muted-foreground" />
                          )}
                        </>
                      ) : (
                        <>
                          <p className="min-w-0 flex-1 break-words text-sm font-medium">
                            {topic.name}
                          </p>
                          {canManage && (
                            <>
                              <Button
                                ref={(el) => {
                                  if (el) pencils.current.set(topic.id, el);
                                  else pencils.current.delete(topic.id);
                                }}
                                type="button"
                                variant="ghost"
                                size="icon-sm"
                                className="shrink-0 text-muted-foreground"
                                aria-label={tManage('rename', { name: topic.name })}
                                title={tManage('rename', { name: topic.name })}
                                onClick={() => startRename(topic)}
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-sm"
                                className="shrink-0 text-destructive hover:text-destructive"
                                aria-label={tManage('delete', { name: topic.name })}
                                title={tManage('delete', { name: topic.name })}
                                onClick={() => remove(topic)}
                                data-guide="topic-delete"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            </>
                          )}
                        </>
                      )}
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </div>
        {children}
      </SheetContent>
    </Sheet>
  );
}
