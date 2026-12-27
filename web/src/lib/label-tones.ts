/**
 * The colours of a suggestion's labels (the owner, 2026-12-11): a label that
 * says where a suggestion comes from wears that source's colour, so a glance
 * tells the brand's own data from a model's guess. Gold is for what is the
 * person's own, their topic and their catalog, as the theme keeps it; on gold
 * the words stay the text colour. Numbers and goals stay plain, and so does
 * Ansvisor Agents. Each tone pairs with its icon colour in LABEL_ICON.
 */
export const LABEL_TONE = {
  yours: 'border-gold/35 bg-gold/12',
  searchConsole:
    'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200',
  analytics:
    'border-orange-200 bg-orange-50 text-orange-900 dark:border-orange-900/60 dark:bg-orange-950/40 dark:text-orange-200',
  dataForSeo:
    'border-violet-200 bg-violet-50 text-violet-900 dark:border-violet-900/60 dark:bg-violet-950/40 dark:text-violet-200',
  businessHub:
    'border-teal-200 bg-teal-50 text-teal-900 dark:border-teal-900/60 dark:bg-teal-950/40 dark:text-teal-200',
  gap: 'border-rose-200 bg-rose-50 text-rose-900 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200',
  dataSet:
    'border-indigo-200 bg-indigo-50 text-indigo-900 dark:border-indigo-900/60 dark:bg-indigo-950/40 dark:text-indigo-200',
  googleSearches:
    'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200',
  chatGptFollowUp:
    'border-cyan-200 bg-cyan-50 text-cyan-900 dark:border-cyan-900/60 dark:bg-cyan-950/40 dark:text-cyan-200',
} as const;

export const LABEL_ICON = {
  yours: 'text-gold-foreground',
  searchConsole: 'text-emerald-600 dark:text-emerald-400',
  analytics: 'text-orange-600 dark:text-orange-400',
  dataForSeo: 'text-violet-600 dark:text-violet-400',
  businessHub: 'text-teal-600 dark:text-teal-400',
  gap: 'text-rose-600 dark:text-rose-400',
  dataSet: 'text-indigo-600 dark:text-indigo-400',
  googleSearches: 'text-emerald-600 dark:text-emerald-400',
  chatGptFollowUp: 'text-cyan-600 dark:text-cyan-400',
} as const;

export type LabelTone = keyof typeof LABEL_TONE;

/**
 * The colour of a funnel stage's label on a prompt suggestion written for
 * it (owner, 2026-12-11): one quiet tone a stage, from the first question
 * to the purchase, apart from the source colours above.
 */
export const STAGE_TONE = {
  learn:
    'border-sky-200 bg-sky-50 text-sky-900 dark:border-sky-900/60 dark:bg-sky-950/40 dark:text-sky-200',
  compare:
    'border-indigo-200 bg-indigo-50 text-indigo-900 dark:border-indigo-900/60 dark:bg-indigo-950/40 dark:text-indigo-200',
  choose:
    'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200',
} as const;
