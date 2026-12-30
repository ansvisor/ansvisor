'use client';

import { useState, type FormEvent } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Loader2, Pencil, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { DatePicker } from '@/components/ui/date-picker';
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
import { Textarea } from '@/components/ui/textarea';
import { useServerErrorText } from '@/hooks/use-server-error';
import { deleteBrandNote, saveBrandNote } from '@/lib/actions/brand-notes';
import { NOTE_BODY_MAX, NOTE_TITLE_MAX, type BrandNote } from '@/lib/brand-notes';
import { dayLabel } from './kpi-format';

/** What the notes window shows: a day's notes, all of the range's, or a new one. */
export type NotesView = { kind: 'day'; day: string } | { kind: 'all' } | { kind: 'new' };

/** The UTC day, as the chart's own: its last day, so today's note is on it in every time zone. */
const today = () => new Date().toISOString().slice(0, 10);

/**
 * The trend's notes (#4234) in one window: read a day's, or, for an Admin or
 * a Manager, add, change and delete them. The caller keeps the list; a write
 * that didn't save leaves it, and the words typed, as they were.
 */
export function TrendNotesDialog({
  brandId,
  view,
  notes,
  canEdit,
  onClose,
  onSaved,
  onDeleted,
}: {
  brandId: string;
  /** Null when closed. */
  view: NotesView | null;
  /** The charted range's notes. */
  notes: readonly BrandNote[];
  canEdit: boolean;
  onClose: () => void;
  onSaved: (note: BrandNote) => void;
  onDeleted: (id: string) => void;
}) {
  const t = useTranslations('insights.notes');
  const tCommon = useTranslations('common');
  const locale = useLocale();
  const serverError = useServerErrorText();
  const [editing, setEditing] = useState<BrandNote | null>(null);
  // A second click on the bin deletes: a note can't be brought back.
  const [confirming, setConfirming] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const close = () => {
    setEditing(null);
    setConfirming(null);
    onClose();
  };
  const shown = notes
    .filter((n) => view?.kind === 'all' || (view?.kind === 'day' && n.day === view.day))
    .sort((a, b) => b.day.localeCompare(a.day));

  const remove = async (note: BrandNote) => {
    if (confirming !== note.id) {
      setConfirming(note.id);
      return;
    }
    setBusy(true);
    try {
      await deleteBrandNote({ brandId, id: note.id });
      setConfirming(null);
      onDeleted(note.id);
      if (shown.length === 1) close();
    } catch (err) {
      toast.error(serverError(err, t('deleteFailed')));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={view !== null} onOpenChange={(open) => !open && close()}>
      <DialogContent className="sm:max-w-md">
        {editing || view?.kind === 'new' ? (
          <NoteForm
            key={editing?.id ?? 'new'}
            brandId={brandId}
            note={editing}
            onCancel={editing ? () => setEditing(null) : close}
            onSaved={(note) => {
              onSaved(note);
              close();
            }}
          />
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>
                {view?.kind === 'day'
                  ? t('titleDay', { date: dayLabel(view.day, locale) })
                  : t('title')}
              </DialogTitle>
              <DialogDescription>{t('whoReads')}</DialogDescription>
            </DialogHeader>
            <ul className="max-h-[60vh] space-y-2 overflow-y-auto">
              {shown.map((note) => (
                <li key={note.id} data-slot="trend-note" className="rounded-lg border p-3">
                  <div className="flex items-start gap-2">
                    <p className="min-w-0 flex-1 break-words text-sm font-medium">{note.title}</p>
                    {canEdit && (
                      <span className="flex shrink-0 gap-0.5">
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          disabled={busy}
                          aria-label={t('editLabel', { title: note.title })}
                          title={tCommon('edit')}
                          className="text-muted-foreground"
                          onClick={() => {
                            setConfirming(null);
                            setEditing(note);
                          }}
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden />
                        </Button>
                        <Button
                          variant={confirming === note.id ? 'destructive' : 'ghost'}
                          size={confirming === note.id ? 'sm' : 'icon-sm'}
                          disabled={busy}
                          aria-label={t('deleteLabel', { title: note.title })}
                          title={tCommon('delete')}
                          className={confirming === note.id ? 'h-7' : 'text-muted-foreground'}
                          onClick={() => void remove(note)}
                        >
                          {confirming === note.id ? (
                            tCommon('delete')
                          ) : (
                            <Trash2 className="h-3.5 w-3.5" aria-hidden />
                          )}
                        </Button>
                      </span>
                    )}
                  </div>
                  {note.body && (
                    <p className="mt-1 whitespace-pre-line break-words text-sm text-muted-foreground">
                      {note.body}
                    </p>
                  )}
                  {view?.kind === 'all' && (
                    <p className="mt-1.5 text-xs text-muted-foreground">
                      {dayLabel(note.day, locale)}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function NoteForm({
  brandId,
  note,
  onCancel,
  onSaved,
}: {
  brandId: string;
  /** The note changed; null for a new one. */
  note: BrandNote | null;
  onCancel: () => void;
  onSaved: (note: BrandNote) => void;
}) {
  const t = useTranslations('insights.notes');
  const tCommon = useTranslations('common');
  const serverError = useServerErrorText();
  const [day, setDay] = useState(note?.day ?? today());
  const [title, setTitle] = useState(note?.title ?? '');
  const [body, setBody] = useState(note?.body ?? '');
  const [saving, setSaving] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (saving || !title.trim()) return;
    setSaving(true);
    try {
      onSaved(await saveBrandNote({ brandId, id: note?.id, day, title, body }));
    } catch (err) {
      toast.error(serverError(err, t('saveFailed')));
      setSaving(false);
    }
  };

  return (
    <form onSubmit={(e) => void submit(e)} className="grid gap-4">
      <DialogHeader>
        <DialogTitle>{t(note ? 'editTitle' : 'addTitle')}</DialogTitle>
        <DialogDescription>{t('hint')}</DialogDescription>
      </DialogHeader>
      <div className="space-y-3">
        <div className="space-y-1.5">
          <Label htmlFor="trend-note-day">{t('day')}</Label>
          <DatePicker
            id="trend-note-day"
            value={day}
            onChange={(next) => next && setDay(next)}
            className="w-44"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="trend-note-title">{t('noteTitle')}</Label>
          <Input
            id="trend-note-title"
            autoFocus
            value={title}
            maxLength={NOTE_TITLE_MAX}
            placeholder={t('titlePlaceholder')}
            onChange={(e) => setTitle(e.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="trend-note-body">{t('body')}</Label>
          <Textarea
            id="trend-note-body"
            rows={3}
            value={body}
            maxLength={NOTE_BODY_MAX}
            onChange={(e) => setBody(e.target.value)}
          />
        </div>
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel} disabled={saving}>
          {tCommon('cancel')}
        </Button>
        <Button type="submit" disabled={saving || !title.trim()}>
          {saving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
          {tCommon('save')}
        </Button>
      </DialogFooter>
    </form>
  );
}
