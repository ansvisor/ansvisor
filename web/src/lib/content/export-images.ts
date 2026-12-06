import type { ExportImage } from '@/lib/content/draft-export';
import {
  type RawResponse,
  SafeFetchError,
  checkFetchUrl,
  httpsGet,
} from '@/lib/mcp-oauth/safe-fetch';

/**
 * The images of a draft, fetched for its Word and HTML export: a store's
 * images rarely load in the browser for a file (the store's CORS), so the
 * server fetches them through the checks of lib/mcp-oauth/safe-fetch.ts —
 * https only, public addresses only, checked again on each redirect — as
 * JPEG, PNG or GIF (the image types Word takes), 2 MB at most.
 */

export const MAX_EXPORT_IMAGES = 12;
export const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
const MAX_REDIRECTS = 3;
const IMAGE_TIMEOUT_MS = 8_000;

type ExportImageType = ExportImage['type'];

const TYPES: Record<string, ExportImageType> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/pjpeg': 'jpg',
  'image/png': 'png',
  'image/gif': 'gif',
};

/** An image's type and size read from its own first bytes; null when it is none Word takes. */
export function imageInfo(
  body: Buffer,
): { type: ExportImageType; width: number; height: number } | null {
  if (body.length >= 24 && body.readUInt32BE(0) === 0x89504e47) {
    return { type: 'png', width: body.readUInt32BE(16), height: body.readUInt32BE(20) };
  }
  if (body.length >= 10 && body.toString('latin1', 0, 4) === 'GIF8') {
    return { type: 'gif', width: body.readUInt16LE(6), height: body.readUInt16LE(8) };
  }
  if (body.length >= 4 && body[0] === 0xff && body[1] === 0xd8) {
    // The first start-of-frame marker holds the size.
    let at = 2;
    while (at + 9 < body.length) {
      if (body[at] !== 0xff) return null;
      const marker = body[at + 1];
      const length = body.readUInt16BE(at + 2);
      const frame =
        marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
      if (frame) {
        return { type: 'jpg', height: body.readUInt16BE(at + 5), width: body.readUInt16BE(at + 7) };
      }
      at += 2 + length;
    }
  }
  return null;
}

const imageGet = (url: URL) =>
  httpsGet(url, {
    maxBytes: MAX_IMAGE_BYTES,
    timeoutMs: IMAGE_TIMEOUT_MS,
    accept: 'image/jpeg,image/png,image/gif;q=0.9',
    userAgent: 'Ansvisor-Export/1.0',
  });

/** One public image for an export, following up to three redirects, each checked. */
export async function fetchExportImage(
  value: string,
  get: (url: URL) => Promise<RawResponse> = imageGet,
): Promise<ExportImage> {
  let url = checkFetchUrl(value);
  for (let hop = 0; ; hop += 1) {
    const res = await get(url);
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.location;
      if (hop >= MAX_REDIRECTS || typeof location !== 'string') {
        throw new SafeFetchError('redirect', 'Too many redirects');
      }
      url = checkFetchUrl(new URL(location, url).toString());
      continue;
    }
    if (res.status !== 200) throw new SafeFetchError('http_error', `HTTP ${res.status}`);
    const declared = String(res.headers['content-type'] ?? '')
      .split(';')[0]
      .trim()
      .toLowerCase();
    const info = imageInfo(res.body);
    if (!TYPES[declared] || !info || !info.width || !info.height) {
      throw new SafeFetchError('http_error', 'Not a JPEG, PNG or GIF image');
    }
    return { ...info, data: res.body.toString('base64') };
  }
}

/** The images that could be fetched, by URL; one that can't is left out (the file keeps its link). */
export async function fetchExportImages(
  urls: string[],
  fetchOne: (url: string) => Promise<ExportImage> = fetchExportImage,
): Promise<Record<string, ExportImage>> {
  const unique = [...new Set(urls)].slice(0, MAX_EXPORT_IMAGES);
  const results = await Promise.allSettled(unique.map((url) => fetchOne(url)));
  const images: Record<string, ExportImage> = {};
  results.forEach((result, i) => {
    if (result.status === 'fulfilled') images[unique[i]] = result.value;
  });
  return images;
}
