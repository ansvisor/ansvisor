import { extensionChatTools } from '@/lib/extensions/server';
import { TRUSTED_READS, WORKSPACE_READS } from '../untrusted';
import type { ChatTool } from './define-tool';
import { CHAT_TOOLS, chatTool } from './tools';

/**
 * Chat tools that an active extension adds (lib/extensions/server.ts
 * extensionChatTools): available in Chat only for a workspace the extension
 * is on for, and only behind the extension flags. With none listed or none
 * on, a run's rows are CHAT_TOOLS itself, unchanged.
 *
 * An extension's row goes through the same precedence as Chat's own (role,
 * plan, brand, mode), with stricter limits on top:
 *
 *   - a READ is always untrusted data and taints the run (untrusted.ts): its
 *     name may not be one of the trusted or workspace reads;
 *   - a WRITE always shows an approval card, in every mode (Ask, alwaysCard),
 *     whatever policy the row declared;
 *   - an EXECUTE, a row that goes live on its own and a row that runs
 *     without a session are never taken;
 *   - a row whose name or label key is already Chat's is never taken, so it
 *     can't stand in for one of Chat's own rows or their policies.
 *
 * Server code only.
 */

/** An extension row's name: lower-case words joined by underscores. */
const TOOL_NAME = /^[a-z][a-z0-9_]{1,63}$/;

/** The rows an extension may add, as Chat will run them; null for one it never takes. */
export function asExtensionTool(tool: ChatTool): ChatTool | null {
  if (!TOOL_NAME.test(tool.name)) return null;
  if (chatTool(tool.name) || CHAT_TOOLS.some((own) => own.labelKey === tool.labelKey)) return null;
  if (TRUSTED_READS.has(tool.name) || WORKSPACE_READS.has(tool.name)) return null;
  if (tool.goLive || tool.sessionFree || tool.runFor || tool.flags.goLiveOnOwn) return null;
  if (tool.class === 'read') return tool;
  if (tool.class !== 'write') return null;
  return {
    ...tool,
    defaultPolicy: 'ask',
    maxPolicy: 'ask',
    flags: { ...tool.flags, alwaysCard: true },
  };
}

/** The extension rows on for a workspace, each once, as Chat runs them. */
export function extensionToolRows(
  organizationId: string | null | undefined,
  rows: readonly ChatTool[] = extensionChatTools(organizationId),
): ChatTool[] {
  if (rows.length === 0) return [];
  const out: ChatTool[] = [];
  for (const row of rows) {
    const tool = asExtensionTool(row);
    if (!tool || out.some((t) => t.name === tool.name || t.labelKey === tool.labelKey)) continue;
    out.push(tool);
  }
  return out;
}

/** Every row a run in this workspace may be given: CHAT_TOOLS itself when no extension adds any. */
export function runChatTools(
  organizationId: string | null | undefined,
  rows?: readonly ChatTool[],
): readonly ChatTool[] {
  const extra = extensionToolRows(organizationId, rows);
  return extra.length === 0 ? CHAT_TOOLS : [...CHAT_TOOLS, ...extra];
}

/** A row by its internal name, Chat's own first, then this workspace's extension rows. */
export function chatToolFor(
  name: string,
  organizationId: string | null | undefined,
  rows?: readonly ChatTool[],
): ChatTool | undefined {
  return chatTool(name) ?? extensionToolRows(organizationId, rows).find((t) => t.name === name);
}
