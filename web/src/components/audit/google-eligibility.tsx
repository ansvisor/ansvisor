'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { ChevronDown, Copy, Info, Loader2, Minus } from 'lucide-react';
import { CardImage } from '@/components/card-image';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import type { GoogleCheck, GoogleEligibility } from '@/lib/actions/audits';
import { formatMonthDay } from '@/lib/format';
import { cn } from '@/lib/utils';
import { STATUS_COLOR, STATUS_ICON } from './status-icon';

/**
 * Google AI Overviews & AI Mode eligibility (server lib/audit/google-
 * eligibility.js): the page's checks of Google's own basics, as their own
 * section of the report, never part of its score. Each check opens to what
 * it found, what it checks and its fix, worded from the messages
 * (auditGoogle) in the reader's language; code to paste stays as written.
 * "Mark fixed" reads the page again now (the API, with the free reader) and
 * shows what the check says then.
 */

/** Mark fixed's read: the group found now, an error, or null when it didn't run (no plan). */
export type GoogleRecheck = () => Promise<
  { googleEligibility: GoogleEligibility } | { error: string; code?: string } | null
>;

/** A finding that says the request as Googlebot couldn't be told apart from a real block. */
const CANT_VERIFY = /^cant_verify_/;

function CodeBlock({ code }: { code: string }) {
  const t = useTranslations('auditGoogle');
  const tAudit = useTranslations('audit');
  const copy = () => {
    navigator.clipboard.writeText(code).then(
      () => toast.success(tAudit('copied')),
      () => toast.error(tAudit('copyFailed')),
    );
  };
  return (
    <div className="relative rounded-md border bg-muted/50 p-3">
      <Button
        variant="ghost"
        size="icon"
        className="absolute end-1 top-1 h-7 w-7"
        onClick={copy}
        aria-label={t('copyCode')}
      >
        <Copy className="h-3.5 w-3.5" />
      </Button>
      <pre className="whitespace-pre-wrap pe-8 text-xs leading-relaxed text-foreground" dir="ltr">
        {code}
      </pre>
    </div>
  );
}

function CheckRow({
  check,
  busy,
  onMarkFixed,
}: {
  check: GoogleCheck;
  busy: boolean;
  onMarkFixed?: () => void;
}) {
  const t = useTranslations('auditGoogle');
  const [open, setOpen] = useState(false);
  const Icon = STATUS_ICON[check.status] ?? Minus;
  const label = t.has(`checks.${check.key}.label`) ? t(`checks.${check.key}.label`) : check.key;
  const cantVerify = check.findings.some((f) => CANT_VERIFY.test(f.code));
  const findings = check.findings.filter((f) => t.has(`findings.${f.code}`));
  const fixes = check.fixes.filter((f) => t.has(`fixes.${f.key}`));
  const panel = `google-check-${check.key}`;
  return (
    <div className="border-b last:border-b-0">
      <button
        type="button"
        data-card-image="keep"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center gap-3 py-3 text-start hover:bg-muted/40"
        aria-expanded={open}
        aria-controls={panel}
      >
        <Icon
          className={cn('h-4 w-4 shrink-0', STATUS_COLOR[check.status])}
          aria-label={t(`status.${check.status}`)}
        />
        <span className="flex-1 text-sm font-medium">{label}</span>
        {cantVerify && (
          <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium whitespace-nowrap text-amber-700 dark:text-amber-400">
            {t('cantVerify')}
          </span>
        )}
        <ChevronDown
          data-card-image="skip"
          className={cn('h-4 w-4 text-muted-foreground transition-transform', open && 'rotate-180')}
        />
      </button>
      {open && (
        <div id={panel} className="space-y-2 pb-4 ps-7 text-sm text-muted-foreground">
          {findings.length > 0 && (
            <div>
              <span className="font-medium text-foreground">{t('finding')}:</span>
              <ul className="mt-1 space-y-1">
                {findings.map((f, i) => {
                  const Mark = STATUS_ICON[f.status] ?? Minus;
                  return (
                    <li key={`${f.code}-${i}`} className="flex items-start gap-1.5">
                      <Mark
                        className={cn('mt-0.5 h-3.5 w-3.5 shrink-0', STATUS_COLOR[f.status])}
                        aria-label={t(`status.${f.status}`)}
                      />
                      <span className="break-words">{t(`findings.${f.code}`, f.params ?? {})}</span>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
          {t.has(`checks.${check.key}.what`) && <p>{t(`checks.${check.key}.what`)}</p>}
          {fixes.map((fix) => (
            <div key={fix.key} className="space-y-2">
              <p>
                <span className="font-medium text-foreground">{t('fix')}: </span>
                {t(`fixes.${fix.key}`)}
              </p>
              {fix.code && <CodeBlock code={fix.code} />}
            </div>
          ))}
          {onMarkFixed && (check.status === 'fail' || check.status === 'warn') && (
            <Button variant="outline" size="sm" disabled={busy} onClick={onMarkFixed}>
              {busy && <Loader2 className="me-1.5 h-3.5 w-3.5 animate-spin" />}
              {t('markFixed')}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

export function GoogleEligibilitySection({
  group,
  recheck,
  onChange,
}: {
  group: GoogleEligibility;
  /** Mark fixed: reads the page again. Without it, no check offers it. */
  recheck?: GoogleRecheck;
  onChange?: (group: GoogleEligibility) => void;
}) {
  const t = useTranslations('auditGoogle');
  const [current, setCurrent] = useState(group);
  const [busy, setBusy] = useState<string | null>(null);

  const labelOf = (key: string) => (t.has(`checks.${key}.label`) ? t(`checks.${key}.label`) : key);

  const markFixed = async (key: string) => {
    if (!recheck) return;
    setBusy(key);
    const toastId = toast.loading(t('rechecking'));
    try {
      const result = await recheck();
      // Not run (the plan's upgrade dialog shows instead): nothing to say.
      if (!result) {
        toast.dismiss(toastId);
        return;
      }
      if ('error' in result) {
        toast.error(
          result.code === 'page_unreadable' ? t('recheckUnreadable') : t('recheckFailed'),
          { id: toastId },
        );
        return;
      }
      const next = result.googleEligibility;
      setCurrent(next);
      onChange?.(next);
      const status = next.checks.find((c) => c.key === key)?.status ?? 'na';
      if (status === 'pass') {
        toast.success(t('recheckPassed', { label: labelOf(key) }), { id: toastId });
      } else {
        toast.warning(t('recheckStill', { status, label: labelOf(key) }), { id: toastId });
      }
    } catch {
      toast.error(t('recheckFailed'), { id: toastId });
    } finally {
      setBusy(null);
    }
  };

  const rechecked =
    current.recheckedAt && Number.isFinite(Date.parse(current.recheckedAt))
      ? formatMonthDay(current.recheckedAt)
      : null;

  return (
    <Card>
      <CardHeader className="space-y-1">
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-base">
            {t('title')}
            <span data-card-image="skip" className="text-xs font-normal text-muted-foreground">
              {t('notScored')}
            </span>
          </CardTitle>
          <CardImage card="google-eligibility" />
        </div>
        <p className="text-sm text-muted-foreground">{t('intro')}</p>
        {current.info.includes('search_console') && (
          <p className="flex items-start gap-1.5 text-sm text-muted-foreground">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
            <span>{t('info')}</span>
          </p>
        )}
        {rechecked && (
          <p className="text-xs text-muted-foreground">{t('recheckedAt', { date: rechecked })}</p>
        )}
      </CardHeader>
      <CardContent className="pt-0">
        {current.checks.map((check) => (
          <CheckRow
            key={check.key}
            check={check}
            busy={busy === check.key}
            onMarkFixed={recheck ? () => void markFixed(check.key) : undefined}
          />
        ))}
      </CardContent>
    </Card>
  );
}
