'use client';

import { useState, useTransition } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { InfoTip } from '@/components/settings/info-tip';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { PageLoading } from '@/components/ui/page-loading';
import { useKeptRead } from '@/hooks/use-kept-read';
import {
  forgetSimulationCustomers,
  getSimulationCustomers,
  saveSimulationCustomers,
  type CustomersFailure,
} from '@/lib/actions/simulation';
import {
  newCustomer,
  sharesOf,
  withShare,
  type Customer,
  type CustomerGroup,
} from '@/lib/simulation/customers';
import { isStopped } from '@/lib/simulation/access';
import { Choice } from './_choice';
import { CustomerForm } from './_customer-form';

/** What is asked before it is done: a customer's place, or the whole group. */
type Asked = { kind: 'remove'; at: number; name: string } | { kind: 'again' };

/** One group's customers: a list, and the form of the one being changed. */
function Group({
  brandId,
  group,
  limit,
  create,
  onSaved,
  onForgotten,
}: {
  brandId: string;
  group: CustomerGroup;
  limit: number;
  /** Opens on a new one. */
  create: boolean;
  onSaved: (group: CustomerGroup) => void;
  onForgotten: () => void;
}) {
  const t = useTranslations('simulation.people');
  const tPage = useTranslations('simulation');
  const tFailure = useTranslations('apiFailure');
  const tReadOnly = useTranslations('readOnly.actions');
  const format = useFormatter();
  const { guard } = useUpgradeGate();
  /** The place of the one being changed; the list's length for a new one. */
  const [editing, setEditing] = useState<number | null>(
    create && group.personas.length < limit ? group.personas.length : null,
  );
  const [asked, setAsked] = useState<Asked | null>(null);
  const [failure, setFailure] = useState<CustomersFailure | null>(null);
  const [saving, start] = useTransition();
  // What is being changed stays on the list it was opened from: read anew behind it, the
  // save is refused by its version instead of undoing someone else's change.
  const [basis, setBasis] = useState(group);
  if (editing === null && asked === null && !saving && basis !== group) setBasis(group);
  const { personas, needs } = basis;
  const shares = sharesOf(personas);

  const work = (job: () => Promise<{ ok: true } | { ok: false; failure: CustomersFailure }>) =>
    guard(
      () => {
        setFailure(null);
        start(async () => {
          const result = await job().catch(() => ({ ok: false, failure: 'failed' }) as const);
          if (!result.ok) setFailure(result.failure);
        });
      },
      { action: tReadOnly('changeCustomers') },
    )();

  const save = (next: Customer[]) =>
    work(async () => {
      const result = await saveSimulationCustomers(brandId, group.id, {
        personas: next,
        version: basis.version,
      });
      if (result.ok) {
        onSaved(result.group);
        setEditing(null);
      }
      return result;
    });
  const confirm = () => {
    if (!asked) return;
    setAsked(null);
    if (asked.kind === 'remove') {
      save(personas.filter((_, i) => i !== asked.at));
      return;
    }
    work(async () => {
      const result = await forgetSimulationCustomers(brandId, group.id);
      if (result.ok) onForgotten();
      return result;
    });
  };

  const form = (at: number) => {
    const all = at < personas.length ? personas : [...personas, newCustomer(needs)];
    return (
      <CustomerForm
        customer={all[at]}
        needs={needs}
        currencies={group.currencies}
        share={all.length < 2 ? null : sharesOf(all)[at]}
        saving={saving}
        onCancel={() => {
          setEditing(null);
          setFailure(null);
        }}
        onSave={(customer, percent) => {
          const next = all.map((p, i) => (i === at ? customer : p));
          save(percent === null ? next : withShare(next, at, percent));
        }}
      />
    );
  };

  return (
    <div className="space-y-4 rounded-xl bg-card p-5 text-sm text-card-foreground ring-1 ring-foreground/10">
      <div className="space-y-1">
        <h2 className="flex flex-wrap items-center gap-2 text-base font-medium">
          {group.topic ? t('titleTopic', { topic: group.topic.name }) : t('title')}
          {group.edited && <Badge variant="secondary">{t('edited')}</Badge>}
        </h2>
        <p className="text-muted-foreground">{t('note')}</p>
      </div>
      <ul className="divide-y">
        {personas.map((p, i) => (
          <li key={p.id ?? i} className="py-3 first:pt-0">
            {editing === i ? (
              form(i)
            ) : (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <div className="min-w-0 flex-[1_1_14rem]">
                  <p className="font-medium break-words">{p.name}</p>
                  <p className="break-words text-muted-foreground">{p.description}</p>
                </div>
                <span className="font-medium tabular-nums">
                  {format.number(shares[i] / 100, { style: 'percent', maximumFractionDigits: 0 })}
                </span>
                <span className="flex gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={saving || editing !== null}
                    aria-label={t('editOne', { name: p.name })}
                    onClick={() => setEditing(i)}
                  >
                    {t('edit')}
                  </Button>
                  {personas.length > 1 && (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={saving || editing !== null}
                      aria-label={t('removeOne', { name: p.name })}
                      onClick={() => setAsked({ kind: 'remove', at: i, name: p.name })}
                    >
                      {t('remove')}
                    </Button>
                  )}
                </span>
              </div>
            )}
          </li>
        ))}
      </ul>
      {editing === personas.length && form(personas.length)}
      {failure && (
        <p role="alert" className="text-destructive">
          {failure === 'changed' || failure === 'invalid' || failure === 'not_found'
            ? t(`failed.${failure}`)
            : isStopped(failure)
              ? tPage(`startFailed.${failure}`)
              : tFailure(failure)}
        </p>
      )}
      {editing === null && (
        <div className="flex flex-wrap gap-2">
          {personas.length < limit && (
            <Button disabled={saving} onClick={() => setEditing(personas.length)}>
              {t('add')}
            </Button>
          )}
          <Button variant="outline" disabled={saving} onClick={() => setAsked({ kind: 'again' })}>
            {t('again')}
          </Button>
        </div>
      )}

      <Dialog open={asked !== null} onOpenChange={(open) => !open && setAsked(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {asked?.kind === 'remove' ? t('removeAsk', { name: asked.name }) : t('againAsk')}
            </DialogTitle>
            <DialogDescription>
              {t(asked?.kind === 'remove' ? 'removeText' : 'againText')}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAsked(null)}>
              {t('cancel')}
            </Button>
            <Button variant="destructive" onClick={confirm}>
              {t('remove')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/**
 * The invented customers and their changes: the brand's own, and those of
 * each topic that has its own. What is changed counts from the next
 * simulation; `onChange` lets the set-up show it.
 */
export function CustomersView({
  brandId,
  create = false,
  onChange,
}: {
  brandId: string;
  /** Opens on a new persona. */
  create?: boolean;
  onChange: () => void;
}) {
  const t = useTranslations('simulation');
  const {
    value: read,
    failed,
    retry,
    update,
  } = useKeptRead('simulation-customers', getSimulationCustomers, [brandId]);
  const [openId, setOpenId] = useState<string | null>(null);

  if (!read && !failed) return <PageLoading />;
  if (!read) {
    return (
      <div
        role="alert"
        className="space-y-3 rounded-xl bg-card p-5 text-sm ring-1 ring-foreground/10"
      >
        <p>{t('people.loadFailed')}</p>
        <Button variant="outline" onClick={retry}>
          {t('retry')}
        </Button>
      </div>
    );
  }
  const { groups, limit } = read;
  const group = groups.find((g) => g.id === openId) ?? groups[0];
  if (!group) return <p className="text-sm text-muted-foreground">{t('personas.first')}</p>;

  return (
    <div className="space-y-4">
      {groups.length > 1 && (
        <div className="flex flex-wrap items-center gap-2">
          {groups.map((g) => (
            <Choice key={g.id} on={g.id === group.id} onClick={() => setOpenId(g.id)}>
              {g.topic?.name ?? t('people.general')}
            </Choice>
          ))}
          <InfoTip label={t('people.topicsLabel')} text={t('people.topicsHelp')} />
        </div>
      )}
      <Group
        key={group.id}
        brandId={brandId}
        group={group}
        limit={limit}
        create={create && openId === null}
        onSaved={(saved) => {
          update((was) => ({
            ...was,
            groups: was.groups.map((g) => (g.id === saved.id ? saved : g)),
          }));
          onChange();
        }}
        onForgotten={() => {
          update((was) => ({ ...was, groups: was.groups.filter((g) => g.id !== group.id) }));
          onChange();
        }}
      />
    </div>
  );
}
