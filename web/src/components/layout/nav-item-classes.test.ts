import { describe, expect, it } from 'vitest';
import { MENU_ACTIVE_ROW, NAV_ACTIVE, NAV_HOVER } from './nav-item-classes';

describe('the page you are on in the menu', () => {
  it('is a white card lifted off the stone menu, with no gold edge or dot (owner, 6 Dec 2026)', () => {
    expect(NAV_ACTIVE.split(' ')).toContain('bg-card');
    expect(NAV_ACTIVE).toMatch(/(^|\s)shadow-\[/);
    expect(NAV_ACTIVE).not.toMatch(/border-|before:|after:|bg-gold/);
  });

  it('keeps dark mode as it was: its tint and no shadow', () => {
    expect(NAV_ACTIVE).toContain('dark:bg-primary/10');
    expect(NAV_ACTIVE).toContain('dark:text-primary');
    expect(NAV_ACTIVE).toContain('dark:shadow-none');
  });

  it('is the same card in Chat’s menu, which keeps its dark fill', () => {
    expect(MENU_ACTIVE_ROW.split(' ')).toContain('bg-card');
    expect(MENU_ACTIVE_ROW).toContain('dark:bg-sidebar-accent');
    expect(MENU_ACTIVE_ROW).toContain('dark:shadow-none');
  });

  it('is never the same as a hover', () => {
    expect(NAV_HOVER).toContain('hover:bg-sidebar-accent/55');
  });
});
