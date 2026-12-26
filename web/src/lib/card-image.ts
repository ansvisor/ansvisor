import { CARD_IMAGE_AFTER, CARD_IMAGE_BEFORE, CARD_IMAGE_ROWS } from '@/lib/card-image-events';
import { PNG_SCALE, STYLE_PROPS, svgToPngBlob } from '@/lib/chart-export';

/**
 * A dashboard card as a picture (#3892): a copy of the card, off screen, with
 * its title, brand and dates above it and a small footer under it, is laid
 * out by the browser itself, then written into an SVG's `foreignObject` with
 * every colour, size, font and logo inside, and drawn on a canvas. The
 * picture is made in the browser and goes nowhere; only a logo's site name is
 * looked up (/api/brand-logo), as the page itself does to show it.
 */

/**
 * Every `Card` carries it (components/ui/card.tsx); the picture is of the
 * closest one. `data-card="box"` is a plain box around several (a row of
 * figures, CardImageRow): one picture of them all, under the title given.
 */
export const CARD_SELECTOR = '[data-card]';

/**
 * What never goes in the picture: controls, screen-reader text, closed
 * details and what a card marks with `data-card-image="skip"` (a link that
 * only leads somewhere, a help icon). A control that is the card's content
 * (Source classes' tiles) stays with `data-card-image="keep"`, and so do the
 * words of a table's own buttons: a column that sorts, a status to change.
 * A row of choices marked `skip` itself (List or Board) isn't in the heading
 * either. A row that slides sideways goes on more lines with `data-card-image="wrap"`.
 */
const LEFT_OUT = [
  'button',
  'input',
  'select',
  'textarea',
  '[role="tablist"]',
  '[role="tooltip"]',
  '.recharts-tooltip-wrapper',
  'details:not([open])',
  'script',
  'style',
].join(',');
/** Words on the page that nobody sees: for screen readers, or hidden. */
const UNSEEN = '.sr-only, [hidden]';
const SKIP = '[data-card-image="skip"]';
const KEEP = '[data-card-image="keep"]';
/** A row of cards that slides sideways: each is a share of the row's width, so the row never fits. */
const WRAP = '[data-card-image="wrap"]';

/** The widest picture: a table past it is cut rather than drawn unreadably small. */
const MAX_WIDTH = 4000;
/** The most pixels a canvas holds on every browser (iOS Safari's limit). */
const MAX_PIXELS = 16_000_000;
/** A logo is drawn small: this side is sharp at twice the size on screen. */
const LOGO_PIXELS = 256;
const LOGO_TIMEOUT_MS = 6000;

export interface CardPicture {
  /** The card's title when it has no `CardTitle` of its own. */
  title?: string;
  /** Under the title: the brand, the date range, the day. */
  meta: string;
  /** Ansvisor's mark and address at the bottom; false for a white-label workspace. */
  footer: boolean;
  /** A white-label workspace's own logo, as a data URL. */
  logo: string | null;
  /** Under a table cut to its first rows: "Rows 1–20 of 340". The total may be "340+". */
  rows: (start: number, end: number, total: number | string) => string;
}

// ─── What the card says ──────────────────────────────────────────────────────

const words = (el: Element | null | undefined) =>
  (el?.textContent ?? '').replace(/\s+/g, ' ').trim();

/** The card's own title, or ''. */
export function cardTitle(card: Element): string {
  const title = card.querySelector('[data-slot="card-title"]')?.cloneNode(true) as
    | Element
    | undefined;
  // Its help icon, and the help text only screen readers get.
  title?.querySelectorAll(`${UNSEEN}, button, ${SKIP}`).forEach((el) => el.remove());
  return words(title);
}

/** A tab's words, its count apart from its name: "Orders 12". */
const tabWords = (tab: Element) =>
  Array.from(tab.childNodes, (node) =>
    node instanceof Element ? ` ${node.textContent} ` : node.textContent,
  )
    .join('')
    .replace(/\s+/g, ' ')
    .trim();

/** The tabs picked on the card, in order: "Visibility", "Rolling". */
export function pickedTabs(card: Element): string[] {
  const picked = card.querySelectorAll(
    '[role="tablist"] [role="tab"][aria-selected="true"], [role="group"] [aria-pressed="true"], [role="radiogroup"] [role="radio"][aria-checked="true"]',
  );
  return (
    Array.from(picked)
      // Not a tab of a panel that is closed (Citations keeps two in the page).
      .filter(
        (el) =>
          !el.closest(KEEP) &&
          !el.closest('[role="group"], [role="tablist"], [role="radiogroup"]')?.matches(SKIP) &&
          (el.checkVisibility?.() ?? true),
      )
      .map(tabWords)
      .filter(Boolean)
  );
}

/** A plain button in a table that is one of its words, not a `Button` that does something. */
const isTableText = (el: Element) =>
  el.matches('td button:not([data-slot="button"]), th button:not([data-slot="button"])') &&
  words(el) !== '';

/** Takes the controls out of a card's copy, and the wrappers they leave empty. */
export function stripControls(root: Element) {
  const remove = (el: Element) => {
    let parent: Element | null = el.parentElement;
    el.remove();
    // A list item or a row of buttons with nothing left in it leaves a gap; a
    // table's cell holds its column.
    while (
      parent &&
      parent !== root &&
      parent.childElementCount === 0 &&
      !words(parent) &&
      !/^(td|th)$/i.test(parent.tagName)
    ) {
      const up: Element | null = parent.parentElement;
      parent.remove();
      parent = up;
    }
  };
  for (const el of Array.from(root.querySelectorAll(SKIP))) if (root.contains(el)) remove(el);
  // First, so that a button with only these words counts as an icon.
  for (const el of Array.from(root.querySelectorAll(UNSEEN))) {
    if (root.contains(el)) remove(el);
  }
  for (const el of Array.from(root.querySelectorAll(LEFT_OUT))) {
    if (!root.contains(el) || el.closest(KEEP) || isTableText(el)) continue;
    // A search box's magnifier lies over the field, beside it in the page.
    if (el.matches('input')) {
      el.parentElement?.querySelectorAll(':scope > svg.absolute').forEach((icon) => icon.remove());
    }
    remove(el);
  }
  // The initials an avatar shows until its logo is in: the logo is in the picture.
  for (const el of Array.from(root.querySelectorAll('[data-slot="avatar-image"]'))) {
    el.parentElement?.querySelector('[data-slot="avatar-fallback"]')?.remove();
  }
  // A link that is only an icon (open this site).
  for (const el of Array.from(root.querySelectorAll('a'))) if (!words(el)) remove(el);
}

// ─── Logos ───────────────────────────────────────────────────────────────────

/** The site a favicon address is for (lib/favicon.ts), or null for another address. */
export function faviconDomain(url: string): string | null {
  try {
    const { hostname, pathname, searchParams } = new URL(url, 'http://localhost');
    if (hostname !== 'www.google.com' || pathname !== '/s2/favicons') return null;
    return searchParams.get('domain');
  } catch {
    return null;
  }
}

const logoRoute = (domain: string) => `/api/brand-logo?domain=${encodeURIComponent(domain)}`;

async function readImage(url: string): Promise<string | null> {
  try {
    const response = await fetch(url, {
      // Another site's image is asked for without cookies, and only read when
      // that site allows it.
      credentials: 'same-origin',
      referrerPolicy: 'same-origin',
      signal: AbortSignal.timeout(LOGO_TIMEOUT_MS),
    });
    if (!response.ok) return null;
    const blob = await response.blob();
    if (!blob.type.startsWith('image/')) return null;
    return await toDataUrl(blob);
  } catch {
    return null;
  }
}

function toDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

async function loadImage(src: string): Promise<HTMLImageElement> {
  const image = new Image();
  image.src = src;
  await image.decode();
  return image;
}

/** An image redrawn as a small PNG, in one colour when `tint` is given (a platform's mark). */
async function redraw(src: string, tint?: string): Promise<string | null> {
  try {
    const image = await loadImage(src);
    // An SVG may have no size of its own.
    const width = image.naturalWidth || LOGO_PIXELS;
    const height = image.naturalHeight || LOGO_PIXELS;
    const scale = LOGO_PIXELS / Math.max(width, height);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const context = canvas.getContext('2d');
    if (!context) return null;
    context.imageSmoothingQuality = 'high';
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    if (tint) {
      context.globalCompositeOperation = 'source-in';
      context.fillStyle = tint;
      context.fillRect(0, 0, canvas.width, canvas.height);
    }
    return canvas.toDataURL('image/png');
  } catch {
    return null;
  }
}

/**
 * Reads the picture's images, each address once: ours and data URLs as they
 * are, a favicon through /api/brand-logo (the favicon service lets no page
 * read its images), another site's when that site allows it, then `domain`'s
 * favicon. Null when none could be read.
 */
function imageReader() {
  const read = new Map<string, Promise<string | null>>();
  const one = (url: string) => {
    if (url.startsWith('data:')) return Promise.resolve(url);
    const site = faviconDomain(url);
    const address = site ? logoRoute(site) : url;
    let reading = read.get(address);
    if (!reading) {
      reading = readImage(address);
      read.set(address, reading);
    }
    return reading;
  };
  return async (url: string, domain?: string): Promise<string | null> =>
    (await one(url)) ?? (domain ? await one(logoRoute(domain)) : null);
}

/** The letter drawn for a brand whose logo couldn't be read. */
export function logoInitial(name: string): string {
  return name.match(/[\p{L}\p{N}]/u)?.[0]?.toUpperCase() ?? '';
}

/** The same letter in a chart, in the middle of the white circle under the logo. */
function svgInitial(image: Element, src: string): Element {
  const number = (name: string) => Number(image.getAttribute(name) ?? 0);
  const letter = document.createElementNS('http://www.w3.org/2000/svg', 'text');
  const size = number('height');
  letter.setAttribute('x', String(number('x') + number('width') / 2));
  // Capitals are about 0.72 of the font's size tall.
  letter.setAttribute('y', String(number('y') + size / 2 + size * 0.7 * 0.36));
  letter.setAttribute('text-anchor', 'middle');
  letter.style.fontSize = `${size * 0.7}px`;
  letter.style.fontWeight = '600';
  // The circle is white in both themes (_charts.tsx).
  letter.style.fill = '#1c1917';
  letter.textContent = logoInitial(
    image.getAttribute('data-logo-name') || faviconDomain(src) || '',
  );
  return letter;
}

const urlIn = (value: string) => /url\(\s*(["']?)(.*?)\1\s*\)/.exec(value)?.[2] ?? null;

/** Puts every image of the picture inside it. */
async function inlineImages(root: HTMLElement) {
  const read = imageReader();
  const jobs: Promise<unknown>[] = [];

  for (const img of Array.from(root.querySelectorAll('img'))) {
    const src = img.getAttribute('src') ?? '';
    img.removeAttribute('srcset');
    img.removeAttribute('sizes');
    img.removeAttribute('loading');
    const photo = img.dataset.photoInitial;
    jobs.push(
      (async () => {
        const data = await read(src, img.dataset.logoDomain);
        const png = data && (await redraw(data));
        if (png) {
          img.src = png;
          await img.decode().catch(() => {});
          return;
        }
        if (photo !== undefined) {
          // A shop's photo that only its own site may read: the plate the page shows for none.
          const plate = element('span', 'text-sm font-semibold text-muted-foreground/60', photo);
          img.parentElement?.classList.replace('bg-white', 'bg-muted/50');
          img.replaceWith(plate);
          return;
        }
        const { width, height } = getComputedStyle(img);
        const letter = document.createElement('span');
        letter.className =
          'flex items-center justify-center rounded-[inherit] bg-primary text-xs font-semibold text-primary-foreground';
        letter.style.width = width;
        letter.style.height = height;
        letter.textContent = logoInitial(img.alt || faviconDomain(src) || '');
        img.replaceWith(letter);
      })(),
    );
  }

  for (const image of Array.from(root.querySelectorAll('svg image'))) {
    const src = image.getAttribute('href') ?? image.getAttribute('xlink:href') ?? '';
    jobs.push(
      (async () => {
        const data = src && (await read(src));
        const png = data && (await redraw(data));
        image.removeAttribute('xlink:href');
        if (png) image.setAttribute('href', png);
        else image.replaceWith(svgInitial(image, src));
      })(),
    );
  }

  // Platforms' marks are masks over the text colour, and Safari draws no mask
  // from inside an SVG: each becomes a small picture in that colour.
  for (const el of Array.from(root.querySelectorAll<HTMLElement>('*'))) {
    if (el instanceof SVGElement) continue;
    const style = getComputedStyle(el);
    const mask = urlIn(style.maskImage || style.getPropertyValue('-webkit-mask-image') || '');
    const background = urlIn(style.backgroundImage ?? '');
    if (!mask && !background) continue;
    const tint = mask ? style.backgroundColor : undefined;
    jobs.push(
      (async () => {
        const data = await read((mask ?? background)!);
        const png = data && (await redraw(data, tint));
        el.style.backgroundImage = png ? `url("${png}")` : 'none';
        if (!mask) return;
        el.style.backgroundColor = 'transparent';
        el.style.backgroundPosition = 'center';
        el.style.backgroundRepeat = 'no-repeat';
        el.style.backgroundSize = 'contain';
        el.style.maskImage = 'none';
        el.style.setProperty('-webkit-mask-image', 'none');
      })(),
    );
  }

  await Promise.all(jobs);
}

// ─── Laying the picture out ──────────────────────────────────────────────────

function element(tag: string, className: string, text?: string): HTMLElement {
  const el = document.createElement(tag);
  el.className = className;
  if (text) el.textContent = text;
  return el;
}

const MAX_ROWS = CARD_IMAGE_ROWS;

/** A row of its own, not a group's heading or an open row's details under it. */
const isDataRow = (row: HTMLTableRowElement) =>
  !Array.from(row.cells).some((cell) => cell.colSpan > 1);

/**
 * What says how many rows a table has in all: its pager (table-pager.tsx), or
 * a card's own "50 of 340 pages" line, marked `data-slot="table-count"` with
 * the total in `data-total`. It stands beside the table or a few boxes out,
 * where there is no other table it could be about.
 */
function tableCount(table: HTMLElement, root: HTMLElement): HTMLElement | null {
  for (let box = table.parentElement; box && root.contains(box); box = box.parentElement) {
    if (Array.from(box.querySelectorAll('table')).some((other) => !table.contains(other))) break;
    const count = Array.from(
      box.querySelectorAll<HTMLElement>('[data-slot="table-pager"], [data-slot="table-count"]'),
    ).find((el) => !table.contains(el));
    if (count) return count;
  }
  return null;
}

/**
 * Cuts each long table to its first rows and says under it which they are and
 * of how many.
 */
export function cutLongTables(root: HTMLElement, rowsText: CardPicture['rows']) {
  for (const table of Array.from(root.querySelectorAll('table'))) {
    if (!root.contains(table)) continue;
    // Its own rows, not those of a table inside one of them.
    const rows = Array.from(table.tBodies).flatMap((body) => Array.from(body.rows));
    const data = rows.filter(isDataRow);
    if (data.length <= MAX_ROWS) continue;
    rows.slice(rows.indexOf(data[MAX_ROWS - 1]) + 1).forEach((row) => row.remove());

    const count = tableCount(table, root);
    const start = Number(count?.dataset.start ?? 0);
    const total = count?.dataset.total ?? data.length;
    const text = rowsText(start + 1, start + MAX_ROWS, total);
    if (count?.dataset.slot === 'table-count') {
      count.textContent = text;
      continue;
    }
    const note = element('p', 'px-4 pt-3 text-xs text-muted-foreground tabular-nums', text);
    if (count) count.replaceWith(note);
    else (table.closest('[data-slot="table-container"]') ?? table).after(note);
  }
}

/** The picture's page: the title and what it is about, the card, the footer. */
export function composePicture(card: HTMLElement, picture: CardPicture): HTMLElement {
  // A box has no title of its own: the first inside it is one of its cards'.
  const box = card.dataset.card === 'box';
  const title = (!box && cardTitle(card)) || picture.title || '';
  const heading = [title, ...pickedTabs(card)].filter(Boolean).join(' · ');

  // A table that draws only the rows in sight draws its first ones for the copy.
  card.dispatchEvent(new CustomEvent(CARD_IMAGE_BEFORE));
  const copy = card.cloneNode(true) as HTMLElement;
  card.dispatchEvent(new CustomEvent(CARD_IMAGE_AFTER));
  if (!box) copy.querySelector('[data-slot="card-title"]')?.setAttribute('data-card-image', 'skip');
  cutLongTables(copy, picture.rows);
  stripControls(copy);
  for (const row of Array.from(copy.querySelectorAll<HTMLElement>(WRAP))) {
    Object.assign(row.style, { flexWrap: 'wrap', overflow: 'visible' });
  }
  // The picture is the card: no ring, corners or padding of a card inside it.
  Object.assign(copy.style, {
    margin: '0',
    padding: box ? '0 16px' : '0',
    border: '0',
    borderRadius: '0',
    boxShadow: 'none',
    width: '100%',
    height: 'auto',
    maxWidth: 'none',
    opacity: '1',
  });

  const page = element('div', 'flex flex-col gap-4 bg-card py-5 text-card-foreground');
  page.lang = document.documentElement.lang;

  const head = element('div', 'flex items-start justify-between gap-4 px-4');
  const about = element('div', 'min-w-0');
  about.append(
    element('p', 'text-base leading-snug font-semibold', heading),
    element('p', 'mt-0.5 text-xs text-muted-foreground', picture.meta),
  );
  head.append(about);
  if (picture.logo) {
    const logo = element('img', 'h-8 w-auto max-w-40 shrink-0 object-contain') as HTMLImageElement;
    logo.src = picture.logo;
    head.append(logo);
  }
  page.append(head, copy);

  if (picture.footer) {
    const foot = element(
      'div',
      'mx-4 flex items-center gap-1.5 border-t pt-3 text-xs text-muted-foreground',
    );
    const mark = element('img', 'size-4 shrink-0') as HTMLImageElement;
    mark.src = document.documentElement.classList.contains('dark')
      ? '/logo_dark_gold.svg'
      : '/logo_light_gold.svg';
    foot.append(mark, element('span', '', 'ansvisor.com'));
    page.append(foot);
  }
  return page;
}

const scrolls = (value: string) => value === 'auto' || value === 'scroll';

/** How much wider a column may get for the names it cuts. */
const MAX_NAME_ROOM = 240;

/** A table's names come out whole: nothing in a picture shows the rest of a cut one. */
export function openNames(page: HTMLElement) {
  const room = new Map<HTMLElement, number>();
  for (const el of Array.from(page.querySelectorAll<HTMLElement>('td *, th *'))) {
    if (el instanceof SVGElement || getComputedStyle(el).textOverflow !== 'ellipsis') continue;
    const cut = el.scrollWidth - el.clientWidth;
    const cell = el.closest<HTMLElement>('td, th');
    if (cut <= 0 || !cell || getComputedStyle(cell).maxWidth === 'none') continue;
    room.set(cell, Math.max(room.get(cell) ?? 0, cut + 1));
  }
  const widths = Array.from(room, ([cell, cut]) => ({
    cell,
    width: cell.getBoundingClientRect().width + Math.min(cut, MAX_NAME_ROOM),
  }));
  for (const { cell, width } of widths) {
    cell.style.maxWidth = 'none';
    cell.style.width = `${width}px`;
    cell.style.minWidth = `${width}px`;
  }
}

/**
 * Widens the picture until nothing in it scrolls sideways, and lets what
 * scrolls down open to its full height: a long table comes out whole.
 */
export function fitContent(page: HTMLElement) {
  const boxes = Array.from(page.querySelectorAll<HTMLElement>('*')).filter((el) => {
    if (el instanceof SVGElement) return false;
    const style = getComputedStyle(el);
    return scrolls(style.overflowX) || scrolls(style.overflowY);
  });
  for (const box of boxes) {
    box.style.maxHeight = 'none';
    if (box.scrollHeight > box.clientHeight) box.style.height = 'auto';
  }
  let width = page.getBoundingClientRect().width;
  // A box that is part of the width (a column) grows by its part: a few rounds.
  for (let round = 0; round < 6; round += 1) {
    const missing = Math.max(
      0,
      ...boxes.map((box) =>
        box.clientWidth > 0 ? ((box.scrollWidth - box.clientWidth) * width) / box.clientWidth : 0,
      ),
    );
    if (missing < 1 || width >= MAX_WIDTH) break;
    width = Math.min(MAX_WIDTH, Math.ceil(width + missing));
    page.style.width = `${width}px`;
  }
  // No scrollbar is drawn. Rounded corners still cut what is under them; a box
  // without them, once all of it shows, lets its cards' outlines past its edge.
  for (const box of boxes) {
    const square = (parseFloat(getComputedStyle(box).borderTopLeftRadius) || 0) === 0;
    box.style.overflow =
      square && box.scrollWidth <= box.clientWidth && box.scrollHeight <= box.clientHeight + 1
        ? 'visible'
        : 'hidden';
  }
}

/** Puts the page off screen, in the width and the container the card has on screen. */
function mount(card: HTMLElement, page: HTMLElement): HTMLElement {
  const host = element('div', '');
  host.setAttribute('aria-hidden', 'true');
  host.inert = true;
  Object.assign(host.style, {
    position: 'fixed',
    top: '0',
    left: '-20000px',
    pointerEvents: 'none',
  });
  const width = card.getBoundingClientRect().width;
  // A card may follow its page's container (`@2xl:`), not only the window.
  for (let el = card.parentElement; el; el = el.parentElement) {
    const type = getComputedStyle(el).containerType;
    if (type && type !== 'normal') {
      host.style.containerType = 'inline-size';
      host.style.width = `${el.clientWidth}px`;
      break;
    }
  }
  page.style.width = `${Math.ceil(width)}px`;
  host.append(page);
  document.body.append(host);
  return host;
}

// ─── Writing the picture down ────────────────────────────────────────────────

/** What an element of the page is drawn with, copied as computed. */
const BOX_PROPS = [
  'display',
  'float',
  'clear',
  'z-index',
  'box-sizing',
  'width',
  'height',
  'margin-top',
  'margin-right',
  'margin-bottom',
  'margin-left',
  'padding-top',
  'padding-right',
  'padding-bottom',
  'padding-left',
  'border-top-width',
  'border-right-width',
  'border-bottom-width',
  'border-left-width',
  'border-top-style',
  'border-right-style',
  'border-bottom-style',
  'border-left-style',
  'border-top-color',
  'border-right-color',
  'border-bottom-color',
  'border-left-color',
  'border-top-left-radius',
  'border-top-right-radius',
  'border-bottom-right-radius',
  'border-bottom-left-radius',
  'background-color',
  'background-image',
  'background-position',
  'background-size',
  'background-repeat',
  'background-clip',
  'box-shadow',
  'opacity',
  'visibility',
  'overflow-x',
  'overflow-y',
  'mix-blend-mode',
  'filter',
  'isolation',
  'transform',
  'transform-origin',
  'rotate',
  'scale',
  'translate',
  'flex-direction',
  'flex-wrap',
  'flex-grow',
  'flex-shrink',
  'flex-basis',
  'order',
  'row-gap',
  'column-gap',
  'align-items',
  'align-content',
  'align-self',
  'justify-content',
  'justify-items',
  'justify-self',
  'grid-template-columns',
  'grid-template-rows',
  'grid-auto-flow',
  'grid-column-start',
  'grid-column-end',
  'grid-row-start',
  'grid-row-end',
  'table-layout',
  'border-collapse',
  'border-spacing',
  'vertical-align',
  'object-fit',
  'object-position',
  'appearance',
  'list-style-type',
  'color',
  'direction',
  'font-family',
  'font-size',
  'font-weight',
  'font-style',
  'font-variant-numeric',
  'font-feature-settings',
  'line-height',
  'letter-spacing',
  'text-align',
  'text-transform',
  'text-indent',
  'text-overflow',
  'text-decoration-line',
  'text-decoration-color',
  'text-decoration-style',
  'text-decoration-thickness',
  'text-underline-offset',
  'white-space',
  'word-break',
  'overflow-wrap',
  '-webkit-line-clamp',
  '-webkit-box-orient',
] as const;
const SIDES = ['top', 'right', 'bottom', 'left'] as const;
const SVG_PROPS = [...STYLE_PROPS, 'stroke-dashoffset', 'stroke-miterlimit', 'vector-effect'];

function declarations(style: CSSStyleDeclaration, props: readonly string[]): string {
  let css = '';
  for (const prop of props) {
    const value = style.getPropertyValue(prop);
    if (value) css += `${prop}:${value};`;
  }
  return css;
}

function boxStyle(style: CSSStyleDeclaration): string {
  let css = declarations(style, BOX_PROPS);
  if (style.position === 'sticky') {
    // A column that stays in place over a scrolling table: here nothing
    // scrolls, so it sits in the row without the shadow it casts there.
    return `${css}position:relative;box-shadow:none;`;
  }
  css += `position:${style.position || 'static'};`;
  return style.position === 'absolute' || style.position === 'relative'
    ? css + declarations(style, SIDES)
    : css;
}

/** Text on one line on screen stays on one, whatever a rounding does to its box. */
function onOneLine(el: Element): boolean {
  if (!Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent?.trim())) {
    return false;
  }
  const range = document.createRange();
  range.selectNodeContents(el);
  if (typeof range.getClientRects !== 'function') return false;
  const rects = Array.from(range.getClientRects()).filter((r) => r.width > 0);
  if (rects.length === 0) return false;
  const top = Math.max(...rects.map((r) => r.top));
  return rects.every((r) => r.bottom > top);
}

const animated = (style: CSSStyleDeclaration) =>
  Boolean(style.animationName) && style.animationName !== 'none';

/**
 * The attributes an element keeps: the rest (links, titles, ids) says nothing in
 * a picture. Without `open`, an open <details> would come out closed.
 */
const HTML_ATTRIBUTES = new Set(['open', 'src', 'colspan', 'rowspan', 'lang']);

/**
 * Writes the laid-out page's computed look into it: one class per distinct
 * look, returned as a style sheet. Its fonts' names come back with it.
 */
export function freezeStyles(page: HTMLElement): { css: string; families: Set<string> } {
  const all = [page, ...Array.from(page.querySelectorAll<HTMLElement | SVGElement>('*'))];
  const names = new Map<string, string>();
  const families = new Set<string>();
  let css = '';
  const looks = all.map((el) => {
    const svg = el instanceof SVGElement;
    const style = getComputedStyle(el);
    if (svg && animated(style)) return null;
    let own: string;
    if (svg && el.ownerSVGElement) own = declarations(style, SVG_PROPS);
    else if (svg) own = boxStyle(style) + declarations(style, SVG_PROPS);
    else own = boxStyle(style) + (onOneLine(el) ? 'white-space:nowrap;' : '');
    for (const family of style.fontFamily.split(',')) {
      families.add(family.trim().replace(/^["']|["']$/g, ''));
    }
    const pseudos = svg
      ? []
      : (['::before', '::after'] as const).flatMap((pseudo) => {
          const drawn = getComputedStyle(el, pseudo);
          const content = drawn.content;
          if (!content || content === 'none' || content === 'normal') return [];
          if (drawn.display === 'none' || animated(drawn)) return [];
          return [`${pseudo}{content:${content};${boxStyle(drawn)}}`];
        });
    const key = own + pseudos.join('');
    let name = names.get(key);
    if (!name) {
      name = `c${names.size}`;
      names.set(key, name);
      css += `.${name}{${own}}${pseudos.map((rule) => `.${name}${rule}`).join('')}`;
    }
    return name;
  });
  all.forEach((el, i) => {
    const look = looks[i];
    if (look === null) {
      el.remove();
      return;
    }
    for (const { name } of Array.from(el.attributes)) {
      const keep = el instanceof SVGElement ? name !== 'style' : HTML_ATTRIBUTES.has(name);
      if (!keep || name.startsWith('on')) el.removeAttribute(name);
    }
    el.setAttribute('class', look);
  });
  return { css, families };
}

/** Whether a font file's `unicode-range` has a letter of `text`; one without a range has all. */
export function rangeCovers(range: string, text: string): boolean {
  const spans = Array.from(range.matchAll(/U\+([0-9A-F?]+)(?:-([0-9A-F]+))?/gi), (m) => [
    Number.parseInt(m[1].replace(/\?/g, '0'), 16),
    Number.parseInt(m[2] ?? m[1].replace(/\?/g, 'F'), 16),
  ]);
  if (spans.length === 0) return true;
  return [...new Set(text)].some((letter) => {
    const code = letter.codePointAt(0)!;
    return spans.some(([from, to]) => code >= from && code <= to);
  });
}

const fontFiles = new Map<string, Promise<string | null>>();

/** A font file as a data URL, read once a page load: the browser has it already. */
function fontFile(url: string): Promise<string | null> {
  let reading = fontFiles.get(url);
  if (!reading) {
    reading = fetch(url)
      .then((r) => (r.ok ? r.blob() : Promise.reject(new Error(String(r.status)))))
      .then(toDataUrl)
      .catch(() => {
        fontFiles.delete(url);
        return null;
      });
    fontFiles.set(url, reading);
  }
  return reading;
}

/** The page's fonts the picture's text uses, with their files inside. */
async function fontRules(families: Set<string>, text: string): Promise<string> {
  const jobs: Promise<string>[] = [];
  const walk = (rules: CSSRuleList, base: string) => {
    for (const rule of Array.from(rules)) {
      if (!(rule instanceof CSSFontFaceRule)) {
        const nested = (rule as CSSGroupingRule).cssRules;
        if (nested?.length) walk(nested, base);
        continue;
      }
      const family = rule.style.getPropertyValue('font-family').trim();
      if (!families.has(family.replace(/^["']|["']$/g, ''))) continue;
      if (!rangeCovers(rule.style.getPropertyValue('unicode-range'), text)) continue;
      const source = urlIn(rule.cssText);
      if (!source) {
        jobs.push(Promise.resolve(rule.cssText));
        continue;
      }
      const url = new URL(source, base).href;
      jobs.push(
        fontFile(url).then((data) =>
          data ? rule.cssText.replace(/url\(\s*(["']?).*?\1\s*\)/, `url("${data}")`) : '',
        ),
      );
    }
  };
  for (const sheet of Array.from(document.styleSheets)) {
    try {
      walk(sheet.cssRules, sheet.href ?? document.baseURI);
    } catch {
      // Another site's style sheet, which the page may not read: none of ours.
    }
  }
  return (await Promise.all(jobs)).join('');
}

/** The frozen page as an SVG document. */
export function pageSvg(page: HTMLElement, css: string, width: number, height: number): string {
  const style = document.createElement('style');
  style.textContent = css;
  page.prepend(style);
  const xhtml = new XMLSerializer().serializeToString(page);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><foreignObject x="0" y="0" width="${width}" height="${height}">${xhtml}</foreignObject></svg>`;
}

/** Canvas pixels per screen pixel: 2, or less for a picture past a canvas's limit. */
export function pictureScale(width: number, height: number): number {
  return Math.min(PNG_SCALE, Math.sqrt(MAX_PIXELS / Math.max(1, width * height)));
}

/** The card as a PNG. Throws when the browser can't draw it. */
export async function cardToPng(card: HTMLElement, picture: CardPicture): Promise<Blob> {
  const page = composePicture(card, picture);
  const host = mount(card, page);
  try {
    // What moves on screen stands still here, as it ends up.
    for (const el of [page, ...Array.from(page.querySelectorAll<HTMLElement>('*'))]) {
      if (el instanceof SVGElement) continue;
      el.style.setProperty('transition', 'none', 'important');
      el.style.setProperty('animation', 'none', 'important');
    }
    // Closed panels, and a phone's or the other theme's version of something.
    for (const el of Array.from(page.querySelectorAll<HTMLElement>('*'))) {
      if (!(el instanceof SVGElement) && getComputedStyle(el).display === 'none') el.remove();
    }
    await inlineImages(page);
    openNames(page);
    fitContent(page);
    const box = page.getBoundingClientRect();
    const width = Math.ceil(box.width);
    const height = Math.ceil(box.height);
    const text = page.textContent ?? '';
    const { css, families } = freezeStyles(page);
    const fonts = await fontRules(families, text);
    const markup = pageSvg(page, fonts + css, width, height);
    return await svgToPngBlob(markup, width, height, pictureScale(width, height));
  } finally {
    host.remove();
  }
}
