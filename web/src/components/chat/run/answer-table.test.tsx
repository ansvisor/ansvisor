import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../messages/en.json';
import { CardImageScope } from '@/components/card-image';
import { MARKDOWN_COMPONENTS, Markdown } from '@/components/ui/markdown';
import { useBrandStore } from '@/stores/use-brand-store';
import { AnswerTable, AnswerTableCell, AnswerTableHead } from './answer-table';
import { remarkFigureColumns } from '@/lib/chat/answer-shape';

/** A table in a Chat answer, saved as a picture (#3892). */

const cardToPng = vi.hoisted(() => vi.fn());
vi.mock('@/lib/card-image', () => ({ CARD_SELECTOR: '[data-card]', cardToPng }));
const pictureBranding = vi.hoisted(() => vi.fn());
vi.mock('@/lib/white-label/export-name', () => ({ pictureBranding }));
vi.mock('@/lib/chart-export', async (original) => ({
  ...(await original<typeof import('@/lib/chart-export')>()),
  downloadBlob: vi.fn(),
}));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.clearAllMocks();
  cardToPng.mockResolvedValue(new Blob(['png']));
  pictureBranding.mockResolvedValue({ footer: true, logo: null });
  useBrandStore.setState({
    brands: [
      { id: 'b1', name: 'Acme' },
      { id: 'b2', name: 'Globex' },
    ] as never,
    activeBrandId: 'b1',
  });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = '';
});

const show = (node: ReactNode) =>
  act(async () =>
    root.render(
      <NextIntlClientProvider locale="en" messages={messages}>
        {node}
      </NextIntlClientProvider>,
    ),
  );
const COMPONENTS = {
  ...MARKDOWN_COMPONENTS,
  table: AnswerTable,
  th: AnswerTableHead,
  td: AnswerTableCell,
};
const answer = (markdown: string, range: string | null = 'Data as of Dec 14') => (
  <CardImageScope range={range} brandId="b2">
    <Markdown components={COMPONENTS} remarkPlugins={[remarkFigureColumns]}>
      {markdown}
    </Markdown>
  </CardImageScope>
);
const icons = () =>
  Array.from(container.querySelectorAll<HTMLButtonElement>('[aria-label="Save as a picture"]'));
async function save(at = 0) {
  await act(async () => icons()[at].click());
  await act(async () => document.querySelector<HTMLElement>('[role="menuitem"]')!.click());
  return cardToPng.mock.calls.at(-1)!;
}

const TABLE = '| Site | Citations |\n| --- | --- |\n| example.com | 12 |\n';

describe('a table in an answer', () => {
  it('is saved by itself, under the heading above it, for the brand of the chat', async () => {
    await show(answer(`Intro.\n\n### Top sources\n\nThe most cited:\n\n${TABLE}\nMore words.`));
    const [card, picture] = await save();
    expect(card.textContent).toContain('example.com');
    expect(card.textContent).not.toContain('More words');
    expect(picture.title).toBe('Top sources');
    expect(picture.meta).toMatch(/^Globex · Data as of Dec 14 · /);
    expect(pictureBranding).toHaveBeenCalledWith('b2');
  });

  it('takes a line in bold as its heading, and never the one of the table before', async () => {
    await show(answer(`**Rivals:**\n\n${TABLE}\n\n${TABLE}`));
    expect((await save(0))[1].title).toBe('Rivals');
    expect((await save(1))[1].title).toBe('From a Chat answer');
  });

  it('has no icon while the answer is written, nor with no rows', async () => {
    await show(answer(TABLE, null));
    expect(container.querySelector('table')).not.toBeNull();
    expect(icons()).toHaveLength(0);
    await show(answer(TABLE));
    expect(icons()).toHaveLength(1);
    await show(answer('| Site | Citations |\n| --- | --- |\n'));
    expect(icons()).toHaveLength(0);
  });

  it('counts its rows, ends its figures on one side and colours a priority', async () => {
    await show(
      answer(
        '| Action | Priority | Prompts |\n| --- | --- | --- |\n| Win back | 90 · Critical | 3 |\n| High hopes | High | 1,240 |\n',
      ),
    );
    expect(container.textContent).toContain('2 rows');
    const cells = Array.from(container.querySelectorAll('td'));
    expect(cells[2].className).toContain('text-end');
    expect(cells[0].className).toContain('text-start');
    const pills = Array.from(container.querySelectorAll('[data-slot="answer-priority"]'));
    expect(pills.map((pill) => pill.textContent)).toEqual(['90 · Critical', 'High']);
  });
});
