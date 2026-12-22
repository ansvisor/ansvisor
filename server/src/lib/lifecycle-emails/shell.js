import { appOrigin, escapeHtml, settingsUrl } from '../notifications/email-shell.js';

/**
 * The frame of the free trial's e-mails (owner-approved mockups, 2026-12-08):
 * a stone ground, the logo and name, one white card, and why the person gets
 * it with links to change their e-mails or turn these off. The parts below
 * escape every text they are given; the card's body is only ever built from
 * them.
 */

export const COLORS = Object.freeze({
  stone: '#F4F1EA',
  card: '#FFFFFF',
  ink: '#1C1A17',
  body: '#464442',
  muted: '#6E685E',
  line: '#EBE6DE',
  gold: '#B8862F',
  goldSoft: '#FBF3E2',
});

export const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

/** A small gold label over the title. */
export function eyebrow(text) {
  return `<div style="display:inline-block;background:${COLORS.goldSoft};color:${COLORS.gold};font-size:12px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;padding:5px 10px;border-radius:999px;margin-bottom:14px;">${escapeHtml(text)}</div>`;
}

export function heading(text) {
  return `<h1 style="margin:0 0 10px;font-size:25px;line-height:1.2;color:${COLORS.ink};letter-spacing:-.3px;">${escapeHtml(text)}</h1>`;
}

export function paragraph(text, { size = 15, color = COLORS.body, bottom = 18 } = {}) {
  return `<p style="margin:0 0 ${bottom}px;font-size:${size}px;line-height:1.55;color:${color};">${escapeHtml(text)}</p>`;
}

/** The black button. */
export function button(label, url, { bottom = 18 } = {}) {
  return `<div style="margin:0 0 ${bottom}px;"><a href="${escapeHtml(url)}" style="display:inline-block;background:${COLORS.ink};color:#ffffff;text-decoration:none;padding:13px 22px;border-radius:10px;font-size:15px;font-weight:600;">${escapeHtml(label)}</a></div>`;
}

/**
 * @param {{ preheader: string, body: string, why: string, change?: string, unsubscribe?: string,
 *   links?: Array<{ label: string, url: string }> }} parts
 *   `body`: the card's HTML, built with the parts above; the rest plain text.
 *   `links`: the footer's links in place of change and unsubscribe (a
 *   billing notice, which can't be turned off, links to Billing)
 * @returns {string} the e-mail's HTML
 */
export function lifecycleHtml({ preheader, body, why, change, unsubscribe, links }) {
  const settings = escapeHtml(settingsUrl());
  const footer = links
    ? links
        .map(
          ({ label, url }) =>
            `<a href="${escapeHtml(url)}" style="color:${COLORS.muted};">${escapeHtml(label)}</a>`,
        )
        .join(' · ')
    : `<a href="${settings}" style="color:${COLORS.muted};">${escapeHtml(change)}</a> · <a href="${settings}" style="color:${COLORS.muted};">${escapeHtml(unsubscribe)}</a>`;
  const logo = escapeHtml(`${appOrigin()}/email/logo-gold.png`);
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:${COLORS.stone};">
<div style="display:none;max-height:0;overflow:hidden;">${escapeHtml(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${COLORS.stone};">
<tr><td align="center" style="padding:28px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;font-family:${FONT};">
<tr><td style="padding:0 4px 14px;">
  <img src="${logo}" width="22" height="22" alt="" style="vertical-align:middle;">
  <span style="font-size:16px;font-weight:700;color:${COLORS.ink};vertical-align:middle;margin-left:6px;">Ansvisor</span>
</td></tr>
<tr><td style="background:${COLORS.card};border:1px solid ${COLORS.line};border-radius:16px;padding:30px 30px 26px;">
${body}
</td></tr>
<tr><td style="padding:16px 6px 0;font-size:12px;line-height:1.6;color:${COLORS.muted};">
${escapeHtml(why)} ${footer}
</td></tr>
</table></td></tr></table></body></html>`;
}
