/**
 * A .zip written as it goes (00633, the answer export's "one file per day"):
 * each entry is deflated while it streams, its CRC and sizes follow it in a
 * data descriptor, and the central directory closes the file. Nothing is
 * held but the piece being written, so a month of answers streams with
 * little memory.
 *
 * Plain zip, no Zip64: an archive stops (throws) before an entry or the whole
 * file passes 4 GiB or 65,535 entries. An answer export is at most 92 days,
 * one entry a day, about 1 GB compressed for a very large brand's month.
 */

import { once } from 'node:events';
import { createDeflateRaw } from 'node:zlib';

const LIMIT = 0xffffffff;

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

/** CRC-32 of `buf`, going on from `crc` (0 to start). */
export function crc32(buf, crc = 0) {
  let c = ~crc >>> 0;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return ~c >>> 0;
}

/** An MS-DOS time and date (the zip's), from a Date in UTC. */
function dosTime(date) {
  const year = Math.max(1980, date.getUTCFullYear());
  return {
    time: (date.getUTCHours() << 11) | (date.getUTCMinutes() << 5) | (date.getUTCSeconds() >> 1),
    date: ((year - 1980) << 9) | ((date.getUTCMonth() + 1) << 5) | date.getUTCDate(),
  };
}

// Bit 3: sizes and CRC in the data descriptor after the entry; bit 11: UTF-8 names.
const FLAGS = 0x0808;
const DEFLATE = 8;
const VERSION = 20;

/**
 * A zip writer over `write(buffer)` (async: it waits while the reader is
 * slow). Add entries one after another, then finish().
 * @param {(chunk: Buffer) => Promise<void>} write
 * @param {{ modified?: Date }} [options]
 */
export function createZipWriter(write, { modified = new Date() } = {}) {
  const stamp = dosTime(modified);
  const entries = [];
  let offset = 0;

  const out = async (buf) => {
    offset += buf.length;
    if (offset > LIMIT) throw new Error('zip too large');
    await write(buf);
  };

  return {
    /**
     * One file: its name, and its content as pieces (an iterable or async
     * iterable of Buffers), deflated as they come.
     */
    async addEntry(name, pieces) {
      if (entries.length >= 0xffff) throw new Error('zip has too many entries');
      const nameBytes = Buffer.from(name, 'utf8');
      const headerOffset = offset;

      const local = Buffer.alloc(30);
      local.writeUInt32LE(0x04034b50, 0);
      local.writeUInt16LE(VERSION, 4);
      local.writeUInt16LE(FLAGS, 6);
      local.writeUInt16LE(DEFLATE, 8);
      local.writeUInt16LE(stamp.time, 10);
      local.writeUInt16LE(stamp.date, 12);
      // CRC and sizes (14–25) stay 0: the data descriptor carries them.
      local.writeUInt16LE(nameBytes.length, 26);
      local.writeUInt16LE(0, 28);
      await out(Buffer.concat([local, nameBytes]));

      let crc = 0;
      let size = 0;
      let compressed = 0;
      const deflate = createDeflateRaw();
      const pump = (async () => {
        for await (const chunk of deflate) {
          compressed += chunk.length;
          await out(chunk);
        }
      })();
      try {
        for await (const piece of pieces) {
          if (!piece?.length) continue;
          crc = crc32(piece, crc);
          size += piece.length;
          if (size > LIMIT) throw new Error('zip entry too large');
          if (!deflate.write(piece)) await once(deflate, 'drain');
        }
        deflate.end();
        await pump;
      } catch (err) {
        deflate.destroy();
        await pump.catch(() => {});
        throw err;
      }

      const descriptor = Buffer.alloc(16);
      descriptor.writeUInt32LE(0x08074b50, 0);
      descriptor.writeUInt32LE(crc, 4);
      descriptor.writeUInt32LE(compressed, 8);
      descriptor.writeUInt32LE(size, 12);
      await out(descriptor);
      entries.push({ nameBytes, crc, compressed, size, headerOffset });
    },

    /** The central directory and its end: the zip is whole after this. */
    async finish() {
      const start = offset;
      const records = entries.map((e) => {
        const record = Buffer.alloc(46);
        record.writeUInt32LE(0x02014b50, 0);
        record.writeUInt16LE(VERSION, 4);
        record.writeUInt16LE(VERSION, 6);
        record.writeUInt16LE(FLAGS, 8);
        record.writeUInt16LE(DEFLATE, 10);
        record.writeUInt16LE(stamp.time, 12);
        record.writeUInt16LE(stamp.date, 14);
        record.writeUInt32LE(e.crc, 16);
        record.writeUInt32LE(e.compressed, 20);
        record.writeUInt32LE(e.size, 24);
        record.writeUInt16LE(e.nameBytes.length, 28);
        // Extra, comment, disk, attributes: 0 (30–41).
        record.writeUInt32LE(e.headerOffset, 42);
        return Buffer.concat([record, e.nameBytes]);
      });
      const directory = Buffer.concat(records);
      await out(directory);

      const end = Buffer.alloc(22);
      end.writeUInt32LE(0x06054b50, 0);
      end.writeUInt16LE(entries.length, 8);
      end.writeUInt16LE(entries.length, 10);
      end.writeUInt32LE(directory.length, 12);
      end.writeUInt32LE(start, 16);
      await out(end);
    },
  };
}
