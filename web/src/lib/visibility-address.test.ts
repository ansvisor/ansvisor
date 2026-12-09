import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { rememberedVisibilityAddress, rememberVisibilityAddress } from './visibility-address';

/**
 * The Visibility tab left last in this browser tab, with its address: the
 * menu's Visibility links on other pages open it again (components/brand-
 * visibility/tabs.tsx).
 */

const memory = new Map<string, string>();
const storage = {
  getItem: (key: string) => memory.get(key) ?? null,
  setItem: (key: string, value: string) => void memory.set(key, String(value)),
  removeItem: (key: string) => void memory.delete(key),
  clear: () => memory.clear(),
};

beforeEach(() => {
  memory.clear();
  Object.defineProperty(window, 'sessionStorage', { configurable: true, value: storage });
});
afterEach(() => {
  window.history.replaceState(null, '', '/');
});

const leave = (path: string, brandId: string | null = 'b1') => {
  window.history.replaceState(null, '', path);
  rememberVisibilityAddress(brandId);
};

describe('the Visibility address kept', () => {
  it('is the tab left last, with its whole address, for the same brand', () => {
    leave('/dashboard/insights?range=90d&stage=choose&topic=t1');
    expect(rememberedVisibilityAddress('b1')).toEqual({
      tab: 'overview',
      search: '?range=90d&stage=choose&topic=t1',
    });

    leave('/en/dashboard/citations?preset=30d&platform=claude');
    expect(rememberedVisibilityAddress('b1')).toEqual({
      tab: 'citations',
      search: '?preset=30d&platform=claude',
    });
  });

  it('carries only the range and the stage to another brand', () => {
    leave(
      '/dashboard/insights?range=custom&from=2026-10-01&to=2026-10-31&stage=learn&model=claude&region=TR&topic=t1',
    );
    expect(rememberedVisibilityAddress('b2')).toEqual({
      tab: 'overview',
      search: '?range=custom&from=2026-10-01&to=2026-10-31&stage=learn',
    });
    leave('/dashboard/mentions?topic=t1');
    expect(rememberedVisibilityAddress('b2')).toEqual({ tab: 'mentions', search: '' });
  });

  it('is not Product Visibility’s, nor a page off Visibility', () => {
    leave('/dashboard/insights?range=7d');
    leave('/dashboard/shopping?range=30d');
    leave('/dashboard/prompts?range=90d');
    expect(rememberedVisibilityAddress('b1')).toEqual({ tab: 'overview', search: '?range=7d' });
  });

  it('is nothing before a tab was open, or when what is kept is unreadable', () => {
    expect(rememberedVisibilityAddress('b1')).toBeNull();
    memory.set('ansvisor.visibility-address', '{not json');
    expect(rememberedVisibilityAddress('b1')).toBeNull();
    memory.set('ansvisor.visibility-address', JSON.stringify({ tab: 'products', search: '' }));
    expect(rememberedVisibilityAddress('b1')).toBeNull();
  });

  it('never throws when the browser keeps nothing', () => {
    Object.defineProperty(window, 'sessionStorage', {
      configurable: true,
      get() {
        throw new Error('blocked');
      },
    });
    expect(() => leave('/dashboard/insights?range=7d')).not.toThrow();
    expect(rememberedVisibilityAddress('b1')).toBeNull();
  });
});
