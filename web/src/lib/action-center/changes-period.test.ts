import { afterEach, describe, expect, it } from 'vitest';
import { readChangesPeriod, writeChangesPeriod } from './changes-period';

// An in-memory localStorage: the test environment has none.
const store = new Map<string, string>();
const memoryStorage = {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => void store.set(key, value),
  removeItem: (key: string) => void store.delete(key),
  clear: () => store.clear(),
};
Object.defineProperty(window, 'localStorage', { configurable: true, value: memoryStorage });

afterEach(() => {
  Object.defineProperty(window, 'localStorage', { configurable: true, value: memoryStorage });
  localStorage.clear();
});

describe("Today's changes: the period picked", () => {
  it('is kept per brand', () => {
    expect(readChangesPeriod('b1')).toBeNull();
    writeChangesPeriod('b1', '30d');
    writeChangesPeriod('b2', 'yesterday');
    expect(readChangesPeriod('b1')).toBe('30d');
    expect(readChangesPeriod('b2')).toBe('yesterday');
  });

  it('reads anything else, or no storage, as none', () => {
    localStorage.setItem('aeo:today-changes-period:b1', '14d');
    expect(readChangesPeriod('b1')).toBeNull();
    const throwing = {
      ...memoryStorage,
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('denied');
      },
    };
    Object.defineProperty(window, 'localStorage', { configurable: true, value: throwing });
    expect(() => writeChangesPeriod('b1', '7d')).not.toThrow();
    expect(readChangesPeriod('b1')).toBeNull();
  });
});
