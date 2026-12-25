import { Worker } from 'node:worker_threads';
import { READ } from './read.js';

/**
 * Runs one site's read (read.js) in a thread of its own. The page's HTML is a
 * stranger's choice, and parsing one built to be slow would hold up every
 * other request on this server: here it can only use up its own thread,
 * which is ended past the time limit or the memory limit. The thread gets no
 * environment, so no key of the server's is in it.
 */

const WORKER = new URL('./worker.js', import.meta.url);
/** Past the read's own limit, for the parsing after it. */
const GRACE_MS = 5_000;
export const RUN_MS = READ.budgetMs + GRACE_MS;
const MEMORY_MB = 256;

const unread = (reason) => ({ status: 'failed', result: { reason } });

/** @returns {Promise<{ status: 'done'|'failed', result: object }>} never rejects */
export function runRead(site, { worker = WORKER, timeoutMs = RUN_MS } = {}) {
  return new Promise((resolve) => {
    let thread;
    let timer;
    const end = (answer) => {
      clearTimeout(timer);
      resolve(answer);
      thread?.terminate().catch(() => {});
    };
    try {
      thread = new Worker(worker, {
        workerData: { site },
        env: {},
        execArgv: [],
        resourceLimits: { maxOldGenerationSizeMb: MEMORY_MB },
      });
    } catch {
      end(unread('unreachable'));
      return;
    }
    timer = setTimeout(() => end(unread('timeout')), timeoutMs);
    thread.once('message', end);
    thread.once('error', () => end(unread('not_a_page')));
    thread.once('exit', () => end(unread('unreachable')));
  });
}
