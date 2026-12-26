/**
 * Reports UI strings that are in web/messages/en.json but missing (or empty)
 * in another language's file, where the app shows the English text instead.
 * Also lists keys a language still has that en.json no longer does.
 *
 * Run from web/:
 *   yarn i18n:missing              one line per language, with the biggest areas
 *   yarn i18n:missing --list tr    every missing key of one language
 *
 * It never fails (exit code 0): CI runs it as a report. On GitHub Actions the
 * table is also written to the job summary.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { flatten } from './translate-messages-lib.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MESSAGES = path.resolve(HERE, '../messages');
const NOT_LOCALES = new Set(['en.json', 'glossary.json']);

/**
 * Missing and stale leaf keys of one language against English. A key whose
 * value is empty counts as missing, as the app falls back to English for it.
 * `areas` counts the missing keys by their first two path segments, biggest first.
 */
export function findGaps(english, messages) {
  const own = new Map(flatten(messages));
  const englishKeys = flatten(english).map(([key]) => key);
  const known = new Set(englishKeys);
  const missing = englishKeys.filter((key) => !own.get(key)?.trim());
  const stale = [...own.keys()].filter((key) => !known.has(key));
  const counts = new Map();
  for (const key of missing) {
    const area = key.split('.').slice(0, 2).join('.');
    counts.set(area, (counts.get(area) ?? 0) + 1);
  }
  const areas = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  return { missing, stale, areas };
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(path.join(MESSAGES, file), 'utf8'));
}

function main() {
  const english = readJson('en.json');
  const files = fs
    .readdirSync(MESSAGES)
    .filter((file) => file.endsWith('.json') && !NOT_LOCALES.has(file))
    .sort();

  const listAt = process.argv.indexOf('--list');
  if (listAt >= 0) {
    const locale = process.argv[listAt + 1];
    if (!files.includes(`${locale}.json`)) {
      console.log(`No messages file for "${locale}".`);
      return;
    }
    const { missing, stale } = findGaps(english, readJson(`${locale}.json`));
    for (const key of missing) console.log(key);
    for (const key of stale) console.log(`${key} (not in en.json)`);
    return;
  }

  const rows = files.map((file) => ({
    locale: file.replace(/\.json$/, ''),
    ...findGaps(english, readJson(file)),
  }));
  const top = (areas) =>
    areas
      .slice(0, 3)
      .map(([area, n]) => `${area} ${n}`)
      .join(', ');

  for (const { locale, missing, stale, areas } of rows) {
    const extra = stale.length ? `, ${stale.length} not in en.json` : '';
    const where = missing.length ? ` (${top(areas)})` : '';
    console.log(`${locale.padEnd(6)} ${missing.length} missing${extra}${where}`);
  }
  if (rows.some((row) => row.missing.length || row.stale.length))
    console.log('\nThese show in English. List one language: yarn i18n:missing --list <locale>');

  const summary = process.env.GITHUB_STEP_SUMMARY;
  if (summary) {
    const lines = [
      '### Missing translations',
      '',
      '| Language | Missing | Not in en.json | Biggest areas |',
      '| --- | ---: | ---: | --- |',
      ...rows.map(
        ({ locale, missing, stale, areas }) =>
          `| ${locale} | ${missing.length} | ${stale.length} | ${top(areas)} |`,
      ),
      '',
    ];
    fs.appendFileSync(summary, lines.join('\n'));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
