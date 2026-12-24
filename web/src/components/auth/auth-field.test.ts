import { describe, expect, it } from 'vitest';
import { AUTH_FIELD, AUTH_OAUTH_BUTTON, authSubmitClass, passwordStrength } from './auth-field';

/**
 * The auth forms' one shape (the approved mockup, 2026-12-05): 48px fields and
 * buttons, a thin gold ring on focus, light crossing the button while it works.
 */
describe('the auth fields and buttons', () => {
  it('gives fields, Google/GitHub and the main button the same 48px shape', () => {
    for (const cls of [AUTH_FIELD, AUTH_OAUTH_BUTTON, authSubmitClass('idle')]) {
      expect(cls).toContain('h-12');
      expect(cls).toContain('rounded-[14px]');
    }
  });

  it('rings a field in gold when it has focus', () => {
    expect(AUTH_FIELD).toContain('focus-visible:border-gold');
    expect(AUTH_FIELD).toContain('focus-visible:ring-gold/20');
  });

  it('sends light across the button only while it works, at full strength', () => {
    expect(authSubmitClass('idle')).not.toContain('glow-shine');
    expect(authSubmitClass('loading')).toContain('glow-shine');
    expect(authSubmitClass('loading')).toContain('disabled:opacity-100');
    expect(authSubmitClass('done')).not.toContain('glow-shine');
  });
});

describe('passwordStrength', () => {
  it.each([
    ['', 0],
    ['abc', 1],
    ['abcdefgh', 1],
    ['abcdefgh1', 2],
    ['abcdefgh1!', 3],
    ['abcdefghijk1!', 4],
  ])('rates %j as %i of 4', (password, score) => {
    expect(passwordStrength(password)).toBe(score);
  });
});
