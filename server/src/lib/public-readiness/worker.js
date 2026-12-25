import { parentPort, workerData } from 'node:worker_threads';
import { readSite } from './read.js';

/** One site's read, in a thread of its own (run.js). */
parentPort.postMessage(await readSite(workerData.site));
