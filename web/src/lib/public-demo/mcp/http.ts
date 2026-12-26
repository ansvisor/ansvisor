import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { clientIpFromHeaders } from '@/lib/ip-allowlist/client-ip';
import { DEMO_LIMIT_PER_MINUTE, hitDemoLimit } from './rate-limit';
import { createDemoMcpServer } from './server';

/**
 * The demo MCP server over Streamable HTTP (#3840), stateless as the
 * signed-in one. Open to anyone, so: a request limit, a small body, one
 * message a request, no held-open stream, and errors in our own words, which
 * never repeat what was sent. Nothing about a request is logged, and only the
 * headers in PASSED_ON go past this file: a key sent here by mistake is never read.
 */

/** A tool call is a few hundred bytes. */
export const MAX_BODY_BYTES = 16 * 1024;
const MAX_ID_CHARS = 128;
const PASSED_ON = ['accept', 'content-type', 'mcp-protocol-version'];

/**
 * Any site may call it from a browser: it knows no one, so there is nothing a
 * site could reach through its visitor. No credentials are allowed. "*" for
 * the headers doesn't cover Authorization, which a client may still send.
 */
const HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': '*, Authorization',
  'Access-Control-Expose-Headers': 'Retry-After',
  'Access-Control-Max-Age': '86400',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'X-Robots-Tag': 'noindex, nofollow',
};

const ERRORS: Record<number, string> = {
  [-32700]: 'The request is not valid JSON-RPC.',
  [-32601]: 'The demo does not support this method.',
  [-32602]: 'The request has invalid parameters.',
  [-32603]: 'The demo could not answer this.',
};
const errorText = (code: number) => ERRORS[code] ?? 'The request is not valid.';

type JsonRpcId = string | number | null;

function rpcError(
  status: number,
  code: number,
  message = errorText(code),
  { id = null, headers = {} }: { id?: JsonRpcId; headers?: Record<string, string> } = {},
): Response {
  return Response.json(
    { jsonrpc: '2.0', id, error: { code, message } },
    { status, headers: { ...HEADERS, ...headers } },
  );
}

/** The body's text; null when it is over the limit, however long it says it is. */
async function readCapped(req: Request): Promise<string | null> {
  if (Number(req.headers.get('content-length')) > MAX_BODY_BYTES) return null;
  if (!req.body) return '';
  const reader = req.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let text = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    size += value.byteLength;
    if (size > MAX_BODY_BYTES) {
      await reader.cancel().catch(() => {});
      return null;
    }
    text += decoder.decode(value, { stream: true });
  }
}

/** Whether a message's id is one to send back: absent, a number or a short text. */
const idIsFine = (id: unknown) =>
  id === undefined ||
  typeof id === 'number' ||
  (typeof id === 'string' && id.length <= MAX_ID_CHARS);

export function demoMcpPreflight(): Response {
  return new Response(null, { status: 204, headers: HEADERS });
}

/** GET (a stream held open) and DELETE (a session's end): a stateless server has neither. */
export function demoMcpNotAllowed(): Response {
  return rpcError(405, -32000, 'This address takes MCP requests by POST.', {
    headers: { Allow: 'POST, OPTIONS' },
  });
}

export async function handleDemoMcp(req: Request): Promise<Response> {
  try {
    const wait = hitDemoLimit(clientIpFromHeaders(req.headers));
    if (wait > 0) {
      return rpcError(
        429,
        -32029,
        `Too many requests: the demo allows ${DEMO_LIMIT_PER_MINUTE} a minute. Try again in ${wait} second${wait === 1 ? '' : 's'}.`,
        { headers: { 'Retry-After': String(wait) } },
      );
    }

    const text = await readCapped(req);
    if (text === null) return rpcError(413, -32600, 'The request is too large.');
    let message: unknown;
    try {
      message = JSON.parse(text);
    } catch {
      return rpcError(400, -32700);
    }
    // One message a request: a batch would go around the limit.
    if (!message || typeof message !== 'object' || Array.isArray(message)) {
      return rpcError(400, -32600, 'Send one JSON-RPC message a request.');
    }
    if (!idIsFine((message as { id?: unknown }).id)) return rpcError(400, -32600);

    const headers = new Headers();
    for (const name of PASSED_ON) {
      const value = req.headers.get(name);
      if (value) headers.set(name, value);
    }
    const server = createDemoMcpServer();
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    await server.connect(transport);
    const res = await transport.handleRequest(
      new Request('https://demo.invalid/', { method: 'POST', headers }),
      { parsedBody: message },
    );
    const body = await res.text();
    await server.close();
    if (!body) return new Response(null, { status: res.status, headers: HEADERS });

    const answer = JSON.parse(body) as { id?: JsonRpcId; error?: { code: number } };
    // The SDK's own errors may quote the request.
    if (answer.error) {
      return rpcError(res.status, answer.error.code, undefined, { id: answer.id ?? null });
    }
    return Response.json(answer, { status: res.status, headers: HEADERS });
  } catch {
    console.error('[demo-mcp] a request failed');
    return rpcError(500, -32603);
  }
}
