import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LightOnce, lightOnceScript } from './light-once';

/**
 * Every browser switches to light once (owner decision 2026-12-06), then
 * keeps whatever the person picks.
 */

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', 'true');
  window.localStorage.clear();
  document.documentElement.className = '';
  document.documentElement.style.colorScheme = '';
});

afterEach(() => vi.unstubAllEnvs());

/** Runs the page's inline script as the browser would, before React. */
const run = (id = '2026-12-06') => new Function(lightOnceScript(id, 'theme-light-once', 'theme'))();

describe('switching every browser to light once', () => {
  it('turns a dark browser light before the page paints, and marks it', () => {
    window.localStorage.setItem('theme', 'dark');
    document.documentElement.classList.add('dark');
    run();
    expect(window.localStorage.getItem('theme')).toBe('light');
    expect(window.localStorage.getItem('theme-light-once')).toBe('2026-12-06');
    expect(document.documentElement.classList.contains('light')).toBe(true);
    expect(document.documentElement.classList.contains('dark')).toBe(false);
    expect(document.documentElement.style.colorScheme).toBe('light');
  });

  it('also covers System and a browser with no theme yet', () => {
    window.localStorage.setItem('theme', 'system');
    run();
    expect(window.localStorage.getItem('theme')).toBe('light');
    window.localStorage.clear();
    run();
    expect(window.localStorage.getItem('theme')).toBe('light');
  });

  it('happens only once: dark picked afterwards stays', () => {
    run();
    window.localStorage.setItem('theme', 'dark');
    document.documentElement.className = 'dark';
    run();
    expect(window.localStorage.getItem('theme')).toBe('dark');
    expect(document.documentElement.classList.contains('dark')).toBe(true);
  });

  it('runs again only for a new id', () => {
    run();
    window.localStorage.setItem('theme', 'dark');
    run('2027-01-01');
    expect(window.localStorage.getItem('theme')).toBe('light');
  });

  it('is on the page on Ansvisor Cloud, and nothing self-hosted', () => {
    expect(renderToStaticMarkup(<LightOnce />)).toContain(
      lightOnceScript('2026-12-06', 'theme-light-once', 'theme'),
    );
    vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', 'false');
    expect(renderToStaticMarkup(<LightOnce />)).toBe('');
  });
});
