import { appOrigin, escapeHtml, settingsUrl } from './email-shell.js';

/**
 * The pieces of the Monday summary (weekly-summary.js), as the approved
 * mockup draws them: a stone ground, the wordmark, one white card with a gold
 * week pill, a title and a lead, a block per brand with small number tiles,
 * one black button, and why it came with the settings link. Tables and inline
 * styles only, and no images: Gmail shows no SVG, and nothing waits on "show
 * images". Text passed as `text` is escaped here; `html` is already HTML.
 */

const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const STONE = '#F4F1EA';
export const INK = '#1C1A17';
const BODY = '#464442';
const MUTED = '#6E685E';
const LINE = '#EBE6DE';
const GOLD = '#B8862F';
const GOLD_SOFT = '#FBF3E2';
const GREEN = '#067647';
const RED = '#B42318';

/** A tile's change colour by its tone. */
const TONE_COLOURS = { up: GREEN, down: RED, same: MUTED };

/**
 * Small capitals, written out rather than left to CSS: text-transform follows
 * the page's language, and a Turkish mail client would dot the I's.
 */
const caps = (text) => String(text).toUpperCase();

/**
 * One tile: a big number, its label, and a line under it (a change in green or
 * red, a plain note, or a link).
 * @param {{ label: string, value: string, note?: string, tone?: 'up'|'down'|'same', link?: { label: string, url: string } | null }} tile
 * @param {number} width the tile's share of the row, in %
 */
function tile({ label, value, note = '', tone = 'same', link = null }, width) {
  const noteHtml = link
    ? `<div style="font-size:12px;margin-top:2px;"><a href="${escapeHtml(link.url)}" style="color:${INK};font-weight:600;">${escapeHtml(link.label)}</a></div>`
    : note
      ? `<div style="font-size:12px;color:${MUTED};margin-top:2px;"><span style="color:${TONE_COLOURS[tone] ?? MUTED};">${escapeHtml(note)}</span></div>`
      : '';
  return `<td align="center" width="${width}%" valign="top" style="padding:10px 4px;border:1px solid ${LINE};border-radius:10px;"><div style="font-size:20px;font-weight:700;color:${INK};">${escapeHtml(value)}</div><div style="font-size:12px;color:${MUTED};margin-top:2px;">${escapeHtml(label)}</div>${noteHtml}</td>`;
}

/**
 * A row of tiles, each an equal share of it; empty with none.
 * @param {Array<{ label: string, value: string, note?: string, tone?: 'up'|'down'|'same', link?: { label: string, url: string } }>} tiles
 */
export function tilesRow(tiles) {
  return tiles.length
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="6" style="border-collapse:separate;margin:0 -6px;"><tr>${tiles
        .map((t) => tile(t, Math.floor(100 / tiles.length)))
        .join('')}</tr></table>`
    : '';
}

/**
 * A titled part (the monthly summary's "What moved it", "Rivals", "Next
 * goal"): a small heading, then lines, plain or with a link after them.
 * @param {string} heading
 * @param {Array<string | { text: string, link: { label: string, url: string } }>} lines
 */
export function sectionHtml(heading, lines) {
  if (!lines.length) return '';
  const linesHtml = lines
    .map((line) =>
      typeof line === 'string'
        ? `<p style="margin:0 0 6px;font-size:14px;line-height:1.55;color:${BODY};">${escapeHtml(line)}</p>`
        : `<p style="margin:0 0 6px;font-size:14px;line-height:1.55;color:${BODY};">${escapeHtml(line.text)} · <a href="${escapeHtml(line.link.url)}" style="color:${INK};font-weight:600;">${escapeHtml(line.link.label)}</a></p>`,
    )
    .join('');
  return `<div style="font-size:12px;font-weight:700;letter-spacing:.04em;color:${MUTED};margin:18px 0 6px;">${escapeHtml(caps(heading))}</div>${linesHtml}`;
}

/**
 * A brand's block: its name, a row of tiles, a "Next" line with a link and
 * lines under it, plain or with a link.
 * @param {{ brand: string, tiles: Array<{ label: string, value: string, note?: string, tone?: 'up'|'down'|'same' }>, next?: { text: string, link: { label: string, url: string } } | null, lines?: Array<string | { text: string, link: { label: string, url: string } }> }} block
 */
export function brandBlock({ brand, tiles, next = null, lines = [] }) {
  const row = tilesRow(tiles);
  const nextHtml = next
    ? `<div style="margin-top:10px;font-size:14px;color:${BODY};">${escapeHtml(next.text)} · <a href="${escapeHtml(next.link.url)}" style="color:${INK};font-weight:600;">${escapeHtml(next.link.label)}</a></div>`
    : '';
  // A line is its text, or { text, link } with a link after it, as `next`.
  const linesHtml = lines
    .map((line) =>
      typeof line === 'string'
        ? `<div style="margin-top:10px;font-size:14px;color:${MUTED};">${escapeHtml(line)}</div>`
        : `<div style="margin-top:10px;font-size:14px;color:${BODY};">${escapeHtml(line.text)} · <a href="${escapeHtml(line.link.url)}" style="color:${INK};font-weight:600;">${escapeHtml(line.link.label)}</a></div>`,
    )
    .join('');
  return `<div style="padding:18px 0;border-top:1px solid ${LINE};"><div style="font-size:16px;font-weight:700;color:${INK};margin-bottom:10px;">${escapeHtml(brand)}</div>${row}${nextHtml}${linesHtml}</div>`;
}

/** A plain muted line between the blocks and the button ("and 3 more brands"). */
export function noteLine(text) {
  return `<div style="padding:14px 0 0;border-top:1px solid ${LINE};font-size:14px;color:${MUTED};">${escapeHtml(text)}</div>`;
}

/**
 * The whole e-mail.
 * @param {{ product: string, preheader: string, eyebrow: string, title: string, lead: string, body: string, button: { label: string, url: string } | null, why: string, change: string | null }} parts
 *   `body` is the brand blocks' HTML; without a button or a `change` link
 *   (someone outside the workspace, who can't sign in), neither shows
 */
export function summaryHtml({
  product,
  preheader,
  eyebrow,
  title,
  lead,
  body,
  button,
  why,
  change,
}) {
  return `<!doctype html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:${STONE};">
<div style="display:none;max-height:0;overflow:hidden;">${escapeHtml(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${STONE};">
<tr><td align="center" style="padding:28px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;font-family:${FONT};">
<tr><td style="padding:0 4px 14px;">
  <img src="${escapeHtml(`${appOrigin()}/email/logo-gold.png`)}" width="22" height="22" alt="" style="vertical-align:middle;">
  <span style="font-size:16px;font-weight:700;color:${INK};vertical-align:middle;margin-left:4px;">${escapeHtml(product)}</span>
</td></tr>
<tr><td style="background:#FFFFFF;border:1px solid ${LINE};border-radius:16px;padding:30px 30px 26px;">
<div style="display:inline-block;background:${GOLD_SOFT};color:${GOLD};font-size:12px;font-weight:700;letter-spacing:.04em;padding:5px 10px;border-radius:999px;margin-bottom:14px;">${escapeHtml(caps(eyebrow))}</div><h1 style="margin:0 0 10px;font-size:25px;line-height:1.2;color:${INK};letter-spacing:-.3px;">${escapeHtml(title)}</h1><p style="margin:0 0 4px;font-size:15px;line-height:1.55;color:${BODY};">${escapeHtml(lead)}</p>${body}${button ? `<div style="margin:8px 0 0;"><a href="${escapeHtml(button.url)}" style="display:inline-block;background:${INK};color:#fff;text-decoration:none;padding:13px 22px;border-radius:10px;font-size:15px;font-weight:600;">${escapeHtml(button.label)}</a></div>` : ''}
</td></tr>
<tr><td style="padding:16px 6px 0;font-size:12px;line-height:1.6;color:${MUTED};">
${escapeHtml(why)}${change ? ` <a href="${escapeHtml(settingsUrl())}" style="color:${MUTED};">${escapeHtml(change)}</a>` : ''}
</td></tr>
</table></td></tr></table></body></html>`;
}
