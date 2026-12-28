import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * Whether what is being done for a person runs in Chat or in an agent's run,
 * for its row in the activity log (#3891). Chat's writes run inside withVia
 * (lib/chat/write.ts), so the server actions they call needn't be told, and
 * no caller can claim it. Server only.
 */

/** Where a change came from, when it wasn't the app itself. */
export type ActivityVia = 'chat' | 'agent' | 'mcp';

const scope = new AsyncLocalStorage<'chat' | 'agent'>();

/** Runs `fn` as Chat's, or as an agent run's. */
export function withVia<T>(via: 'chat' | 'agent', fn: () => T): T {
  return scope.run(via, fn);
}

/** Chat or an agent, inside withVia; undefined in the app itself. */
export function currentVia(): 'chat' | 'agent' | undefined {
  return scope.getStore();
}

/** Tells the API the same, for what it logs (its VIA_HEADER, activity-usage.js); empty in the app itself. */
export function viaHeaders(): Record<string, string> {
  const via = currentVia();
  return via ? { 'X-Activity-Via': via } : {};
}
