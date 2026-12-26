'use client';

import { CardImage } from '@/components/card-image';
import { ArrowRight } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useRubricText } from '@/hooks/use-rubric-text';
import { compareSignals } from '@/lib/audit/compare-signals';
import type { AuditSignal } from '@/lib/actions/audits';
import { STATUS_ICON, STATUS_COLOR } from './status-icon';

type Value = Pick<AuditSignal, 'key' | 'status' | 'score'>;
function Verdict({ value }: { value: Value | undefined }) {
  const t = useTranslations('audit.comparison');
  if (!value) return <span className="text-muted-foreground">{t('missing')}</span>;
  const Icon = STATUS_ICON[value.status];
  return (
    <span className="inline-flex items-center gap-1">
      <Icon aria-hidden className={'size-4 shrink-0 ' + STATUS_COLOR[value.status]} />
      {t(value.status)}
      {value.score != null && (
        <span className="text-muted-foreground tabular-nums">{Math.round(value.score * 100)}%</span>
      )}
    </span>
  );
}

export function SignalComparison({
  previous,
  current,
  date,
}: {
  previous: Value[];
  current: AuditSignal[];
  date: string | null;
}) {
  const t = useTranslations('audit.comparison');
  const rubric = useRubricText();
  const groups = compareSignals(previous, current);
  const changes = current.length - groups.unchanged.length;
  function section(group: keyof typeof groups) {
    const rows = groups[group];
    if (!rows.length) return null;
    const title = (
      <>
        {t(group)} ({rows.length})
      </>
    );
    const list = (
      <ul className="divide-y">
        {rows.map(({ before, after }) => (
          <li
            key={after.key}
            className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2 text-sm"
          >
            <span className="min-w-0 break-words">
              {rubric.signal(after.key, 'label', after.label)}
            </span>
            <span className="flex flex-wrap items-center gap-2 text-xs">
              <span className="sr-only">{t('before')}</span>
              <Verdict value={before} />
              <ArrowRight aria-hidden className="text-muted-foreground size-3.5 rtl:rotate-180" />
              <span className="sr-only">{t('after')}</span>
              <Verdict value={after} />
            </span>
          </li>
        ))}
      </ul>
    );
    return group === 'unchanged' ? (
      <details>
        <summary className="text-muted-foreground cursor-pointer text-sm font-medium">
          {title}
        </summary>
        {list}
      </details>
    ) : (
      <section>
        <h3 className="text-sm font-semibold">{title}</h3>
        {list}
      </section>
    );
  }
  return (
    <details className="bg-card text-card-foreground rounded-xl border p-4">
      <summary className="cursor-pointer text-sm font-semibold">
        {t('title')} {date && <span className="text-muted-foreground font-normal">({date})</span>}
      </summary>
      <div data-card="box" className="mt-4 space-y-4">
        <div data-card-image="skip" className="-mb-3 flex justify-end">
          <CardImage
            card="audit-comparison"
            title={[t('title'), date].filter(Boolean).join(' · ')}
          />
        </div>
        {!changes && <p className="text-muted-foreground text-sm">{t('none')}</p>}
        {section('improved')}
        {section('worse')}
        {section('added')}
        {section('applicability')}
        {section('unchanged')}
      </div>
    </details>
  );
}
