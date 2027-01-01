import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { expect, it } from 'vitest';

/**
 * Every route loads in Node itself. A name imported from a file that doesn't
 * export it is only undefined in Vitest, while Node refuses the file, and with
 * it the whole server (2027-01-01).
 */
it('load in Node, each import there', { timeout: 90_000 }, async () => {
  const routes = fileURLToPath(new URL('./index.js', import.meta.url));
  const load = 'await import(process.argv[1]); process.exit(0);';
  await expect(
    promisify(execFile)(process.execPath, ['--input-type=module', '-e', load, routes], {
      env: {
        PATH: process.env.PATH,
        SUPABASE_URL: 'http://127.0.0.1:1',
        SUPABASE_SERVICE_ROLE_KEY: 'none',
        SUPABASE_ANON_KEY: 'none',
      },
    }),
  ).resolves.toBeTruthy();
});
