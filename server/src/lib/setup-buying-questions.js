/**
 * Buying questions in brand setup for an online store.
 *
 * Setting up www.lacoste.com.tr (1 Dec 2026), the topics and prompts setup
 * suggested were mostly informational (outfit ideas, care, fabric quality),
 * so few answers compared brands, and a store is chosen in the answers that
 * do. For an online store, at least a third of the topics
 * (/topics/suggest) and of the prompts (/prompts/from-topics) are now
 * buying questions: the best brands for a product, X vs Y, under a budget,
 * where to buy an original, which model to choose. Generic, without the
 * brand's own name, in the brand's language; the other rules stay.
 */

/** The kinds of buying question, the same for topics and prompts. */
const BUYING_KINDS = `- the best brands for a product ("best polo shirt brands for men")
- comparisons between two product types or two rival brands ("cotton vs linen shirts")
- a product under a budget ("men's sneakers under [budget]")
- where to buy original or authentic products ("where to buy original leather bags")
- which model or product to choose for a need ("which running shoes for flat feet")`;

/**
 * How sure setup is that the brand is an online store, from the site type
 * the web sends (00379): 'yes' when its site was detected as a store
 * ('ecommerce'), 'maybe' when no type is known yet (setup asks for topics
 * while the home page is still being read, so the research, which looks at
 * the site, decides), null for any other kind of site.
 */
export function onlineStoreSignal(siteType) {
  if (siteType === 'ecommerce') return 'yes';
  return siteType ? null : 'maybe';
}

/**
 * The research prompt's rule for an online store's topics; '' when there is
 * none. A store's topics are the product categories it sells, short like any
 * topic (the owner, 2026-12-11: "Çocuk giyim", "Pantolon"); the buying
 * questions about them are its prompts (buyingPromptsRule).
 */
export function buyingTopicsRule({ store, brandName, langName }) {
  if (store !== 'yes' && store !== 'maybe') return '';
  const lead =
    store === 'yes'
      ? `ONLINE STORE: "${brandName}" sells products online, so at least a third of the topics must be PRODUCT CATEGORIES it sells`
      : `ONLINE STORE: if your research shows "${brandName}" sells products online through its own store (product pages and a checkout), at least a third of the topics must be PRODUCT CATEGORIES it sells`;
  const otherwise = store === 'maybe' ? `\nIf it doesn't sell online, ignore this rule.` : '';
  return `
${lead}: a category or product type of 1-3 words, such as "Polo shirts", "Leather bags" or "Running shoes". Each later gets the questions a shopper asks right before buying as its prompts (the best brands, comparisons, a budget, where to buy originals, which model to choose), so the topic itself stays a short category, never a question.
Keep them generic: never the name "${brandName}". Write them in ${langName}, as shoppers there would name them.${otherwise}
`;
}

/** The structuring step's line, so the product categories the research found are kept. */
export function buyingTopicsKeepRule(store) {
  if (store === 'yes') {
    return ` This brand is an online store: at least a third of the topics must be product categories it sells, each a short category of 1-3 words (such as "Polo shirts"), never a buying question.`;
  }
  if (store === 'maybe') {
    return ` If the research says the brand sells products online, at least a third of the topics must be product categories it sells, each a short category of 1-3 words (such as "Polo shirts"), never a buying question.`;
  }
  return '';
}

/**
 * The rule for an online store's prompts, a line of /prompts/from-topics'
 * rules: 2 of every 5 a topic gets (setup's 5, or the 10 or 25 "By topic"
 * may ask for). `fifths` raises the share: "By topic" at the Choose stage
 * asks 4 of every 5 (suggestion-funnel-stage.js).
 */
export function buyingPromptsRule({ brandName, langName, perTopic = 5, fifths = 2 }) {
  const buying = Math.ceil((perTopic * fifths) / 5);
  return `- This brand is an online store: at least ${buying} of each topic's ${perTopic} prompts must be BUYING questions a shopper asks right before buying, where the answer compares brands and stores:
${BUYING_KINDS.replace(/^- /gm, '  - ')}
  Generic, never the name "${brandName}", written as shoppers who speak ${langName} would ask.`;
}

/** Store-choice suggestions a part of a refresh writes at least, for an online store. */
export const MIN_STORE_CHOICE = 3;

/**
 * The prompt suggestions' rule for an online store (a site typed
 * 'ecommerce', or one with a product catalog): a few questions where the
 * answer picks a STORE, not a product, since that is where a store or a
 * marketplace is named (the customer meeting, 15 Dec 2026: "where to buy
 * original phones", "the most reliable site for electronics"). '' for any
 * other brand.
 *
 * @param {{ store: boolean, brandName: string, count?: number }} input
 */
export function storeChoiceRule({ store, brandName, count = MIN_STORE_CHOICE }) {
  if (!store) return '';
  return `
- WHERE SHOPPERS BUY: "${brandName}" sells online, and AI answers name stores when a shopper asks where to buy. At least ${count} suggestions must be such store-choice questions about the product categories it sells: where to buy an original or warranted product ("where to buy an original iPhone with warranty"), the most reliable or cheapest online store for a category, where to buy it with installments, a campaign or fast delivery, or how online stores for it compare. Generic: never the name "${brandName}" nor another store's name.`;
}
