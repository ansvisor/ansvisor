import { describe, expect, it } from 'vitest';
import { crc32, createZipWriter } from './zip-stream.js';
import { readZip } from './read-zip.test-helper.js';

/** The streamed .zip (00633's "one file per day"): read back as any unzip does. */

async function zipOf(files) {
  const chunks = [];
  const zip = createZipWriter(async (chunk) => {
    chunks.push(chunk);
  });
  for (const [name, pieces] of files) await zip.addEntry(name, pieces);
  await zip.finish();
  return Buffer.concat(chunks);
}

describe('createZipWriter', () => {
  it('writes each entry from its pieces, readable back with its CRC and size', async () => {
    const big = 'é,"quoted"\n'.repeat(50_000);
    const zip = await zipOf([
      ['a_2026-12-01.csv', [Buffer.from('header\n'), Buffer.from('one\n'), Buffer.from('two\n')]],
      ['ş_2026-12-02.csv', [Buffer.from(big)]],
    ]);
    expect(readZip(zip)).toEqual([
      { name: 'a_2026-12-01.csv', text: 'header\none\ntwo\n' },
      { name: 'ş_2026-12-02.csv', text: big },
    ]);
    // Deflated: far smaller than the text.
    expect(zip.length).toBeLessThan(big.length / 10);
  });

  it('takes async pieces, and an empty zip', async () => {
    const pieces = (async function* () {
      yield Buffer.from('x');
      yield Buffer.alloc(0);
      yield Buffer.from('y');
    })();
    expect(readZip(await zipOf([['f.ndjson', pieces]]))).toEqual([
      { name: 'f.ndjson', text: 'xy' },
    ]);
    expect(readZip(await zipOf([]))).toEqual([]);
  });

  it('computes CRC-32 as zip does', () => {
    expect(crc32(Buffer.from('123456789'))).toBe(0xcbf43926);
    expect(crc32(Buffer.from('6789'), crc32(Buffer.from('12345')))).toBe(0xcbf43926);
  });
});
