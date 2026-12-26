import { BotLogError, createBotLog, type BotLogReport } from './report';

/**
 * An access log read in the browser, a piece at a time: nothing of it is sent
 * anywhere, only the counts stay in memory, and the page stays usable
 * meanwhile. A gzipped log is opened on the way, by the browser itself.
 */
const PIECE = 256 * 1024;
/** Work done before the page gets a turn. */
const TURN_MS = 40;

export interface BotLogProgress {
  lines: number;
  /** AI bot requests so far. */
  hits: number;
  /** The part of the file read, from 0 to 1. */
  read: number;
}

/** Compressed files a browser can't open: zip, bzip2, xz and Zstandard. */
const PACKED = ['504b', '425a68', 'fd377a585a', '28b52ffd'];

/** The file's bytes in pieces, unpacked when gzipped, with the part of it read so far. */
async function* piecesOf(file: Blob): AsyncGenerator<{ bytes: Uint8Array; read: number }> {
  const start = new Uint8Array(await file.slice(0, 8).arrayBuffer());
  const magic = [...start].map((b) => b.toString(16).padStart(2, '0')).join('');
  if (PACKED.some((packed) => magic.startsWith(packed))) throw new BotLogError('compressed');
  let at = 0;
  const next = async () => {
    const bytes = new Uint8Array(await file.slice(at, at + PIECE).arrayBuffer());
    at += PIECE;
    return bytes;
  };
  const read = () => Math.min(1, at / file.size);
  if (!magic.startsWith('1f8b')) {
    while (at < file.size) yield { bytes: await next(), read: read() };
    return;
  }
  if (typeof DecompressionStream === 'undefined') throw new BotLogError('compressed');
  const packed = new ReadableStream<BufferSource>({
    async pull(controller) {
      if (at >= file.size) controller.close();
      else controller.enqueue(await next());
    },
  });
  const reader = packed.pipeThrough(new DecompressionStream('gzip')).getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read().catch(() => {
        throw new BotLogError('compressed');
      });
      if (done) return;
      yield { bytes: value, read: read() };
    }
  } finally {
    // Stopped, or not a log: the rest isn't unpacked.
    void reader.cancel().catch(() => {});
  }
}

/** Null when it was stopped. Throws a BotLogError when the file says nothing about AI bots. */
export async function readBotLog(
  file: Blob,
  {
    signal,
    onProgress,
  }: { signal?: AbortSignal; onProgress?: (progress: BotLogProgress) => void } = {},
): Promise<BotLogReport | null> {
  if (!file.size) throw new BotLogError('empty');
  const decoder = new TextDecoder();
  const log = createBotLog();
  let turn = performance.now();
  for await (const { bytes, read } of piecesOf(file)) {
    if (signal?.aborted) return null;
    log.push(decoder.decode(bytes, { stream: true }));
    if (performance.now() - turn > TURN_MS) {
      onProgress?.({ ...log.progress(), read });
      await new Promise((done) => setTimeout(done));
      if (signal?.aborted) return null;
      turn = performance.now();
    }
  }
  log.push(decoder.decode());
  return log.end();
}
