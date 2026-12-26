import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import { TopicAccordion } from './topic-accordion';

/** A topic's suggested prompts as a checklist: ticked ones are the ones kept. */

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const data = {
  topic: 'Coffee',
  prompts: [
    { text: 'best coffee beans online', picked: true },
    { text: 'cheapest coffee grinder', picked: false },
  ],
};

async function render(onTogglePrompt = vi.fn(), defaultOpen = true) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <TopicAccordion
          data={data}
          defaultOpen={defaultOpen}
          onRemoveTopic={vi.fn()}
          onAddPrompt={vi.fn()}
          onTogglePrompt={onTogglePrompt}
        />
      </NextIntlClientProvider>,
    );
  });
  return { container, root };
}

describe('TopicAccordion', () => {
  it('lists each prompt with its tick and counts the ticked ones', async () => {
    const { container, root } = await render();
    expect(container.textContent).toContain('1 of 2 ticked');
    const boxes = container.querySelectorAll('[role="checkbox"]');
    expect([...boxes].map((b) => b.getAttribute('aria-checked'))).toEqual(['true', 'false']);
    expect(container.textContent).toContain('cheapest coffee grinder');
    act(() => root.unmount());
  });

  it('reports the index of the prompt whose box is clicked', async () => {
    const onToggle = vi.fn();
    const { container, root } = await render(onToggle);
    await act(async () =>
      container.querySelectorAll<HTMLButtonElement>('[role="checkbox"]')[1].click(),
    );
    expect(onToggle).toHaveBeenCalledExactlyOnceWith(1);
    act(() => root.unmount());
  });

  it('names every button and field for screen readers, and says whether the topic is open (#3443)', async () => {
    const { container, root } = await render();
    const buttons = [...container.querySelectorAll('button')];
    // A prompt's box is named by the label around it.
    expect(
      buttons.filter(
        (b) => !b.getAttribute('aria-label') && !b.textContent?.trim() && !b.closest('label'),
      ),
    ).toEqual([]);
    expect(container.querySelector('[aria-label="Options for Coffee"]')).not.toBeNull();
    expect(container.querySelector('button[aria-label="Add prompt"]')).not.toBeNull();
    expect(container.querySelector('button[aria-label="Clear the new prompt"]')).not.toBeNull();
    expect(container.querySelector('input[aria-label="New prompt in Coffee"]')).not.toBeNull();
    const toggle = buttons.find((b) => b.textContent?.startsWith('Coffee'))!;
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    await act(async () => toggle.click());
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    act(() => root.unmount());
  });

  it('keeps the prompts hidden until the topic is opened', async () => {
    const { container, root } = await render(vi.fn(), false);
    expect(container.querySelector('[role="checkbox"]')).toBeNull();
    await act(async () => container.querySelector<HTMLButtonElement>('button')!.click());
    expect(container.querySelectorAll('[role="checkbox"]')).toHaveLength(2);
    act(() => root.unmount());
  });

  it('selects all and clears the topic from its header, without opening it', async () => {
    const onPickAll = vi.fn();
    const onClear = vi.fn();
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    const draw = (canPickAll: boolean, picked: boolean) =>
      act(async () => {
        root.render(
          <NextIntlClientProvider locale="en" messages={messages}>
            <TopicAccordion
              data={{
                topic: 'Coffee',
                prompts: data.prompts.map((p) => ({ ...p, picked: picked && p.picked })),
              }}
              onRemoveTopic={vi.fn()}
              onAddPrompt={vi.fn()}
              onTogglePrompt={vi.fn()}
              onPickAll={onPickAll}
              onClear={onClear}
              canPickAll={canPickAll}
            />
          </NextIntlClientProvider>,
        );
      });
    const button = (label: string) =>
      container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;

    await draw(true, true);
    expect(container.querySelector('[role="checkbox"]')).toBeNull();
    expect(button('Select all prompts in Coffee').textContent).toBe('Select all');
    await act(async () => button('Select all prompts in Coffee').click());
    await act(async () => button('Clear the prompts in Coffee').click());
    expect(onPickAll).toHaveBeenCalledOnce();
    expect(onClear).toHaveBeenCalledOnce();

    // Nothing to tick (or no room), nothing to clear: both are off.
    await draw(false, false);
    expect(button('Select all prompts in Coffee').disabled).toBe(true);
    expect(button('Clear the prompts in Coffee').disabled).toBe(true);
    act(() => root.unmount());
  });

  it('labels a prompt written for a funnel stage, and none typed in', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => {
      root.render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TopicAccordion
            data={{
              topic: 'Coffee',
              prompts: [
                { text: 'best coffee beans online', picked: true, stage: 'choose' },
                { text: 'my own coffee question', picked: true },
              ],
            }}
            defaultOpen
            onRemoveTopic={vi.fn()}
            onAddPrompt={vi.fn()}
            onTogglePrompt={vi.fn()}
          />
        </NextIntlClientProvider>,
      );
    });
    const rows = [...container.querySelectorAll('[data-slot="prompt-pick"]')];
    expect(rows[0].querySelector('[data-stage="choose"]')?.textContent).toBe('Choose · BOFU');
    expect(rows[1].querySelector('[data-stage]')).toBeNull();
    act(() => root.unmount());
    container.remove();
  });

  it('has no header buttons where the page offers none', async () => {
    const { container, root } = await render();
    expect(container.textContent).not.toContain('Select all');
    act(() => root.unmount());
  });
});
