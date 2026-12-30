'use client';

import { useId, useState } from 'react';
import { BookmarkPlus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { InfoTip } from '@/components/settings/info-tip';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/components/ui/popover';
import { VIEW_NAME_MAX } from '@/lib/saved-views';

const LINK = 'text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground';
const STRONG = 'text-xs font-medium underline-offset-2 hover:underline disabled:opacity-50';

/**
 * Beside "Clear filters" (#4238): Save, while something is picked; for an
 * open view that changed, that it did, with Update, Save as new and Undo.
 * Nothing a view holds changes until Update.
 */
export function SavedViewLine({
  open,
  changed,
  canUpdate,
  canSave,
  gone,
  busy,
  onUpdate,
  onUndo,
  ...save
}: {
  /** A view is open. */
  open: boolean;
  changed: boolean;
  /** Whether the person may write the open view. */
  canUpdate: boolean;
  /** Something is picked, so there is something to save. */
  canSave: boolean;
  /** What the view held that the brand no longer has, in words. */
  gone: string[];
  busy: boolean;
  onUpdate: () => void;
  onUndo: () => void;
} & SaveProps) {
  const t = useTranslations('savedViews');
  if (!open) return canSave ? <SaveButton {...save} busy={busy} /> : null;
  const update = canUpdate && (
    <button type="button" disabled={busy} onClick={onUpdate} className={STRONG}>
      {t('update')}
    </button>
  );
  if (changed) {
    return (
      <span
        data-view-line
        className="inline-flex flex-wrap items-baseline gap-x-2.5 gap-y-1 text-xs"
      >
        <span className="text-muted-foreground">{t('changed')}</span>
        {update}
        <SaveButton {...save} busy={busy} asNew />
        <button type="button" onClick={onUndo} className={LINK}>
          {t('undo')}
        </button>
      </span>
    );
  }
  if (gone.length === 0) return null;
  return (
    <span
      data-view-gone
      role="status"
      className="inline-flex flex-wrap items-baseline gap-x-2 gap-y-1 text-xs text-amber-700 dark:text-amber-400"
    >
      <span>{t('gone', { what: gone.join(', ') })}</span>
      {update}
    </span>
  );
}

interface SaveProps {
  brandName: string;
  canManage: boolean;
  /** What the view will hold, in words. */
  holds: string[];
  /** Saves it; whether it was saved. */
  onSave: (view: { name: string; shared: boolean; columns: boolean }) => Promise<boolean>;
}

function SaveButton({
  brandName,
  canManage,
  holds,
  onSave,
  busy,
  asNew = false,
}: SaveProps & { busy: boolean; asNew?: boolean }) {
  const t = useTranslations('savedViews');
  const ids = useId();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [columns, setColumns] = useState(true);
  const [shared, setShared] = useState(false);
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) return;
        setName('');
        setColumns(true);
        setShared(false);
      }}
    >
      <PopoverTrigger
        render={
          <button
            type="button"
            data-save-view
            className={asNew ? LINK : `inline-flex items-baseline gap-1 ${STRONG}`}
          />
        }
      >
        {!asNew && <BookmarkPlus className="size-3.5 self-center" aria-hidden />}
        {asNew ? t('saveNew') : t('saveView')}
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[340px] max-w-[calc(100vw-2rem)]">
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!name.trim() || busy) return;
            void onSave({ name: name.trim(), shared, columns }).then((ok) => ok && setOpen(false));
          }}
        >
          <PopoverTitle className="text-sm font-semibold">{t('saveTitle')}</PopoverTitle>
          <Input
            autoFocus
            value={name}
            maxLength={VIEW_NAME_MAX}
            placeholder={t('placeholder')}
            aria-label={t('name')}
            onChange={(e) => setName(e.target.value)}
          />
          {holds.length > 0 && (
            <ul className="flex flex-wrap gap-1.5" aria-label={t('holds')}>
              {holds.map((text) => (
                <li key={text} className="max-w-full">
                  <Badge variant="secondary" className="max-w-full font-normal">
                    <span className="truncate">{text}</span>
                  </Badge>
                </li>
              ))}
            </ul>
          )}
          <div className="flex items-center gap-2.5 text-sm">
            <Checkbox
              id={`${ids}-columns`}
              checked={columns}
              onCheckedChange={(v) => setColumns(v === true)}
            />
            <label htmlFor={`${ids}-columns`}>{t('keepColumns')}</label>
          </div>
          {canManage && (
            <div className="flex items-center gap-2.5 text-sm">
              <Checkbox
                id={`${ids}-shared`}
                checked={shared}
                onCheckedChange={(v) => setShared(v === true)}
              />
              <label htmlFor={`${ids}-shared`} className="min-w-0">
                {t('shareWith', { brand: brandName })}
              </label>
              <InfoTip label={t('share')} text={t('shareHint')} />
            </div>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => setOpen(false)}>
              {t('cancel')}
            </Button>
            <Button type="submit" size="sm" disabled={busy || !name.trim()}>
              {t('save')}
            </Button>
          </div>
        </form>
      </PopoverContent>
    </Popover>
  );
}
