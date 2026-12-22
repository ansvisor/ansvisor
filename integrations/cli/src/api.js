export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

const MAX_RATE_LIMIT_RETRIES = 3;
const MAX_RETRY_WAIT_SECONDS = 60;

/**
 * GETs a Public Metrics API path. Empty params are left out. On `429` it waits
 * for `Retry-After` and tries again, a few times. Any other non-2xx answer
 * throws an `ApiError` carrying the API's own error message.
 */
export async function apiGet(
  path,
  params,
  { baseUrl, apiKey, fetch = globalThis.fetch, sleep = defaultSleep },
) {
  const url = new URL(`${baseUrl}${path}`);
  for (const [key, value] of Object.entries(params ?? {})) {
    if (value !== undefined && value !== null && value !== '') {
      url.searchParams.set(key, String(value));
    }
  }

  for (let attempt = 0; ; attempt += 1) {
    let res;
    try {
      res = await fetch(url, {
        headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' },
      });
    } catch (err) {
      const reason = err?.cause?.message || err?.message || 'network error';
      throw new ApiError(`Could not reach ${url.origin}: ${reason}`, 0);
    }

    if (res.status === 429 && attempt < MAX_RATE_LIMIT_RETRIES) {
      const wait = Number.parseInt(res.headers.get('retry-after') ?? '', 10);
      const seconds =
        Number.isFinite(wait) && wait > 0 ? Math.min(wait, MAX_RETRY_WAIT_SECONDS) : 5;
      await sleep(seconds * 1000);
      continue;
    }

    const text = await res.text();
    let body = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = null;
    }

    if (!res.ok) {
      throw new ApiError(errorMessage(res.status, body), res.status);
    }
    if (body === null) {
      throw new ApiError(
        `${url.origin} did not answer with JSON. Is the base URL your Ansvisor web app?`,
        res.status,
      );
    }
    return body;
  }
}

function errorMessage(status, body) {
  if (body && typeof body === 'object') {
    if (typeof body.message === 'string' && body.message) return body.message;
    if (typeof body.error === 'string' && body.error) return body.error;
  }
  if (status === 401) return 'The API key was refused';
  if (status === 404) return 'Not found. Is the base URL your Ansvisor web app?';
  return `Request failed with HTTP ${status}`;
}

function defaultSleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
