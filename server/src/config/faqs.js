/** Content › FAQs (#3867): what a workspace may have going on at once. */

/**
 * Pages of a workspace whose suggested questions wait for a person, at most.
 * More are suggested once some are approved or discarded.
 */
export const MAX_OPEN_FAQ_PAGES = 50;

/** Days a discarded page's questions are given back instead of suggesting new ones. */
export const FAQ_REOPEN_DAYS = 30;

/**
 * Pages whose FAQ is written for one of the month's content allowance
 * (plan.limits.maxOpportunitiesPerMonth): pages 1 to 3 use one, 4 to 6 two.
 */
export const FAQ_PAGES_PER_CONTENT = 3;
