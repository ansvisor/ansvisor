// Checks the Power Query files against the Public Metrics API's OpenAPI spec:
// every path a query calls exists, and every query parameter it sends is one
// that path accepts. Also checks no file carries an API key.
//
// Run: node --test integrations/power-bi/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const queriesDir = join(here, 'queries');
const specPath = join(here, '..', '..', 'docs', 'api-reference', 'openapi.yaml');

/** The spec's GET paths and their query parameter names, read line by line (no YAML dependency). */
function readSpec(text) {
  const lines = text.split('\n');
  const componentParams = new Map();
  const paths = new Map();
  let section = null;
  let currentPath = null;
  let currentComponent = null;
  for (const line of lines) {
    if (/^paths:/.test(line)) section = 'paths';
    else if (/^components:/.test(line)) section = 'components';
    else if (section === 'components' && /^  parameters:/.test(line)) section = 'component-params';
    else if (section === 'component-params' && /^  \S/.test(line)) section = 'components-rest';

    if (section === 'paths') {
      const pathMatch = line.match(/^ {2}(\/\S+):\s*$/);
      if (pathMatch) {
        currentPath = pathMatch[1];
        paths.set(currentPath, { names: new Set(), refs: new Set() });
        continue;
      }
      if (!currentPath) continue;
      const name = line.match(/^ {8}- name:\s*(\S+)/);
      if (name) paths.get(currentPath).names.add(name[1]);
      const ref = line.match(/^ {8}- \$ref:\s*"#\/components\/parameters\/(\w+)"/);
      if (ref) paths.get(currentPath).refs.add(ref[1]);
    } else if (section === 'component-params') {
      const component = line.match(/^ {4}(\w+):\s*$/);
      if (component) currentComponent = component[1];
      const name = line.match(/^ {6}name:\s*(\S+)/);
      if (name && currentComponent) componentParams.set(currentComponent, name[1]);
    }
  }
  const result = new Map();
  for (const [path, { names, refs }] of paths) {
    const all = new Set(names);
    for (const ref of refs) {
      assert.ok(componentParams.has(ref), `spec: unknown parameter component ${ref}`);
      all.add(componentParams.get(ref));
    }
    result.set(path, all);
  }
  return result;
}

/** The text from an opening bracket to its matching close, brackets inside strings ignored. */
function balanced(text, start) {
  const open = text[start];
  const close = { '[': ']', '(': ')' }[open];
  let depth = 0;
  let inString = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === open) depth++;
    else if (ch === close && --depth === 0) return text.slice(start, i + 1);
  }
  throw new Error(`unbalanced ${open} at ${start}`);
}

/** Field names at the top level of a record literal `[a = 1, b = [c = 2]]` → a, b. */
function topLevelFields(record) {
  const fields = [];
  let depth = 0;
  let inString = false;
  let segmentStart = 1;
  const segments = [];
  for (let i = 0; i < record.length; i++) {
    const ch = record[i];
    if (inString) {
      if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === '[' || ch === '(' || ch === '{') depth++;
    else if (ch === ']' || ch === ')' || ch === '}') {
      depth--;
      if (depth === 0) segments.push(record.slice(segmentStart, i));
    } else if (ch === ',' && depth === 1) {
      segments.push(record.slice(segmentStart, i));
      segmentStart = i + 1;
    }
  }
  for (const segment of segments) {
    const m = segment.match(/^\s*([A-Za-z_][\w]*)\s*=(?!=)/);
    if (m) fields.push(m[1]);
  }
  return fields;
}

const stripComments = (text) => text.replace(/\/\/.*$/gm, '');

const files = new Map(
  readdirSync(queriesDir)
    .filter((f) => f.endsWith('.pq'))
    .map((f) => [f.replace(/\.pq$/, ''), stripComments(readFileSync(join(queriesDir, f), 'utf8'))]),
);

/** The record a name stands for: `Name = [...]` in this file, else in Name.pq. */
function resolveRecord(name, ownText) {
  for (const text of [ownText, files.get(name)]) {
    if (!text) continue;
    const at = text.search(new RegExp(`\\b${name}\\s*=\\s*\\[`));
    if (at === -1) continue;
    return balanced(text, text.indexOf('[', at));
  }
  throw new Error(`can't find the record ${name}`);
}

/** Every AnsvisorGet("path", query) call in a file: the path and the query parameter names. */
function calls(text) {
  const found = [];
  const re = /AnsvisorGet\(\s*"([^"]+)"\s*,/g;
  let m;
  while ((m = re.exec(text))) {
    const args = balanced(text, text.indexOf('(', m.index));
    const query = args.slice(args.indexOf(',', args.indexOf(m[1]) + m[1].length) + 1, -1);
    const params = new Set();
    for (const part of query.split('&').map((p) => p.trim())) {
      if (part === 'null' || part === '') continue;
      const record = part.startsWith('[') ? balanced(part, 0) : resolveRecord(part, text);
      for (const field of topLevelFields(record)) params.add(field);
    }
    found.push({ path: m[1], params });
  }
  return found;
}

const spec = readSpec(readFileSync(specPath, 'utf8'));

test('the spec parser finds the Public Metrics paths', () => {
  assert.ok(spec.has('/api/v1/brands'));
  assert.ok(spec.get('/api/v1/visibility-trend').has('brand_id'));
  assert.ok(spec.get('/api/v1/answers').has('cursor'));
});

test('every endpoint query calls the API', () => {
  const endpointQueries = [...files].filter(([, text]) => calls(text).length > 0);
  assert.ok(endpointQueries.length >= 6, 'expected at least six endpoint queries');
});

for (const [name, text] of files) {
  for (const { path, params } of calls(text)) {
    test(`${name}.pq: ${path} is in the OpenAPI spec`, () => {
      assert.ok(!path.startsWith('/'), 'RelativePath must not start with a slash');
      assert.ok(spec.has(`/${path}`), `/${path} is not a path in openapi.yaml`);
    });
    test(`${name}.pq: ${path} accepts every query parameter sent`, () => {
      const allowed = spec.get(`/${path}`) ?? new Set();
      for (const param of params) {
        assert.ok(allowed.has(param), `${param} is not a parameter of /${path}`);
      }
    });
  }
}

test('no query file holds an API key', () => {
  for (const f of readdirSync(queriesDir).filter((n) => n.endsWith('.pq'))) {
    const raw = readFileSync(join(queriesDir, f), 'utf8');
    assert.doesNotMatch(raw, /ans_[A-Za-z0-9_-]{8,}/, `${f} looks like it contains a key`);
  }
  const apiKey = readFileSync(join(queriesDir, 'ApiKey.pq'), 'utf8');
  assert.match(stripComments(apiKey), /^\s*""\s*meta/, 'ApiKey must default to an empty value');
});
