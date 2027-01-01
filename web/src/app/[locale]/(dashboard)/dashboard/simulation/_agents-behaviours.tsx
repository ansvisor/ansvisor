'use client';

import { useId, useState, useTransition } from 'react';
import { Plus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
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
import { addAgentBehaviour, deleteAgentBehaviour } from '@/lib/actions/simulation-agents';
import {
  DECIDES,
  MOST_PRIORITIES,
  PRIORITIES,
  READY_CHOOSE,
  READY_INFORM,
  TRIES,
  type ChosenBehaviours,
  type Decides,
  type OwnBehaviour,
  type Priority,
} from '@/lib/simulation/agents';
import { Choice } from './_choice';

/** What an own one does, in one line. */
export function useOwnLine() {
  const t = useTranslations('simulation.aiAgents.behaviours');
  return ({ priorities, decides, wish }: OwnBehaviour) =>
    [priorities.map((id) => t(`looks.${id}`)).join(', '), t(`decides.${decides}`), wish]
      .filter(Boolean)
      .join(' · ');
}

/** The third step: which agents try, ready-made ones and the brand's own. */
export function BehaviourStep({
  brandId,
  choosing,
  asking,
  booking,
  chosen,
  onChosen,
  own,
  most,
  onOwn,
}: {
  brandId: string;
  /** Some task ends in a company chosen. */
  choosing: boolean;
  /** Some task is a question. */
  asking: boolean;
  /** An appointment: nothing is delivered or sent back. */
  booking: boolean;
  chosen: ChosenBehaviours;
  onChosen: (next: ChosenBehaviours) => void;
  own: OwnBehaviour[];
  most: number;
  onOwn: (next: OwnBehaviour[]) => void;
}) {
  const t = useTranslations('simulation.aiAgents.behaviours');
  const tPeople = useTranslations('simulation.people');
  const tReadOnly = useTranslations('readOnly.actions');
  const { guard } = useUpgradeGate();
  const ownLine = useOwnLine();
  const [creating, setCreating] = useState(false);
  const [asked, setAsked] = useState<OwnBehaviour | null>(null);
  const [failed, setFailed] = useState(false);
  const [removing, start] = useTransition();

  const toggle = (kind: keyof ChosenBehaviours, id: string) => {
    const was = chosen[kind];
    onChosen({ ...chosen, [kind]: was.includes(id) ? was.filter((b) => b !== id) : [...was, id] });
  };
  const split = (count: number) =>
    count > 0 && (
      <p className="rounded-lg bg-muted px-3 py-2" aria-live="polite">
        {t('split', { count, tries: TRIES, each: Math.floor(TRIES / count) })}
      </p>
    );
  const remove = (behaviour: OwnBehaviour) =>
    start(async () => {
      const gone = await deleteAgentBehaviour(brandId, behaviour.id).catch(
        () => ({ ok: false }) as const,
      );
      setAsked(null);
      setFailed(!gone.ok);
      if (!gone.ok) return;
      onOwn(own.filter((b) => b.id !== behaviour.id));
      onChosen({ ...chosen, choose: chosen.choose.filter((id) => id !== behaviour.id) });
    });

  return (
    <div className="space-y-6">
      {asking && (
        <section className="space-y-3">
          <div>
            <h3 className="font-medium">{t('askTitle')}</h3>
            <p className="text-muted-foreground">{t('askHelp')}</p>
          </div>
          {split(chosen.inform.length)}
          <div className="grid gap-2 sm:grid-cols-2">
            {READY_INFORM.map((id) => (
              <Choice
                key={id}
                on={chosen.inform.includes(id)}
                onClick={() => toggle('inform', id)}
                className="flex-col items-start justify-start gap-0.5"
              >
                <span className="font-medium">{t(`ready.${id}`)}</span>
                <span className="text-xs font-normal text-muted-foreground">
                  {t(`ready.${id}Hint`)}
                </span>
              </Choice>
            ))}
          </div>
        </section>
      )}
      {choosing && (
        <section className="space-y-3">
          {asking && <h3 className="font-medium">{t('chooseTitle')}</h3>}
          {split(chosen.choose.length)}
          <div className="grid gap-2 sm:grid-cols-2">
            {READY_CHOOSE.map((id) => {
              const key = booking && (id === 'fastest' || id === 'returns') ? `${id}Book` : id;
              return (
                <Choice
                  key={id}
                  on={chosen.choose.includes(id)}
                  onClick={() => toggle('choose', id)}
                  className="flex-col items-start justify-start gap-0.5"
                >
                  <span className="font-medium">{t(`ready.${key as typeof id}`)}</span>
                  <span className="text-xs font-normal text-muted-foreground">
                    {t(`ready.${key as typeof id}Hint`)}
                  </span>
                </Choice>
              );
            })}
            {own.map((behaviour) => (
              <div key={behaviour.id} className="flex items-stretch gap-1.5">
                <Choice
                  on={chosen.choose.includes(behaviour.id)}
                  onClick={() => toggle('choose', behaviour.id)}
                  className="min-w-0 flex-1 flex-col items-start justify-start gap-0.5"
                >
                  <span className="max-w-full font-medium break-words">
                    <bdi>{behaviour.name}</bdi>{' '}
                    <span className="inline-block rounded-full bg-muted px-2 text-xs font-normal text-muted-foreground">
                      {t('yours')}
                    </span>
                  </span>
                  <span className="max-w-full text-xs font-normal break-words text-muted-foreground">
                    <bdi>{ownLine(behaviour)}</bdi>
                  </span>
                </Choice>
                <Button
                  variant="outline"
                  size="sm"
                  className="self-center"
                  aria-label={tPeople('removeOne', { name: behaviour.name })}
                  disabled={removing}
                  onClick={guard(() => setAsked(behaviour), {
                    action: tReadOnly('startSimulation'),
                  })}
                >
                  {tPeople('remove')}
                </Button>
              </div>
            ))}
          </div>
          {failed && (
            <p role="alert" className="text-destructive">
              {t('notRemoved')}
            </p>
          )}
          {creating ? (
            <BehaviourForm
              brandId={brandId}
              onCancel={() => setCreating(false)}
              onAdded={(behaviour) => {
                setCreating(false);
                onOwn([...own, behaviour]);
                onChosen({ ...chosen, choose: [...chosen.choose, behaviour.id] });
              }}
            />
          ) : own.length < most ? (
            <Button
              variant="outline"
              onClick={guard(() => setCreating(true), { action: tReadOnly('startSimulation') })}
            >
              <Plus aria-hidden />
              {t('create')}
            </Button>
          ) : (
            <p className="text-[13px] text-muted-foreground">{t('full', { most })}</p>
          )}
        </section>
      )}
      <p className="text-[13px] text-muted-foreground">{t('shuffled')}</p>

      <Dialog open={asked !== null} onOpenChange={(open) => !open && setAsked(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{tPeople('removeAsk', { name: asked?.name ?? '' })}</DialogTitle>
            <DialogDescription>{t('removeText')}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAsked(null)}>
              {tPeople('cancel')}
            </Button>
            <Button
              variant="destructive"
              disabled={removing}
              onClick={() => asked && remove(asked)}
            >
              {tPeople('remove')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** A new one of the brand's own. */
function BehaviourForm({
  brandId,
  onCancel,
  onAdded,
}: {
  brandId: string;
  onCancel: () => void;
  onAdded: (behaviour: OwnBehaviour) => void;
}) {
  const t = useTranslations('simulation.aiAgents.behaviours');
  const tPeople = useTranslations('simulation.people');
  const [name, setName] = useState('');
  const [priorities, setPriorities] = useState<Priority[]>([]);
  const [decides, setDecides] = useState<Decides>('compare');
  const [wish, setWish] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, start] = useTransition();
  const nameId = useId();
  const wishId = useId();

  const save = () => {
    if (!name.trim() || !priorities.length) return setProblem(t('incomplete'));
    setProblem(null);
    start(async () => {
      const added = await addAgentBehaviour(brandId, {
        name: name.trim(),
        priorities,
        decides,
        wish: wish.trim(),
      }).catch(() => ({ ok: false }) as const);
      if (added.ok) onAdded(added.behaviour);
      else setProblem(t('notSaved'));
    });
  };

  return (
    <div className="space-y-4 rounded-lg border p-4">
      <h3 className="font-medium">{t('new')}</h3>
      <div className="space-y-1.5">
        <Label htmlFor={nameId}>{t('name')}</Label>
        <Input
          id={nameId}
          value={name}
          maxLength={60}
          placeholder={t('namePlaceholder')}
          onChange={(e) => setName(e.target.value)}
        />
      </div>
      <fieldset className="min-w-0 space-y-2">
        <legend className="font-medium">{t('looksTitle')}</legend>
        <p className="text-[13px] text-muted-foreground">
          {t('looksHelp', { most: MOST_PRIORITIES })}
        </p>
        <div className="flex flex-wrap gap-2">
          {PRIORITIES.map((id) => {
            const at = priorities.indexOf(id);
            return (
              <Choice
                key={id}
                on={at >= 0}
                disabled={at < 0 && priorities.length >= MOST_PRIORITIES}
                onClick={() =>
                  setPriorities((was) => (at >= 0 ? was.filter((p) => p !== id) : [...was, id]))
                }
                className="py-1.5"
              >
                {at >= 0 && <span className="tabular-nums">{at + 1}.</span>}
                {t(`looks.${id}`)}
              </Choice>
            );
          })}
        </div>
      </fieldset>
      <fieldset className="min-w-0">
        <legend className="mb-2 font-medium">{t('decidesTitle')}</legend>
        <div className="grid gap-2 sm:grid-cols-3">
          {DECIDES.map((id) => (
            <Choice
              key={id}
              on={decides === id}
              onClick={() => setDecides(id)}
              className="flex-col items-start justify-start gap-0.5"
            >
              <span className="font-medium">{t(`decides.${id}`)}</span>
              <span className="text-xs font-normal text-muted-foreground">
                {t(`decides.${id}Hint`)}
              </span>
            </Choice>
          ))}
        </div>
      </fieldset>
      <div className="space-y-1.5">
        <Label htmlFor={wishId}>{t('wish')}</Label>
        <Input
          id={wishId}
          value={wish}
          maxLength={200}
          placeholder={t('wishPlaceholder')}
          onChange={(e) => setWish(e.target.value)}
        />
      </div>
      {problem && (
        <p role="alert" className="text-destructive">
          {problem}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="min-w-0 flex-[1_1_12rem] text-[13px] text-muted-foreground">{t('kept')}</p>
        <div className="flex gap-2">
          <Button variant="outline" disabled={saving} onClick={onCancel}>
            {tPeople('cancel')}
          </Button>
          <Button disabled={saving} onClick={save}>
            {saving ? tPeople('saving') : tPeople('save')}
          </Button>
        </div>
      </div>
    </div>
  );
}
