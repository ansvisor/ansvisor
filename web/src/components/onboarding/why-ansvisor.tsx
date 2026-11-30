'use client';

import { ListChecks, ReceiptText, SearchCheck, TrendingUp } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { cn } from '@/lib/utils';

/** The four reasons, in the order the cards show them. */
export const WHY_ANSVISOR = ['answers', 'actions', 'price', 'results'] as const;

const ICONS = {
  answers: SearchCheck,
  actions: ListChecks,
  price: ReceiptText,
  results: TrendingUp,
} as const;

/**
 * "Why Ansvisor" on the first screen, How do you want to start?: the four
 * things buyers asked about (trust in the data, actions, price, results), one
 * short line each, compact so the plans still fit a 1024×768 screen. The
 * cards are as tall as each other and their titles keep two lines' room, so
 * the lines start, and end, level.
 */
export function WhyAnsvisor({ className }: { className?: string }) {
  const t = useTranslations('planOffer.why');
  return (
    <ul
      data-slot="why-ansvisor"
      aria-label={t('label')}
      className={cn('grid auto-rows-fr grid-cols-2 gap-2 sm:grid-cols-4', className)}
    >
      {WHY_ANSVISOR.map((key) => {
        const Icon = ICONS[key];
        return (
          <li
            key={key}
            className="grid grid-rows-[auto_1fr] gap-0.5 rounded-lg border bg-card px-3 py-2 text-start"
          >
            <div
              data-slot="why-title"
              className="flex min-h-[2lh] items-start gap-1.5 text-xs leading-snug font-semibold"
            >
              <Icon className="mt-px size-3.5 shrink-0 text-muted-foreground" aria-hidden />
              <span className="line-clamp-2">{t(`${key}.title`)}</span>
            </div>
            <p className="text-xs leading-snug text-muted-foreground">{t(`${key}.body`)}</p>
          </li>
        );
      })}
    </ul>
  );
}
