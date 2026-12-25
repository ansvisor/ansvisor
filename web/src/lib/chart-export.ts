/**
 * Download a dashboard chart as a picture (#3466): the chart's own `<svg>`
 * (Recharts draws SVG) with its colours written into it, so the picture keeps
 * the theme on screen, saved as an SVG file or drawn on a canvas for a PNG.
 * Everything runs in the browser: nothing is sent anywhere.
 */

export type ChartImageFormat = 'png' | 'svg';

/** PNG pixels per screen pixel: 2x keeps lines sharp in decks. */
export const PNG_SCALE = 2;

/**
 * The style properties copied onto every element of the picture. A chart's
 * colours come from CSS variables and classes, which a file on its own can't
 * read: their computed values go in instead.
 */
export const STYLE_PROPS = [
  'fill',
  'fill-opacity',
  'stroke',
  'stroke-width',
  'stroke-dasharray',
  'stroke-opacity',
  'stroke-linecap',
  'stroke-linejoin',
  'opacity',
  'color',
  'font-family',
  'font-size',
  'font-weight',
  'text-anchor',
  'dominant-baseline',
  'visibility',
] as const;

/** A file-name part: lower case, letters and digits joined by dashes. */
export function fileNamePart(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '');
}

/** A day as YYYY-MM-DD in the browser's time zone. */
export function isoDay(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** `<chart>-<brand>-<date>.<format>`; an empty part is left out. */
export function chartFileName(
  chart: string,
  brand: string | null | undefined,
  date: Date,
  format: ChartImageFormat,
): string {
  const parts = [fileNamePart(chart), fileNamePart(brand ?? ''), isoDay(date)].filter(Boolean);
  return `${parts.join('-')}.${format}`;
}

/** The chart's drawing inside `root`: the largest `<svg>`, not a legend icon. */
export function pickChartSvg(root: ParentNode): SVGSVGElement | null {
  let best: SVGSVGElement | null = null;
  let bestArea = -1;
  for (const svg of Array.from(root.querySelectorAll('svg'))) {
    // An icon inside the chart's drawing is not a drawing of its own.
    if (svg.parentElement?.closest('svg')) continue;
    const { width, height } = svgSize(svg);
    const area = width * height;
    if (area > bestArea) {
      best = svg;
      bestArea = area;
    }
  }
  return best;
}

/** The size the chart is drawn at: its width/height attributes, else its box. */
export function svgSize(svg: SVGSVGElement): { width: number; height: number } {
  const attr = (name: string) => Number.parseFloat(svg.getAttribute(name) ?? '');
  const box = svg.getBoundingClientRect();
  const width = attr('width') || box.width || 0;
  const height = attr('height') || box.height || 0;
  return { width: Math.round(width), height: Math.round(height) };
}

const TRANSPARENT = new Set(['', 'transparent', 'rgba(0, 0, 0, 0)']);

/**
 * The colour behind the chart: the first painted background from the chart
 * up (the card's, in either theme); white when none is.
 */
export function chartBackground(element: Element): string {
  for (let el: Element | null = element; el; el = el.parentElement) {
    const color = getComputedStyle(el).backgroundColor;
    if (!TRANSPARENT.has(color.trim())) return color;
  }
  return '#ffffff';
}

function copyStyles(from: Element, to: Element) {
  const computed = getComputedStyle(from);
  const style: string[] = [];
  for (const prop of STYLE_PROPS) {
    const value = computed.getPropertyValue(prop).trim();
    if (value) style.push(`${prop}:${value}`);
  }
  if (style.length > 0) to.setAttribute('style', style.join(';'));
  to.removeAttribute('class');
}

/** A pulsing or moving element: drawn mid-animation it would look broken. */
function isAnimated(el: Element): boolean {
  const name = getComputedStyle(el).animationName;
  return Boolean(name) && name !== 'none';
}

/**
 * The chart as a stand-alone SVG document: its computed colours inlined,
 * animations and (for a PNG) outside images left out, on `background`.
 */
export function serializeChartSvg(
  svg: SVGSVGElement,
  { background, forPng = false }: { background: string; forPng?: boolean },
): { markup: string; width: number; height: number } {
  const { width, height } = svgSize(svg);
  const clone = svg.cloneNode(true) as SVGSVGElement;

  const originals = [svg, ...Array.from(svg.querySelectorAll('*'))];
  const copies = [clone, ...Array.from(clone.querySelectorAll('*'))];
  const drop: Element[] = [];
  originals.forEach((original, i) => {
    const copy = copies[i];
    if (!copy) return;
    if (isAnimated(original)) {
      drop.push(copy);
      return;
    }
    // A picture drawn on a canvas can't load outside images (the brands'
    // logos): the circle under each logo stays.
    if (forPng && copy.localName === 'image') {
      const href = copy.getAttribute('href') ?? copy.getAttribute('xlink:href') ?? '';
      if (!href.startsWith('data:')) {
        drop.push(copy);
        return;
      }
    }
    copyStyles(original, copy);
  });
  for (const el of drop) el.remove();

  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  clone.setAttribute('xmlns:xlink', 'http://www.w3.org/1999/xlink');
  clone.setAttribute('width', String(width));
  clone.setAttribute('height', String(height));
  if (!clone.getAttribute('viewBox')) clone.setAttribute('viewBox', `0 0 ${width} ${height}`);

  const doc = clone.ownerDocument;
  const rect = doc.createElementNS('http://www.w3.org/2000/svg', 'rect');
  rect.setAttribute('x', '0');
  rect.setAttribute('y', '0');
  rect.setAttribute('width', '100%');
  rect.setAttribute('height', '100%');
  rect.setAttribute('fill', background);
  clone.insertBefore(rect, clone.firstChild);

  const markup = new XMLSerializer().serializeToString(clone);
  return { markup: `<?xml version="1.0" encoding="UTF-8"?>\n${markup}`, width, height };
}

/** The SVG as a data URL, without the characters XML can't hold. */
export function svgDataUrl(markup: string): string {
  const text = markup
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
    // Half of a letter, left where a text was cut.
    .replace(/[\ud800-\udfff]/gu, '\ufffd');
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(text)}`;
}

/** Draws the SVG on a canvas at `scale` and returns it as a PNG. */
export async function svgToPngBlob(
  markup: string,
  width: number,
  height: number,
  scale = PNG_SCALE,
): Promise<Blob> {
  // A data URL, not a blob's: Chrome lets no canvas with a page's part in it
  // (a card's picture) be read back from a blob URL.
  const img = new Image();
  img.src = svgDataUrl(markup);
  await img.decode();
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('No canvas');
  ctx.scale(scale, scale);
  ctx.drawImage(img, 0, 0, width, height);
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('No PNG'))), 'image/png');
  });
}

/** Saves a file through a temporary link. */
export function downloadBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

/**
 * Downloads the chart drawn inside `root` as `format`. Throws when there is
 * no chart to draw or the browser can't draw it.
 */
export async function downloadChart(
  root: Element,
  format: ChartImageFormat,
  fileName: string,
): Promise<void> {
  const svg = pickChartSvg(root);
  if (!svg) throw new Error('No chart');
  const background = chartBackground(root);
  const { markup, width, height } = serializeChartSvg(svg, {
    background,
    forPng: format === 'png',
  });
  if (format === 'svg') {
    downloadBlob(new Blob([markup], { type: 'image/svg+xml;charset=utf-8' }), fileName);
    return;
  }
  downloadBlob(await svgToPngBlob(markup, width, height), fileName);
}
