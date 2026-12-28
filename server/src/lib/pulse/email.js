import { sendEmail } from '../email.js';
import { DEFAULT_LOCALE, formatNumberIn, formatPercentIn, translator } from '../i18n.js';
import { platformLabel } from './format.js';
import { lostUrlOf } from './lost.js';
import { RIVAL_ITEM_TYPES, rivalLink } from './rivals.js';

/**
 * Daily Pulse email rendering + delivery via the Resend HTTP API (#540).
 *
 * Cloud-only: the caller gates on isCloud(). No SDK — a single fetch to
 * https://api.resend.com/emails with RESEND_API_KEY. When the key is
 * missing the send is a silent no-op so self-host / misconfigured
 * environments never crash the tracking pipeline.
 */

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const CAMPAIGN_TAGS = { utm_source: 'pulse', utm_medium: 'email', utm_campaign: 'daily_pulse' };

/**
 * Campaign tags for PostHog on links into the app. Only the app's own origin
 * is tagged (never a cited third-party URL), and an existing query string is
 * kept.
 */
export function tagAppLink(
  link,
  appOrigin = process.env.PUBLIC_APP_URL || 'http://localhost:3000',
) {
  try {
    const url = new URL(link);
    if (url.origin !== new URL(appOrigin).origin) return link;
    for (const [key, value] of Object.entries(CAMPAIGN_TAGS)) url.searchParams.set(key, value);
    return url.toString();
  } catch {
    return link;
  }
}

/**
 * The numbers' formats in the reader's language: as written before in
 * English ("2.1", "-4"), "2,1" in German. No grouping, so a count reads as
 * it always has.
 */
export function numbersIn(locale) {
  const format = (value) =>
    formatNumberIn(locale, value, { useGrouping: false, maximumFractionDigits: 10 });
  /** A change with its sign, to one decimal: "+2.1", "-4", "0". */
  const signedIn = (n) => {
    const v = Math.round(n * 10) / 10;
    if (v > 0) return `+${format(v)}`;
    if (v < 0) return `-${format(-v)}`;
    return format(0);
  };
  return { format, signedIn };
}

/**
 * One KPI tile. `changeText` words the change ("up from 11 the 7 days
 * before"); without it the bare signed number shows. `sameText`, when
 * given, shows in grey with no arrow instead (a change under 1, #3815). `note`
 * is a small line under the value that names what the number counts.
 */
function kpiCell(
  label,
  value,
  change,
  signedIn,
  { changeText = null, sameText = null, note = null } = {},
) {
  const roundedChange = change === null ? null : Math.round(change * 10) / 10;
  const changeHtml =
    change === null
      ? ''
      : sameText
        ? `<div style="font-size:12px;color:#6E685E;">${escapeHtml(sameText)}</div>`
        : `<div style="font-size:12px;color:${roundedChange >= 0 ? '#067647' : '#B42318'};">${escapeHtml(roundedChange >= 0 ? '▲' : '▼')} ${escapeHtml(changeText ? changeText(signedIn(roundedChange)) : signedIn(roundedChange))}</div>`;
  const noteHtml = note
    ? `<div style="font-size:11px;color:#6E685E;">${escapeHtml(note)}</div>`
    : '';
  return `<td style="padding:12px 16px;border:1px solid #EBE6DE;border-radius:8px;text-align:center;">
    <div style="font-size:12px;color:#6E685E;text-transform:uppercase;letter-spacing:0.04em;">${escapeHtml(label)}</div>
    <div style="font-size:22px;font-weight:600;color:#1C1A17;">${escapeHtml(value)}</div>
    ${changeHtml}${noteHtml}
  </td>`;
}

function listItem(text) {
  return `<li style="margin:0 0 8px 0;color:#464442;font-size:14px;line-height:1.5;">${text}</li>`;
}

const strong = (text) => `<strong>${escapeHtml(text)}</strong>`;

/** A highlight's line as HTML (its parts escaped), in `t`'s language; empty for an unknown one. */
export function highlightText(h, t, { format, signedIn }) {
  switch (h.type) {
    case 'first_citation': {
      const link = `<a href="${escapeHtml(h.url)}" style="color:#1C1A17;">${escapeHtml(h.label || h.url)}</a>`;
      return h.promptText
        ? t('pulse.highlight.firstCitationPrompt', { link, prompt: escapeHtml(h.promptText) })
        : t('pulse.highlight.firstCitation', { link });
    }
    case 'prompt_gain':
      return t('pulse.highlight.promptGain', {
        prompt: escapeHtml(h.promptText),
        gain: strong(t('pulse.pts', { value: signedIn(h.gain) })),
      });
    case 'competitor_overtaken':
      return t('pulse.highlight.competitorOvertaken', {
        competitor: strong(h.competitorName),
        brandRate: escapeHtml(format(h.brandRate)),
        competitorRate: escapeHtml(format(h.competitorRate)),
      });
    case 'new_engine':
      return t('pulse.highlight.newEngine', { platform: strong(platformLabel(h.platform)) });
    default:
      return '';
  }
}

/** A warning's line as HTML (its parts escaped), in `t`'s language; empty for an unknown one. */
export function warningText(w, t, { format }) {
  const fromTo = () => strong(`${format(w.from)} → ${format(w.to)}`);
  // Judged by the prompts asked in both weeks (metrics.js), so it can differ from the score above.
  const samePrompts = (line) => `${line}. ${t('pulse.samePrompts')}`;
  switch (w.type) {
    case 'sharp_drop':
      return samePrompts(t('pulse.warning.sharpDrop', { change: fromTo() }));
    case 'visibility_slipping':
      return samePrompts(t('pulse.warning.slipping', { change: fromTo() }));
    case 'competitor_surge':
      return samePrompts(
        t('pulse.warning.competitorSurge', {
          competitor: strong(w.competitorName),
          from: escapeHtml(format(w.from)),
          to: escapeHtml(format(w.to)),
        }),
      );
    case 'competitor_crossed':
      return t('pulse.warning.competitorCrossed', {
        competitor: strong(w.competitorName),
        competitorRate: escapeHtml(format(w.competitorRate)),
        brandRate: escapeHtml(format(w.brandRate)),
      });
    case 'lost_citations':
      return t('pulse.warning.lostCitations', { prompt: escapeHtml(w.promptText) });
    default:
      return '';
  }
}

/** A lost spot's line as HTML (its parts escaped), in `t`'s language (lost.js). */
export function lostText(spot, t, { format }) {
  const parts = { prompt: escapeHtml(spot.text), engine: strong(platformLabel(spot.platform)) };
  const line =
    spot.kind === 'gone'
      ? t('pulse.lost.gone', parts)
      : spot.before !== null && spot.now !== null
        ? t('pulse.lost.dropped', {
            ...parts,
            before: escapeHtml(format(spot.before)),
            now: escapeHtml(format(spot.now)),
          })
        : t('pulse.lost.lower', parts);
  return spot.rival
    ? `${line} · ${t('pulse.lost.tookPlace', { rival: strong(spot.rival) })}`
    : line;
}

/**
 * Lost this week, in a weekly pulse (lost.js): the count, who took the most,
 * the first spots and a link to the tab. Empty with nothing lost.
 */
function lostSection(lost, t, numbers, url) {
  if (!lost?.losses) return '';
  const { format } = numbers;
  const facts = [
    t('pulse.lost.summary', { losses: lost.losses, prompts: lost.prompts }),
    lost.rival
      ? t('pulse.lost.rival', { rival: strong(lost.rival.name), count: lost.rival.count })
      : null,
    lost.lastWeekLost > 0
      ? t('pulse.lost.back', {
          regained: escapeHtml(format(lost.regained)),
          lastWeek: escapeHtml(format(lost.lastWeekLost)),
        })
      : null,
  ].filter(Boolean);
  const items = lost.top.map((spot) => listItem(lostText(spot, t, numbers)));
  if (lost.losses > lost.top.length) {
    items.push(
      listItem(escapeHtml(t('pulse.lost.more', { count: lost.losses - lost.top.length }))),
    );
  }
  return `<h2 style="font-size:14px;color:#B42318;margin:20px 0 8px 0;">${t('pulse.lost.title')}</h2>
  <p style="margin:0 0 8px 0;color:#464442;font-size:14px;line-height:1.5;">${facts.join(' ')}</p>
  <ul style="margin:0;padding-left:20px;">${items.join('')}</ul>
  <p style="margin:4px 0 0 0;font-size:14px;"><a href="${escapeHtml(tagAppLink(url))}" style="color:#1C1A17;font-weight:600;">${t('pulse.lost.open')} →</a></p>`;
}

/**
 * Rivals this week, in a weekly pulse (rivals.js): the brand's place on the
 * leaderboard against the week before, who passed it and whom it passed, the
 * competitor to pass next (or, at #1, the one behind), and one link. Empty
 * with no named competitor and no pass.
 */
export function rivalsSection(metrics, t, { format }, insightsUrl) {
  const board = metrics.leaderboard ?? null;
  const rivals = metrics.rivals ?? { passedYou: [], youPassed: [] };
  if (!board && !rivals.passedYou.length && !rivals.youPassed.length) return '';
  const rank = board
    ? t(
        board.prevRank === null || board.prevRank === board.rank
          ? 'pulse.rivals.rankSame'
          : 'pulse.rivals.rank',
        { rank: board.rank, of: board.of, prevRank: board.prevRank ?? board.rank },
      )
    : '';
  const figures = (r) => ({
    competitor: strong(r.name),
    theirs: escapeHtml(format(r.theirs)),
    yours: escapeHtml(format(r.yours)),
  });
  const items = [
    ...rivals.passedYou.map((r) => listItem(t('pulse.rivals.passedYou', figures(r)))),
    ...rivals.youPassed.map((r) => listItem(t('pulse.rivals.youPassed', figures(r)))),
  ];
  if (board?.next) {
    items.push(
      listItem(
        t('pulse.rivals.next', {
          competitor: strong(board.next.name),
          rank: board.next.rank,
          gap: escapeHtml(format(board.next.gap)),
        }),
      ),
    );
  } else if (board?.behind) {
    items.push(
      listItem(
        t('pulse.rivals.lead', {
          competitor: strong(board.behind.name),
          gap: escapeHtml(format(board.behind.gap)),
        }),
      ),
    );
  }
  const link = rivalLink(insightsUrl, rivals, board);
  const linkHtml = link
    ? `<p style="margin:4px 0 0 0;font-size:14px;"><a href="${escapeHtml(tagAppLink(link.url))}" style="color:#1C1A17;font-weight:600;">${t(link.kind === 'recover' ? 'pulse.rivals.recover' : 'pulse.rivals.see', { competitor: escapeHtml(link.name) })} →</a></p>`
    : '';
  return `<h2 style="font-size:14px;color:#1C1A17;margin:20px 0 8px 0;">${t('pulse.rivals.title')}</h2>
  ${rank ? `<p style="margin:0 0 8px 0;color:#464442;font-size:14px;line-height:1.5;">${rank}</p>` : ''}
  ${items.length ? `<ul style="margin:0;padding-left:20px;">${items.join('')}</ul>` : ''}
  ${linkHtml}`;
}

const highlightLine = (h, t, numbers) => {
  const text = highlightText(h, t, numbers);
  return text ? listItem(text) : '';
};

const warningLine = (w, t, numbers) => {
  const text = warningText(w, t, numbers);
  return text ? listItem(text) : '';
};

/**
 * Render the pulse into { subject, html }, in `locale`: the reader's
 * interface language (LOC-008), English when none.
 */
export function renderPulseEmail({
  brandName,
  metrics,
  insightsUrl,
  settingsUrl,
  locale = DEFAULT_LOCALE,
}) {
  const t = translator(locale);
  const numbers = numbersIn(locale);
  const { format, signedIn } = numbers;
  const { kpis, highlights, warnings, degradedPlatforms, windowDays } = metrics;
  const windowLabel = windowDays === 7 ? t('pulse.windowWeek') : t('pulse.windowDay');
  // The weekly frequency reads a 7-day window; daily and notable read a day.
  const title = windowDays === 7 ? t('pulse.titleWeek') : t('pulse.titleDay');
  // The visibility score is points out of 100, never a share of prompts (D2).
  const score = (value) => t('pulse.score', { value: format(value) });

  const trend = kpis.weekTrend;
  const subject = t('pulse.subject', {
    brand: brandName,
    title,
    rate: format(kpis.visibilityRate),
    weekRate: format(kpis.weekRate),
    trend: signedIn(trend),
    direction: trend >= 0 ? 'up' : 'down',
    before: format(Math.round((kpis.weekRate - trend) * 10) / 10),
  });

  // A weekly pulse words its passes once, under Rivals this week.
  const rivalsHtml = windowDays === 7 ? rivalsSection(metrics, t, numbers, insightsUrl) : '';
  const inRivals = (item) => rivalsHtml !== '' && RIVAL_ITEM_TYPES.has(item.type);
  const highlightItems = highlights
    .filter((h) => !inRivals(h))
    .map((h) => highlightLine(h, t, numbers))
    .filter(Boolean)
    .join('');
  const warningItems = warnings
    .filter((w) => !inRivals(w))
    .map((w) => warningLine(w, t, numbers))
    .filter(Boolean)
    .join('');

  // Only a weekly pulse reads the week's lost spots (engine.js).
  const lostHtml =
    windowDays === 7 ? lostSection(metrics.lost, t, numbers, lostUrlOf(insightsUrl)) : '';

  const degradedNote = degradedPlatforms.length
    ? `<p style="font-size:12px;color:#B54708;background:#FFFAEB;border-radius:6px;padding:8px 12px;">
        ${escapeHtml(t('pulse.degraded', { platforms: degradedPlatforms.map(platformLabel).join(', '), count: degradedPlatforms.length }))}
      </p>`
    : '';

  const html = `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;max-width:600px;margin:0 auto;padding:24px;">
  <h1 style="font-size:18px;color:#1C1A17;margin:0 0 4px 0;">${t('pulse.heading', { title, brand: escapeHtml(brandName) })}</h1>
  <p style="font-size:13px;color:#6E685E;margin:0 0 20px 0;">${t('pulse.intro', { window: windowLabel })}</p>

  <table role="presentation" cellspacing="8" style="border-collapse:separate;width:100%;margin-bottom:8px;">
    <tr>
      ${kpiCell(t('pulse.kpi.visibility'), score(kpis.visibilityRate), null, signedIn)}
      ${kpiCell(t('pulse.kpi.trend'), score(kpis.weekRate), kpis.weekTrend, signedIn, {
        // Where the 7-day average came from (#3815): "up from 11 the 7 days before".
        changeText: () =>
          t('pulse.trendChange', {
            direction: kpis.weekTrend >= 0 ? 'up' : 'down',
            before: format(Math.round((kpis.weekRate - kpis.weekTrend) * 10) / 10),
          }),
        sameText:
          kpis.weekTrend != null && Math.abs(kpis.weekTrend) < 1 ? t('pulse.trendSame') : null,
      })}
    </tr>
    <tr>
      ${kpiCell(t('pulse.kpi.mentions'), format(kpis.mentions), kpis.mentionsChange, signedIn)}
      ${kpiCell(t('pulse.kpi.citations'), format(kpis.citations), kpis.citationsChange, signedIn)}
    </tr>
    <tr>
      ${kpis.sentimentPct == null ? '' : kpiCell(t('pulse.kpi.sentiment'), formatPercentIn(locale, kpis.sentimentPct, 10), kpis.sentimentChange, signedIn)}
      ${kpiCell(t('pulse.kpi.prompts'), t('pulse.promptsValue', { visible: format(kpis.visiblePrompts), total: format(kpis.promptCount) }), null, signedIn, { note: t('pulse.promptsNote', { count: kpis.promptCount, total: format(kpis.promptCount), window: windowLabel }) })}
    </tr>
  </table>

  ${degradedNote}

  ${rivalsHtml}

  ${
    highlightItems
      ? `<h2 style="font-size:14px;color:#067647;margin:20px 0 8px 0;">${t('pulse.highlights')}</h2>
         <ul style="margin:0;padding-left:20px;">${highlightItems}</ul>`
      : ''
  }

  ${
    warningItems
      ? `<h2 style="font-size:14px;color:#B42318;margin:20px 0 8px 0;">${t('pulse.warnings')}</h2>
         <ul style="margin:0;padding-left:20px;">${warningItems}</ul>`
      : ''
  }

  ${lostHtml}

  <div style="margin:28px 0;">
    <a href="${escapeHtml(tagAppLink(insightsUrl))}" style="background:#1C1A17;color:#ffffff;text-decoration:none;padding:10px 18px;border-radius:8px;font-size:14px;display:inline-block;">${t('pulse.button')}</a>
  </div>

  <p style="font-size:12px;color:#6E685E;border-top:1px solid #EBE6DE;padding-top:16px;">
    ${t('pulse.footer', { brand: escapeHtml(brandName) })}
    <a href="${escapeHtml(tagAppLink(settingsUrl))}" style="color:#6E685E;">${t('pulse.manage')}</a>
  </p>
</div>`;

  return { subject, html };
}

/**
 * Send a pulse email through the Resend HTTP API.
 * Returns true when accepted, false otherwise (missing key, HTTP error).
 */
export function sendPulseEmail({ to, subject, html, settingsUrl }) {
  return sendEmail({ to, subject, html, headers: { 'List-Unsubscribe': `<${settingsUrl}>` } });
}
