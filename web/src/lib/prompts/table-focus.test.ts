import { describe, expect, it } from 'vitest';
import { TABLE_FOCUS_KEY, escapeLeavesFocus, readTableFocus, writeTableFocus } from './table-focus';

function memoryStorage() {
  const items = new Map<string, string>();
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
  };
}

describe('focus mode, kept in this browser', () => {
  it('is off until chosen, and remembers on and off', () => {
    const storage = memoryStorage();
    expect(readTableFocus(storage)).toBe(false);
    writeTableFocus(storage, true);
    expect(storage.getItem(TABLE_FOCUS_KEY)).toBe('1');
    expect(readTableFocus(storage)).toBe(true);
    writeTableFocus(storage, false);
    expect(storage.getItem(TABLE_FOCUS_KEY)).toBeNull();
    expect(readTableFocus(storage)).toBe(false);
  });

  it('is off, and switching still works, when storage is blocked or missing', () => {
    const blocked = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
      removeItem: () => {
        throw new Error('blocked');
      },
    };
    expect(readTableFocus(blocked)).toBe(false);
    expect(() => writeTableFocus(blocked, true)).not.toThrow();
    expect(readTableFocus(null)).toBe(false);
  });
});

describe('escapeLeavesFocus', () => {
  const page = (html = '') => {
    const doc = document.implementation.createHTMLDocument('page');
    doc.body.innerHTML = html;
    return doc;
  };
  const esc = (target: Element | null = null, extra: Partial<KeyboardEvent> = {}) => ({
    key: 'Escape',
    defaultPrevented: false,
    isComposing: false,
    target,
    ...extra,
  });

  it('leaves on Esc with nothing open', () => {
    expect(escapeLeavesFocus(esc(), page('<button>Table</button>'))).toBe(true);
  });

  it('ignores other keys and an Esc already handled or composing', () => {
    expect(escapeLeavesFocus({ ...esc(), key: 'Enter' }, page())).toBe(false);
    expect(escapeLeavesFocus(esc(null, { defaultPrevented: true }), page())).toBe(false);
    expect(escapeLeavesFocus(esc(null, { isComposing: true }), page())).toBe(false);
  });

  it('lets a field have its Esc (the search folds)', () => {
    const doc = page('<input aria-label="Search prompts" /><div contenteditable="true"></div>');
    expect(escapeLeavesFocus(esc(doc.querySelector('input')), doc)).toBe(false);
    expect(escapeLeavesFocus(esc(doc.querySelector('[contenteditable]')), doc)).toBe(false);
  });

  it('lets an open popup close first, but not one closing or hidden', () => {
    expect(escapeLeavesFocus(esc(), page('<div role="menu"></div>'))).toBe(false);
    expect(escapeLeavesFocus(esc(), page('<div role="listbox"></div>'))).toBe(false);
    expect(escapeLeavesFocus(esc(), page('<div role="dialog"></div>'))).toBe(false);
    expect(escapeLeavesFocus(esc(), page('<div role="dialog" data-closed></div>'))).toBe(true);
    expect(escapeLeavesFocus(esc(), page('<div hidden><div role="menu"></div></div>'))).toBe(true);
  });
});
