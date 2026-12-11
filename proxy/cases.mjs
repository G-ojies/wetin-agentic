// Supreme Court of Nigeria judgments that mention a Wetin section, from Pandex
// (pandex.io, source "ng.supremecourt"). Runs in the router, so the Pandex key stays a server
// secret and never reaches a browser.
//
// A judgment is returned only when its matching passage names the section number AND the
// statute, such as "Section 35 of the Constitution". A judgment that cites another law's
// section 35 is left out. The passage is what the judgment says; nothing here summarises
// what the court decided.

/**
 * Wetin statute key -> how judgments name it, the search words, and `older`: a mention of an
 * earlier version whose sections are numbered differently (the 1979 Constitution, the Police
 * Act of 2004), which never counts.
 */
export const STATUTE_NAMES = {
  constitution: { pattern: /constitution/i, words: "Constitution", older: /\b(1979|1963|1960)\b/ },
  acja: { pattern: /(?:administration of criminal justice act|ACJA)/i, words: "Administration of Criminal Justice Act" },
  "police-act": { pattern: /police act/i, words: "Police Act", older: /\bcap\.?\s*(p\s*)?19\b|\b(2004|1990|1967|1943)\b/i },
  "tenancy-lagos": { pattern: /tenancy law/i, words: "Tenancy Law" },
  "labour-act": { pattern: /labour act/i, words: "Labour Act" },
  ndpa: { pattern: /(?:nigeria )?data protection act/i, words: "Data Protection Act" },
  cybercrimes: { pattern: /cybercrimes?/i, words: "Cybercrimes Act" },
  "child-rights": { pattern: /child'?s? rights act/i, words: "Child's Rights Act" },
};

const ID = /^([a-z-]+):(\d{1,3}[A-Z]?)$/;
const EXCERPT_MAX = 420;

/**
 * Where this passage names section `num` of the statute, as one phrase: "Section 35 of the
 * 1999 Constitution", "S. 35(5) of the Constitution", "section 6 of the ACJA". The statute must
 * follow the number in the same clause, so "section 34 of the AMCON Act ... the Constitution"
 * does not count. Returns the match's index, or -1.
 */
export function findSectionPhrase(text, num, statute) {
  const n = String(num).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const phrase = new RegExp(`\\b(?:sections?|s\\.|ss\\.)\\s*${n}(?![0-9A-Za-z])(?:\\s*\\([0-9a-z]+\\))*[^.;:]{0,40}?\\b(?:of|under|in)\\s+(?:the\\s+)?[^.;:]{0,25}?${STATUTE_NAMES[statute].pattern.source}`, "i");
  const t = String(text || "");
  const older = STATUTE_NAMES[statute].older;
  for (let from = 0; from < t.length; ) {
    phrase.lastIndex = 0;
    const m = phrase.exec(t.slice(from));
    if (!m) return -1;
    const at = from + m.index;
    // The year or chapter right after the name says which version: "Constitution 1979", "Police Act Cap. 19".
    const named = t.slice(at, at + m[0].length + 30);
    if (!older || !older.test(named)) return at;
    from = at + m[0].length;
  }
  return -1;
}

/** True when the passage names section `num` of the statute (see findSectionPhrase). */
export function namesSection(text, num, statute) {
  return findSectionPhrase(text, num, statute) >= 0;
}

/** Up to EXCERPT_MAX characters of the passage, around where it names the section. */
function excerptAround(text, at) {
  const t = String(text || "").replace(/\s+/g, " ").trim();
  if (t.length <= EXCERPT_MAX) return t;
  const from = Math.max(0, Math.min(at - 120, t.length - EXCERPT_MAX));
  return `${from > 0 ? "… " : ""}${t.slice(from, from + EXCERPT_MAX).trim()}${from + EXCERPT_MAX < t.length ? " …" : ""}`;
}

/**
 * Build the lookup.
 *
 * :param options.key: The Pandex API key.
 * :param options.upstream: Pandex API base URL.
 * :param options.fetchImpl: fetch, replaceable in tests.
 * :param options.ttlMs: How long a section's answer is kept in memory.
 * :return: async (sectionId) => {ok, ...}.
 */
export function createCaseFinder({ key, upstream = "https://api.pandex.io/v1", fetchImpl = fetch, ttlMs = 12 * 3600_000, log = () => {} }) {
  if (!key) throw new Error("PANDEX_API_KEY is not set");
  const base = upstream.replace(/\/+$/, "");
  const cache = new Map(); // id -> {at, value}

  return async function findCases(sectionId) {
    const m = ID.exec(String(sectionId || ""));
    if (!m || !STATUTE_NAMES[m[1]]) return { ok: false, reason: `"${sectionId}" is not a Wetin section id, such as "constitution:35".` };
    const [, statute, num] = m;
    const hit = cache.get(sectionId);
    if (hit && Date.now() - hit.at < ttlMs) return hit.value;

    let res;
    try {
      res = await fetchImpl(`${base}/search`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
        body: JSON.stringify({ query: `"section ${num}" ${STATUTE_NAMES[statute].words}`, source: "ng.supremecourt", limit: 10, max_tokens: 4000 }),
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      res = null;
    }
    if (!res || !res.ok) {
      log("error", "pandex", res ? res.status : "network error");
      return { ok: false, reason: "The court-judgment search could not be reached. Answer from the statute alone." };
    }
    const data = await res.json();
    const seen = new Set();
    const cases = [];
    for (const h of data.hits || []) {
      const flat = String(h.text || "").replace(/\s+/g, " ").trim();
      const at = findSectionPhrase(flat, num, statute);
      if (seen.has(h.id) || at < 0) continue;
      seen.add(h.id);
      cases.push({
        case: String(h.title || "").replace(/\s+/g, " ").trim(),
        court: "Supreme Court of Nigeria",
        date: h.date || null,
        passage: excerptAround(flat, at),
        judgment: h.url || null,
        ref: `${h.id}#${h.element}`,
      });
      if (cases.length === 3) break;
    }
    const value = {
      ok: true,
      section: sectionId,
      cases,
      note: cases.length
        ? "Each passage is from the judgment and names this section. It shows the court dealing with the section; it is not a summary of what the court decided."
        : "No Supreme Court judgment found that names this section of this statute.",
      source: "Pandex (pandex.io), Supreme Court of Nigeria judgments",
    };
    cache.set(sectionId, { at: Date.now(), value });
    return value;
  };
}
