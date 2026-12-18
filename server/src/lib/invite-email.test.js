import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The invite e-mail for an address that already has an account: Supabase
 * sends those none, so they couldn't join the workspace that invited them.
 */

const db = vi.hoisted(() => ({
  invitation: null,
  org: { name: 'Acme Coffee' },
  inviter: { full_name: 'Dana Roast', organization_id: 'org-1' },
  language: 'en',
}));
const deliverEmailWithId = vi.hoisted(() => vi.fn(async () => ({ status: 'sent', id: 'e1' })));

vi.mock('../config/supabase.js', () => ({
  default: {
    from: (table) => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({
            data:
              table === 'invitations'
                ? db.invitation
                : table === 'organizations'
                  ? db.org
                  : db.inviter,
            error: null,
          }),
        }),
        in: async () => ({ data: [{ id: 'u-inviter', ui_language: db.language }], error: null }),
      }),
    }),
  },
}));
vi.mock('./email.js', () => ({ deliverEmailWithId }));

const { renderInviteEmail, sendInviteEmail } = await import('./invite-email.js');

const pending = (over = {}) => ({
  id: 'inv-1',
  organization_id: 'org-1',
  email: 'cal@acme.test',
  token: 'a'.repeat(64),
  invited_by: 'u-inviter',
  status: 'pending',
  expires_at: new Date(Date.now() + 86_400_000).toISOString(),
  ...over,
});

beforeEach(() => {
  deliverEmailWithId.mockClear();
  db.invitation = pending();
  db.org = { name: 'Acme Coffee' };
  db.inviter = { full_name: 'Dana Roast', organization_id: 'org-1' };
  db.language = 'en';
  process.env.PUBLIC_APP_URL = 'https://app.example.com';
});

describe('renderInviteEmail', () => {
  it('links to the invitation page and names the workspace and the inviter', () => {
    const { subject, html } = renderInviteEmail({
      workspace: 'Acme Coffee',
      inviter: 'Dana Roast',
      token: 'abc',
    });
    expect(subject).toBe("You're invited to join Acme Coffee on Ansvisor");
    expect(html).toContain('href="https://app.example.com/invite/abc"');
    expect(html).toContain('Dana Roast invited you to join Acme Coffee on Ansvisor.');
    expect(html).toContain('Accept the invitation');
  });

  it('escapes names and reads without an inviter', () => {
    const { html } = renderInviteEmail({ workspace: '<b>Acme</b>', inviter: null, token: 't' });
    expect(html).toContain('&lt;b&gt;Acme&lt;/b&gt;');
    expect(html).not.toContain('<b>Acme</b>');
    expect(html).toContain("You've been invited to join");
  });

  it('speaks the given language', () => {
    const { subject } = renderInviteEmail({
      workspace: 'Acme',
      inviter: null,
      token: 't',
      locale: 'tr',
    });
    expect(subject).toBe("Ansvisor'da Acme çalışma alanına davet edildiniz");
  });
});

describe('sendInviteEmail', () => {
  it("e-mails the invited address in the inviter's language", async () => {
    db.language = 'tr';
    expect(await sendInviteEmail('inv-1')).toBe('sent');
    const [message] = deliverEmailWithId.mock.calls[0];
    expect(message.to).toEqual(['cal@acme.test']);
    expect(message.subject).toBe("Ansvisor'da Acme Coffee çalışma alanına davet edildiniz");
    expect(message.html).toContain(`/invite/${'a'.repeat(64)}`);
    expect(message.html).toContain('Dana Roast');
  });

  it('leaves out an inviter no longer in the workspace', async () => {
    db.inviter = { full_name: 'Dana Roast', organization_id: 'org-2' };
    await sendInviteEmail('inv-1');
    expect(deliverEmailWithId.mock.calls[0][0].html).not.toContain('Dana Roast');
  });

  it('sends nothing for an invitation that is gone, used or expired', async () => {
    for (const invitation of [
      null,
      pending({ status: 'accepted' }),
      pending({ status: 'cancelled' }),
      pending({ expires_at: new Date(Date.now() - 1000).toISOString() }),
    ]) {
      db.invitation = invitation;
      expect(await sendInviteEmail('inv-1')).toBe('not_pending');
    }
    expect(deliverEmailWithId).not.toHaveBeenCalled();
  });

  it("passes on Resend's answer", async () => {
    deliverEmailWithId.mockResolvedValueOnce({ status: 'skipped', id: null });
    expect(await sendInviteEmail('inv-1')).toBe('skipped');
  });
});
