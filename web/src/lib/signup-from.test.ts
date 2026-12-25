import { afterEach, describe, expect, it } from 'vitest';
import { IMPORT_TOOLS } from '@/lib/import-tools';
import {
  fromToolInCookies,
  fromToolOf,
  importSkipped,
  importToolById,
  keepFromTool,
  rememberImportSkipped,
  stripUnknownFrom,
} from './signup-from';
import { scrubUrl } from './analytics-privacy';

/** Values someone could put on the link that name no tool. */
const NOT_TOOLS = [
  '',
  'nope',
  'Otterly',
  'otterly ',
  '<b>otterly</b>',
  '//evil.example',
  'https://evil.example/otterly',
  '__proto__',
  'x'.repeat(50_000),
];

afterEach(() => keepFromTool(null));

describe('the tool a sign-up link names (#3842)', () => {
  it('knows every tool on the compare page by its id, and nothing else', () => {
    expect(IMPORT_TOOLS).toHaveLength(25);
    for (const tool of IMPORT_TOOLS) expect(importToolById(tool.id)).toBe(tool);
    for (const value of [...NOT_TOOLS, null, undefined, 3, {}, ['otterly']]) {
      expect(importToolById(value)).toBeNull();
    }
  });

  it('keeps the tool in a cookie, checked again when read', () => {
    keepFromTool(importToolById('peec-ai'));
    expect(document.cookie).toContain('ans_from_tool=peec-ai');
    expect(fromToolInCookies(document.cookie)?.name).toBe('Peec AI');
    keepFromTool(null);
    expect(document.cookie).not.toContain('ans_from_tool');
    expect(fromToolInCookies('a=1; ans_from_tool=https://evil.example')).toBeNull();
  });

  it("reads the account's own first, then the e-mail sign-up's, then this browser's", () => {
    const cookies = 'ans_from_tool=surfer';
    const user = {
      app_metadata: { from_tool: 'otterly' },
      user_metadata: { signup_from_tool: 'profound' },
    };
    expect(fromToolOf(user, cookies)?.id).toBe('otterly');
    expect(fromToolOf({ user_metadata: user.user_metadata }, cookies)?.id).toBe('profound');
    expect(fromToolOf({ user_metadata: { signup_from_tool: '<b>' } }, cookies)?.id).toBe('surfer');
    expect(fromToolOf({}, '')).toBeNull();
    expect(fromToolOf({ ...user, invited_at: '2026-12-25T00:00:00Z' }, cookies)).toBeNull();
  });

  it('takes an unknown value out of the address and out of what analytics gets', () => {
    for (const value of NOT_TOOLS) {
      const path = `/sign-up?from=${encodeURIComponent(value)}&plan=growth`;
      expect(stripUnknownFrom(path)).toBe('/sign-up?plan=growth');
      expect(scrubUrl(`https://app.ansvisor.com${path}`)).toBe(
        'https://app.ansvisor.com/sign-up?plan=growth',
      );
    }
    expect(stripUnknownFrom('/sign-up?from=otterly')).toBeNull();
    expect(stripUnknownFrom('/sign-up')).toBeNull();
    expect(scrubUrl('/en/sign-up?from=otterly')).toBe('/en/sign-up?from=otterly');
    // Other pages' own `from` stays.
    expect(scrubUrl('/dashboard/traffic?from=2026-12-01')).toBe(
      '/dashboard/traffic?from=2026-12-01',
    );
  });

  it('remembers a skipped import, for that brand alone', () => {
    rememberImportSkipped('b1');
    expect(importSkipped('b1')).toBe(true);
    expect(importSkipped('b2')).toBe(false);
    window.localStorage.clear();
  });
});
