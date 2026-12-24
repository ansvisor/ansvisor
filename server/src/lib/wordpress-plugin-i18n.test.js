import { readFileSync, readdirSync } from 'fs';
import { join } from 'path';
import { describe, expect, it } from 'vitest';
import {
  PLUGIN_DIR,
  check,
  extract,
  extractFromSource,
  jsonFileName,
  parsePo,
  readMo,
  sourceFiles,
} from '../../../integrations/wordpress/i18n.mjs';

/**
 * The WordPress plugin's translations (#3779): the template, each language's
 * .po, .mo and script JSON must match the source. When this fails, run
 * `node integrations/wordpress/i18n.mjs` and commit the files it writes.
 */
describe('WordPress plugin translations (#3779)', () => {
  const languages = join(PLUGIN_DIR, 'languages');

  it('has every translation file up to date', () => {
    expect(check()).toEqual([]);
  });

  it('takes every i18n call in the PHP and JavaScript into the template', () => {
    const calls = sourceFiles()
      .map((file) => readFileSync(join(PLUGIN_DIR, file), 'utf8'))
      .flatMap((src) => [...src.matchAll(/\b(?:__|_e|_x|_n|_nx|esc_(?:html|attr)_[_ex])\(/g)]);
    const refs = extract().flatMap((entry) => entry.refs.filter((ref) => /:\d+$/.test(ref)));
    expect(calls.length).toBeGreaterThan(80);
    expect(refs).toHaveLength(calls.length);
  });

  it('reads plurals, translator notes and both quote styles', () => {
    const php = `<?php echo esc_html__( 'Don\\'t', 'ansvisor-ai-bots' ); ?><p>It's HTML</p><?php _e( "Two \\"words\\"", 'ansvisor-ai-bots' ); __( 'Other', 'other-domain' );`;
    expect(extractFromSource(php, 'x.php')).toEqual([
      { line: 1, msgid: "Don't" },
      { line: 1, msgid: 'Two "words"' },
    ]);
    const js = `sprintf(\n  /* translators: %d: how many. */\n  _n("%d item", "%d items", n, "ansvisor-ai-bots"),\n  n,\n);`;
    expect(extractFromSource(js, 'x.js')).toEqual([
      { line: 3, msgid: '%d item', plural: '%d items', comment: 'translators: %d: how many.' },
    ]);
    expect(() => extractFromSource('__(label, "ansvisor-ai-bots")', 'x.js')).toThrow(
      /constant string/,
    );
  });

  it('keeps every placeholder in each translation', () => {
    const placeholders = (s) => (s.match(/%(\d+\$)?[sdf]/g) ?? []).sort();
    for (const name of readdirSync(languages).filter((n) => n.endsWith('.po'))) {
      for (const entry of parsePo(readFileSync(join(languages, name), 'utf8')).entries) {
        for (const [n, text] of entry.msgstr.entries()) {
          if (!text) continue;
          const source = n > 0 && entry.plural !== undefined ? entry.plural : entry.msgid;
          expect(placeholders(text), `${name}: ${entry.msgid}`).toEqual(placeholders(source));
        }
      }
    }
  });

  it('ships Turkish for the settings page and the panel', () => {
    const mo = readMo(readFileSync(join(languages, 'ansvisor-ai-bots-tr_TR.mo')));
    expect(mo.get('API key')).toBe('API anahtarı');
    expect(mo.get('%d image\u0000%d images')).toBe('%d görsel\u0000%d görsel');

    // WordPress looks for md5('assets/readiness-panel.js') next to the locale.
    const name = jsonFileName('tr_TR', 'assets/readiness-panel.js');
    expect(name).toBe('ansvisor-ai-bots-tr_TR-75b330ade8317dd64af5363417804bce.json');
    const json = JSON.parse(readFileSync(join(languages, name), 'utf8'));
    expect(json.locale_data.messages['Ansvisor AI readiness']).toEqual(['Ansvisor AI hazırlığı']);
    expect(json.locale_data.messages['']['plural-forms']).toBe('nplurals=2; plural=(n > 1);');
    // Only the panel's own strings go to the script.
    expect(json.locale_data.messages['API key']).toBeUndefined();
  });
});
