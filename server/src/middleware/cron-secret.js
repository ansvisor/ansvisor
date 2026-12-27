import { webhookSecretsMatch } from '../lib/webhook-secret.js';

/**
 * Extract the token from an RFC 6750 `Authorization: Bearer <token>` header.
 * Returns null if the header is missing, does not start with `Bearer `
 * (case-insensitive), or carries an empty token.
 */
export function extractBearerToken(authorizationHeader) {
  if (typeof authorizationHeader !== 'string') return null;
  const match = /^Bearer\s+(.+)$/i.exec(authorizationHeader.trim());
  return match ? match[1].trim() || null : null;
}

/**
 * Express middleware enforcing `Authorization: Bearer <CRON_SECRET>` using a
 * constant-time comparison (`webhookSecretsMatch`).
 */
export function requireCronSecret(req, res, next) {
  const token = extractBearerToken(req.headers?.authorization);
  if (!webhookSecretsMatch(process.env.CRON_SECRET, token)) {
    return res.status(401).json({ success: false, message: 'Unauthorized' });
  }
  return next();
}
