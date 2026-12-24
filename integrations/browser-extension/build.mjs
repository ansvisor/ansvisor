// Builds the extension into dist/chrome and dist/firefox, each a folder to
// load unpacked. Site Audit's rules are bundled from the server's source
// (src/audit-entry.mjs) with the server's locked esbuild, as packages/audit
// does, so the extension keeps no copy of them. Run `npm ci` in server/ first.
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const require = createRequire(new URL('../../server/package.json', import.meta.url));
const { build } = require('esbuild');
const root = fileURLToPath(new URL('.', import.meta.url));

/** The files copied as they are, next to the bundled audit.js. */
export const STATIC_FILES = [
  'popup.html',
  'popup.css',
  'popup.js',
  'src/report.js',
  'src/visibility.js',
  'src/read-page.js',
  '_locales',
  'icons',
];

/** Firefox needs an add-on id; Chrome warns about the key, so only its build has it. */
export function manifestFor(browser, manifest) {
  if (browser !== 'firefox') return manifest;
  return {
    ...manifest,
    browser_specific_settings: {
      gecko: { id: 'browser-extension@ansvisor.com', strict_min_version: '128.0' },
    },
  };
}

/** Bundles the audit rules for the browser; returns esbuild's metafile. */
export async function bundleAudit(outfile) {
  const { metafile } = await build({
    absWorkingDir: root,
    entryPoints: ['src/audit-entry.mjs'],
    bundle: true,
    format: 'iife',
    globalName: 'AnsvisorAudit',
    platform: 'browser',
    target: ['chrome116', 'firefox128'],
    minify: true,
    legalComments: 'none',
    outfile,
    metafile: true,
    logLevel: 'warning',
  });
  return metafile;
}

/** The licences of the packages the bundle actually holds. */
async function notices(metafile) {
  const packages = new Set();
  for (const path of Object.keys(metafile.inputs)) {
    const match = path.match(/^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//);
    if (match) packages.add(match[1]);
  }
  const out = [];
  for (const path of [...packages].sort()) {
    const dir = resolve(root, path);
    const { name, version } = JSON.parse(await readFile(resolve(dir, 'package.json'), 'utf8'));
    // boolbase 1.0.0 omits its upstream LICENSE from the npm tarball.
    const license =
      name === 'boolbase' && version === '1.0.0'
        ? resolve(root, '../../packages/audit/boolbase.LICENSE')
        : resolve(dir, 'LICENSE');
    out.push(`${name} ${version}\n${await readFile(license, 'utf8')}`);
  }
  return out.join('\n');
}

async function main() {
  const manifest = JSON.parse(await readFile(resolve(root, 'manifest.json'), 'utf8'));
  for (const browser of ['chrome', 'firefox']) {
    const out = resolve(root, 'dist', browser);
    await rm(out, { recursive: true, force: true });
    await mkdir(out, { recursive: true });
    const metafile = await bundleAudit(resolve(out, 'audit.js'));
    for (const file of STATIC_FILES)
      await cp(resolve(root, file), resolve(out, file), { recursive: true });
    await writeFile(
      resolve(out, 'manifest.json'),
      JSON.stringify(manifestFor(browser, manifest), null, 2) + '\n',
    );
    await cp(resolve(root, '../../LICENSE'), resolve(out, 'LICENSE'));
    await writeFile(resolve(out, 'NOTICES.txt'), await notices(metafile));
    console.log(`Built dist/${browser}`);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
