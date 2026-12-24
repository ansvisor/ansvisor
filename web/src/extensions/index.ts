import type { Extension } from '@/lib/extensions/types';

/**
 * The extensions this build includes: none. A hosted build may replace this
 * file at build time with its own list; a self-hosted install leaves it
 * empty, and then every extension slot renders nothing and the reserved
 * routes answer 404. See docs/contributing/extensions.md.
 */
const extensions: readonly Extension[] = [];

export default extensions;
