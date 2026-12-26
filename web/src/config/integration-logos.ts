/**
 * Each integration's logo on the Settings › Integrations cards (owner, 30 Nov
 * 2026: every card shows its own logo; whether it's connected is the badge's
 * job, never the logo's colour). Files under /public/integrations; where each
 * came from is in public/integrations/README.md.
 *
 * `invertInDark`: a logo drawn in a near-black brand colour, shown white in
 * the dark theme so it doesn't vanish on the dark card.
 */
interface IntegrationLogo {
  src: string;
  invertInDark?: true;
}

const DIR = '/integrations';

const LOGOS: Record<string, IntegrationLogo> = {
  // Connected ones (live cards), by their card key or store connector kind.
  woocommerce: { src: `${DIR}/woocommerce.svg` },
  bigcommerce: { src: `${DIR}/bigcommerce.svg`, invertInDark: true },
  squarespace: { src: `${DIR}/squarespace.svg`, invertInDark: true },
  opencart: { src: `${DIR}/opencart.png` },
  prestashop: { src: `${DIR}/prestashop.svg` },
  magento: { src: `${DIR}/magento.svg` },
  shopware: { src: `${DIR}/shopware.svg` },
  commercetools: { src: `${DIR}/commercetools.png` },
  webflow: { src: `${DIR}/webflow.svg` },
  wordpress: { src: `${DIR}/wordpress.png` },
  framer: { src: `${DIR}/framer.svg` },
  wix: { src: `${DIR}/wix.svg` },
  github: { src: `${DIR}/github.svg`, invertInDark: true },
  ghost: { src: `${DIR}/ghost.svg`, invertInDark: true },
  contentful: { src: `${DIR}/contentful.svg` },
  indexnow: { src: `${DIR}/indexnow.png` },
  slack: { src: `${DIR}/slack.svg`, invertInDark: true },
  hubspot: { src: `${DIR}/hubspot.svg` },
  chatgpt: { src: '/platforms/chatgpt.svg', invertInDark: true },
  // Built in.
  'keyword-planner': { src: `${DIR}/keyword-planner.png` },
  'looker-studio': { src: `${DIR}/looker-studio.png` },
  // More tools (config/integrations-guides.ts).
  tableau: { src: `${DIR}/tableau.svg` },
  'power-bi': { src: `${DIR}/power-bi.svg` },
  grafana: { src: `${DIR}/grafana.svg` },
  'screaming-frog': { src: `${DIR}/screaming-frog.svg` },
  cloudflare: { src: `${DIR}/cloudflare.svg` },
  okta: { src: `${DIR}/okta.svg` },
  'microsoft-entra-id': { src: `${DIR}/microsoft-entra-id.svg` },
  'google-workspace': { src: `${DIR}/google-workspace.svg` },
  datadog: { src: `${DIR}/datadog.svg` },
  elastic: { src: `${DIR}/elastic.svg` },
  lovable: { src: `${DIR}/lovable.svg` },
  bolt: { src: `${DIR}/bolt.svg` },
  replit: { src: `${DIR}/replit.svg` },
  base44: { src: `${DIR}/base44.svg` },
  splunk: { src: `${DIR}/splunk.svg`, invertInDark: true },
  v0: { src: `${DIR}/v0.svg`, invertInDark: true },
  vercel: { src: `${DIR}/vercel.svg`, invertInDark: true },
  'github-actions': { src: `${DIR}/github.svg`, invertInDark: true },
  'ai-readiness-github-action': { src: `${DIR}/github.svg`, invertInDark: true },
  akamai: { src: `${DIR}/akamai.svg` },
  'aws-cloudfront': { src: `${DIR}/aws.svg`, invertInDark: true },
  'google-cloud-cdn': { src: `${DIR}/google-cloud.svg` },
  'wordpress-plugin': { src: `${DIR}/wordpress.png` },
  shopify: { src: `${DIR}/shopify.png` },
  'google-sheets-functions': { src: `${DIR}/google-sheets.svg` },
  // Coming soon, by their request key (config/integrations-soon.ts).
  amazon: { src: `${DIR}/amazon.svg` },
  ebay: { src: `${DIR}/ebay.svg` },
  walmart: { src: `${DIR}/walmart.svg` },
  etsy: { src: `${DIR}/etsy.svg` },
  trendyol: { src: `${DIR}/trendyol.png` },
  hepsiburada: { src: `${DIR}/hepsiburada.png` },
  n11: { src: `${DIR}/n11.png` },
  strapi: { src: `${DIR}/strapi.svg` },
  sanity: { src: `${DIR}/sanity.svg` },
  drupal: { src: `${DIR}/drupal.svg` },
  payload: { src: `${DIR}/payload.svg`, invertInDark: true },
  directus: { src: `${DIR}/directus.svg`, invertInDark: true },
  'bing-webmaster-tools': { src: `${DIR}/bing.png` },
  posthog: { src: `${DIR}/posthog.svg`, invertInDark: true },
  'google-sheets': { src: `${DIR}/google-sheets.svg` },
  'google-docs': { src: `${DIR}/google-docs.png` },
  notion: { src: `${DIR}/notion.svg`, invertInDark: true },
  zapier: { src: `${DIR}/zapier.svg` },
};

/** The `IntegrationMark` props for an integration's logo; none without one (its icon shows). */
export function integrationLogo(key: string): { logo?: string; invertInDark?: boolean } {
  const found = LOGOS[key];
  return found ? { logo: found.src, invertInDark: found.invertInDark === true } : {};
}

/** Every key with a logo, for the test that each file exists. */
export const INTEGRATION_LOGO_FILES: readonly string[] = [
  ...new Set(Object.values(LOGOS).map((l) => l.src)),
];
