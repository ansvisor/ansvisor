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
