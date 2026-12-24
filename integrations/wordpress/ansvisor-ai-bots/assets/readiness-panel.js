/**
 * Ansvisor AI readiness: a sidebar in the block editor that checks the draft
 * being written (readiness-checks.js) as the writer types. Plain JavaScript on
 * WordPress's globals, no build step. The checks run here, in the browser;
 * only the optional "Your brand in AI answers" card asks the site's own REST
 * route, and only once an API key is saved (ansvisor-ai-bots.php).
 */
/* global window, document */
(function (wp, checks, config) {
  "use strict";
  if (!wp || !checks || !wp.plugins || !wp.element) return;

  const {
    createElement: h,
    Fragment,
    useEffect,
    useMemo,
    useState,
  } = wp.element;
  const { __, _n, sprintf } = wp.i18n;
  const { PanelBody, Button, Spinner, Notice, ExternalLink } = wp.components;
  const { useSelect, useDispatch } = wp.data;
  const PluginSidebar =
    (wp.editor && wp.editor.PluginSidebar) || wp.editPost.PluginSidebar;
  const PluginSidebarMoreMenuItem =
    (wp.editor && wp.editor.PluginSidebarMoreMenuItem) ||
    wp.editPost.PluginSidebarMoreMenuItem;

  const NAME = "ansvisor-readiness";
  /** Wait this long after the last keystroke before checking again. */
  const DEBOUNCE_MS = 800;

  // ---- The draft, read from the editor's blocks ----

  /** Blocks read as a whole, their inner blocks included: a list's items, a quote's paragraphs. */
  const WHOLE = new Set([
    "core/list",
    "core/quote",
    "core/pullquote",
    "core/table",
  ]);
  const TEXT_TAGS =
    "h1,h2,h3,h4,h5,h6,p,li,figcaption,summary,dt,dd,blockquote";
  const clean = (text) =>
    String(text || "")
      .replace(/\s+/g, " ")
      .trim();

  /** One block's saved HTML, read into the draft the checks take. */
  function readBlockHtml(html, clientId, draft) {
    const doc = new window.DOMParser().parseFromString(
      `<body>${html}</body>`,
      "text/html",
    );
    doc.body.querySelectorAll(TEXT_TAGS).forEach((el) => {
      const tag = el.tagName.toLowerCase();
      if (tag !== "blockquote" && el.closest("blockquote")) return;
      // A list item's own text: a nested list is read as its own items.
      if (tag === "li") {
        const copy = el.cloneNode(true);
        copy.querySelectorAll("ul, ol").forEach((list) => list.remove());
        draft.blocks.push({ tag, text: clean(copy.textContent), clientId });
        return;
      }
      if (
        el.parentElement &&
        el.parentElement.closest("li,figcaption,summary,dt,dd")
      )
        return;
      draft.blocks.push({ tag, text: clean(el.textContent), clientId });
    });
    doc.body.querySelectorAll("ul, ol").forEach((list) => {
      draft.lists.push({
        items: [...list.children].filter((c) => c.tagName === "LI").length,
      });
    });
    doc.body.querySelectorAll("table").forEach((table) => {
      draft.tables.push({
        head: !!table.querySelector("thead"),
        body: !!table.querySelector("tbody"),
      });
    });
    doc.body.querySelectorAll("img").forEach((img) => {
      const role = (img.getAttribute("role") || "").trim().toLowerCase();
      draft.images.push({
        // The image block saves alt="" until one is written: here that's a missing alt.
        alt: img.getAttribute("alt"),
        decorative:
          role === "presentation" ||
          role === "none" ||
          (img.getAttribute("aria-hidden") || "").trim().toLowerCase() ===
            "true",
        clientId,
      });
    });
    doc.body
      .querySelectorAll("a[href]")
      .forEach((a) => draft.links.push(a.getAttribute("href")));
    draft.details += doc.body.querySelectorAll("details").length;
  }

  function walk(blocks, draft) {
    for (const block of blocks) {
      if (!block || !block.name) continue;
      if (
        block.innerBlocks &&
        block.innerBlocks.length &&
        !WHOLE.has(block.name)
      ) {
        if (block.name === "core/details") draft.details += 1;
        walk(block.innerBlocks, draft);
        continue;
      }
      let html = "";
      try {
        html = wp.blocks.getBlockContent(block);
      } catch {
        continue;
      }
      if (html) readBlockHtml(html, block.clientId, draft);
    }
  }

  /** The draft as readiness-checks.js reads it. */
  function readDraft(title, blocks) {
    const draft = {
      title: clean(title),
      language: config.language || "en",
      now: Date.now(),
      siteHost: config.siteHost || "",
      blocks: [],
      lists: [],
      tables: [],
      images: [],
      links: [],
      details: 0,
    };
    walk(blocks, draft);
    return draft;
  }

  // ---- Copy ----

  const GROUPS = [
    { key: "content", label: __("Content", "ansvisor-ai-bots") },
    { key: "structure", label: __("Structure", "ansvisor-ai-bots") },
    { key: "authority", label: __("Authority", "ansvisor-ai-bots") },
    { key: "eeat", label: __("E-E-A-T", "ansvisor-ai-bots") },
  ];

  /** Each check's name and its one-line fix, shortened from Site Audit's rubric. */
  const COPY = {
    "direct-answer": {
      name: __("Direct answer", "ansvisor-ai-bots"),
      fix: __(
        "Open with a short paragraph (1–2 sentences) that answers the title's question, then expand.",
        "ansvisor-ai-bots",
      ),
      go: __("Go to first block", "ansvisor-ai-bots"),
    },
    length: {
      name: __("Page length", "ansvisor-ai-bots"),
      fix: __(
        "Aim for 800 to 3,000 words: add examples and sections, or split a very long page.",
        "ansvisor-ai-bots",
      ),
    },
    readability: {
      name: __("Readability", "ansvisor-ai-bots"),
      fix: __(
        "Shorten sentences and use plainer words, about 16 words a sentence.",
        "ansvisor-ai-bots",
      ),
    },
    "promotional-tone": {
      name: __("Promotional tone", "ansvisor-ai-bots"),
      fix: __(
        "Replace hype words and exclamation marks with facts: a number, a comparison or a source.",
        "ansvisor-ai-bots",
      ),
    },
    "sub-query-coverage": {
      name: __("FAQ section", "ansvisor-ai-bots"),
      fix: __(
        "Add an FAQ section that answers 3–5 questions readers ask about this topic.",
        "ansvisor-ai-bots",
      ),
    },
    "h2-coverage": {
      name: __("H2 coverage", "ansvisor-ai-bots"),
      fix: __(
        "Break the text into 3–6 H2 sections, each answering one sub-question.",
        "ansvisor-ai-bots",
      ),
    },
    "question-headings": {
      name: __("Question headings", "ansvisor-ai-bots"),
      fix: __(
        "Rephrase two or more subheadings as the questions readers ask, and answer each right below it.",
        "ansvisor-ai-bots",
      ),
    },
    lists: {
      name: __("Lists", "ansvisor-ai-bots"),
      fix: __(
        "Turn steps or reasons into a real list with at least three items.",
        "ansvisor-ai-bots",
      ),
    },
    tables: {
      name: __("Tables", "ansvisor-ai-bots"),
      fix: __(
        "Put specs, prices or comparisons in a table block with a header row.",
        "ansvisor-ai-bots",
      ),
    },
    "alt-text": {
      name: __("Alt text", "ansvisor-ai-bots"),
      fix: __(
        "Describe what each image shows in its Alternative text.",
        "ansvisor-ai-bots",
      ),
      go: __("Go to image", "ansvisor-ai-bots"),
    },
    "statistic-density": {
      name: __("Statistics", "ansvisor-ai-bots"),
      fix: __(
        "Back claims with real numbers: percentages, amounts, durations.",
        "ansvisor-ai-bots",
      ),
    },
    "outbound-authority-links": {
      name: __("Authority links", "ansvisor-ai-bots"),
      fix: __(
        "Link to two or more primary sources, such as a government, research or standards site.",
        "ansvisor-ai-bots",
      ),
    },
    "stale-year": {
      name: __("Out-of-date year", "ansvisor-ai-bots"),
      fix: __(
        "Update the year in the title to this year, or leave the year out if the page isn't about one.",
        "ansvisor-ai-bots",
      ),
    },
    "first-person": {
      name: __("First-person evidence", "ansvisor-ai-bots"),
      fix: __(
        "Say what you tested or saw yourself: 'we tested', 'in our experience'.",
        "ansvisor-ai-bots",
      ),
    },
  };

  const BANDS = {
    strong: __("Strong", "ansvisor-ai-bots"),
    improve: __("Can improve", "ansvisor-ai-bots"),
    needsWork: __("Needs work", "ansvisor-ai-bots"),
  };
  const COLORS = {
    strong: "#4ab866",
    improve: "#f0b849",
    needsWork: "#cc1818",
  };
  const bandOf = (value) =>
    value >= 80 ? "strong" : value >= 60 ? "improve" : "needsWork";
  const toFix = (r) => r.status === "warn" || r.status === "fail";

  // ---- Pieces ----

  const ICON = h(
    "svg",
    { viewBox: "0 0 24 24", width: 24, height: 24, "aria-hidden": true },
    h("path", {
      d: "M12 3l8 18h-3.2l-1.8-4.2H9l-1.8 4.2H4L12 3zm0 6.2L10.1 14h3.8L12 9.2z",
    }),
  );

  function StatusIcon({ status }) {
    const color =
      status === "pass" ? "#4ab866" : status === "warn" ? "#f0b849" : "#cc1818";
    const mark =
      status === "pass"
        ? h("path", {
            d: "M4.8 8.2l2.1 2.1 4.3-4.4",
            stroke: "#fff",
            strokeWidth: 1.6,
            fill: "none",
          })
        : status === "warn"
          ? h("path", {
              d: "M8 4.5v4.5M8 11v.5",
              stroke: "#fff",
              strokeWidth: 1.8,
              strokeLinecap: "round",
            })
          : h("path", {
              d: "M5.5 5.5l5 5m0-5l-5 5",
              stroke: "#fff",
              strokeWidth: 1.6,
            });
    return h(
      "svg",
      {
        className: "ansvisor-readiness__icon",
        viewBox: "0 0 16 16",
        "aria-hidden": true,
      },
      h("circle", { cx: 8, cy: 8, r: 7, fill: color }),
      mark,
    );
  }

  function Ring({ value }) {
    const color = value === null ? "#f0f0f0" : COLORS[bandOf(value)];
    return h(
      "div",
      { className: "ansvisor-readiness__ring" },
      h(
        "svg",
        { viewBox: "0 0 36 36", "aria-hidden": true },
        h("circle", {
          cx: 18,
          cy: 18,
          r: 15.5,
          fill: "none",
          stroke: "#f0f0f0",
          strokeWidth: 3.5,
        }),
        value !== null &&
          h("circle", {
            cx: 18,
            cy: 18,
            r: 15.5,
            fill: "none",
            stroke: color,
            strokeWidth: 3.5,
            strokeDasharray: `${value} 100`,
            pathLength: 100,
          }),
      ),
      h("b", null, value === null ? "–" : value),
    );
  }

  function Check({ result, onGo }) {
    const copy = COPY[result.key];
    const count =
      result.key === "alt-text" && result.count
        ? sprintf(
            _n("%d image", "%d images", result.count, "ansvisor-ai-bots"),
            result.count,
          )
        : null;
    return h(
      "div",
      { className: "ansvisor-readiness__check" },
      h(StatusIcon, { status: result.status }),
      h(
        "div",
        null,
        h(
          "div",
          { className: "ansvisor-readiness__name" },
          copy.name,
          count && h("span", { className: "ansvisor-readiness__badge" }, count),
        ),
        h("div", { className: "ansvisor-readiness__fix" }, copy.fix),
        copy.go &&
          result.at &&
          h(
            Button,
            {
              variant: "link",
              className: "ansvisor-readiness__go",
              onClick: () => onGo(result.at),
            },
            copy.go,
          ),
      ),
    );
  }

  function Group({ group, results, onGo }) {
    const own = results.filter(
      (r) => r.category === group.key && r.status !== "na",
    );
    if (own.length === 0) return null;
    const failing = own.filter(toFix);
    const passed = own.filter((r) => r.status === "pass");
    const badge = failing.length
      ? h(
          "span",
          { className: "ansvisor-readiness__badge is-error" },
          sprintf(__("%d to fix", "ansvisor-ai-bots"), failing.length),
        )
      : h(
          "span",
          { className: "ansvisor-readiness__badge is-success" },
          __("All pass", "ansvisor-ai-bots"),
        );
    return h(
      PanelBody,
      {
        title: h(Fragment, null, group.label, " ", badge),
        initialOpen: failing.length > 0,
      },
      failing.map((r) => h(Check, { key: r.key, result: r, onGo })),
      passed.length > 0 &&
        h(
          "div",
          { className: "ansvisor-readiness__passed" },
          h(StatusIcon, { status: "pass" }),
          sprintf(
            /* translators: 1: how many checks passed, 2: their names. */
            __("%1$d passed: %2$s", "ansvisor-ai-bots"),
            passed.length,
            passed.map((r) => COPY[r.key].name).join(", "),
          ),
        ),
    );
  }

  function Score({ analysis }) {
    const failing = analysis.results.filter(toFix).length;
    const ran = analysis.results.filter((r) => r.status !== "na").length;
    let sub;
    if (failing === 0) {
      sub = sprintf(
        _n("%d check passes.", "All %d checks pass.", ran, "ansvisor-ai-bots"),
        ran,
      );
    } else {
      sub = sprintf(
        /* translators: 1: checks to fix, 2: checks run. */
        __("%1$d of %2$d checks to fix.", "ansvisor-ai-bots"),
        failing,
        ran,
      );
      if (analysis.fixed > analysis.total) {
        sub +=
          " " +
          sprintf(
            __("Fixing them could raise this to about %d.", "ansvisor-ai-bots"),
            analysis.fixed,
          );
      }
    }
    return h(
      Fragment,
      null,
      h(
        "div",
        { className: "ansvisor-readiness__score" },
        h(Ring, { value: analysis.total }),
        h(
          "div",
          null,
          h(
            "div",
            { className: "ansvisor-readiness__band" },
            BANDS[analysis.band],
          ),
          h("div", { className: "ansvisor-readiness__sub" }, sub),
        ),
      ),
      h(
        "div",
        { className: "ansvisor-readiness__bars" },
        GROUPS.filter((g) => analysis.categories[g.key] !== null).map((g) => {
          const value = analysis.categories[g.key];
          return h(
            Fragment,
            { key: g.key },
            h("span", null, g.label),
            h(
              "span",
              { className: "ansvisor-readiness__bar" },
              h("i", {
                style: {
                  width: `${value}%`,
                  background: COLORS[bandOf(value)],
                },
              }),
            ),
            h("span", null, value),
          );
        }),
      ),
      failing === 0 &&
        h(
          Notice,
          {
            status: "success",
            isDismissible: false,
            className: "ansvisor-readiness__notice",
          },
          __(
            "Ready for AI answers. After you publish, Site Audit also checks the live page: schema, speed and AI bot access.",
            "ansvisor-ai-bots",
          ),
        ),
    );
  }

  function Visibility() {
    const [state, setState] = useState(
      config.connected ? { loading: true } : null,
    );
    useEffect(() => {
      if (!config.connected) return;
      let live = true;
      wp.apiFetch({ path: "/ansvisor/v1/visibility" })
        .then((data) => live && setState({ data }))
        .catch(() => live && setState({ error: true }));
      return () => {
        live = false;
      };
    }, []);

    if (!config.connected) {
      return h(
        PanelBody,
        {
          title: __("Your brand in AI answers", "ansvisor-ai-bots"),
          initialOpen: true,
        },
        h(
          Notice,
          {
            status: "info",
            isDismissible: false,
            className: "ansvisor-readiness__notice",
          },
          __(
            "See how often ChatGPT, Gemini and AI Overviews mention your brand, next to your draft.",
            "ansvisor-ai-bots",
          ),
          config.settingsUrl &&
            h(
              "div",
              null,
              h(
                "a",
                { href: config.settingsUrl },
                __("Add API key", "ansvisor-ai-bots"),
              ),
            ),
        ),
        h(
          "p",
          { className: "ansvisor-readiness__sub" },
          __(
            "The checks above run in your browser. Nothing leaves this site until you add a key.",
            "ansvisor-ai-bots",
          ),
        ),
      );
    }

    let body;
    if (state.loading) body = h(Spinner);
    else if (state.error || !state.data || state.data.score === null) {
      body = h(
        "p",
        { className: "ansvisor-readiness__sub" },
        __(
          "Couldn't read your brand's visibility. Check the API key and brand in Settings.",
          "ansvisor-ai-bots",
        ),
      );
    } else {
      const { score, change, brand } = state.data;
      body = h(
        Fragment,
        null,
        h(
          "div",
          { className: "ansvisor-readiness__kpi" },
          h("b", null, `${score}%`),
          typeof change === "number" &&
            change !== 0 &&
            h(
              "span",
              { className: change > 0 ? "is-up" : "is-down" },
              sprintf(
                change > 0
                  ? __("▲ %d pts in 30 days", "ansvisor-ai-bots")
                  : __("▼ %d pts in 30 days", "ansvisor-ai-bots"),
                Math.abs(change),
              ),
            ),
        ),
        h(
          "p",
          { className: "ansvisor-readiness__sub" },
          sprintf(
            __(
              "Visibility for %s in AI answers, last 30 days.",
              "ansvisor-ai-bots",
            ),
            brand,
          ),
        ),
        config.appUrl &&
          h(
            ExternalLink,
            { href: config.appUrl + "/dashboard" },
            __("Open in Ansvisor", "ansvisor-ai-bots"),
          ),
      );
    }
    return h(
      PanelBody,
      {
        title: __("Your brand in AI answers", "ansvisor-ai-bots"),
        initialOpen: true,
      },
      body,
    );
  }

  // ---- The sidebar ----

  function Panel() {
    const { title, blocks } = useSelect((select) => ({
      title: select("core/editor").getEditedPostAttribute("title"),
      blocks: select("core/block-editor").getBlocks(),
    }));
    const { selectBlock } = useDispatch("core/block-editor");
    const [analysis, setAnalysis] = useState(null);
    const draftKey = useMemo(() => ({ title, blocks }), [title, blocks]);

    useEffect(() => {
      const timer = window.setTimeout(
        () =>
          setAnalysis(
            checks.analyze(readDraft(draftKey.title, draftKey.blocks)),
          ),
        analysis === null ? 0 : DEBOUNCE_MS,
      );
      return () => window.clearTimeout(timer);
      // The first check runs at once; later ones wait for a pause in typing.
    }, [draftKey]);

    const onGo = (at) => {
      if (!at || !at.clientId) return;
      selectBlock(at.clientId);
      const node = document.querySelector(`[data-block="${at.clientId}"]`);
      if (node) node.scrollIntoView({ behavior: "smooth", block: "center" });
    };

    let body;
    if (analysis === null) {
      body = h(
        "div",
        { className: "ansvisor-readiness__score" },
        h(Ring, { value: null }),
        h(
          "div",
          { className: "ansvisor-readiness__band" },
          h(Spinner),
          __("Checking your draft…", "ansvisor-ai-bots"),
        ),
      );
    } else if (analysis.tooShort) {
      body = h(
        "div",
        { className: "ansvisor-readiness__score" },
        h(Ring, { value: null }),
        h(
          "div",
          null,
          h(
            "div",
            { className: "ansvisor-readiness__band" },
            __("Too short to score", "ansvisor-ai-bots"),
          ),
          h(
            "div",
            { className: "ansvisor-readiness__sub" },
            __(
              "Write a few paragraphs: the draft is checked as you write.",
              "ansvisor-ai-bots",
            ),
          ),
        ),
      );
    } else {
      body = h(
        Fragment,
        null,
        h(Score, { analysis }),
        h(
          "div",
          { className: "ansvisor-readiness__meta" },
          h("span", { className: "ansvisor-readiness__dot" }),
          sprintf(
            _n(
              "Checked as you write · %s word",
              "Checked as you write · %s words",
              analysis.words,
              "ansvisor-ai-bots",
            ),
            analysis.words.toLocaleString(),
          ),
        ),
        GROUPS.map((group) =>
          h(Group, { key: group.key, group, results: analysis.results, onGo }),
        ),
      );
    }

    return h(
      Fragment,
      null,
      h(
        PluginSidebarMoreMenuItem,
        { target: NAME, icon: ICON },
        __("Ansvisor AI readiness", "ansvisor-ai-bots"),
      ),
      h(
        PluginSidebar,
        {
          name: NAME,
          title: __("Ansvisor AI readiness", "ansvisor-ai-bots"),
          icon: ICON,
        },
        h("div", { className: "ansvisor-readiness" }, body, h(Visibility)),
      ),
    );
  }

  wp.plugins.registerPlugin(NAME, { render: Panel, icon: ICON });
})(window.wp, window.AnsvisorReadiness, window.ansvisorReadinessConfig || {});
