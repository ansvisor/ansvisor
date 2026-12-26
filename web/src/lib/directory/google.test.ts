// @vitest-environment node
import { generateKeyPairSync, createVerify } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearGoogleToken,
  DirectoryError,
  getGoogleUser,
  GOOGLE_DIRECTORY_SCOPES,
  googleServiceAccountEmail,
  googleSyncKey,
  listGoogleGroupMembers,
  listGoogleGroups,
  serviceAccountJwt,
} from '@/lib/directory/google';

/**
 * The Google Directory client (#3701): our service account signs in with a
 * JWT asking only for the two read-only scopes and no subject (nobody is
 * impersonated), and Google's answers become data or a DirectoryError code.
 * Bodies follow Google's Directory API reference.
 */

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const PEM = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
const KEY_JSON = JSON.stringify({
  type: 'service_account',
  client_email: 'directory-sync@ansvisor-test.iam.gserviceaccount.com',
  private_key: PEM,
});
const env = { GOOGLE_WORKSPACE_SYNC_KEY: KEY_JSON } as unknown as NodeJS.ProcessEnv;

type Handler = (url: URL, init?: RequestInit) => Response | Promise<Response>;

function fakeFetch(handler: Handler) {
  return vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    if (url.href === 'https://oauth2.googleapis.com/token') {
      return Response.json({ access_token: 'ya29.test', expires_in: 3600, token_type: 'Bearer' });
    }
    return handler(url, init);
  });
}

const googleError = (code: number, reason: string) =>
  Response.json(
    { error: { code, message: reason, errors: [{ reason, domain: 'global' }] } },
    { status: code },
  );

beforeEach(() => clearGoogleToken());

describe('the service account key', () => {
  it('reads the JSON key as is, or as base64', () => {
    expect(googleSyncKey(env)?.clientEmail).toBe(
      'directory-sync@ansvisor-test.iam.gserviceaccount.com',
    );
    const b64 = { GOOGLE_WORKSPACE_SYNC_KEY: Buffer.from(KEY_JSON).toString('base64') };
    expect(googleSyncKey(b64 as unknown as NodeJS.ProcessEnv)?.privateKey).toBe(PEM);
  });

  it('is null when missing or not a key', () => {
    expect(googleSyncKey({} as unknown as NodeJS.ProcessEnv)).toBeNull();
    expect(
      googleSyncKey({ GOOGLE_WORKSPACE_SYNC_KEY: 'nope' } as unknown as NodeJS.ProcessEnv),
    ).toBeNull();
  });

  it('shows only the service account’s e-mail, never the key', () => {
    expect(googleServiceAccountEmail(env)).toBe(
      'directory-sync@ansvisor-test.iam.gserviceaccount.com',
    );
  });
});

describe('the JWT', () => {
  it('asks for the read-only scopes only, with no subject, and is signed by the key', () => {
    const jwt = serviceAccountJwt(googleSyncKey(env)!, new Date('2026-12-23T10:00:00Z'));
    const [head, claims, signature] = jwt.split('.');
    const body = JSON.parse(Buffer.from(claims, 'base64url').toString());
    expect(body).toEqual({
      iss: 'directory-sync@ansvisor-test.iam.gserviceaccount.com',
      scope: GOOGLE_DIRECTORY_SCOPES.join(' '),
      aud: 'https://oauth2.googleapis.com/token',
      iat: 1798020000,
      exp: 1798023600,
    });
    expect(body).not.toHaveProperty('sub');
    for (const scope of body.scope.split(' ')) expect(scope).toMatch(/\.readonly$/);
    const ok = createVerify('RSA-SHA256')
      .update(`${head}.${claims}`)
      .verify(publicKey, Buffer.from(signature, 'base64url'));
    expect(ok).toBe(true);
  });
});

describe('reading the directory', () => {
  it('lists the groups on every page, by customer ID', async () => {
    const fetchImpl = fakeFetch((url) => {
      expect(url.pathname).toBe('/admin/directory/v1/groups');
      expect(url.searchParams.get('customer')).toBe('C01ab2cd3');
      if (!url.searchParams.get('pageToken')) {
        return Response.json({
          kind: 'admin#directory#groups',
          groups: [
            {
              id: '01abc',
              email: 'Content@acme.example',
              name: 'Content',
              directMembersCount: '6',
            },
          ],
          nextPageToken: 'page2',
        });
      }
      return Response.json({
        groups: [{ id: '02def', email: 'seo@acme.example', directMembersCount: '4' }],
      });
    });
    const groups = await listGoogleGroups('C01ab2cd3', { fetchImpl, env });
    expect(groups).toEqual([
      { id: '01abc', email: 'content@acme.example', name: 'Content', members: 6 },
      { id: '02def', email: 'seo@acme.example', name: 'seo@acme.example', members: 4 },
    ]);
    // One token for both pages.
    expect(fetchImpl.mock.calls.filter(([u]) => String(u).includes('oauth2')).length).toBe(1);
  });

  it('refuses a customer ID that isn’t one, before asking Google', async () => {
    const fetchImpl = fakeFetch(() => Response.json({}));
    await expect(listGoogleGroups('C01&x=1', { fetchImpl, env })).rejects.toMatchObject({
      code: 'not_found',
    });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('lists a group’s people through sub-groups, users only, once each', async () => {
    const fetchImpl = fakeFetch((url) => {
      expect(url.pathname).toBe('/admin/directory/v1/groups/01abc/members');
      expect(url.searchParams.get('includeDerivedMembership')).toBe('true');
      return Response.json({
        members: [
          { kind: 'admin#directory#member', id: '111', email: 'Ada@acme.example', type: 'USER' },
          { id: '222', email: 'sub-team@acme.example', type: 'GROUP' },
          { id: '111', email: 'ada@acme.example', type: 'USER' },
          { email: 'everyone@acme.example', type: 'CUSTOMER' },
        ],
      });
    });
    expect(await listGoogleGroupMembers('01abc', { fetchImpl, env })).toEqual([
      { id: '111', email: 'ada@acme.example' },
    ]);
  });

  it('reads a person: suspended or archived is not active; deleted is null', async () => {
    const people: Record<string, unknown> = {
      '111': { id: '111', primaryEmail: 'ada@acme.example', name: { givenName: 'Ada' } },
      '222': { id: '222', primaryEmail: 'bo@acme.example', suspended: true },
      '333': { id: '333', primaryEmail: 'cy@acme.example', archived: true },
    };
    const fetchImpl = fakeFetch((url) => {
      const id = url.pathname.split('/').pop()!;
      return people[id] ? Response.json(people[id]) : googleError(404, 'notFound');
    });
    expect(await getGoogleUser('111', { fetchImpl, env })).toEqual({
      id: '111',
      email: 'ada@acme.example',
      givenName: 'Ada',
      familyName: null,
      active: true,
    });
    expect((await getGoogleUser('222', { fetchImpl, env }))?.active).toBe(false);
    expect((await getGoogleUser('333', { fetchImpl, env }))?.active).toBe(false);
    expect(await getGoogleUser('444', { fetchImpl, env })).toBeNull();
  });

  it.each([
    [401, 'authError', 'not_authorized'],
    [403, 'forbidden', 'not_authorized'],
    [403, 'userRateLimitExceeded', 'rate_limited'],
    [429, 'rateLimitExceeded', 'rate_limited'],
    [404, 'notFound', 'not_found'],
    [500, 'backendError', 'failed'],
  ])('turns Google’s %i %s into %s', async (status, reason, code) => {
    const fetchImpl = fakeFetch(() => googleError(status, reason));
    const err = await listGoogleGroupMembers('01abc', { fetchImpl, env }).catch((e) => e);
    expect(err).toBeInstanceOf(DirectoryError);
    expect(err.code).toBe(code);
  });

  it('says not_configured without a key, and never calls Google', async () => {
    const fetchImpl = fakeFetch(() => Response.json({}));
    await expect(
      listGoogleGroups('C01ab2cd3', { fetchImpl, env: {} as unknown as NodeJS.ProcessEnv }),
    ).rejects.toMatchObject({ code: 'not_configured' });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
