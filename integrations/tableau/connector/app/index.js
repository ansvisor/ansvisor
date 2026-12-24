// The connection dialog Tableau shows: address, API key, brand and dates.
// The key goes to `connector.secrets` (Tableau's credential store); the rest
// goes to `connector.handlerInputs`, which Tableau may save in the workbook.
import Connector from '@tableau/taco-toolkit';
import { checkApiKey, handlerInputs, normalizeBaseUrl, withRetry } from '../lib/ansvisor.mjs';

const $ = (id) => document.getElementById(id);
let connectorReady = false;
let pageLoaded = false;

const connector = new Connector(
  () => {
    connectorReady = true;
    enableWhenReady();
  },
  (_connector, error) =>
    showStatus(`Tableau could not start the connector: ${error.message}`, true),
);

function showStatus(message, isError = false) {
  const status = $('status');
  status.textContent = message;
  status.classList.toggle('error', isError);
}

function enableWhenReady() {
  if (!connectorReady || !pageLoaded) return;
  $('loadBrands').disabled = false;
  $('apiKey').focus();
}

/** GET through Tableau's proxy (the API sends no CORS headers), retrying a 429. */
async function apiGet(baseUrl, path, key) {
  return withRetry(
    async () => {
      const response = await connector.get(`${baseUrl}${path}`, {
        headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' },
        bypassCorsPolicy: true,
      });
      if (!response.ok) {
        const error = new Error(response.body?.error ?? `HTTP ${response.status}`);
        error.status = response.status;
        error.retryAfter = response.headers?.['retry-after'];
        throw error;
      }
      return response.body;
    },
    {
      sleep: (seconds) => {
        showStatus(`Too many requests: trying again in ${seconds} s…`);
        return new Promise((resolve) => setTimeout(resolve, seconds * 1000));
      },
      retryAfter: (error) => error.retryAfter,
    },
  );
}

async function loadBrands() {
  const select = $('brand');
  try {
    const baseUrl = normalizeBaseUrl($('baseUrl').value);
    const key = checkApiKey($('apiKey').value);
    $('loadBrands').disabled = true;
    showStatus('Loading brands…');
    const { brands = [] } = await apiGet(baseUrl, '/api/v1/brands', key);
    select.replaceChildren(
      ...brands.map((brand) => {
        const option = document.createElement('option');
        option.value = brand.id;
        option.textContent = brand.is_demo ? `${brand.name} (demo)` : brand.name;
        option.dataset.name = brand.name;
        return option;
      }),
    );
    select.disabled = brands.length === 0;
    $('submit').disabled = brands.length === 0;
    showStatus(brands.length ? '' : 'This key can read no brands.', brands.length === 0);
  } catch (error) {
    showStatus(error.message, true);
  } finally {
    $('loadBrands').disabled = false;
  }
}

function submit(event) {
  event.preventDefault();
  try {
    const select = $('brand');
    const fixed = document.querySelector('input[name="range"]:checked')?.value === 'fixed';
    const inputs = handlerInputs({
      baseUrl: $('baseUrl').value,
      brandId: select.value,
      brandName: select.selectedOptions[0]?.dataset.name ?? '',
      ...(fixed
        ? { dateFrom: $('dateFrom').value, dateTo: $('dateTo').value }
        : { days: Number($('days').value) }),
    });
    connector.secrets = { api_key: checkApiKey($('apiKey').value) };
    connector.handlerInputs = inputs;
    $('submit').disabled = true;
    showStatus('Loading data into Tableau…');
    connector.submit();
  } catch (error) {
    showStatus(error.message, true);
  }
}

window.addEventListener('load', () => {
  pageLoaded = true;
  $('loadBrands').addEventListener('click', loadBrands);
  $('form').addEventListener('submit', submit);
  enableWhenReady();
});
