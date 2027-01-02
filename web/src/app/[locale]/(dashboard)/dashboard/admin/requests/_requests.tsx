'use client';

import { useId, useState, useTransition } from 'react';
import { X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { useSimulationOn } from '@/components/providers/menu-access-provider';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { GOLD_BUTTON } from '@/components/ui/selected';
import { SEGMENT_OFF, SEGMENT_ON } from '@/components/ui/segmented';
import { Link, useRouter } from '@/i18n/navigation';
import {
  giveSimulationAccess,
  setPurchaseRequestDone,
  setRequestRecipient,
  type RecipientResult,
} from '@/lib/actions/staff-purchase-requests';
import { formatDateTime, formatNumber } from '@/lib/format';
import { RECIPIENT_DOMAINS } from '@/lib/purchase-requests';
import type { StaffRequest } from '@/lib/staff-purchase-requests';
import { cn } from '@/lib/utils';
import { usePlanName } from '../accounts/_account-status';
import { StaffHeader } from '../accounts/_staff-header';

const LINK = 'font-medium text-foreground underline-offset-4 hover:underline';

function RequestRow({ request }: { request: StaffRequest }) {
  const t = useTranslations('staffRequests');
  const tRoles = useTranslations('chatAccess.roleNames');
  const planName = usePlanName();
  const router = useRouter();
  const [failed, setFailed] = useState(false);
  const [saving, start] = useTransition();
  const done = request.doneAt !== null;
  const simulationOn = useSimulationOn();

  const change = () =>
    start(async () => {
      const result = await setPurchaseRequestDone(request.id, !done).catch(() => ({ ok: false }));
      setFailed(!result.ok);
      if (result.ok) router.refresh();
    });
  const give = () =>
    start(async () => {
      const result = await giveSimulationAccess(request.id).catch(() => ({ ok: false }) as const);
      setFailed(!result.ok);
      if (!result.ok) return;
      if (result.mailed) toast.success(t('gave', { email: request.email }));
      else toast.warning(t('gaveNoMail', { email: request.email }), { duration: 15_000 });
      router.refresh();
    });

  const { person, plan } = request;
  const role = person?.role === 'admin' || person?.role === 'manager' ? tRoles(person.role) : null;

  return (
    <li className="flex flex-wrap items-start justify-between gap-3 px-4 py-4">
      <div className="min-w-0 flex-[1_1_16rem] space-y-1 break-words">
        <p className="text-base font-medium">
          {request.kind === 'simulation_questions'
            ? t(`wants.${request.kind}.${request.period}`, { amount: formatNumber(request.amount) })
            : t(`wants.${request.kind}`)}
        </p>
        <p>
          <Link href={`/dashboard/admin/accounts/${request.account.id}`} className={LINK}>
            <bdi>{request.account.name || request.account.id}</bdi>
          </Link>
          {request.brand && (
            <>
              {' · '}
              {t('brand')} <bdi>{request.brand}</bdi>
            </>
          )}
        </p>
        <p>
          {person?.name && (
            <>
              <bdi>{person.name}</bdi>
              {role && `, ${role}`}
              {' · '}
            </>
          )}
          <a href={`mailto:${request.email}`} className={LINK}>
            <bdi>{request.email}</bdi>
          </a>
        </p>
        {request.note && (
          <p className="whitespace-pre-wrap text-muted-foreground">{request.note}</p>
        )}
        <p className="text-[13px] text-muted-foreground">
          {formatDateTime(request.createdAt)}
          {plan &&
            ` · ${t(plan.trial ? 'onTrial' : 'plan', { plan: planName(plan.id, plan.contract) })}`}
          {!request.emailed && ` · ${t('notEmailed')}`}
          {done && ` · ${t('doneBy', { email: request.doneBy ?? '' })}`}
        </p>
        {request.kind === 'simulation_access' && !done && !simulationOn && (
          <p className="text-[13px] text-muted-foreground">{t('giveLater')}</p>
        )}
        {failed && (
          <p role="alert" className="text-destructive">
            {t('failed')}
          </p>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        {request.kind === 'simulation_access' && !done && simulationOn && (
          <Button
            variant="outline"
            size="sm"
            className={GOLD_BUTTON}
            disabled={saving}
            onClick={give}
            data-action="staff-request.give"
          >
            {t('giveAccess')}
          </Button>
        )}
        <Button variant="outline" size="sm" disabled={saving} onClick={change}>
          {t(done ? 'reopen' : 'markDone')}
        </Button>
      </div>
    </li>
  );
}

function RecipientsCard({ recipients }: { recipients: string[] }) {
  const t = useTranslations('staffRequests.recipients');
  const router = useRouter();
  const [text, setText] = useState('');
  const [refusal, setRefusal] = useState<Exclude<RecipientResult, { ok: true }>['reason'] | null>(
    null,
  );
  const [saving, start] = useTransition();
  const inputId = useId();

  const save = (address: string, on: boolean) =>
    start(async () => {
      const result = await setRequestRecipient(address, on).catch(
        () => ({ ok: false, reason: 'failed' }) as const,
      );
      setRefusal(result.ok ? null : result.reason);
      if (!result.ok) return;
      if (on) setText('');
      router.refresh();
    });

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{t('title')}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        <p className="text-muted-foreground">{t('text')}</p>
        <ul className="flex flex-wrap gap-2">
          {recipients.map((email) => (
            <li
              key={email}
              className="inline-flex max-w-full items-center gap-1 rounded-full bg-muted py-1 ps-3 pe-1"
            >
              <span className="min-w-0 break-all">{email}</span>
              {recipients.length > 1 && (
                <Button
                  variant="ghost"
                  size="icon-xs"
                  className="rounded-full"
                  disabled={saving}
                  aria-label={t('remove', { email })}
                  onClick={() => save(email, false)}
                >
                  <X aria-hidden />
                </Button>
              )}
            </li>
          ))}
        </ul>
        <form
          noValidate
          className="space-y-2"
          onSubmit={(event) => {
            event.preventDefault();
            save(text, true);
          }}
        >
          <Label htmlFor={inputId}>{t('label')}</Label>
          <div className="flex gap-2">
            <Input
              id={inputId}
              type="email"
              value={text}
              aria-invalid={refusal === 'address'}
              onChange={(event) => setText(event.target.value)}
              className="max-w-sm min-w-0"
            />
            <Button type="submit" disabled={saving || !text.trim()}>
              {t('add')}
            </Button>
          </div>
          {refusal ? (
            <p role="alert" className="text-destructive">
              {t(`refused.${refusal}`)}
            </p>
          ) : (
            <p className="text-[13px] text-muted-foreground">
              {t('hint', { first: `@${RECIPIENT_DOMAINS[0]}`, second: `@${RECIPIENT_DOMAINS[1]}` })}
            </p>
          )}
        </form>
      </CardContent>
    </Card>
  );
}

/** Staff's Requests page: who wants to buy more or to try an area, and whom the e-mail goes to. */
export function RequestsView({
  done,
  requests,
  recipients,
  waiting = null,
}: {
  done: boolean;
  requests: StaffRequest[];
  recipients: string[];
  /** Those still to be dealt with, for the tab. */
  waiting?: number | null;
}) {
  const t = useTranslations('staffRequests');
  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-5 p-6">
      <StaffHeader view="requests" openRequests={waiting} />
      <p className="text-sm text-muted-foreground">{t('description')}</p>
      <nav aria-label={t('views.label')} className="inline-flex w-fit gap-1 rounded-lg p-0.5">
        {[false, true].map((view) => (
          <Link
            key={String(view)}
            href={`/dashboard/admin/requests${view ? '?view=done' : ''}`}
            aria-current={view === done ? 'page' : undefined}
            className={cn(
              'rounded-md px-3 py-1 text-sm transition-colors',
              view === done ? SEGMENT_ON : SEGMENT_OFF,
            )}
          >
            {t(view ? 'views.done' : 'views.open')}
          </Link>
        ))}
      </nav>
      {requests.length ? (
        <ul className="divide-y rounded-xl bg-card text-sm ring-1 ring-foreground/10">
          {requests.map((request) => (
            <RequestRow key={request.id} request={request} />
          ))}
        </ul>
      ) : (
        <p className="rounded-xl bg-card p-4 text-sm text-muted-foreground ring-1 ring-foreground/10">
          {t(done ? 'noneDone' : 'noneOpen')}
        </p>
      )}
      <RecipientsCard recipients={recipients} />
    </div>
  );
}
