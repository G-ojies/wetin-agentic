// Wetin: Nigerian statutes you can search, read and quote-check. One page object, App.page,
// serves both the page's own controls and the assistant's site actions (site-actions.js),
// so both follow the same rules.

/** Statute text normalised for quote checks: NFKC, lower case, punctuation to spaces.
 * The same rule as the Sabi subnet (sabi/corpus.py normalise) and the Wetin hotline. */
export function normalise(text) {
  return String(text)
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}_\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// Pidgin detection, ported from the Wetin hotline (src/topics.ts), where it was tested on
// real calls. "commot" is added: callers spell it both ways.
const PIDGIN = /\b(wetin|dey|wan|abeg|oga|una|dem|sabi|comot|commot|wahala|na im|e don|no fit|i fit|make i|how far|abi|sef|o+)\b/i;
const PIDGIN_GRAMMAR = /\b(no (pay|gree|give|answer|return|allow|let) (me|us|him|her|dem|am|una|my)|don (pay|carry|comot|commot|collect|seize|beat|arrest|lock|pursue|sack|chop)|carry (me|am|us|him|her) go|for (house|station)\b(?! of)|i no (know|sabi|get|fit))\b/i;

/** True when the text uses Nigerian Pidgin words or grammar. */
export function looksPidgin(text) {
  const t = String(text || "");
  if (PIDGIN_GRAMMAR.test(t)) return true;
  return (t.match(new RegExp(PIDGIN, "gi")) ?? []).length >= 1 && /\b(wetin|dey|wan|abeg|una|dem|sabi|comot|commot|wahala|fit|make)\b/i.test(t);
}

const REPLY_RULES = {
  pidgin: "Write your whole answer in Nigerian Pidgin, every sentence, warm and plain. Keep section labels, numbers and quotes exactly as they are.",
  english: "Write your whole answer in plain English. Keep section labels, numbers and quotes exactly as they are.",
};

const STOP = new Set(
  "a an and are as at be by for from has have he her his i if in into is it its may of on or our shall she such that the their them then there these they this to under was were which who will with without you your".split(" "),
);

function tokens(text) {
  return normalise(text).split(" ").filter((t) => t.length > 1 && !STOP.has(t));
}

// Sections that match almost any query (definitions, short titles) are left out of search.
const NOT_SEARCHABLE = /^(interpretations?|citation|short title|definitions?)$/i;

/**
 * The sections that settle the most common kinds of question, ported from the Wetin hotline
 * (src/topics.ts), where they were tested on real calls. A search whose words match a topic
 * lists its first sections first, marked core, so the main rule (such as the one-day limit in
 * section 35 of the Constitution) is found whatever words the search uses. Pidgin words are
 * kept: the page's own search takes the visitor's words.
 */
export const TOPICS = [
  {
    name: "arrest",
    match: /\b(arrest|detain|detention|custody|cell|station|carry (?:me|am|him|her|dem) go|lock (?:me|am|him|her) up|bail|remand|police|handcuff)/i,
    sections: ["constitution:35#4", "acja:30", "police-act:62", "acja:6", "police-act:35", "acja:8", "acja:7", "police-act:64"],
  },
  {
    name: "search",
    match: /\b(search|check my phone|my phone|checkpoint|seize|seized|collect (?:my|am)|warrant)/i,
    sections: ["constitution:37", "police-act:50", "police-act:51", "police-act:58"],
  },
  {
    name: "beating",
    match: /\b(beat|beating|slap|torture|flog|wound|injur|assault)/i,
    sections: ["constitution:34", "police-act:37", "acja:8"],
  },
  {
    name: "tenancy",
    match: /\b(landlord|tenant|tenancy|rent|evict|quit notice|notice to quit|pursue me|comot for (?:the )?house|lock (?:my|the) (?:shop|house|door))/i,
    sections: ["tenancy-lagos:13", "tenancy-lagos:8", "tenancy-lagos:4", "tenancy-lagos:18", "tenancy-lagos:37"],
  },
  {
    name: "sick pay",
    match: /\b(sick|illness|ill health|hospital)/i,
    sections: ["labour-act:16"],
  },
  {
    name: "work",
    match: /\b(salary|wage|wages|pay me|paid|employer|employee|sack|fired|dismiss|overtime|annual leave|sick leave|maternity|pregnan)/i,
    sections: ["labour-act:15", "labour-act:11", "labour-act:5", "labour-act:13", "labour-act:18", "labour-act:54"],
  },
  {
    name: "online",
    match: /\b(online|internet|social media|facebook|instagram|tiktok|whatsapp|twitter|my (?:picture|pictures|photo|photos|video|videos|nude|data)|blackmail|harass|stalk|cyber|hack|impersonat|fake account)/i,
    sections: ["constitution:37", "cybercrimes:24", "ndpa:25", "ndpa:46"],
  },
];

/** How many core sections a search lists first, at most. */
const MAX_CORE = 3;

/**
 * The core sections for the topics a text matches, in topic order, without repeats. An entry
 * may name the subsection its excerpt starts at ("constitution:35#4"): the one that holds the
 * rule people ask about, such as the meaning of "a reasonable time" in section 35(4)-(5).
 */
export function coreSections(text) {
  const t = String(text || "");
  const out = [];
  for (const topic of TOPICS) {
    if (!topic.match.test(t)) continue;
    for (const entry of topic.sections.slice(0, MAX_CORE)) {
      const [id, from] = entry.split("#");
      if (!out.some((c) => c.id === id)) out.push({ id, from: from ?? null });
    }
  }
  return out.slice(0, MAX_CORE);
}

const EXCERPT = 600; // characters in a search result's excerpt
const CORE_EXCERPT = 1100; // a core section's excerpt from its named subsection

/** A section's subsections: where each "(n) Capital..." starts. The whole text when it has none. */
function subsections(text) {
  const starts = [];
  const re = /(?:^|\s)\((\d+)\)\s+(?=[A-Z"“])/g;
  for (let m; (m = re.exec(text)); ) starts.push({ n: m[1], at: m.index + (m[0].startsWith("(") ? 0 : 1) });
  if (!starts.length || starts[0].at > 0) starts.unshift({ n: null, at: 0 });
  return starts.map((st, i) => ({ n: st.n, at: st.at, end: i + 1 < starts.length ? starts[i + 1].at : text.length }));
}

/** Word stems for matching excerpts: the first 5 letters, so "arrested" matches "arrest". */
function stems(text) {
  return new Set(tokens(text).map((t) => t.slice(0, 5)));
}

/**
 * The excerpt a search result shows: from the subsection `from` when given (core sections),
 * else from the subsection whose words best match the query, so the part that answers the
 * question is in view and not only the section's opening.
 */
export function excerptFor(text, query, from = null) {
  const t = String(text).replace(/[ \t]+/g, " ");
  const subs = subsections(t);
  let start = 0;
  let max = EXCERPT;
  const named = from && subs.find((x) => x.n === String(from));
  if (named) {
    start = named.at;
    max = CORE_EXCERPT;
  } else if (subs.length > 1) {
    const q = stems(query);
    let best = -1;
    for (const sub of subs) {
      const score = [...stems(t.slice(sub.at, sub.end))].filter((w) => q.has(w)).length;
      if (score > best) [best, start] = [score, sub.at];
    }
  }
  const body = t.slice(start).replace(/\s+/g, " ").trim();
  return `${start > 0 ? "… " : ""}${body.slice(0, max)}`;
}

/** Plain BM25 over section title and text. Small enough to run in the browser. */
export class StatuteIndex {
  constructor(sections) {
    this.sections = sections;
    this.byId = new Map(sections.map((s) => [s.id, s]));
    this.docs = [];
    this.df = new Map();
    for (const s of sections) {
      if (NOT_SEARCHABLE.test(String(s.title).trim())) continue;
      const tf = new Map();
      // The title counts three times: it names what the section is about.
      const words = [...tokens(s.title), ...tokens(s.title), ...tokens(s.title), ...tokens(s.text)];
      for (const w of words) tf.set(w, (tf.get(w) || 0) + 1);
      for (const w of tf.keys()) this.df.set(w, (this.df.get(w) || 0) + 1);
      this.docs.push({ id: s.id, tf, len: words.length });
    }
    this.avgLen = this.docs.reduce((n, d) => n + d.len, 0) / Math.max(1, this.docs.length);
  }

  search(query, limit = 5) {
    const q = [...new Set(tokens(query))];
    if (!q.length) return [];
    const N = this.docs.length;
    const k1 = 1.4;
    const b = 0.75;
    const scored = [];
    for (const d of this.docs) {
      let score = 0;
      for (const w of q) {
        const f = d.tf.get(w);
        if (!f) continue;
        const df = this.df.get(w);
        const idf = Math.log(1 + (N - df + 0.5) / (df + 0.5));
        score += (idf * f * (k1 + 1)) / (f + k1 * (1 - b + (b * d.len) / this.avgLen));
      }
      if (score > 0) scored.push([d.id, score]);
    }
    scored.sort((x, y) => y[1] - x[1]);
    return scored.slice(0, limit).map(([id, score]) => ({ section: this.byId.get(id), score }));
  }
}

/** How a section is named out loud and in answers, e.g. "section 35 of the Constitution". */
export function sectionLabel(s) {
  return `section ${s.section} of the ${s.statuteShort.replace(/^the /i, "")}`;
}

/** Facts about the site that live in code, not in agent instructions. */
const SITE_FACTS = {
  what: "Wetin lets you search and read the official text of eight Nigerian statutes, check quotes against them, and see Supreme Court of Nigeria judgments that name a section.",
  notLegalAdvice: "Wetin gives general legal information from the text of the law. It is not a lawyer and does not give advice on a particular case.",
  notSupported: [
    "judgments of courts other than the Supreme Court of Nigeria, and summaries of what any court decided",
    "laws other than the eight statutes listed here, including other states' tenancy laws",
    "contacting a lawyer, the police or any office for the visitor",
    "filing a complaint or any court document",
  ],
  sources: "Each section links to its official source, given with the section.",
};

// The site's router looks up Supreme Court judgments for a section (proxy/cases.mjs), so the
// judgment search key stays on the server. It answers only Wetin's own origins.
/** The longest quote from the law an answer may show, in words (normalised). */
export const MAX_QUOTE_WORDS = 40;
/** Shorter quoted phrases (a term, a title) are left as they are. */
const MIN_GUARDED_WORDS = 6;
const QUOTED = /“([^”\n]+)”|"([^"\n]+)"/g;

/**
 * The last check before an answer is shown. The prompt asks for checked quotes of at most 40
 * words, but a model can still copy a section's text past the checker. Each quoted passage of
 * six words or more must be word for word in the law (and then at most 40 words), in a court
 * passage this page returned, or in the visitor's own words; anything else is replaced by a
 * short note, so the page never shows a quote nobody checked.
 *
 * :param text: The answer, as markdown.
 * :param sourceOf: (quote) -> "law" | "ruling" | "visitor" | null, such as WetinPage.quoteSource.
 * :return: The answer with the failing quotes replaced.
 */
export function guardQuotes(text, sourceOf) {
  return String(text ?? "").replace(QUOTED, (whole, curly, straight) => {
    const quote = curly ?? straight;
    const n = normalise(quote).split(" ").filter(Boolean).length;
    if (n < MIN_GUARDED_WORDS) return whole;
    const source = sourceOf(quote);
    if (!source) return "[quote left out: it could not be checked word for word against the law]";
    if (source === "law" && n > MAX_QUOTE_WORDS) return `[quote left out: longer than ${MAX_QUOTE_WORDS} words, open the official text to read it]`;
    return whole;
  });
}

export const CASES_URL = "https://wetin-agentic-router.wetin-hotline-cloudflare.workers.dev/v1/cases";

export class WetinPage {
  constructor() {
    this.casesUrl = CASES_URL;
    this.rulings = new Map(); // section id -> lookup result, kept for the visit
    this.index = null;
    this.statutes = [];
    this.lastSearch = null; // what the page's results panel shows
    this.openSection = null; // the section open in the reader
  }

  /** Fetch data/corpus.json next to this module, once. Both the page and the actions await it. */
  ensureLoaded() {
    if (this.index) return Promise.resolve();
    this.loading ??= fetch(new URL("./data/corpus.json", import.meta.url))
      .then((r) => {
        if (!r.ok) throw new Error(`corpus HTTP ${r.status}`);
        return r.json();
      })
      .then((sections) => this.load(sections))
      .catch((e) => {
        this.loading = null;
        throw e;
      });
    return this.loading;
  }

  /** Load the corpus (an array of sections) once. */
  load(sections) {
    this.index = new StatuteIndex(sections);
    const seen = new Map();
    for (const s of sections) {
      if (!seen.has(s.statute)) seen.set(s.statute, { key: s.statute, name: s.statuteName, short: s.statuteShort, jurisdiction: s.jurisdiction, sections: 0 });
      seen.get(s.statute).sections++;
    }
    this.statutes = [...seen.values()];
  }

  ready() {
    if (!this.index) throw new Error("statutes not loaded yet");
  }

  statuteKeys() {
    return this.statutes.map((s) => s.key);
  }

  /** Site facts, the statutes covered, and what the page shows now. */
  getState() {
    this.ready();
    return {
      ...structuredClone(SITE_FACTS),
      statutes: this.statutes.map((s) => ({ ...s })),
      page: {
        lastSearch: this.lastSearch ? { query: this.lastSearch.query, resultIds: this.lastSearch.results.map((r) => r.id) } : null,
        openSection: this.openSection,
      },
    };
  }

  /** Search the statutes. Changes nothing on the page. */
  searchStatutes(query, limit = 5, statute = undefined) {
    this.ready();
    const q = String(query || "").trim();
    if (!q) return { ok: false, reason: "Give some words to search for.", field: "query" };
    if (statute && !this.statuteKeys().includes(statute)) return { ok: false, reason: `No statute called "${statute}" here.`, field: "statute" };
    const n = Math.max(1, Math.min(8, Number(limit) || 5));
    let hits = this.index.search(q, statute ? 200 : n + MAX_CORE);
    if (statute) hits = hits.filter((h) => h.section.statute === statute);
    const core = coreSections(q)
      .map(({ id, from }) => ({ section: this.index.byId.get(id), from, core: true }))
      .filter(({ section: sec }) => sec && (!statute || sec.statute === statute));
    const coreIds = new Set(core.map((c) => c.section.id));
    const ordered = [...core, ...hits.filter((h) => !coreIds.has(h.section.id))].slice(0, n);
    return {
      ok: true,
      query: q,
      results: ordered.map(({ section: s, core: isCore, from }) => ({
        id: s.id,
        ...(isCore ? { core: true } : {}),
        label: sectionLabel(s),
        title: s.title,
        excerpt: excerptFor(s.text, q, from),
        source: s.url,
      })),
    };
  }

  /** The full text of one section. Changes nothing on the page. */
  readSection(id) {
    this.ready();
    const s = this.index.byId.get(String(id));
    if (!s) return { ok: false, reason: `There is no section "${id}" here. Use an id from a search result, such as "constitution:35".`, field: "id" };
    return { ok: true, id: s.id, label: sectionLabel(s), statute: s.statuteName, title: s.title, text: s.text, source: s.url };
  }

  /**
   * Is `quote` word for word in section `id`? Punctuation, case and line breaks are ignored,
   * nothing else. Changes nothing on the page.
   */
  checkQuote(id, quote) {
    this.ready();
    const s = this.index.byId.get(String(id));
    if (!s) return { ok: false, reason: `There is no section "${id}" here.`, field: "id" };
    const q = normalise(quote);
    const words = q ? q.split(" ").length : 0;
    if (words < 4) return { ok: false, reason: "A quote needs at least 4 words to check.", field: "quote" };
    const found = normalise(s.text).includes(q);
    return { ok: true, id: s.id, label: sectionLabel(s), verbatim: found, words, source: s.url };
  }

  /**
   * Supreme Court of Nigeria judgments whose text names section `id` of its statute, with the
   * passage that names it and a link to the judgment. Changes nothing on the page.
   */
  async findCourtRulings(id) {
    this.ready();
    const s = this.index.byId.get(String(id));
    if (!s) return { ok: false, reason: `There is no section "${id}" here. Use an id from a search result, such as "constitution:35".`, field: "id" };
    if (this.rulings.has(s.id)) return structuredClone(this.rulings.get(s.id));
    let r;
    try {
      const res = await fetch(`${this.casesUrl}?section=${encodeURIComponent(s.id)}`, { signal: AbortSignal.timeout(20_000) });
      r = await res.json();
    } catch {
      return { ok: false, reason: "The court-judgment search could not be reached. Answer from the statute alone." };
    }
    if (!r || r.ok !== true || !Array.isArray(r.cases)) return { ok: false, reason: r?.reason || "The court-judgment search failed. Answer from the statute alone." };
    const out = {
      ok: true,
      id: s.id,
      label: sectionLabel(s),
      cases: r.cases.slice(0, 3).map((c) => ({ case: String(c.case), court: String(c.court), date: c.date ?? null, passage: String(c.passage), judgment: c.judgment ?? null })),
      note: String(r.note || ""),
      source: String(r.source || ""),
    };
    this.rulings.set(s.id, out);
    return structuredClone(out);
  }

  /**
   * Where a quote in an answer comes from: "law" (word for word in a section), "ruling" (in a
   * judgment passage this page returned), "visitor" (the visitor's own words), or null.
   */
  quoteSource(quote, visitorText = "") {
    this.ready();
    const q = normalise(quote);
    if (!q) return null;
    if (!this.lawText) this.lawText = this.index.sections.map((s) => normalise(s.text));
    if (this.lawText.some((t) => t.includes(q))) return "law";
    for (const r of this.rulings.values()) {
      if (r.cases.some((c) => normalise(c.passage).includes(q))) return "ruling";
    }
    if (normalise(visitorText).includes(q)) return "visitor";
    return null;
  }

  /** Which language to answer the visitor in, from their own words. Changes nothing. */
  replyLanguage(text) {
    const language = looksPidgin(text) ? "pidgin" : "english";
    return { ok: true, language, rule: REPLY_RULES[language] };
  }

  // Page operations: the page's own form and reader call these. They show results on the page.

  showSearch(query) {
    const r = this.searchStatutes(query, 8);
    if (r.ok) this.lastSearch = { query: r.query, results: r.results };
    this.render?.();
    return r;
  }

  showSection(id) {
    const r = this.readSection(id);
    if (r.ok) this.openSection = r.id;
    this.render?.();
    return r;
  }
}

export class App {
  static page = new WetinPage();
}
