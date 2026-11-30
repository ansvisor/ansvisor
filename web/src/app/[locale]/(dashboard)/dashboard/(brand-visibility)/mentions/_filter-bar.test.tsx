import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../../messages/en.json';
import { DEFAULT_MENTIONS_FILTERS, type MentionsFilters } from '@/lib/mentions-filters';
import type { Topic } from '@/types';
import { MentionsFilterBar } from './_filter-bar';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement;
let root: Root;
const onChange = vi.fn();

/** The bar with its filters kept, as the page keeps them. */
interface HarnessProps {
  q?: string;
  region?: string;
  searchPlaceholder?: string;
  searchIcon?: string;
  regions?: string[];
  topics?: Topic[];
}

function Harness({
  q = '',
  region = '',
  searchPlaceholder,
  searchIcon,
  regions = [],
  topics = [],
}: HarnessProps) {
  const [filters, setFilters] = useState<MentionsFilters>({
    ...DEFAULT_MENTIONS_FILTERS,
    q,
    region,
  });
  return (
    <MentionsFilterBar
      filters={filters}
      onChange={(patch) => {
        onChange(patch);
        setFilters((prev) => ({ ...prev, ...patch }));
      }}
      regions={regions}
      topics={topics}
      searchPlaceholder={searchPlaceholder}
      searchIcon={searchIcon}
    />
  );
}

function render(props: HarnessProps = {}) {
  act(() => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        {/* A new region starts a new bar: the harness keeps its filters. */}
        <Harness key={props.region ?? ''} {...props} />
      </NextIntlClientProvider>,
    );
  });
}

const search = () => container.querySelector<HTMLInputElement>('#mentions-search');
const iconButton = (name: string) =>
  container.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`);
const tip = () => document.querySelector('[data-slot="tooltip-content"]');
const wait = () => act(async () => new Promise((resolve) => setTimeout(resolve, 400)));
const type = (input: HTMLInputElement, text: string) => {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!;
  act(() => {
    setter.call(input, text);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
};
const press = (el: HTMLElement, key: string) =>
  act(() => {
    el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
  });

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

describe('MentionsFilterBar', () => {
  it('searches prompts by default, and words the search as a tab asks', () => {
    render();
    expect(search()!.placeholder).toBe('Search prompts…');
    // The Perception tab words it as keywords; it still matches the prompts' text.
    render({ searchPlaceholder: messages.mentions.filters.searchPlaceholderPerception });
    expect(search()!.placeholder).toBe('Search keywords…');
  });

  it('shows the full-width field, named Search, when no icon is asked for (Answers)', () => {
    render();
    const field = search()!;
    expect(field.closest('.flex-1')).not.toBeNull();
    // As tall as the compact buttons beside it: its name is for screen readers, not above it.
    expect(field.className).toContain('h-8');
    const label = container.querySelector('label[for="mentions-search"]')!;
    expect(label.textContent).toBe('Search');
    expect(label.className).toContain('sr-only');
    expect(iconButton('Filter by prompt text')).toBeNull();
    type(field, 'best');
    expect(onChange).toHaveBeenLastCalledWith({ q: 'best' });
  });
});

// The redesign: compact buttons with their name inside ("Platform: All"), as on the Overview.
describe('the filters', () => {
  const trigger = (name: string) =>
    container.querySelector<HTMLElement>(`[role="combobox"][aria-label="${name}"]`);

  it('are compact buttons named Platform, Country and Topic, showing All, in that order', () => {
    render({ regions: ['us', 'de'], topics: [{ id: 't1', name: 'Espresso' }] as Topic[] });
    expect(
      [...container.querySelectorAll('[role="combobox"]')].map((b) => b.getAttribute('aria-label')),
    ).toEqual(['Platform', 'Country', 'Topic']);
    for (const name of ['Platform', 'Country', 'Topic']) {
      const button = trigger(name)!;
      expect(button.querySelector('[data-slot="select-value"]')!.textContent, name).toBe('All');
      expect(button.textContent!.startsWith(`${name}:All`)).toBe(true);
      expect(button.className).toContain('h-8');
    }
    // No label above them (outside Visibility the date range keeps its own).
    const labels = [...container.querySelectorAll('label')].map((l) => l.textContent);
    for (const name of ['Platform', 'Country', 'Topic']) expect(labels).not.toContain(name);
  });

  it('leave Country out for one country and Topic out with no topics, and show the value picked', () => {
    render({ regions: ['us'] });
    expect(trigger('Country')).toBeNull();
    expect(trigger('Topic')).toBeNull();
    render({ regions: ['us', 'de'], region: 'us' });
    expect(trigger('Country')!.textContent).toMatch(/^Country:.*United States/);
  });
});

describe('the search as an icon (Summary and Perception)', () => {
  const summary = messages.mentions.filters.searchSummary;
  const perception = messages.mentions.filters.searchPerception;

  it('is a small search button named for what it searches, with a hover tooltip', async () => {
    render({ searchIcon: summary });
    expect(search()).toBeNull();
    const button = iconButton('Filter by prompt text')!;
    expect(button).not.toBeNull();
    await act(async () => {
      button.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      button.dispatchEvent(new MouseEvent('mouseenter', { bubbles: false }));
      button.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
    });
    await wait();
    expect(tip()!.textContent).toBe('Filter by prompt text');

    render({ searchIcon: perception });
    expect(iconButton('Search keywords')).not.toBeNull();
  });

  it('opens the field in place on a click, focused, and filters as the person types', () => {
    render({
      searchIcon: summary,
      searchPlaceholder: messages.mentions.filters.searchPlaceholderSummary,
    });
    act(() => iconButton('Filter by prompt text')!.click());
    const field = search()!;
    expect(field.getAttribute('aria-label')).toBe('Filter by prompt text');
    expect(field.placeholder).toBe('Filter by prompt text…');
    expect(document.activeElement).toBe(field);
    expect(iconButton('Filter by prompt text')).toBeNull();
    type(field, 'best');
    expect(onChange).toHaveBeenLastCalledWith({ q: 'best' });
    // Emptied again, it stays open: the person is still in it.
    type(field, '');
    expect(search()).not.toBeNull();
  });

  it('closes with Escape on an empty field, giving the focus back to the button', () => {
    render({ searchIcon: perception });
    act(() => iconButton('Search keywords')!.click());
    press(search()!, 'Escape');
    expect(search()).toBeNull();
    expect(document.activeElement).toBe(iconButton('Search keywords'));
  });

  it('keeps the words on Escape: only an empty field closes that way', () => {
    render({ searchIcon: perception });
    act(() => iconButton('Search keywords')!.click());
    type(search()!, 'fast');
    press(search()!, 'Escape');
    expect(search()!.value).toBe('fast');
  });

  it('arrives open while the link holds words (?q=best), and the × clears and closes it', () => {
    render({ q: 'best', searchIcon: summary });
    const field = search()!;
    expect(field.value).toBe('best');
    // Arriving open takes no focus.
    expect(document.activeElement).not.toBe(field);
    act(() =>
      container.querySelector<HTMLButtonElement>('button[aria-label="Close search"]')!.click(),
    );
    expect(onChange).toHaveBeenLastCalledWith({ q: '' });
    expect(search()).toBeNull();
    expect(document.activeElement).toBe(iconButton('Filter by prompt text'));
  });
});
