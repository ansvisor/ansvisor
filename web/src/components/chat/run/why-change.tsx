'use client';

import type { ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import type { ChangePage, WhyChange } from '@/lib/chat/why/change';
import type { ChatWhy } from '@/lib/chat/why/view';
import { platformName } from '@/lib/signals/names';
import { Meter, Part, answersHref } from './why-parts';

/**
 * What is behind one sharp change, in the Why card (See why on Visibility ›
 * Overview): the row's values beside the same prompts' when the prompt list
 * changed, the prompts where its subject moved most, where a competitor took
 * the brand's place (or that none did), and the pages cited now that weren't
 * before. A prompt opens one of its tracked answers.
 */
export function WhyChangeParts({
  why,
  change,
  onAnswer,
}: {
  why: ChatWhy;
  change: WhyChange;
  /** Opens the card's i-th answer. */
  onAnswer: (i: number, prompt: string) => void;
}) {
  const t = useTranslations('chatWhy');
  const { same_prompts: same, all_prompts: all, moved, took_place: took, pages, list } = change;
  const name = change.subject.name;
  // A rise is good news for one side and bad for the other: the headline's colour says which.
  const upIsBad = change.bad_news === (why.delta ?? 0) > 0;
  const toneOf = (before: number, now: number) =>
    now === before ? 'flat' : now > before === upIsBad ? 'worse' : 'better';

  // The row's own values first, then the other way to count them.
  const row = { value_a: why.valueA, value_b: why.valueB };
  const counted: {
    key: 'allPrompts' | 'samePrompts';
    value_a?: number | null;
    value_b?: number | null;
  }[] =
    change.counted_over === 'all_prompts'
      ? [
          { key: 'allPrompts', ...row },
          { key: 'samePrompts', value_a: same?.value_a, value_b: same?.value_b },
        ]
      : [
          { key: 'samePrompts', ...row },
          { key: 'allPrompts', value_a: all?.value_a, value_b: all?.value_b },
        ];
  const both = counted.flatMap(({ key, value_a: a, value_b: b }) =>
    a == null || b == null ? [] : [{ key, a, b }],
  );
  const listChanged = list.added > 0 || list.removed > 0;
  const max = Math.max(
    change.metric === 'average_position' ? 1 : 10,
    ...both.flatMap(({ a, b }) => [a, b]),
  );
  const detail = change.verdict !== 'no_detail' && change.verdict !== 'cannot_compare';

  return (
    <>
      {listChanged && both.length > 1 && (
        <Part title={t('beforeNow')}>
          {both.map(({ key, a, b }) => (
            <Meter
              key={key}
              label={t(key)}
              value={b}
              max={max}
              text={`${a} → ${b}`}
              tone={toneOf(a, b)}
            />
          ))}
          {change.counted_over === 'all_prompts' && (
            <p className="mt-2 text-xs text-muted-foreground">{t('change.countedAll')}</p>
          )}
        </Part>
      )}

      {detail && (
        <Part title={t(moved.up ? 'change.whereRose' : 'change.whereFell', { name })}>
          {moved.rows.length === 0 ? (
            <p>{t('change.noMoved')}</p>
          ) : (
            <Rows>
              {moved.rows.map((item) => (
                <Row key={`${item.prompt}-${item.slug}`} item={item} onAnswer={onAnswer}>
                  {moved.by === 'position'
                    ? `${item.place_before ?? '—'} → ${item.place_now ?? '—'}`
                    : `${item.hits_before}/${item.answers_before} → ${item.hits_now}/${item.answers_now}`}
                </Row>
              ))}
            </Rows>
          )}
        </Part>
      )}

      {detail && took && (
        <Part title={t(took.by === 'cited' ? 'change.tookCitations' : 'change.tookPlace')}>
          {took.rows.length === 0 ? (
            <p>
              {change.subject.kind === 'competitor'
                ? t('change.notTaken', { name })
                : t('change.noneTook')}
            </p>
          ) : (
            <Rows>
              {took.rows.map((item) => (
                <Row key={`${item.prompt}-${item.slug}`} item={item} onAnswer={onAnswer}>
                  {`${item.rival} ${item.rival_before}/${item.answers_before} → ${item.rival_now}/${item.answers_now}`}
                  {' · '}
                  {`${t('you')} ${item.you_before}/${item.answers_before} → ${item.you_now}/${item.answers_now}`}
                </Row>
              ))}
            </Rows>
          )}
        </Part>
      )}

      {pages && pages.cited_now.length > 0 && (
        <Part title={t('change.citedNow')}>
          <Pages pages={pages.cited_now} />
        </Part>
      )}
      {pages && pages.own_lost.length > 0 && (
        <Part title={t('change.ownLost')}>
          <Pages pages={pages.own_lost} />
        </Part>
      )}
      {change.site.length > 0 && (
        <Part title={t('change.site')}>
          <ul className="space-y-1">
            {change.site.map((item) => (
              <li key={`${item.url}-${item.direction}`} className="break-words">
                {item.url}
              </li>
            ))}
          </ul>
        </Part>
      )}
    </>
  );
}

const Rows = ({ children }: { children: ReactNode }) => <ul className="divide-y">{children}</ul>;

/** A prompt with its counts; a click opens an answer that shows it, when one was found. */
function Row({
  item,
  onAnswer,
  children,
}: {
  item: { prompt: string; slug: string; open: number | null };
  onAnswer: (i: number, prompt: string) => void;
  children: ReactNode;
}) {
  const t = useTranslations('chatWhy');
  const { prompt, slug, open } = item;
  return (
    <li className="flex items-start justify-between gap-3 py-1.5">
      <span className="min-w-0 break-words">
        <span className="block">{prompt}</span>
        <span className="block text-xs text-muted-foreground tabular-nums">
          <Link
            href={answersHref(slug)}
            className="underline underline-offset-2 hover:text-foreground"
          >
            {platformName(slug)}
          </Link>
          {' · '}
          {children}
        </span>
      </span>
      {open !== null && (
        <button
          type="button"
          data-action="why.openEvidence"
          aria-label={t('openAnswer', { prompt })}
          onClick={() => onAnswer(open, prompt)}
          className="shrink-0 rounded-full border px-2.5 py-0.5 text-xs hover:border-foreground"
        >
          {t('answer')}
        </button>
      )}
    </li>
  );
}

function Pages({ pages }: { pages: ChangePage[] }) {
  const t = useTranslations('chatWhy');
  return (
    <ul className="space-y-1">
      {pages.map((page) => (
        <li key={page.url} className="flex items-start justify-between gap-3">
          <span className="min-w-0 break-all">{page.url}</span>
          <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
            {page.owner !== 'other' &&
              `${page.owner === 'you' ? t('you') : t('change.competitor')} · `}
            {t('change.answers', { count: page.answers })}
          </span>
        </li>
      ))}
    </ul>
  );
}
