/**
 * The invitation page's token, and the e-mail's OTP when a broken link glued
 * it on: `{token}&token_hash={hash}&type=invite` (lib/actions/team.ts
 * inviteEmailRedirect). A plain token comes back alone.
 */
export function splitInviteToken(raw: string): {
  token: string;
  tokenHash: string | null;
  type: string | null;
} {
  const at = raw.search(/[&?]/);
  if (at < 0) return { token: raw, tokenHash: null, type: null };
  const params = new URLSearchParams(raw.slice(at + 1));
  return {
    token: raw.slice(0, at),
    tokenHash: params.get('token_hash'),
    type: params.get('type'),
  };
}
