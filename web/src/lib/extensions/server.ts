import registry from '@/extensions';
import serverRegistry from '@/extensions/server';
import type { Messages } from '@/i18n/messages';
import type { ChatTool } from '@/lib/chat/registry/define-tool';
import { activeOf, extensionAccessAllowed, type ExtensionViewer } from './access';
import { extensionEnabled, extensionsOn } from './flag';
import type { Extension, ExtensionPage, ServerExtension } from './types';

/**
 * Server code only (pages, layouts, route handlers): it reads the server
 * registry and the flags. The server's side of extensions: which listed ones are on for a
 * workspace, the page a reserved address names, their Chat tools and their
 * strings. With nothing listed every answer is empty, whatever the flags.
 */

/** Whether this build lists any extension and EXTENSIONS_ENABLED is on: else none is on anywhere. */
export function extensionsAvailable(list: readonly Extension[] = registry): boolean {
  return list.length > 0 && extensionsOn();
}

/** The ids of the listed extensions on for a workspace. */
export function activeExtensionIds(
  organizationId: string | null | undefined,
  list: readonly Extension[] = registry,
): string[] {
  if (list.length === 0) return [];
  return list.filter((ext) => extensionEnabled(ext.id, organizationId)).map((ext) => ext.id);
}

/**
 * The page /dashboard/x/<id>/<path>/… names, for this workspace and viewer,
 * with the segments after it; null when there is none, the extension is off,
 * or the viewer may not see it.
 */
export function resolveExtensionPage(
  slug: readonly string[],
  organizationId: string | null | undefined,
  viewer: ExtensionViewer,
  list: readonly Extension[] = registry,
): { extension: Extension; page: ExtensionPage; rest: string[] } | null {
  const [id, path = '', ...rest] = slug;
  if (!id) return null;
  const [extension] = activeOf(list, activeExtensionIds(organizationId, list)).filter(
    (ext) => ext.id === id,
  );
  const page = extension?.pages?.find((p) => p.path === path);
  if (!extension || !page || !extensionAccessAllowed(page, viewer)) return null;
  return { extension, page, rest };
}

/** The Chat tools of the extensions on for a workspace. */
export function extensionChatTools(
  organizationId: string | null | undefined,
  list: readonly ServerExtension[] = serverRegistry,
): ChatTool[] {
  if (list.length === 0) return [];
  return list
    .filter((ext) => extensionEnabled(ext.id, organizationId))
    .flatMap((ext) => ext.chatTools ?? []);
}

/**
 * The bundle with the listed extensions' strings under `extensions.<id>`,
 * while extensions are on for any workspace (the request config has no
 * workspace to ask about). Unchanged with none listed or the flag off.
 */
export function withExtensionMessages(
  messages: Messages,
  list: readonly Extension[] = registry,
): Messages {
  if (list.length === 0 || !extensionsOn()) return messages;
  const own: Messages = {};
  for (const ext of list) if (ext.messages) own[ext.id] = ext.messages;
  if (Object.keys(own).length === 0) return messages;
  return { ...messages, extensions: own };
}
