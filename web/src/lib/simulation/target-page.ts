import type { FunnelStage } from '@/lib/funnel-stages';
import type { PromptOriginId } from '@/lib/prompt-origin';
import { promptBasis, type PromptBasis } from './basis';

/** A simulation that starts from a page (server lib/simulation/target-page.js, page-prompts.js). */

/** One way to name the page: its address, its path from the site's list, or a catalog item. */
export type PagePick =
  | { url: string }
  | { path: string }
  | { categoryId: string }
  | { productId: string };

export interface TargetPage {
  url: string;
  /** Becomes the topic its prompts are tracked under. */
  title: string;
  kind: 'product' | 'category' | 'page';
  /** What it says it is about; empty when it couldn't be read. */
  about: string;
  read: boolean;
}

export interface PagePrompt {
  text: string;
  stage: FunnelStage;
  source: Extract<PromptOriginId, 'gsc' | 'keyword_import' | 'url'>;
  /** The search it was written from; null for a guess. */
  detail: string | null;
}

export const PAGE_COUNTS = [10, 25, 100] as const;
export type PageCount = (typeof PAGE_COUNTS)[number];

/** A category answers more questions than one product or service does. */
export const countFor = (kind: TargetPage['kind']): PageCount => (kind === 'category' ? 25 : 10);

/** Its Demand is measured once it is tracked. */
export const basisFor = ({ source }: PagePrompt): PromptBasis => promptBasis(source, undefined);

/** How many of these find a tracking spot, and how many wait for one; `free` null without a limit. */
export function spotsFor(count: number, free: number | null) {
  const fits = free === null ? count : Math.min(count, free);
  return { fits, waiting: count - fits };
}
