// Ansvisor AI readiness checks: a Screaming Frog SEO Spider Custom JavaScript
// snippet (type: Extraction). It reproduces Ansvisor Site Audit's deterministic
// signals (rubric v1.5) on every crawled HTML page.
//
// Each returned value reads "<signal key>: <pass|warn|fail|na> (<what it saw>)".
// The keys and the rubric entries they follow are listed in signals.json and
// the README. server/src/lib/audit/screaming-frog-pack.test.js runs this file
// against the server's rules, so change both together.
//
// To return fewer values, list the signal keys you want, e.g.
// var ONLY = ['h1-quality', 'meta-description'];
var ONLY = [];

var pageUrl = location.href;

function collapse(value) {
  return String(value == null ? "" : value)
    .replace(/\s+/g, " ")
    .trim();
}

function all(selector) {
  return Array.prototype.slice.call(document.querySelectorAll(selector));
}

// Content of the first <meta> with this name or property, trimmed.
function meta(key) {
  var el = document.querySelector(
    'meta[name="' + key + '"], meta[property="' + key + '"]',
  );
  var value = el ? el.getAttribute("content") : null;
  return typeof value === "string" ? value.trim() : null;
}

// The body's text without scripts, styles, noscript, template and svg.
function bodyText() {
  var skip = { script: 1, style: 1, noscript: 1, template: 1, svg: 1 };
  var parts = [];
  function walk(node) {
    var children = node.childNodes || [];
    for (var i = 0; i < children.length; i++) {
      var child = children[i];
      if (child.nodeType === 3) parts.push(child.nodeValue);
      else if (
        child.nodeType === 1 &&
        !skip[String(child.tagName).toLowerCase()]
      )
        walk(child);
    }
  }
  if (document.body) walk(document.body);
  return collapse(parts.join(""));
}

var text = bodyText();
var wordCount = text ? text.split(/\s+/).length : 0;

// Every JSON-LD block, its @graph and arrays flattened into typed nodes.
function readJsonLd() {
  var nodes = [];
  var total = 0;
  var valid = 0;
  all('script[type="application/ld+json"]').forEach(function (el) {
    total += 1;
    var parsed;
    try {
      parsed = JSON.parse(el.textContent);
    } catch (e) {
      return;
    }
    valid += 1;
    var items = Array.isArray(parsed) ? parsed : [parsed];
    items.forEach(function (item) {
      if (!item || typeof item !== "object") return;
      if (Array.isArray(item["@graph"])) {
        var context = item["@context"];
        item["@graph"].forEach(function (n) {
          if (!n || typeof n !== "object") return;
          if (context !== undefined && n["@context"] === undefined) {
            nodes.push(Object.assign({ "@context": context }, n));
          } else {
            nodes.push(n);
          }
        });
      } else {
        nodes.push(item);
      }
    });
  });
  return { nodes: nodes, total: total, valid: valid };
}

var jsonLd = readJsonLd();

// Every typed node, the nested ones too, each once.
function allNodes(nodes) {
  var out = [];
  var seen = [];
  function walk(value) {
    if (Array.isArray(value)) {
      value.forEach(walk);
      return;
    }
    if (!value || typeof value !== "object" || seen.indexOf(value) !== -1)
      return;
    seen.push(value);
    if (value["@type"]) out.push(value);
    Object.keys(value).forEach(function (k) {
      walk(value[k]);
    });
  }
  walk(nodes);
  return out;
}

function typesOf(node) {
  var t = node && node["@type"];
  if (!t) return [];
  return (Array.isArray(t) ? t : [t])
    .filter(function (x) {
      return typeof x === "string";
    })
    .map(function (x) {
      return x.toLowerCase();
    });
}

// The page's links to http(s) pages, split by host.
function readLinks() {
  var host = "";
  try {
    host = new URL(pageUrl).host;
  } catch (e) {
    host = "";
  }
  var internal = [];
  var external = [];
  all("a[href]").forEach(function (el) {
    var href = (el.getAttribute("href") || "").trim();
    if (
      !href ||
      href.indexOf("#") === 0 ||
      href.indexOf("mailto:") === 0 ||
      href.indexOf("tel:") === 0 ||
      href.indexOf("javascript:") === 0
    ) {
      return;
    }
    try {
      var u = new URL(href, pageUrl);
      if (u.protocol !== "http:" && u.protocol !== "https:") return;
      if (u.host === host) internal.push(u);
      else external.push(u);
    } catch (e) {
      /* a malformed href is skipped */
    }
  });
  return { internal: internal, external: external };
}

var links = readLinks();

// Dates from JSON-LD, <time datetime> and article meta, as milliseconds.
function readDates() {
  var out = [];
  function push(v) {
    if (!v || typeof v !== "string") return;
    var t = Date.parse(v);
    if (!isNaN(t)) out.push(t);
  }
  jsonLd.nodes.forEach(function (n) {
    push(n.datePublished);
    push(n.dateModified);
  });
  all("time[datetime]").forEach(function (el) {
    push(el.getAttribute("datetime"));
  });
  push(meta("article:published_time"));
  push(meta("article:modified_time"));
  return out;
}

var HIGH_VALUE_TYPES = [
  "article",
  "newsarticle",
  "blogposting",
  "product",
  "faqpage",
  "howto",
  "recipe",
  "review",
  "qapage",
  "techarticle",
  "medicalwebpage",
  "event",
  "softwareapplication",
];

function tiered(value, passAt, warnAt) {
  if (value >= passAt) return "pass";
  if (value >= warnAt) return "warn";
  return "fail";
}

var CHECKS = [
  {
    key: "structural-depth",
    run: function () {
      var present = {};
      var skips = 0;
      var prev = 0;
      all("h1, h2, h3, h4, h5, h6").forEach(function (el) {
        var lvl = Number(String(el.tagName).replace(/[^1-6]/g, ""));
        present[lvl] = true;
        if (prev && lvl > prev + 1) skips += 1;
        prev = lvl;
      });
      var levels = Object.keys(present).sort();
      var nesting = present[1] && present[2] && present[3];
      var status =
        nesting && skips === 0 ? "pass" : levels.length >= 2 ? "warn" : "fail";
      return [
        status,
        "levels H" + (levels.join(",H") || "-") + ", " + skips + " skipped",
      ];
    },
  },
  {
    key: "internal-linking",
    run: function () {
      var n = links.internal.length;
      return [tiered(n, 5, 1), n + " internal links"];
    },
  },
  {
    key: "json-ld-presence",
    run: function () {
      return [
        jsonLd.total > 0 ? "pass" : "fail",
        jsonLd.total + " JSON-LD blocks",
      ];
    },
  },
  {
    key: "json-ld-validity",
    run: function () {
      if (jsonLd.total === 0) return ["fail", "no JSON-LD blocks"];
      var wellFormed = jsonLd.nodes.filter(function (n) {
        var declares = JSON.stringify(
          n["@context"] == null ? "" : n["@context"],
        )
          .toLowerCase()
          .indexOf("schema.org");
        return declares !== -1 && typesOf(n).length > 0;
      }).length;
      var status = "fail";
      if (jsonLd.valid === jsonLd.total && wellFormed > 0) status = "pass";
      else if (jsonLd.valid > 0 && wellFormed > 0) status = "warn";
      return [
        status,
        jsonLd.valid +
          "/" +
          jsonLd.total +
          " blocks parse, " +
          wellFormed +
          " schema.org nodes",
      ];
    },
  },
  {
    key: "json-ld-relevance",
    run: function () {
      var types = [];
      jsonLd.nodes.forEach(function (n) {
        types = types.concat(typesOf(n));
      });
      if (types.length === 0) return ["fail", "no types"];
      var high = types.some(function (t) {
        return HIGH_VALUE_TYPES.indexOf(t) !== -1;
      });
      var unique = types.filter(function (t, i) {
        return types.indexOf(t) === i;
      });
      return [high ? "pass" : "warn", unique.slice(0, 8).join(", ")];
    },
  },
  {
    key: "faq-schema",
    run: function () {
      var faq = allNodes(jsonLd.nodes).filter(function (n) {
        return typesOf(n).indexOf("faqpage") !== -1;
      })[0];
      var qa = faq && Array.isArray(faq.mainEntity) ? faq.mainEntity.length : 0;
      return [
        faq && qa >= 2 ? "pass" : "fail",
        faq ? qa + " questions" : "no FAQPage",
      ];
    },
  },
  {
    key: "title-tag",
    run: function () {
      var titles = all("head title").filter(function (el) {
        return !el.closest("svg");
      });
      if (titles.length === 0) return ["fail", "no <title> in <head>"];
      var t = collapse(titles[0].textContent);
      if (!t) return ["fail", "empty <title>"];
      var issues = [];
      if (titles.length > 1) issues.push(titles.length + " <title> tags");
      if (t.length < 15) issues.push("too short");
      else if (t.length > 65) issues.push("too long");
      var names = [];
      var site = meta("og:site_name");
      if (site) names.push(collapse(site).toLowerCase());
      allNodes(jsonLd.nodes).forEach(function (n) {
        if (
          typesOf(n).indexOf("organization") !== -1 &&
          typeof n.name === "string" &&
          n.name.trim()
        ) {
          names.push(collapse(n.name).toLowerCase());
        }
      });
      if (names.indexOf(t.toLowerCase()) !== -1)
        issues.push("only the site name");
      return [
        issues.length ? "warn" : "pass",
        t.length + " chars" + (issues.length ? ", " + issues.join(", ") : ""),
      ];
    },
  },
  {
    key: "h1-quality",
    run: function () {
      var h1s = all("h1");
      var len = h1s.length ? collapse(h1s[0].textContent).length : 0;
      var status = "fail";
      if (h1s.length === 1 && len >= 20 && len <= 70) status = "pass";
      else if (h1s.length >= 1 && len >= 10 && len <= 90) status = "warn";
      return [status, h1s.length + " H1, first " + len + " chars"];
    },
  },
  {
    key: "h2-coverage",
    run: function () {
      var n = all("h2").length;
      return [tiered(n, 3, 1), n + " H2"];
    },
  },
  {
    key: "lists",
    run: function () {
      var lists = all("ul, ol");
      var withThree = lists.filter(function (el) {
        return (
          Array.prototype.filter.call(el.children, function (c) {
            return String(c.tagName).toLowerCase() === "li";
          }).length >= 3
        );
      }).length;
      var status =
        withThree >= 1 ? "pass" : lists.length >= 1 ? "warn" : "fail";
      return [status, lists.length + " lists, " + withThree + " with 3+ items"];
    },
  },
  {
    key: "tables",
    run: function () {
      var tables = all("table");
      var structured = tables.filter(function (el) {
        return el.querySelector("thead") && el.querySelector("tbody");
      }).length;
      var status =
        structured >= 1 ? "pass" : tables.length >= 1 ? "warn" : "fail";
      return [
        status,
        tables.length + " tables, " + structured + " with thead and tbody",
      ];
    },
  },
  {
    key: "alt-text",
    run: function () {
      var imgs = all("img");
      if (imgs.length === 0) return ["na", "no images"];
      var meaningful = 0;
      var withAlt = 0;
      imgs.forEach(function (img) {
        var alt = img.getAttribute("alt");
        var role = (img.getAttribute("role") || "").trim().toLowerCase();
        var hidden =
          (img.getAttribute("aria-hidden") || "").trim().toLowerCase() ===
          "true";
        if (typeof alt === "string" && alt.trim().length > 0) {
          meaningful += 1;
          withAlt += 1;
        } else if (
          !(
            (typeof alt === "string" && alt.trim() === "") ||
            role === "presentation" ||
            role === "none" ||
            hidden
          )
        ) {
          meaningful += 1;
        }
      });
      if (meaningful === 0) return ["na", "only decorative images"];
      var ratio = withAlt / meaningful;
      return [
        tiered(ratio, 0.8, 0.5),
        withAlt + "/" + meaningful + " images described",
      ];
    },
  },
  {
    key: "open-graph",
    run: function () {
      var tags = ["og:title", "og:description", "og:image", "og:type"];
      var missing = tags.filter(function (t) {
        return !meta(t);
      });
      var n = tags.length - missing.length;
      var status = n === 4 ? "pass" : n >= 1 ? "warn" : "fail";
      return [
        status,
        n + "/4" + (missing.length ? ", missing " + missing.join(" ") : ""),
      ];
    },
  },
  {
    key: "citation-density",
    run: function () {
      var per1000 =
        wordCount > 0 ? (links.external.length / wordCount) * 1000 : 0;
      return [
        tiered(per1000, 2, 1),
        links.external.length +
          " outbound links, " +
          per1000.toFixed(1) +
          " per 1,000 words",
      ];
    },
  },
  {
    key: "statistic-density",
    run: function () {
      var matches =
        text.match(
          /(\$|€|£|₺|%)?\s?\d[\d.,]*\s?(%|percent|million|billion|k\b)?/gi,
        ) || [];
      var numeric = matches.filter(function (m) {
        return /\d/.test(m);
      }).length;
      var per1000 = wordCount > 0 ? (numeric / wordCount) * 1000 : 0;
      return [
        tiered(per1000, 3, 1.5),
        numeric + " numbers, " + per1000.toFixed(1) + " per 1,000 words",
      ];
    },
  },
  {
    key: "quotations",
    run: function () {
      var n = all("blockquote, q").length;
      return [n >= 1 ? "pass" : "fail", n + " quotations"];
    },
  },
  {
    key: "author-byline",
    run: function () {
      var schema = jsonLd.nodes.some(function (n) {
        var a = n.author;
        if (!a) return false;
        return (Array.isArray(a) ? a : [a]).some(function (x) {
          return typeof x === "string" ? x.trim() : x && x.name;
        });
      });
      var metaAuthor = Boolean(meta("author"));
      var markup =
        all('a[rel="author"], [class*="byline" i], [class*="author" i]')
          .length > 0;
      var byline = /\bby\s+[A-Z][a-z]+(?:\s+[A-Z][a-z]+)?/.test(
        text.slice(0, 2000),
      );
      var found = [];
      if (schema) found.push("schema");
      if (metaAuthor) found.push("meta");
      if (markup) found.push("markup");
      if (byline) found.push("text");
      return [found.length ? "pass" : "fail", found.join(", ") || "none"];
    },
  },
  {
    key: "date-markup",
    run: function () {
      var n = readDates().length;
      return [n > 0 ? "pass" : "fail", n + " dates in markup"];
    },
  },
  {
    key: "freshness",
    run: function () {
      var dates = readDates();
      if (dates.length === 0) return ["fail", "no date markup"];
      var newest = Math.max.apply(null, dates);
      var ageDays = Math.floor((Date.now() - newest) / (1000 * 60 * 60 * 24));
      var status = ageDays <= 365 ? "pass" : ageDays <= 730 ? "warn" : "fail";
      return [
        status,
        "newest " +
          new Date(newest).toISOString().slice(0, 10) +
          ", " +
          ageDays +
          " days",
      ];
    },
  },
  {
    key: "length",
    run: function () {
      var status = "fail";
      if (wordCount >= 800 && wordCount <= 3000) status = "pass";
      else if (
        (wordCount >= 400 && wordCount < 800) ||
        (wordCount > 3000 && wordCount <= 5000)
      ) {
        status = "warn";
      }
      return [status, wordCount + " words"];
    },
  },
  {
    key: "youtube-embed",
    run: function () {
      var found =
        all(
          'iframe[src*="youtube.com"], iframe[src*="youtube-nocookie.com"], iframe[src*="youtu.be"]',
        ).length > 0;
      return [found ? "pass" : "fail", found ? "YouTube embed" : "none"];
    },
  },
  {
    key: "https",
    run: function () {
      var secure = location.protocol === "https:";
      var mixed = 0;
      if (secure) {
        all(
          "script[src], link[href], img[src], iframe[src], source[src]",
        ).forEach(function (el) {
          var ref = el.getAttribute("src") || el.getAttribute("href") || "";
          if (/^http:\/\//i.test(ref)) mixed += 1;
        });
      }
      var status = secure && mixed === 0 ? "pass" : secure ? "warn" : "fail";
      return [
        status,
        (secure ? "HTTPS" : "not HTTPS") + ", " + mixed + " http:// resources",
      ];
    },
  },
  {
    key: "canonical",
    run: function () {
      var el = document.querySelector('link[rel="canonical"]');
      var href = el ? el.getAttribute("href") : null;
      return [href && href.trim() ? "pass" : "fail", href || "none"];
    },
  },
  {
    key: "viewport",
    run: function () {
      return meta("viewport") ? ["pass", "present"] : ["fail", "missing"];
    },
  },
  {
    key: "twitter-card",
    run: function () {
      var card = meta("twitter:card");
      var image = meta("twitter:image");
      var status = card && image ? "pass" : card ? "warn" : "fail";
      return [status, (card || "no card") + (image ? ", image" : ", no image")];
    },
  },
  {
    key: "meta-description",
    run: function () {
      var d = meta("description");
      var len = d ? d.length : 0;
      var status = len >= 80 && len <= 160 ? "pass" : len > 0 ? "warn" : "fail";
      return [status, len + " chars"];
    },
  },
  {
    key: "privacy-terms",
    run: function () {
      var privacy = false;
      var terms = false;
      all("a[href]").forEach(function (el) {
        var blob =
          (el.getAttribute("href") || "").toLowerCase() +
          " " +
          (el.textContent || "").toLowerCase();
        if (/privacy/.test(blob)) privacy = true;
        if (/terms|tos\b|conditions/.test(blob)) terms = true;
      });
      var status =
        privacy && terms ? "pass" : privacy || terms ? "warn" : "fail";
      return [
        status,
        "privacy " +
          (privacy ? "yes" : "no") +
          ", terms " +
          (terms ? "yes" : "no"),
      ];
    },
  },
  {
    key: "contact-info",
    run: function () {
      var found = [];
      if (all('a[href^="mailto:"]').length) found.push("mailto");
      if (all('a[href^="tel:"]').length) found.push("tel");
      var contact = all("a[href]").some(function (el) {
        var blob =
          (el.getAttribute("href") || "").toLowerCase() +
          " " +
          (el.textContent || "").toLowerCase();
        return /contact|iletişim|kontakt/.test(blob);
      });
      if (contact) found.push("contact link");
      if (/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i.test(text))
        found.push("email in text");
      return [found.length ? "pass" : "fail", found.join(", ") || "none"];
    },
  },
];

var results = CHECKS.filter(function (check) {
  return ONLY.length === 0 || ONLY.indexOf(check.key) !== -1;
}).map(function (check) {
  var out;
  try {
    out = check.run();
  } catch (e) {
    out = ["na", "error: " + (e && e.message)];
  }
  return check.key + ": " + out[0] + " (" + out[1] + ")";
});

return seoSpider.data(results);
