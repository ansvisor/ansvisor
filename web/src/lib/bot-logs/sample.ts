/** The log "Try an example" reads: a made-up coffee shop's week, in the combined log format. */
export const SAMPLE_NAME = 'example-access.log';

/** Page, visitor, status and how many times. */
const VISITS: [string, string, number, number][] = [
  ['/shop/cold-brew-kit', 'ChatGPT-User', 403, 18],
  ['/shop/cold-brew-kit', 'Claude-User', 403, 4],
  ['/shop/ceramic-dripper', 'ChatGPT-User', 403, 9],
  ['/shop/house-blend', 'PerplexityBot', 403, 6],
  ['/guides/french-press', 'ChatGPT-User', 404, 7],
  ['/blog/cold-brew-ratio', 'OAI-SearchBot', 404, 5],
  ['/shop/travel-mug-2025', 'GPTBot', 404, 3],
  ['/store-locator', 'Perplexity-User', 503, 2],
  ['/', 'ChatGPT-User', 200, 64],
  ['/', 'OAI-SearchBot', 200, 41],
  ['/', 'GPTBot', 200, 38],
  ['/', 'ClaudeBot', 200, 29],
  ['/', 'PerplexityBot', 200, 17],
  ['/guides/pour-over', 'ChatGPT-User', 200, 52],
  ['/guides/pour-over', 'Claude-User', 200, 11],
  ['/guides/pour-over', 'OAI-SearchBot', 200, 33],
  ['/guides/pour-over', 'GPTBot', 200, 24],
  ['/guides/pour-over', 'Claude-SearchBot', 200, 12],
  ['/shop', 'OAI-SearchBot', 200, 36],
  ['/shop', 'GPTBot', 200, 27],
  ['/shop', 'ClaudeBot', 200, 22],
  ['/shop', 'Perplexity-User', 200, 8],
  ['/guides/grind-size', 'ChatGPT-User', 200, 31],
  ['/guides/grind-size', 'PerplexityBot', 200, 14],
  ['/guides/grind-size', 'ClaudeBot', 200, 16],
  ['/shop/espresso-roast', 'ChatGPT-User', 200, 23],
  ['/shop/espresso-roast', 'OAI-SearchBot', 304, 19],
  ['/about', 'GPTBot', 200, 13],
  ['/about', 'ClaudeBot', 301, 9],
  ['/', 'Safari/605.1.15', 200, 900],
  ['/shop', 'Chrome/143.0.0.0', 200, 700],
];
const START = Date.UTC(2026, 11, 18);
const WEEK_S = 7 * 24 * 60 * 60;

export function sampleLog(): string {
  const lines = VISITS.flatMap(([page, agent, status, times], row) =>
    Array.from({ length: times }, (_, i) => {
      // Spread over the week, each row a little later than the one before.
      const at = START + Math.floor(((i + 0.5) / times) * (WEEK_S - 100) + row) * 1000;
      return { at, page, agent, status };
    }),
  ).sort((a, b) => a.at - b.at);
  return lines
    .map(({ at, page, agent, status }) => {
      const iso = new Date(at).toISOString();
      const when = `${iso.slice(8, 10)}/Dec/2026:${iso.slice(11, 19)} +0000`;
      return `192.0.2.1 - - [${when}] "GET ${page} HTTP/1.1" ${status} 5120 "-" "Mozilla/5.0 (compatible; ${agent})"`;
    })
    .join('\n');
}
