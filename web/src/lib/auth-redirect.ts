import { NextResponse } from 'next/server';
import { DEFAULT_NEXT } from '@/lib/auth-next';

/**
 * Sends a visitor on from /auth/callback or /auth/confirm to a page of this
 * site. `Location` is only the path, so the browser stays on the address it
 * used, where the session cookies were just set.
 *
 * That address can't be read from `request.url`: Next.js builds it from the
 * host and port the server listens on, which in Docker is the container's id
 * (`http://3f2a9c1b7d4e:3000`), a dead page for the visitor. The Host and
 * X-Forwarded-Host headers can be forged (#1203), so they don't decide it
 * either.
 */
export function redirectToPage(path: string): NextResponse {
  // `//host` and `/\host` name another site: the dashboard instead.
  const location = /^\/(?![/\\])/.test(path) ? path : DEFAULT_NEXT;
  return new NextResponse(null, { status: 307, headers: { Location: location } });
}
