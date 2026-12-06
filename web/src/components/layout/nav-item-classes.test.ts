import { describe, expect, it } from 'vitest';
import { NAV_ACTIVE, NAV_HOVER } from './nav-item-classes';

describe('the page you are on in the menu', () => {
  it('is plain cream, with no gold edge at its start (owner, 5 Dec 2026)', () => {
    expect(NAV_ACTIVE).toContain('bg-sidebar-accent');
    expect(NAV_ACTIVE).not.toMatch(/shadow|gold/);
  });

  it('is never the same as a hover', () => {
    expect(NAV_HOVER).toContain('hover:bg-sidebar-accent/55');
  });
});
