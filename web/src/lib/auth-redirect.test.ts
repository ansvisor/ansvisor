import { describe, expect, it } from 'vitest';
import { redirectToPage } from './auth-redirect';

/** On from the auth routes to a page of this site, on the address the visitor used. */

describe('redirectToPage', () => {
  it('names only the page, with its query and hash', () => {
    const res = redirectToPage('/dashboard/settings?tab=notifications#team');
    expect(res.status).toBe(307);
    expect(res.headers.get('location')).toBe('/dashboard/settings?tab=notifications#team');
  });

  it('sends anything that would leave the site to the dashboard', () => {
    for (const path of [
      '//evil.example',
      '/\\evil.example',
      'https://evil.example/dashboard',
      'evil.example',
      '',
    ]) {
      expect(redirectToPage(path).headers.get('location'), path).toBe('/dashboard');
    }
  });
});
