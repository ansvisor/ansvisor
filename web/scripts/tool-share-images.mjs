/**
 * Draws the free public tools' share images (1200×630, one per tool) into
 * public/og/tools: `node scripts/tool-share-images.mjs`. Run it after adding a
 * tool or changing a name here, and commit the pictures.
 *
 * The look is app/opengraph-image.tsx's: warm neutrals, Geist (next/og's own
 * font) and the clover. The names are English for every language, and the
 * sites and numbers are made up.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { ImageResponse } from 'next/og.js';

const ROOT = path.resolve(import.meta.dirname, '../public');
const CREAM = '#F0EEEA';
const INK = '#1C1A17';
const SECONDARY = '#464442';
const GOLD = '#E3B66A';
const LINE = '#DDD9D2';
const RED = '#C8553D';

const box = (style, ...children) => ({
  type: 'div',
  props: { style: { display: 'flex', ...style }, children },
});
const row = (style, ...children) => box({ alignItems: 'center', ...style }, ...children);
const column = (style, ...children) => box({ flexDirection: 'column', ...style }, ...children);

const card = (...children) =>
  column(
    {
      width: 430,
      padding: '30px 34px',
      gap: 20,
      background: '#FFFFFF',
      border: `2px solid ${LINE}`,
      borderRadius: 28,
      fontSize: 25,
    },
    ...children,
  );
const bar = (share, color) =>
  box(
    { flex: 1, height: 14, borderRadius: 7, background: CREAM },
    box({ width: `${share}%`, height: 14, borderRadius: 7, background: color }),
  );
const levels = (done, of = 5) =>
  row(
    { gap: 8 },
    ...Array.from({ length: of }, (_, i) =>
      box({ flex: 1, height: 16, borderRadius: 8, background: i < done ? INK : CREAM }),
    ),
  );
const pill = (text, on) =>
  box(
    {
      padding: '4px 16px',
      borderRadius: 99,
      fontSize: 21,
      background: on ? INK : CREAM,
      color: on ? '#FFFFFF' : SECONDARY,
    },
    text,
  );
const between = (left, right) =>
  row({ justifyContent: 'space-between', width: '100%' }, box({}, left), right);

const TOOLS = {
  'agent-readiness': {
    name: 'AI Agent Readiness Checker',
    line: 'See how far AI agents get on your site',
    picture: () =>
      card(
        box({ fontSize: 40, letterSpacing: -1 }, 'Level 3 of 5'),
        levels(3),
        ...['Reachable', 'Findable', 'Readable', 'Usable', 'Buyable'].map((name, i) =>
          row(
            { gap: 16, color: i < 3 ? INK : '#8A857C' },
            box({
              width: 18,
              height: 18,
              borderRadius: 9,
              background: i < 3 ? GOLD : '#FFFFFF',
              border: `3px solid ${i < 3 ? GOLD : LINE}`,
            }),
            name,
          ),
        ),
      ),
  },
  'compare-agent-readiness': {
    name: 'AI Readiness Comparison',
    line: 'Your site next to a competitor’s',
    picture: () =>
      column(
        { gap: 20 },
        ...[
          ['Your site', 4],
          ['Your competitor', 3],
        ].map(([name, level]) =>
          card(
            box({ color: SECONDARY }, name),
            box({ fontSize: 40, letterSpacing: -1 }, `Level ${level} of 5`),
            levels(level),
          ),
        ),
      ),
  },
  'robots-txt-builder': {
    name: 'Robots.txt Builder for AI Bots',
    line: 'Choose which AI bots may read your site',
    picture: () =>
      card(
        ...[
          ['OAI-SearchBot', true],
          ['ChatGPT-User', true],
          ['PerplexityBot', true],
          ['Claude-User', true],
          ['GPTBot', false],
          ['ClaudeBot', false],
        ].map(([bot, on]) => between(bot, pill(on ? 'Allowed' : 'Blocked', on))),
      ),
  },
  'feed-checker': {
    name: 'ChatGPT Product Feed Checker',
    line: 'See what your feed lacks for ChatGPT',
    picture: () =>
      card(
        ...[
          ['title', 'OK'],
          ['price', 'OK'],
          ['image_url', 'OK'],
          ['availability', 'OK'],
          ['seller_name', 'Missing'],
          ['target_countries', 'To fix'],
        ].map(([field, state]) =>
          between(field, box({ color: state === 'OK' ? SECONDARY : RED }, state)),
        ),
      ),
  },
  'ai-bot-log-checker': {
    name: 'AI Bot Log Checker',
    line: 'See which AI bots read your site',
    picture: () =>
      card(
        ...[
          ['ChatGPT-User', 204, INK],
          ['OAI-SearchBot', 134, INK],
          ['GPTBot', 105, INK],
          ['ClaudeBot', 76, INK],
        ].map(([bot, visits, color]) =>
          column(
            { gap: 10 },
            between(bot, box({}, String(visits))),
            row({}, bar(visits / 2.2, color)),
          ),
        ),
        between('Pages with errors', box({ color: RED }, '7')),
      ),
  },
};

const logo = await readFile(path.join(ROOT, 'logo_light_gold.svg'));
const clover = `data:image/svg+xml;base64,${logo.toString('base64')}`;

const page = ({ name, line, picture }) =>
  row(
    {
      width: '100%',
      height: '100%',
      justifyContent: 'space-between',
      padding: '64px 72px',
      background: CREAM,
      color: INK,
    },
    column(
      { width: 580, height: '100%', justifyContent: 'space-between' },
      row(
        { gap: 18, fontSize: 42, letterSpacing: -1.5 },
        { type: 'img', props: { src: clover, width: 68, height: 68 } },
        'Ansvisor',
      ),
      column(
        { gap: 24 },
        box({ fontSize: 72, lineHeight: 1.06, letterSpacing: -3 }, name),
        box({ fontSize: 29, color: SECONDARY }, line),
      ),
      row(
        { gap: 18, fontSize: 27, color: SECONDARY },
        box({ width: 44, height: 6, borderRadius: 3, background: GOLD }),
        'Free, no account needed',
      ),
    ),
    picture(),
  );

const out = path.join(ROOT, 'og/tools');
await mkdir(out, { recursive: true });
for (const [slug, tool] of Object.entries(TOOLS)) {
  const drawn = new ImageResponse(page(tool), { width: 1200, height: 630 });
  const png = await sharp(Buffer.from(await drawn.arrayBuffer()))
    .png({ palette: true, colours: 128, compressionLevel: 9, effort: 10 })
    .toBuffer();
  await writeFile(path.join(out, `${slug}.png`), png);
  console.log(`${slug}.png ${Math.round(png.length / 1024)} KB`);
}
