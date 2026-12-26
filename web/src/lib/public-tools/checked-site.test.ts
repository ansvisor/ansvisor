import { afterEach, describe, expect, it, vi } from 'vitest';
import { checkedSite, forgetCheckedSite, keepCheckedSite } from './checked-site';

afterEach(() => {
  window.localStorage.clear();
  vi.useRealTimers();
});

describe('the site checked before signing up', () => {
  it('stays until setup drops it', () => {
    keepCheckedSite('brewline.example');
    expect(checkedSite()).toBe('brewline.example');
    expect(checkedSite()).toBe('brewline.example');
    forgetCheckedSite();
    expect(checkedSite()).toBeNull();
  });

  it('is dropped when it is old or isn’t a host', () => {
    vi.useFakeTimers();
    keepCheckedSite('brewline.example');
    vi.advanceTimersByTime(8 * 24 * 60 * 60 * 1000);
    expect(checkedSite()).toBeNull();
    keepCheckedSite('<b>x</b>');
    expect(checkedSite()).toBeNull();
    window.localStorage.setItem('ansvisor:checked-site', '{');
    expect(checkedSite()).toBeNull();
  });
});
