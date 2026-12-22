import { inflateRawSync } from 'node:zlib';
import { crc32 } from './zip-stream.js';

/**
 * Tests only: a zip's entries, read back from its central directory as an
 * unzip tool does, checking each one's size and CRC.
 */
export function readZip(zip) {
  const end = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const count = zip.readUInt16LE(end + 10);
  let at = zip.readUInt32LE(end + 16);
  const entries = [];
  for (let i = 0; i < count; i++) {
    if (zip.readUInt32LE(at) !== 0x02014b50) throw new Error('not a central directory record');
    const crc = zip.readUInt32LE(at + 16);
    const compressed = zip.readUInt32LE(at + 20);
    const size = zip.readUInt32LE(at + 24);
    const nameLength = zip.readUInt16LE(at + 28);
    const offset = zip.readUInt32LE(at + 42);
    const name = zip.subarray(at + 46, at + 46 + nameLength).toString('utf8');
    if (zip.readUInt32LE(offset) !== 0x04034b50) throw new Error('not a local header');
    const dataAt = offset + 30 + zip.readUInt16LE(offset + 26) + zip.readUInt16LE(offset + 28);
    const content = inflateRawSync(zip.subarray(dataAt, dataAt + compressed));
    if (content.length !== size || crc32(content) !== crc)
      throw new Error(`${name}: bad size or CRC`);
    entries.push({ name, text: content.toString('utf8') });
    at += 46 + nameLength;
  }
  return entries;
}
