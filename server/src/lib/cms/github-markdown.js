import * as cheerio from 'cheerio';
import { z } from 'zod';

/**
 * A page as a Markdown file for a GitHub repository (Send to CMS #3473;
 * 00695): where it goes (folder and file name), its front matter, and its
 * body turned from the page's HTML into Markdown. Pure: tested without a
 * network.
 *
 * Safe for the repository it goes to:
 *   - a path stays inside the folder picked, ends in .md or .mdx, and never
 *     goes into a hidden folder (.github/ holds a repository's workflows);
 *   - front matter values are quoted YAML strings, so a title can't add a key;
 *   - the body has no raw HTML, and in an .mdx file nothing MDX would run
 *     (import/export, {expressions}, JSX): the page can't run code in the
 *     site's build. Its JSON-LD and scripts stay out.
 */

/** Frameworks the card offers, and what each puts where. */
export const FRAMEWORKS = {
  astro: {
    folder: 'src/content/blog',
    fileName: '{slug}.md',
    keys: {
      title: 'title',
      description: 'description',
      date: 'pubDate',
      author: 'author',
      slug: '',
    },
  },
  hugo: {
    folder: 'content/posts',
    fileName: '{slug}.md',
    keys: {
      title: 'title',
      description: 'description',
      date: 'date',
      author: 'author',
      slug: 'slug',
    },
  },
  nextjs: {
    folder: 'content/blog',
    fileName: '{slug}.mdx',
    keys: { title: 'title', description: 'description', date: 'date', author: 'author', slug: '' },
  },
  docusaurus: {
    folder: 'blog',
    fileName: '{date}-{slug}.md',
    keys: {
      title: 'title',
      description: 'description',
      date: 'date',
      author: 'authors',
      slug: 'slug',
    },
  },
  jekyll: {
    folder: '_posts',
    fileName: '{date}-{slug}.md',
    keys: { title: 'title', description: 'description', date: 'date', author: 'author', slug: '' },
  },
  other: {
    folder: 'content',
    fileName: '{slug}.md',
    keys: {
      title: 'title',
      description: 'description',
      date: 'date',
      author: 'author',
      slug: 'slug',
    },
  },
};

/** A front matter key: a plain YAML name, or '' to leave that field out. */
const key = z
  .string()
  .trim()
  .max(40)
  .regex(/^(?:[A-Za-z_][A-Za-z0-9_-]*)?$/);

/** Where pages go, as Settings › Integrations keeps it (brand_cms_connections.field_map). */
export const githubSettings = z.object({
  framework: z.enum(Object.keys(FRAMEWORKS)),
  branch: z
    .string()
    .trim()
    .min(1)
    .max(200)
    // A git ref name: no control characters, as git refuses them.
    // eslint-disable-next-line no-control-regex
    .regex(/^(?!\/|.*(?:\/\/|\.\.|@\{|\\|\/$|\.lock$|\.$))[^\s~^:?*[\]\x00-\x1f\x7f]+$/),
  folder: z.string().trim().max(200),
  fileName: z.string().trim().min(1).max(120),
  liveUrl: z.string().trim().min(1).max(500),
  keys: z.object({ title: key, description: key, date: key, author: key, slug: key }),
});

/** The defaults for a new connection: its default branch, the framework's paths, the brand's site. */
export function defaultSettings({ branch, domain = null, framework = 'astro' }) {
  const preset = FRAMEWORKS[framework];
  const site = domain ? `https://${domain}` : 'https://example.com';
  return {
    framework,
    branch,
    folder: preset.folder,
    fileName: preset.fileName,
    liveUrl: `${site}/blog/{slug}`,
    keys: { ...preset.keys },
  };
}

const TOKENS = /\{(slug|date|year|month)\}/g;

/** The tokens filled in: {slug}, {date} (YYYY-MM-DD), {year}, {month}. */
function fill(pattern, { slug, date }) {
  const [year, month] = date.split('-');
  return pattern.replace(TOKENS, (_, t) => ({ slug, date, year, month })[t]);
}

/** A path segment that's safe: no hidden folder, no '..', letters, digits and . _ - only. */
const SEGMENT = /^(?!\.)[\p{L}\p{N}._-]{1,100}$/u;

/**
 * Why a folder and file name can't be used, or null. Checked when they're
 * saved (with a sample page) and again on every send.
 */
export function pathProblem(settings) {
  const { folder, fileName, liveUrl } = settings;
  if (!/\{slug\}/.test(`${folder}/${fileName}`)) {
    return 'Put {slug} in the file name (or the folder), so each page gets a file of its own.';
  }
  if (!/\.mdx?$/i.test(fileName)) return 'The file name ends in .md or .mdx.';
  if (fileName.includes('/')) return 'Put folders in Folder, not in the file name.';
  try {
    pathOf(settings, { slug: 'a-page', date: '2027-01-12' });
  } catch (err) {
    return err.message;
  }
  try {
    liveUrlOf(liveUrl, { slug: 'a-page', date: '2027-01-12' });
  } catch (err) {
    return err.message;
  }
  return null;
}

/** The file's path in the repository, its tokens filled; throws when it isn't a safe one. */
export function pathOf({ folder, fileName }, { slug, date }) {
  const parts = [
    ...String(folder ?? '')
      .split('/')
      .filter((p) => p !== ''),
    fileName,
  ].map((p) => fill(p, { slug, date }));
  if (String(folder ?? '').startsWith('/') || String(folder ?? '').includes('\\')) {
    throw new Error('The folder is a path inside the repository, like src/content/blog.');
  }
  for (const part of parts) {
    if (!SEGMENT.test(part)) {
      throw new Error(
        'Folder and file name take letters, digits, . _ and - only, and no folder starting with a dot.',
      );
    }
  }
  const path = parts.join('/');
  if (path.length > 400) throw new Error('That path is too long.');
  return path;
}

/** The page's address on the site once merged, its tokens filled; throws when it isn't https. */
export function liveUrlOf(pattern, { slug, date }) {
  const text = fill(String(pattern ?? ''), { slug, date });
  let url;
  try {
    url = new URL(text);
  } catch {
    throw new Error('The live address is a web address, like https://acme.com/blog/{slug}.');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new Error('The live address is a web address, like https://acme.com/blog/{slug}.');
  }
  return url.toString();
}

/** A YAML string: JSON's double-quoted form is one, so nothing in it starts a key or a block. */
const yamlString = (value) => JSON.stringify(String(value));

/**
 * The front matter: each field under the key the brand picked, or left out
 * when its key (or its value) is empty.
 */
export function frontMatter(keys, fields) {
  const lines = [];
  for (const field of ['title', 'description', 'date', 'author', 'slug']) {
    const name = keys?.[field];
    const value = fields[field];
    if (!name || value == null || String(value).trim() === '') continue;
    lines.push(`${name}: ${yamlString(String(value).trim())}`);
  }
  return `---\n${lines.join('\n')}\n---\n`;
}

/** Text as Markdown reads it literally: its marks escaped, no HTML, and nothing MDX runs. */
function escapeText(text, { mdx }) {
  let out = text
    .replace(/\\/g, '\\\\')
    .replace(/([*_`[\]|~])/g, '\\$1')
    // Only an & that would read as an entity: "Tom & Jerry" stays as it is.
    .replace(/&(?=#?[A-Za-z0-9]+;)/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  if (mdx) out = out.replace(/([{}])/g, '\\$1');
  return out;
}

/** A block's first characters, so they don't start a heading, a list or a quote. */
function escapeBlockStart(text, { mdx }) {
  let out = text.replace(/^(\s*)([#+=-])/, '$1\\$2').replace(/^(\s*\d+)([.)])/, '$1\\$2');
  // An MDX paragraph starting import/export is code: its first letter as a character reference.
  if (mdx)
    out = out.replace(/^(\s*)(i)(mport\b)|^(\s*)(e)(xport\b)/, (m, a, b, c, d, e, f) =>
      a !== undefined ? `${a}&#${b.charCodeAt(0)};${c}` : `${d}&#${e.charCodeAt(0)};${f}`,
    );
  return out;
}

/** A link or image address that's safe to keep: http(s), mailto, a path or an anchor. */
function safeUrl(href) {
  const value = String(href ?? '').trim();
  if (!value) return null;
  if (/^(https?:|mailto:)/i.test(value) || /^[/#?]/.test(value)) {
    return value.replace(/\s/g, '%20').replace(/\(/g, '%28').replace(/\)/g, '%29');
  }
  return null;
}

/** A code span: fenced with one backtick more than the longest run inside. */
function codeSpan(text) {
  const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map((s) => s.length));
  const fence = '`'.repeat(longest + 1);
  const pad = /^`|`$/.test(text) ? ' ' : '';
  return `${fence}${pad}${text}${pad}${fence}`;
}

const SKIP = new Set([
  'script',
  'style',
  'noscript',
  'iframe',
  'template',
  'svg',
  'form',
  'button',
  'input',
  'head',
]);
const BLOCKS = new Set([
  'p',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'ul',
  'ol',
  'pre',
  'blockquote',
  'table',
  'hr',
  'figure',
  'img',
  'dl',
]);

/**
 * The page's HTML as Markdown: headings, paragraphs, lists, quotes, code,
 * tables, links and images; anything else as its text.
 */
export function htmlToMarkdown(html, { mdx = false } = {}) {
  const $ = cheerio.load(String(html ?? ''), null, false);
  const opts = { mdx };

  const inline = (nodes) => {
    let out = '';
    for (const node of nodes) {
      if (node.type === 'text') {
        out += escapeText(node.data.replace(/\s+/g, ' '), opts);
        continue;
      }
      if (node.type !== 'tag') continue;
      const tag = node.name.toLowerCase();
      if (SKIP.has(tag)) continue;
      const $n = $(node);
      const inner = () => inline(node.children ?? []);
      switch (tag) {
        case 'br':
          out += '  \n';
          break;
        case 'strong':
        case 'b': {
          const t = inner().trim();
          if (t) out += `**${t}**`;
          break;
        }
        case 'em':
        case 'i': {
          const t = inner().trim();
          if (t) out += `_${t}_`;
          break;
        }
        case 'del':
        case 's': {
          const t = inner().trim();
          if (t) out += `~~${t}~~`;
          break;
        }
        case 'code':
          out += codeSpan($n.text());
          break;
        case 'a': {
          const t = inner().trim();
          const href = safeUrl($n.attr('href'));
          out += href && t ? `[${t}](${href})` : t;
          break;
        }
        case 'img': {
          const src = safeUrl($n.attr('src'));
          if (src) out += `![${escapeText($n.attr('alt') ?? '', opts)}](${src})`;
          break;
        }
        default:
          out += inner();
      }
    }
    return out;
  };

  const tableOf = (node) => {
    const rows = $(node)
      .find('tr')
      .toArray()
      .map((tr) =>
        $(tr)
          .children('th,td')
          .toArray()
          .map((cell) =>
            inline(cell.children ?? [])
              .replace(/\n+/g, ' ')
              .trim(),
          ),
      )
      .filter((r) => r.length);
    if (!rows.length) return '';
    const width = Math.max(...rows.map((r) => r.length));
    const line = (r) => `| ${Array.from({ length: width }, (_, i) => r[i] ?? '').join(' | ')} |`;
    return [
      line(rows[0]),
      `| ${Array(width).fill('---').join(' | ')} |`,
      ...rows.slice(1).map(line),
    ].join('\n');
  };

  const listOf = (node, depth) => {
    const ordered = node.name.toLowerCase() === 'ol';
    const items = $(node).children('li').toArray();
    return items
      .map((li, i) => {
        const marker = ordered ? `${i + 1}.` : '-';
        const indent = '  '.repeat(depth);
        const own = [];
        const nested = [];
        for (const child of li.children ?? []) {
          if (child.type === 'tag' && ['ul', 'ol'].includes(child.name.toLowerCase())) {
            nested.push(listOf(child, depth + 1));
          } else if (child.type === 'tag' && child.name.toLowerCase() === 'p') {
            own.push(inline(child.children ?? []));
          } else {
            own.push(inline([child]));
          }
        }
        const text = escapeBlockStart(own.join(' ').replace(/\s+/g, ' ').trim(), opts);
        return [`${indent}${marker} ${text}`, ...nested].join('\n');
      })
      .join('\n');
  };

  const blocks = (nodes) => {
    const out = [];
    let run = [];
    const flush = () => {
      const text = inline(run)
        .replace(/[ \t]+\n/g, '  \n')
        .trim();
      if (text) out.push(escapeBlockStart(text, opts));
      run = [];
    };
    for (const node of nodes) {
      if (
        node.type === 'text' ||
        (node.type === 'tag' &&
          !BLOCKS.has(node.name.toLowerCase()) &&
          ![
            'div',
            'section',
            'article',
            'main',
            'header',
            'footer',
            'aside',
            'figcaption',
            'li',
            'tbody',
            'thead',
          ].includes(node.name.toLowerCase()))
      ) {
        run.push(node);
        continue;
      }
      flush();
      if (node.type !== 'tag') continue;
      const tag = node.name.toLowerCase();
      const $n = $(node);
      if (/^h[1-6]$/.test(tag)) {
        const text = inline(node.children ?? [])
          .replace(/\s+/g, ' ')
          .trim();
        if (text) out.push(`${'#'.repeat(Number(tag[1]))} ${text}`);
      } else if (tag === 'p') {
        const text = inline(node.children ?? []).trim();
        if (text) out.push(escapeBlockStart(text, opts));
      } else if (tag === 'ul' || tag === 'ol') {
        const text = listOf(node, 0);
        if (text) out.push(text);
      } else if (tag === 'pre') {
        const code = $n.text().replace(/\n$/, '');
        const lang = ($n.find('code').attr('class') ?? '').match(/language-([\w+-]+)/)?.[1] ?? '';
        const longest = Math.max(2, ...(code.match(/`+/g) ?? []).map((s) => s.length));
        const fence = '`'.repeat(longest + 1);
        out.push(`${fence}${lang}\n${code}\n${fence}`);
      } else if (tag === 'blockquote') {
        const inner = blocks(node.children ?? []);
        if (inner)
          out.push(
            inner
              .split('\n')
              .map((l) => (l ? `> ${l}` : '>'))
              .join('\n'),
          );
      } else if (tag === 'table') {
        const text = tableOf(node);
        if (text) out.push(text);
      } else if (tag === 'hr') {
        out.push('---');
      } else if (tag === 'img') {
        const text = inline([node]);
        if (text) out.push(text);
      } else if (tag === 'figure') {
        const inner = blocks(node.children ?? []);
        if (inner) out.push(inner);
      } else if (tag === 'figcaption') {
        const text = inline(node.children ?? []).trim();
        if (text) out.push(`_${text}_`);
      } else if (tag === 'dl') {
        const text = $n
          .children('dt,dd')
          .toArray()
          .map((d) =>
            d.name === 'dt'
              ? `**${inline(d.children ?? []).trim()}**`
              : inline(d.children ?? []).trim(),
          )
          .filter(Boolean)
          .join('  \n');
        if (text) out.push(text);
      } else if (!SKIP.has(tag)) {
        const inner = blocks(node.children ?? []);
        if (inner) out.push(inner);
      }
    }
    flush();
    return out.join('\n\n');
  };

  return blocks($.root().contents().toArray()).trim();
}

/**
 * The page as a file: its front matter, then its body.
 *
 * @param {{ title: string, metaDescription?: string, author?: string|null, slug: string }} page
 * @param {{ keys: object }} settings
 * @param {{ html: string, date: string, mdx: boolean }} input
 */
export function pageFile(page, settings, { html, date, mdx }) {
  const head = frontMatter(settings.keys, {
    title: page.title,
    description: page.metaDescription,
    date,
    author: page.author,
    slug: page.slug,
  });
  const body = htmlToMarkdown(html, { mdx });
  return `${head}\n${body}\n`;
}
