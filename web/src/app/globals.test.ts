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
  it('is white like the cards, with the buttons’ light cream on its selected item', () => {
    const css = readFileSync(join(__dirname, 'globals.css'), 'utf8');
    const light = css.slice(css.indexOf('.light {')).split('}')[0];
    expect(light).toContain('--sidebar: #ffffff;');
    expect(light).toContain('--sidebar-accent: #f2efe9;');
  });
});

describe('the warm corner light', () => {
  it('shows in light mode only: on a dark page it reads as a grey smudge', () => {
    const css = readFileSync(join(__dirname, 'globals.css'), 'utf8');
    const utility = css.slice(css.indexOf('@utility glow-corner {')).split('\n}\n')[0];
    expect(utility).toMatch(/html\.dark &::after \{\s*display: none;/);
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
