import { describe, expect, it } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { readGscGenAiCsvFiles, readGscGenAiUpload } from './gsc-gen-ai-import';

// The export's files as Search Console writes them in Turkish (names and
// headers follow the account's language), with example pages.
const CHART = [
  '"Tarih","Tıklamalar","Gösterimler","TO"',
  '"2026-09-03","2","196","1.02%"',
  '"2026-09-04","0","164","0%"',
  '"2026-09-05","4","179","2.23%"',
].join('\n');
const PAGES = [
  '"En alakalı sayfalar","Tıklamalar","Gösterimler","TO"',
  '"https://www.example.com/blog/guide","35","5010","0.7%"',
  '"https://www.example.com/","31","9094","0.34%"',
].join('\n');
const COUNTRIES = ['"Ülke","Tıklamalar","Gösterimler","TO"', '"Türkiye","22","2039","1.08%"'].join(
  '\n',
);
const FILTERS = [
  '"Filtre uygula","Değer"',
  '"Arama türü","Web (metin tabanlı)"',
  '"Tarih","Son 3 ay"',
].join('\n');

const ZIP_NAME =
  'https___www.example.com_-Performance-on-Search-Generative-AI-Features-2026-12-04.zip';

function zip(files: Record<string, string>): Uint8Array {
  return zipSync(Object.fromEntries(Object.entries(files).map(([n, t]) => [n, strToU8(t)])));
}

describe('readGscGenAiCsvFiles', () => {
  it('reads the days and pages by what the files hold, whatever their language', () => {
    const read = readGscGenAiCsvFiles([
      { name: 'Grafik.csv', text: CHART },
      { name: 'Sayfa sayısı.csv', text: PAGES },
      { name: 'Ülkeler.csv', text: COUNTRIES },
      { name: 'Filtreler.csv', text: FILTERS },
    ]);
    expect(read).toEqual({
      ok: true,
      days: [
        { date: '2026-09-03', clicks: 2, impressions: 196 },
        { date: '2026-09-04', clicks: 0, impressions: 164 },
        { date: '2026-09-05', clicks: 4, impressions: 179 },
      ],
      pages: [
        { page: 'https://www.example.com/', clicks: 31, impressions: 9094 },
        { page: 'https://www.example.com/blog/guide', clicks: 35, impressions: 5010 },
      ],
      periodStart: '2026-09-03',
      periodEnd: '2026-09-05',
    });
  });

  it('reads English headers and semicolons too', () => {
    const read = readGscGenAiCsvFiles([
      { name: 'Chart.csv', text: 'Date;Clicks;Impressions;CTR\n2026-10-01;1;20;5%' },
    ]);
    expect(read).toMatchObject({
      ok: true,
      days: [{ date: '2026-10-01', clicks: 1, impressions: 20 }],
      pages: [],
    });
  });

  it('needs the chart', () => {
    expect(readGscGenAiCsvFiles([{ name: 'Pages.csv', text: PAGES }])).toEqual({
      ok: false,
      code: 'no_days',
    });
  });

  it("refuses Search Console's other Performance export", () => {
    expect(
      readGscGenAiCsvFiles(
        [{ name: 'Chart.csv', text: CHART }],
        ['https___www.example.com_-Performance-on-Search-2026-12-04.zip'],
      ),
    ).toEqual({ ok: false, code: 'not_gen_ai' });
  });
});

describe('readGscGenAiUpload', () => {
  it("reads the export's zip", () => {
    const read = readGscGenAiUpload([
      { name: ZIP_NAME, bytes: zip({ 'Grafik.csv': CHART, 'Sayfa sayısı.csv': PAGES }) },
    ]);
    expect(read).toMatchObject({ ok: true, periodStart: '2026-09-03', periodEnd: '2026-09-05' });
    if (read.ok) expect(read.pages).toHaveLength(2);
  });

  it('reads CSV files picked one by one', () => {
    const read = readGscGenAiUpload([{ name: 'Grafik.csv', bytes: strToU8(CHART) }]);
    expect(read).toMatchObject({ ok: true, pages: [] });
  });

  it("says when a file can't be read", () => {
    expect(
      readGscGenAiUpload([{ name: 'x.zip', bytes: new Uint8Array([0x50, 0x4b, 1, 2]) }]),
    ).toEqual({
      ok: false,
      code: 'unreadable',
    });
    expect(readGscGenAiUpload([{ name: 'empty.csv', bytes: new Uint8Array() }])).toEqual({
      ok: false,
      code: 'unreadable',
    });
  });
});
