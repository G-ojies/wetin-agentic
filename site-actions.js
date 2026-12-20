// Registers Wetin's operations with the agent runtime. agent-manifest.json loads this module
// through "actions.module"; the names in "actions.agentTools" become model tools called
// website_<name>. Every action here only reads: none changes the page or sends anything.
import { App, MAX_QUOTE_WORDS } from "./script.js";

// The statutes in data/corpus.json. An enum stops the model from inventing a statute.
const STATUTES = ["acja", "child-rights", "constitution", "cybercrimes", "labour-act", "ndpa", "police-act", "tenancy-lagos"];

/** The longest quote the assistant may give, in words. */
export { MAX_QUOTE_WORDS };

// The bridge (bridge/bridge-actions.js) reuses these definitions with a fresh page of its own.
export class SiteActions {
  static registerActions(actions) {
    actions.register(SiteActions.siteInfoAction());
    actions.register(SiteActions.searchAction());
    actions.register(SiteActions.readSectionAction());
    actions.register(SiteActions.checkQuoteAction());
    actions.register(SiteActions.detectLanguageAction());
    actions.register(SiteActions.courtRulingsAction());
  }

  static courtRulingsAction(page = App.page) {
    return {
      name: "find_court_rulings",
      description:
        "Find Supreme Court of Nigeria judgments whose text names one section, such as 'constitution:35'. Returns up to 3 cases, each with the case name, date, the passage from the judgment that names the section, and a link to the judgment. The passage shows the court dealing with the section; it is not a summary of what the court decided. An empty list means none was found.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["id"],
        properties: { id: { type: "string", minLength: 3, maxLength: 40, description: "Section id from website_search_statutes, such as 'constitution:35'." } },
      },
      execute: async (args) => {
        await page.ensureLoaded();
        return page.findCourtRulings(args.id);
      },
    };
  }

  static detectLanguageAction(page = App.page) {
    return {
      name: "detect_language",
      description:
        "For the front assistant only. Says whether to answer in Nigerian Pidgin or English, from the visitor's latest message, and returns the rule to follow. Call it in your first reply of every turn, in the same reply as your other calls, and follow its rule when you write the answer.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["message"],
        properties: { message: { type: "string", minLength: 1, maxLength: 2000, description: "The visitor's latest message, exactly as they wrote it." } },
      },
      execute: async (args) => page.replyLanguage(args.message),
    };
  }

  static siteInfoAction(page = App.page) {
    return {
      name: "get_site_info",
      description:
        "Read what Wetin covers: the eight statutes (key, name, number of sections), what the site cannot do, and the not-legal-advice note. Call it when the visitor asks what Wetin covers or asks for something outside it.",
      effect: "read",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: async () => {
        await page.ensureLoaded();
        return page.getState();
      },
    };
  }

  static searchAction(page = App.page) {
    return {
      name: "search_statutes",
      description:
        "Search the eight Nigerian statutes. Returns up to 8 sections, each with id, label (say it exactly when citing), title, an excerpt (the part of the section that best matches the search, up to 600 characters; a core section's excerpt starts at the subsection that holds its main rule) and the official source link. Results marked core: true are the main sections for that kind of situation (arrest, search, beating, sick pay, tenancy, work, online) and come first. Search first with the plain words of what happened, then with formal legal words such as 'arrest without warrant', 'notice to quit yearly tenant', 'wages payment'.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["query"],
        properties: {
          query: { type: "string", minLength: 2, maxLength: 200, description: "Search words in formal legal English." },
          limit: { type: "integer", minimum: 1, maximum: 8, description: "How many sections to return (default 5)." },
          statute: { type: "string", enum: STATUTES, description: "Only search this statute (optional)." },
        },
      },
      execute: async (args) => {
        await page.ensureLoaded();
        return page.searchStatutes(args.query, args.limit ?? 5, args.statute);
      },
    };
  }

  static readSectionAction(page = App.page) {
    return {
      name: "read_section",
      description:
        "Read the full official text of one section by its id from a search result, such as 'constitution:35'. Read a section before you rely on it or quote it: a search excerpt can stop before the part that matters.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["id"],
        properties: { id: { type: "string", minLength: 3, maxLength: 40, description: "Section id from website_search_statutes, such as 'acja:6'." } },
      },
      execute: async (args) => {
        await page.ensureLoaded();
        return page.readSection(args.id);
      },
    };
  }

  static checkQuoteAction(page = App.page) {
    return {
      name: "check_quote",
      description:
        "Check that a quote is word for word in a section (case, punctuation and line breaks ignored, 4 to 40 words). Returns verbatim true or false. Call it for every quote before you give it, and drop any quote that comes back false. A longer quote is refused: pick the 8 to 40 words that prove the answer.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["id", "quote"],
        properties: {
          id: { type: "string", minLength: 3, maxLength: 40, description: "Section id, such as 'constitution:35'." },
          quote: { type: "string", minLength: 10, maxLength: 1000, description: "The exact words you want to quote." },
        },
      },
      execute: async (args) => {
        await page.ensureLoaded();
        // The assistant quotes short extracts, never a whole subsection. The page's own quote
        // checker has no upper limit: a reader may check any length.
        const r = page.checkQuote(args.id, args.quote);
        if (r.ok && r.words > MAX_QUOTE_WORDS) {
          return { ok: false, reason: `That quote is ${r.words} words. Quote at most ${MAX_QUOTE_WORDS}: pick the 8 to ${MAX_QUOTE_WORDS} words that prove the answer and check them.`, field: "quote" };
        }
        return r;
      },
    };
  }
}

export const registerActions = SiteActions.registerActions;
