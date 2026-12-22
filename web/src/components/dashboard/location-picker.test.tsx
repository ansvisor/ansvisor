import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';

/** The location picker, on the engines' countries (PROMPT-015e). */

const getTrackingCountries = vi.hoisted(() => vi.fn());
vi.mock('@/lib/actions/tracking-countries', () => ({ getTrackingCountries }));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.resetModules();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

async function open() {
  const { LocationPicker } = await import('./location-picker');
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <LocationPicker value={[]} onChange={() => {}} maxSelectable={null} allowEmpty />
      </NextIntlClientProvider>,
    );
  });
  const trigger = container.querySelector('button') as HTMLButtonElement;
  await act(async () => trigger.click());
  return document.body.textContent ?? '';
}

describe('LocationPicker', () => {
  it('offers the countries the engines answer from, says which engines miss one, and cities only where Google answers', async () => {
    getTrackingCountries.mockResolvedValue([
      { code: 'US', models: ['chatgpt', 'gemini', 'aimode'] },
      { code: 'TR', models: ['chatgpt', 'gemini', 'aimode'] },
      { code: 'BO', models: ['chatgpt', 'aimode'] },
      { code: 'DE', models: ['chatgpt', 'gemini'] },
    ]);
    const text = await open();
    expect(text).toContain('Bolivia');
    expect(text).toContain('Country · not on Gemini');
    // No Google engine in Germany: its cities aren't offered; Türkiye's are.
    expect(text).toContain('İstanbul');
    expect(text).not.toContain('Berlin');
    // A brand region no engine answers from isn't offered.
    expect(text).not.toContain('Japan');
  });

  it('names the picker, its pop-up and its search for screen readers (#3452)', async () => {
    getTrackingCountries.mockResolvedValue([]);
    await open();
    const trigger = container.querySelector('[role="combobox"]');
    expect(trigger?.getAttribute('aria-label')).toBe('Locations');
    const popup = document.querySelector('[data-slot="combobox-content"]');
    expect(popup?.getAttribute('aria-label')).toBe('Locations');
    expect(popup?.querySelector('input')?.getAttribute('aria-label')).toBeTruthy();
  });

  it("falls back to its own list when the engines' countries were never read", async () => {
    getTrackingCountries.mockResolvedValue([]);
    const text = await open();
    expect(text).toContain('Japan');
    expect(text).toContain('Berlin');
  });
});
