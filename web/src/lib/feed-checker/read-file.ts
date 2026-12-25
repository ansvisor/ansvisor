import { createFeedCheck, type FeedReport } from './check';
import { FeedFileError, readerFor, type FeedReader } from './records';

/**
 * A feed file read and checked in the browser, a piece at a time: nothing of
 * it is sent anywhere, and the page stays usable meanwhile, since reading
 * each piece hands control back to it.
 */
const PIECE = 256 * 1024;

/** What the file's first bytes say it is, when it isn't text. */
async function refuseBinary(file: Blob, name: string) {
  const [a, b, c, d] = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  const excel = /\.(xls|xlsx|xlsm|xlsb|ods|numbers)$/i.test(name);
  if ((a === 0x50 && b === 0x4b) || (a === 0x1f && b === 0x8b)) {
    throw new FeedFileError(excel ? 'excel' : 'compressed');
  }
  if (a === 0xd0 && b === 0xcf && c === 0x11 && d === 0xe0) throw new FeedFileError('excel');
}

export interface FeedProgress {
  products: number;
  /** From 0 to 1. */
  read: number;
}

/** Null when it was stopped. Throws a FeedFileError when the file isn't a feed. */
export async function checkFeedFile(
  file: Blob,
  name: string,
  {
    signal,
    onProgress,
  }: { signal?: AbortSignal; onProgress?: (progress: FeedProgress) => void } = {},
): Promise<FeedReport | null> {
  if (!file.size) throw new FeedFileError('empty');
  await refuseBinary(file, name);
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let reader: FeedReader | null = null;
  let check: ReturnType<typeof createFeedCheck> | null = null;
  let products = 0;
  for (let at = 0; at < file.size; at += PIECE) {
    const last = at + PIECE >= file.size;
    const bytes = await file.slice(at, at + PIECE).arrayBuffer();
    if (signal?.aborted) return null;
    let text: string;
    try {
      text = decoder.decode(bytes, { stream: !last });
    } catch {
      throw new FeedFileError('encoding');
    }
    if (!reader || !check) {
      const found = readerFor(text);
      reader = found.reader;
      check = createFeedCheck(found.format);
    }
    for (const record of reader.push(text)) {
      check.add(record);
      products += 1;
    }
    onProgress?.({ products, read: Math.min(1, (at + PIECE) / file.size) });
  }
  for (const record of reader!.end()) check!.add(record);
  const report = check!.finish();
  // Text with rows, but none of a feed's names in it, or a header and nothing under it.
  if (!report.products) throw new FeedFileError('empty');
  const lacks = (field: string) =>
    report.problems.some((p) => p.kind === 'missing' && p.scope === 'file' && p.field === field);
  if (lacks('item_id') && lacks('title') && lacks('url')) throw new FeedFileError('notFeed');
  return report;
}
