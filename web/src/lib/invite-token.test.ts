import { describe, expect, it } from 'vitest';
import { splitInviteToken } from './invite-token';

describe('splitInviteToken', () => {
  it('returns a plain token alone', () => {
    expect(splitInviteToken('abc123')).toEqual({ token: 'abc123', tokenHash: null, type: null });
  });

  it('splits the OTP a broken invite e-mail glued on', () => {
    expect(splitInviteToken('abc123&token_hash=h9&type=invite')).toEqual({
      token: 'abc123',
      tokenHash: 'h9',
      type: 'invite',
    });
  });

  it('drops other trailing parameters', () => {
    expect(splitInviteToken('abc123?utm=x')).toEqual({
      token: 'abc123',
      tokenHash: null,
      type: null,
    });
  });
});
