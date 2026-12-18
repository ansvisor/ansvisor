'use client';

import { Link } from '@/i18n/navigation';
import { useTranslations } from 'next-intl';
import { FileText, ListChecks, MessageSquareText } from 'lucide-react';
import {
  SUGGESTED_AREAS,
  type AreaCard,
  type SuggestedArea,
  type SuggestedAreaCards,
} from '@/lib/action-center/suggested-areas';

const AREA_ICON: Record<SuggestedArea, typeof FileText> = {
  audit: ListChecks,
  content: FileText,
  prompts: MessageSquareText,
};

/**
 * Suggested's area cards (unified work, PR 4): one live card each for Site
 * Audit, Content and Prompts, with the work waiting there that no one has
 * sent yet. A row opens the item in its area, where it is sent as before. An
 * empty card says so and stays, so the column doesn't shift; a card that
 * couldn't be read isn't shown.
 */
export function AreaCards({ cards }: { cards: SuggestedAreaCards }) {
  return (
    <div data-slot="area-cards" className="flex flex-col gap-2">
      {SUGGESTED_AREAS.map((area) => {
        const card = cards[area];
        return card ? <AreaCardView key={area} area={area} card={card} /> : null;
      })}
    </div>
  );
}

function AreaCardView({ area, card }: { area: SuggestedArea; card: AreaCard }) {
  const t = useTranslations('actionCenter.actionsPage.board.areas');
  const Icon = AREA_ICON[area];
  return (
    <article
      data-area={area}
      className="rounded-lg border border-dashed border-amber-400/70 bg-card p-3 text-xs shadow-xs dark:border-amber-500/50"
    >
      <header className="flex items-center gap-1.5">
        <Icon aria-hidden="true" className="size-3.5 text-muted-foreground" />
        <h4 className="text-sm font-medium">{t(`${area}.title`)}</h4>
        <span className="ms-auto text-muted-foreground tabular-nums">
          {t('waiting', { count: card.count })}
        </span>
      </header>
      {card.count === 0 ? (
        <p className="mt-2 text-muted-foreground">{t('nothing')}</p>
      ) : (
        <ul className="mt-2 flex flex-col gap-1">
          {card.rows.map((row) => (
            <li key={row.id}>
              <Link
                href={row.href}
                data-action={`actions.board.area.${area}`}
                className="flex items-start gap-2 rounded-md px-1.5 py-1 hover:bg-muted"
              >
                <span className="line-clamp-2 min-w-0 flex-1 break-words">{row.label}</span>
                {row.kind ? (
                  <span className="shrink-0 text-muted-foreground">{t(`prompts.${row.kind}`)}</span>
                ) : row.priority !== null ? (
                  <span className="shrink-0 text-muted-foreground tabular-nums">
                    {row.priority}
                  </span>
                ) : null}
              </Link>
            </li>
          ))}
        </ul>
      )}
      <Link
        href={card.href}
        data-action={`actions.board.area.${area}.open`}
        className="mt-2 inline-block font-medium text-primary hover:underline"
      >
        {t(`${area}.open`)}
      </Link>
    </article>
  );
}
