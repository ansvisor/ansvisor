import { gunzipSync, gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import {
  CSV_HEADERS,
  DOWNLOAD_LINK_SECONDS,
  HEADER_PART,
  cleanFilters,
  csvHeaderLine,
  dayBounds,
  dayPartName,
  exportDays,
  exportFileName,
  dayRunCounter,
  exportRecord,
  formatRecords,
  isDayPart,
  partsInOrder,
  signDownload,
  verifyDownload,
} from './answer-export.js';

/** Answer exports (00633): what the worker and the download share. */

const ROW = {
  id: 'r1',
  created_at: '2026-12-01T03:10:00.123+00:00',
  prompt_id: 'p1',
  platform: 'chatgpt',
  model_used: 'gpt-5',
  region: 'TR',
  mention_count: 2,
  citation_count: 1,
  visibility_score: 70,
  sentiment: 'positive',
  response: 'Line one, with a comma\n- "quoted" bullet',
  citations: [{ url: 'https://a.example/x', title: 'A' }, { nope: true }],
  competitor_mentions: [{ name: 'Rival', mention_count: 3 }],
};

describe('days', () => {
  it('lists every UTC day of the range, both ends included', () => {
    expect(exportDays('2026-11-29', '2026-12-02')).toEqual([
      '2026-11-29',
      '2026-11-30',
      '2026-12-01',
      '2026-12-02',
    ]);
    expect(exportDays('2026-12-01', '2026-12-01')).toEqual(['2026-12-01']);
  });

  it('bounds a day from its midnight to the next', () => {
    expect(dayBounds('2026-12-31')).toEqual({
      start: '2026-12-31T00:00:00.000Z',
      end: '2027-01-01T00:00:00.000Z',
    });
  });
});

describe('parts', () => {
  it('orders the header first, then the days and their parts', () => {
    const names = [
      dayPartName('2026-12-02', 0),
      dayPartName('2026-12-01', 1),
      HEADER_PART,
      dayPartName('2026-12-01', 0),
      'stray.txt',
    ];
    expect(partsInOrder(names)).toEqual([
      HEADER_PART,
      'd2026-12-01-000.gz',
      'd2026-12-01-001.gz',
      'd2026-12-02-000.gz',
    ]);
    expect(isDayPart('d2026-12-01-001.gz', '2026-12-01')).toBe(true);
    expect(isDayPart('d2026-12-01-001.gz', '2026-12-10')).toBe(false);
  });

  it('joins gzip parts into one file that opens whole', () => {
    const joined = Buffer.concat([
      gzipSync(Buffer.from(csvHeaderLine())),
      gzipSync(Buffer.from(formatRecords([exportRecord(ROW, { text: 'p', topic: 't' })], 'csv'))),
    ]);
    const text = gunzipSync(joined).toString('utf8');
    expect(text.startsWith(`${CSV_HEADERS.join(',')}\n`)).toBe(true);
    expect(text).toContain('Line one, with a comma');
  });
});

describe('records', () => {
  const record = exportRecord(ROW, { text: 'Best phones', topic: 'Phones' });

  it('keeps the answer, its sources and rivals', () => {
    expect(record).toMatchObject({
      prompt: 'Best phones',
      topic: 'Phones',
      model: 'gpt-5',
      response: ROW.response,
      citations: [{ url: 'https://a.example/x', title: 'A' }],
      competitor_mentions: [{ name: 'Rival', mention_count: 3, sentiment: null }],
    });
  });

  it('writes a CSV line a spreadsheet reads as one row', () => {
    const csv = formatRecords([record], 'csv');
    expect(csv.endsWith('\n')).toBe(true);
    // The answer has a comma, a quote and a line break: quoted, quotes doubled.
    expect(csv).toContain('"Line one, with a comma\n- ""quoted"" bullet"');
    expect(csv).toContain('https://a.example/x');
    expect(csv).toContain('Rival:3');
  });

  it('writes one JSON object a line', () => {
    const lines = formatRecords([record, record], 'ndjson').trimEnd().split('\n');
    expect(lines).toHaveLength(2);
    expect(JSON.parse(lines[0]).response).toBe(ROW.response);
  });

  it('says which of the day’s runs an answer is, after its location', () => {
    expect(record.run).toBe(1);
    expect(exportRecord(ROW, undefined, 3).run).toBe(3);
    expect(
      CSV_HEADERS.slice(CSV_HEADERS.indexOf('region'), CSV_HEADERS.indexOf('region') + 2),
    ).toEqual(['region', 'run']);
    const runOf = dayRunCounter();
    expect([ROW, ROW, { ...ROW, region: 'US' }, ROW].map(runOf)).toEqual([1, 2, 1, 3]);
  });

  it('gives a prompt that is gone an empty text', () => {
    expect(exportRecord(ROW, undefined)).toMatchObject({ prompt: '', topic: '' });
  });
});

describe('file name and filters', () => {
  it('names the file by brand and range', () => {
    const job = { format: 'ndjson', day_from: '2026-11-01', day_to: '2026-11-30' };
    expect(exportFileName(job, 'acme')).toBe('acme_answers_2026-11-01_2026-11-30.ndjson.gz');
    expect(exportFileName({ ...job, format: 'csv' }, 'a "b"/c')).toBe(
      'a-b-c_answers_2026-11-01_2026-11-30.csv.gz',
    );
  });

  it('keeps only the page filters it knows', () => {
    expect(cleanFilters({ model: 'gpt-5', stage: 'learn', foo: 'x', region: '' })).toEqual({
      model: 'gpt-5',
      stage: 'learn',
    });
  });
});

describe('download link', () => {
  const secret = 'test-secret';
  const now = Date.parse('2026-12-15T10:00:00Z');
  const expires = now / 1000 + DOWNLOAD_LINK_SECONDS;
  const id = '11111111-1111-4111-8111-111111111111';

  it('takes the app’s own signature while it is good', () => {
    expect(
      verifyDownload(id, String(expires), signDownload(id, expires, secret), secret, now),
    ).toBe(true);
  });

  it('refuses another export’s, a wrong or an expired signature', () => {
    const sig = signDownload(id, expires, secret);
    expect(verifyDownload('22222222-2222-4222-8222-222222222222', expires, sig, secret, now)).toBe(
      false,
    );
    expect(verifyDownload(id, expires, sig, 'other', now)).toBe(false);
    const flipped = sig.slice(0, -1) + (sig.endsWith('0') ? '1' : '0');
    expect(verifyDownload(id, expires, flipped, secret, now)).toBe(false);
    expect(verifyDownload(id, expires, sig, secret, (expires + 1) * 1000)).toBe(false);
    expect(verifyDownload(id, expires, sig, '', now)).toBe(false);
  });

  it('refuses a link good for longer than the app gives', () => {
    const far = now / 1000 + 3 * DOWNLOAD_LINK_SECONDS;
    expect(verifyDownload(id, far, signDownload(id, far, secret), secret, now)).toBe(false);
  });
});
