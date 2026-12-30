/**
 * The app's address for a downloaded answer, chat or file, where a link to
 * an app page ("/dashboard/…") has to be whole to open (lib/chat/export).
 *
 * NEXT_PUBLIC_APP_URL says it, as it does for the links in e-mails. The
 * request's own URL can't: Next.js builds it from the host and port the
 * server listens on, which in Docker is the container's id
 * (`http://3f2a9c1b7d4e:3000`), an address that opens nowhere. It is only
 * the fallback for an install with no usable NEXT_PUBLIC_APP_URL.
 */
export function chatAppOrigin(req: Request): string {
  return configuredOrigin() ?? new URL(req.url).origin;
}

function configuredOrigin(): string | null {
  const raw = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.origin : null;
  } catch {
    return null;
  }
}
