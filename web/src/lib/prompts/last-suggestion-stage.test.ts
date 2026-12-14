import { afterEach, describe, expect, it } from 'vitest';
import { readLastSuggestionStage, writeLastSuggestionStage } from './last-suggestion-stage';

/** The stage of the suggestion list last asked for, per brand (Prompts › Suggestions). */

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

describe('last suggestion stage', () => {
  it('keeps the stage last asked for, per brand', () => {
    expect(readLastSuggestionStage('b1')).toBeNull();
    writeLastSuggestionStage('b1', 'choose');
    writeLastSuggestionStage('b1', 'learn');
    writeLastSuggestionStage('b2', 'balanced');
    expect(readLastSuggestionStage('b1')).toBe('learn');
    expect(readLastSuggestionStage('b2')).toBe('balanced');
  });

  it('reads a value it does not know as none', () => {
    localStorage.setItem('aeo:suggestion-stage:b1', 'later');
    expect(readLastSuggestionStage('b1')).toBeNull();
  });

  it('keeps none when storage is unavailable (private mode)', () => {
    const blocked = () => {
      throw new Error('denied');
    };
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      value: { getItem: blocked, setItem: blocked, removeItem: blocked },
    });
    expect(() => writeLastSuggestionStage('b1', 'choose')).not.toThrow();
    expect(readLastSuggestionStage('b1')).toBeNull();
  });
});
