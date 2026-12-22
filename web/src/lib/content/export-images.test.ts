// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { RawResponse } from '@/lib/mcp-oauth/safe-fetch';
import { fetchExportImage, fetchExportImages, imageInfo } from './export-images';

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);
const GIF = Buffer.from('R0lGODlhAgADAIAAAP///wAAACH5BAEAAAAALAAAAAACAAMAAAICjI8AOw==', 'base64');
// A JPEG's start, an APP0 segment, then a start-of-frame giving 640×480.
const JPEG = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x01, 0xe0, 0x02,
  0x80, 0x03, 0x00, 0x00, 0x00, 0x00,
]);

const response = (status: number, body: Buffer, headers: RawResponse['headers'] = {}) =>
  ({ status, body, headers }) as RawResponse;

describe('imageInfo', () => {
  it('reads the type and size of a PNG, a GIF and a JPEG', () => {
    expect(imageInfo(PNG)).toEqual({ type: 'png', width: 1, height: 1 });
    expect(imageInfo(GIF)).toEqual({ type: 'gif', width: 2, height: 3 });
    expect(imageInfo(JPEG)).toEqual({ type: 'jpg', width: 640, height: 480 });
  });

  it('reads nothing Word does not take', () => {
    expect(imageInfo(Buffer.from('RIFF....WEBPVP8 '))).toBeNull();
    expect(imageInfo(Buffer.from('<svg/>'))).toBeNull();
  });
});

describe('fetchExportImage', () => {
  it('returns a public image as base64, with its size', async () => {
    const image = await fetchExportImage('https://shop.example/a.png', async () =>
      response(200, PNG, { 'content-type': 'image/png' }),
    );
    expect(image).toEqual({ type: 'png', width: 1, height: 1, data: PNG.toString('base64') });
  });

  it('follows a redirect, checking where it goes', async () => {
    const seen: string[] = [];
    const get = async (url: URL) => {
      seen.push(url.href);
      return url.pathname === '/a.png'
        ? response(302, Buffer.alloc(0), { location: '/cdn/a.png' })
        : response(200, PNG, { 'content-type': 'image/png' });
    };
    await fetchExportImage('https://shop.example/a.png', get);
    expect(seen).toEqual(['https://shop.example/a.png', 'https://shop.example/cdn/a.png']);
    await expect(
      fetchExportImage('https://shop.example/a.png', async () =>
        response(302, Buffer.alloc(0), { location: 'http://127.0.0.1/a.png' }),
      ),
    ).rejects.toMatchObject({ code: 'invalid_url' });
  });

  it('refuses an address that is not public, and what is not an image', async () => {
    const get = async () => response(200, PNG, { 'content-type': 'image/png' });
    await expect(fetchExportImage('https://10.0.0.1/a.png', get)).rejects.toMatchObject({
      code: 'blocked',
    });
    await expect(fetchExportImage('http://shop.example/a.png', get)).rejects.toMatchObject({
      code: 'invalid_url',
    });
    await expect(
      fetchExportImage('https://shop.example/a.png', async () =>
        response(200, Buffer.from('<html>'), { 'content-type': 'text/html' }),
      ),
    ).rejects.toMatchObject({ code: 'http_error' });
  });
});

describe('fetchExportImages', () => {
  it('leaves out an image that could not be fetched, and fetches each once', async () => {
    const asked: string[] = [];
    const images = await fetchExportImages(
      ['https://a.example/1.png', 'https://a.example/2.png', 'https://a.example/1.png'],
      async (url) => {
        asked.push(url);
        if (url.endsWith('2.png')) throw new Error('down');
        return { type: 'png', data: 'x', width: 1, height: 1 };
      },
    );
    expect(asked).toHaveLength(2);
    expect(Object.keys(images)).toEqual(['https://a.example/1.png']);
  });
});
