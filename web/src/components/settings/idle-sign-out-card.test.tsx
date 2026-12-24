import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const actions = vi.hoisted(() => ({
  saveIdleSignOut: vi.fn(async (): Promise<unknown> => ({ ok: true })),
}));
vi.mock('@/lib/actions/idle-sign-out', () => actions);
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/i18n/navigation', () => ({
  Link: ({
    href,
    children,
    className,
  }: {
    href: string;
    children: ReactNode;
    className?: string;
  }) => (
    <a href={href} className={className}>
      {children}
    </a>
  ),
}));
// A native <select> in place of Base UI's, so the test can pick a time.
vi.mock('@/components/ui/select', () => ({
  Select: ({
    items,
    value,
    onValueChange,
  }: {
    items: { value: string; label: string }[];
    value: string;
    onValueChange: (value: string) => void;
  }) => (
    <select
      data-testid="minutes"
      value={value}
      onChange={(event) => onValueChange(event.target.value)}
    >
      {items.map((item) => (
        <option key={item.value} value={item.value}>
          {item.label}
        </option>
      ))}
    </select>
  ),
  SelectTrigger: () => null,
  SelectValue: () => null,
  SelectContent: () => null,
  SelectItem: () => null,
}));

const { toast } = await import('sonner');
const { IdleSignOutCard } = await import('./idle-sign-out-card');

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.clearAllMocks();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

async function render(settings: { allowed: boolean; minutes: number | null }, onSaved = vi.fn()) {
  await act(async () =>
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <IdleSignOutCard settings={settings as never} onSaved={onSaved} />
      </NextIntlClientProvider>,
    ),
  );
  return onSaved;
}

const select = () => host.querySelector<HTMLSelectElement>('[data-testid="minutes"]')!;
const button = (text: string) =>
  [...host.querySelectorAll('button')].find((b) => b.textContent === text);
async function pick(value: string) {
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!;
    setter.call(select(), value);
    select().dispatchEvent(new Event('change', { bubbles: true }));
  });
}

describe('IdleSignOutCard', () => {
  it('offers Off and the presets, labelled as people read them', async () => {
    await render({ allowed: true, minutes: null });
    const labels = [...select().options].map((o) => o.textContent);
    expect(labels).toEqual([
      'Off',
      '15 minutes',
      '30 minutes',
      '1 hour',
      '2 hours',
      '4 hours',
      '8 hours',
      '12 hours',
    ]);
    expect(host.textContent).toContain("API keys and MCP connections aren't affected");
    // Nothing to save until something changes.
    expect(button('Save')).toBeUndefined();
  });

  it('saves the time picked, and Off as null', async () => {
    const onSaved = await render({ allowed: true, minutes: 60 });
    expect(host.textContent).toContain('On');
    await pick('30');
    await act(async () => button('Save')!.click());
    expect(actions.saveIdleSignOut).toHaveBeenLastCalledWith({ minutes: 30 });
    expect(onSaved).toHaveBeenCalled();
    expect(toast.success).toHaveBeenCalledWith('Saved');

    await pick('off');
    await act(async () => button('Save')!.click());
    expect(actions.saveIdleSignOut).toHaveBeenLastCalledWith({ minutes: null });
  });

  it('puts a change back with Cancel', async () => {
    await render({ allowed: true, minutes: 60 });
    await pick('15');
    await act(async () => button('Cancel')!.click());
    expect(select().value).toBe('60');
    expect(button('Save')).toBeUndefined();
  });

  it('says why a save was refused', async () => {
    actions.saveIdleSignOut.mockResolvedValueOnce({ ok: false, reason: 'plan' });
    await render({ allowed: true, minutes: null });
    await pick('15');
    await act(async () => button('Save')!.click());
    expect(toast.error).toHaveBeenCalledWith("Your plan doesn't include this.");
  });

  it('is locked on a plan without it, with the way to plans', async () => {
    await render({ allowed: false, minutes: null });
    expect(host.textContent).toContain('On Enterprise and agency plans');
    expect(host.querySelector('a')?.getAttribute('href')).toBe('/dashboard/settings/billing');
    expect(host.querySelector('[data-testid="minutes"]')).toBeNull();
  });
});
