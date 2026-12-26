// @vitest-environment node
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { pageExists } from './app-pages';

const tempDirs: string[] = [];

function makeTempApp(files: string[]): string {
  const root = mkdtempSync(path.join(tmpdir(), 'app-pages-'));
  tempDirs.push(root);
  for (const file of files) {
    const full = path.join(root, file);
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, '');
  }
  return root;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('pageExists', () => {
  it('matches static routes through route groups and ignores query strings', () => {
    expect(pageExists('/dashboard/insights')).toBe(true);
    expect(pageExists('/dashboard/insights?tab=overview')).toBe(true);
  });

  it('matches single dynamic segment routes', () => {
    expect(pageExists('/dashboard/prompts/abc')).toBe(true);
  });

  it('matches required catch-all routes ([...param]) for one or more segments only', () => {
    expect(pageExists('/dashboard/x/demo')).toBe(true);
    expect(pageExists('/dashboard/x/demo/overview')).toBe(true);
    expect(pageExists('/dashboard/x')).toBe(false);
  });

  it('matches optional catch-all routes ([[...param]]) for zero or more segments', () => {
    expect(pageExists('/dashboard/action-center/agents')).toBe(true);
    expect(pageExists('/dashboard/action-center/agents/abc')).toBe(true);
    expect(pageExists('/dashboard/chat/agents')).toBe(true);
    expect(pageExists('/dashboard/chat/agents/abc')).toBe(true);
    expect(pageExists('/dashboard/chat/agents/abc/def')).toBe(true);
  });

  it('returns false for missing routes', () => {
    expect(pageExists('/dashboard/does-not-exist')).toBe(false);
    expect(pageExists('/dashboard/insights/extra/segment')).toBe(false);
  });

  it('requires page.tsx inside catch-all folders and resolves them inside route groups', () => {
    const app = makeTempApp([
      'dashboard/(ext)/grouped/[...slug]/page.tsx',
      'dashboard/optional/[[...path]]/page.tsx',
    ]);
    mkdirSync(path.join(app, 'dashboard/empty-catchall/[...slug]'), { recursive: true });
    mkdirSync(path.join(app, 'dashboard/empty-optional/[[...path]]'), { recursive: true });

    expect(pageExists('/dashboard/grouped', app)).toBe(false);
    expect(pageExists('/dashboard/grouped/one', app)).toBe(true);
    expect(pageExists('/dashboard/grouped/one/two', app)).toBe(true);

    expect(pageExists('/dashboard/optional', app)).toBe(true);
    expect(pageExists('/dashboard/optional/one', app)).toBe(true);
    expect(pageExists('/dashboard/optional/one/two', app)).toBe(true);

    expect(pageExists('/dashboard/empty-catchall/one', app)).toBe(false);
    expect(pageExists('/dashboard/empty-optional', app)).toBe(false);
    expect(pageExists('/dashboard/empty-optional/one', app)).toBe(false);
  });
});
