'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { ChevronDown, Minus } from 'lucide-react';
import { CardImage } from '@/components/card-image';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { GoalCard } from '@/components/ui/goal-card';
import { InfoTip } from '@/components/settings/info-tip';
import type { AgentReadiness, ReadinessCheck, ReadinessLevel } from '@/lib/actions/audits';
import { cn } from '@/lib/utils';
import { STATUS_COLOR, STATUS_ICON } from './status-icon';

/**
 * How far an AI agent acting for a person gets from the page, in five levels
 * (#3832, server lib/audit/agent-readiness.js): the level reached, what holds
 * the next one and its fix. Beside the score, never part of it. Each check is
 * a code the messages word (auditReadiness), in the reader's language. The
 * next level starts open; on paper every level is.
 */

function CheckRow({ check }: { check: ReadinessCheck }) {
  const t = useTranslations('auditReadiness');
  const tAudit = useTranslations('audit');
  const tStatus = useTranslations('auditGoogle.status');
  const Icon = STATUS_ICON[check.status] ?? Minus;
  const base = `codes.${check.code}`;
  // A code from a newer server has no words here yet.
  if (!t.has(`${base}.title`)) return null;
  const params = check.params ?? {};
  return (
    <li className="flex items-start gap-2 text-sm">
      <Icon
        className={cn('mt-0.5 h-4 w-4 shrink-0', STATUS_COLOR[check.status])}
        aria-label={tStatus(check.status)}
      />
      <div className="min-w-0 space-y-0.5 break-words text-muted-foreground">
        <p className="font-medium text-foreground">{t(`${base}.title`, params)}</p>
        {t.has(`${base}.text`) && <p>{t(`${base}.text`, params)}</p>}
        {t.has(`${base}.fix`) && (
          <p>
            <span className="font-medium text-foreground">{tAudit('fix')}: </span>
            {t(`${base}.fix`, params)}
          </p>
        )}
      </div>
    </li>
  );
}

/** The page's language has no word list, so the rule was left out: one line for all of them. */
const NOT_CHECKED = 'not_checked';

const failing = (level: ReadinessLevel) => level.checks.filter((c) => c.status === 'fail').length;

function LevelRow({
  level,
  number,
  reached,
  next,
  open,
  onToggle,
  productUrl,
}: {
  level: ReadinessLevel;
  number: number;
  reached: boolean;
  next: boolean;
  open: boolean;
  onToggle: () => void;
  productUrl: string | null;
}) {
  const t = useTranslations('auditReadiness');
  const Done = STATUS_ICON.pass;
  const toFix = failing(level);
  const passed = level.checks.filter((c) => c.status === 'pass' || c.status === 'warn').length;
  const unchecked = level.checks.filter((c) => c.code === NOT_CHECKED).length;
  const panel = `readiness-panel-${level.key}`;
  return (
    <div
      id={`readiness-level-${level.key}`}
      className="scroll-mt-4 break-inside-avoid border-b last:border-b-0"
    >
      <button
        type="button"
        data-print-keep
        data-card-image="keep"
        onClick={onToggle}
        className="flex w-full items-center gap-3 py-3 text-start hover:bg-muted/40"
        aria-expanded={open}
        aria-controls={panel}
      >
        <span className="flex w-5 shrink-0 justify-center" aria-hidden>
          {level.status === 'na' ? (
            <Minus className={cn('h-4 w-4', STATUS_COLOR.na)} />
          ) : reached ? (
            <Done className={cn('h-4 w-4', STATUS_COLOR.pass)} />
          ) : (
            <span
              className={cn(
                'grid size-5 place-items-center rounded-full text-[11px] font-semibold',
                next
                  ? 'text-foreground inset-ring-[1.5px] inset-ring-gold'
                  : 'bg-muted text-muted-foreground',
              )}
            >
              {number}
            </span>
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium">{t(`levels.${level.key}.name`)}</span>
          <span className="block text-xs text-muted-foreground">
            {t(`levels.${level.key}.hint`)}
          </span>
        </span>
        <span
          className={cn(
            'text-end text-xs',
            toFix > 0 ? 'font-medium text-destructive' : 'text-muted-foreground',
          )}
        >
          {level.status === 'na'
            ? t('na')
            : toFix > 0
              ? t('toFix', { count: toFix })
              : t('done', { count: passed })}
        </span>
        <ChevronDown
          data-card-image="skip"
          className={cn(
            'h-4 w-4 shrink-0 text-muted-foreground transition-transform print:hidden',
            open && 'rotate-180',
          )}
        />
      </button>
      {/* Closed, it is still there for paper, as the report's signals are (#3628). */}
      <div id={panel} className={cn('space-y-3 ps-8 pb-4', !open && 'hidden print:block')}>
        {level.status === 'na' ? (
          <p className="text-sm text-muted-foreground">
            {t(level.reason === 'no_product_page' ? 'noProductPage' : 'notSold')}
          </p>
        ) : (
          <ul className="space-y-3">
            {level.checks
              .filter((check) => check.code !== NOT_CHECKED)
              .map((check) => (
                <CheckRow key={check.key} check={check} />
              ))}
          </ul>
        )}
        {unchecked > 0 && (
          <p className="text-sm text-muted-foreground">{t('notChecked', { count: unchecked })}</p>
        )}
        {level.key === 'buyable' && productUrl && (
          <p className="text-xs break-all text-muted-foreground">
            {t('productPage', { url: productUrl })}
          </p>
        )}
      </div>
    </div>
  );
}

export function AgentReadinessCard({ readiness }: { readiness: AgentReadiness }) {
  const t = useTranslations('auditReadiness');
  const tAudit = useTranslations('audit');
  const { level, of, levels } = readiness;
  // The levels that apply, in order: the first `level` of them are reached.
  const applying = levels.filter((l) => l.status !== 'na');
  const next = applying[level] ?? null;
  const last = applying[level - 1] ?? null;
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set(next ? [next.key] : []));
  const toggle = (key: string) =>
    setOpen((current) => {
      const changed = new Set(current);
      if (!changed.delete(key)) changed.add(key);
      return changed;
    });
  const show = (key: string) => {
    setOpen((current) => new Set(current).add(key));
    requestAnimationFrame(() =>
      document
        .getElementById(`readiness-level-${key}`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' }),
    );
  };
  const summary = next ? `summary.${level}` : of === levels.length ? 'summary.5' : 'summary.all';
  const goal = next
    ? t('goal', { count: failing(next), level: t(`levels.${next.key}.name`) })
    : null;

  return (
    <Card data-slot="agent-readiness" className="@container">
      <CardHeader>
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="flex flex-wrap items-center gap-x-2 gap-y-1 text-base">
            {t('title')}
            <InfoTip label={t('title')} text={t('info')} className="print:hidden" />
            <span data-card-image="skip" className="text-xs font-normal text-muted-foreground">
              {tAudit('notScored')}
            </span>
          </CardTitle>
          <CardImage card="agent-readiness" />
        </div>
      </CardHeader>
      <CardContent className="space-y-4 pt-0">
        <div>
          <p className="flex flex-wrap items-baseline gap-x-2.5">
            <span className="text-2xl font-semibold tabular-nums">{t('level', { level, of })}</span>
            <span className="font-medium">{last ? t(`levels.${last.key}.name`) : t('none')}</span>
          </p>
          <p className="text-sm text-muted-foreground">{t(summary)}</p>
        </div>

        {/* The same levels as the rows below, at a glance. */}
        <ol className="grid grid-cols-5 gap-1.5" aria-hidden>
          {levels.map((l, i) => {
            const at = applying.indexOf(l);
            const reached = at >= 0 && at < level;
            return (
              <li key={l.key} className="min-w-0">
                <span
                  className={cn(
                    'block h-2 rounded-full bg-muted',
                    reached && 'bg-foreground',
                    l === next && 'inset-ring-[1.5px] inset-ring-gold',
                    l.status === 'na' && 'opacity-50',
                  )}
                />
                <span
                  className={cn(
                    'mt-1.5 block text-center text-xs @xl:text-start',
                    reached || l === next ? 'font-medium' : 'text-muted-foreground',
                  )}
                >
                  {i + 1}
                  <span className="hidden @xl:inline"> · {t(`levels.${l.key}.name`)}</span>
                </span>
              </li>
            );
          })}
        </ol>

        {next && (
          <>
            <GoalCard
              data-card-image="skip"
              className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-4 sm:py-3 print:hidden"
            >
              <p className="flex min-w-0 flex-1 items-center gap-2 text-sm">
                <span
                  aria-hidden
                  className="size-[7px] shrink-0 rounded-full bg-gold shadow-[0_0_10px_rgb(227_182_106/80%)]"
                />
                {goal}
              </p>
              <Button size="sm" onClick={() => show(next.key)}>
                {t('see')}
              </Button>
            </GoalCard>
            <p className="hidden rounded-xl border px-4 py-3 text-sm print:block">{goal}</p>
          </>
        )}

        <div>
          {levels.map((l, i) => {
            const at = applying.indexOf(l);
            return (
              <LevelRow
                key={l.key}
                level={l}
                number={i + 1}
                reached={at >= 0 && at < level}
                next={l === next}
                open={open.has(l.key)}
                onToggle={() => toggle(l.key)}
                productUrl={readiness.productUrl}
              />
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
}
