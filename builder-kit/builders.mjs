/**
 * The builders the AI search kit covers (#3847), one entry each. What a
 * builder can't do comes from its own documentation, linked beside the
 * claim; `READ_ON` is when it was read. Something the documentation doesn't
 * say is written as not documented, never guessed.
 *
 * `tried`: what the version was really tried on. Null means not yet tried on
 * a live site, and the kit's README says so.
 */

export const READ_ON = '2026-12-25';

const LOVABLE = 'https://docs.lovable.dev/features';
const BOLT = 'https://support.bolt.new';
const REPLIT = 'https://docs.replit.com/features';
const BASE44 = 'https://docs.base44.com';

/** A prompt to paste into the chat, one docs page each. */
export const AI_BUILDERS = [
  {
    id: 'lovable',
    name: 'Lovable',
    render:
      'Check which stack this project is on. If it is TanStack Start, render every public page on the server. If it is the older React + Vite stack, tell me before you start: its pages are built in the browser, and only crawlers Lovable has verified get ready-made HTML.',
    paste: [
      'Paste the prompt into the chat of a new or existing project.',
      'To keep the rules for later edits, also paste it into **Project settings › Instructions**. Instructions hold up to 10,000 characters; this prompt fits.',
      'Publish, then run the check below on the published address.',
    ],
    pasteSource: `${LOVABLE}/knowledge`,
    rendering: [
      'Apps created from May 13, 2026 (June 22 on Enterprise) use TanStack Start and render pages on the server, so every bot gets the full text.',
      'Older React + Vite apps build pages in the browser. Lovable gives ready-made HTML only to crawlers it has verified, including those of ChatGPT, Perplexity, Claude and Gemini. Content that loads late may be missing, and another tool can see an empty page. Templates and remixes keep the stack they came with.',
    ],
    renderingSource: `${LOVABLE}/projects/overview`,
    limits: [
      {
        text: 'On an older app, an address that does not exist answers 200 instead of 404, and no setting changes that. Upgrading the app to TanStack Start is the way out.',
        source: `${LOVABLE}/hosting`,
      },
      {
        text: 'The sitemap is not always created for you, and the first titles and descriptions are generic. The prompt asks for both.',
        source: `${LOVABLE}/seo-aeo`,
      },
    ],
    note: "Our free check can show an older app as empty when its request does not count as a verified crawler. Lovable's own SEO review shows how verified crawlers get the page.",
    tried: null,
    account: 'Lovable',
  },
  {
    id: 'v0',
    name: 'v0',
    render:
      "Use the Next.js App Router. Keep page text, metadata and JSON-LD in Server Components, and use 'use client' only for the small parts that need interaction. Do not load main content in useEffect. Set titles, descriptions, canonicals and Open Graph with the metadata API, and make app/sitemap.ts and app/robots.ts.",
    paste: [
      'Paste the prompt into the chat of a new or existing project.',
      'To reuse it, save it under **Instructions** and tick it in the prompt bar. Instructions belong to your account, not to one project, so tick them again in the next one.',
      'Publish, then run the check below on the production address.',
    ],
    pasteSource: 'https://v0.app/docs/instructions',
    rendering: [
      'v0 builds with Next.js by default. In Next.js, pages are Server Components unless told otherwise, and even client components are sent as HTML on the first load. Text that a page fetches after it opens in the browser is not in that HTML.',
      "v0's own documentation does not promise this for every page it writes, which is why the prompt asks for it.",
    ],
    renderingSource: 'https://nextjs.org/docs/app/getting-started/server-and-client-components',
    limits: [
      {
        text: 'Preview addresses, addresses of single deployments and the generated `project-team.vercel.app` address carry noindex. Share and check the production domain.',
        source: 'https://vercel.com/docs/headers/response-headers',
      },
      {
        text: "v0's documentation has no page on sitemap, robots.txt, canonical links or structured data. The prompt uses Next.js's own way of making them.",
        source: 'https://nextjs.org/docs/app/getting-started/metadata-and-og-images',
      },
      {
        text: 'The Vercel Firewall has an AI Bots rule set. It is off by default; leave it off, or allow the assistants you want.',
        source: 'https://vercel.com/docs/vercel-firewall/vercel-waf/managed-rulesets',
      },
    ],
    tried: null,
    account: 'v0 (Vercel)',
  },
  {
    id: 'bolt',
    name: 'Bolt',
    render:
      'If this is a new project, use Next.js, which Bolt hosting can render on the server, or build every public page as its own static HTML file. If it is a browser-only app (one index.html for every page), tell me before you start and propose how to prerender its public pages.',
    paste: [
      'Paste the prompt as your first message, before Bolt picks a framework. In an existing project, paste it into the chat.',
      'To keep the rules for later edits, also paste it into **Project settings › Knowledge › Project instructions**.',
      'Publish, then run the check below on the published address.',
    ],
    pasteSource: `${BOLT}/settings/project-settings`,
    rendering: [
      'Bolt hosting renders pages on a server only for Next.js. An app made with TanStack Start, SvelteKit, Remix or Astro has to be built as static HTML first.',
      "A single-page app sends the same nearly empty index.html for every address and builds the page in the browser. A bot that does not run JavaScript sees no text. Bolt's documentation does not mention prerendering for bots.",
    ],
    renderingSource: `${BOLT}/troubleshooting/publish-issues`,
    limits: [
      {
        text: 'On a single-page app, opening any page except the home page directly can show "Page not found" until a `_redirects` rule is added. That rule makes every address answer, including ones that do not exist.',
        source: `${BOLT}/troubleshooting/publish-issues`,
      },
      {
        text: 'A custom domain needs a paid plan, and free sites show a "Made in Bolt" badge.',
        source: `${BOLT}/bolt-cloud/hosting/publish`,
      },
      {
        text: "The site goes offline when the plan's hosting limit is used up, until the next billing cycle.",
        source: `${BOLT}/bolt-cloud/hosting`,
      },
      {
        text: 'The help center does not say how to make a sitemap, robots.txt, canonical links or structured data. The prompt asks Bolt to write them as files.',
        source: `${BOLT}/bolt-cloud/hosting/publish`,
      },
    ],
    tried:
      'Not in Bolt. Its prompt was pasted to Claude Code on a local React + Vite sample app and checked with the open audit package',
    account: 'Bolt',
  },
  {
    id: 'replit',
    name: 'Replit',
    render:
      'Render every public page on the server or build it as static HTML at publish time. If the project is a React app that builds its pages in the browser, tell me before you start and propose how to serve ready-made HTML for the public pages.',
    paste: [
      'Paste the prompt into the Agent chat of a new or existing app.',
      "To keep the rules for later edits, also add it to `replit.md` in the project's root folder.",
      'Publish, then run the check below on the published address.',
    ],
    pasteSource: `${REPLIT}/project-setup/replit-dot-md`,
    rendering: [
      "Replit's documentation does not say whether an app made by Agent sends its pages ready-made or builds them in the browser. React is its default frontend, and a plain React app builds them in the browser: a bot that does not run JavaScript then sees no text. The prompt asks Agent to avoid that, and the check shows what you got.",
    ],
    renderingSource: `${REPLIT}/artifact-types/web-apps`,
    limits: [
      {
        text: 'Static Deployments are recommended for content sites, but do not work with apps made by Agent. Those use Autoscale or a Reserved VM.',
        source: `${REPLIT}/publishing/deployment-types`,
      },
      {
        text: 'robots.txt and a sitemap are not made for you; you ask Agent for them, as the prompt does.',
        source: `${REPLIT}/publishing/seo-rating`,
      },
      {
        text: "Replit's own SEO Agent needs a paid plan and a published app.",
        source: `${REPLIT}/publishing/seo-agent`,
      },
    ],
    tried: null,
    account: 'Replit',
  },
  {
    id: 'base44',
    name: 'Base44',
    render:
      "Check package.json. If it has @tanstack/react-start, render every public page on the server and set its title and description in the route's head(). If it has react-router-dom, tell me before you start: that app builds its pages in the browser.",
    paste: [
      "In the dashboard, open **Marketing › SEO & GEO** and make sure **Base44 SEO** is on. Base44's own pages disagree on whether a new app starts with it on.",
      'Paste the prompt into the AI chat.',
      "To keep the rules for later edits, also paste it into the chat's **More options › Custom Instructions**.",
      'Publish, then run the check below on the published address.',
    ],
    pasteSource: `${BASE44}/Building-your-app/AI-chat-modes`,
    rendering: [
      'Since October 19, 2026 new apps use TanStack Start, which renders pages on the server.',
      'Older apps use React Router and build pages in the browser. With Base44 SEO on, crawlers get a saved copy of the page; the first crawler on a page that has no copy yet gets only a summary.',
    ],
    renderingSource: `${BASE44}/changelog/developers`,
    limits: [
      {
        text: 'With Base44 SEO off, Base44 adds no SEO tags, sitemap or robots.txt.',
        source: `${BASE44}/api-reference/update-seo-settings`,
      },
      {
        text: 'You cannot refresh the saved copy crawlers get, and a domain behind a proxy does not get new copies.',
        source: `${BASE44}/Performance-and-SEO/SEO-and-search-visibility`,
      },
      {
        text: "A title or description set in the dashboard's Pages table replaces the one in the code. If the check shows an old title, look there.",
        source: `${BASE44}/Performance-and-SEO/checking-your-seo-and-geo`,
      },
      {
        text: 'Page descriptions, and Article and Product data, are not automatic. The prompt asks for them.',
        source: `${BASE44}/Performance-and-SEO/SEO-and-search-visibility`,
      },
    ],
    tried: null,
    account: 'Base44',
  },
];

/** The render rule for a coding agent: it works in any stack. */
export const AGENT_RENDER =
  'Render every public page on the server or build it as static HTML. In Next.js, keep page text in Server Components; in a browser-only React, Vue or Svelte app, add prerendering or move the public pages to a framework that sends HTML. If that is a big change, tell me the options before you start.';

/**
 * The same rules file for each coding agent: only the folder and the few
 * lines on top differ, so they share one docs page.
 */
export const CODING_AGENTS = [
  {
    id: 'cursor',
    name: 'Cursor',
    now: 'now Grok Build',
    file: '.cursor/rules/ai-search.mdc',
    front: ['description: AI search rules for public web pages', 'alwaysApply: true'],
    skills: '.cursor/skills/',
    call: '/ai-search-ready-site',
    source: 'https://docs.grok.com/build/agents-window/rules',
    limit:
      'Rules do not reach Tab completions, and pull request reviews by Bugbot skip them unless `.cursor/BUGBOT.md` links to the file.',
    tried: null,
    account: 'Cursor (Grok Build)',
  },
  {
    id: 'claude-code',
    name: 'Claude Code',
    file: '.claude/rules/ai-search.md',
    front: null,
    skills: '.claude/skills/',
    call: '/ai-search-ready-site',
    source: 'https://code.claude.com/docs/en/memory',
    limit:
      'Rules guide Claude but are not enforced. Its page fetch cannot open localhost, so it checks a local site with curl or after you publish.',
    tried:
      'A local sample site of 7 pages built from an empty folder, checked with the open audit package. Not published. The agent was told to read the rules file; loading it by itself was not tried',
    account: null,
  },
  {
    id: 'codex',
    name: 'Codex',
    file: 'AGENTS.md',
    front: null,
    skills: '.agents/skills/',
    call: '$ai-search-ready-site',
    source: 'https://learn.chatgpt.com/docs/agent-configuration/agents-md',
    limit:
      'Codex reads at most 32 KiB of AGENTS.md files together by default. Its commands have no network access by default, so it cannot check a live site until you allow that.',
    tried: null,
    account: 'ChatGPT (Codex)',
  },
  {
    id: 'copilot',
    name: 'GitHub Copilot',
    file: '.github/instructions/ai-search.instructions.md',
    front: ['applyTo: "**"'],
    skills: '.github/skills/',
    call: '/ai-search-ready-site',
    source:
      'https://docs.github.com/en/copilot/how-tos/copilot-on-github/customize-copilot/add-custom-instructions/add-repository-instructions',
    limit:
      "Instructions do not reach suggestions as you type, and Copilot may not follow every one. The cloud agent's browser opens only its own localhost, not your live site.",
    tried: null,
    account: 'GitHub Copilot',
  },
  {
    id: 'windsurf',
    name: 'Windsurf',
    now: 'now Devin Desktop',
    file: '.devin/rules/ai-search.md',
    front: ['trigger: always_on'],
    skills: '.devin/skills/',
    call: '/ai-search-ready-site',
    source: 'https://docs.devin.ai/desktop/devin-local/customizations',
    limit:
      'An older Windsurf reads `.windsurf/rules/` instead; the same file works there. On enterprise accounts the browser opens only previews and localhost by default.',
    tried: null,
    account: 'Windsurf (Devin Desktop)',
  },
];

const WEBFLOW = 'https://help.webflow.com/hc/en-us/articles';
const FRAMER = 'https://www.framer.com/help/articles';
const WIX = 'https://support.wix.com/en/article';
const SQUARESPACE = 'https://support.squarespace.com/hc/en-us/articles';
const WP_COM = 'https://wordpress.com/support';
const WP_ORG = 'https://wordpress.org/documentation/article';
const SHOPIFY = 'https://help.shopify.com/en/manual';

/**
 * Site builders: a checklist of settings, one docs page each. `settings` has
 * the keys of SETTINGS (rules.mjs), each with where it is and the page that
 * says so. `pasteSchema`: the page gives a JSON-LD block to paste there.
 */
export const SITE_BUILDERS = [
  {
    id: 'webflow',
    name: 'Webflow',
    settings: {
      indexing: {
        text: 'For each public page, keep **Page settings › SEO settings › Sitemap indexing** on. Turn **Staging indexing** off in **Site settings › SEO › Indexing**, so only your own domain is indexed.',
        source: `${WEBFLOW}/33961368603539-Disable-search-engine-indexing`,
      },
      head: {
        text: '**Page settings › SEO settings**.',
        source: 'https://university.webflow.com/resources/checklists/build-and-launch-checklist',
      },
      canonical: {
        text: 'Enter your address in **Site settings › SEO › Global canonical tag URL**, with https and no slash at the end. It then covers every page.',
        source: `${WEBFLOW}/33961263684115-Set-canonical-tags-to-improve-SEO`,
      },
      social: {
        text: '**Page settings › Open Graph settings**.',
        source: 'https://university.webflow.com/resources/checklists/build-and-launch-checklist',
      },
      alt: {
        text: "The **Assets** panel, or the image's settings.",
        source: 'https://university.webflow.com/resources/checklists/build-and-launch-checklist',
      },
      schema: {
        text: '**Page settings › Schema markup**. Paste your own, or have Webflow AI write it and check every value. On a Collection page, bind the fields so each item gets its own data.',
        source: `${WEBFLOW}/45766917223955-Add-schema-markup-in-Webflow-to-improve-SEO-and-AEO`,
      },
      sitemap: {
        text: 'Turn on **Site settings › SEO › Sitemap › Auto-generate sitemap**.',
        source: `${WEBFLOW}/33961355371667-Create-a-sitemap-in-Webflow`,
      },
      robots: {
        text: 'In **Site settings › SEO › Indexing**, leave the **Traffic control** switches for search engine crawlers and AI bots on allow. The AI bots switch covers ChatGPT-User, Claude-User and PerplexityBot, not only training bots.',
        source: `${WEBFLOW}/33961368603539-Disable-search-engine-indexing`,
      },
    },
    rendering: [
      "Webflow's help center does not say outright that every published page arrives as finished HTML, so run the check. Anything you add with custom code that builds itself in the browser is not in the HTML.",
    ],
    renderingSource: 'https://webflow.com/integrations/react',
    limits: [
      {
        text: 'The free Starter plan has no custom code.',
        source: 'https://webflow.com/integrations/react',
      },
      {
        text: 'Structured data needs a paid Site plan or a paid Workspace.',
        source: `${WEBFLOW}/45766917223955-Add-schema-markup-in-Webflow-to-improve-SEO-and-AEO`,
      },
      {
        text: 'The Schema markup field cannot use Reference, Multi-reference or Multi-image Collection fields.',
        source: `${WEBFLOW}/45766917223955-Add-schema-markup-in-Webflow-to-improve-SEO-and-AEO`,
      },
    ],
    pasteSchema: true,
    tried: null,
    account: 'Webflow',
  },
  {
    id: 'framer',
    name: 'Framer',
    settings: {
      indexing: {
        text: "In each public page's **Page Settings**, keep **Search engines** on.",
        source: `${FRAMER}/how-do-i-prevent-specific-pages-from-getting-indexed-by-search-engines/`,
      },
      head: {
        text: "**Page Settings › Title** and **Page Description**. For CMS pages, use the item's own fields as variables.",
        source: `${FRAMER}/how-to-update-page-titles-descriptions-and-social-images/`,
      },
      canonical: {
        text: 'Added for you. Change it under **Settings › Domains › Canonical URL** only if another domain is the main one.',
        source: `${FRAMER}/setting-up-a-custom-canonical-url-in-framer/`,
      },
      social: {
        text: '**Page Settings › Page images › Social preview**.',
        source: `${FRAMER}/how-to-update-page-titles-descriptions-and-social-images/`,
      },
      alt: {
        text: 'Select the image, then **Fill** in the Styles panel.',
        source: `${FRAMER}/how-to-add-alt-tags-to-images/`,
      },
      schema: {
        text: "In the project's settings, open **Custom Code**, choose **Add Script** and paste the JSON-LD for the head of the page it describes.",
        source: `${FRAMER}/structured-data-through-json-ld/`,
      },
      sitemap: {
        text: 'Made for you at `/sitemap.xml` on every published site.',
        source: `${FRAMER}/how-can-i-access-the-sitemap-xml-file/`,
      },
      robots: {
        text: 'Made for you, with AI and search crawlers let in. Leave it as it is unless you need your own.',
        source: `${FRAMER}/make-site-readable-by-ai-agents/`,
      },
    },
    rendering: ['Framer sends every page as ready-made HTML.'],
    renderingSource: `${FRAMER}/make-site-readable-by-ai-agents/`,
    limits: [
      {
        text: "Text in an overlay is not in the page's first HTML, and Framer has no way to change that. Put answers, prices and FAQ text on the page itself.",
        source: `${FRAMER}/fixing-uncrawlable-overlay-content/`,
      },
      {
        text: 'Items that infinite scrolling loads need JavaScript. Link to them from a normal page too.',
        source: `${FRAMER}/infinite-scrolling-and-seo/`,
      },
      {
        text: 'Your own robots.txt needs a Pro or Enterprise plan.',
        source: `${FRAMER}/how-can-i-access-the-robots-txt-file/`,
      },
    ],
    pasteSchema: true,
    tried: null,
    account: 'Framer',
  },
  {
    id: 'wix',
    name: 'Wix',
    settings: {
      indexing: {
        text: "Keep **SEO & GEO › Tools and settings › SEO Settings › Let search engines index your site** on, and **Let search engines index this page** in each public page's **SEO basics**.",
        source: `${WIX}/managing-search-engine-indexing-for-your-site`,
      },
      head: {
        text: 'In the Editor, **Pages & Menu › More Actions › SEO basics**.',
        source: `${WIX}/adding-seo-title-tags-and-meta-descriptions-to-your-pages`,
      },
      canonical: {
        text: 'Added for you. Leave it, unless another page is the main one.',
        source: `${WIX}/changing-the-canonical-tags-for-your-sites-pages`,
      },
      social: {
        text: "The social share settings in the page's SEO panel. There is no image until you set one.",
        source: `${WIX}/customizing-your-pages-seo-settings-in-the-seo-panel`,
      },
      alt: {
        text: "Click the image, then **Settings › What's in the image?**",
        source: `${WIX}/optimizing-your-images-and-galleries-for-seo-alt-text`,
      },
      schema: {
        text: 'Product, booking, blog and event pages get theirs from Wix. For the rest, **Pages & Menu › More Actions › Advanced SEO › Structured Data Markup › Add New Markup**.',
        source: `${WIX}/adding-structured-data-markup-to-your-sites-pages-2546962`,
      },
      sitemap: {
        text: 'Made and updated for you at `/sitemap.xml`.',
        source: `${WIX}/understanding-your-sites-sitemap-file`,
      },
      robots: {
        text: 'All AI crawlers are let in by default. In **SEO & GEO › Tools and settings › Robots.txt Editor**, check that nobody has blocked them.',
        source: `${WIX}/blocking-ai-crawlers-from-your-site`,
      },
    },
    rendering: [
      'Wix renders pages on the server. Content your own Velo code loads later can be missing from that HTML.',
    ],
    renderingSource: `${WIX}/viewing-your-pages-source-code-the-way-search-engines-do`,
    limits: [
      {
        text: 'A page takes at most five structured data blocks, each under 7,000 characters.',
        source: `${WIX}/adding-structured-data-markup-to-your-sites-pages-2546962`,
      },
      {
        text: 'You can edit robots.txt only after connecting a domain, which a free site cannot do.',
        source: `${WIX}/blocking-ai-crawlers-from-your-site`,
      },
    ],
    pasteSchema: true,
    tried: null,
    account: 'Wix',
  },
  {
    id: 'squarespace',
    name: 'Squarespace',
    settings: {
      indexing: {
        text: "Set **Site Availability** to **Public**, and keep **Hide page from search results** off in each public page's **SEO** tab.",
        source: `${SQUARESPACE}/205815528`,
      },
      head: {
        text: 'Page settings › **SEO** tab › **SEO Title** and **SEO Description**.',
        source: `${SQUARESPACE}/206016198`,
      },
      social: {
        text: 'Page settings › **Social** tab.',
        source: `${SQUARESPACE}/205812778`,
      },
      alt: {
        text: "The image block's **Content** tab › **Image alt text**.",
        source: `${SQUARESPACE}/206542357`,
      },
      schema: {
        text: 'Squarespace adds its own for blog posts, events, local businesses, organizations, products and the website. Fill in your business details and product fields fully. Squarespace does not describe adding FAQ data; its general place for page code is page settings › **Advanced**, on plans with code injection.',
        source: `${SQUARESPACE}/206744067`,
      },
      sitemap: {
        text: 'Made for you once the site is public.',
        source: `${SQUARESPACE}/206543547`,
      },
      robots: {
        text: 'In **Settings › Crawlers**, leave **Block known artificial intelligence crawlers** and **Block Search engine crawlers** unchecked.',
        source: `${SQUARESPACE}/360022347072`,
      },
    },
    rendering: [
      "Squarespace's help center does not say how much of a current (7.1) page is in its first HTML, so run the check.",
    ],
    renderingSource: null,
    limits: [
      {
        text: "You cannot edit the sitemap, robots.txt or a page's source code, or remove the structured data Squarespace adds.",
        source: `${SQUARESPACE}/206543547`,
      },
      {
        text: 'Code injection needs the Core, Plus or Advanced plan, or one of some older plans.',
        source: `${SQUARESPACE}/205815908`,
      },
      {
        text: 'A trial site cannot be public, so no search engine or bot can check it before you pay for a plan.',
        source: `${SQUARESPACE}/205815528`,
      },
    ],
    pasteSchema: true,
    tried: null,
    account: 'Squarespace',
  },
  {
    id: 'wordpress',
    name: 'WordPress',
    intro:
      'There are two kinds of WordPress site: self-hosted, with the software from wordpress.org, and hosted on WordPress.com. Where they differ, both are given.',
    settings: {
      indexing: {
        text: 'Keep **Settings › Reading › Discourage search engines from indexing this site** off. On WordPress.com, also set **Site Visibility** to **Public**.',
        source: `${WP_ORG}/settings-reading-screen/`,
      },
      head: {
        text: "Self-hosted: the title comes from the page's title, and there is no description field, so use an SEO plugin. WordPress.com: **Jetpack › SEO › Content**.",
        source: `${WP_COM}/seo/optimize-posts-pages/`,
      },
      canonical: {
        text: 'WordPress adds one to single posts and pages.',
        source: 'https://developer.wordpress.org/reference/functions/rel_canonical/',
      },
      social: {
        text: 'Self-hosted: in your SEO plugin. WordPress.com: **Jetpack › SEO › Settings › Search & social previews**.',
        source: `${WP_COM}/seo/search-appearance/`,
      },
      alt: {
        text: "The Image block's **Alternative text**.",
        source: `${WP_ORG}/image-block/`,
      },
      schema: {
        text: 'Self-hosted: from your SEO or store plugin. A Custom HTML block takes a script only from a user allowed to post unfiltered HTML. WordPress.com: **Jetpack › SEO › Settings › Schema**, and **Schema type** on each post.',
        source: `${WP_COM}/seo/structured-data/`,
      },
      sitemap: {
        text: 'Self-hosted: made for you at `/wp-sitemap.xml`; an SEO plugin may use its own address. WordPress.com: `/sitemap.xml` on a public site.',
        source:
          'https://make.wordpress.org/core/2020/07/22/new-xml-sitemaps-functionality-in-wordpress-5-5/',
      },
      robots: {
        text: "Self-hosted: WordPress's own file blocks only `/wp-admin/`; check that a security or SEO plugin has not blocked AI bots. WordPress.com: **Jetpack › SEO › GEO › AI crawler access**, where every crawler is let in by default. **Prevent third-party sharing** overrides those switches while it is on.",
        source: `${WP_COM}/seo/control-ai-access/`,
      },
    },
    rendering: [
      "What is in the first HTML depends on your theme and plugins, and WordPress's documentation makes no general promise. Run the check after adding a page builder or a plugin that loads content.",
    ],
    renderingSource: null,
    limits: [
      {
        text: 'WordPress itself has no field for a page description. It needs a plugin or a change to the theme.',
        source: `${WP_ORG}/search-engine-optimization/`,
      },
      {
        text: 'On WordPress.com, editing robots.txt needs a paid plan with hosting features turned on.',
        source: `${WP_COM}/seo/seo-issues/`,
      },
      {
        text: 'WordPress.com limits how fast crawlers may ask for pages, on every plan and without exceptions.',
        source: `${WP_COM}/seo/crawler-rate-limits/`,
      },
    ],
    pasteSchema: false,
    tried: null,
    account: 'WordPress.com (self-hosted WordPress needs none)',
  },
  {
    id: 'shopify',
    name: 'Shopify',
    settings: {
      indexing: {
        text: 'On the **Online Store** page, set the access menu to **Public**. New stores start as **Private**, which hides every page from search engines.',
        source: `${SHOPIFY}/online-store/themes/password-page`,
      },
      head: {
        text: 'On each product, collection and page, **Search engine listing preview › Edit website SEO**. For the home page, **Online Store › Preferences**.',
        source: `${SHOPIFY}/promoting-marketing/seo/adding-keywords`,
      },
      canonical: {
        text: 'Added for you.',
        source: `${SHOPIFY}/promoting-marketing/seo/seo-overview`,
      },
      social: {
        text: "**Online Store › Preferences › Social sharing image and SEO**. A page's own featured image comes first.",
        source: `${SHOPIFY}/online-store/images/showing-social-media-thumbnail-images`,
      },
      alt: {
        text: 'On the product, click the image, then **Edit alt text**.',
        source: `${SHOPIFY}/promoting-marketing/seo/adding-keywords`,
      },
      schema: {
        text: "Shopify's themes add product data. Fill in each product's brand (vendor), SKU, barcode, price and stock so it is complete. Anything else, such as FAQ data, goes in the theme's code.",
        source: `${SHOPIFY}/promoting-marketing/seo/seo-overview`,
      },
      sitemap: {
        text: 'Made for you at `/sitemap.xml`.',
        source: `${SHOPIFY}/promoting-marketing/seo/find-site-map`,
      },
      robots: {
        text: 'Leave it as it is: Shopify does not block search or AI crawlers from public pages. If your theme has a `robots.txt.liquid` file, check that nobody has blocked AI bots in it.',
        source: `${SHOPIFY}/promoting-marketing/seo/troubleshooting-store-not-showing-on-search`,
      },
    },
    rendering: [
      'Shopify tells theme makers to put the first view of every page in HTML. An app can add its part, such as reviews, with JavaScript, and then it may not be in the HTML. Keep the price, description, delivery and returns in the theme itself.',
    ],
    renderingSource:
      'https://shopify.dev/docs/storefronts/themes/best-practices/performance/render-essential-content-server-side',
    limits: [
      {
        text: 'There is no switch for AI crawlers. Changing robots.txt means adding a theme file, which Shopify does not support.',
        source: `${SHOPIFY}/promoting-marketing/seo/editing-robots-txt`,
      },
      {
        text: "Your own structured data needs a change to the theme's code.",
        source: 'https://shopify.dev/docs/api/liquid/filters/structured_data',
      },
    ],
    pasteSchema: false,
    tried: null,
    account: 'Shopify (a development store)',
  },
];
