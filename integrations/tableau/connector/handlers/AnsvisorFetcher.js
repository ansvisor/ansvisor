// Fetches one Public Metrics API endpoint per handler input (see
// lib/ansvisor.mjs SOURCES). The key comes from `secrets`, which Tableau
// keeps in its credential store and never writes into the workbook.
import { Fetcher, FetchUtils } from '@tableau/taco-toolkit/handlers';
import { blockingSleep, checkApiKey, requestUrl, withRetry } from '../lib/ansvisor.mjs';

export default class AnsvisorFetcher extends Fetcher {
  async *fetch({ handlerInput, secrets }) {
    const key = checkApiKey(secrets?.api_key);
    const url = requestUrl(handlerInput.data);
    // fetchJson throws on any status but 2xx, without the response headers,
    // so a 429 waits the API's full minute (FALLBACK_RETRY_SECONDS).
    yield await withRetry(
      () =>
        FetchUtils.fetchJson(url, {
          headers: { Authorization: `Bearer ${key}` },
        }),
      { sleep: blockingSleep },
    );
  }
}
