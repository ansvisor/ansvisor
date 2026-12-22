import express, { Router } from 'express';
import supabaseAdmin from '../config/supabase.js';
import { journeyEventLimiter, trafficLimiter } from '../middleware/rate-limiter.js';
import logger from '../lib/logger.js';
import { isOrgActiveCached } from '../lib/active-subscriptions.js';
import { noteConversionTag, testEvent } from '../lib/conversion-tag-status.js';
import { findVisitOf } from '../lib/traffic-visits.js';
import { visitorKey as anonymousVisitorKey } from '../lib/visitor-key.js';
import {
  AI_SOURCES_VERSION,
  classifyAiSource,
  classifyAiSurface,
  landingMedium,
} from '../lib/ai-sources.js';
import { buildTrackingScript } from '../lib/tracking-script.js';
import { VISITOR_LIMITS, eventRow } from '../lib/traffic-events.js';
import { surveyCopy, surveyRow } from '../lib/traffic-survey.js';
import { countThankYouPages, dropThankYouPages, thankYouTest } from '../lib/thank-you-pages.js';
import { SITE_EVENT_ORIGINS, dropSiteEvents, recordSiteEvent } from '../lib/site-events.js';

const router = Router();

// Beacons are sent as text/plain so navigator.sendBeacon stays a CORS-safelisted
// request — application/json would require a preflight, which beacons can't do,
// so the browser silently blocks them. Read the body as text here; the handler
// JSON-parses it. application/json is still accepted (older cached t.js, direct
// API callers) and read the same way: these routes are mounted before the
// server's JSON parser, so a body is read here, up to 64 KB, whatever its type.
const beaconBody = express.text({ type: ['text/plain', 'application/json'], limit: '64kb' });
// The body read, then a journey event's own limit by tracking code (CE-017).
const trackBody = [beaconBody, journeyEventLimiter];

let cachedScript = null;
let cachedEtag = null;

// Built once from the AI source list (AT-004); a list change ships with a
// deploy, which restarts the server and changes the ETag.
function getScript() {
  if (!cachedScript) {
    cachedScript = buildTrackingScript();
    cachedEtag = `"${Buffer.from(cachedScript).length.toString(36)}-${Date.now().toString(36)}"`;
  }
  return { body: cachedScript, etag: cachedEtag };
}

/**
 * GET /t.js — serve the tracking script with aggressive caching
 */
router.get('/t.js', (req, res) => {
  const { body, etag } = getScript();

  if (req.headers['if-none-match'] === etag) {
    return res.status(304).end();
  }

  res.set({
    'Content-Type': 'application/javascript; charset=utf-8',
    'Cache-Control': 'public, max-age=3600, stale-while-revalidate=86400',
    ETag: etag,
    'Access-Control-Allow-Origin': '*',
    'X-Content-Type-Options': 'nosniff',
  });

  return res.send(body);
});

/**
 * CORS preflight for track endpoint (fetch fallback needs this)
 */
router.options('/track/:trackingCode', (req, res) => {
  res.set({
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
  });
  return res.status(204).end();
});

/**
 * POST /track/:trackingCode — receive beacon data from t.js
 */
router.post('/track/:trackingCode', trafficLimiter, trackBody, async (req, res) => {
  res.set('Access-Control-Allow-Origin', '*');
  try {
    const { trackingCode } = req.params;

    if (!trackingCode || trackingCode.length < 6 || trackingCode.length > 64) {
      return res.status(400).json({ ok: false });
    }

    const { data: brand, error: brandErr } = await supabaseAdmin
      .from('brands')
      .select('id, organization_id')
      .eq('tracking_code', trackingCode)
      .single();

    if (brandErr || !brand) {
      return res.status(404).json({ ok: false });
    }

    // Body arrives as a JSON string (beaconBody reads every type as text); an
    // object only if something upstream parsed it first. Normalize both.
    let body = req.body;
    if (typeof body === 'string') {
      try {
        body = JSON.parse(body);
      } catch {
        return res.status(400).json({ ok: false });
      }
    }
    if (!body || !body.u) {
      return res.status(400).json({ ok: false });
    }

    // Once the organization's plan has ended (2026-10-27), no visit or
    // journey event is stored: answered as a stored one is, so the site's
    // snippet never errors, and after the body is checked, so a bad one is
    // answered alike either way.
    if (!(await storesFor(brand.organization_id))) return res.status(204).end();

    // A journey's pageview or conversion (CE-017), from a snippet installed
    // with conversions on: stored only while the brand has them on. A test
    // (00615) is noted on the brand, never stored, and never a visit.
    if (body.k === 'pv' || body.k === 'cv') {
      await storeEvent(brand.id, body);
      return res.status(204).end();
    }
    // The snippet sends no visit for a test; one marked as a test isn't
    // counted, and a survey answer from a test isn't kept.
    if (body.test === 1) return res.status(204).end();

    // The thank-you survey (00613): after a conversion the snippet asks
    // whether to show the card (k: "sq"), and the yes brings its words in
    // the page's language; a visitor's answer comes as k: "sv".
    if (body.k === 'sq') {
      if (!(await surveyOn(brand.id))) return res.status(204).end();
      return res.status(200).json({ survey: true, copy: surveyCopy(body.l) });
    }
    if (body.k === 'sv') {
      await storeSurveyAnswer(brand.id, body);
      return res.status(204).end();
    }

    const ip =
      req.headers['cf-connecting-ip'] ||
      req.headers['x-forwarded-for']?.split(',')[0]?.trim() ||
      req.headers['x-real-ip'] ||
      req.ip;

    const country = req.headers['cf-ipcountry'] || null;

    // Only persist platform-attributable visits (#288). t.js already resolves a
    // concrete platform (AI referrer host or a known utm_source) and returns
    // early otherwise — but older cached snippets still send an empty platform
    // for utm-detected visits, which previously stored a null "Unknown" row.
    // Drop those defensively so the data has no unattributable rows. The body is
    // untrusted: only accept a string, and trim so whitespace-only values can't
    // slip past the emptiness check (a non-string can't reach .slice and crash).
    const rawPlatform = (typeof body.s === 'string' ? body.s : '').trim().slice(0, 255);
    if (!rawPlatform) {
      return res.status(204).end();
    }
    // Stored under the AI source list's key (AT-004): an older cached t.js
    // still sends the host it matched, like chat.openai.com for ChatGPT.
    const sourcePlatform = classifyAiSource(rawPlatform) ?? rawPlatform;
    const url = (body.u || '').slice(0, 2048);
    // A visit through one of the source's surfaces, like a ChatGPT Shopping
    // product card (utm_medium=feed, #1283), read here from the landing URL
    // as stored, so a cached older snippet's visits are marked too. It stays
    // the source's visit.
    const sourceSurface = classifyAiSurface(sourcePlatform, landingMedium(url));
    // The list version that counted the visit; older snippets don't send one.
    const sourceListVersion =
      Number.isInteger(body.v) && body.v >= 1 && body.v <= AI_SOURCES_VERSION ? body.v : null;

    // The landing page's HTTP status as the browser saw it, for Broken AI
    // links (AT-012). Without one (Safari, older snippets), whether the
    // page's title said "not found".
    const httpStatus =
      Number.isInteger(body.st) && body.st >= 100 && body.st <= 599 ? body.st : null;
    // The title counts without a status, or with a 2xx: a soft 404 (00200).
    const notFoundTitle =
      body.nf === 1 && (httpStatus === null || (httpStatus >= 200 && httpStatus < 300));

    const userAgent = (body.a || '').slice(0, 512) || null;
    // The IP address itself is never stored (GDPR): only a key that tells
    // one visitor's pageviews from another's today (visitor-key.js). If the
    // key can't be made, the pageview is stored as a visit of its own.
    let visitorKey = null;
    try {
      visitorKey = await anonymousVisitorKey({ brandId: brand.id, ip });
    } catch (err) {
      logger.warn({ err }, 'traffic visitor key failed; stored without one');
    }

    // The snippet's second word on a visit it just sent: a single-page app's
    // title read not found only after load (00200). It marks that pageview
    // (the same address, visitor and browser in the last minutes, with no
    // status or a 2xx) rather than counting another visit.
    if (body.k === 'nf') {
      if (httpStatus !== null && (httpStatus < 200 || httpStatus > 299)) {
        return res.status(204).end();
      }
      await markNotFoundTitle({
        brandId: brand.id,
        url,
        visitorKey,
        userAgent,
        httpStatus,
      });
      return res.status(204).end();
    }

    // A reload or a second link from the same answer continues the visit
    // rather than counting as another (AT-003). If the lookup fails the
    // pageview is still stored, as a visit of its own.
    let visitOf = null;
    try {
      visitOf = await findVisitOf({ brandId: brand.id, sourcePlatform, visitorKey, userAgent });
    } catch (err) {
      logger.warn({ err }, 'traffic visit lookup failed; stored as a new visit');
    }

    const { error: insertError } = await supabaseAdmin.from('ai_traffic_logs').insert({
      brand_id: brand.id,
      url,
      referrer: (body.r || '').slice(0, 2048) || null,
      source_platform: sourcePlatform,
      source_surface: sourceSurface,
      user_agent: userAgent,
      visitor_key: visitorKey,
      country,
      language: (body.l || '').slice(0, 16) || null,
      screen: (body.d || '').slice(0, 16) || null,
      visit_of: visitOf,
      source_list_version: sourceListVersion,
      http_status: httpStatus,
      not_found_title: notFoundTitle,
    });
    // The beacon can't be retried, so a failed write is at least visible.
    if (insertError) logger.error({ err: insertError }, 'traffic track insert failed');

    return res.status(204).end();
  } catch (error) {
    // Module logger, not req.log: trafficRoutes is mounted before
    // requestIdMiddleware in server.js (it needs its own open CORS), so
    // req.log is undefined on this public beacon path.
    logger.error({ err: error }, 'traffic track error');
    return res.status(500).json({ ok: false });
  }
});

/**
 * Whether a beacon for the organization is stored: while its plan is on,
 * as remembered a few minutes (active-subscriptions.js), not read per
 * beacon. A read that fails stores it: a beacon can't be sent again, and a
 * paying site's lost visit costs more than a lapsed one's stored visit.
 */
async function storesFor(orgId) {
  try {
    return await isOrgActiveCached(orgId);
  } catch (err) {
    logger.warn({ err }, 'traffic plan check failed; stored as usual');
    return true;
  }
}

/**
 * Stores a journey event (traffic-events.js) for a brand with conversions
 * on. Read here, not with the brand above: a server deployed before 00286
 * then fails only these, never the visits. A visitor id past its limits
 * (VISITOR_LIMITS) stores no more, so whatever a sender does, a journey's
 * reads (00287, 00288) stay bounded. Best effort: an order sent again
 * counts once (its unique ref), anything else that fails is logged.
 *
 * An event the tag sent (not the Shopify pixel's order) also notes that the
 * tag works (conversion-tag-status.js, 00615). A test from the Settings
 * card's Test link (testEvent) is never stored as a journey's event: it
 * notes only that, and its conversion; a test pageview on one of the
 * brand's thank-you pages is a test conversion of its goal (00616).
 *
 * A pageview stored on a thank-you page counts as its conversion, and a
 * call, a form or a Shopify order stored takes the visitor's thank-you page
 * conversions of its goal from just before away (thank-you-pages.js).
 *
 * The page's own analytics events and embedded forms (00619) are stored
 * only when they aren't one already counted (site-events.js), then take a
 * thank-you page's conversion of their goal away. A call, a form or a
 * Shopify order stored takes the visitor's analytics and embedded
 * conversions of its class from just before away, and one that names the
 * order an analytics event named first takes its place: the site's own
 * count wins.
 */
async function storeEvent(brandId, body) {
  // What can't be stored needs no look at the brand.
  let test = testEvent(body);
  const row = test ? null : eventRow(brandId, body);
  if (!test && !row) return;
  try {
    const { data: brand, error } = await supabaseAdmin
      .from('brands')
      .select('conversions_enabled')
      .eq('id', brandId)
      .single();
    if (error) throw new Error(error.message);
    if (!brand?.conversions_enabled) return;
    test = await thankYouTest(brandId, test, body.u);
    if (test || row.origin !== 'shopify') await noteConversionTag(brandId, test);
    if (!row) return;
    // The page's analytics or an embedded form: the database decides, the
    // visitor's day limit too.
    if (SITE_EVENT_ORIGINS.includes(row.origin)) {
      if (await recordSiteEvent(brandId, row)) await dropThankYouPages(brandId, row);
      return;
    }
    // Its pageviews in the attribution window, or its conversions in a day,
    // read up to the limit through the journey index.
    const limit = VISITOR_LIMITS[row.kind];
    const { data: earlier, error: countError } = await supabaseAdmin
      .from('ai_traffic_events')
      .select('id')
      .eq('brand_id', brandId)
      .eq('visitor_id', row.visitor_id)
      .eq('kind', row.kind)
      .gte('occurred_at', new Date(Date.now() - limit.windowMs).toISOString())
      .limit(limit.max);
    if (countError) throw new Error(countError.message);
    if ((earlier?.length ?? 0) >= limit.max) return;
    if (!(await insertEvent(brandId, row))) return;
    if (row.kind === 'page') await countThankYouPages(brandId, row, body.u);
    else {
      await dropThankYouPages(brandId, row);
      await dropSiteEvents(brandId, row);
    }
  } catch (err) {
    logger.error({ err }, 'traffic event store failed');
  }
}

/**
 * Inserts a journey's row; true when stored. An order sent again counts
 * once (its unique ref): nothing new follows, unless the page's analytics
 * told the same order in the 30 minutes before, when the site's own call
 * or Shopify order takes its place.
 */
async function insertEvent(brandId, row) {
  const insert = () => supabaseAdmin.from('ai_traffic_events').insert(row);
  let { error } = await insert();
  if (error?.code === '23505' && row.order_ref && (await dropSiteEvents(brandId, row)) > 0) {
    ({ error } = await insert());
  }
  if (!error) return true;
  if (error.code !== '23505') throw new Error(error.message);
  return false;
}

/**
 * Whether the brand asks the thank-you survey (00613): it has the survey on,
 * and conversions too, whose tag (data-c) the card needs. Read here, not
 * with the brand above, as the conversions setting is: a server deployed
 * before 00613 then fails only the survey, never the visits. A read that
 * fails shows no card.
 */
async function surveyOn(brandId) {
  try {
    const { data, error } = await supabaseAdmin
      .from('brands')
      .select('conversions_enabled, survey_enabled')
      .eq('id', brandId)
      .single();
    if (error) throw new Error(error.message);
    return data?.conversions_enabled === true && data?.survey_enabled === true;
  } catch (err) {
    logger.warn({ err }, 'traffic survey setting read failed; no card shown');
    return false;
  }
}

/**
 * Stores a thank-you survey answer (traffic-survey.js) for a brand that has
 * the survey on. A visitor id past its day's limit (VISITOR_LIMITS.survey)
 * stores no more. Best effort: the answer's beacon can't be sent again, so
 * a failure is logged.
 */
async function storeSurveyAnswer(brandId, body) {
  // What can't be stored needs no look at the brand.
  const row = surveyRow(brandId, body);
  if (!row) return;
  try {
    if (!(await surveyOn(brandId))) return;
    const limit = VISITOR_LIMITS.survey;
    const { data: earlier, error: countError } = await supabaseAdmin
      .from('ai_survey_answers')
      .select('id')
      .eq('brand_id', brandId)
      .eq('visitor_id', row.visitor_id)
      .gte('occurred_at', new Date(Date.now() - limit.windowMs).toISOString())
      .limit(limit.max);
    if (countError) throw new Error(countError.message);
    if ((earlier?.length ?? 0) >= limit.max) return;
    const { error: insertError } = await supabaseAdmin.from('ai_survey_answers').insert(row);
    if (insertError) throw new Error(insertError.message);
  } catch (err) {
    logger.error({ err }, 'traffic survey answer store failed');
  }
}

/** How long after a visit its pageview may still be marked as a soft 404. */
const NOT_FOUND_MARK_WINDOW_MS = 10 * 60 * 1000;

/**
 * Marks the latest pageview of this address, visitor and browser in the last
 * minutes as a not-found title. Best effort: a failure is logged, the
 * beacon can't be retried.
 */
async function markNotFoundTitle({ brandId, url, visitorKey, userAgent, httpStatus }) {
  try {
    const since = new Date(Date.now() - NOT_FOUND_MARK_WINDOW_MS).toISOString();
    let query = supabaseAdmin
      .from('ai_traffic_logs')
      .select('id')
      .eq('brand_id', brandId)
      .eq('url', url)
      .eq('not_found_title', false)
      .gte('created_at', since);
    query = visitorKey ? query.eq('visitor_key', visitorKey) : query.is('visitor_key', null);
    query = userAgent ? query.eq('user_agent', userAgent) : query.is('user_agent', null);
    query =
      httpStatus === null ? query.is('http_status', null) : query.eq('http_status', httpStatus);
    const { data, error } = await query
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) return;
    const { error: updateError } = await supabaseAdmin
      .from('ai_traffic_logs')
      .update({ not_found_title: true })
      .eq('id', data.id);
    if (updateError) throw new Error(updateError.message);
  } catch (err) {
    logger.error({ err }, 'traffic not-found mark failed');
  }
}

export default router;
