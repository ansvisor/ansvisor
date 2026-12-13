'use client';

import { useEffect, useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Plus } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { InfoTip } from '@/components/settings/info-tip';
import { useUserRole } from '@/hooks/use-user-role';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import {
  deleteThankYouPage,
  getThankYouPages,
  saveThankYouPage,
} from '@/lib/actions/thank-you-pages';
import type { ConversionGoal } from '@/lib/content/conversions';
import { formatMoney } from '@/lib/format';
import {
  FIXED_VALUE_CURRENCIES,
  THANK_YOU_GOALS,
  THANK_YOU_PAGE_LIMIT,
  isThankYouGoal,
  needsAmount,
  urlContainsLabel,
  type ThankYouPage,
} from '@/lib/thank-you-pages';

interface Draft {
  urlContains: string;
  goal: ConversionGoal;
  value: string;
  currency: string;
}

const EMPTY: Draft = { urlContains: '', goal: 'signup', value: '', currency: 'USD' };

function draftOf(page: ThankYouPage): Draft {
  return {
    urlContains: urlContainsLabel(page.urlContains),
    goal: page.goal,
    value: page.value === null ? '' : String(page.value),
    currency: page.currency ?? 'USD',
  };
}

interface FieldProps {
  draft: Draft;
  onChange: (next: Draft) => void;
  disabled: boolean;
}

/** A page's part of an address, as typed. */
function AddressInput({ draft, onChange, disabled }: FieldProps) {
  const t = useTranslations('brands.settings.conversions.thankYou');
  return (
    <Input
      value={draft.urlContains}
      disabled={disabled}
      placeholder={t('placeholder')}
      aria-label={t('columns.address')}
      maxLength={200}
      className="h-8 font-mono text-xs md:text-xs"
      onChange={(e) => onChange({ ...draft, urlContains: e.target.value })}
    />
  );
}

/** A page's goal: the goals a conversion can be. */
function GoalSelect({ draft, onChange, disabled }: FieldProps) {
  const t = useTranslations('brands.settings.conversions.thankYou');
  const tGoals = useTranslations('brands.settings.conversions.status.goals');
  const items = THANK_YOU_GOALS.map((goal) => ({ value: goal, label: tGoals(goal) }));
  return (
    <Select
      items={items}
      value={draft.goal}
      disabled={disabled}
      onValueChange={(v: string | null) => {
        if (isThankYouGoal(v)) onChange({ ...draft, goal: v });
      }}
    >
      <SelectTrigger aria-label={t('columns.goal')} className="w-36">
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

/** A page's optional fixed value and its currency. */
function FixedValueInput({ draft, onChange, disabled }: FieldProps) {
  const t = useTranslations('brands.settings.conversions.thankYou');
  const items = FIXED_VALUE_CURRENCIES.map((code) => ({ value: code, label: code }));
  return (
    <div className="flex items-center gap-1.5">
      <Input
        value={draft.value}
        disabled={disabled}
        inputMode="decimal"
        placeholder={t('valuePlaceholder')}
        aria-label={t('columns.value')}
        className="h-8 w-20"
        onChange={(e) => onChange({ ...draft, value: e.target.value })}
      />
      <Select
        items={items}
        value={draft.currency}
        disabled={disabled}
        onValueChange={(v: string | null) => {
          if (v) onChange({ ...draft, currency: v });
        }}
      >
        <SelectTrigger aria-label={t('currency')} className="w-[5.5rem]">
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
    </div>
  );
}

/**
 * Brand settings › Tracking › Conversions from AI visits › Thank-you pages
 * (00616), under the status rows while conversions are on: a part of an
 * address and a goal, with an optional fixed value. An AI visitor the
 * snippet follows who reaches such a page converts, with no code on the
 * site; a page saved counts on the last 30 days too. Each row shows its
 * last 30 days' conversions, and an order page without a value says it
 * has no amount, with where amounts come from behind its (i). Admins and
 * managers add, change and remove pages; a read-only workspace's buttons
 * open the upgrade dialog; the rest read them.
 */
export function ThankYouPages({ brandId }: { brandId: string }) {
  const t = useTranslations('brands.settings.conversions.thankYou');
  const tGoals = useTranslations('brands.settings.conversions.status.goals');
  const tActions = useTranslations('readOnly.actions');
  const format = useFormatter();
  const { canManage } = useUserRole();
  const { guard } = useUpgradeGate();
  const gate = { action: tActions('changeThankYouPages') };
  const [pages, setPages] = useState<ThankYouPage[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [adding, setAdding] = useState<Draft>(EMPTY);
  const [editing, setEditing] = useState<{ id: string; draft: Draft } | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    getThankYouPages(brandId)
      .then((read) => {
        if (live) setPages(read);
      })
      .catch((err: unknown) => {
        console.error('[thank-you-pages] read failed', err);
        if (live) setFailed(true);
      });
    return () => {
      live = false;
    };
  }, [brandId]);

  const list = pages ?? [];
  const full = list.length >= THANK_YOU_PAGE_LIMIT;

  const save = async (target: 'new' | string, draft: Draft) => {
    if (!canManage || busy) return;
    setBusy(target);
    try {
      const res = await saveThankYouPage({
        brandId,
        id: target === 'new' ? null : target,
        urlContains: draft.urlContains,
        goal: draft.goal,
        value: draft.value,
        currency: draft.currency,
      });
      if ('error' in res) {
        toast.error(t(`errors.${res.error}`));
        return;
      }
      const before = list.find((p) => p.id === target);
      // A past that couldn't be counted keeps the count it had.
      const page = res.counted ? res.page : { ...res.page, conversions: before?.conversions ?? 0 };
      setPages(target === 'new' ? [...list, page] : list.map((p) => (p.id === target ? page : p)));
      if (target === 'new') setAdding(EMPTY);
      else setEditing(null);
      if (res.counted) toast.success(t(target === 'new' ? 'added' : 'saved'));
      else toast.warning(t('notCounted'));
    } catch (err) {
      console.error('[thank-you-pages] save failed', err);
      toast.error(t('errors.failed'));
    } finally {
      setBusy(null);
    }
  };

  const remove = async (page: ThankYouPage) => {
    if (!canManage || busy) return;
    setBusy(page.id);
    try {
      const res = await deleteThankYouPage({ brandId, id: page.id });
      if ('error' in res) {
        toast.error(t(res.error === 'forbidden' ? 'errors.forbidden' : 'deleteFailed'));
        return;
      }
      setPages(list.filter((p) => p.id !== page.id));
      setConfirming(null);
      toast.success(t('deleted'));
    } catch (err) {
      console.error('[thank-you-pages] delete failed', err);
      toast.error(t('deleteFailed'));
    } finally {
      setBusy(null);
    }
  };

  const busyNow = busy !== null;
  const editDraft = (draft: Draft) => setEditing((e) => (e ? { id: e.id, draft } : e));

  return (
    <div
      role="group"
      aria-label={t('title')}
      className="min-w-0 space-y-3 rounded-lg border p-4"
      data-slot="thank-you-pages"
    >
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-sm font-medium">{t('title')}</p>
          <Badge
            variant="outline"
            className="border-emerald-600/30 bg-emerald-600/10 text-emerald-800 dark:border-emerald-400/30 dark:bg-emerald-400/10 dark:text-emerald-300"
          >
            {t('noCode')}
          </Badge>
          <InfoTip label={t('infoLabel')} text={[t('infoOnce'), t('infoCall'), t('infoPast')]} />
        </div>
        <p className="text-xs text-muted-foreground">{t('description')}</p>
      </div>

      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t('columns.address')}</TableHead>
            <TableHead>{t('columns.goal')}</TableHead>
            <TableHead>{t('columns.value')}</TableHead>
            <TableHead className="text-end">{t('columns.count')}</TableHead>
            <TableHead className="w-0">
              <span className="sr-only">{t('columns.actions')}</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {pages === null ? (
            <TableRow>
              <TableCell colSpan={5} className="text-xs text-muted-foreground">
                {failed ? t('loadFailed') : t('loading')}
              </TableCell>
            </TableRow>
          ) : list.length === 0 ? (
            <TableRow>
              <TableCell colSpan={5} className="text-xs text-muted-foreground">
                {t('empty')}
              </TableCell>
            </TableRow>
          ) : (
            list.map((page) =>
              editing?.id === page.id ? (
                <TableRow key={page.id} data-slot="thank-you-page" data-editing="">
                  <TableCell className="min-w-[10rem]">
                    <AddressInput draft={editing.draft} onChange={editDraft} disabled={busyNow} />
                  </TableCell>
                  <TableCell>
                    <GoalSelect draft={editing.draft} onChange={editDraft} disabled={busyNow} />
                  </TableCell>
                  <TableCell>
                    <FixedValueInput
                      draft={editing.draft}
                      onChange={editDraft}
                      disabled={busyNow}
                    />
                  </TableCell>
                  <TableCell className="text-end text-sm tabular-nums">
                    {format.number(page.conversions)}
                  </TableCell>
                  <TableCell>
                    <div className="flex justify-end gap-1">
                      <Button
                        size="sm"
                        disabled={busyNow}
                        onClick={guard(() => void save(page.id, editing.draft), gate)}
                      >
                        {t('save')}
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={busyNow}
                        onClick={() => setEditing(null)}
                      >
                        {t('cancel')}
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ) : (
                <TableRow key={page.id} data-slot="thank-you-page">
                  <TableCell className="max-w-[16rem]">
                    <code className="rounded bg-muted px-1 py-0.5 text-[11px] break-all">
                      {urlContainsLabel(page.urlContains)}
                    </code>
                  </TableCell>
                  <TableCell className="text-sm whitespace-nowrap">{tGoals(page.goal)}</TableCell>
                  <TableCell className="text-sm whitespace-nowrap tabular-nums">
                    {page.value === null ? (
                      <span className="text-muted-foreground">—</span>
                    ) : (
                      formatMoney(page.value, page.currency)
                    )}
                  </TableCell>
                  <TableCell className="text-end text-sm tabular-nums">
                    <span className="inline-flex items-center justify-end gap-1.5">
                      {needsAmount(page) && (
                        <>
                          <Badge
                            variant="outline"
                            data-slot="no-amount"
                            className="border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300"
                          >
                            {t('noAmount')}
                          </Badge>
                          <InfoTip label={t('noAmountLabel')} text={t('noAmountTip')} />
                        </>
                      )}
                      {format.number(page.conversions)}
                    </span>
                  </TableCell>
                  <TableCell>
                    {canManage &&
                      (confirming === page.id ? (
                        <div className="flex items-center justify-end gap-1">
                          <span className="text-xs whitespace-nowrap text-muted-foreground">
                            {t('deleteConfirm')}
                          </span>
                          <Button
                            variant="destructive"
                            size="sm"
                            disabled={busyNow}
                            onClick={guard(() => void remove(page), gate)}
                          >
                            {t('delete')}
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={busyNow}
                            onClick={() => setConfirming(null)}
                          >
                            {t('cancel')}
                          </Button>
                        </div>
                      ) : (
                        <div className="flex justify-end gap-1">
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={busyNow}
                            aria-label={t('editLabel', {
                              page: urlContainsLabel(page.urlContains),
                            })}
                            onClick={guard(() => {
                              setConfirming(null);
                              setEditing({ id: page.id, draft: draftOf(page) });
                            }, gate)}
                          >
                            {t('edit')}
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={busyNow}
                            aria-label={t('deleteLabel', {
                              page: urlContainsLabel(page.urlContains),
                            })}
                            onClick={guard(() => {
                              setEditing(null);
                              setConfirming(page.id);
                            }, gate)}
                          >
                            {t('delete')}
                          </Button>
                        </div>
                      ))}
                  </TableCell>
                </TableRow>
              ),
            )
          )}
        </TableBody>
      </Table>

      {canManage &&
        pages !== null &&
        (full ? (
          <p className="text-xs text-muted-foreground">
            {t('limit', { count: THANK_YOU_PAGE_LIMIT })}
          </p>
        ) : (
          <form
            className="flex flex-wrap items-center gap-2"
            data-slot="thank-you-add"
            onSubmit={(e) => {
              e.preventDefault();
              guard(() => void save('new', adding), gate)();
            }}
          >
            <div className="w-full sm:w-56">
              <AddressInput draft={adding} onChange={setAdding} disabled={busyNow} />
            </div>
            <GoalSelect draft={adding} onChange={setAdding} disabled={busyNow} />
            <FixedValueInput draft={adding} onChange={setAdding} disabled={busyNow} />
            <Button type="submit" size="sm" disabled={busyNow}>
              <Plus data-icon="inline-start" aria-hidden />
              {t('add')}
            </Button>
          </form>
        ))}
    </div>
  );
}
