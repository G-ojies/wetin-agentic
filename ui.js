// The page's own controls: search form, section reader, quote checker. They call the same
// App.page methods as the assistant's site actions.
import { App } from "./script.js";

const $ = (sel) => document.querySelector(sel);
const page = App.page;

function renderResults() {
  const list = $("#search-results");
  list.replaceChildren();
  for (const r of page.lastSearch?.results ?? []) {
    const li = document.createElement("li");
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "linklike";
    btn.textContent = `${r.label}: ${r.title}`;
    btn.addEventListener("click", () => {
      page.showSection(r.id);
      $("#reader").scrollIntoView({ behavior: "smooth", block: "start" });
    });
    const p = document.createElement("p");
    p.className = "excerpt";
    p.textContent = r.excerpt.length >= 600 ? r.excerpt + "…" : r.excerpt;
    li.append(btn, p);
    list.append(li);
  }
}

function renderReader() {
  if (!page.openSection) return;
  const r = page.readSection(page.openSection);
  if (!r.ok) return;
  $("#reader").hidden = false;
  $("#reader-heading").textContent = `${r.label[0].toUpperCase()}${r.label.slice(1)}: ${r.title}`;
  $("#reader-meta").textContent = `${r.statute} · id ${r.id}`;
  $("#reader-text").textContent = r.text;
  $("#reader-source").href = r.source;
  $("#quote-section").value = r.id;
}

page.render = () => {
  renderResults();
  renderReader();
};

async function start() {
  const status = $("#search-status");
  try {
    await page.ensureLoaded();
    status.textContent = `${page.statutes.reduce((n, s) => n + s.sections, 0).toLocaleString()} sections from ${page.statutes.length} statutes are ready to search.`;
  } catch (e) {
    status.textContent = "The statutes could not load. Reload the page to try again.";
    console.error(e);
    return;
  }

  $("#search-form").addEventListener("submit", (ev) => {
    ev.preventDefault();
    const r = page.showSearch($("#search-query").value);
    status.textContent = r.ok ? (r.results.length ? `${r.results.length} sections match.` : "No section matches. Try other words.") : r.reason;
  });

  $("#quote-form").addEventListener("submit", (ev) => {
    ev.preventDefault();
    const out = $("#quote-result");
    const r = page.checkQuote($("#quote-section").value.trim(), $("#quote-text").value);
    out.className = "";
    if (!r.ok) {
      out.textContent = r.reason;
      return;
    }
    out.className = r.verbatim ? "verified" : "not-found";
    out.textContent = r.verbatim
      ? `Yes: these ${r.words} words are in ${r.label}.`
      : `No: these words are not in ${r.label}. They may be a paraphrase, or from another section.`;
  });
}

start();
