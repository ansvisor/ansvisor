import { chatAgenticEnabled } from '../chat-flag.js';
import { appOrigin, escapeHtml } from '../notifications/email-shell.js';
import { DEFAULT_LOCALE, translator } from '../i18n.js';
import { COLORS, button, eyebrow, heading, lifecycleHtml, paragraph } from './shell.js';

/**
 * The trial's day-6 e-mail (day 5 until 2026-12-17), "Ask Ansvisor anything, on any page": a tip,
 * the same for everyone, with no data beyond the brand. A picture of Ask
 * Chat open beside the Prompts page, three things to ask it, a button to the
 * app, how to work in Chat alone (the Chat button by the logo), and the MCP
 * server for Claude, ChatGPT and other assistants.
 *
 * Not ready (null) while the new Chat is off for the workspace
 * (CHAT_AGENTIC, chat-flag.js): the mail shows what they couldn't open.
 */

/** Where Ask Chat is: every app page; no link opens the panel itself. */
export const askChatUrl = () => `${appOrigin()}/dashboard`;
/** Chat on its own (the Chat button by the logo). */
export const chatUrl = () => `${appOrigin()}/dashboard/chat`;
/** Settings › MCP & API Keys, with Connect an app. */
export const mcpUrl = () => `${appOrigin()}/dashboard/settings/api-keys`;
/** An image the e-mail shows, from web/public/email (PNG or JPG: Gmail shows no SVG). */
export const imageUrl = (file) => `${appOrigin()}/email/${file}`;

/** The three uses, in order: their keys under lifecycle.day5AskChat.uses. */
export const USES = Object.freeze(['setUp', 'understand', 'act']);

/** Stands in for the bold "Chat" in a line, so the rest of it is escaped. */
const MARK = '\u0001';

function img(file, { width, height, alt, style }) {
  return `<img src="${escapeHtml(imageUrl(file))}" width="${width}" height="${height}" alt="${escapeHtml(alt)}" style="${style}">`;
}

function logoCell(file, name) {
  return (
    `<td align="center" width="33%" style="padding:12px 6px;border:1px solid ${COLORS.line};border-radius:10px;">` +
    img(file, { width: 22, height: 22, alt: '', style: 'display:block;margin:0 auto 6px;' }) +
    `<div style="font-size:13px;font-weight:600;color:${COLORS.ink};">${escapeHtml(name)}</div></td>`
  );
}

/**
 * @param {{ brand: string }} _data the brand, which the mockup doesn't show
 * @param {string} [locale]
 * @returns {{ subject: string, html: string }}
 */
export function renderDay5AskChat(_data, locale = DEFAULT_LOCALE) {
  const t = translator(locale);
  const k = (key, values) => t(`lifecycle.day5AskChat.${key}`, values);
  const uses = USES.map(
    (use) =>
      `<tr><td style="padding:10px 0;border-top:1px solid ${COLORS.line};"><div style="font-size:12px;font-weight:700;color:${COLORS.gold};text-transform:uppercase;letter-spacing:.04em;">${escapeHtml(k(`uses.${use}.title`))}</div><div style="margin-top:3px;font-size:15px;color:${COLORS.ink};">${escapeHtml(k(`uses.${use}.ask`))}</div></td></tr>`,
  ).join('');
  const chat = escapeHtml(chatUrl());
  const chatOnlyLine = escapeHtml(k('chatOnlyLine', { chat: MARK })).replace(
    MARK,
    `<a href="${chat}" style="color:${COLORS.ink};text-decoration:none;"><b>${escapeHtml(k('chatName'))}</b></a>`,
  );
  const chatOnly =
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${COLORS.stone};border-radius:12px;margin:0 0 14px;"><tr>` +
    `<td style="padding:14px 16px 6px;"><div style="font-size:15px;font-weight:700;color:${COLORS.ink};">${escapeHtml(k('chatOnlyTitle'))}</div>` +
    `<div style="margin-top:4px;font-size:14px;line-height:1.5;color:${COLORS.body};">${chatOnlyLine}</div></td></tr>` +
    `<tr><td style="padding:4px 10px 10px;"><a href="${chat}">` +
    img('chat-menu.jpg', {
      width: 240,
      height: 106,
      alt: k('chatMenuAlt'),
      style: 'display:block;width:240px;max-width:100%;height:auto;border:0;',
    }) +
    `</a></td></tr></table>`;
  const mcp =
    `<div style="background:${COLORS.stone};border-radius:12px;padding:14px 14px 12px;">` +
    `<div style="font-size:15px;font-weight:700;color:${COLORS.ink};">${escapeHtml(k('mcpTitle'))}</div>` +
    `<div style="margin:4px 0 10px;font-size:14px;line-height:1.5;color:${COLORS.body};">${escapeHtml(k('mcpLine'))} <a href="${escapeHtml(mcpUrl())}" style="color:${COLORS.ink};font-weight:600;">${escapeHtml(k('mcpLink'))}</a></div>` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="6" style="border-collapse:separate;margin:0 -6px;"><tr>` +
    logoCell('logo-claude.png', k('claude')) +
    logoCell('logo-chatgpt.png', k('chatgpt')) +
    `<td align="center" width="33%" style="padding:12px 6px;border:1px solid ${COLORS.line};border-radius:10px;"><div style="font-size:18px;line-height:22px;color:${COLORS.muted};margin-bottom:6px;">+</div><div style="font-size:13px;font-weight:600;color:${COLORS.ink};">${escapeHtml(k('others'))}</div></td>` +
    `</tr></table></div>`;
  const body =
    eyebrow(k('eyebrow')) +
    heading(k('title')) +
    paragraph(k('intro'), { bottom: 16 }) +
    img('chat-side.jpg', {
      width: 498,
      height: 299,
      alt: k('heroAlt'),
      style: `display:block;width:100%;height:auto;border-radius:12px;border:1px solid ${COLORS.line};margin:0 0 18px;`,
    }) +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 20px;">${uses}</table>` +
    button(k('button'), askChatUrl(), { bottom: 26 }) +
    chatOnly +
    mcp;
  return {
    subject: k('subject'),
    html: lifecycleHtml({
      preheader: k('preheader'),
      body,
      why: t('lifecycle.why'),
      change: t('notifications.change'),
      unsubscribe: t('lifecycle.unsubscribe'),
    }),
  };
}

/** The day-5 e-mail, as the sweep (index.js) runs each mail. */
export const DAY_5_ASK_CHAT = Object.freeze({
  key: 'day5_ask_chat',
  // Day 6 since 2026-12-17 (owner: fewer mails in a row), the day after
  // "Your trial ends"; the key stays, so no one gets it twice.
  firstDay: 6,
  lastDay: 6,
  /** The brand, or null while Chat is off for the workspace (it never comes then). */
  prepare: ({ org, brand }) => (chatAgenticEnabled(org.id) ? { brand: brand.name } : null),
  render: renderDay5AskChat,
});
