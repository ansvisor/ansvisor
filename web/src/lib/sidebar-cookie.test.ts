import { describe, expect, it } from 'vitest';
import { isSidebarCollapsedValue, SIDEBAR_COOKIE, sidebarCookie } from './sidebar-cookie';

describe('the menu’s cookie', () => {
  it('reads back what it wrote, and closed without one', () => {
    const value = (cookie: string) => cookie.split(';')[0].slice(SIDEBAR_COOKIE.length + 1);
    expect(isSidebarCollapsedValue(value(sidebarCookie(true, { secure: true })))).toBe(true);
    expect(isSidebarCollapsedValue(value(sidebarCookie(false, { secure: true })))).toBe(false);
    expect(isSidebarCollapsedValue(undefined)).toBe(true);
  });

  it('is sent over https only where the page is', () => {
    expect(sidebarCookie(false, { secure: true })).toContain('; Secure');
    expect(sidebarCookie(false, { secure: false })).not.toContain('Secure');
  });
});
