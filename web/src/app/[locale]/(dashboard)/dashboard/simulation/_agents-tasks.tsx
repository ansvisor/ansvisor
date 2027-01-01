'use client';

import { useId, type ReactNode } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { regionLabel } from '@/lib/region';
import {
  GOALS,
  MAX_TASK,
  type AgentSetup,
  type Goal,
  type TaskKind,
} from '@/lib/simulation/agents';
import { Choice } from './_choice';

/** `answer`: a task written by hand that only asks for an answer. */
export type Aim = Goal | 'answer';

/** As typed: read when it starts. */
export interface Conditions {
  budget: string;
  days: string;
  place: string;
  country: string;
}

export interface ShownTask {
  /** The prompt's id; none for the one written by hand. */
  id: string | null;
  kind: TaskKind;
  text: string;
  /** The prompt it was made of. */
  from?: string;
}

function Field({ label, children }: { label: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children(id)}
    </div>
  );
}

/** The second step: the tasks' words, how far the agents go, and the conditions. */
export function AgentTaskStep({
  tasks,
  waiting,
  kept,
  onText,
  aim,
  onAim,
  conditions,
  onConditions,
  countries,
}: {
  tasks: ShownTask[];
  /** The prompts are being worded as tasks. */
  waiting: boolean;
  /** Some stayed in the prompts' own words. */
  kept: boolean;
  onText: (id: string, text: string) => void;
  aim: Aim;
  onAim: (aim: Aim) => void;
  conditions: Conditions;
  onConditions: (next: Conditions) => void;
  countries: AgentSetup['countries'];
}) {
  const t = useTranslations('simulation.aiAgents.tasks');
  const tFilters = useTranslations('simulation.filters');
  const locale = useLocale();
  const set = (key: keyof Conditions) => (value: string) =>
    onConditions({ ...conditions, [key]: value });

  if (waiting) {
    return (
      <div className="space-y-3">
        <p role="status">{t('writing')}</p>
        {tasks.map(({ id }) => (
          <Skeleton key={id} className="h-16 w-full rounded-lg" />
        ))}
      </div>
    );
  }
  const byHand = tasks.some((task) => task.id === null);
  const choosing = tasks.some((task) => task.kind === 'choose');
  const asking = tasks.some((task) => task.kind === 'inform');
  const aims: Aim[] = byHand ? [...GOALS, 'answer'] : [...GOALS];
  const { currency = null } = countries.find((c) => c.code === conditions.country) ?? {};
  const names = countries.map(({ code }) => ({ value: code, label: regionLabel(code, locale) }));

  return (
    <>
      {kept && <p className="rounded-lg bg-muted px-3 py-2">{t('notWorded')}</p>}
      <ul className="space-y-4">
        {tasks.map(({ id, kind, text, from }) => (
          <li key={id} className="space-y-1.5">
            {id === null ? (
              <p className="rounded-lg bg-muted px-3 py-2 break-words">
                <bdi>{text}</bdi>
              </p>
            ) : (
              <>
                <p className="text-[13px] break-words text-muted-foreground">
                  <bdi>{from}</bdi>
                  {kind === 'inform' && (
                    <span className="ms-2 inline-block rounded-full bg-muted px-2 py-0.5 text-xs">
                      {t('question')}
                    </span>
                  )}
                </p>
                <Textarea
                  value={text}
                  maxLength={MAX_TASK}
                  aria-label={t('taskOf', { prompt: from ?? '' })}
                  onChange={(e) => onText(id, e.target.value)}
                />
              </>
            )}
          </li>
        ))}
      </ul>
      {asking && !byHand && (
        <div className="rounded-lg bg-muted px-3 py-2">
          <p className="font-medium">{t('informTitle')}</p>
          <p className="text-[13px] text-muted-foreground">{t('informHelp')}</p>
        </div>
      )}
      {(choosing || byHand) && (
        <fieldset className="min-w-0 space-y-2">
          <legend className="mb-2 font-medium">{t(asking && !byHand ? 'aimOthers' : 'aim')}</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {aims.map((id) => (
              <Choice
                key={id}
                on={aim === id}
                onClick={() => onAim(id)}
                className="flex-col items-start justify-start gap-0.5"
              >
                <span className="font-medium">{t(`aims.${id}`)}</span>
                <span className="text-xs font-normal text-muted-foreground">
                  {t(`aims.${id}Hint`)}
                </span>
              </Choice>
            ))}
          </div>
        </fieldset>
      )}
      {choosing && (
        <fieldset className="min-w-0 space-y-3">
          <legend className="font-medium">{t('conditions')}</legend>
          <p className="text-[13px] text-muted-foreground">{t('conditionsHelp')}</p>
          <div className="grid gap-3 sm:grid-cols-2">
            {currency && (
              <Field label={t('budget', { currency })}>
                {(id) => (
                  <Input
                    id={id}
                    type="number"
                    min={0}
                    step="any"
                    value={conditions.budget}
                    onChange={(e) => set('budget')(e.target.value)}
                  />
                )}
              </Field>
            )}
            <Field label={t('days')}>
              {(id) => (
                <Input
                  id={id}
                  type="number"
                  min={1}
                  max={365}
                  value={conditions.days}
                  onChange={(e) => set('days')(e.target.value)}
                />
              )}
            </Field>
            <Field label={t('place')}>
              {(id) => (
                <Input
                  id={id}
                  value={conditions.place}
                  maxLength={80}
                  placeholder={t('placePlaceholder')}
                  onChange={(e) => set('place')(e.target.value)}
                />
              )}
            </Field>
          </div>
        </fieldset>
      )}
      {names.length > 1 && (
        <Field label={tFilters('country')}>
          {(id) => (
            <Select
              items={names}
              value={conditions.country}
              onValueChange={(next) => next && set('country')(next)}
            >
              <SelectTrigger id={id} className="w-full pe-3 sm:w-64">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {names.map(({ value, label }) => (
                  <SelectItem key={value} value={value}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </Field>
      )}
    </>
  );
}
