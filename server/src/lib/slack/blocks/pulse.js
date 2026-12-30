import { platformLabel, signed } from '../../pulse/format.js';
import { lostUrlOf } from '../../pulse/lost.js';
import { RIVAL_ITEM_TYPES, rivalLink } from '../../pulse/rivals.js';
import { clip, link, mrkdwn } from './format.js';

/**
 * The Daily Pulse as a Slack message (#2139): the e-mail's numbers,
 * highlights and warnings (lib/pulse/email.js), in Block Kit, with the
 * links to Visibility and to the Pulse's settings. The weekly frequency
 * reads 7 days and says Weekly Pulse, as the e-mail does. Pure.
 *
 * Links, not buttons: a button makes Slack call the app's interactivity
 * address, which only the approvals (later) answer.
 */

/** List items a section shows at most, and a section's text (Slack's cap is 3000). */
const MAX_ITEMS = 5;
const MAX_SECTION = 2900;

/** "▲ +2.1", "▼ -4" or nothing, for a KPI's change; `suffix` words it. */
function change(value, suffix = '') {
  if (value === null || value === undefined) return '';
  const rounded = Math.round(value * 10) / 10;
  return ` ${rounded >= 0 ? '▲' : '▼'} ${signed(rounded)}${suffix}`;
}

/** Where a score came from (#3815): "up from 11", never "+1.2 pts". */
function fromWords(now, change) {
  const before = Math.round((now - change) * 10) / 10;
  return `${change >= 0 ? 'up' : 'down'} from ${before}`;
}

function highlightLine(h) {
  switch (h.type) {
    case 'first_citation':
      return `First citation for ${h.url ? link(h.url, h.label || h.url) : mrkdwn(h.label)}${h.promptText ? ` — “${mrkdwn(h.promptText)}”` : ''}`;
    case 'prompt_gain':
      return `“${mrkdwn(h.promptText)}” gained *${mrkdwn(signed(h.gain, ''))}* visibility score in the last 7 days, vs the 7 days before`;
    case 'competitor_overtaken':
      return `You overtook *${mrkdwn(h.competitorName)}* on the leaderboard in the last 7 days (visibility score ${mrkdwn(h.brandRate)} vs ${mrkdwn(h.competitorRate)})`;
    case 'new_engine':
      return `First appearance on *${mrkdwn(platformLabel(h.platform))}*`;
    default:
      return null;
  }
}

function warningLine(w) {
  switch (w.type) {
    case 'sharp_drop':
      return `Visibility score dropped sharply: *${mrkdwn(w.from)} → ${mrkdwn(w.to)}* from the 7 days before to the last 7 days, on the prompts asked in both`;
    case 'visibility_slipping':
      return `Visibility score is slipping: *${mrkdwn(w.from)} → ${mrkdwn(w.to)}* from the 7 days before to the last 7 days, on the prompts asked in both`;
    case 'competitor_surge':
      return `*${mrkdwn(w.competitorName)}* surged from ${mrkdwn(w.from)} (the 7 days before) to ${mrkdwn(w.to)} (the last 7 days), on the prompts asked in both`;
    case 'competitor_crossed':
      return `*${mrkdwn(w.competitorName)}* crossed above your visibility score in the last 7 days (${mrkdwn(w.competitorRate)} vs ${mrkdwn(w.brandRate)})`;
    case 'lost_citations':
      return `High-volume prompt “${mrkdwn(w.promptText)}” has stopped citing you for 3 runs in a row`;
    default:
      return null;
  }
}

/** A lost spot's line (lib/pulse/lost.js), as the e-mail words it. */
function lostLine(spot) {
  const where = `“${mrkdwn(spot.text)}” on *${mrkdwn(platformLabel(spot.platform))}*`;
  const what =
    spot.kind === 'gone'
      ? 'no longer names you'
      : spot.before !== null && spot.now !== null
        ? `from #${spot.before} to #${spot.now}`
        : 'names you lower';
  return `${where}: ${what}${spot.rival ? ` · *${mrkdwn(spot.rival)}* took your place` : ''}`;
}

/**
 * Lost this week, in a weekly Pulse: the count, who took the most, how many
 * of the week before's are back, the first spots and a link to the tab; null
 * with nothing lost.
 */
function lostSection(lost, url) {
  if (!lost?.losses) return null;
  const spots = `${lost.losses} ${lost.losses === 1 ? 'spot' : 'spots'}`;
  const prompts = `${lost.prompts} ${lost.prompts === 1 ? 'prompt' : 'prompts'}`;
  const facts = [
    `You lost ${spots} in AI answers, on ${prompts}: named in the 7 days before and, in the last 7 days, not named or named 2 or more places lower.`,
    lost.rival
      ? `*${mrkdwn(lost.rival.name)}* took the most: ${lost.rival.count} ${lost.rival.count === 1 ? 'spot' : 'spots'}.`
      : null,
    lost.lastWeekLost > 0
      ? `${lost.regained} of the ${lost.lastWeekLost} spots lost the week before are back.`
      : null,
  ];
  const lines = [facts.filter(Boolean).join(' '), ...lost.top.map((spot) => `• ${lostLine(spot)}`)];
  if (lost.losses > lost.top.length) lines.push(`…and ${lost.losses - lost.top.length} more`);
  lines.push(link(url, 'See what you lost'));
  return {
    type: 'section',
    text: { type: 'mrkdwn', text: clip(`*Lost this week*\n${lines.join('\n')}`, MAX_SECTION) },
  };
}

/** A titled list as one section, its first MAX_ITEMS lines and "and N more". */
function listSection(title, lines) {
  const shown = lines.slice(0, MAX_ITEMS).map((line) => `• ${line}`);
  if (lines.length > MAX_ITEMS) shown.push(`…and ${lines.length - MAX_ITEMS} more`);
  return {
    type: 'section',
    text: { type: 'mrkdwn', text: clip(`*${title}*\n${shown.join('\n')}`, MAX_SECTION) },
  };
}

/**
 * Rivals this week, as the e-mail words it (lib/pulse/email.js rivalsSection):
 * the place on the leaderboard, the passes both ways, the competitor to pass
 * next or the one behind, and one link. Null with nothing to say.
 */
function rivalsSection(metrics, insightsUrl) {
  const board = metrics.leaderboard ?? null;
  const rivals = metrics.rivals ?? { passedYou: [], youPassed: [] };
  if (!board && !rivals.passedYou.length && !rivals.youPassed.length) return null;
  const lines = [];
  if (board) {
    lines.push(
      board.prevRank === null || board.prevRank === board.rank
        ? `You're #${board.rank} of ${board.of} on the leaderboard, as the week before.`
        : `You're #${board.rank} of ${board.of} on the leaderboard (#${board.prevRank} the week before).`,
    );
  }
  for (const r of rivals.passedYou) {
    lines.push(`• Passed you: *${mrkdwn(r.name)}*, ${mrkdwn(r.theirs)} vs your ${mrkdwn(r.yours)}`);
  }
  for (const r of rivals.youPassed) {
    lines.push(
      `• You passed: *${mrkdwn(r.name)}*, your ${mrkdwn(r.yours)} vs their ${mrkdwn(r.theirs)}`,
    );
  }
  if (board?.next) {
    lines.push(
      `• Next to pass: *${mrkdwn(board.next.name)}* (#${board.next.rank}), ${mrkdwn(board.next.gap)} ahead`,
    );
  } else if (board?.behind) {
    lines.push(
      `• You lead the leaderboard. *${mrkdwn(board.behind.name)}* is ${mrkdwn(board.behind.gap)} behind.`,
    );
  }
  const target = rivalLink(insightsUrl, rivals, board);
  if (target) {
    lines.push(
      link(
        target.url,
        target.kind === 'recover'
          ? `Recover ground lost to ${target.name}`
          : 'See the head-to-head',
      ),
    );
  }
  return {
    type: 'section',
    text: { type: 'mrkdwn', text: clip(`*Rivals this week*\n${lines.join('\n')}`, MAX_SECTION) },
  };
}

/**
 * The Pulse's message: Slack's `text` (what a notification shows) and its blocks.
 * @param {{ brandName: string, metrics: object, insightsUrl: string, settingsUrl: string }} input
 */
export function pulseMessage({ brandName, metrics, insightsUrl, settingsUrl }) {
  const { kpis, highlights = [], warnings = [], degradedPlatforms = [], windowDays } = metrics;
  const weekly = windowDays === 7;
  const title = weekly ? 'Weekly Pulse' : 'Daily Pulse';
  const period = weekly ? 'last 7 days' : 'last 24 hours';
  const text = `${mrkdwn(brandName)} ${title}: visibility score ${kpis.visibilityRate}/100, 7-day average ${kpis.weekRate}/100 (${fromWords(kpis.weekRate, kpis.weekTrend)})`;

  const fields = [
    ['Visibility score', `${kpis.visibilityRate}/100`],
    [
      '7-day average',
      `${kpis.weekRate}/100${kpis.weekTrend == null ? '' : ` ${kpis.weekTrend >= 0 ? '▲' : '▼'} ${fromWords(kpis.weekRate, kpis.weekTrend)} the 7 days before`}`,
    ],
    ['Mentions', `${kpis.mentions}${change(kpis.mentionsChange)}`],
    ['Citations', `${kpis.citations}${change(kpis.citationsChange)}`],
    // None when staff turned the brand's sentiment off (00622).
    kpis.sentimentPct == null
      ? null
      : ['Positive sentiment', `${kpis.sentimentPct}%${change(kpis.sentimentChange)}`],
    [
      'Prompts with a mention',
      `${kpis.visiblePrompts} of ${kpis.promptCount}\n${kpis.promptCount} ${kpis.promptCount === 1 ? 'prompt' : 'prompts'} with answers in the ${period}`,
    ],
  ]
    .filter(Boolean)
    .map(([label, value]) => ({ type: 'mrkdwn', text: `*${label}*\n${mrkdwn(value)}` }));

  const blocks = [
    { type: 'header', text: { type: 'plain_text', text: clip(`${title} · ${brandName}`, 150) } },
    {
      type: 'context',
      elements: [
        {
          type: 'mrkdwn',
          text: `How ${mrkdwn(brandName)} showed up in AI answers over the ${period}. A line that covers another period names it.`,
        },
      ],
    },
    { type: 'section', fields },
  ];
  if (degradedPlatforms.length) {
    const names = degradedPlatforms.map(platformLabel).join(', ');
    blocks.push({
      type: 'context',
      elements: [
        {
          type: 'mrkdwn',
          text: `:warning: Data collection was degraded on ${mrkdwn(names)} today, so drop detection was paused: numbers for ${degradedPlatforms.length > 1 ? 'these platforms' : 'this platform'} may look artificially low.`,
        },
      ],
    });
  }
  // A weekly pulse words its passes once, under Rivals this week.
  const rivals = weekly ? rivalsSection(metrics, insightsUrl) : null;
  if (rivals) blocks.push(rivals);
  const inRivals = (item) => rivals !== null && RIVAL_ITEM_TYPES.has(item.type);
  const highlightLines = highlights
    .filter((h) => !inRivals(h))
    .map(highlightLine)
    .filter(Boolean);
  if (highlightLines.length) blocks.push(listSection('Highlights', highlightLines));
  const warningLines = warnings
    .filter((w) => !inRivals(w))
    .map(warningLine)
    .filter(Boolean);
  if (warningLines.length) blocks.push(listSection('Needs attention', warningLines));
  const lost = weekly ? lostSection(metrics.lost, lostUrlOf(insightsUrl)) : null;
  if (lost) blocks.push(lost);
  blocks.push(
    {
      type: 'section',
      text: {
        type: 'mrkdwn',
        text: `${link(insightsUrl, 'Open Visibility')}  ·  ${link(settingsUrl, 'Pulse settings')}`,
      },
    },
    {
      type: 'context',
      elements: [
        {
          type: 'mrkdwn',
          text: `Sent by Ansvisor because the ${title} is on for ${mrkdwn(brandName)}, and this channel gets it.`,
        },
      ],
    },
  );
  return { text, blocks };
}
