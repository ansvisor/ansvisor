/**
 * The board report (growth plan item 17): one page for a board, so its lists
 * are cut when the report is made, and the saved report, its page and its PDF
 * all show the same short version. Only the lists shrink; every total stays.
 */

/** How many rows each list keeps on the board report. */
export const BOARD_LIMITS = {
  /** Share of voice: the platforms with the largest share. */
  sovPlatforms: 5,
  /** AI traffic: the platforms that sent the most visits. */
  trafficPlatforms: 3,
  /** AI traffic: no top pages, which a board doesn't read. */
  trafficPages: 0,
} as const;

interface BoardLists {
  shareOfVoice?: { byPlatform: { sov: number }[] };
  aiTraffic?: { platformBreakdown: unknown[]; topPages: unknown[] };
}

/** The snapshot with its lists cut to what one page holds. */
export function onePage<T extends BoardLists>(snapshot: T): T {
  const out = { ...snapshot };
  if (out.shareOfVoice) {
    out.shareOfVoice = {
      ...out.shareOfVoice,
      byPlatform: [...out.shareOfVoice.byPlatform]
        .sort((a, b) => b.sov - a.sov)
        .slice(0, BOARD_LIMITS.sovPlatforms),
    };
  }
  if (out.aiTraffic) {
    out.aiTraffic = {
      ...out.aiTraffic,
      // Already most visits first.
      platformBreakdown: out.aiTraffic.platformBreakdown.slice(0, BOARD_LIMITS.trafficPlatforms),
      topPages: out.aiTraffic.topPages.slice(0, BOARD_LIMITS.trafficPages),
    };
  }
  return out;
}
