/**
 * Normalized origin (scheme + host + port) of an absolute URL, or '' when
 * `value` is not one or has an opaque (`"null"`) origin. `new URL()` throws
 * on anything that is not an absolute URL (`foo`, `example.com`), and parses a
 * scheme-less `localhost:3000` as scheme "localhost:" with an opaque origin.
 */
function originOf(value) {
  try {
    const origin = new URL(value).origin;
    return origin === 'null' ? '' : origin;
  } catch {
    return '';
  }
}

/**
 * True when the origin (scheme, host and port) of `headerValue` (a Referer or
 * Origin header) matches one of `allowedOrigins`. Both sides are untrusted
 * input, so neither may throw: a header that can't be parsed is not allowed,
 * and an allow-list entry that can't be parsed is skipped so it can't break
 * the valid ones.
 */
export function isAllowedOrigin(headerValue, allowedOrigins) {
  const origin = originOf(headerValue);
  if (!origin) return false;

  return allowedOrigins.some((entry) => originOf(entry) === origin);
}
