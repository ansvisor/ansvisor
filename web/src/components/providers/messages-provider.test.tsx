import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { useTimeZone, useTranslations } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(
  globalThis as typeof globalThis & {
    IS_REACT_ACT_ENVIRONMENT: boolean;
  }
).IS_REACT_ACT_ENVIRONMENT = true;

const loadMessages = vi.hoisted(() => vi.fn());
vi.mock('@/i18n/messages', () => ({ loadMessages }));

function Save() {
  const t = useTranslations('common');
  return (
    <p>
      {t('save')} {useTimeZone()}
    </p>
  );
}

let container: HTMLDivElement;
beforeEach(() => {
  vi.resetModules();
  loadMessages.mockReset();
  container = document.createElement('div');
  document.body.appendChild(container);
});
afterEach(() => container.remove());

async function show(locale: 'en' | 'tr') {
  const { MessagesProvider } = await import('./messages-provider');
  const root = createRoot(container);
  await act(async () => {
    root.render(
      <MessagesProvider locale={locale} timeZone="UTC">
        <Save />
      </MessagesProvider>,
    );
  });
  return { root, MessagesProvider };
}

describe('the interface texts', () => {
  it('come from the language’s own file, with the server’s time zone', async () => {
    loadMessages.mockResolvedValue({ common: { save: 'Kaydet' } });
    await show('tr');
    expect(container.textContent).toBe('Kaydet UTC');
    expect(loadMessages).toHaveBeenCalledWith('tr');
  });

  it('are read once, however often the layout renders again', async () => {
    loadMessages.mockResolvedValue({ common: { save: 'Save' } });
    const { root, MessagesProvider } = await show('en');
    await act(async () => {
      root.render(
        <MessagesProvider locale="en" timeZone="UTC">
          <Save />
        </MessagesProvider>,
      );
    });
    expect(container.textContent).toBe('Save UTC');
    expect(loadMessages).toHaveBeenCalledTimes(1);
  });
});
