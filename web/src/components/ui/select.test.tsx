import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './select';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(() => {
  document.body.innerHTML = '';
});

async function openSelect(content: React.ReactNode) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () =>
    root.render(
      <Select defaultValue="c" defaultOpen>
        <SelectTrigger>
          <SelectValue />
        </SelectTrigger>
        {content}
      </Select>,
    ),
  );
  return root;
}

describe('SelectContent', () => {
  it('opens below its trigger by default, not over it at the chosen item', async () => {
    const root = await openSelect(
      <SelectContent>
        <SelectItem value="a">A</SelectItem>
        <SelectItem value="b">B</SelectItem>
        <SelectItem value="c">C</SelectItem>
      </SelectContent>,
    );
    const popup = document.querySelector('[data-slot="select-content"]');
    expect(popup?.getAttribute('data-align-trigger')).toBe('false');
    await act(async () => root.unmount());
  });

  it('still aligns the chosen item over the trigger when asked to', async () => {
    const root = await openSelect(
      <SelectContent alignItemWithTrigger>
        <SelectItem value="c">C</SelectItem>
      </SelectContent>,
    );
    const popup = document.querySelector('[data-slot="select-content"]');
    expect(popup?.getAttribute('data-align-trigger')).toBe('true');
    await act(async () => root.unmount());
  });
});
