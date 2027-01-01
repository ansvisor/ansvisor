'use client';

import { useId, useState, useTransition } from 'react';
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
import { Textarea } from '@/components/ui/textarea';
import {
  requestSimulationQuestions,
  type PurchaseRequestResult,
} from '@/lib/actions/purchase-requests';
import { MAX_NOTE, REQUEST_PERIODS, amountOf, type RequestPeriod } from '@/lib/purchase-requests';
import { Choice } from './_choice';

/** For someone who needs more questions than the plan holds. */
export function AskForMore({ brandId }: { brandId: string }) {
  const t = useTranslations('simulation.more');
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-card px-5 py-4 text-sm ring-1 ring-foreground/10">
      <p className="min-w-0 flex-[1_1_12rem]">{t('ask')}</p>
      <AskForMoreButton brandId={brandId} />
    </div>
  );
}

/** Asks how many are needed; the team writes back. */
export function AskForMoreButton({
  brandId,
  words,
}: {
  brandId: string;
  /** Said instead of "more prompts", where there are none yet. */
  words?: { title: string; text: string };
}) {
  const t = useTranslations('simulation.more');
  const tFailure = useTranslations('apiFailure');
  const tReadOnly = useTranslations('readOnly.actions');
  const { guard } = useUpgradeGate();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [period, setPeriod] = useState<RequestPeriod>('month');
  const [note, setNote] = useState('');
  const [result, setResult] = useState<PurchaseRequestResult | null>(null);
  const [wrong, setWrong] = useState(false);
  const [sending, start] = useTransition();
  const amountId = useId();
  const noteId = useId();

  const show = guard(
    () => {
      setResult(null);
      setWrong(false);
      setOpen(true);
    },
    { action: tReadOnly('askForMore') },
  );
  const send = () => {
    const amount = amountOf(text);
    setWrong(amount === null);
    if (amount === null) return;
    start(async () => {
      setResult(
        await requestSimulationQuestions(brandId, { amount, period, note }).catch(
          () => ({ ok: false, failure: 'failed' }) as const,
        ),
      );
    });
  };

  return (
    <>
      <Button variant={words ? 'default' : 'outline'} onClick={() => show()}>
        {t('contact')}
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          {result?.ok ? (
            <>
              <DialogHeader>
                <DialogTitle>{t('sentTitle')}</DialogTitle>
                <DialogDescription className="break-words">
                  {t('sent', { email: result.email })}
                </DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <Button onClick={() => setOpen(false)}>{t('close')}</Button>
              </DialogFooter>
            </>
          ) : (
            <form
              className="grid gap-4"
              noValidate
              onSubmit={(event) => {
                event.preventDefault();
                send();
              }}
            >
              <DialogHeader>
                <DialogTitle>{words?.title ?? t('title')}</DialogTitle>
                <DialogDescription>{words?.text ?? t('text')}</DialogDescription>
              </DialogHeader>
              <div className="space-y-2">
                <Label htmlFor={amountId}>{t('amount')}</Label>
                <div className="flex flex-wrap items-center gap-2">
                  <Input
                    id={amountId}
                    type="number"
                    inputMode="numeric"
                    min={1}
                    value={text}
                    aria-invalid={wrong}
                    onChange={(event) => setText(event.target.value)}
                    className="h-9 w-32"
                  />
                  {REQUEST_PERIODS.map((id) => (
                    <Choice key={id} on={period === id} onClick={() => setPeriod(id)}>
                      {t(`period.${id}`)}
                    </Choice>
                  ))}
                </div>
                {wrong && (
                  <p role="alert" className="text-destructive">
                    {t('wrongAmount')}
                  </p>
                )}
              </div>
              <div className="space-y-2">
                <Label htmlFor={noteId}>{t('note')}</Label>
                <Textarea
                  id={noteId}
                  maxLength={MAX_NOTE}
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                />
              </div>
              {result && (
                <p role="alert" className="text-destructive">
                  {result.failure === 'too_many' ? t('tooMany') : tFailure(result.failure)}
                </p>
              )}
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                  {t('cancel')}
                </Button>
                <Button type="submit" disabled={sending}>
                  {t(sending ? 'sending' : 'send')}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
