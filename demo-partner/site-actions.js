// The help desk's one action: read what the desk offers and its link to Wetin, from the page.
// It only reads. Its result gives the agent the Wetin link the partner rules say to give.
function deskInfo() {
  const text = (id) => document.getElementById(id)?.textContent.replace(/\s+/g, " ").trim() || "";
  return {
    ok: true,
    site: "Renters' Help Desk (a demo site, not a real organisation)",
    tips: [...document.querySelectorAll("#desk-tips li")].map((li) => li.textContent.trim()),
    limits: text("desk-limits"),
    wetin: { name: "Wetin", link: document.getElementById("wetin-link")?.href || "", about: text("law-link") },
  };
}

class SiteActions {
  static registerActions(actions) {
    actions.register({
      name: "get_desk_info",
      description: "Read what this help desk offers: its tips for renters, what it cannot do, and the link to Wetin, the law site it asks. Changes nothing. Call it before answering about the desk, and to get Wetin's link.",
      effect: "read",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: async () => deskInfo(),
    });
  }
}

export const registerActions = SiteActions.registerActions;
