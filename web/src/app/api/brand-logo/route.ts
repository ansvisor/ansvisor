import { createClient } from '@/lib/supabase/server';

/**
 * GET /api/brand-logo?domain=acme.com — a site's icon, for a card's picture
 * (lib/card-image.ts). The page shows it straight from Google's favicon
 * service, which lets no page read the image's pixels, so the picture gets
 * the same icon through here.
 *
 * Not a proxy: the caller gives a site's name, never an address. The one
 * host asked is the favicon service, no redirect is followed, and only a
 * small image comes back. Signed-in members only.
 */

export const runtime = 'nodejs';

const FAVICON_SERVICE = 'https://t1.gstatic.com/faviconV2';
const MAX_BYTES = 512 * 1024;
const TIMEOUT_MS = 5000;
/** Bitmaps only: an SVG could carry a script, and the service sends none. */
const TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'image/x-icon',
  'image/vnd.microsoft.icon',
]);
/** A public site's name: labels and a top-level domain, no port, path or IP address. */
const DOMAIN =
  /^(?=.{4,253}$)([a-z0-9_]([a-z0-9_-]{0,61}[a-z0-9])?\.)+(xn--[a-z0-9-]{2,59}|[a-z]{2,63})$/;

/** A site's name as the network spells it: "bücher.example" is "xn--bcher-kva.example". */
function siteName(value: string): string {
  const name = value.trim().toLowerCase();
  if (/[/:@?#\\\s]/.test(name)) return '';
  try {
    return new URL(`https://${name}`).hostname;
  } catch {
    return '';
  }
}

const none = (status: number) =>
  new Response(null, { status, headers: { 'Cache-Control': 'private, no-store' } });

export async function GET(req: Request) {
  const domain = siteName(new URL(req.url).searchParams.get('domain') ?? '');
  if (!DOMAIN.test(domain)) return none(400);

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return none(401);

  const address = new URL(FAVICON_SERVICE);
  address.search = new URLSearchParams({
    client: 'SOCIAL',
    type: 'FAVICON',
    fallback_opts: 'TYPE,SIZE,URL',
    url: `https://${domain}`,
    size: '128',
  }).toString();

  try {
    const icon = await fetch(address, {
      redirect: 'error',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const type = icon.headers.get('content-type')?.split(';')[0].trim() ?? '';
    // The service answers 404 with a grey globe for a site it doesn't know:
    // the picture then draws the brand's initial.
    if (!icon.ok || !TYPES.has(type)) return none(404);
    const bytes = await icon.arrayBuffer();
    if (bytes.byteLength === 0 || bytes.byteLength > MAX_BYTES) return none(404);
    return new Response(bytes, {
      headers: {
        'Content-Type': type,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'private, max-age=86400',
      },
    });
  } catch {
    return none(502);
  }
}
