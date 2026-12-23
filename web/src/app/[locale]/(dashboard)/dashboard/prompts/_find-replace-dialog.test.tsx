import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import messages from '../../../../../../messages/en.json';
import { FindReplaceDialog } from './_find-replace-dialog';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;
const mocks = vi.hoisted(() => ({ updatePrompt: vi.fn(), error: vi.fn() }));
vi.mock('@/lib/actions/prompt', () => ({ updatePrompt: mocks.updatePrompt }));
vi.mock('sonner', () => ({ toast: { error: mocks.error, success: vi.fn() } }));

let root: Root;
const done = vi.fn();
const close = vi.fn();
const apply = () =>
  Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.startsWith('Apply'))!;
beforeEach(async () => {
  vi.clearAllMocks();
  root = createRoot(document.createElement('div'));
  const texts = ['Paris cafes', 'Paris hotels', 'Paris museums'];
  await act(async () =>
    root.render(
      <NextIntlClientProvider locale="en" timeZone="UTC" messages={messages}>
        <FindReplaceDialog
          selected={texts.map((text, i) => ({ id: String(i), text }))}
          existing={[...texts, 'Lyon museums']}
          onDone={done}
          onClose={close}
        />
      </NextIntlClientProvider>,
    ),
  );
  const inputs = document.querySelectorAll<HTMLInputElement>('input:not([type=checkbox])');
  for (const [i, value] of ['Paris', 'Lyon'].entries()) {
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
        inputs[i],
        value,
      );
      inputs[i].dispatchEvent(new Event('input', { bubbles: true }));
    });
  }
});
afterEach(() => act(() => root.unmount()));
it('only saves checked, non-duplicate previews when Apply is clicked', async () => {
  expect(document.body.textContent).toContain('Paris cafes → Lyon cafes');
  expect(document.body.textContent).toContain('Skipped.');
  const boxes = document.querySelectorAll<HTMLInputElement>('input[type=checkbox]');
  expect(boxes[4].disabled).toBe(true);
  act(() => boxes[3].click());
  expect(mocks.updatePrompt).not.toHaveBeenCalled();
  await act(async () => apply().click());
  expect(mocks.updatePrompt.mock.calls).toEqual([['0', { text: 'Lyon cafes' }]]);
  expect(done).toHaveBeenCalledOnce();
  expect(close).toHaveBeenCalledOnce();
});
it('continues after a denied edit and refreshes partial success', async () => {
  mocks.updatePrompt.mockRejectedValueOnce(new Error('denied'));
  await act(async () => apply().click());
  expect(mocks.updatePrompt).toHaveBeenCalledTimes(2);
  expect(mocks.error).toHaveBeenCalledWith('Saved 1. Could not update 1.');
  expect(done).toHaveBeenCalledOnce();
});
