import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll } from 'vitest';

/**
 * Each test file gets its own copy of server/messages (see messagesDir in
 * lib/i18n.js). Tests write a throwaway de.json there; in the shared folder,
 * files running side by side deleted each other's and failed at random.
 */
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../messages');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ansvisor-messages-'));
for (const name of fs.readdirSync(repo).filter((n) => n.endsWith('.json'))) {
  fs.copyFileSync(path.join(repo, name), path.join(dir, name));
}
process.env.ANSVISOR_TEST_MESSAGES_DIR = dir;

afterAll(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});
