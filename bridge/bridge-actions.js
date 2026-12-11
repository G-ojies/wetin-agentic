// The reads Wetin shares with other agent sites that call its network.
//
// Each runs here, in a hidden frame on Wetin's own origin, with Wetin's own code and a fresh
// copy of the statute index (data/corpus.json). Nothing here sees Wetin's page or what a
// visitor did on it: the bridge copy of get_site_info leaves out the page's open search and
// section. Every shared action only reads, and returns only what the public page shows: the
// text of the law, its official source links, whether a quote is in it, and the public
// Supreme Court judgments that name a section.
import { WetinPage } from "../script.js";
import { SiteActions } from "../site-actions.js";

class BridgeActions {
  /**
   * Every site on the web. Each read returns only what the public page shows (the text of
   * the law, its source links, whether a quote is in it), and the site owner agreed to share
   * them with every site (7 Dec 2026). A write, if one is ever added, must list exact sites.
   */
  static CALLERS = ["*"];

  /** A fresh page of Wetin's own, never the visitor's page on another site. */
  static page = new WetinPage();

  static registerActions(actions) {
    const page = BridgeActions.page;
    const info = SiteActions.siteInfoAction(page);
    const pageExecute = info.execute;
    info.execute = async (args) => {
      const state = await pageExecute(args);
      delete state.page; // the page's open search and section belong to one visitor
      return state;
    };
    for (const action of [
      info,
      SiteActions.searchAction(page),
      SiteActions.readSectionAction(page),
      SiteActions.checkQuoteAction(page),
      SiteActions.detectLanguageAction(page),
      SiteActions.courtRulingsAction(page),
    ]) {
      actions.register({ ...action, availability: "bridge", callerOrigins: BridgeActions.CALLERS });
    }
  }
}

// The bridge calls the module's registerActions export.
export const registerActions = BridgeActions.registerActions;
