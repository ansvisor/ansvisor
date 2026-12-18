import { describe, expect, it } from 'vitest';
import { inviteNeedsPassword } from './invite-password';

const invited = {
  email: 'ada@acme.example',
  app_metadata: { provider: 'email', providers: ['email'] },
  user_metadata: { invitation_token: 'tok' },
  invited_at: '2026-12-18T00:00:00Z',
};

describe('inviteNeedsPassword', () => {
  it('asks the account the invite e-mail created for a password', () => {
    expect(inviteNeedsPassword(invited, 'tok')).toBe(true);
  });

  it('never asks someone signed in with Google', () => {
    expect(
      inviteNeedsPassword({ ...invited, app_metadata: { providers: ['email', 'google'] } }, 'tok'),
    ).toBe(false);
    expect(
      inviteNeedsPassword(
        { app_metadata: { provider: 'google', providers: ['google'] }, user_metadata: {} },
        'tok',
      ),
    ).toBe(false);
  });

  it('never asks a Gmail address, which can always sign in with Google', () => {
    expect(inviteNeedsPassword({ ...invited, email: 'ada@gmail.com' }, 'tok')).toBe(false);
    expect(inviteNeedsPassword({ ...invited, email: 'Ada@GoogleMail.com' }, 'tok')).toBe(false);
    // A company address may not be Google's: it sets a password.
    expect(inviteNeedsPassword({ ...invited, email: 'ada@ansvisor.com' }, 'tok')).toBe(true);
  });

  it('never asks an account of their own from before', () => {
    // Signed up themselves: not invited.
    expect(inviteNeedsPassword({ ...invited, invited_at: undefined }, 'tok')).toBe(false);
    // Created by another, earlier invitation (and may have set a password since).
    expect(inviteNeedsPassword(invited, 'another')).toBe(false);
    expect(inviteNeedsPassword({ ...invited, user_metadata: {} }, 'tok')).toBe(false);
  });
});
