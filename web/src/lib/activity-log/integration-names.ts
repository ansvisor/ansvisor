/**
 * The integrations the activity log names (`integration.*`), by the provider
 * key a row keeps: products' own names, the same in every language. A CMS is
 * in cms-names.ts. `feed_url` and `log_webhook` have no name of their own:
 * the page words them (activity-log-description.tsx).
 */
export const INTEGRATION_NAMES: Readonly<Record<string, string>> = {
  'google-search-console': 'Google Search Console',
  'google-analytics': 'Google Analytics',
  'google-merchant-center': 'Google Merchant Center',
  'google-ads': 'Google Ads',
  slack: 'Slack',
  'bing-webmaster': 'Bing Webmaster Tools',
  indexnow: 'IndexNow',
  // Stores (server connectors/).
  shopify: 'Shopify',
  woocommerce: 'WooCommerce',
  magento: 'Magento',
  shopware: 'Shopware',
  commercetools: 'commercetools',
  opencart: 'OpenCart',
  prestashop: 'PrestaShop',
  squarespace: 'Squarespace',
  bigcommerce: 'BigCommerce',
  merchant_center: 'Google Merchant Center',
  hepsiburada: 'Hepsiburada',
  trendyol: 'Trendyol',
  n11: 'n11',
  // Where AI bot logs come from (server lib/bot-ingest.js CONNECTION_KINDS).
  cloudflare_worker: 'Cloudflare Worker',
  cloudflare_logpush: 'Cloudflare Logpush',
  vercel_drain: 'Vercel',
  fastly_log_stream: 'Fastly',
  netlify_log_drain: 'Netlify',
  akamai_datastream: 'Akamai DataStream',
  cloudfront_firehose: 'AWS CloudFront',
  google_cloud_pubsub: 'Google Cloud CDN',
  // The daily export (warehouse_exports).
  s3: 'Amazon S3',
  gcs: 'Google Cloud Storage',
  bigquery: 'Google BigQuery',
};
