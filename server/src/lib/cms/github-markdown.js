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

/** A character as a reference: it shows as the character, and Markdown takes it for punctuation. */
const reference = (char) => `&#${char.codePointAt(0)};`;

/** Each line's first characters, so they don't start a heading, a list or a quote. */
function escapeLineStarts(text, { mdx }) {
  let out = text.replace(/^(\s*)([#+=-])/gm, '$1\\$2').replace(/^(\s*\d+)([.)])/gm, '$1\\$2');
  // An MDX paragraph starting import/export is code: its first letter as a reference.
  if (mdx)
    out = out.replace(
      /^(\s*)(i(?=mport\b)|e(?=xport\b))/gm,
      (_, space, letter) => space + reference(letter),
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

/** What goes around bold, italic and struck text. */
const MARKS = new Map([
  ['strong', '**'],
  ['b', '**'],
  ['em', '_'],
  ['i', '_'],
  ['del', '~~'],
  ['s', '~~'],
]);

/**
 * Whether marks with no space around them read as marks. Between two letters a
 * lone ** or ~~ does; an underscore doesn't, nor two marks together, nor a mark
 * with a bracket or a quote inside it ("**가격(월)**은"). A symbol (€, an emoji)
 * is a letter to some readers only, so inside a mark it doesn't count as one.
 */
function marksWork(before, closing, opening, after) {
  if (!closing && !opening) return true;
  if (!/^(\*\*|~~)$/.test(closing + opening)) return false;
  return closing ? /[^\s\p{P}\p{S}]$/u.test(before) : /^[^\s\p{P}\p{S}]/u.test(after);
}

/** What a reader knows a web address by, and a web or mail address: as a reference, it isn't linked. */
const WEB_ADDRESS = /:(?=\/\/)|(?<=www)\./gi;
const ADDRESS = /@|:(?=\/\/)|(?<=www)\./gi;

/**
 * A text with its first or last letter as a reference, so the mark next to it
 * works. An address there isn't linked then: the link would be to a part of it.
 */
const startWithReference = (text) =>
  text.replace(/^[^\s\p{P}$+<=>^`|~]\S*/u, (word) =>
    word.replace(/^./su, reference).replace(ADDRESS, reference),
  );
const endWithReference = (text) =>
  text.replace(/(?<!\S)\S*[^\s\p{P}$+<=>^`|~]$/u, (word) =>
    word.replace(/.$/su, reference).replace(ADDRESS, reference),
  );

/**
 * What a line holds (text, code, or Markdown already), written as Markdown: the
 * spaces around each piece are pieces of their own, to go outside its marks.
 */
function writePieces(pieces, opts) {
  const whole = [];
  for (const piece of pieces) {
    const last = whole.at(-1);
    const goesOn = last?.kind === piece.kind && String(last.marks) === String(piece.marks);
    // Text or code that goes on in the next piece is one: the backticks of two code spans side by
    // side would run together.
    if (goesOn && piece.kind !== 'markdown') last.text += piece.text;
    else if (piece.text) whole.push({ ...piece });
  }
  const write = {
    text: (text) => escapeText(text.replace(/\s+/g, ' '), opts),
    code: (text) => codeSpan(text.replace(/\s+/g, ' ')),
    markdown: String,
  };
  return whole.flatMap(({ kind, text, marks }) => {
    const markdown = write[kind](text);
    const words = markdown.trim();
    const at = markdown.indexOf(words);
    return [markdown.slice(0, at), words, markdown.slice(at + words.length)]
      .filter(Boolean)
      .map((part) => ({ kind, text: part, marks }));
  });
}

/**
 * A line's written pieces with their marks (outermost first) around them. No
 * space ends up inside a mark: "**Note: **This" shows its asterisks.
 */
function joinPieces(pieces) {
  const out = [];
  const open = [];
  let closing = '';
  let space = '';
  const gap = () => {
    const breaks = space.split('\n').length - 1;
    if (breaks) return breaks > 1 ? '\n\n' : '  \n';
    return space && ' ';
  };
  for (const { kind, text, marks } of pieces) {
    while (open.some((mark, i) => mark !== marks[i])) closing += open.pop();
    if (!text.trim()) {
      space += text;
      continue;
    }
    const between = gap();
    // An empty line ends the paragraph, and with it every mark.
    if (between === '\n\n') while (open.length) closing += open.pop();
    const added = marks.slice(open.length);
    const opening = added.join('');
    const before = closing + between + opening;
    const last = out.at(-1);
    const broken = last && !between && !marksWork(last.text, closing, opening, text);
    // The letter before the marks. Alone in marks of its own it also comes right after those, so the
    // letter before them goes with it.
    for (let i = out.length - 1; broken && opening && i >= 0; i -= 1) {
      const alone = /^.$/su.test(out[i].text) && /^[*_~]+$/.test(out[i].before);
      out[i].text = endWithReference(out[i].text);
      if (!alone) break;
    }
    // Readers link a web address with all that follows up to a space, marks too, but without a last
    // dot or the like.
    if (last?.kind === 'text' && before && !between && !/^[?!.,:'")]*(\s|$)/.test(text)) {
      last.text = last.text.replace(/(?<!\S)\S+$/, (word) => word.replace(WEB_ADDRESS, reference));
    }
    // Right before a link, an exclamation mark would make it an image.
    if (last && !before && text.startsWith('[')) last.text = last.text.replace(/!$/, '\\!');
    out.push({ kind, before, text: broken && closing ? startWithReference(text) : text });
    open.push(...added);
    closing = '';
    space = '';
  }
  return out.map((o) => o.before + o.text).join('') + closing + open.reverse().join('') + gap();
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
  'dl',
]);
/** Tags to look inside for blocks. */
const WRAPPERS = new Set([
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
]);

/**
 * The page's HTML as Markdown: headings, paragraphs, lists, quotes, code,
 * tables, links and images; anything else as its text.
 */
export function htmlToMarkdown(html, { mdx = false } = {}) {
  const $ = cheerio.load(String(html ?? ''), null, false);
  const opts = { mdx };

  /** What a line holds, each piece with the marks around it. */
  const piecesOf = (nodes, marks = [], out = []) => {
    for (const node of nodes) {
      if (node.type === 'text') {
        out.push({ kind: 'text', text: node.data, marks });
        continue;
      }
      if (node.type !== 'tag') continue;
      const tag = node.name.toLowerCase();
      if (SKIP.has(tag)) continue;
      const $n = $(node);
      const inner = (around = marks) => piecesOf(node.children ?? [], around, out);
      if (MARKS.has(tag)) {
        const mark = MARKS.get(tag);
        inner(marks.includes(mark) ? marks : [...marks, mark]);
        continue;
      }
      switch (tag) {
        case 'br':
          out.push({ kind: 'markdown', text: '\n', marks });
          break;
        case 'code':
          out.push({ kind: 'code', text: $n.text(), marks });
          break;
        case 'a': {
          const href = safeUrl($n.attr('href'));
          if (!href) {
            inner();
            break;
          }
          // An empty line would end the link's paragraph.
          const link = (words) => `[${words.replace(/\n\n/g, '  \n')}](${href})`;
          const label = inline(node.children ?? []);
          out.push({ kind: 'markdown', text: label.replace(/\S(?:[\s\S]*\S)?/, link), marks });
          break;
        }
        case 'img': {
          const src = safeUrl($n.attr('src'));
          const alt = escapeText(($n.attr('alt') ?? '').replace(/\s+/g, ' '), opts);
          if (src) out.push({ kind: 'markdown', text: `![${alt}](${src})`, marks });
          break;
        }
        default: {
          // A block in a line of text (a list in a table's cell): its words stay apart.
          const edge = {
            kind: 'text',
            text: BLOCKS.has(tag) || WRAPPERS.has(tag) ? ' ' : '',
            marks,
          };
          out.push(edge);
          inner();
          out.push(edge);
        }
      }
    }
    return out;
  };

  const inline = (nodes, marks) => joinPieces(writePieces(piecesOf(nodes, marks), opts));
  const paragraph = (nodes, marks) => escapeLineStarts(inline(nodes, marks).trim(), opts);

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

  /**
   * A list. What an item holds after its text (a list, code, a second
   * paragraph) is indented to where the text starts: any less and it ends the
   * item, and the numbers start over.
   */
  const listOf = (node) => {
    const items = [];
    for (const child of node.children ?? []) {
      if (child.type === 'comment' || (child.type === 'text' && !child.data.trim())) continue;
      // A list right inside a list, in no item of it, shows under the item before.
      if (child.name === 'li' || !items.length) items.push([]);
      blocks([child], items.at(-1));
    }
    const ordered = node.name.toLowerCase() === 'ol';
    const start = Number.parseInt($(node).attr('start'), 10);
    // A number has nine digits at most.
    const first = start >= 0 && start + items.length <= 1e9 ? start : 1;
    let between = '\n';
    const lines = items.map((inside, i) => {
      // Only a list of bullets, or one from 1, can start right under the text.
      const tight = inside.length < 2 || (inside.length === 2 && /^(-|1\.) /.test(inside[1]));
      if (!tight) between = '\n\n';
      const marker = ordered ? `${first + i}. ` : '- ';
      // Some readers end the list at an item with nothing in it.
      const text = inside.join(tight ? '\n' : '\n\n') || '&nbsp;';
      return marker + text.replace(/\n(?=[^\n])/g, `\n${' '.repeat(marker.length)}`);
    });
    return lines.join(between);
  };

  const blocks = (nodes, out = []) => {
    let run = [];
    const flush = () => {
      // An image in a line of text stays in it. With no text there, each is a paragraph of its own.
      const inText = $(run).text().trim();
      const lines = [[]];
      for (const node of run) {
        if (node.name === 'img' && !inText) lines.push([node], []);
        else lines.at(-1).push(node);
      }
      for (const line of lines) {
        const text = paragraph(line);
        if (text) out.push(text);
      }
      run = [];
    };
    for (const node of nodes) {
      if (node.type !== 'text' && node.type !== 'tag') continue;
      const tag = node.name?.toLowerCase();
      if (!BLOCKS.has(tag) && !WRAPPERS.has(tag)) {
        run.push(node);
        continue;
      }
      flush();
      const $n = $(node);
      if (/^h[1-6]$/.test(tag)) {
        const text = inline(node.children ?? [])
          .replace(/\s+/g, ' ')
          .trim();
        if (text) out.push(`${'#'.repeat(Number(tag[1]))} ${text}`);
      } else if (tag === 'p') {
        const text = paragraph(node.children ?? []);
        if (text) out.push(text);
      } else if (tag === 'ul' || tag === 'ol') {
        const text = listOf(node);
        if (text) out.push(text);
      } else if (tag === 'pre') {
        const code = $n.text().replace(/\r\n?/g, '\n').replace(/\n$/, '');
        const lang = ($n.find('code').attr('class') ?? '').match(/language-([\w+-]+)/)?.[1] ?? '';
        const longest = Math.max(2, ...(code.match(/`+/g) ?? []).map((s) => s.length));
        const fence = '`'.repeat(longest + 1);
        out.push(`${fence}${lang}\n${code}\n${fence}`);
      } else if (tag === 'blockquote') {
        const inner = blocks(node.children ?? []).join('\n\n');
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
      } else if (tag === 'figcaption') {
        const text = paragraph(node.children ?? [], ['_']);
        if (text) out.push(text);
      } else if (tag === 'dl') {
        const text = $n
          .children('dt,dd')
          .toArray()
          .map((d) => paragraph(d.children ?? [], d.name === 'dt' ? ['**'] : []))
          .filter(Boolean)
          .join('  \n');
        if (text) out.push(text);
      } else if (!SKIP.has(tag)) {
        blocks(node.children ?? [], out);
      }
    }
    flush();
    return out;
  };

  return blocks($.root().contents().toArray()).join('\n\n').trim();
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
