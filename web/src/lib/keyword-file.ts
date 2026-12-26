import {
  decodeKeywordBytes,
  keywordCells,
  readKeywords,
  type KeywordFile,
} from '@/lib/keyword-import';

/** A keyword file, .xlsx, .csv, .tsv or .txt, read in the browser (lib/keyword-import.ts). */
export async function readKeywordFile(file: File): Promise<KeywordFile> {
  if (/\.xlsx$/i.test(file.name)) {
    const { readSheet } = await import('read-excel-file/browser');
    const rows = (await readSheet(file)) as unknown[][];
    return readKeywords(rows.map((row) => row.map((cell) => (cell == null ? '' : String(cell)))));
  }
  const text = decodeKeywordBytes(new Uint8Array(await file.arrayBuffer()));
  return readKeywords(keywordCells(text));
}
