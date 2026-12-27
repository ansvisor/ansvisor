'use client';

import { useRef, type ComponentProps } from 'react';
import { useTranslations } from 'next-intl';
import type { ExtraProps } from 'react-markdown';
import { PRIORITY_BADGE } from '@/components/action-center/priority-tone';
import { CardImage } from '@/components/card-image';
import { PRIORITY_LEVELS, type PriorityLevel } from '@/lib/action-center/priority';
import { cn } from '@/lib/utils';

const text = (el: Element) => (el.textContent ?? '').replace(/\s+/g, ' ').trim();
const noColon = (el: Element) => text(el).replace(/:$/, '');

/**
 * What the answer calls the table: the heading above it, or a line that is
 * only bold words ("**Top sources**"), nearest first; '' without one.
 */
export function tableHeading(table: Element): string {
  for (let el = table.previousElementSibling; el; el = el.previousElementSibling) {
    if (/^H[1-6]$/.test(el.tagName)) return text(el);
    const bold = el.tagName === 'P' && el.childElementCount === 1 && el.querySelector('strong');
    if (bold && noColon(bold) === noColon(el)) return noColon(bold);
    // Another table's heading isn't this one's.
    if (el.querySelector('table')) return '';
  }
  return '';
}

/**
 * A table in an answer, on a card of its own: how many rows it has, and the
 * icon that saves it as a picture (#3892). A wide table scrolls by itself in
 * a narrow Chat panel, with no column left out. The answer's own styles come
 * along into the picture with `prose`.
 */
export function AnswerTable({ node, children, ...props }: ComponentProps<'table'> & ExtraProps) {
  const t = useTranslations('cardImage');
  const tRun = useTranslations('chatRun');
  const card = useRef<HTMLDivElement>(null);
  const body = node?.children.find((el) => el.type === 'element' && el.tagName === 'tbody');
  const rows =
    body?.type === 'element' ? body.children.filter((el) => el.type === 'element').length : 0;
  return (
    <div
      ref={card}
      data-card="box"
      data-slot="answer-table"
      className="prose prose-sm chat-prose my-3 max-w-none overflow-hidden rounded-[14px] border bg-card shadow-[0_1px_2px_rgba(10,10,10,.04)] dark:prose-invert"
    >
      {rows > 0 && (
        <div
          data-card-image="skip"
          className="flex min-h-9 items-center justify-between gap-2 px-4 py-1 text-xs text-muted-foreground"
        >
          <span className="tabular-nums">{tRun('tableRows', { count: rows })}</span>
          <CardImage
            card="chat-table"
            title={() => (card.current && tableHeading(card.current)) || t('answer')}
          />
        </div>
      )}
      <div data-slot="table-container" className="overflow-x-auto">
        <table {...props} className="my-0! text-[13.5px]! leading-snug!">
          {children}
        </table>
      </div>
    </div>
  );
}

const CELL = 'px-4! align-middle!';

/**
 * The side its text is on, in the reading direction: "right" is where a line
 * ends. Words get room, so a narrow panel scrolls rather than stacks them up.
 */
const sideOf = (align: unknown) =>
  align === 'right'
    ? 'text-end tabular-nums'
    : align === 'center'
      ? 'text-center'
      : 'min-w-36 text-start';

export function AnswerTableHead({
  node: _node, // eslint-disable-line @typescript-eslint/no-unused-vars
  style,
  children,
  ...props
}: ComponentProps<'th'> & ExtraProps) {
  return (
    <th
      {...props}
      className={cn(
        CELL,
        'bg-muted py-2! text-xs font-medium! whitespace-nowrap text-muted-foreground!',
        sideOf(style?.textAlign),
      )}
    >
      {children}
    </th>
  );
}

type HastNode = { type: string; value?: string; children?: HastNode[] };
const wordsOf = (node?: HastNode): string =>
  node?.value ?? (node?.children ?? []).map(wordsOf).join('');

/** "90 · Critical", "High (79)", "Medium": a priority, by its level's name. */
function priorityOf(words: string, names: Record<PriorityLevel, string>): PriorityLevel | null {
  const name = words
    .replace(/\d{1,3}/, '')
    .replace(/[·•|()–—:/-]/g, '')
    .trim()
    .toLowerCase();
  if (!name) return null;
  return (
    PRIORITY_LEVELS.find((level) => name === level || name === names[level].toLowerCase()) ?? null
  );
}

/** A cell; one that is only a priority wears its colours, as in the Action Center. */
export function AnswerTableCell({
  node,
  style,
  children,
  ...props
}: ComponentProps<'td'> & ExtraProps) {
  const t = useTranslations('actionCenter.actionsPage.priority.levels');
  const names = Object.fromEntries(PRIORITY_LEVELS.map((level) => [level, t(level)])) as Record<
    PriorityLevel,
    string
  >;
  const priority = priorityOf(wordsOf(node as HastNode | undefined), names);
  return (
    <td {...props} className={cn(CELL, 'py-2.5!', sideOf(style?.textAlign))}>
      {priority ? (
        <span
          data-slot="answer-priority"
          className={cn(
            'inline-block rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap',
            PRIORITY_BADGE[priority],
          )}
        >
          {children}
        </span>
      ) : (
        children
      )}
    </td>
  );
}
