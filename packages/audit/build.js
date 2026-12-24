import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { chmod, copyFile, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

// Use the server's locked tooling. Bundle its rule imports (including the
// selector compiler) and leave only Cheerio to the installing application.
const require = createRequire(new URL('../../server/package.json', import.meta.url));
const { build } = require('esbuild');
const root = fileURLToPath(new URL('.', import.meta.url));
const { metafile } = await build({
  absWorkingDir: root,
  entryPoints: ['index.js', 'cli.js'],
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node20.18',
  external: ['cheerio'],
  outdir: 'dist',
  splitting: true,
  chunkNames: 'rules',
  metafile: true,
});
await copyFile('../../LICENSE', 'dist/LICENSE');
await chmod('dist/cli.js', 0o755);

// Keep the notices for dependencies actually included in the generated code.
const packages = new Set();
for (const path of Object.keys(metafile.inputs)) {
  const match = path.match(/^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//);
  if (match) packages.add(match[1]);
}
const notices = [];
for (const path of packages) {
  const { name, version } = JSON.parse(await readFile(resolve(path, 'package.json'), 'utf8'));
  // boolbase 1.0.0 omits its upstream LICENSE from the npm tarball.
  const license =
    name === 'boolbase' && version === '1.0.0' ? 'boolbase.LICENSE' : resolve(path, 'LICENSE');
  notices.push(name + ' ' + version + '\n' + (await readFile(license, 'utf8')));
}
await writeFile('dist/NOTICES.txt', notices.join('\n'));
