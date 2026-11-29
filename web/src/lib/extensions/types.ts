import type { ComponentType } from 'react';
import type { TeamRole } from '@/components/providers/role-provider';
import type { PlanId } from '@/config/plans';
import type { ChatTool } from '@/lib/chat/registry/define-tool';
import type { Messages } from '@/i18n/messages';

/**
 * The extension contract: what a module listed in `@/extensions` may add to
 * the app. Every field is optional; an extension adds only what it declares.
 * The public build lists none (src/extensions/index.ts), so nothing here
 * renders or runs there.
 *
 * An extension is active for a workspace only when it is listed and the
 * server's flags allow it (lib/extensions/flag.ts). Its strings are its
 * server part's `messages` (ServerExtension), handed only to a workspace it
 * is on for; every label key below is read from there.
 */

/** Who may see a part of an extension. Self-hosted passes every plan requirement. */
export interface ExtensionAccess {
  /** The lowest plan that sees it (starter, growth, enterprise). */
  minPlan?: PlanId;
  /** Only these roles see it; unset, every role. */
  roles?: readonly TeamRole[];
}

/** A menu section an extension item joins: one of the menu's titled groups. */
export type ExtensionMenuSection = 'analytics' | 'execution';

/** An item on the main menu, linking to one of the extension's pages. */
export interface ExtensionMenuItem extends ExtensionAccess {
  /** Its label, a key of the extension's messages. */
  labelKey: string;
  icon: ComponentType<{ className?: string }>;
  /** The page it opens: a path under the reserved route, e.g. `overview` for /dashboard/x/<id>/overview. */
  path: string;
  section: ExtensionMenuSection;
}

/** What a page on the reserved route is handed. */
export interface ExtensionPageProps {
  /** The address segments after `/dashboard/x/<id>/<path>`. */
  rest: string[];
}

/** A page of the extension, at /dashboard/x/<id>/<path>/…. */
export interface ExtensionPage extends ExtensionAccess {
  /** Its first path segment under the extension's id. */
  path: string;
  component: ComponentType<ExtensionPageProps>;
}

/**
 * The places in the app an extension can add to, with what each place
 * hands the added component. Each place renders the components in
 * the sequence listed, after its own.
 */
export interface ExtensionSlotProps {
  /** Tracked Prompts: items in a prompt row's "…" menu (DropdownMenuItem elements). */
  'prompts.tracked.rowMenu': { brandId: string; promptId: string };
  /** Content › Opportunities: items in an opportunity's "…" menu (DropdownMenuItem elements). */
  'content.opportunities.itemActions': { opportunityId: string };
  /** A prompt's positions panel: a tab's content (its label is the entry's labelKey). */
  'prompts.positions.tabs': { promptId: string; from: string; to: string };
}

export type ExtensionSlotName = keyof ExtensionSlotProps;

/** One addition to a place. */
export interface ExtensionSlotEntry<P> extends ExtensionAccess {
  /** Unique within the extension; a tab's value. */
  id: string;
  /** A tab's label, a key of the extension's messages; unused by menu places. */
  labelKey?: string;
  component: ComponentType<P>;
}

/** A link tab after Visibility's own tabs, opening one of the extension's pages. */
export interface ExtensionLinkTab extends ExtensionAccess {
  id: string;
  labelKey: string;
  /** A path under /dashboard/x/<id>/. */
  path: string;
}

export interface Extension {
  /** Lower-case letters, digits and dashes: the flag allowlist and the address use it. */
  id: string;
  menu?: readonly ExtensionMenuItem[];
  slots?: { [K in ExtensionSlotName]?: readonly ExtensionSlotEntry<ExtensionSlotProps[K]>[] };
  /** Link tabs on Visibility's tab bar. */
  visibilityTabs?: readonly ExtensionLinkTab[];
}

/**
 * An extension's server-only parts, listed in `@/extensions/server` under
 * the same id. Kept apart from `Extension`, which the browser's code
 * imports, so a server module never reaches a client bundle.
 */
export interface ServerExtension {
  id: string;
  /** Chat tools, as rows of Chat's own registry (lib/chat/registry/define-tool.ts). */
  chatTools?: readonly ChatTool[];
  /**
   * Its strings, by key (useExtensionText). Never in the app's message
   * bundle: the layout hands them only to a workspace the extension is on for.
   */
  messages?: Messages;
  /**
   * Pages on the reserved route. Server side, so a page's code is sent only
   * where it renders: to a workspace the extension is on for.
   */
  pages?: readonly ExtensionPage[];
}
