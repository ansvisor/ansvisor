#!/usr/bin/env node
/**
 * Translation files for the WordPress plugin (#3779), with Node alone: no
 * WP-CLI, PHP or gettext needed.
 *
 *   node integrations/wordpress/i18n.mjs          regenerate everything
 *   node integrations/wordpress/i18n.mjs --check  fail if anything is out of date
 *
 * It does what `wp i18n make-pot`, `msgmerge`, `msgfmt` and `wp i18n make-json`
 * would do for this plugin:
 *
 * 1. Reads every `__()`, `_e()`, `_x()`, `_n()`, `esc_html__()`… call with the
 *    `ansvisor-ai-bots` text domain in the PHP file and `assets/*.js`, plus the
 *    plugin header, and writes `languages/ansvisor-ai-bots.pot`.
 * 2. Brings each `languages/ansvisor-ai-bots-{locale}.po` in line with it: new
 *    strings are added untranslated, removed ones dropped, translations kept.
 * 3. Compiles each `.po` to `.mo` (PHP) and to one JSON file per script
 *    (`ansvisor-ai-bots-{locale}-{md5 of the script path}.json`), the files
 *    `wp_set_script_translations()` loads.
 *
 * server/src/lib/wordpress-plugin-i18n.test.js runs the check in CI.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, writeFileSync, unlinkSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const DOMAIN = 'ansvisor-ai-bots';
export const PLUGIN_DIR = join(dirname(fileURLToPath(import.meta.url)), 'ansvisor-ai-bots');
const MAIN_FILE = 'ansvisor-ai-bots.php';

/** Argument names of each WordPress i18n function, in order. */
const FUNCTIONS = {
  __: ['msgid', 'domain'],
  _e: ['msgid', 'domain'],
  esc_html__: ['msgid', 'domain'],
  esc_html_e: ['msgid', 'domain'],
  esc_attr__: ['msgid', 'domain'],
  esc_attr_e: ['msgid', 'domain'],
  _x: ['msgid', 'context', 'domain'],
  _ex: ['msgid', 'context', 'domain'],
  esc_html_x: ['msgid', 'context', 'domain'],
  esc_attr_x: ['msgid', 'context', 'domain'],
  _n: ['msgid', 'plural', null, 'domain'],
  _nx: ['msgid', 'plural', null, 'context', 'domain'],
  _n_noop: ['msgid', 'plural', 'domain'],
  _nx_noop: ['msgid', 'plural', 'context', 'domain'],
};

/** Plugin header fields WordPress translates, as `wp i18n make-pot` lists them. */
const HEADERS = ['Plugin Name', 'Plugin URI', 'Description', 'Author', 'Author URI'];

/** The files to read: the main PHP file, then the scripts in `assets/`. */
export function sourceFiles(pluginDir = PLUGIN_DIR) {
  const assets = readdirSync(join(pluginDir, 'assets'))
    .filter((name) => name.endsWith('.js'))
    .sort()
    .map((name) => `assets/${name}`);
  return [MAIN_FILE, ...assets];
}

// ---- Reading the source ----

/** Decodes a PHP or JS string literal (with its quotes). */
function decodeLiteral(raw, lang) {
  const quote = raw[0];
  const body = raw.slice(1, -1);
  if (lang === 'php' && quote === "'") {
    return body.replace(/\\([\\'])/g, '$1');
  }
  const simple = { n: '\n', t: '\t', r: '\r', v: '\v', f: '\f', 0: '\0', $: '$' };
  return body.replace(/\\(u\{[0-9a-fA-F]+\}|u[0-9a-fA-F]{4}|x[0-9a-fA-F]{2}|[\s\S])/g, (_, esc) => {
    if (esc[0] === 'u' && esc.length > 1) {
      return String.fromCodePoint(parseInt(esc.replace(/[u{}]/g, ''), 16));
    }
    if (esc[0] === 'x' && esc.length === 3) return String.fromCharCode(parseInt(esc.slice(1), 16));
    if (esc in simple) return simple[esc];
    if (esc === '\n') return '';
    // PHP keeps unknown escapes in double quotes; JS drops the backslash.
    return lang === 'php' && !['\\', '"'].includes(esc) ? `\\${esc}` : esc;
  });
}

/**
 * Splits source into code tokens, skipping comments (kept for translator
 * notes) and, in PHP, the HTML outside `<?php … ?>`.
 * Yields { type: 'str' | 'ident' | 'punct' | 'comment', text, pos }.
 */
function* tokens(src, lang) {
  let i = 0;
  let html = lang === 'php';
  while (i < src.length) {
    if (html) {
      const open = src.indexOf('<?php', i);
      const short = src.indexOf('<?=', i);
      const next = [open, short].filter((p) => p >= 0).sort((a, b) => a - b)[0];
      if (next === undefined) return;
      i = next + (next === open ? 5 : 3);
      html = false;
      continue;
    }
    const c = src[i];
    if (lang === 'php' && src.startsWith('?>', i)) {
      html = true;
      i += 2;
      yield { type: 'punct', text: ';', pos: i };
      continue;
    }
    if (/\s/.test(c)) {
      i++;
    } else if (src.startsWith('//', i) || (lang === 'php' && c === '#' && src[i + 1] !== '[')) {
      let end = src.indexOf('\n', i);
      if (end < 0) end = src.length;
      if (lang === 'php') {
        const close = src.indexOf('?>', i);
        if (close >= 0 && close < end) end = close;
      }
      yield { type: 'comment', text: src.slice(i, end), pos: i };
      i = end;
    } else if (src.startsWith('/*', i)) {
      const end = src.indexOf('*/', i + 2);
      const stop = end < 0 ? src.length : end + 2;
      yield { type: 'comment', text: src.slice(i, stop), pos: i };
      i = stop;
    } else if (c === '"' || c === "'" || c === '`') {
      let j = i + 1;
      while (j < src.length && src[j] !== c) j += src[j] === '\\' ? 2 : 1;
      const raw = src.slice(i, j + 1);
      // A template literal with ${} isn't a constant string.
      const constant = c !== '`' || !raw.includes('${');
      yield { type: constant ? 'str' : 'expr', text: raw, pos: i };
      i = j + 1;
    } else if (/[A-Za-z_$\\]/.test(c)) {
      const m = /^[A-Za-z0-9_$\\]+/.exec(src.slice(i, i + 200));
      yield { type: 'ident', text: m[0], pos: i };
      i += m[0].length;
    } else {
      yield { type: 'punct', text: c, pos: i };
      i++;
    }
  }
}

function lineOf(src, pos) {
  let line = 1;
  for (let i = 0; i < pos; i++) if (src.charCodeAt(i) === 10) line++;
  return line;
}

/**
 * The i18n calls in one file: [{ msgid, plural?, context?, comment?, line }].
 * A call with our domain whose strings aren't constants is an error, so a
 * string is never silently left out of the template.
 */
export function extractFromSource(src, file) {
  const lang = file.endsWith('.php') ? 'php' : 'js';
  const list = [...tokens(src, lang)];
  const found = [];
  let lastComment = null;
  for (let k = 0; k < list.length; k++) {
    const tok = list[k];
    if (tok.type === 'comment') {
      lastComment = { text: tok.text, index: k };
      continue;
    }
    const spec = tok.type === 'ident' && FUNCTIONS[tok.text];
    const prev = list[k - 1];
    // Skip method calls (`obj.__()`, `$x->__()`) and definitions.
    const isMember =
      prev &&
      ((prev.type === 'punct' && prev.text === '.' && lang === 'js') ||
        (prev.type === 'punct' && prev.text === '>' && list[k - 2]?.text === '-') ||
        (prev.type === 'ident' && prev.text === 'function'));
    if (!spec || isMember || list[k + 1]?.text !== '(') continue;

    // Read the arguments at depth 0: each is a constant string or something else.
    const args = [];
    let depth = 0;
    let current = [];
    let j = k + 2;
    for (; j < list.length; j++) {
      const t = list[j];
      if (t.type === 'comment') continue;
      if (t.type === 'punct' && '([{'.includes(t.text)) depth++;
      if (t.type === 'punct' && ')]}'.includes(t.text)) {
        if (depth === 0) break;
        depth--;
      }
      if (depth === 0 && t.type === 'punct' && t.text === ',') {
        args.push(current);
        current = [];
      } else {
        current.push(t);
      }
    }
    if (current.length) args.push(current);
    const value = (arg) =>
      arg && arg.length === 1 && arg[0].type === 'str' ? decodeLiteral(arg[0].text, lang) : null;

    const domainIndex = spec.indexOf('domain');
    if (value(args[domainIndex]) !== DOMAIN) continue;
    const entry = { line: lineOf(src, tok.pos) };
    for (const [index, name] of spec.entries()) {
      if (!name || name === 'domain') continue;
      const v = value(args[index]);
      if (v === null) {
        throw new Error(
          `${file}:${entry.line}: ${tok.text}() needs a constant string as its ${name}, so it can be translated.`,
        );
      }
      entry[name] = v;
    }
    if (lastComment && /translators:/i.test(lastComment.text)) {
      // The note applies when only an opening parenthesis or a comma, or
      // nothing, stands between it and the call (as `wp i18n make-pot` reads it).
      const between = list.slice(lastComment.index + 1, k);
      if (between.length <= 2 && between.every((t) => t.type === 'punct' || t.text === 'echo')) {
        entry.comment = lastComment.text
          .replace(/^\/\*+|\*+\/$|^\/\/|^#/g, '')
          .split('\n')
          .map((l) => l.replace(/^\s*\*?\s?/, '').trim())
          .filter(Boolean)
          .join(' ');
      }
    }
    found.push(entry);
    k = j;
  }
  return found;
}

/** The plugin header fields WordPress translates: [{ msgid, comment }]. */
function headerEntries(src) {
  const block = /\/\*\*?([\s\S]*?)\*\//.exec(src)?.[1] ?? '';
  const out = [];
  for (const name of HEADERS) {
    const m = new RegExp(`^[\\s*]*${name}:[ \\t]*(.+)$`, 'mi').exec(block);
    if (m) out.push({ msgid: m[1].trim(), comment: `${name} of the plugin` });
  }
  return out;
}

const keyOf = (e) => (e.context ? `${e.context}\u0004${e.msgid}` : e.msgid);

/** Every translatable string in the plugin, merged by (context, msgid), in source order. */
export function extract(pluginDir = PLUGIN_DIR) {
  const byKey = new Map();
  const add = (e, ref) => {
    const key = keyOf(e);
    let entry = byKey.get(key);
    if (!entry) {
      entry = { msgid: e.msgid, context: e.context, plural: e.plural, comments: [], refs: [] };
      byKey.set(key, entry);
    } else if (e.plural && entry.plural && e.plural !== entry.plural) {
      throw new Error(`${ref}: "${e.msgid}" has two different plurals.`);
    }
    entry.plural ??= e.plural;
    if (e.comment && !entry.comments.includes(e.comment)) entry.comments.push(e.comment);
    if (!entry.refs.includes(ref)) entry.refs.push(ref);
  };
  const main = readFileSync(join(pluginDir, MAIN_FILE), 'utf8');
  for (const e of headerEntries(main)) add(e, MAIN_FILE);
  for (const file of sourceFiles(pluginDir)) {
    const src = readFileSync(join(pluginDir, file), 'utf8');
    for (const e of extractFromSource(src, file)) add(e, `${file}:${e.line}`);
  }
  return [...byKey.values()];
}

// ---- Writing and reading .po / .pot ----

const escapePo = (s) =>
  s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\t/g, '\\t').replace(/\n/g, '\\n');

function poString(keyword, value) {
  if (!value.includes('\n') || value.indexOf('\n') === value.length - 1) {
    return `${keyword} "${escapePo(value)}"`;
  }
  const parts = value.split(/(?<=\n)/).map((p) => `"${escapePo(p)}"`);
  return [`${keyword} ""`, ...parts].join('\n');
}

const hasPlaceholder = (s) => /%(\d+\$)?[sdf]/.test(s);

function formatEntry(entry) {
  const lines = [];
  for (const c of entry.comments ?? []) lines.push(`#. ${c}`);
  for (const r of entry.refs ?? []) lines.push(`#: ${r}`);
  const flags = [...(entry.flags ?? [])];
  if (
    !flags.includes('php-format') &&
    (hasPlaceholder(entry.msgid) || hasPlaceholder(entry.plural ?? ''))
  ) {
    flags.push('php-format');
  }
  if (flags.length) lines.push(`#, ${flags.join(', ')}`);
  if (entry.context) lines.push(poString('msgctxt', entry.context));
  lines.push(poString('msgid', entry.msgid));
  if (entry.plural !== undefined) {
    lines.push(poString('msgid_plural', entry.plural));
    const forms = entry.msgstr?.length ? entry.msgstr : ['', ''];
    forms.forEach((s, n) => lines.push(poString(`msgstr[${n}]`, s)));
  } else {
    lines.push(poString('msgstr', entry.msgstr?.[0] ?? ''));
  }
  return lines.join('\n');
}

function pluginVersion(pluginDir) {
  const main = readFileSync(join(pluginDir, MAIN_FILE), 'utf8');
  return /^[\s*]*Version:\s*(\S+)/m.exec(main)?.[1] ?? '';
}

/** The `.pot` file. It carries no creation date, so it only changes when a string does. */
export function buildPot(entries, pluginDir = PLUGIN_DIR) {
  const header = [
    '# Copyright (C) Ansvisor',
    '# This file is distributed under the MIT license.',
    '# Generated by integrations/wordpress/i18n.mjs: edit the source, not this file.',
    'msgid ""',
    'msgstr ""',
    `"Project-Id-Version: Ansvisor AI Bots ${pluginVersion(pluginDir)}\\n"`,
    '"Report-Msgid-Bugs-To: https://github.com/ansvisor/ansvisor/issues\\n"',
    '"MIME-Version: 1.0\\n"',
    '"Content-Type: text/plain; charset=UTF-8\\n"',
    '"Content-Transfer-Encoding: 8bit\\n"',
    `"X-Domain: ${DOMAIN}\\n"`,
  ].join('\n');
  return [header, ...entries.map((e) => formatEntry({ ...e, flags: [] }))].join('\n\n') + '\n';
}

/** A quoted `.po` string's value. */
function unquote(quoted) {
  const escapes = { n: '\n', t: '\t', r: '\r', '\\': '\\', '"': '"' };
  return quoted.slice(1, -1).replace(/\\(.)/g, (_, c) => escapes[c] ?? c);
}

/** Parses a `.po` file: { header: string[] (raw lines), headerValue, entries }. */
export function parsePo(text) {
  const blocks = text
    .replace(/\r\n/g, '\n')
    .split(/\n\s*\n/)
    .filter((b) => b.trim());
  const entries = [];
  let header = null;
  for (const block of blocks) {
    const entry = { comments: [], refs: [], flags: [], translatorComments: [], msgstr: [] };
    let field = null;
    let obsolete = false;
    for (const line of block.split('\n')) {
      if (line.startsWith('#~')) {
        obsolete = true;
      } else if (line.startsWith('#.')) {
        entry.comments.push(line.slice(2).trim());
      } else if (line.startsWith('#:')) {
        entry.refs.push(...line.slice(2).trim().split(/\s+/));
      } else if (line.startsWith('#,')) {
        entry.flags.push(
          ...line
            .slice(2)
            .split(',')
            .map((f) => f.trim())
            .filter(Boolean),
        );
      } else if (line.startsWith('#')) {
        entry.translatorComments.push(line);
      } else {
        const m = /^(msgctxt|msgid_plural|msgid|msgstr(?:\[(\d+)\])?)\s+(".*")$/.exec(line.trim());
        if (m) {
          field = m[2] !== undefined ? ['msgstr', Number(m[2])] : [m[1]];
          const value = unquote(m[3]);
          if (field[0] === 'msgstr') entry.msgstr[field[1] ?? 0] = value;
          else
            entry[
              field[0] === 'msgid_plural' ? 'plural' : field[0] === 'msgctxt' ? 'context' : 'msgid'
            ] = value;
        } else if (/^".*"$/.test(line.trim()) && field) {
          const value = unquote(line.trim());
          if (field[0] === 'msgstr') entry.msgstr[field[1] ?? 0] += value;
          else {
            const name =
              field[0] === 'msgid_plural' ? 'plural' : field[0] === 'msgctxt' ? 'context' : 'msgid';
            entry[name] += value;
          }
        }
      }
    }
    if (obsolete || entry.msgid === undefined) continue;
    if (entry.msgid === '' && !entry.context && header === null) {
      header = { raw: block, value: entry.msgstr[0] ?? '' };
    } else {
      entries.push(entry);
    }
  }
  return { header, entries };
}

/** Like msgmerge: the template's strings and order, with the translations the `.po` already has. */
export function mergePo(poText, entries) {
  const po = parsePo(poText);
  const old = new Map(po.entries.map((e) => [keyOf(e), e]));
  const body = entries.map((e) => {
    const prev = old.get(keyOf(e));
    const samePlural = prev && (prev.plural ?? null) === (e.plural ?? null);
    const lines = [];
    if (prev) lines.push(...prev.translatorComments);
    const formatted = formatEntry({
      ...e,
      flags: samePlural ? prev.flags.filter((f) => f !== 'php-format') : [],
      msgstr: samePlural ? prev.msgstr : undefined,
    });
    return [...lines, formatted].join('\n');
  });
  return [po.header.raw, ...body].join('\n\n') + '\n';
}

function headerField(headerValue, name) {
  return new RegExp(`^${name}:\\s*(.*)$`, 'mi').exec(headerValue)?.[1]?.trim() ?? '';
}

/** Entries of a `.po` that ship: translated and not fuzzy. */
function translated(po) {
  return po.entries.filter(
    (e) => !e.flags.includes('fuzzy') && e.msgstr.length > 0 && e.msgstr.every((s) => s !== ''),
  );
}

// ---- Compiling ----

/** A GNU `.mo` file (little-endian, no hash table), as msgfmt writes one. */
export function buildMo(po) {
  const pairs = translated(po).map((e) => [
    (e.context ? `${e.context}\u0004` : '') +
      e.msgid +
      (e.plural !== undefined ? `\0${e.plural}` : ''),
    e.msgstr.join('\0'),
  ]);
  pairs.push(['', po.header.value]);
  const encoded = pairs
    .map(([k, v]) => [Buffer.from(k, 'utf8'), Buffer.from(v, 'utf8')])
    .sort((a, b) => Buffer.compare(a[0], b[0]));
  const n = encoded.length;
  const origTable = 28;
  const transTable = origTable + n * 8;
  let offset = transTable + n * 8;
  const head = Buffer.alloc(offset);
  head.writeUInt32LE(0x950412de, 0);
  head.writeUInt32LE(0, 4);
  head.writeUInt32LE(n, 8);
  head.writeUInt32LE(origTable, 12);
  head.writeUInt32LE(transTable, 16);
  head.writeUInt32LE(0, 20);
  head.writeUInt32LE(offset, 24);
  const data = [];
  for (const [col, table] of [
    [0, origTable],
    [1, transTable],
  ]) {
    encoded.forEach((pair, i) => {
      head.writeUInt32LE(pair[col].length, table + i * 8);
      head.writeUInt32LE(offset, table + i * 8 + 4);
      data.push(pair[col], Buffer.from([0]));
      offset += pair[col].length + 1;
    });
  }
  return Buffer.concat([head, ...data]);
}

/** Reads a `.mo` file back: Map of key → translation (for tests). */
export function readMo(buffer) {
  const n = buffer.readUInt32LE(8);
  const orig = buffer.readUInt32LE(12);
  const trans = buffer.readUInt32LE(16);
  const at = (table, i) => {
    const len = buffer.readUInt32LE(table + i * 8);
    const off = buffer.readUInt32LE(table + i * 8 + 4);
    return buffer.subarray(off, off + len).toString('utf8');
  };
  const map = new Map();
  for (let i = 0; i < n; i++) map.set(at(orig, i), at(trans, i));
  return map;
}

/** The name WordPress's load_script_textdomain() looks for: md5 of the script's path in the plugin. */
export function jsonFileName(locale, script) {
  return `${DOMAIN}-${locale}-${createHash('md5').update(script).digest('hex')}.json`;
}

/** The Jed JSON files for the scripts, as `wp i18n make-json` writes them: { name: text }. */
export function buildJson(po, locale) {
  const files = {};
  const scripts = new Map();
  for (const e of translated(po)) {
    for (const ref of e.refs) {
      const file = ref.replace(/:\d+$/, '');
      if (!file.endsWith('.js')) continue;
      if (!scripts.has(file)) scripts.set(file, []);
      if (!scripts.get(file).includes(e)) scripts.get(file).push(e);
    }
  }
  for (const [script, list] of scripts) {
    const messages = {
      '': {
        domain: 'messages',
        lang: headerField(po.header.value, 'Language') || locale,
        'plural-forms': headerField(po.header.value, 'Plural-Forms'),
      },
    };
    for (const e of list) messages[keyOf(e)] = e.msgstr;
    const doc = {
      'translation-revision-date': headerField(po.header.value, 'PO-Revision-Date'),
      generator: 'integrations/wordpress/i18n.mjs',
      source: script,
      domain: 'messages',
      locale_data: { messages },
    };
    files[jsonFileName(locale, script)] = JSON.stringify(doc) + '\n';
  }
  return files;
}

// ---- Putting it together ----

/**
 * Every file the `languages/` folder should hold, from the source and the
 * `.po` files' translations: { name: string | Buffer }.
 */
export function expectedFiles(pluginDir = PLUGIN_DIR) {
  const dir = join(pluginDir, 'languages');
  const entries = extract(pluginDir);
  const files = { [`${DOMAIN}.pot`]: buildPot(entries, pluginDir) };
  const poNames = existsSync(dir)
    ? readdirSync(dir).filter((name) => name.startsWith(`${DOMAIN}-`) && name.endsWith('.po'))
    : [];
  for (const name of poNames.sort()) {
    const locale = name.slice(DOMAIN.length + 1, -3);
    const merged = mergePo(readFileSync(join(dir, name), 'utf8'), entries);
    const po = parsePo(merged);
    files[name] = merged;
    files[`${DOMAIN}-${locale}.mo`] = buildMo(po);
    Object.assign(files, buildJson(po, locale));
  }
  return files;
}

/** The files that differ from what they should be, and the stale ones: [{ name, problem }]. */
export function check(pluginDir = PLUGIN_DIR) {
  const dir = join(pluginDir, 'languages');
  const expected = expectedFiles(pluginDir);
  const problems = [];
  for (const [name, content] of Object.entries(expected)) {
    const path = join(dir, name);
    if (!existsSync(path)) problems.push({ name, problem: 'missing' });
    else if (!Buffer.from(content).equals(readFileSync(path)))
      problems.push({ name, problem: 'out of date' });
  }
  const generated = /\.(pot|mo|json)$/;
  for (const name of existsSync(dir) ? readdirSync(dir) : []) {
    if (generated.test(name) && !(name in expected)) problems.push({ name, problem: 'stale' });
  }
  return problems;
}

function write(pluginDir = PLUGIN_DIR) {
  const dir = join(pluginDir, 'languages');
  const expected = expectedFiles(pluginDir);
  for (const [name, content] of Object.entries(expected)) writeFileSync(join(dir, name), content);
  for (const name of readdirSync(dir)) {
    if (/\.(mo|json)$/.test(name) && !(name in expected)) unlinkSync(join(dir, name));
  }
  for (const name of Object.keys(expected).filter((n) => n.endsWith('.po'))) {
    const po = parsePo(expected[name]);
    const missing = po.entries.length - translated(po).length;
    console.log(`${name}: ${po.entries.length - missing}/${po.entries.length} translated`);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  if (process.argv.includes('--check')) {
    const problems = check();
    for (const p of problems) console.error(`languages/${p.name}: ${p.problem}`);
    if (problems.length) {
      console.error('Run `node integrations/wordpress/i18n.mjs` and commit the result.');
      process.exit(1);
    }
    console.log('Translation files are up to date.');
  } else {
    write();
  }
}
