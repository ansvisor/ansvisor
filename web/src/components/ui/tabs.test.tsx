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
    '%s: no cream band behind them in light mode, the picked tab is the cream',
    (variant) => {
      const { list, trigger } = tabs(variant);
      expect(list.className).toContain('bg-transparent');
      expect(list.className).toContain('dark:bg-muted');
      expect(trigger.className).toContain('data-active:bg-sidebar-accent');
      // A hover is a lighter cream than the picked tab.
      expect(trigger.className).toContain('hover:bg-sidebar-accent/55');
    },
  );

  it('area: the page’s tab is a white card with the gold under it, in light mode only (owner, 6 Dec 2026)', () => {
    const { trigger } = tabs('area');
    expect(trigger.className).toContain('group-data-[variant=area]/tabs-list:data-active:bg-card');
    expect(trigger.className).toContain('inset_0_-2px_0_var(--gold)');
    expect(trigger.className).toContain(
      'dark:group-data-[variant=area]/tabs-list:data-active:shadow-none',
    );
  });
});
