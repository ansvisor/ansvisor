import { escapeHtml, settingsUrl } from './email-shell.js';

/**
 * The pieces of the weekly e-mail (weekly-digest.js): a dark header band, then
 * sections with a small label, number cards, bars and rows. Tables and
 * inline styles only, and bars drawn from coloured cells rather than images,
 * so Gmail and Outlook show them as they are and nothing waits on "show
 * images". Text passed as `text` is escaped here; `html` is already HTML.
 */

const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
export const INK = '#1C1A17';
const MUTED = '#6E685E';
const SOFT = '#464442';
const LINE = '#EBE6DE';
const RULE = '#EEE9E1';
const TILE = '#FAF8F4';
const BAR = '#D9D3C8';

/** Colours of a pill or a row by its tone. */
const TONES = {
  up: { bg: '#E7F0E4', fg: '#2E5B27' },
  down: { bg: '#FBE9E7', fg: '#B3261E' },
  same: { bg: '#EEE9E1', fg: '#5A544A' },
  win: { bg: '#F1F7EF', fg: '#2E5B27' },
  watch: { bg: '#FDF5E7', fg: '#8A5A10' },
};

/**
 * Small capitals, written out rather than left to CSS: text-transform follows
 * the page's language, and a Turkish mail client would dot the I's.
 */
const caps = (text) => String(text).toUpperCase();

/** A section's small label, as the header of a block. */
export function sectionLabel(text, { first = false } = {}) {
  const rule = first ? '' : `<div style="border-top:1px solid ${RULE};margin:26px 0 0;"></div>`;
  return `${rule}<div style="font-size:11px;letter-spacing:.1em;color:${MUTED};font-weight:600;margin:22px 0 10px;">${escapeHtml(caps(text))}</div>`;
}

/** A rounded tag: a change (up, down, same) or a row's state. */
export function pill(text, tone = 'same') {
  const { bg, fg } = TONES[tone] ?? TONES.same;
  return `<span style="display:inline-block;background:${bg};color:${fg};font-size:12px;font-weight:600;border-radius:999px;padding:2px 9px;">${escapeHtml(text)}</span>`;
}

/** A section's own button: an outline, so no section reads as the one thing to do. */
export function outlineButton({ label, url }) {
  return `<a href="${escapeHtml(url)}" style="display:inline-block;margin-top:14px;color:${INK};border:1px solid ${INK};text-decoration:none;padding:8px 15px;border-radius:8px;font-size:13px;font-weight:600;">${escapeHtml(label)}</a>`;
}

/** A filled button, for a card that asks for one step (connect). */
export function solidButton({ label, url }) {
  return `<a href="${escapeHtml(url)}" style="display:inline-block;margin-top:14px;background:${INK};color:#ffffff;text-decoration:none;padding:9px 16px;border-radius:8px;font-size:13px;font-weight:600;">${escapeHtml(label)}</a>`;
}

/** A big number with its label above and a pill or note under it. */
export function bigNumber({ label, value, unit = '', under = '' }) {
  const unitHtml = unit
    ? `<span style="font-size:16px;color:${MUTED};font-weight:500;">${escapeHtml(unit)}</span>`
    : '';
  return `${label ? `<div style="font-size:12px;color:${MUTED};">${escapeHtml(label)}</div>` : ''}
    <div style="font-size:40px;font-weight:700;line-height:1.1;margin:4px 0;color:${INK};">${escapeHtml(value)}${unitHtml}</div>
    ${under}`;
}

/**
 * A bar per day, its height its share of the week's best day (zero at the
 * bottom); the last day dark. A day without data shows a stub.
 * @param {Array<{ label: string, value: number | null }>} days
 */
export function dayBars(days) {
  const max = Math.max(0, ...days.map((d) => d.value ?? 0));
  const height = (value) =>
    value === null || max <= 0 ? 3 : Math.max(4, Math.round((value / max) * 66));
  const cells = days
    .map((d, i) => {
      const colour = d.value === null ? RULE : i === days.length - 1 ? INK : BAR;
      return `<td valign="bottom" align="center" style="height:70px;"><div style="width:22px;height:${height(d.value)}px;background:${colour};border-radius:4px 4px 0 0;font-size:0;line-height:0;">&nbsp;</div></td>`;
    })
    .join('');
  const labels = days
    .map(
      (d) =>
        `<td align="center" style="font-size:10.5px;color:#8A8378;padding-top:3px;">${escapeHtml(d.label)}</td>`,
    )
    .join('');
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>${cells}</tr><tr>${labels}</tr></table>`;
}

/**
 * Small tiles in a row: a label, a value and a line under it.
 * @param {Array<{ label: string, value: string, unit?: string, note?: string, tone?: 'up'|'down'|'same' }>} tiles
 */
export function tiles(list) {
  const cells = list
    .map(({ label, value, unit = '', note = '', tone = 'same' }) => {
      const colour = tone === 'up' ? '#2E7D32' : tone === 'down' ? '#B3261E' : MUTED;
      const unitHtml = unit
        ? ` <span style="font-size:13px;color:${MUTED};font-weight:500;">${escapeHtml(unit)}</span>`
        : '';
      return `<td width="${Math.floor(100 / list.length)}%" style="padding:12px 14px;background:${TILE};border-radius:10px;vertical-align:top;">
        <div style="font-size:12px;color:${MUTED};">${escapeHtml(label)}</div>
        <div style="font-size:20px;font-weight:700;color:${INK};">${escapeHtml(value)}${unitHtml}</div>
        ${note ? `<div style="font-size:12px;color:${colour};">${escapeHtml(note)}</div>` : ''}
      </td>`;
    })
    .join('<td width="8" style="font-size:0;">&nbsp;</td>');
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:10px;"><tr>${cells}</tr></table>`;
}

/** The score card: the big number on the left, the bars on the right. */
export function scoreCard(left, right) {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid ${LINE};border-radius:12px;border-collapse:separate;"><tr>
    <td width="44%" style="padding:16px 18px;vertical-align:top;border-right:1px solid ${LINE};">${left}</td>
    <td style="padding:16px 18px;vertical-align:bottom;">${right}</td>
  </tr></table>`;
}

/**
 * Tinted lines: wins in green, things to watch in amber.
 * @param {Array<{ tone: 'win'|'watch', tag: string, html: string }>} rows
 */
export function toneRows(rows) {
  if (!rows.length) return '';
  const body = rows
    .map(({ tone, tag, html }) => {
      const { bg, fg } = TONES[tone];
      return `<tr><td style="padding:9px 12px;background:${bg};border-radius:8px;font-size:13.5px;line-height:1.45;color:${INK};"><b style="color:${fg};">${escapeHtml(tag)}</b>&nbsp; ${html}</td></tr>`;
    })
    .join('<tr><td height="6" style="font-size:0;line-height:0;">&nbsp;</td></tr>');
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:14px;">${body}</table>`;
}

/**
 * A number on the left and a bar per row on the right (AI visits by platform).
 * @param {Array<{ label: string, value: number, text: string }>} rows
 */
export function barList(rows) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  const shades = [INK, '#8A8378', '#BDB6AA', BAR, BAR];
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:12.5px;color:${INK};">${rows
    .map((r, i) => {
      const pct = Math.max(2, Math.round((r.value / max) * 100));
      return `<tr>
        <td width="86" style="padding:3px 0;">${escapeHtml(r.label)}</td>
        <td style="padding:3px 6px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td width="${pct}%" style="height:10px;line-height:10px;font-size:0;background:${shades[i] ?? BAR};border-radius:5px;">&nbsp;</td><td style="font-size:0;">&nbsp;</td></tr></table></td>
        <td width="34" align="right" style="font-weight:600;">${escapeHtml(r.text)}</td>
      </tr>`;
    })
    .join('')}</table>`;
}

/** Two cells side by side. */
export function columns(left, right, leftWidth = '38%') {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
    <td width="${leftWidth}" style="vertical-align:top;">${left}</td>
    <td style="vertical-align:top;padding-left:12px;">${right}</td>
  </tr></table>`;
}

/** A plain paragraph of the section. */
export function paragraph(text) {
  return `<p style="font-size:13.5px;line-height:1.5;margin:14px 0 0;color:${SOFT};">${escapeHtml(text)}</p>`;
}

/**
 * Rows of things that wait: a state tag, a line, a smaller line under it, and
 * a link on the right.
 * @param {Array<{ tag: string, tone: 'down'|'same', text: string, sub?: string, link: { label: string, url: string } }>} rows
 */
export function waitingRows(rows) {
  const body = rows
    .map(({ tag, tone, text, sub = '', link }, i) => {
      const { bg, fg } = TONES[tone] ?? TONES.same;
      const border = i < rows.length - 1 ? `border-bottom:1px solid ${RULE};` : '';
      return `<tr>
        <td style="padding:12px 14px;${border}">
          <span style="display:inline-block;background:${bg};color:${fg};font-size:11px;font-weight:700;border-radius:6px;padding:2px 7px;margin-right:8px;">${escapeHtml(caps(tag))}</span>${escapeHtml(text)}
          ${sub ? `<div style="font-size:12px;color:${MUTED};margin-top:3px;">${escapeHtml(sub)}</div>` : ''}
        </td>
        <td width="120" align="right" style="padding:12px 14px;${border}"><a href="${escapeHtml(link.url)}" style="color:${INK};font-size:13px;font-weight:600;">${escapeHtml(link.label)}</a></td>
      </tr>`;
    })
    .join('');
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid ${LINE};border-radius:12px;border-collapse:separate;font-size:13.5px;color:${INK};">${body}</table>`;
}

/** A dashed card that asks for one step, with its own button. */
export function askCard({ label, title, text, button, first = false }) {
  return `${first ? '' : `<div style="border-top:1px solid ${RULE};margin:26px 0 0;"></div>`}
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:22px;background:${TILE};border:1px dashed #CFC8BC;border-radius:12px;border-collapse:separate;"><tr><td style="padding:18px 20px;">
    <div style="font-size:11px;letter-spacing:.1em;color:${MUTED};font-weight:600;margin-bottom:8px;">${escapeHtml(caps(label))}</div>
    <div style="font-size:16px;font-weight:700;margin-bottom:6px;color:${INK};">${escapeHtml(title)}</div>
    <div style="font-size:13.5px;color:${SOFT};line-height:1.5;">${escapeHtml(text)}</div>
    ${solidButton(button)}
  </td></tr></table>`;
}

/** A thin done-of-all bar. */
export function shareBar(part, whole) {
  const pct = whole > 0 ? Math.max(part > 0 ? 3 : 0, Math.round((part / whole) * 100)) : 0;
  return `<table role="presentation" width="92%" cellpadding="0" cellspacing="0" style="margin-top:6px;"><tr>${
    pct > 0
      ? `<td width="${pct}%" style="height:8px;line-height:8px;font-size:0;background:#2E7D32;border-radius:4px;">&nbsp;</td>`
      : ''
  }<td style="height:8px;line-height:8px;font-size:0;background:${RULE};border-radius:4px;">&nbsp;</td></tr></table>`;
}

/**
 * The whole e-mail: the header band (the product, the week, the title and the
 * week's story), the sections, and why it came with the settings link.
 * @param {{ product: string, eyebrow: string, title: string, lead: string, body: string, why: string, change: string }} parts
 *   `body` is the sections' HTML
 */
export function weeklyHtml({ product, eyebrow, title, lead, body, why, change }) {
  return `<div style="background:#F4F1EC;padding:24px 0;font-family:${FONT};color:${INK};">
<table role="presentation" width="600" align="center" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;margin:0 auto;border-collapse:separate;">
  <tr><td style="background:${INK};border-radius:14px 14px 0 0;padding:22px 28px 20px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
      <td style="font-size:13px;font-weight:700;color:#ffffff;letter-spacing:.02em;">&#9670; ${escapeHtml(product)}</td>
      <td align="right" style="font-size:12px;color:#BDB6AA;">${escapeHtml(eyebrow)}</td>
    </tr></table>
    <div style="font-size:24px;font-weight:700;color:#ffffff;margin:18px 0 6px;">${escapeHtml(title)}</div>
    <div style="font-size:14px;color:#DCD6CC;line-height:1.5;">${escapeHtml(lead)}</div>
  </td></tr>
  <tr><td style="background:#ffffff;border:1px solid #E5E0D8;border-top:0;border-radius:0 0 14px 14px;padding:4px 28px 26px;">
    ${body}
  </td></tr>
  <tr><td style="padding:16px 28px;font-size:12px;color:#8A8378;line-height:1.5;">${escapeHtml(why)} <a href="${escapeHtml(settingsUrl())}" style="color:${MUTED};">${escapeHtml(change)}</a></td></tr>
</table>
</div>`;
}
