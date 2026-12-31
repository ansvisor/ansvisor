'use client';

import { useId, useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  CONVINCED,
  MATTERS,
  MATTERS_VALUE,
  READS,
  SPENDS,
  TRUSTS,
  isComplete,
  mattersOf,
  type Customer,
  type CustomerNeed,
} from '@/lib/simulation/customers';
import { Choice } from './_choice';

/** A question and its few answers, one of them picked. */
function Pick<T extends string>({
  label,
  options,
  value,
  onPick,
}: {
  label: string;
  options: readonly { value: T; label: string }[];
  value: T;
  onPick: (value: T) => void;
}) {
  const id = useId();
  return (
    <div
      role="group"
      aria-labelledby={id}
      className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5"
    >
      <span id={id} className="min-w-0 flex-[1_1_11rem] break-words">
        {label}
      </span>
      <span className="flex flex-wrap gap-1.5">
        {options.map((o) => (
          <Choice
            key={o.value}
            on={o.value === value}
            onClick={() => onPick(o.value)}
            className="px-2.5 py-1 text-[13px]"
          >
            {o.label}
          </Choice>
        ))}
      </span>
    </div>
  );
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2.5">
      <h3 className="font-medium">{title}</h3>
      {children}
    </section>
  );
}

const NOTHING = '';
const numberOf = (text: string) => {
  const n = Number(text);
  return text.trim() && Number.isFinite(n) && n > 0 ? n : null;
};

const amountsOf = (texts: Record<string, string>) =>
  Object.fromEntries(
    Object.entries(texts).flatMap(([currency, text]) => {
      const amount = numberOf(text);
      return amount ? [[currency, amount]] : [];
    }),
  );

/**
 * One invented customer, changed in plain words. Everything is picked from a
 * few answers but the name, what they look for, how many they are and the
 * most they pay.
 */
export function CustomerForm({
  customer,
  needs,
  currencies,
  share,
  saving,
  onSave,
  onCancel,
}: {
  customer: Customer;
  needs: CustomerNeed[];
  currencies: string[];
  /** Its percent of all; null when it is the only one. */
  share: number | null;
  saving: boolean;
  onSave: (customer: Customer, percent: number | null) => void;
  onCancel: () => void;
}) {
  const t = useTranslations('simulation.people');
  const [draft, setDraft] = useState(customer);
  const [percent, setPercent] = useState(share === null ? '' : String(Math.round(share)));
  const [budgets, setBudgets] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      currencies
        .filter((c, i) => i === 0 || customer.budgets[c])
        .map((c) => [c, customer.budgets[c] ? String(customer.budgets[c]) : '']),
    ),
  );
  const set = (over: Partial<Customer>) => setDraft((was) => ({ ...was, ...over }));
  const price = needs.find((n) => n.kind === 'price');
  const matters = MATTERS.map((value) => ({ value, label: t(`matters.${value}`) }));
  const ready = isComplete(draft) && (share === null || numberOf(percent) !== null);

  return (
    <form
      className="space-y-5 rounded-lg border p-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!ready || saving) return;
        // One left as it was keeps its exact share, not the rounded one shown.
        const same = share !== null && percent === String(Math.round(share)) && customer.id;
        onSave(
          { ...draft, name: draft.name.trim(), budgets: amountsOf(budgets) },
          share === null || same ? null : numberOf(percent),
        );
      }}
    >
      <div className="space-y-3">
        <label className="block space-y-1">
          <span>{t('name')}</span>
          <Input
            value={draft.name}
            maxLength={60}
            placeholder={t('namePlaceholder')}
            onChange={(e) => set({ name: e.target.value })}
          />
        </label>
        <label className="block space-y-1">
          <span>{t('description')}</span>
          <Textarea
            value={draft.description}
            maxLength={200}
            onChange={(e) => set({ description: e.target.value })}
          />
        </label>
        {share !== null && (
          <label className="block space-y-1">
            <span>{t('share')}</span>
            <Input
              type="number"
              min={1}
              max={99}
              value={percent}
              onChange={(e) => setPercent(e.target.value)}
              className="block w-24"
            />
          </label>
        )}
      </div>

      <Part title={t('needs')}>
        {needs.map((need) => (
          <Pick
            key={need.id}
            label={need.label}
            options={matters}
            value={mattersOf(draft.priorities[need.id])}
            onPick={(word) =>
              set({ priorities: { ...draft.priorities, [need.id]: MATTERS_VALUE[word] } })
            }
          />
        ))}
      </Part>

      <Part title={t('must')}>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label={t('must')}>
          {[{ id: NOTHING, label: t('mustNone') }, ...needs].map((need) => (
            <Choice
              key={need.id}
              on={(draft.mustHave ?? NOTHING) === need.id}
              onClick={() => set({ mustHave: need.id || null })}
              className="px-2.5 py-1 text-[13px]"
            >
              {need.label}
            </Choice>
          ))}
        </div>
      </Part>

      <Part title={t('decide')}>
        <Pick
          label={t('reads.label')}
          options={READS.map((value) => ({ value, label: t(`reads.${value}`) }))}
          value={draft.reads}
          onPick={(reads) => set({ reads })}
        />
        <Pick
          label={t('trusts.label')}
          options={TRUSTS.map((value) => ({ value, label: t(`trusts.${value}`) }))}
          value={draft.trusts}
          onPick={(trusts) => set({ trusts })}
        />
        <Pick
          label={t('convinced.label')}
          options={CONVINCED.map((value) => ({ value, label: t(`convinced.${value}`) }))}
          value={draft.convinced}
          onPick={(convinced) => set({ convinced })}
        />
        {price && (
          <Pick
            label={t('spends.label')}
            options={[
              ...SPENDS.map((value) => ({ value, label: t(`spends.${value}`) })),
              { value: 'any' as const, label: t('spends.any') },
            ]}
            value={draft.spends ?? 'any'}
            onPick={(value) => set({ spends: value === 'any' ? null : value })}
          />
        )}
        {price && currencies.length > 0 && (
          <div className="space-y-2">
            {currencies
              .filter((currency) => currency in budgets)
              .map((currency) => (
                <label
                  key={currency}
                  className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5"
                >
                  <span className="min-w-0 flex-[1_1_11rem]">
                    {t(`budget.${price.period ?? 'once'}`, { currency })}
                  </span>
                  <Input
                    type="number"
                    min={0}
                    step="any"
                    value={budgets[currency]}
                    onChange={(e) => {
                      const text = e.target.value;
                      setBudgets((was) => ({ ...was, [currency]: text }));
                    }}
                    className="block w-32"
                  />
                </label>
              ))}
            <p className="text-[13px] text-muted-foreground">
              {t('budget.hint')} {currencies.length > 1 && t('budget.each')}
            </p>
            {currencies.some((currency) => !(currency in budgets)) && (
              <div className="flex flex-wrap gap-1.5">
                {currencies
                  .filter((currency) => !(currency in budgets))
                  .map((currency) => (
                    <Button
                      key={currency}
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setBudgets((was) => ({ ...was, [currency]: '' }))}
                    >
                      {t('budget.add', { currency })}
                    </Button>
                  ))}
              </div>
            )}
          </div>
        )}
      </Part>

      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" disabled={!ready || saving}>
          {t(saving ? 'saving' : 'save')}
        </Button>
        <Button type="button" variant="outline" disabled={saving} onClick={onCancel}>
          {t('cancel')}
        </Button>
        {!isComplete(draft) && (
          <p className="text-[13px] text-muted-foreground">{t('incomplete')}</p>
        )}
      </div>
    </form>
  );
}
