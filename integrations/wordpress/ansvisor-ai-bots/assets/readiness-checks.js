/**
 * Ansvisor AI readiness: the checks the block editor's panel runs on the draft
 * being written, in the browser. No model call and no request: the draft never
 * leaves the site.
 *
 * Each check mirrors one of Site Audit's content signals, with the same key,
 * pass marks and scoring (server/src/lib/audit/scorer.js), so a draft scores
 * here about as its page will in the audit:
 *
 * - server/src/lib/audit/signals/content.js: length, readability, promotional-tone
 * - server/src/lib/audit/signals/structure.js: h2-coverage, question-headings,
 *   lists, tables, alt-text
 * - server/src/lib/audit/signals/authority.js: statistic-density,
 *   outbound-authority-links (server/src/lib/audit/authority-sources.js), stale-year
 * - server/src/lib/audit/signals/eeat.js and first-person.js: first-person
 * - server/src/lib/audit/signals/readability.js: words, sentences, syllables,
 *   formulas and bands
 * - server/src/lib/audit/signals/question-headings.js: question headings
 *
 * Two read the draft where the audit asks a model, so they're this panel's own
 * (direct-answer: the opening paragraph as section-answers reads a section's;
 * sub-query-coverage: an FAQ section), and one reads WordPress's markup
 * (alt-text: an image block saves alt="" until someone writes one, so an empty
 * alt is a missing one here).
 *
 * server/src/lib/wordpress-plugin.test.js runs both sides on the same input:
 * change a rule there, change it here.
 *
 * The draft is read as a plain model (readDraft in readiness-panel.js builds
 * it from the editor's blocks), so this file needs no DOM:
 * { title, language, now, siteHost, blocks: [{ tag, text, clientId }],
 *   lists: [{ items }], tables: [{ head, body }], images: [{ alt, decorative, clientId }],
 *   links: [href], details: number }
 */
/* global self */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.AnsvisorReadiness = api;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  // ---- Rubric: categories and weights (server/src/lib/audit/rubric.json) ----

  /** The audit's categories the panel scores, with their weights; Trust reads the live site only. */
  const CATEGORIES = [
    { key: "content", weight: 0.25 },
    { key: "structure", weight: 0.25 },
    { key: "authority", weight: 0.2 },
    { key: "eeat", weight: 0.2 },
  ];

  /** Fewer words than this give no score: a draft just started. */
  const TOO_SHORT = 50;

  // ---- Words and sentences (readability.js) ----

  const WORD = /[\p{L}\p{N}][\p{L}\p{M}\p{N}'’-]*/gu;
  const countWords = (text) => (String(text ?? "").match(WORD) ?? []).length;

  const UNSPACED = new Set(["ja", "zh", "th"]);

  const ABBREVIATIONS = {
    en: [
      ...[
        "e.g",
        "i.e",
        "etc",
        "vs",
        "approx",
        "cf",
        "et al",
        "Dr",
        "Mr",
        "Mrs",
        "Ms",
        "Prof",
      ],
      ...["Jr", "Sr", "St", "Inc", "Ltd", "Co", "Corp", "U.S", "U.K"],
    ],
    de: [
      ...[
        "z.B",
        "d.h",
        "u.a",
        "u.U",
        "z.T",
        "o.Ä",
        "i.d.R",
        "bzw",
        "ca",
        "usw",
        "ggf",
        "evtl",
      ],
      ...["inkl", "vgl", "bspw", "sog", "Hr", "Fr", "Str", "Mio", "Mrd"],
    ],
    tr: [
      "vb",
      "örn",
      "bkz",
      "yy",
      "Doç",
      "Yrd",
      "Av",
      "Sn",
      "T.C",
      "Mah",
      "Cad",
      "Sok",
      "Apt",
    ],
    fr: [
      "p.ex",
      "c.-à-d",
      "M",
      "Mme",
      "Mlle",
      "MM",
      "env",
      "av.J.-C",
      "apr.J.-C",
      "Ste",
    ],
    es: [
      ...[
        "p.ej",
        "Sr",
        "Sra",
        "Srta",
        "Dra",
        "Ud",
        "Uds",
        "aprox",
        "EE.UU",
        "a.C",
        "d.C",
      ],
      ...["Avda", "Lic", "Ing"],
    ],
    pt: ["p.ex", "Sr", "Sra", "Dra", "aprox", "Av"],
    it: ["ad es", "ecc", "Sig", "Sig.ra", "Dott", "Dott.ssa"],
    nl: ["bijv", "bv", "o.a", "d.w.z", "enz", "m.b.t", "i.p.v", "Dhr", "Mevr"],
    sv: ["t.ex", "bl.a", "m.m", "osv", "dvs", "ca", "s.k"],
    pl: ["np", "tzn", "tj", "m.in", "ul"],
  };
  const BEFORE_NUMBER = {
    en: ["No", "p", "pp", "Fig", "Vol", "Ch"],
    de: ["Nr", "S", "Abb", "Kap", "Bd"],
    tr: ["s", "Md"],
    fr: ["p", "n", "fig", "chap", "vol"],
    es: ["pág", "núm", "art", "cap", "fig"],
    pt: ["pág", "n", "art", "cap"],
    it: ["pag", "n", "art", "cap"],
    nl: ["nr", "blz", "art"],
    sv: ["nr", "s"],
    pl: ["nr", "s", "str", "godz", "ok"],
  };
  const DOT_ORDINALS = new Set(["de", "tr"]);

  const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

  function alternation(list, lang) {
    return list
      .flatMap((a) => {
        const upper = a[0].toLocaleUpperCase(lang) + a.slice(1);
        return upper !== a && a.replace(/\P{L}/gu, "").length > 1
          ? [a, upper]
          : [a];
      })
      .map((a) => escapeRe(a).replace(/\\\./g, "\\.\\s?").replace(/ /g, "\\s"))
      .join("|");
  }

  const protectedDotsRe = new Map();
  function protectedDots(lang) {
    let re = protectedDotsRe.get(lang);
    if (!re) {
      const own = (table) =>
        alternation(
          [...table.en, ...(lang === "en" ? [] : (table[lang] ?? []))],
          lang,
        );
      const parts = [
        `(?:${own(ABBREVIATIONS)})\\.(?=\\s)`,
        `(?:${own(BEFORE_NUMBER)})\\.(?=\\s*\\p{N})`,
        ...(DOT_ORDINALS.has(lang) ? ["\\p{N}+\\.(?=\\s+\\p{L})"] : []),
      ];
      re = new RegExp(`(?<![\\p{L}\\p{N}])(?:${parts.join("|")})`, "gu");
      protectedDotsRe.set(lang, re);
    }
    return re;
  }

  const CLOSE = `["'”’»)\\]」』]`;
  const SENTENCE_END = new RegExp(
    `(?<=[.!?…]${CLOSE}?)\\s+(?![\\s(\\["'“‘«¿¡]*\\p{Ll})|(?<=[。！？।؟]${CLOSE}?)(?!${CLOSE})\\s*`,
    "u",
  );

  function sentencesOf(text, language = "en") {
    return String(text ?? "")
      .replace(protectedDots(language ?? "en"), (m) => m.replace(/\./g, "․"))
      .split(SENTENCE_END)
      .map((s) => s.replace(/․/g, ".").trim())
      .filter((s) => countWords(s) > 0);
  }

  // ---- Readability formulas and bands (readability.js) ----

  const FLESCH_BAND = { pass: [50, 70], warnFrom: 30 };
  const FORMULAS = {
    en: { formula: "flesch", target: FLESCH_BAND.pass[0] },
    tr: { formula: "atesman", target: 50 },
    de: { formula: "amstad", target: 60 },
    fr: { formula: "kandelMoles", target: 60 },
    es: { formula: "fernandezHuerta", target: 60 },
    it: { formula: "gulpease", target: 60 },
    pt: { formula: "fleschMartins", target: 50 },
    nl: { formula: "fleschDouma", target: 60 },
    pl: { formula: "pisarek", target: 9 },
  };
  const TARGET_SPAN = 30;
  const LOWER_IS_EASIER = { pisarek: 6 };
  const NO_SYLLABLES = new Set(["gulpease"]);
  const HARD_WORD_SYLLABLES = 4;
  const SHORT_SENTENCE_WORDS = 20;
  const SHORT_WORD_LETTERS = 6.5;
  const MOBILE_LINE_CHARS = 40;
  const MIN_WORDS = 30;

  const VOWELS = {
    en: /[aeiouy]+/g,
    tr: /[aeıioöuüâîû]/g,
    de: /[aeiouäöüy]+/g,
    fr: /[aeiouyàâäéèêëîïôöùûüœæ]+/g,
    es: /[aeiouáéíóúü]+/g,
    pt: /[aeiouáàâãéêíóôõúü]+/g,
    nl: /[aeiouyàáâèéêìíîòóôùúû]+|[äëïöü][aeiouyàáâèéêìíîòóôùúû]*/g,
    pl: /i(?![aąeęioóuy])|[aąeęoóuy]/g,
  };

  function syllablesOf(word, language = "en") {
    let w = word.toLocaleLowerCase(language).replace(/[^\p{L}]/gu, "");
    if (!w) return 0;
    if (language === "en") {
      if (w.length <= 3) return 1;
      w = w.replace(
        /(?:[^laeiouy]es|[^laeiouytd]ed|[^laeiouy]e)$/,
        (m) => m[0],
      );
    }
    if (language === "fr")
      w = w.replace(/(?:es|e)$/, (m) => (w.length > 3 ? "" : m));
    const groups = w.match(VOWELS[language] ?? VOWELS.en)?.length ?? 0;
    return Math.max(1, groups);
  }

  function formulaScore(formula, { asl, asw, lpw, hard }) {
    switch (formula) {
      case "flesch":
        return 206.835 - 1.015 * asl - 84.6 * asw;
      case "atesman":
        return 198.825 - 40.175 * asw - 2.61 * asl;
      case "amstad":
        return 180 - asl - 58.5 * asw;
      case "kandelMoles":
        return 207 - 1.015 * asl - 73.6 * asw;
      case "fernandezHuerta":
        return 206.84 - 0.6 * (asw * 100) - 1.02 * asl;
      case "gulpease":
        return 89 + 300 / asl - 10 * lpw;
      case "fleschMartins":
        return 248.835 - 1.015 * asl - 84.6 * asw;
      case "fleschDouma":
        return 206.84 - 0.93 * asl - 77 * asw;
      case "pisarek":
        return Math.sqrt(asl ** 2 + (hard * 100) ** 2) / 2;
      default:
        return null;
    }
  }

  const isHeading = (b) => b.tag === "h1" || b.tag === "h2" || b.tag === "h3";

  function readingLevel(blocks, language = "en") {
    const prose = blocks.filter((b) => !isHeading(b));
    const sentences = prose.flatMap((b) => sentencesOf(b.text, language));
    const words = sentences.reduce((sum, s) => sum + countWords(s), 0);
    if (words < MIN_WORDS || sentences.length === 0) return null;
    const known = FORMULAS[language] ?? null;
    const counted = known && !NO_SYLLABLES.has(known.formula);
    const perWord = counted
      ? sentences
          .flatMap((s) => s.match(WORD) ?? [])
          .map((w) => syllablesOf(w, language))
      : [];
    const syllables = perWord.reduce((sum, n) => sum + n, 0);
    const hard = perWord.filter((n) => n >= HARD_WORD_SYLLABLES).length;
    const letters = sentences
      .flatMap((s) => s.match(/[\p{L}\p{M}]+/gu) ?? [])
      .reduce((sum, w) => sum + w.length, 0);
    const asl = words / sentences.length;
    const paragraphs = prose.filter((b) => b.tag === "p");
    const average = (list, of) =>
      list.reduce((sum, item) => sum + of(item), 0) / list.length;
    return {
      language,
      formula: known?.formula ?? null,
      score: known
        ? formulaScore(known.formula, {
            asl,
            asw: syllables / words,
            lpw: letters / words,
            hard: hard / words,
          })
        : null,
      target: known?.target ?? null,
      wordsPerSentence: asl,
      syllablesPerWord: counted ? syllables / words : null,
      lettersPerWord: letters / words,
      wordsPerParagraph: paragraphs.length
        ? average(paragraphs, (b) => countWords(b.text))
        : null,
      mobileLinesPerParagraph: paragraphs.length
        ? average(paragraphs, (b) =>
            Math.ceil(b.text.length / MOBILE_LINE_CHARS),
          )
        : null,
    };
  }

  function readingBand(level) {
    const PASS = { status: "pass", score: 1 };
    const WARN = { status: "warn", score: 0.5 };
    const FAIL = { status: "fail", score: 0 };
    if (level.formula === null || level.score === null) {
      const short =
        (level.wordsPerSentence <= SHORT_SENTENCE_WORDS ? 1 : 0) +
        (level.lettersPerWord <= SHORT_WORD_LETTERS ? 1 : 0);
      return short === 2 ? PASS : short === 1 ? WARN : FAIL;
    }
    const shown = Math.round(level.score);
    if (level.formula === "flesch") {
      const [passFrom, passTo] = FLESCH_BAND.pass;
      if (shown >= passFrom && shown <= passTo) return PASS;
      return shown >= FLESCH_BAND.warnFrom ? WARN : FAIL;
    }
    const lowerSpan = LOWER_IS_EASIER[level.formula];
    if (lowerSpan) {
      if (shown <= level.target) return PASS;
      return shown < level.target + lowerSpan ? WARN : FAIL;
    }
    if (shown >= level.target) return PASS;
    return shown > level.target - TARGET_SPAN ? WARN : FAIL;
  }

  // ---- Question headings (question-headings.js) ----

  const QUESTION_PATTERNS = {
    en: [
      /^(?:how|what|why|which|when|where|who|whose|whom)(?![\p{L}'’])/u,
      /^(?:can|could|should|would|will|do|does|did|is|are|was|were|has|have)\s(?:i|you|we|they|it|he|she|my|your|our|their|its|the|a|an|this|that|these|those|there)(?![\p{L}'’])/u,
    ],
    tr: [
      /(?<!\p{L})(?:nasil|nedir|neden|nicin|niye|hangi\p{L}*|ne zaman|ne kadar|nerede|nereye|nereden|kimdir|kac\p{L}*|neler\p{L}*)(?!\p{L})/u,
      /(?<!\p{L})m[iu](?:s[iu]n(?:[iu]z)?|y[iu][mz]|d[iu]r|yd[iu])?(?!\p{L})/u,
    ],
  };

  function questionText(text) {
    return String(text ?? "")
      .replace(/[İı]/g, "i")
      .toLowerCase()
      .replace(/i̇/g, "i")
      .replace(
        /[üöşçğ]/g,
        (c) => ({ ü: "u", ö: "o", ş: "s", ç: "c", ğ: "g" })[c],
      )
      .replace(/\s+/g, " ")
      .trim();
  }

  function isQuestionHeading(heading, language) {
    const text = questionText(heading);
    if (/[?？؟]$/.test(text)) return true;
    return (QUESTION_PATTERNS[language] ?? []).some((re) => re.test(text));
  }

  // ---- First person (first-person.js) ----

  const FIRST_PERSON_LANGUAGES = new Set(["en", "tr"]);
  const QUOTED = /"[^"]*"|“[^”]*”|„[^“”]*[“”]|«[^»]*»/g;
  const FP_MIN_WORDS = 3;
  const EN_PRONOUN =
    /(?<![\p{L}'’])(?:I|[Ww]e|[Mm]e|[Uu]s|[Mm]y|[Oo]ur|[Mm]ine|[Oo]urs|[Mm]yself|[Oo]urselves)(?:['’](?:m|ve|d|ll|re))?(?![\p{L}'’])/u;
  const EN_NUMERAL_I =
    /(?<![\p{L}'’])I\s+(?:of|and|or|to|in|on|at|for|from|by|the|a|an)\b/u;
  const EN_STOCK =
    /\b(?:(?:contact|about|follow|join|email|e-mail|call|write to|talk to|chat with|reach|find|visit|message|text) us|let us know|why us|(?:sign up|subscribe) (?:to|for) our (?:newsletter|emails?|mailing list)|our (?:newsletter|privacy policy|cookie policy|terms(?: of (?:service|use))?)|we use cookies|all rights reserved)\b/gi;
  const TR_PRONOUN =
    /^(?:biz(?:im|e|i|de|den|imle|ce)?|ben(?:im|i|de|den|imle|ce)?|bana)$/;
  const VOICELESS = "çfhkpsşt";
  const TR_PAST = /\p{L}([dt])[ıiuü][km]$/u;
  const TR_ENDINGS = [
    /[ıiuü]yor(?:um|uz)$/u,
    /[ae]c[ae][ğk][ıi][mz]$/u,
    /[ıiuüae]r[ıiuü]z$/u,
    /y[ıiuü]z$/u,
  ];
  const TR_AORIST_I = /[ıiuüae]r[ıiuü]m$/u;
  const TR_OUR =
    /^(.*[aeıioöuü]m[ıiuü]z)(?:[ıiuü]n?|[ae]|[dt][ae]n?|l[ae]|[ıiuü]n[dt][ae]n?|[dt][ae]ki)?$/u;
  const TR_NOT = new Set([
    ...[
      "fıstık",
      "yastık",
      "taktik",
      "optik",
      "yardım",
      "adım",
      "kadim",
      "edim",
    ],
    ...["tasarım", "aktarım", "onarım", "temiz", "domuz", "omuz", "semiz"],
  ]);
  const TR_LOAN = /[aiu]stik$/u;

  function turkishFirstPerson(word) {
    const w = word.toLocaleLowerCase("tr");
    if (TR_PRONOUN.test(w)) return true;
    if (TR_NOT.has(w) || TR_LOAN.test(w) || w.length < 4) return false;
    const past = TR_PAST.exec(w);
    if (past) {
      const before = w[w.length - 4];
      if ((past[1] === "t") === VOICELESS.includes(before)) return true;
    }
    if (TR_ENDINGS.some((re) => re.test(w))) return true;
    if (w.length >= 6 && TR_AORIST_I.test(w)) return true;
    const our = TR_OUR.exec(w);
    return !!our && !TR_NOT.has(our[1]);
  }

  function speaksFirstPerson(sentence, language) {
    const own = sentence.replace(QUOTED, " ");
    const words = own.match(/[\p{L}\p{N}][\p{L}\p{M}\p{N}'’-]*/gu) ?? [];
    if (words.length < FP_MIN_WORDS) return false;
    if (language === "tr") return words.some(turkishFirstPerson);
    const told = own.replace(EN_STOCK, " ").replace(EN_NUMERAL_I, " ");
    return EN_PRONOUN.test(told);
  }

  // ---- Promotional tone (content.js) ----

  const HYPE_PHRASES = {
    en: [
      ...[
        "best-in-class",
        "best in class",
        "world-class",
        "world class",
        "world's best",
      ],
      ...[
        "best ever",
        "revolutionary",
        "game-changing",
        "game changer",
        "game-changer",
      ],
      ...["unbeatable", "unparalleled", "unmatched", "unrivaled", "unrivalled"],
      ...[
        "second to none",
        "groundbreaking",
        "ground-breaking",
        "cutting-edge",
      ],
      ...[
        "state-of-the-art",
        "industry-leading",
        "market-leading",
        "next-level",
      ],
      ...[
        "mind-blowing",
        "jaw-dropping",
        "life-changing",
        "breathtaking",
        "incredible",
      ],
      ...[
        "amazing",
        "awesome",
        "ultimate",
        "top-notch",
        "must-have",
        "like never before",
      ],
      ...[
        "once-in-a-lifetime",
        "supercharge",
        "skyrocket",
        "act now",
        "don't miss",
      ],
      ...["limited time", "#1", "number one"],
    ],
    tr: [
      ...[
        "eşsiz",
        "rakipsiz",
        "en iyi",
        "en iyisi",
        "devrim niteliğinde",
        "devrim yaratan",
      ],
      ...[
        "çığır açan",
        "benzersiz",
        "muhteşem",
        "inanılmaz",
        "mükemmel",
        "kusursuz",
      ],
      ...[
        "harika",
        "efsane",
        "bir numara",
        "1 numara",
        "sektör lideri",
        "sektörün lideri",
      ],
      ...[
        "dünya standartlarında",
        "son teknoloji",
        "tartışmasız",
        "kaçırmayın",
      ],
      ...["sınırlı süre", "fırsatı kaçırma"],
    ],
  };
  const PROMOTIONAL_TONE = { per1000: 6, minWords: 300 };

  const hypeText = (text) =>
    String(text ?? "")
      .replace(/[İı]/g, "i")
      .replace(/[’‘]/g, "'")
      .toLowerCase()
      .replace(/\s+/g, " ");

  const WORD_CHAR = /[\p{L}\p{N}]/u;
  function countPhrases(text, phrases) {
    const lower = text.toLowerCase();
    let count = 0;
    for (const p of phrases) {
      const phrase = p.toLowerCase();
      if (!phrase) continue;
      let idx = lower.indexOf(phrase);
      while (idx !== -1) {
        const end = idx + phrase.length;
        if (
          !WORD_CHAR.test(lower[idx - 1] ?? "") &&
          !WORD_CHAR.test(lower[end] ?? "")
        )
          count += 1;
        idx = lower.indexOf(phrase, idx + 1);
      }
    }
    return count;
  }

  // ---- Authority sources (authority-sources.js) ----

  const OFFICIAL_PATTERNS = [
    /(^|\.)(edu|gov|mil)(\.[a-z]{2})?$/,
    /(^|\.)ac\.[a-z]{2}$/,
  ];
  const INTERNATIONAL_DOMAINS = [
    ...[
      "europa.eu",
      "un.org",
      "unesco.org",
      "unicef.org",
      "undp.org",
      "unhcr.org",
    ],
    ...[
      "fao.org",
      "ilo.org",
      "wto.org",
      "oecd.org",
      "worldbank.org",
      "imf.org",
    ],
  ];
  const RESEARCH_DOMAINS = [
    ...["wikipedia.org", "doi.org", "arxiv.org", "nature.com", "science.org"],
    ...[
      "sciencedirect.com",
      "springer.com",
      "wiley.com",
      "ieee.org",
      "acm.org",
      "jstor.org",
    ],
    ...[
      "ssrn.com",
      "plos.org",
      "thelancet.com",
      "bmj.com",
      "nejm.org",
      "w3.org",
      "ietf.org",
    ],
    ...[
      "rfc-editor.org",
      "iso.org",
      "whatwg.org",
      "schema.org",
      "developer.mozilla.org",
    ],
    ...["developers.google.com", "support.google.com", "platform.openai.com"],
    "docs.anthropic.com",
  ];
  const NEWS_DOMAINS = [
    ...[
      "reuters.com",
      "bloomberg.com",
      "ft.com",
      "bbc.com",
      "bbc.co.uk",
      "nytimes.com",
    ],
    "washingtonpost.com",
  ];
  const onOrUnder = (host, domains) =>
    domains.some((domain) => host === domain || host.endsWith(`.${domain}`));
  const bareHost = (host) =>
    String(host ?? "")
      .toLowerCase()
      .replace(/^www\./, "")
      .replace(/\.$/, "");

  function authorityKind(host) {
    const h = bareHost(host);
    if (!h) return null;
    if (OFFICIAL_PATTERNS.some((re) => re.test(h))) return "official";
    if (h.endsWith(".int") || onOrUnder(h, INTERNATIONAL_DOMAINS))
      return "international";
    if (onOrUnder(h, RESEARCH_DOMAINS)) return "research";
    if (onOrUnder(h, NEWS_DOMAINS)) return "news";
    return null;
  }

  // ---- Stale year (authority.js) ----

  const OLDEST_YEAR_READ = 1990;
  const YEAR = String.raw`(?:19|20)\d{2}`;
  const YEAR_START = String.raw`(?<![\p{Script=Latin}\d#$€£¥₺]|[$€£¥₺]\s|[$€£¥₺]\d+\s?[-–—]\s?|\d:)`;
  const QUANTITY = String.raw`(?:[.,]\d+)?\s?(?:[€₺%](?!\d)|(?:TL|watts?|mAh|mg|ml|kcal|calories?|kalori|psi|rpm|nits|lumens?|words?)(?!\p{L}))`;
  const YEAR_END = String.raw`(?!\p{Script=Latin}|[\d+]|['’]?l[ae]r|${QUANTITY})`;
  const MONTH = String.raw`(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\p{L}*\.?`;
  const ORIGIN_YEARS = [
    String.raw`(?<!\p{L})(?:since|founded|established|est\.?|launched|born)\s(?:in\s)?(?:(?:early|mid|late|${MONTH})[\s-])?${YEAR}(?!\d)`,
    String.raw`(?<!\d)${YEAR}(?:['’]?[dt][ae]n|\s(?:yilindan|senesinden))\s(?:beri|bu\syana|itibaren|günümüze|bugüne)`,
    String.raw`(?<!\d)${YEAR}(?:['’]?[dt][ae]|\s(?:yilinda|senesinde))\skurul`,
    String.raw`(?<!\p{L})kuruluş(?:\syili)?:?\s${YEAR}(?!\d)`,
  ].map((source) => new RegExp(source, "giu"));
  const YEAR_RANGE = new RegExp(
    String.raw`${YEAR_START}(${YEAR})\s?[-–—/]\s?(${YEAR}(?!\d)|\d{2}(?!\d)|present|today|now|günümüz|bugün)`,
    "giu",
  );
  const LONE_YEAR = new RegExp(`${YEAR_START}${YEAR}${YEAR_END}`, "giu");

  function rangeEnd(start, end, currentYear) {
    if (!/^\d+$/.test(end)) return currentYear;
    const year = Number(end.length === 2 ? start.slice(0, 2) + end : end);
    return Math.max(Number(start), year);
  }

  function newestYear(raw, currentYear) {
    let text = String(raw ?? "")
      .normalize("NFKC")
      .replace(/[İı]/g, "i")
      .replace(/\s+/g, " ");
    for (const origin of ORIGIN_YEARS) text = text.replace(origin, " ");
    const years = [];
    text = text.replace(YEAR_RANGE, (_, start, end) => {
      years.push(rangeEnd(start, end, currentYear));
      return " ";
    });
    for (const [match] of text.matchAll(LONE_YEAR)) {
      if (Number(match) <= currentYear + 1) years.push(Number(match));
    }
    const newest = Math.max(...years);
    return newest >= OLDEST_YEAR_READ ? newest : null;
  }

  // ---- The checks ----

  const PASS = { status: "pass", score: 1 };
  const WARN = { status: "warn", score: 0.5 };
  const FAIL = { status: "fail", score: 0 };
  const NA = { status: "na", score: null };

  /** Section-answers' opening rule (content.js SECTION_ANSWERS), read on the draft's first block. */
  const OPENING = { minWords: 4, maxWords: 60 };

  /** A heading that names an FAQ section, in the languages the audit reads. */
  const FAQ_HEADING =
    /(?<![\p{L}])(?:faqs?|frequently asked|common questions|questions and answers|q\s?&\s?a|sık(?:ça)? sorulan|soru(?:lar)? ve cevap)/iu;

  const prose = (draft) => draft.blocks.filter((b) => b.tag !== "blockquote");
  /** The page's text as the audit reads it: the title (the theme's H1) and every block. */
  const textOf = (draft) =>
    [draft.title ?? "", ...draft.blocks.map((b) => b.text)]
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();

  const CHECKS = [
    {
      key: "direct-answer",
      category: "content",
      run(draft) {
        const first = draft.blocks.find((b) => b.tag !== "h1");
        if (!first) return NA;
        const at = { clientId: first.clientId };
        if (first.tag !== "p")
          return { ...FAIL, at, problem: "no paragraph first" };
        const words = countWords(first.text);
        if (words < OPENING.minWords)
          return { ...FAIL, at, problem: "too short" };
        if (words > OPENING.maxWords)
          return { ...FAIL, at, problem: "too long" };
        const [sentence = ""] = sentencesOf(first.text, draft.language);
        if (/[?？؟]["'”’»)\]]*$/.test(sentence.trim()))
          return { ...FAIL, at, problem: "opens with a question" };
        return PASS;
      },
    },
    {
      key: "length",
      category: "content",
      run(draft) {
        const words = countWords(textOf(draft));
        if (words >= 800 && words <= 3000) return { ...PASS, words };
        if ((words >= 400 && words < 800) || (words > 3000 && words <= 5000))
          return { ...WARN, words };
        return { ...FAIL, words };
      },
    },
    {
      key: "readability",
      category: "content",
      run(draft) {
        const lang = draft.language ?? "en";
        if (UNSPACED.has(lang)) return NA;
        const level = readingLevel(prose(draft), lang);
        if (level === null) return NA;
        return { ...readingBand(level), level: Math.round(level.score ?? 0) };
      },
    },
    {
      key: "promotional-tone",
      category: "content",
      run(draft) {
        const phrases = HYPE_PHRASES[draft.language];
        if (!phrases) return NA;
        const raw = [
          draft.title ?? "",
          ...prose(draft).map((b) => b.text),
        ].join(" ");
        const words = countWords(raw);
        if (words < PROMOTIONAL_TONE.minWords) return NA;
        const text = hypeText(raw);
        const found = phrases
          .map((phrase) => ({
            phrase,
            count: countPhrases(text, [hypeText(phrase)]),
          }))
          .filter((p) => p.count > 0)
          .sort((a, b) => b.count - a.count);
        const hype = found.reduce((sum, p) => sum + p.count, 0);
        const exclamations = (raw.match(/!/g) ?? []).length;
        const per1000 = ((hype + exclamations) / words) * 1000;
        if (per1000 < PROMOTIONAL_TONE.per1000) return PASS;
        return { ...WARN, phrases: found.slice(0, 3).map((p) => p.phrase) };
      },
    },
    {
      key: "sub-query-coverage",
      category: "content",
      run(draft) {
        const named = draft.blocks.some(
          (b) => /^h[2-4]$/.test(b.tag) && FAQ_HEADING.test(b.text),
        );
        return named || (draft.details ?? 0) >= 2 ? PASS : WARN;
      },
    },
    {
      key: "h2-coverage",
      category: "structure",
      run(draft) {
        const count = draft.blocks.filter((b) => b.tag === "h2").length;
        if (count >= 3) return { ...PASS, count };
        return count >= 1 ? { ...WARN, count } : { ...FAIL, count };
      },
    },
    {
      key: "question-headings",
      category: "structure",
      run(draft) {
        const headings = draft.blocks.filter(
          (b) => (b.tag === "h2" || b.tag === "h3") && b.text,
        );
        if (headings.filter((h) => h.tag === "h2").length < 3) return NA;
        const questions = headings.filter((h) =>
          isQuestionHeading(h.text, draft.language),
        );
        return questions.length >= 2
          ? PASS
          : { ...WARN, count: questions.length };
      },
    },
    {
      key: "lists",
      category: "structure",
      run(draft) {
        if (draft.lists.some((l) => l.items >= 3)) return PASS;
        return draft.lists.length >= 1 ? WARN : FAIL;
      },
    },
    {
      key: "tables",
      category: "structure",
      run(draft) {
        if (draft.tables.some((t) => t.head && t.body)) return PASS;
        return draft.tables.length >= 1 ? WARN : FAIL;
      },
    },
    {
      key: "alt-text",
      category: "structure",
      run(draft) {
        const meaningful = draft.images.filter((i) => !i.decorative);
        if (meaningful.length === 0) return NA;
        const missing = meaningful.filter((i) => !String(i.alt ?? "").trim());
        const ratio = (meaningful.length - missing.length) / meaningful.length;
        const status = ratio >= 0.8 ? "pass" : ratio >= 0.5 ? "warn" : "fail";
        return {
          status,
          score: Number(ratio.toFixed(2)),
          count: missing.length,
          at: missing[0] ? { clientId: missing[0].clientId } : undefined,
        };
      },
    },
    {
      key: "statistic-density",
      category: "authority",
      run(draft) {
        const text = textOf(draft);
        const words = countWords(text);
        const matches =
          text.match(
            /(\$|€|£|₺|%)?\s?\d[\d.,]*\s?(%|percent|million|billion|k\b)?/gi,
          ) || [];
        const numeric = matches.filter((m) => /\d/.test(m)).length;
        const per1000 = words > 0 ? (numeric / words) * 1000 : 0;
        if (per1000 >= 3) return PASS;
        return per1000 >= 1.5 ? WARN : FAIL;
      },
    },
    {
      key: "outbound-authority-links",
      category: "authority",
      run(draft) {
        const hosts = new Set();
        for (const href of draft.links) {
          try {
            const u = new URL(
              href,
              `https://${draft.siteHost || "example.invalid"}/`,
            );
            if (u.protocol !== "http:" && u.protocol !== "https:") continue;
            if (u.host === draft.siteHost) continue;
            hosts.add(u.hostname.toLowerCase().replace(/^www\./, ""));
          } catch {
            /* not a link */
          }
        }
        const count = [...hosts].filter((h) => authorityKind(h)).length;
        if (count >= 2) return PASS;
        return count === 1 ? WARN : FAIL;
      },
    },
    {
      key: "stale-year",
      category: "authority",
      run(draft) {
        const currentYear = new Date(draft.now).getUTCFullYear();
        const year = newestYear(draft.title, currentYear);
        if (year === null) return PASS;
        const age = currentYear - year;
        if (age <= 0) return PASS;
        return age === 1 ? { ...WARN, year } : { ...FAIL, year };
      },
    },
    {
      key: "first-person",
      category: "eeat",
      run(draft) {
        const lang = draft.language ?? "en";
        if (!FIRST_PERSON_LANGUAGES.has(lang)) return NA;
        const own = draft.blocks.filter((b) => b.tag === "p" || b.tag === "li");
        const hits = own
          .flatMap((b) => sentencesOf(b.text, lang))
          .filter((s) => speaksFirstPerson(s, lang)).length;
        if (hits >= 2) return PASS;
        return hits === 1 ? WARN : FAIL;
      },
    },
  ];

  /** The audit's scorer (scorer.js): a category's mean over its checks that ran, re-weighted over the categories that have one. */
  function score(results) {
    let weightSum = 0;
    let weightedSum = 0;
    const categories = {};
    for (const cat of CATEGORIES) {
      const ran = results.filter(
        (r) =>
          r.category === cat.key &&
          r.status !== "na" &&
          typeof r.score === "number",
      );
      if (ran.length === 0) {
        categories[cat.key] = null;
        continue;
      }
      const mean = ran.reduce((sum, r) => sum + r.score, 0) / ran.length;
      categories[cat.key] = Math.round(mean * 100);
      weightSum += cat.weight;
      weightedSum += cat.weight * mean;
    }
    return {
      total: weightSum > 0 ? Math.round((weightedSum / weightSum) * 100) : null,
      categories,
    };
  }

  /** The band the Content Editor's Quality names a score with: 80 and up strong, 60 to 79 can improve. */
  const band = (total) =>
    total >= 80 ? "strong" : total >= 60 ? "improve" : "needsWork";

  /**
   * Every check on a draft, its score, and the score with every check fixed.
   * A draft under TOO_SHORT words gets no score.
   */
  function analyze(draft) {
    const words = countWords(textOf(draft));
    if (words < TOO_SHORT) return { tooShort: true, words, results: [] };
    const results = CHECKS.map((check) => ({
      key: check.key,
      category: check.category,
      ...check.run(draft),
    }));
    const { total, categories } = score(results);
    const fixed = score(
      results.map((r) =>
        r.status === "warn" || r.status === "fail" ? { ...r, ...PASS } : r,
      ),
    ).total;
    return {
      tooShort: false,
      words,
      results,
      total,
      band: band(total),
      categories,
      fixed,
    };
  }

  return {
    CATEGORIES,
    CHECKS,
    TOO_SHORT,
    HYPE_PHRASES,
    QUESTION_PATTERNS,
    FORMULAS,
    analyze,
    authorityKind,
    countWords,
    isQuestionHeading,
    newestYear,
    readingBand,
    readingLevel,
    score,
    sentencesOf,
    speaksFirstPerson,
    syllablesOf,
  };
});
