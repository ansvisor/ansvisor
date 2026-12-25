import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Tabs, TabsList, TabsTrigger } from './tabs';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function tabs(variant: 'default' | 'sub' | 'area') {
  act(() =>
    root.render(
      <Tabs defaultValue="domains">
        <TabsList variant={variant}>
          <TabsTrigger value="domains">Domains</TabsTrigger>
          <TabsTrigger value="urls">URLs</TabsTrigger>
        </TabsList>
      </Tabs>,
    ),
  );
  return {
    list: container.querySelector<HTMLElement>('[data-slot="tabs-list"]')!,
    trigger: container.querySelector<HTMLElement>('[data-slot="tabs-trigger"]')!,
  };
}

describe('tabs speak the menu’s language (owner, 5 Dec 2026)', () => {
  it.each(['default', 'sub'] as const)(
    '%s: no band behind them in light mode, the picked tab a white chip with a soft edge',
    (variant) => {
      const { list, trigger } = tabs(variant);
      expect(list.className).toContain('bg-transparent');
      expect(list.className).toContain('dark:bg-muted');
      // It shows on the stone page and on a white card (owner, 6 Dec 2026).
      expect(trigger.className).toContain('data-active:bg-card');
      expect(trigger.className).toContain('data-active:shadow-[0_0_0_1px_rgb(28_26_23/8%)');
      expect(trigger.className).toContain('dark:data-active:bg-input/30');
      // A hover is a lighter white than the picked tab.
      expect(trigger.className).toContain('hover:bg-card/60');
    },
  );

  it('area: no hidden underline past the row, which Windows gave an up-down scrollbar', () => {
    const { trigger } = tabs('area');
    expect(trigger.className).toContain('group-data-[variant=area]/tabs-list:after:hidden');
  });

  it('area: the page’s tab is a white card with the gold under it, in light mode only (owner, 6 Dec 2026)', () => {
    const { trigger } = tabs('area');
    expect(trigger.className).toContain('group-data-[variant=area]/tabs-list:data-active:bg-card');
    expect(trigger.className).toContain('inset_0_-2px_0_var(--gold)');
    expect(trigger.className).toContain(
      'dark:group-data-[variant=area]/tabs-list:data-active:shadow-none',
    );
  });
});
