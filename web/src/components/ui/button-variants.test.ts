// @vitest-environment node
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * buttonVariants lives in button-variants.ts, not 'use client', so server
 * components can style a link with it (#230). Taken from the 'use client'
 * button.tsx it is a client reference, and a server component calling it
 * crashes the page (Chat's unavailable page did). A file without
 * 'use client' takes it from button-variants.
 */

const SRC = join(__dirname, '../..');
const USE_CLIENT = /^\s*(?:(?:\/\/[^\n]*|\/\*[\s\S]*?\*\/)\s*)*['"]use client['"]/;
const FROM_CLIENT_BUTTON =
  /import\s*\{[^}]*\bbuttonVariants\b[^}]*\}\s*from\s*['"]@\/components\/ui\/button['"]/;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

describe('buttonVariants outside client components', () => {
  it('comes from button-variants, never from the client button', () => {
    const offenders = sourceFiles(SRC)
      .filter((path) => {
        const text = readFileSync(path, 'utf8');
        return !USE_CLIENT.test(text) && FROM_CLIENT_BUTTON.test(text);
      })
      .map((path) => relative(SRC, path));
    expect(offenders).toEqual([]);
  });
});

/**
 * The landing's light (glow-*, globals.css): the screen's one main button is
 * the `hero` variant, so every screen shines the same way, and each motion
 * stops with reduced motion.
 */
describe('the hero button', () => {
  const css = readFileSync(join(SRC, 'app/globals.css'), 'utf8');

  it('shines and pulses; the default button shines only on hover', async () => {
    const { buttonVariants } = await import('./button-variants');
    const hero = buttonVariants({ variant: 'hero' });
    expect(hero).toContain('glow-shine');
    expect(hero).toContain('glow-pulse');
    expect(hero).toContain('bg-primary');
    expect(buttonVariants()).toContain('glow-shine-hover');
    expect(buttonVariants()).not.toMatch(/glow-shine |glow-pulse/);
    expect(buttonVariants({ variant: 'outline' })).not.toMatch(/glow-/);
  });

  it('uses utilities globals.css defines, with gold tokens in both themes', () => {
    for (const name of ['glow-shine', 'glow-pulse', 'glow-corner']) {
      expect(css).toContain(`@utility ${name} {`);
    }
    // Under the utilities, so a button's own position class wins.
    expect(css).toMatch(/@layer components \{\s*\.glow-shine-hover \{/);
    expect(css.match(/--gold: #/g)).toHaveLength(2);
    expect(css.match(/--gold-foreground: #/g)).toHaveLength(2);
  });

  it('stops every glow motion with reduced motion', () => {
    const reduced = css.slice(css.lastIndexOf('@media (prefers-reduced-motion: reduce)'));
    expect(reduced).toContain('.glow-shine::after');
    expect(reduced).toContain('.glow-pulse');
    expect(reduced).toContain('.glow-shine-hover:hover::after');
  });
});
