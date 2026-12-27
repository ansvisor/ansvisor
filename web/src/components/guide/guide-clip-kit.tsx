import { useTranslations } from 'next-intl';
import { ArrowUp, Check } from 'lucide-react';
import { Bubble, Card, Title } from '@/components/guide/guide-clip-scenes';
import { Box, Key, Pill } from '@/components/guide/guide-clip-parts';
import { GUIDE_NAMES } from '@/lib/guide-topics';
import { cn } from '@/lib/utils';

/**
 * What most of the Guide's clips are made of (guide-clips.ts): each beat is a
 * short list of blocks, drawn as a small copy of the screen. A word is a
 * button's name from GUIDE_NAMES, any message by its path (`nav.reports`), a
 * sample of `guide.clip` (`@q1`) or, for a name or a number, itself (`=ChatGPT`).
 *
 * In front of it, `*` is what the pointer presses, `!` what is on, `~` a green
 * pill and `_` a grey one. In a row, `[ ]` and `[x]` are its box, `#62` a
 * score, and `+4` or `-4` how much it moved.
 */
export type Block =
  | { is: 'title' | 'text' | 'note' | 'say' | 'quote' | 'done' | 'open' | 'chat'; word: string }
  | { is: 'keys' | 'menu'; words: string[] }
  | { is: 'rows'; rows: string[][] }
  | { is: 'card'; blocks: Block[] }
  | { is: 'columns'; columns: string[][] }
  | { is: 'field'; label?: string; word: string }
  | { is: 'score'; score: number; by?: number }
  | { is: 'trend'; down?: boolean };

export const title = (word: string): Block => ({ is: 'title', word });
export const text = (word: string): Block => ({ is: 'text', word });
export const note = (word: string): Block => ({ is: 'note', word });
/** The person's own message in Chat. */
export const say = (word: string): Block => ({ is: 'say', word });
export const quote = (word: string): Block => ({ is: 'quote', word });
/** What came of it, in green. */
export const done = (word: string): Block => ({ is: 'done', word });
/** A line that opens. */
export const open = (word: string): Block => ({ is: 'open', word });
/** Chat's box, with what is typed in it. */
export const chat = (word = ''): Block => ({ is: 'chat', word });
export const keys = (...words: string[]): Block => ({ is: 'keys', words });
export const menu = (...words: string[]): Block => ({ is: 'menu', words });
export const rows = (...lines: string[][]): Block => ({ is: 'rows', rows: lines });
export const card = (...blocks: Block[]): Block => ({ is: 'card', blocks });
export const columns = (...lists: string[][]): Block => ({ is: 'columns', columns: lists });
export const field = (word: string, label?: string): Block => ({ is: 'field', word, label });
export const score = (value: number, by?: number): Block => ({ is: 'score', score: value, by });
export const trend = (down?: boolean): Block => ({ is: 'trend', down });

const read = (word: string) => {
  const marks = /^[*!~_]*/.exec(word)![0];
  return { marks, at: marks.includes('*') ? 'press' : undefined, rest: word.slice(marks.length) };
};

function useWord() {
  const t = useTranslations();
  return (word: string) => {
    const { rest } = read(word);
    if (rest === '' || rest.startsWith('=')) return rest.slice(1);
    if (rest.startsWith('@')) return t(`guide.clip.${rest.slice(1)}`);
    return t(rest.includes('.') ? rest : GUIDE_NAMES[rest]);
  };
}

function Moved({ by }: { by: string }) {
  const down = by.startsWith('-');
  return (
    <span
      dir="ltr"
      className={cn(
        'shrink-0 font-medium tabular-nums',
        down ? 'text-red-600 dark:text-red-400' : 'text-emerald-600 dark:text-emerald-400',
      )}
    >
      {by.replace('-', '−')}
    </span>
  );
}

function Cell({ cell, first }: { cell: string; first: boolean }) {
  const word = useWord();
  const { marks, at, rest } = read(cell);
  if (rest === '[ ]' || rest === '[x]') return <Box on={rest === '[x]'} at={at} />;
  if (/^[+-]\d/.test(rest)) return <Moved by={rest} />;
  if (rest.startsWith('#')) {
    const value = Number(rest.slice(1));
    return (
      <span data-at={at} className="flex w-14 shrink-0 items-center gap-1.5 tabular-nums">
        {value}
        <span className="h-1 flex-1 overflow-hidden rounded-full bg-muted">
          <span className="block h-full rounded-full bg-amber-500" style={{ width: `${value}%` }} />
        </span>
      </span>
    );
  }
  if (/[~_]/.test(marks))
    return <Pill tone={marks.includes('_') ? 'grey' : 'green'}>{word(cell)}</Pill>;
  return (
    <span
      data-at={at}
      className={cn('truncate', first ? 'min-w-0 flex-1' : 'max-w-32 shrink-0 text-end')}
    >
      {!first && marks ? <Key main={marks.includes('!')}>{word(cell)}</Key> : word(cell)}
    </span>
  );
}

function Rows({ lines }: { lines: string[][] }) {
  return (
    <div className="overflow-hidden rounded-lg border bg-card">
      {lines.map((cells, i) => {
        const words = cells.findIndex((cell) => !read(cell).rest.startsWith('['));
        return (
          <div key={i} className="flex items-center gap-2 border-t px-2.5 py-2 first:border-t-0">
            {cells.map((cell, c) => (
              <Cell key={c} cell={cell} first={c === words} />
            ))}
          </div>
        );
      })}
    </div>
  );
}

function One({ block }: { block: Block }) {
  const word = useWord();
  switch (block.is) {
    case 'title':
      return <Title>{word(block.word)}</Title>;
    case 'text':
      return <p className="leading-relaxed">{word(block.word)}</p>;
    case 'note':
      return <p className="text-muted-foreground">{word(block.word)}</p>;
    case 'say':
      return <Bubble>{word(block.word)}</Bubble>;
    case 'quote':
      return (
        <p className="border-s-2 border-gold ps-2 leading-relaxed italic">{word(block.word)}</p>
      );
    case 'done':
      return (
        <p className="flex items-center gap-1.5 rounded-lg bg-emerald-50 px-2.5 py-2 font-medium text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
          <Check className="size-3.5 shrink-0" />
          {word(block.word)}
        </p>
      );
    case 'open': {
      const { at, marks } = read(block.word);
      return (
        <p data-at={at} className="flex items-center gap-1.5 rounded-lg border bg-card px-2.5 py-2">
          <span className="min-w-0 flex-1 truncate font-medium">{word(block.word)}</span>
          <span aria-hidden>{marks.includes('!') ? '−' : '+'}</span>
        </p>
      );
    }
    case 'chat': {
      const { at } = read(block.word);
      const typed = word(block.word);
      return (
        <div className="rounded-xl border bg-card p-2.5">
          <p className="min-h-5 text-xs">
            {typed || <span className="text-muted-foreground">|</span>}
          </p>
          <p className="flex justify-end">
            <span
              data-at={at}
              className={cn(
                'flex size-6 items-center justify-center rounded-full bg-primary text-primary-foreground',
                !typed && 'opacity-40',
              )}
            >
              <ArrowUp className="size-3.5" />
            </span>
          </p>
        </div>
      );
    }
    case 'keys':
      return (
        <p className="flex flex-wrap gap-1.5">
          {block.words.map((each) => (
            <Key key={each} main={each.includes('!')} at={read(each).at}>
              {word(each)}
            </Key>
          ))}
        </p>
      );
    case 'menu':
      return (
        <div className="ms-auto w-fit max-w-[85%] rounded-lg border bg-popover p-1 shadow-lg">
          {block.words.map((each) => (
            <p
              key={each}
              data-at={read(each).at}
              className={cn(
                'truncate rounded-md px-2.5 py-1.5',
                read(each).marks && 'bg-muted font-medium',
              )}
            >
              {word(each)}
            </p>
          ))}
        </div>
      );
    case 'rows':
      return <Rows lines={block.rows} />;
    case 'card':
      return (
        <Card className="space-y-2">
          <Blocks blocks={block.blocks} />
        </Card>
      );
    case 'columns':
      return (
        <div className="flex gap-1.5">
          {block.columns.map(([head, ...cards]) => (
            <div key={head} className="min-w-0 flex-1 space-y-1.5 rounded-lg bg-muted p-1.5">
              <p className="truncate px-1 text-muted-foreground">{word(head)}</p>
              {cards.map((each) => (
                <div key={each} data-at={read(each).at} className="rounded-md border bg-card p-1.5">
                  <p className="line-clamp-2">{word(each)}</p>
                </div>
              ))}
              {cards.length === 0 && <p className="h-10" />}
            </div>
          ))}
        </div>
      );
    case 'field': {
      const { at } = read(block.word);
      return (
        <div>
          {block.label && <p className="mb-1 text-muted-foreground">{word(block.label)}</p>}
          <p data-at={at} className="min-h-7 truncate rounded-md border bg-card px-2.5 py-1.5">
            {word(block.word) || <span className="text-muted-foreground">|</span>}
          </p>
        </div>
      );
    }
    case 'score':
      return (
        <p className="flex items-baseline gap-2">
          <span className="text-2xl font-semibold tabular-nums">{block.score}</span>
          <span className="text-muted-foreground">/ 100</span>
          {block.by !== undefined && (
            <Moved by={block.by < 0 ? String(block.by) : `+${block.by}`} />
          )}
        </p>
      );
    case 'trend':
      return (
        <svg viewBox="0 0 300 60" className="h-14 w-full" fill="none">
          <path
            d={
              block.down
                ? 'M4 12 60 16 120 14 180 34 240 42 296 50'
                : 'M4 50 60 44 120 46 180 28 240 20 296 10'
            }
            className="stroke-gold"
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
  }
}

function Blocks({ blocks }: { blocks: Block[] }) {
  return (
    <>
      {blocks.map((block, i) => (
        <One key={i} block={block} />
      ))}
    </>
  );
}

const BARE: ReadonlySet<Block['is']> = new Set(['title', 'keys', 'open']);
/** Where each line of the drawn menu ends, and which one is open. */
const MENU = ['w-5', 'w-6', 'w-4', 'w-6', 'w-5', 'w-4', 'w-6'];

/**
 * One beat of a clip: a small window of the app with its blocks in it. Where
 * there are only buttons, grey lines stand for the rest of the page.
 */
export function Drawn({ blocks }: { blocks: Block[] }) {
  return (
    <div className="flex h-full overflow-hidden rounded-xl border bg-card shadow-sm">
      <div className="w-10 shrink-0 space-y-2.5 border-e bg-background px-2 pt-4">
        {MENU.map((width, i) => (
          <span
            key={i}
            className={cn('block h-1.5 rounded-full', width, i === 2 ? 'bg-gold' : 'bg-border')}
          />
        ))}
      </div>
      <div className="flex min-w-0 flex-1 flex-col justify-center gap-2 p-3">
        <Blocks blocks={blocks} />
        {blocks.every(({ is }) => BARE.has(is)) &&
          ['w-full', 'w-11/12', 'w-full', 'w-4/5', 'w-2/3'].map((width, i) => (
            <span key={i} className={cn('block h-2 rounded-full bg-muted', width)} />
          ))}
      </div>
    </div>
  );
}
