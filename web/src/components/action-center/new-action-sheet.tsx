'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Loader2, Plus, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { createAction, type NewActionInput } from '@/lib/actions/action-center';
import { getBrandPrompts } from '@/lib/actions/tracking';
import type { TeamMember } from '@/lib/actions/team';
import { ACTION_CATEGORIES, type ActionCategory } from '@/lib/action-center/registry';
import { memberLabel } from '@/lib/action-center/display';
import { useServerErrorText } from '@/hooks/use-server-error';
import { cn } from '@/lib/utils';

const PRIORITIES = ['low', 'medium', 'high', 'critical'] as const;
type Priority = (typeof PRIORITIES)[number];
/** The server's caps (from-manual.js). */
const MAX_TASKS = 8;
const MAX_TARGETS = 20;
/** The prompts listed under the search at once. */
const SHOWN_PROMPTS = 6;
const UNASSIGNED = 'unassigned';

/** A choice of a few, as pressed buttons. */
function Choice<T extends string>({
  label,
  values,
  value,
  onChange,
  name,
}: {
  label: string;
  values: readonly T[];
  value: T;
  onChange: (value: T) => void;
  name: (value: T) => string;
}) {
  return (
    <div role="group" aria-label={label}>
      <p className="mb-1.5 text-xs font-medium">{label}</p>
      <div className="flex flex-wrap gap-1.5">
        {values.map((v) => (
          <button
            key={v}
            type="button"
            aria-pressed={value === v}
            onClick={() => onChange(v)}
            className={cn(
              'rounded-md border px-2.5 py-1 text-xs transition-colors hover:bg-muted/50',
              value === v && 'border-gold font-medium shadow-[0_0_0_1px_var(--gold)]',
            )}
          >
            {name(v)}
          </button>
        ))}
      </div>
    </div>
  );
}

/** A removable chip. */
function Chip({
  label,
  onRemove,
  removeLabel,
}: {
  label: string;
  onRemove: () => void;
  removeLabel: string;
}) {
  return (
    <span className="inline-flex max-w-full items-center gap-1 rounded-md border bg-muted/40 py-0.5 ps-2 pe-1 text-xs">
      <span className="truncate" title={label}>
        {label}
      </span>
      <button
        type="button"
        aria-label={removeLabel}
        onClick={onRemove}
        className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
      >
        <X className="h-3 w-3" />
      </button>
    </span>
  );
}

function newKey() {
  return `manual-${crypto.randomUUID()}`;
}

/** What the form opens with when it is opened from a finding (Lost this week's row). */
export interface NewActionDraft {
  title?: string;
  why?: string;
  category?: ActionCategory;
  priority?: Priority;
  promptIds?: string[];
  /** Addresses of the pages it is about. */
  pages?: string[];
  /** What it is made of: the same again finds the action made before. */
  key?: string;
}

/**
 * New action (owner's mockup, 7 Dec 2026): work an admin or a manager wants
 * tracked beside the actions Ansvisor finds. Only the title is needed; the
 * prompts or pages it is about let the result be measured once it is done.
 * Its level sets its Priority Score (Low 30, Medium 60, High 80, Critical 92).
 */
export function NewActionSheet({
  open,
  onOpenChange,
  brandId,
  members,
  onCreated,
  initial,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  brandId: string;
  members: TeamMember[];
  onCreated: (action: { actionId: string; actionNo: number }) => void;
  /** The form's first values, taken each time it opens; empty when not given. */
  initial?: NewActionDraft | null;
}) {
  const t = useTranslations('actionCenter.actionsPage.newAction');
  const tCategories = useTranslations('actionCenter.actionCategories');
  const tLevels = useTranslations('actionCenter.actionsPage.priority.levels');
  const serverError = useServerErrorText();

  const [title, setTitle] = useState('');
  const [why, setWhy] = useState('');
  const [category, setCategory] = useState<ActionCategory>('growth');
  const [priority, setPriority] = useState<Priority>('medium');
  const [tasks, setTasks] = useState<string[]>([]);
  const [taskDraft, setTaskDraft] = useState('');
  const [promptIds, setPromptIds] = useState<string[]>([]);
  const [promptSearch, setPromptSearch] = useState('');
  const [pages, setPages] = useState<string[]>([]);
  const [pageDraft, setPageDraft] = useState('');
  const [assigneeId, setAssigneeId] = useState<string>(UNASSIGNED);
  const [dueDate, setDueDate] = useState('');
  const [prompts, setPrompts] = useState<{ id: string; text: string }[] | null>(null);
  const [saving, setSaving] = useState(false);
  // One per opening, so a retried send finds the action it made.
  const [key, setKey] = useState(newKey);
  // Read when the form opens, so a new object each render doesn't empty it.
  const initialRef = useRef(initial);
  useEffect(() => {
    initialRef.current = initial;
  }, [initial]);

  // A fresh form each time it opens; the brand's prompts read once it does.
  useEffect(() => {
    if (!open) return;
    const start = initialRef.current;
    setTitle(start?.title ?? '');
    setWhy(start?.why ?? '');
    setCategory(start?.category ?? 'growth');
    setPriority(start?.priority ?? 'medium');
    setTasks([]);
    setTaskDraft('');
    setPromptIds(start?.promptIds ?? []);
    setPromptSearch('');
    setPages(start?.pages ?? []);
    setPageDraft('');
    setAssigneeId(UNASSIGNED);
    setDueDate('');
    setKey(start?.key ?? newKey());
    let live = true;
    getBrandPrompts(brandId)
      .then((rows) => live && setPrompts(rows.map((p) => ({ id: p.id, text: p.text }))))
      .catch(() => live && setPrompts([]));
    return () => {
      live = false;
    };
  }, [open, brandId]);

  const promptText = useMemo(() => new Map((prompts ?? []).map((p) => [p.id, p.text])), [prompts]);
  const matches = useMemo(() => {
    const q = promptSearch.trim().toLowerCase();
    if (!q || !prompts) return [];
    return prompts
      .filter((p) => !promptIds.includes(p.id) && p.text.toLowerCase().includes(q))
      .slice(0, SHOWN_PROMPTS);
  }, [prompts, promptIds, promptSearch]);
  const targetsFull = promptIds.length + pages.length >= MAX_TARGETS;

  const addTask = () => {
    const text = taskDraft.trim();
    if (text.length < 3 || tasks.length >= MAX_TASKS) return;
    setTasks((prev) => [...prev, text]);
    setTaskDraft('');
  };
  const addPage = () => {
    const text = pageDraft.trim();
    if (!text || targetsFull || pages.includes(text)) return;
    setPages((prev) => [...prev, text]);
    setPageDraft('');
  };
  const canCreate = title.trim().length >= 3 && !saving;

  const submit = async () => {
    if (!canCreate) return;
    setSaving(true);
    const input: NewActionInput = {
      brandId,
      title: title.trim(),
      ...(why.trim() ? { why: why.trim() } : {}),
      category,
      priority,
      // A task still in its box counts too.
      tasks: [...tasks, ...(taskDraft.trim().length >= 3 ? [taskDraft.trim()] : [])].slice(
        0,
        MAX_TASKS,
      ),
      promptIds,
      pages,
      assigneeId: assigneeId === UNASSIGNED ? null : assigneeId,
      dueDate: dueDate || null,
      idempotencyKey: key,
    };
    try {
      const made = await createAction(input);
      toast.success(t('created', { number: made.actionNo }));
      onOpenChange(false);
      onCreated(made);
    } catch (err) {
      toast.error(serverError(err, t('failed')));
    } finally {
      setSaving(false);
    }
  };

  const assigneeItems = [
    { value: UNASSIGNED, label: t('unassigned') },
    ...members.map((m) => ({ value: m.userId, label: memberLabel(m) })),
  ];

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="flex flex-col gap-0 p-0 data-[side=right]:w-full data-[side=right]:sm:max-w-lg">
        <SheetHeader className="border-b px-6 py-4">
          <SheetTitle>{t('title')}</SheetTitle>
          <SheetDescription>{t('description')}</SheetDescription>
        </SheetHeader>

        <form
          id="new-action-form"
          className="flex-1 space-y-5 overflow-y-auto px-6 py-4"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <div>
            <label htmlFor="new-action-title" className="mb-1.5 block text-xs font-medium">
              {t('titleLabel')}
            </label>
            <Input
              id="new-action-title"
              data-action="newAction.title"
              value={title}
              maxLength={120}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t('titlePlaceholder')}
              autoFocus
            />
          </div>

          <div>
            <label htmlFor="new-action-why" className="mb-1.5 block text-xs font-medium">
              {t('why')}{' '}
              <span className="font-normal text-muted-foreground">· {t('optional')}</span>
            </label>
            <Textarea
              id="new-action-why"
              value={why}
              maxLength={600}
              rows={2}
              onChange={(e) => setWhy(e.target.value)}
              placeholder={t('whyPlaceholder')}
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Choice
              label={t('category')}
              values={ACTION_CATEGORIES}
              value={category}
              onChange={setCategory}
              name={(v) => tCategories(v)}
            />
            <Choice
              label={t('priority')}
              values={PRIORITIES}
              value={priority}
              onChange={setPriority}
              name={(v) => tLevels(v)}
            />
          </div>

          <div>
            <p className="mb-1.5 text-xs font-medium">
              {t('tasks')}{' '}
              <span className="font-normal text-muted-foreground">· {t('optional')}</span>
            </p>
            {tasks.length > 0 && (
              <ol className="mb-2 space-y-1.5">
                {tasks.map((task, i) => (
                  <li
                    key={`${i}-${task}`}
                    className="flex items-center gap-2 rounded-md border px-2.5 py-1.5 text-sm"
                  >
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border bg-muted/40 text-[11px] text-muted-foreground">
                      {i + 1}
                    </span>
                    <span className="min-w-0 flex-1 truncate">{task}</span>
                    <button
                      type="button"
                      aria-label={t('remove', { label: task })}
                      onClick={() => setTasks((prev) => prev.filter((_, j) => j !== i))}
                      className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </li>
                ))}
              </ol>
            )}
            {tasks.length < MAX_TASKS && (
              <div className="flex gap-2">
                <Input
                  data-action="newAction.task"
                  value={taskDraft}
                  maxLength={200}
                  onChange={(e) => setTaskDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addTask();
                    }
                  }}
                  placeholder={t('taskPlaceholder')}
                  className="h-8 text-sm"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  data-action="newAction.addTask"
                  disabled={taskDraft.trim().length < 3}
                  onClick={addTask}
                >
                  <Plus className="h-3.5 w-3.5" />
                  {t('addTask')}
                </Button>
              </div>
            )}
          </div>

          <div>
            <p className="text-xs font-medium">
              {t('about')}{' '}
              <span className="font-normal text-muted-foreground">· {t('optional')}</span>
            </p>
            <p className="mb-1.5 text-xs text-muted-foreground">{t('aboutHint')}</p>
            {(promptIds.length > 0 || pages.length > 0) && (
              <div className="mb-2 flex flex-wrap gap-1.5">
                {promptIds.map((id) => (
                  <Chip
                    key={id}
                    label={promptText.get(id) ?? id}
                    removeLabel={t('remove', { label: promptText.get(id) ?? id })}
                    onRemove={() => setPromptIds((prev) => prev.filter((p) => p !== id))}
                  />
                ))}
                {pages.map((page) => (
                  <Chip
                    key={page}
                    label={page}
                    removeLabel={t('remove', { label: page })}
                    onRemove={() => setPages((prev) => prev.filter((p) => p !== page))}
                  />
                ))}
              </div>
            )}
            {!targetsFull && (
              <div className="space-y-2">
                <div className="relative">
                  <Input
                    data-action="newAction.promptSearch"
                    value={promptSearch}
                    onChange={(e) => setPromptSearch(e.target.value)}
                    placeholder={t('promptsSearch')}
                    className="h-8 text-sm"
                  />
                  {promptSearch.trim() && prompts && (
                    <ul className="mt-1 max-h-48 overflow-y-auto rounded-md border bg-popover p-1 text-sm shadow-sm">
                      {matches.length === 0 ? (
                        <li className="px-2 py-1.5 text-xs text-muted-foreground">
                          {t('noPrompts')}
                        </li>
                      ) : (
                        matches.map((p) => (
                          <li key={p.id}>
                            <button
                              type="button"
                              data-action="newAction.pickPrompt"
                              onClick={() => {
                                setPromptIds((prev) => [...prev, p.id]);
                                setPromptSearch('');
                              }}
                              className="block w-full truncate rounded px-2 py-1.5 text-start hover:bg-muted"
                            >
                              {p.text}
                            </button>
                          </li>
                        ))
                      )}
                    </ul>
                  )}
                </div>
                <Input
                  data-action="newAction.page"
                  value={pageDraft}
                  maxLength={500}
                  onChange={(e) => setPageDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addPage();
                    }
                  }}
                  onBlur={addPage}
                  placeholder={t('pagePlaceholder')}
                  className="h-8 text-sm"
                />
              </div>
            )}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <p className="mb-1.5 text-xs font-medium">{t('assignee')}</p>
              <Select
                value={assigneeId}
                onValueChange={(v) => setAssigneeId((v as string | null) ?? UNASSIGNED)}
                items={assigneeItems}
              >
                <SelectTrigger className="h-8 w-full text-sm" aria-label={t('assignee')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {assigneeItems.map((item) => (
                    <SelectItem key={item.value} value={item.value}>
                      {item.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <label htmlFor="new-action-due" className="mb-1.5 block text-xs font-medium">
                {t('dueDate')}
              </label>
              <Input
                id="new-action-due"
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="h-8 text-sm"
              />
            </div>
          </div>
        </form>

        <SheetFooter className="flex-row items-center justify-between gap-2 border-t px-6 py-3">
          <span className="text-xs text-muted-foreground">{t('manualNote')}</span>
          <div className="flex gap-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t('cancel')}
            </Button>
            <Button
              type="submit"
              form="new-action-form"
              data-action="newAction.create"
              disabled={!canCreate}
            >
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              {t('create')}
            </Button>
          </div>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
