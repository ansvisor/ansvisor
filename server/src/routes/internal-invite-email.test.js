import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';

/**
 * The web app's ask when Supabase sent no invite mail (the address already
 * has an account): our own invite e-mail, with the shared cron secret only.
 */

const sendInviteEmail = vi.fn();
vi.mock('../lib/invite-email.js', () => ({
  sendInviteEmail: (...args) => sendInviteEmail(...args),
}));

const { default: router } = await import('./internal-invite-email.js');

const INVITATION = '6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b';
const log = { error: vi.fn() };
let server;
let url;

beforeEach(async () => {
  vi.stubEnv('CRON_SECRET', 'secret');
  sendInviteEmail.mockReset().mockResolvedValue('sent');
  log.error.mockReset();
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => ((req.log = log), next()));
  app.use('/api/internal/invite-email', router);
  await new Promise((resolve) => {
    server = app.listen(0, resolve);
  });
  url = `http://127.0.0.1:${server.address().port}/api/internal/invite-email`;
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await new Promise((resolve) => server.close(resolve));
});

const post = (body, secret = 'secret') =>
  fetch(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(secret ? { authorization: `Bearer ${secret}` } : {}),
    },
    body: JSON.stringify(body),
  });

describe('POST /api/internal/invite-email', () => {
  it('sends the invitation’s e-mail and says so', async () => {
    const res = await post({ invitationId: INVITATION });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, sent: true, status: 'sent' });
    expect(sendInviteEmail).toHaveBeenCalledWith(INVITATION);
  });

  it('says when nothing went out', async () => {
    sendInviteEmail.mockResolvedValue('not_pending');
    const res = await post({ invitationId: INVITATION });
    expect(await res.json()).toEqual({ success: true, sent: false, status: 'not_pending' });
  });

  it('refuses a caller without the secret, and a bad id', async () => {
    expect((await post({ invitationId: INVITATION }, 'wrong')).status).toBe(401);
    expect((await post({ invitationId: INVITATION }, null)).status).toBe(401);
    expect((await post({ invitationId: 'nope' })).status).toBe(400);
    expect(sendInviteEmail).not.toHaveBeenCalled();
  });

  it('answers 500 when sending throws', async () => {
    sendInviteEmail.mockRejectedValue(new Error('db down'));
    expect((await post({ invitationId: INVITATION })).status).toBe(500);
    expect(log.error).toHaveBeenCalled();
  });
});
