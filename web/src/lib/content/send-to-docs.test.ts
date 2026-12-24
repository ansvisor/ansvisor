import { beforeEach, describe, expect, it } from 'vitest';
import { lastSentDoc, rememberSentDoc } from './send-to-docs';

/** The last Doc sent from a draft, in this browser (#2173): only an address Google Docs gave. */
describe('lastSentDoc', () => {
  const store = new Map<string, string>();
  beforeEach(() => {
    store.clear();
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      value: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => void store.set(key, value),
      },
    });
  });

  it('remembers a draft’s and a brief’s last Doc apart', () => {
    rememberSentDoc('google-docs', 'd1', 'draft', 'https://docs.google.com/document/d/a/edit');
    expect(lastSentDoc('google-docs', 'd1', 'draft')?.url).toBe(
      'https://docs.google.com/document/d/a/edit',
    );
    expect(lastSentDoc('google-docs', 'd1', 'brief')).toBeNull();
    expect(lastSentDoc('google-docs', 'd2', 'draft')).toBeNull();
  });

  it('links nothing it didn’t make, and survives junk', () => {
    store.set(
      'ansvisor-docs:google-docs:d1:draft',
      JSON.stringify({ url: 'https://evil.example/doc', at: new Date().toISOString() }),
    );
    expect(lastSentDoc('google-docs', 'd1', 'draft')).toBeNull();
    store.set('ansvisor-docs:google-docs:d1:draft', '{not json');
    expect(lastSentDoc('google-docs', 'd1', 'draft')).toBeNull();
  });
});
