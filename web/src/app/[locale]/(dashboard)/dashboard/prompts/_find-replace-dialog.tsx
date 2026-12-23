'use client';
import { useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { ArrowRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogHeader,
  DialogFooter,
} from '@/components/ui/dialog';
import { updatePrompt } from '@/lib/actions/prompt';
import { previewReplacements } from '@/lib/prompt-replace';
import { MAX_PROMPT_LENGTH } from '@/lib/prompt-import';

export function FindReplaceDialog({
  selected,
  existing,
  onClose,
  onDone,
}: {
  selected: { id: string; text: string }[];
  existing: readonly string[];
  onClose: () => void;
  onDone: () => void;
}) {
  const t = useTranslations('prompts.findReplace');
  const [find, setFind] = useState('');
  const [replace, setReplace] = useState('');
  const [matchCase, setMatchCase] = useState(false);
  const [wholeWord, setWholeWord] = useState(false);
  const [excluded, setExcluded] = useState(new Set<string>());
  const [busy, setBusy] = useState(false);
  const rows = useMemo(
    () =>
      previewReplacements(selected, existing, { find, replace, matchCase, wholeWord }, excluded),
    [selected, existing, find, replace, matchCase, wholeWord, excluded],
  );
  const changes = rows.filter((row) => !row.reason && !excluded.has(row.id));
  async function apply() {
    if (busy || !changes.length) return;
    setBusy(true);
    let saved = 0;
    for (const { id, after } of changes) {
      try {
        await updatePrompt(id, { text: after });
        saved++;
      } catch {
        // One denied edit should not discard the other rows.
        continue;
      }
    }
    setBusy(false);
    if (saved < changes.length) toast.error(t('failed', { saved, failed: changes.length - saved }));
    else toast.success(t('saved', { saved }));
    if (saved) {
      onClose();
      onDone();
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t('title')}</DialogTitle>
          <DialogDescription>{t('description')}</DialogDescription>
        </DialogHeader>
        <fieldset disabled={busy} className="grid gap-3 text-sm">
          <div className="grid gap-3 sm:grid-cols-2">
            <label>
              {t('find')}
              <Input value={find} onChange={(e) => setFind(e.target.value)} />
            </label>
            <label>
              {t('replace')}
              <Input value={replace} onChange={(e) => setReplace(e.target.value)} />
            </label>
          </div>
          <div className="flex gap-4">
            <label>
              <input
                type="checkbox"
                checked={matchCase}
                onChange={(e) => setMatchCase(e.target.checked)}
              />{' '}
              {t('matchCase')}
            </label>
            <label>
              <input
                type="checkbox"
                checked={wholeWord}
                onChange={(e) => setWholeWord(e.target.checked)}
              />{' '}
              {t('wholeWord')}
            </label>
          </div>
          {find && !rows.length && <p>{t('none')}</p>}
          <div className="max-h-[40dvh] divide-y overflow-y-auto">
            {rows.map(({ id, before, after, reason }) => (
              <label key={id} className="flex items-start gap-2 py-2">
                <input
                  type="checkbox"
                  disabled={!!reason}
                  checked={!reason && !excluded.has(id)}
                  onChange={(e) => {
                    const next = new Set(excluded);
                    if (e.target.checked) next.delete(id);
                    else next.add(id);
                    setExcluded(next);
                  }}
                />
                <span className="min-w-0 break-words whitespace-pre-wrap">
                  <span className="text-muted-foreground">{before}</span>{' '}
                  <ArrowRight
                    aria-hidden
                    className="inline h-3.5 w-3.5 align-middle rtl:rotate-180"
                  />{' '}
                  {after}
                  {reason && (
                    <span className="text-destructive block">
                      {reason === 'invalid'
                        ? t('invalid', { max: MAX_PROMPT_LENGTH })
                        : t('duplicate')}
                    </span>
                  )}
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={onClose}>
            {t('cancel')}
          </Button>
          <Button disabled={busy || !changes.length} onClick={apply}>
            {busy ? t('saving') : t('apply', { count: changes.length })}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
