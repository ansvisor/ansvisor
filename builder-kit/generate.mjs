#!/usr/bin/env node
/**
 * Writes every version of the AI search kit (#3847) from rules.mjs and
 * builders.mjs: the docs pages, the rules files, the skill and the README's
 * table. No dependencies, no network, no AI model.
 *
 *   node builder-kit/generate.mjs           write the files
 *   node builder-kit/generate.mjs --check   fail when one is out of date
 */

import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { AGENT_RENDER, AI_BUILDERS, CODING_AGENTS, READ_ON, SITE_BUILDERS } from './builders.mjs';
import { FINISH, ROBOTS_TXT, RULES, SETTINGS } from './rules.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DOCS = 'docs/guides/ai-search-kit';
const FILES = 'builder-kit/files';
// The app's own copy, for Settings › Integrations' Copy (served as it is).
const APP_FILES = 'web/public/ai-search-kit';
const README = 'builder-kit/README.md';
const RAW = 'https://raw.githubusercontent.com/ansvisor/ansvisor/main';
const SKILL = 'ai-search-ready-site';
const CHECK_URL = 'https://app.ansvisor.com/tools/agent-readiness';
const ROBOTS_URL = 'https://app.ansvisor.com/tools/robots-txt-builder';
const NOTE = 'Made by builder-kit/generate.mjs: change rules.mjs or builders.mjs, not this file.';

const lines = (...parts) => parts.flat(Infinity).filter((p) => p !== null && p !== undefined);
const page = (...parts) =>
  `${lines(...parts)
    .join('\n')
    .trimEnd()}\n`;

// ─── The instructions ────────────────────────────────────────────────────────

/** The rules as an AI builder or a coding agent reads them. */
export function instructions(render, level = '##') {
  const body = RULES.flatMap((rule, i) => [
    `${level} ${i + 1}. ${rule.title}`,
    '',
    rule.text.flatMap((line) => {
      const text = line.agent ?? line;
      if (text === '{robots}') return ['', '```txt', ROBOTS_TXT, '```'];
      return `- ${text === '{render}' ? render : text}`;
    }),
    '',
  ]);
  return lines(
    body,
    `${level} Before you say it is done`,
    '',
    FINISH.map((t) => `- ${t}`),
  ).join('\n');
}

const FACTS = [
  'About my business (I fill this in; ask me for what is missing):',
  '- Name and what it does:',
  '- Who it is for:',
  '- Products or plans, with prices and currency:',
  '- Domain:',
  '- Email, phone or address to show:',
  '- Official profiles (LinkedIn, Instagram, Wikidata and others):',
  '- Questions buyers ask most:',
].join('\n');

/** The whole prompt for one AI builder. */
export const promptFor = (builder) =>
  [
    'Make this site easy for search engines and AI assistants to read. Follow every rule below on every public page, and keep following them in later changes.',
    FACTS,
    instructions(builder.render),
  ].join('\n\n');

const AGENT_INTRO =
  'Follow these rules whenever you create or change a public web page in this project, so search engines and AI assistants can read it. They do not apply to dashboards, admin screens or other pages behind a sign-in.';

/** One coding agent's rules file, its own lines on top. */
export const rulesFileFor = (coder) =>
  page(
    coder.front ? ['---', coder.front, '---', ''] : null,
    '# AI search rules for public pages',
    '',
    AGENT_INTRO,
    '',
    instructions(AGENT_RENDER),
  );

const skillFile = () =>
  page(
    '---',
    `name: ${SKILL}`,
    'description: Makes a website ready for AI search while it is being built or changed. Use when creating or editing public web pages, a landing page, a store or a blog, or when asked about AI search, SEO, titles, structured data, a sitemap or robots.txt.',
    'license: MIT',
    '---',
    '',
    '# AI search ready site',
    '',
    AGENT_INTRO,
    '',
    'Start by reading how the project renders its pages. On an existing site, first list which rules each public page breaks, then fix them.',
    '',
    instructions(AGENT_RENDER),
    '',
    '## After it is published',
    '',
    `Give the person these two addresses to check the live site: ${CHECK_URL} (what an AI assistant can read and do there) and ${ROBOTS_URL} (which bots robots.txt lets in). Never promise rankings or citations.`,
  );

// ─── The docs pages ──────────────────────────────────────────────────────────

/** Tags in running text go in backticks: a docs page would read them as its own. */
const mdx = (text) =>
  text
    .split(/(`[^`]*`)/)
    .map((part) => (part.startsWith('`') ? part : part.replace(/<\/?[a-z][^>]*>/gi, '`$&`')))
    .join('');

const front = (title, description) => [
  '---',
  `title: ${JSON.stringify(title)}`,
  `description: ${JSON.stringify(description)}`,
  '---',
  '',
  `{/* ${NOTE} */}`,
  '',
];

const linked = ({ text, source }) => `- ${mdx(text)} ([source](${source}))`;

const checkSection = (note) => [
  '## Check the finished site',
  '',
  `1. Run your published address through the free [agent readiness check](${CHECK_URL}). It reads the page as an AI assistant gets it and shows what is missing. No account needed.`,
  `2. To see or change which AI bots may read the site, use the free [robots.txt builder](${ROBOTS_URL}).`,
  '3. For every page and all of the checks, run [Site Audit](/guides/site-audit) in Ansvisor. To see whether AI assistants mention you, [add your brand](/guides/add-your-first-brand).',
  '',
  note ? [mdx(note), ''] : null,
  'A site that passes is easy to read. That is no promise that an AI assistant will mention or cite it.',
];

const readOn = `Read in its maker's own documentation on ${READ_ON}. These products change often: when a page here and theirs disagree, trust theirs.`;

const limitsSection = (name, builder) => [
  `## What ${name} can't do`,
  '',
  builder.limits.map(linked),
  '',
  readOn,
  '',
];

const renderingSection = (builder) => [
  '## What AI bots get',
  '',
  builder.rendering.map(mdx).join('\n\n') +
    (builder.renderingSource ? ` ([source](${builder.renderingSource}))` : ''),
  '',
];

const aiBuilderPage = (b) =>
  page(
    front(
      `AI search kit for ${b.name}`,
      `A prompt to paste into ${b.name} so the site it builds is ready for AI search from the start.`,
    ),
    `Paste this prompt into ${b.name} and the site it builds follows the rules [Site Audit](/guides/site-audit) checks: text in the page's HTML, clear titles, structured data, a sitemap, a robots.txt that lets AI bots in, clear prices and an FAQ. It is text to paste; nothing connects to your ${b.name} account.`,
    '',
    '## Use it',
    '',
    b.paste.map((step, i) => `${i + 1}. ${mdx(step)}`),
    '',
    `Where instructions go: [${b.name}'s documentation](${b.pasteSource}).`,
    '',
    '## The prompt',
    '',
    'Fill in the lines about your business first.',
    '',
    '````text',
    promptFor(b),
    '````',
    '',
    renderingSection(b),
    limitsSection(b.name, b),
    checkSection(b.note),
  );

const label = (coder) => (coder.now ? `${coder.name} (${coder.now})` : coder.name);
const fileOf = (coder) => `${coder.id}${path.extname(coder.file)}`;

/** AGENTS.md may already hold the project's own notes, so its rules are added at the end. */
const saveCommand = (coder) =>
  coder.file === 'AGENTS.md'
    ? `curl -fsSL ${RAW}/${FILES}/${fileOf(coder)} >> AGENTS.md`
    : `curl -fsSL --create-dirs -o ${coder.file} ${RAW}/${FILES}/${fileOf(coder)}`;

const codingAgentsPage = () =>
  page(
    front(
      'AI search kit for coding agents',
      'Rules and a skill for Cursor, Claude Code, Codex, GitHub Copilot and Windsurf, so the sites they build are ready for AI search.',
    ),
    "Add these rules to your project and your coding agent follows them on every public page: text in the page's HTML, clear titles, structured data, a sitemap, a robots.txt that lets AI bots in, clear prices and an FAQ. They are the rules [Site Audit](/guides/site-audit) checks.",
    '',
    'All five agents read the same rules. Only the file and the lines on top of it differ, so they share this page.',
    '',
    '## Add the rules',
    '',
    "Run your agent's command in the project's root folder.",
    '',
    CODING_AGENTS.flatMap((c) => [
      `### ${label(c)}`,
      '',
      `Saved as \`${c.file}\` ([source](${c.source})).`,
      '',
      '```bash',
      saveCommand(c),
      '```',
      '',
      mdx(c.limit),
      '',
    ]),
    '## Or use the skill',
    '',
    `Rules are read all the time. A skill is read only when the work calls for it, or when you type its name. [\`${SKILL}\`](https://github.com/ansvisor/ansvisor/tree/main/skills/${SKILL}) has the same rules; use one or the other. Save its \`SKILL.md\` in a folder named \`${SKILL}\` here:`,
    '',
    '| Agent | Folder in the project | Start it with |',
    '|---|---|---|',
    CODING_AGENTS.map((c) => `| ${label(c)} | \`${c.skills}\` | \`${c.call}\` |`),
    '',
    'For Claude Code:',
    '',
    '```bash',
    `curl -fsSL --create-dirs -o .claude/skills/${SKILL}/SKILL.md ${RAW}/skills/${SKILL}/SKILL.md`,
    '```',
    '',
    '## The rules',
    '',
    '````md',
    AGENT_INTRO,
    '',
    instructions(AGENT_RENDER),
    '````',
    '',
    readOn,
    '',
    checkSection(),
  );

/** Sample facts for the block people copy; the fictional coffee brand the docs use. */
const SAMPLE_SCHEMA = JSON.stringify(
  {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Organization',
        name: 'Brewline Coffee',
        url: 'https://www.example.com/',
        logo: 'https://www.example.com/logo.png',
        sameAs: [
          'https://www.linkedin.com/company/your-page',
          'https://www.instagram.com/your-page',
        ],
      },
      {
        '@type': 'FAQPage',
        mainEntity: [
          ['How long does delivery take?', 'Two to three working days.'],
          ['Can I pause my subscription?', 'Yes, at any time from your account.'],
        ].map(([name, text]) => ({
          '@type': 'Question',
          name,
          acceptedAnswer: { '@type': 'Answer', text },
        })),
      },
    ],
  },
  null,
  2,
);

const HAND_RULES = ['facts', 'html', 'pages', 'writing', 'pricing', 'faq', 'controls'];

const siteBuilderPage = (b) =>
  page(
    front(
      `AI search kit for ${b.name}`,
      `A checklist of ${b.name} settings and page rules that make a site ready for AI search.`,
    ),
    `Go through this checklist once when you set the site up, and again for each new page. It follows the rules [Site Audit](/guides/site-audit) checks. Nothing here connects to your ${b.name} account.`,
    '',
    b.intro ? [b.intro, ''] : null,
    '## Settings',
    '',
    Object.entries(SETTINGS)
      .filter(([key]) => b.settings[key])
      .map(([key, title]) => {
        const { text, source } = b.settings[key];
        return `- [ ] **${title}.** ${mdx(text)} ([source](${source}))`;
      }),
    '',
    b.pasteSchema
      ? [
          '## Structured data to paste',
          '',
          'For the home page. Replace every value with your own, use at least two of your official profiles, and keep only questions that are also on the page. Google no longer shows FAQ results in Search ([source](https://developers.google.com/search/updates)); the block still labels the questions and answers for other readers.',
          '',
          '```html',
          `<script type="application/ld+json">`,
          SAMPLE_SCHEMA,
          '</script>',
          '```',
          '',
        ]
      : null,
    '## On every public page',
    '',
    RULES.filter((r) => HAND_RULES.includes(r.id)).flatMap((r) => [
      `**${r.title}**`,
      '',
      r.text.filter((t) => typeof t === 'string').map((t) => `- [ ] ${mdx(t)}`),
      '',
    ]),
    renderingSection(b),
    limitsSection(b.name, b),
    checkSection(b.note),
  );

const overviewPage = () =>
  page(
    front(
      'AI search kit for site builders',
      'Free instructions that make a site built with Lovable, v0, Bolt, Cursor, Webflow and others ready for AI search from the start.',
    ),
    'AI assistants can only use what they can read on your site. The kit is a set of ready instructions that build that in from the start: paste them into your AI builder or coding agent, or follow the checklist for your site builder. It is free, needs no Ansvisor account and connects to nothing.',
    '',
    '## Pick your builder',
    '',
    '| You build with | You get |',
    '|---|---|',
    AI_BUILDERS.map((b) => `| [${b.name}](/guides/ai-search-kit/${b.id}) | A prompt to paste |`),
    `| [${CODING_AGENTS.map(label).join(', ')}](/guides/ai-search-kit/coding-agents) | A rules file or a skill |`,
    SITE_BUILDERS.map(
      (b) => `| [${b.name}](/guides/ai-search-kit/${b.id}) | A settings checklist |`,
    ),
    '',
    '## What it covers',
    '',
    RULES.map((r) => `- **${r.title}**`),
    '',
    "Each rule answers checks in [Site Audit](/guides/site-audit) or the agent readiness check, with the same numbers. What depends on your own story, such as a customer result or an author's background, is left to you: an instruction to add it would invite made-up text.",
    '',
    '## Why the text must be in the HTML',
    '',
    'Some builders send an almost empty page and let the browser build it with JavaScript. Google Search runs JavaScript, but says not all bots can ([source](https://developers.google.com/search/docs/crawling-indexing/javascript/javascript-seo-basics)), and OpenAI, Anthropic and Perplexity do not say in their crawler documentation that theirs do. A bot that does not run it sees an empty page. Each page of the kit says what its builder sends.',
    '',
    checkSection(),
  );

// ─── The files ───────────────────────────────────────────────────────────────

const triedText = (b) => b.tried ?? 'Not tried on a live site yet';

/** The README, with its table of versions between the two markers rewritten. */
function readmeText() {
  const table = lines(
    '| Version | Kind | Docs page | Tried on |',
    '|---|---|---|---|',
    [
      ...AI_BUILDERS.map((b) => [b, 'Prompt', b.id]),
      ...CODING_AGENTS.map((b) => [b, 'Rules file, skill', 'coding-agents']),
      ...SITE_BUILDERS.map((b) => [b, 'Checklist', b.id]),
    ].map(
      ([b, kind, doc]) =>
        `| ${label(b)} | ${kind} | [${doc}](../${DOCS}/${doc}.mdx) | ${triedText(b)} |`,
    ),
  ).join('\n');
  return readFileSync(path.join(REPO, README), 'utf8').replace(
    /(<!-- versions -->\n)[\s\S]*?(\n<!-- \/versions -->)/,
    (_, open, close) => `${open}${table}${close}`,
  );
}

/** Every generated file, by its path in the repo. */
export function kitFiles() {
  return new Map([
    [`${DOCS}/overview.mdx`, overviewPage()],
    ...AI_BUILDERS.map((b) => [`${DOCS}/${b.id}.mdx`, aiBuilderPage(b)]),
    [`${DOCS}/coding-agents.mdx`, codingAgentsPage()],
    ...SITE_BUILDERS.map((b) => [`${DOCS}/${b.id}.mdx`, siteBuilderPage(b)]),
    ...AI_BUILDERS.map((b) => [`${FILES}/${b.id}.txt`, `${promptFor(b)}\n`]),
    ...AI_BUILDERS.map((b) => [`${APP_FILES}/${b.id}.txt`, `${promptFor(b)}\n`]),
    ...CODING_AGENTS.map((c) => [`${FILES}/${fileOf(c)}`, rulesFileFor(c)]),
    [`skills/${SKILL}/SKILL.md`, skillFile()],
    [README, readmeText()],
  ]);
}

/** What differs on disk: files to write, and old ones the kit no longer makes. */
export function outOfDate() {
  const files = kitFiles();
  const stale = [...files].filter(([file, text]) => {
    const full = path.join(REPO, file);
    return !existsSync(full) || readFileSync(full, 'utf8') !== text;
  });
  const extra = [DOCS, FILES, APP_FILES]
    .filter((dir) => existsSync(path.join(REPO, dir)))
    .flatMap((dir) => readdirSync(path.join(REPO, dir)).map((name) => `${dir}/${name}`))
    .filter((file) => !files.has(file) && !file.endsWith('.DS_Store'));
  return { stale: stale.map(([file]) => file), extra };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { stale, extra } = outOfDate();
  if (process.argv.includes('--check')) {
    for (const file of stale) console.error(`Out of date: ${file}`);
    for (const file of extra) console.error(`Not made by the kit: ${file}`);
    if (stale.length || extra.length) {
      console.error('Run: node builder-kit/generate.mjs');
      process.exitCode = 1;
    }
  } else {
    const files = kitFiles();
    for (const file of stale) {
      const full = path.join(REPO, file);
      mkdirSync(path.dirname(full), { recursive: true });
      writeFileSync(full, files.get(file));
      console.log(`Wrote ${file}`);
    }
    for (const file of extra) console.log(`Not made by the kit, delete it: ${file}`);
  }
}
