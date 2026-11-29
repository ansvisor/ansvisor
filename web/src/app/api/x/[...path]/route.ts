import { type NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { brandAccessOf, readAccessProfile } from '@/lib/brand-access';
import { isCloud, toPlanId } from '@/config/plans';
import { writeRefusal } from '@/lib/subscription-guard';
import { activeExtensionIds } from '@/lib/extensions/server';
import {
  EXTENSION_PROXY_MAX_BODY_BYTES,
  EXTENSION_PROXY_TIMEOUT_MS,
  FORWARDED_REQUEST_HEADERS,
  FORWARDED_RESPONSE_HEADERS,
  bodyHash,
  canonicalRequest,
  extensionServiceConfig,
  identityHeaders,
  readLimitedBody,
  requestNonce,
  signRequest,
  upstreamPath,
  type ExtensionIdentity,
} from '@/lib/extensions/proxy';

/**
 * The same-origin proxy to extension backends: /api/x/<extension id>/…
 * reaches EXTENSIONS_SERVICE_URL/<extension id>/…, for a signed-in member
 * of a workspace the extension is on for (lib/extensions/flag.ts).
 *
 * The browser's own credentials never leave: no cookie, authorization or
 * other header but a short allowlist is forwarded. Instead the request
 * carries who it is for — the person, the workspace, their role, the plan
 * and the brands they may use, read here on the server — and an HMAC of
 * the method, path, timestamp, a one-time nonce, body hash and those headers under
 * EXTENSIONS_SERVICE_SECRET, which the service checks.
 *
 * Not configured (no service address or secret), or with no listed
 * extension on, every call is not found. A change is refused while the
 * workspace is read-only (writeRefusal), as the app's own are.
 */

export const dynamic = 'force-dynamic';

/** A listed extension's id: lower-case letters, digits and dashes. */
const EXTENSION_ID = /^[a-z0-9][a-z0-9-]{0,62}$/;

const notFound = () => NextResponse.json({ error: 'Not found' }, { status: 404 });

/** Who the signed-in person is, for the extension; or the answer that ends the call. */
async function readIdentity(
  extensionId: string,
): Promise<{ identity: ExtensionIdentity } | { response: NextResponse }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { response: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) };

  const profile = await readAccessProfile(user.id);
  const organizationId = profile?.organization_id ?? null;
  if (!profile || !organizationId) {
    return { response: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) };
  }
  // Off for this workspace, or not listed: as if there were nothing here.
  if (!activeExtensionIds(organizationId).includes(extensionId)) return { response: notFound() };

  const [access, orgRead] = await Promise.all([
    brandAccessOf(profile, user.id, organizationId),
    supabaseAdmin.from('organizations').select('plan').eq('id', organizationId).maybeSingle(),
  ]);
  if (access === null) {
    return { response: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) };
  }
  if (orgRead.error) throw new Error(`Could not read the workspace: ${orgRead.error.message}`);
  let brandIds: string[];
  if (access === 'all') {
    const { data, error } = await supabaseAdmin
      .from('brands')
      .select('id')
      .eq('organization_id', organizationId);
    if (error) throw new Error(`Could not read the brands: ${error.message}`);
    brandIds = ((data ?? []) as { id: string }[]).map((b) => b.id);
  } else {
    brandIds = [...access];
  }

  return {
    identity: {
      userId: user.id,
      organizationId,
      role: profile.role ?? 'analyst',
      plan: isCloud()
        ? toPlanId((orgRead.data as { plan?: string | null } | null)?.plan)
        : 'self_hosted',
      brandIds,
    },
  };
}

async function forward(request: NextRequest, params: Promise<{ path: string[] }>) {
  const config = extensionServiceConfig();
  if (!config) return notFound();
  const { path = [] } = await params;
  const [extensionId] = path;
  const pathname = upstreamPath(path);
  if (!extensionId || !EXTENSION_ID.test(extensionId) || !pathname) return notFound();

  let read: Awaited<ReturnType<typeof readIdentity>>;
  try {
    read = await readIdentity(extensionId);
  } catch (err) {
    console.error('[extensions-proxy] could not read who is calling', err);
    return NextResponse.json({ error: 'Could not check access' }, { status: 500 });
  }
  if ('response' in read) return read.response;

  const hasBody = request.method !== 'GET' && request.method !== 'HEAD';
  if (hasBody) {
    const refused = await writeRefusal();
    if (refused) return refused;
  }

  let body: Uint8Array | null = null;
  if (hasBody) {
    const declared = Number(request.headers.get('content-length') ?? '0');
    if (declared > EXTENSION_PROXY_MAX_BODY_BYTES) {
      return NextResponse.json({ error: 'Request body too large' }, { status: 413 });
    }
    body = await readLimitedBody(request.body, EXTENSION_PROXY_MAX_BODY_BYTES);
    if (body === null) {
      return NextResponse.json({ error: 'Request body too large' }, { status: 413 });
    }
  }

  const pathWithQuery = `${pathname}${request.nextUrl.search}`;
  const timestamp = String(Math.floor(Date.now() / 1000));
  const nonce = requestNonce();
  const signedIdentity = identityHeaders(read.identity);
  const bodySha256 = bodyHash(body);

  const headers = new Headers();
  for (const name of FORWARDED_REQUEST_HEADERS) {
    const value = request.headers.get(name);
    if (value !== null) headers.set(name, value);
  }
  for (const [name, value] of signedIdentity) headers.set(name, value);
  headers.set('x-ansvisor-timestamp', timestamp);
  headers.set('x-ansvisor-nonce', nonce);
  headers.set('x-ansvisor-content-sha256', bodySha256);
  headers.set(
    'x-ansvisor-signature',
    signRequest(
      config.secret,
      canonicalRequest({
        method: request.method,
        pathWithQuery,
        timestamp,
        nonce,
        bodySha256,
        identity: signedIdentity,
      }),
    ),
  );

  // The time limit runs until the service's answer starts, not through its body.
  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort(), EXTENSION_PROXY_TIMEOUT_MS);
  let response: Response;
  try {
    response = await fetch(`${config.url}${pathWithQuery}`, {
      method: request.method,
      headers,
      body: hasBody ? (body as BodyInit) : undefined,
      cache: 'no-store',
      redirect: 'manual',
      signal: timeout.signal,
    });
  } catch (err) {
    if (timeout.signal.aborted) {
      console.error('[extensions-proxy] service timed out', extensionId);
      return NextResponse.json(
        { error: 'The service took too long to answer', code: 'upstream_timeout' },
        { status: 504 },
      );
    }
    console.error('[extensions-proxy] service unreachable', extensionId, err);
    return NextResponse.json({ error: 'The service is unreachable' }, { status: 502 });
  } finally {
    clearTimeout(timer);
  }

  const responseHeaders = new Headers({ 'cache-control': 'no-store' });
  for (const name of FORWARDED_RESPONSE_HEADERS) {
    const value = response.headers.get(name);
    if (value !== null) responseHeaders.set(name, value);
  }
  // A status that has no body can't be given one.
  const noBody = [101, 204, 205, 304].includes(response.status);
  return new NextResponse(noBody ? null : response.body, {
    status: response.status,
    headers: responseHeaders,
  });
}

type Context = { params: Promise<{ path: string[] }> };

export async function GET(request: NextRequest, { params }: Context) {
  return forward(request, params);
}

export async function POST(request: NextRequest, { params }: Context) {
  return forward(request, params);
}

export async function PUT(request: NextRequest, { params }: Context) {
  return forward(request, params);
}

export async function PATCH(request: NextRequest, { params }: Context) {
  return forward(request, params);
}

export async function DELETE(request: NextRequest, { params }: Context) {
  return forward(request, params);
}
