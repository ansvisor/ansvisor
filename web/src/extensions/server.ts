import type { ServerExtension } from '@/lib/extensions/types';

/**
 * The server-only parts of this build's extensions: none. Replaced together
 * with ./index.ts by a build that includes extensions; never imported by
 * the browser's code. See docs/contributing/extensions.md.
 */
const serverExtensions: readonly ServerExtension[] = [];

export default serverExtensions;
