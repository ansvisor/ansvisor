/**
 * Who took an action on, and when (00644). An action a person sends from
 * another page (Audit, Content, Prompts, AI Traffic & Revenue, Chat, …) is
 * taken on the moment it is made: it goes straight to To do on the Board and
 * never waits in Suggested. Actions the nightly pass makes carry neither field
 * until someone accepts them.
 */

/**
 * The columns to set on a new action sent by `userId`; none without one.
 *
 * @param {string | null | undefined} userId
 * @param {Date} [now]
 * @returns {{ accepted_at?: string, accepted_by?: string }}
 */
export function acceptedOnCreate(userId, now = new Date()) {
  if (!userId) return {};
  return { accepted_at: now.toISOString(), accepted_by: userId };
}
