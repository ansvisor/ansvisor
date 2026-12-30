import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('globals.css', () => {
  it('keeps a sideways trackpad swipe from sending the browser back or forward a page', () => {
    const css = readFileSync(join(__dirname, 'globals.css'), 'utf8');
    expect(css).toMatch(/html,\s*body\s*\{\s*overscroll-behavior-x:\s*none;/);
  });
});

describe('the light theme’s menu', () => {
  const css = readFileSync(join(__dirname, 'globals.css'), 'utf8');
  const light = css.slice(css.indexOf('.light {')).split('}')[0];

  it('is an off-white a step lighter than the stone page, which stays (owner, 10 Dec 2026)', () => {
    expect(light).toContain('--background: #f0eeea;');
    expect(light).toContain('--sidebar: #f8f6f2;');
    expect(light).toContain('--sidebar-border: #e6e1d9;');
    expect(light).toContain('--card: oklch(1 0 0);');
  });

  it('shows a hover in a cream deep enough for the off-white, and keeps the light cream elsewhere', () => {
    expect(light).toContain('--sidebar-hover: #eeeae3;');
    expect(light).toContain('--sidebar-accent: #f2efe9;');
    expect(css).toMatch(/@utility menu-surface \{\s*--sidebar-accent: var\(--sidebar-hover\);/);
  });
});

describe('no corner light', () => {
  // Owner, 5 Dec 2026: the warm light in a card's corner goes everywhere.
  it('is gone from the styles', () => {
    const css = readFileSync(join(__dirname, 'globals.css'), 'utf8');
    expect(css).not.toContain('glow-corner');
  });
});

describe('dark mode B: the work area sits darker (owner, 5 Dec 2026)', () => {
  const css = readFileSync(join(__dirname, 'globals.css'), 'utf8');
  const dark = css.slice(css.indexOf('.dark {')).split('\n}')[0];

  it('gives the page and the menu one tone, and the cards a darker one', () => {
    expect(dark).toContain('--background: #1c1a17;');
    expect(dark).toContain('--sidebar: #1c1a17;');
    expect(dark).toContain('--card: #13120f;');
  });

  it('keeps the menu’s hover its usual accent', () => {
    expect(dark).toContain('--sidebar-accent: #2e2b26;');
    expect(dark).toContain('--sidebar-hover: #2e2b26;');
  });

  it('keeps menus that float a shade lighter than the page', () => {
    expect(dark).toContain('--popover: #24221e;');
  });
});

describe('motion’s own rules (mockup idea 17)', () => {
  const css = readFileSync(join(__dirname, 'globals.css'), 'utf8');

  it('has one fast and one medium speed for every move', () => {
    expect(css).toContain('--motion-fast: 150ms;');
    expect(css).toContain('--motion-medium: 250ms;');
  });

  it('stops every animation and transition with reduced motion, whatever its own rules', () => {
    expect(css).toMatch(
      /@media \(prefers-reduced-motion: reduce\) \{\s*\*,\s*\*::before,\s*\*::after \{\s*animation-duration: 0\.01ms !important;\s*animation-iteration-count: 1 !important;\s*transition-duration: 0\.01ms !important;/,
    );
  });
});

describe('native selects (owner, 31 Dec 2026)', () => {
  const css = readFileSync(join(__dirname, 'globals.css'), 'utf8');
  const rule = css.slice(css.indexOf('@utility select-arrow {')).split('\n}')[0];

  it('draw their arrow 12px in from the border, on the left in right-to-left languages', () => {
    expect(rule).toContain('appearance: none;');
    expect(rule).toContain('background-position: right 12px center;');
    expect(rule).toMatch(/:dir\(rtl\) \{\s*background-position: left 12px center;/);
  });

  it('take the arrow in each theme’s muted text colour', () => {
    const light = css.slice(css.indexOf('.light {')).split('\n}')[0];
    const dark = css.slice(css.indexOf('.dark {')).split('\n}')[0];
    for (const theme of [light, dark]) {
      const muted = /--muted-foreground: #([0-9a-f]{6});/.exec(theme)?.[1];
      expect(muted).toBeTruthy();
      expect(theme).toContain(`stroke='%23${muted}'`);
    }
  });
});
