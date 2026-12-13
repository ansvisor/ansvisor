/**
 * Conversions the snippet reads from the page itself (00619), for a visitor
 * it follows on a brand with conversions on: the site's own Google
 * Analytics or Tag Manager events ('analytics': a GA4 purchase, an order
 * with its value and currency, only with its transaction id; a
 * generate_lead, a form) and forms embedded from another site ('embed': a
 * Typeform, a Calendly booking, a HubSpot form). Never an order's items,
 * what a form said or anything about the customer.
 *
 * They tell what the site may count itself, so one customer is counted
 * once: record_site_event_conversion stores one only when it is new (an
 * order once by its id; otherwise once a class, orders or forms, in 30
 * minutes) and the site's own call, form or Shopify order of its class
 * hasn't come in the 30 minutes before; one of those that comes after
 * takes them away (dropSiteEvents). A thank-you page gives way to them, as
 * to a call (thank-you-pages.js).
 *
 * Always for the brand resolved from the tracking code, never an id from
 * the body. Best effort: a write that fails (a server deployed before 00619
 * is applied) is logged, and nothing else changes.
 */

import supabaseAdmin from '../config/supabase.js';
import logger from './logger.js';

/** Where the page told a conversion itself: its analytics events, or an embedded form. */
export const SITE_EVENT_ORIGINS = ['analytics', 'embed'];

/** The site's own counts, which win over the page's analytics and embedded forms. */
export const OWN_ORIGINS = ['call', 'form', 'shopify'];

/**
 * Stores an analytics or embedded conversion (a row of traffic-events.js's
 * eventRow) when record_site_event_conversion finds it isn't one already
 * counted. True when stored.
 */
export async function recordSiteEvent(brandId, row) {
  if (row?.kind !== 'conversion' || !SITE_EVENT_ORIGINS.includes(row.origin)) return false;
  try {
    const { data, error } = await supabaseAdmin.rpc('record_site_event_conversion', {
      p_brand_id: brandId,
      p_visitor_id: row.visitor_id,
      p_origin: row.origin,
      p_goal: row.goal,
      p_label: row.label,
      p_url: row.url,
      p_value: row.value,
      p_currency: row.currency,
      p_order_ref: row.order_ref,
      p_first_source: row.first_source,
      p_first_url: row.first_url,
      p_first_at: row.first_at,
    });
    if (error) throw new Error(error.message);
    return data === true;
  } catch (err) {
    logger.error({ err }, 'site event conversion store failed');
    return false;
  }
}

/**
 * A stored call, form or Shopify order: the visitor's analytics and
 * embedded conversions of its class from the 30 minutes before go
 * (drop_site_event_conversions), so the site's own count wins. How many
 * went.
 */
export async function dropSiteEvents(brandId, row) {
  if (row?.kind !== 'conversion' || !OWN_ORIGINS.includes(row.origin)) return 0;
  try {
    const { data, error } = await supabaseAdmin.rpc('drop_site_event_conversions', {
      p_brand_id: brandId,
      p_visitor_id: row.visitor_id,
      p_goal: row.goal,
    });
    if (error) throw new Error(error.message);
    return typeof data === 'number' ? data : 0;
  } catch (err) {
    logger.warn({ err }, 'site event conversions not dropped for a site conversion');
    return 0;
  }
}
