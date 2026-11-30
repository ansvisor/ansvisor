import { describe, expect, it } from 'vitest';
import { PROMPT_TEXT_VIEW_KEY, readPromptTextView, writePromptTextView } from './prompt-text-view';

/** The Tracked Prompts table's Full text | Compact choice, kept per browser. */

const memory = () => {
  const items = new Map<string, string>();
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
  };
};

describe('the prompt text view', () => {
  it('opens on Full text when nothing (readable) is stored', () => {
    expect(readPromptTextView(memory())).toBe('full');
    expect(readPromptTextView(null)).toBe('full');
    const odd = memory();
    odd.setItem(PROMPT_TEXT_VIEW_KEY, 'tiny');
    expect(readPromptTextView(odd)).toBe('full');
  });

  it('remembers Compact', () => {
    const storage = memory();
    writePromptTextView('compact', storage);
    expect(storage.getItem(PROMPT_TEXT_VIEW_KEY)).toBe('compact');
    expect(readPromptTextView(storage)).toBe('compact');
  });

  it('carries on when the storage throws (blocked or full)', () => {
    const blocked = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('full');
      },
    };
    expect(readPromptTextView(blocked)).toBe('full');
    expect(() => writePromptTextView('compact', blocked)).not.toThrow();
  });
});
