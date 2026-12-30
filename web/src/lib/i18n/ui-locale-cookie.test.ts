// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  UI_LOCALE_COOKIE_MAX_AGE,
  isSecureRequest,
  uiLocaleCookieOptions,
} from './ui-locale-cookie';

function makeHeaders(map: Record<string, string>) {
  const lower = Object.fromEntries(Object.entries(map).map(([k, v]) => [k.toLowerCase(), v]));
  return { get: (name: string) => lower[name.toLowerCase()] ?? null };
}

describe('isSecureRequest', () => {
  it('returns true when x-forwarded-proto starts with https', () => {
    expect(isSecureRequest(makeHeaders({ 'x-forwarded-proto': 'https' }), 'http://app.local')).toBe(
      true,
    );
    expect(
      isSecureRequest(makeHeaders({ 'x-forwarded-proto': 'HTTPS, http' }), 'http://app.local'),
    ).toBe(true);
  });

  it('returns false when x-forwarded-proto starts with http', () => {
    expect(
      isSecureRequest(makeHeaders({ 'x-forwarded-proto': 'http' }), 'https://app.example.com'),
    ).toBe(false);
    expect(
      isSecureRequest(
        makeHeaders({ 'x-forwarded-proto': 'http, https' }),
        'https://app.example.com',
      ),
    ).toBe(false);
  });

  it('falls back to the request URL protocol when x-forwarded-proto is absent', () => {
    expect(isSecureRequest(makeHeaders({}), 'https://app.example.com/dashboard')).toBe(true);
    expect(isSecureRequest(makeHeaders({}), 'http://localhost:3000/dashboard')).toBe(false);
    expect(isSecureRequest(makeHeaders({}), 'http://self-hosted.internal/dashboard')).toBe(false);
  });

  it('returns false when neither header nor valid URL indicates https', () => {
    expect(isSecureRequest(makeHeaders({}))).toBe(false);
    expect(isSecureRequest(makeHeaders({}), 'not a url')).toBe(false);
  });
});

describe('uiLocaleCookieOptions', () => {
  it('returns standard cookie options with the given secure flag', () => {
    expect(uiLocaleCookieOptions(true)).toEqual({
      path: '/',
      maxAge: UI_LOCALE_COOKIE_MAX_AGE,
      sameSite: 'lax',
      secure: true,
    });
    expect(uiLocaleCookieOptions(false)).toEqual({
      path: '/',
      maxAge: UI_LOCALE_COOKIE_MAX_AGE,
      sameSite: 'lax',
      secure: false,
    });
  });
});
