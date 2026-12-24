import { headHtml, toHubspotBody } from './hubspot-blog.js';

/**
 * HubSpot site pages and landing pages for Send to CMS (#2380), beside its
 * blog posts (hubspot-blog.js), through the same sign-in. A page is only
 * ever made as a draft (state DRAFT): HubSpot's own Publish puts it live.
 *
 * HubSpot makes a page from a template (templatePath, required). The card
 * offers the templates the account's own pages of that kind already use, so
 * a page looks like the others. The page's HTML goes into the template's
 * drag-and-drop area (`dnd_area`, the name HubSpot's themes use) as one
 * rich text module; its JSON-LD goes to the page's head.
 *
 * `request` is a bound HubSpot client (hubspotClient). HubSpot's legacy
 * `content` scope covers pages as it covers blog posts; without it HubSpot
 * answers 403 MISSING_SCOPES, the client's 'scopes'.
 */

/** The page kinds, and HubSpot's path for each. */
export const PAGE_KINDS = Object.freeze({
  site_page: '/cms/v3/pages/site-pages',
  landing_page: '/cms/v3/pages/landing-pages',
});

/** Whether `kind` is a HubSpot page kind Send to CMS writes. */
export function isPageKind(kind) {
  return Object.hasOwn(PAGE_KINDS, kind);
}

/** HubSpot's limits on a page's name, slug, meta description and featured image alt text. */
const NAME_MAX = 255;
const SLUG_MAX = 255;
const META_MAX = 500;
const ALT_MAX = 255;
/** Templates the card offers at most. */
const TEMPLATES_MAX = 50;
/** A template path as HubSpot gives one: no leading slash, no "..". */
const TEMPLATE_PATH = /^(?!\/)(?!.*\.\.)[\w@./ -]{1,400}$/;

/** Whether `path` reads as a HubSpot template path. */
export function isTemplatePath(path) {
  return typeof path === 'string' && TEMPLATE_PATH.test(path);
}

/** A template's name for the card: its file name, without ".html". */
function templateLabel(path) {
  const file = path.split('/').pop() || path;
  return file.replace(/\.html?$/i, '');
}

/**
 * The templates the account's pages of this kind use, as the card offers
 * them: `{ path, label, pages }`, the most used first. Read from the
 * account's newest 100 pages of the kind (archived ones left out).
 */
export async function listPageTemplates(request, kind) {
  const { data } = await request({
    path: PAGE_KINDS[kind],
    query: { limit: 100, archived: false, sort: '-updatedAt' },
  });
  const counts = new Map();
  for (const page of Array.isArray(data?.results) ? data.results : []) {
    const path = page?.templatePath;
    if (!isTemplatePath(path)) continue;
    counts.set(path, (counts.get(path) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, TEMPLATES_MAX)
    .map(([path, pages]) => ({ path, label: templateLabel(path), pages }));
}

/** The page's body as the template's drag-and-drop area: one rich text module, full width. */
export function layoutOf(html) {
  return {
    dnd_area: {
      name: 'dnd_area',
      label: 'Main section',
      type: 'cell',
      x: 0,
      w: 12,
      params: {},
      cssClass: '',
      cssId: '',
      cssStyle: '',
      styles: {},
      rowMetaData: [{ cssClass: 'dnd-section' }],
      cells: [],
      rows: [
        {
          0: {
            name: 'dnd_area-column-1',
            type: 'cell',
            x: 0,
            w: 12,
            params: {},
            cssClass: '',
            cssId: '',
            cssStyle: '',
            styles: {},
            rowMetaData: [{ cssClass: 'dnd-row' }],
            cells: [],
            rows: [
              {
                0: {
                  name: 'dnd_area-module-1',
                  type: 'custom_widget',
                  x: 0,
                  w: 12,
                  params: {
                    path: '@hubspot/rich_text',
                    html,
                    schema_version: 2,
                    css_class: 'dnd-module',
                    extra_classes: 'widget-type-rich_text',
                    smart_objects: [],
                    smart_type: 'NOT_SMART',
                    wrap_field_tag: 'div',
                    child_css: {},
                    css: {},
                  },
                  cssClass: '',
                  cssId: '',
                  cssStyle: '',
                  styles: {},
                  rowMetaData: [],
                  cells: [],
                  rows: [],
                },
              },
            ],
          },
        },
      ],
    },
  };
}

/** A page's fields from a Send to CMS page, on the template `templatePath`. */
export function pageOf({ page, html, jsonLd, templatePath }) {
  const image = page.featuredImage;
  return {
    name: page.title.slice(0, NAME_MAX),
    templatePath,
    ...(page.slug ? { slug: page.slug.slice(0, SLUG_MAX) } : {}),
    htmlTitle: (page.metaTitle || page.title).slice(0, NAME_MAX),
    ...(page.metaDescription ? { metaDescription: page.metaDescription.slice(0, META_MAX) } : {}),
    headHtml: headHtml(jsonLd),
    layoutSections: layoutOf(toHubspotBody(html)),
    useFeaturedImage: Boolean(image?.src),
    ...(image?.src
      ? { featuredImage: image.src, featuredImageAltText: (image.alt ?? '').slice(0, ALT_MAX) }
      : {}),
  };
}

/** Makes a new draft page of the kind. Answers HubSpot's page (its `id`). */
export async function createDraftPage(request, kind, fields) {
  const { data } = await request({
    method: 'POST',
    path: PAGE_KINDS[kind],
    body: { ...fields, state: 'DRAFT' },
  });
  return data ?? {};
}

/**
 * Writes a page's draft version: a page never published stays a draft; a
 * live one keeps what people read until the person publishes the changes in
 * HubSpot. HubSpot's 404 (the page deleted) is the client's 'not_found'.
 */
export async function updateDraftPage(request, kind, pageId, fields) {
  const { data } = await request({
    method: 'PATCH',
    path: `${PAGE_KINDS[kind]}/${encodeURIComponent(pageId)}/draft`,
    body: fields,
  });
  return data ?? {};
}

/** A page, or null when HubSpot no longer has it. */
export async function readPage(request, kind, pageId) {
  try {
    const { data } = await request({
      path: `${PAGE_KINDS[kind]}/${encodeURIComponent(pageId)}`,
    });
    return data ?? null;
  } catch (err) {
    if (err?.code === 'not_found') return null;
    throw err;
  }
}

/**
 * Whether HubSpot no longer has the page, or has archived it. Its
 * `archivedAt` alone says nothing: HubSpot fills it with the epoch for pages
 * never archived.
 */
export function pageRemoved(page) {
  return !page || page.archivedInDashboard === true || page.archived === true;
}
