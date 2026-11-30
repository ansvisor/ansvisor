import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import { FilterSelect, type FilterOption } from './filter-select';

/**
 * Visibility's compact filter (the redesign), shared by Overview, Mentions
 * and Citations: a 32px button with its name inside ("Topic: All").
 */

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement;
let root: Root;
const onChange = vi.fn();

const topics: FilterOption[] = [
  { value: 't1', label: 'Espresso' },
  { value: 't2', label: 'Grinders' },
];

function render(props: Partial<Parameters<typeof FilterSelect>[0]> = {}) {
  act(() => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <FilterSelect
          label="Topic"
          value=""
          allLabel="All topics"
          options={topics}
          onChange={onChange}
          {...props}
        />
      </NextIntlClientProvider>,
    );
  });
}

const trigger = () => container.querySelector<HTMLElement>('[role="combobox"]')!;
const shown = () => trigger().querySelector('[data-slot="select-value"]')!.textContent;
const click = async (el: Element) => {
  await act(async () => {
    el.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    (el as HTMLElement).click();
  });
};
const options = () => [...document.querySelectorAll<HTMLElement>('[role="option"]')];
async function pick(text: string) {
  await click(trigger());
  const option = options().find((o) => o.textContent === text)!;
  await act(async () => {
    option.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
  });
  await click(option);
}

beforeEach(() => {
  onChange.mockClear();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('FilterSelect', () => {
  it('is a 32px button named by its label, with the label inside before the choice', () => {
    render();
    expect(trigger().getAttribute('aria-label')).toBe('Topic');
    expect(trigger().className).toContain('h-8');
    expect(trigger().textContent!.startsWith('Topic:')).toBe(true);
    // The "all" choice reads All on the button; the list keeps its full name.
    expect(shown()).toBe('All');
  });

  it('lists the all choice first, then the options, and gives empty for all', async () => {
    render({ value: 't1' });
    expect(shown()).toBe('Espresso');
    await click(trigger());
    expect(options().map((o) => o.textContent)).toEqual(['All topics', 'Espresso', 'Grinders']);
    const all = options()[0];
    await act(async () => {
      all.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
    });
    await click(all);
    expect(onChange).toHaveBeenLastCalledWith('');
  });

  it('gives the value picked', async () => {
    render();
    await pick('Grinders');
    expect(onChange).toHaveBeenLastCalledWith('t2');
  });

  it('can word the all choice its own way on the button (Co-mentioned: Any or none)', () => {
    render({ allLabel: 'Any or none', allShown: 'Any or none' });
    expect(shown()).toBe('Any or none');
  });

  it('names a value the list doesn’t hold with display, or as it is', () => {
    render({ value: 'us', display: (v) => v.toUpperCase() });
    expect(shown()).toBe('US');
    render({ value: 'zz' });
    expect(shown()).toBe('zz');
  });

  it('has no all choice without allLabel (a sort)', async () => {
    render({
      label: 'Sort',
      value: 'newest',
      allLabel: undefined,
      options: [
        { value: 'newest', label: 'Newest' },
        { value: 'oldest', label: 'Oldest' },
      ],
    });
    expect(trigger().textContent!.startsWith('Sort:Newest')).toBe(true);
    await click(trigger());
    expect(options().map((o) => o.textContent)).toEqual(['Newest', 'Oldest']);
  });
});
