/**
 * Prompts that ask for what people come to the brand to get (owner, 28 Dec
 * 2026).
 *
 * The suggestions of a classifieds site were mostly about the things listed
 * on it in general ("sedan or SUV, which costs less to run?"). The people it
 * serves want the thing itself: a flat in their district, a car within their
 * budget. They tell an assistant that, and the answer that helps them points
 * to listings, stores or providers. They seldom ask which site to use: where
 * a brand is well known, they know it already, and such a question measures
 * little. So the generators write the person's own need, for every kind of
 * business; the model reads the kind from the brand's name and description.
 *
 * A line of a generator's rules. Learn questions stay as they are: someone
 * learning about a subject isn't after the thing yet.
 */

/** What people want from a business of each kind, in their own words. */
const KINDS = `  - a listings or classifieds site, a portal or a marketplace: the thing they want to find, rent or buy ("I'm looking for a two-bedroom flat for rent in Leeds", "Clean used automatic hatchbacks under £8,000"), or the one they want to sell
  - an online store or a shop: the product they want to buy, for a use, a person or a budget
  - software or an app: the job they want done ("I need to split bills with flatmates")
  - a service, an agency, a clinic, a school, a bank: the need they want met ("I want a first mortgage with a small deposit")
  - a hotel, a restaurant, a place: the stay, the meal or the trip they want`;

/**
 * The rule; '' when every prompt is a Learn one. `stages`: the funnel stages
 * the prompts are written for, null when the generator names none.
 *
 * @param {{ stages?: string[] | null }} [input]
 */
export function businessQuestionsRule({ stages = null } = {}) {
  if (stages && !stages.some((s) => s !== 'learn')) return '';
  const share = stages
    ? `${[
        stages.includes('choose') && 'at least two of every three CHOOSE prompts',
        stages.includes('compare') && 'at least one of every three COMPARE prompts',
      ]
        .filter(Boolean)
        .join(' and ')} must come from that person${
        stages.includes('learn') ? '; LEARN prompts stay questions about the subject' : ''
      }`
    : 'at least half of the prompts must come from that person';
  return `- WHAT THE PERSON IS AFTER: from the brand's name and description, work out what kind of business it is and what people come to one like it to get. Then ${share}: someone who wants the thing now and tells the assistant what they are looking for, as a request or a question, with what matters to them (a place, a budget, a size, a use). A question about the subject in general ("sedan or SUV?") is not one.
${KINDS}
  Do not ask which website, app or store to use, nor where to look: people ask for the thing, and finding the source is the assistant's job. At most one prompt in ten may ask that. When the description doesn't say what the brand does, go by the subjects given.`;
}

/** A person's pick of a stage ("balanced" is all three) as the rule reads it; null for none. */
export function ruleStages(stage) {
  if (!stage) return null;
  return stage === 'balanced' ? ['learn', 'compare', 'choose'] : [stage];
}
