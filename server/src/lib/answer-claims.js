/**
 * The answers being asked right now, in this process (one answer a day,
 * answered-today.js). Two runs of a brand that start close together (setup's
 * first run and the new prompts' run, say) both read today's answers before
 * either has asked anything, so each asked the same prompts: on 2026-12-11 a
 * brand being set up got 12 answers twice, and Visibility counted both.
 *
 * A run claims the prompt × engine × location pairs it is about to ask,
 * synchronously after reading today's answers, and leaves out the pairs
 * another run of the brand holds. Its claim is released when the run ends:
 * by then its answers are stored, or its tasks wait in cloro_pending_tasks,
 * which answeredTodayKeys reads too.
 */

/** brandId → (answer key → the claim holding it). */
const held = new Map();
let lastClaim = 0;

/**
 * Claim `keys` (answerKey) for a run of the brand. `taken` are the keys
 * another live claim holds, which the run leaves out; the rest are held for
 * this run until `release()`, which is safe to call more than once.
 *
 * @param {string} brandId
 * @param {Iterable<string>} keys
 * @returns {{ taken: Set<string>, release: () => void }}
 */
export function claimAnswers(brandId, keys) {
  const claim = ++lastClaim;
  const brandHeld = held.get(brandId) ?? new Map();
  held.set(brandId, brandHeld);
  const taken = new Set();
  for (const key of keys) {
    if (brandHeld.has(key)) taken.add(key);
    else brandHeld.set(key, claim);
  }
  let released = false;
  return {
    taken,
    release() {
      if (released) return;
      released = true;
      for (const [key, owner] of brandHeld) {
        if (owner === claim) brandHeld.delete(key);
      }
      if (brandHeld.size === 0 && held.get(brandId) === brandHeld) held.delete(brandId);
    },
  };
}

/** How many answers the brand's live claims hold (tests and logs). */
export function heldAnswerCount(brandId) {
  return held.get(brandId)?.size ?? 0;
}
