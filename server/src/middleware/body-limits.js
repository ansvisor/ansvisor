import bodyParser from 'body-parser';
import logger from '../lib/logger.js';
import { webhookSecretsMatch } from '../lib/webhook-secret.js';

/**
 * How large a JSON or form body the API reads (#4041).
 *
 * Every route takes DEFAULT_BODY_LIMIT. A route that legitimately gets more
 * is named in LARGE_BODY_ROUTES with a limit of its own, set from what its
 * own schema allows: a character is up to 3 bytes in UTF-8, and quotes and
 * line breaks are escaped in JSON.
 *
 * The default parser runs before anyone is known, so it leaves those routes'
 * JSON unread. Their own parser reads it once the caller is known: after the
 * session check for the signed-in API, with CRON_SECRET for the internal
 * routes. A stranger never makes the server hold a large body.
 *
 * The routes that read their body raw (the answer providers' callbacks,
 * Slack, Shopify, bot logs, catalog files, /track) have their own limits,
 * where they are mounted.
 */
export const DEFAULT_BODY_LIMIT = '2mb';

const ID = '[^/]+';
const large = (path, limit, why) => ({
  path,
  limit,
  why,
  // As Express matches a path: any case, with or without a last slash.
  regex: new RegExp(`^${path.replace(/:\w+/g, ID)}/?$`, 'i'),
  parse: bodyParser.json({ limit }),
});

export const LARGE_BODY_ROUTES = [
  // Send to CMS, straight from the browser.
  large('/api/content-drafts/send', '50mb', 'up to 25 pages of 1,000,000 characters'),
  large('/api/content-drafts/publish-cms', '5mb', 'one page of up to 1,000,000 characters'),
  // The editor's document, with the images it holds inline.
  large('/api/content-drafts/:draftId/audit-estimate', '5mb', 'a page of 1,000,000 characters'),
  // The Content Agent: the page's locked passages, up to 500 of 5,000 characters.
  large('/api/content-drafts/:draftId/suggestions', '8mb', '500 locked passages'),
  large('/api/content-drafts/:draftId/handoff', '8mb', '500 locked passages'),
  large('/api/content-drafts/:draftId/write', '8mb', '500 locked passages'),
  large('/api/content-drafts/:draftId/rewrite', '8mb', '500 locked passages'),
  // Reports to Google Sheets: AI answers in full, so no smaller size is safe.
  large('/api/integrations/google-sheets/brands/:brandId/export', '50mb', '10,000 report rows'),
  // A brief or a draft, as blocks of formatted text.
  large('/api/integrations/google-docs/brands/:brandId/doc', '10mb', 'a page as 5,000 blocks'),
  large('/api/integrations/notion/brands/:brandId/page', '10mb', 'a page as 5,000 blocks'),
  // A report's whole snapshot, whose size no schema caps.
  large('/api/reports/summary', '10mb', 'a report’s snapshot'),
  // Keyword lists.
  large('/api/keyword-imports/:id/chunks/:seq', '4mb', '5,000 keywords of 200 characters'),
  large('/api/internal/prompt-data-sets', '4mb', '5,000 keywords of 200 characters'),
  // Page addresses pasted as a list: one too long is refused on its own, not with the list.
  large('/api/content-faqs/pages/list', '8mb', '200 lines of up to 10,000 characters'),
  // Chat, for a workspace's agents and scheduled jobs.
  large('/api/internal/chat/go-live/send', '5mb', 'one page of up to 1,000,000 characters'),
  large('/api/internal/chat/schedules/email', '8mb', 'a PDF of up to 5 MB, in base64'),
];

const INTERNAL = '/api/internal/';

/** The request's own large route, or undefined: wherever this is mounted. */
const largeRoute = (req) => {
  const path = `${req.baseUrl}${req.path}`;
  return LARGE_BODY_ROUTES.find((route) => route.regex.test(path));
};

const defaultJson = bodyParser.json({ limit: DEFAULT_BODY_LIMIT });

/** JSON up to DEFAULT_BODY_LIMIT; a large route's is left for its own parser. */
export function readJsonBody(req, res, next) {
  return largeRoute(req) ? next() : defaultJson(req, res, next);
}

/** Forms up to DEFAULT_BODY_LIMIT, on every route: no large one takes a form. */
export const readFormBody = bodyParser.urlencoded({ limit: DEFAULT_BODY_LIMIT, extended: true });

/**
 * The internal large routes' bodies, only for a caller with CRON_SECRET.
 * Anyone else's stays unread: the route itself answers them 401.
 */
export function readLargeInternalBody(req, res, next) {
  const route = largeRoute(req);
  if (!route?.path.startsWith(INTERNAL)) return next();
  const auth = req.headers.authorization;
  const secret = typeof auth === 'string' && auth.startsWith('Bearer ') ? auth.slice(7) : '';
  if (!webhookSecretsMatch(process.env.CRON_SECRET, secret)) return next();
  return route.parse(req, res, next);
}

/** The signed-in API's large routes' bodies: mounted once the person is known. */
export function readLargeApiBody(req, res, next) {
  const route = largeRoute(req);
  if (!route || route.path.startsWith(INTERNAL)) return next();
  return route.parse(req, res, next);
}

/** "2 MB", "256 KB": a limit as people read it. */
function sizeText(bytes) {
  const mb = bytes / (1024 * 1024);
  if (mb >= 1) return `${Math.round(mb * 10) / 10} MB`;
  return `${Math.round(bytes / 1024)} KB`;
}

/**
 * A body over its limit: 413 `too_large`, the code the web says in the
 * person's language (web/src/lib/server-error.ts), with the limit in words
 * for anyone reading the answer itself. Mounted before the global error handler.
 */
export function refuseLargeBody(err, req, res, next) {
  if (err?.type !== 'entity.too.large' || res.headersSent) return next(err);
  // Not req.log: the parsers run before a request has one.
  logger.warn(
    { method: req.method, path: req.path, limit: err.limit, length: err.length },
    'request body over its limit',
  );
  const message = Number.isFinite(err.limit)
    ? `The request is larger than ${sizeText(err.limit)}.`
    : 'The request is too large.';
  return res.status(413).json({ success: false, code: 'too_large', error: message, message });
}
