/**
 * The reasons (`actions.dismiss_reason`) only the nightly pass writes: it
 * closed the action, nobody turned it down. What reads how people handle
 * actions (past rounds, detector calibration, the scorecard's SQL) leaves
 * them out.
 */

/** Every signal behind it resolved and nobody had started (close-resolved.js, 00754). */
export const SIGNALS_RESOLVED = 'signals_resolved';

/** With `replaced`: a new action of its kind took a stale one's place (generate.js, 00563). */
export const CLOSED_BY_PASS = Object.freeze(['replaced', SIGNALS_RESOLVED]);
