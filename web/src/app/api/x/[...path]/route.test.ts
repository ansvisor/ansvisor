// @vitest-environment node
import { createHmac } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';

/**
 * The proxy to extension backends: only for a signed-in member of a
 * workspace the extension is on for, never with the browser's cookies or
 * tokens, signed, with a time limit and a body limit, and not found while
 * the service isn't configured.
 */

const getUser = vi.fn();
const readAccessProfile = vi.fn();
const brandAccessOf = vi.fn();
const writeRefusal = vi.fn();
const orgRow = vi.fn();
const brandRows = vi.fn();

vi.mock('@/extensions', async () => ({
  default: (await import('@/lib/extensions/testing/fake-extension')).fakeRegistry,
}));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ auth: { getUser } }),
}));
vi.mock('@/lib/brand-access', () => ({ readAccessProfile, brandAccessOf }));
vi.mock('@/lib/subscription-guard', () => ({ writeRefusal }));
vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: {
    from: (table: string) => ({
      select: () => ({
        eq: () =>
          table === 'organizations'
            ? { maybeSingle: async () => orgRow() }
            : Promise.resolve(brandRows()),
      }),
    }),
  },
}));

const { GET, POST } = await import('./route');

const SECRET = 's'.repeat(32);
const fetchMock = vi.fn();

function configure() {
  vi.stubEnv('EXTENSIONS_SERVICE_URL', 'https://service.example');
  vi.stubEnv('EXTENSIONS_SERVICE_SECRET', SECRET);
  vi.stubEnv('EXTENSIONS_ENABLED', 'true');
  vi.stubEnv('EXTENSIONS_ORGS', 'org-1');
  vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', 'true');
}

beforeEach(() => {
  vi.unstubAllEnvs();
  configure();
  fetchMock.mockReset().mockResolvedValue(
    new Response('{"ok":true}', {
      status: 200,
      headers: { 'content-type': 'application/json', 'set-cookie': 'leak=1' },
    }),
  );
  vi.stubGlobal('fetch', fetchMock);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  getUser.mockReset().mockResolvedValue({ data: { user: { id: 'user-1' } } });
  readAccessProfile
    .mockReset()
    .mockResolvedValue({ role: 'manager', organization_id: 'org-1', brand_scope: 'selected' });
  brandAccessOf.mockReset().mockResolvedValue(['brand-2', 'brand-1']);
  writeRefusal.mockReset().mockResolvedValue(null);
  orgRow.mockReset().mockReturnValue({ data: { plan: 'growth' }, error: null });
  brandRows.mockReset().mockReturnValue({ data: [{ id: 'brand-9' }], error: null });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

const call = (
  handler: typeof GET,
  path: string[],
  init: { method?: string; body?: string; headers?: Record<string, string> } = {},
) =>
  handler(
    new NextRequest(`http://localhost/api/x/${path.join('/')}?q=1`, {
      method: init.method ?? 'GET',
      body: init.body,
      headers: init.headers,
    }),
    { params: Promise.resolve({ path }) },
  );

describe('/api/x proxy', () => {
  it('is not found while the service is not configured', async () => {
    vi.stubEnv('EXTENSIONS_SERVICE_URL', '');
    const res = await call(GET, ['demo-ext', 'items']);
    expect(res.status).toBe(404);
    expect(getUser).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('refuses a caller who is not signed in', async () => {
    getUser.mockResolvedValue({ data: { user: null } });
    const res = await call(GET, ['demo-ext', 'items']);
    expect(res.status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('refuses someone in no workspace', async () => {
    readAccessProfile.mockResolvedValue({ role: 'admin', organization_id: null });
    expect((await call(GET, ['demo-ext', 'items'])).status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('is not found with the flag off, for another workspace, or an extension not listed', async () => {
    vi.stubEnv('EXTENSIONS_ENABLED', '');
    expect((await call(GET, ['demo-ext', 'items'])).status).toBe(404);
    configure();
    readAccessProfile.mockResolvedValue({ role: 'admin', organization_id: 'org-2' });
    expect((await call(GET, ['demo-ext', 'items'])).status).toBe(404);
    readAccessProfile.mockResolvedValue({ role: 'admin', organization_id: 'org-1' });
    expect((await call(GET, ['other', 'items'])).status).toBe(404);
    expect((await call(GET, ['demo-ext', '..'])).status).toBe(404);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('forwards who is calling, signed, without cookies or tokens', async () => {
    const res = await call(POST, ['demo-ext', 'items'], {
      method: 'POST',
      body: '{"a":1}',
      headers: {
        'content-type': 'application/json',
        cookie: 'sb-access-token=secret',
        authorization: 'Bearer secret',
        'x-api-key': 'secret',
        'x-ansvisor-user-id': 'someone-else',
      },
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(res.headers.get('set-cookie')).toBeNull();
    expect(res.headers.get('content-type')).toBe('application/json');

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://service.example/demo-ext/items?q=1');
    const headers = init.headers as Headers;
    expect(headers.get('cookie')).toBeNull();
    expect(headers.get('authorization')).toBeNull();
    expect(headers.get('x-api-key')).toBeNull();
    expect(headers.get('content-type')).toBe('application/json');
    expect(headers.get('x-ansvisor-user-id')).toBe('user-1');
    expect(headers.get('x-ansvisor-org-id')).toBe('org-1');
    expect(headers.get('x-ansvisor-role')).toBe('manager');
    expect(headers.get('x-ansvisor-plan')).toBe('growth');
    expect(headers.get('x-ansvisor-brand-ids')).toBe('brand-1,brand-2');
    expect(headers.get('x-ansvisor-nonce')).toMatch(/^[0-9a-f]{32}$/);

    // The service can check it: the same HMAC over what it received.
    const canonical = [
      'POST',
      '/demo-ext/items?q=1',
      headers.get('x-ansvisor-timestamp'),
      headers.get('x-ansvisor-nonce'),
      headers.get('x-ansvisor-content-sha256'),
      'x-ansvisor-user-id:user-1',
      'x-ansvisor-org-id:org-1',
      'x-ansvisor-role:manager',
      'x-ansvisor-plan:growth',
      'x-ansvisor-brand-ids:brand-1,brand-2',
    ].join('\n');
    expect(headers.get('x-ansvisor-signature')).toBe(
      `v1=${createHmac('sha256', SECRET).update(canonical).digest('hex')}`,
    );
    expect(new TextDecoder().decode(init.body as Uint8Array)).toBe('{"a":1}');
  });

  it('signs each call with a new nonce', async () => {
    await call(GET, ['demo-ext', 'items']);
    await call(GET, ['demo-ext', 'items']);
    const [first, second] = fetchMock.mock.calls.map(([, init]) =>
      ((init as RequestInit).headers as Headers).get('x-ansvisor-nonce'),
    );
    expect(first).toMatch(/^[0-9a-f]{32}$/);
    expect(second).toMatch(/^[0-9a-f]{32}$/);
    expect(first).not.toBe(second);
  });

  it("sends every brand of the workspace for someone with All brands, and self-hosted's plan", async () => {
    brandAccessOf.mockResolvedValue('all');
    vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', '');
    await call(GET, ['demo-ext', 'items']);
    const headers = (fetchMock.mock.calls[0][1] as RequestInit).headers as Headers;
    expect(headers.get('x-ansvisor-brand-ids')).toBe('brand-9');
    expect(headers.get('x-ansvisor-plan')).toBe('self_hosted');
  });

  it('refuses a change while the workspace is read-only', async () => {
    writeRefusal.mockResolvedValue(NextResponse.json({ error: 'read only' }, { status: 402 }));
    const res = await call(POST, ['demo-ext', 'items'], { method: 'POST', body: '{}' });
    expect(res.status).toBe(402);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('refuses a body over the limit', async () => {
    const big = 'x'.repeat(1_000_001);
    const res = await call(POST, ['demo-ext', 'items'], { method: 'POST', body: big });
    expect(res.status).toBe(413);
    const declared = await call(POST, ['demo-ext', 'items'], {
      method: 'POST',
      body: '{}',
      headers: { 'content-length': '5000000' },
    });
    expect(declared.status).toBe(413);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("answers 504 when the service hasn't started answering in time", async () => {
    vi.useFakeTimers();
    fetchMock.mockImplementation(
      (_url: string, init: RequestInit) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener('abort', () =>
            reject(new DOMException('This operation was aborted', 'AbortError')),
          );
        }),
    );
    const pending = call(GET, ['demo-ext', 'items']);
    await vi.advanceTimersByTimeAsync(14_000);
    let settled = false;
    void pending.then(() => (settled = true));
    await vi.advanceTimersByTimeAsync(0);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1_000);
    expect((await pending).status).toBe(504);
  });

  it('answers 502 when the service is unreachable', async () => {
    fetchMock.mockRejectedValue(new TypeError('fetch failed'));
    expect((await call(GET, ['demo-ext', 'items'])).status).toBe(502);
  });
});
