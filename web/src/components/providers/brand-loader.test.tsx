import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Brand } from '@/types';

/**
 * The brand on screen lives in the browser (the brand store); BrandLoader
 * hands it to the server in a cookie, so /dashboard opens the home for that
 * brand (readMyHome): a brand with no answers yet opens on Tracked Prompts.
 */

// An in-memory localStorage for the brand store: the test environment has none.
vi.hoisted(() => {
  const memory = new Map<string, string>();
  Object.defineProperty(window, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => memory.get(key) ?? null,
      setItem: (key: string, value: string) => memory.set(key, String(value)),
      removeItem: (key: string) => memory.delete(key),
      clear: () => memory.clear(),
    },
  });
});

const { useBrandStore } = await import('@/stores/use-brand-store');
const { BrandLoader } = await import('./brand-loader');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement;
let root: Root;

const brand = (id: string) => ({ id, name: id, domains: [] }) as unknown as Brand;
const cookieBrand = () => /(?:^|; )ansvisor_active_brand=([^;]*)/.exec(document.cookie)?.[1];

beforeEach(() => {
  document.cookie = 'ansvisor_active_brand=; path=/; max-age=0';
  useBrandStore.setState({ brands: [], activeBrandId: null, loaded: false });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('BrandLoader', () => {
  it('writes the brand on screen to the cookie, and again when it changes', () => {
    act(() => root.render(<BrandLoader brands={[brand('b1'), brand('b2')]} />));
    expect(cookieBrand()).toBe('b1');
    act(() => useBrandStore.getState().setActiveBrand('b2'));
    expect(cookieBrand()).toBe('b2');
  });

  it('writes nothing without a brand', () => {
    act(() => root.render(<BrandLoader brands={[]} />));
    expect(cookieBrand()).toBeUndefined();
  });
});
