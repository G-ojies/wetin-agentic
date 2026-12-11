# Wetin, agentic

Know your rights in Nigeria, as an open agentic website (Open Agentic Web MVP Profile 0.3).

Wetin lets anyone search and read the official text of eight Nigerian statutes, check a quote
against that text word for word, and ask an assistant in English or Nigerian Pidgin. The
assistant answers only from the statutes, names the exact section, and links to its source.
Other agent websites can call Wetin's network and use the same reads.

- **Site:** https://wetin-agentic.wetin-hotline-cloudflare.workers.dev/
- **Network URL:** `https://wetin-agentic.wetin-hotline-cloudflare.workers.dev/wetin`
- **Demo partner site:** https://wetin-help-desk-demo.wetin-hotline-cloudflare.workers.dev/
  (a made-up renters' help desk whose assistant asks Wetin; see "Linked site" below)

Wetin gives general legal information from the text of the law. It is not a lawyer and does
not give advice on a particular case.

## What it covers

The Constitution of the Federal Republic of Nigeria 1999 (as amended), the Administration of
Criminal Justice Act 2015, the Nigeria Police Act 2020, the Tenancy Law of Lagos State 2011,
the Labour Act (Cap. L1, LFN 2004), the Nigeria Data Protection Act 2023, the Cybercrimes
(Prohibition, Prevention, etc.) Act 2015 and the Child's Rights Act 2003:
1,460 sections in `data/corpus.json`. For a section, Wetin can also show Supreme Court of
Nigeria judgments that name it (see "Court judgments" below). Wetin does not cover other case
law, other laws, or other states' tenancy laws, and it cannot contact anyone or file anything.

## How it works

The page works on its own: a search form, a section reader and a quote checker, all running
in the browser on `data/corpus.json` (BM25 search, no server).

The assistant is a two-agent network (`wetin.hocon`, built to `wetin.network.json`) that runs
in the visitor's browser on the agentic-web runtime:

| Agent | Job | Uses |
|---|---|---|
| `wetin` (front) | Talks to the visitor in English or Pidgin, gives the rule with the section and its source link | `rights_researcher`, `website_detect_language` |
| `rights_researcher` | Finds the section that settles the question, reads it, checks every quote | `website_search_statutes`, `website_read_section`, `website_check_quote` |

The runtime gives the page's actions to every agent; the instructions give each agent its job.

The page's actions (`site-actions.js`), all read-only:

| Action | Effect | What it does |
|---|---|---|
| `get_site_info` | read | The statutes covered, what Wetin cannot do, the not-legal-advice note |
| `search_statutes` | read | Searches the statutes; returns section ids, labels, excerpts and source links |
| `read_section` | read | The full text of one section and its source link |
| `check_quote` | read | Whether a quote is word for word in a section (case, punctuation and line breaks ignored) |
| `detect_language` | read | Whether the visitor wrote in Pidgin or English, and the reply rule to follow |
| `find_court_rulings` | read | Up to 3 Supreme Court of Nigeria judgments that name a section, each with the passage that names it and a link to the judgment |

None of them changes the page. The assistant is told to take facts about the law only from
these results, never from memory, and never to invent a section, a quote, a time limit or an
amount.

## Court judgments

`find_court_rulings` and the "Supreme Court judgments that name this section" button in the
section reader ask the site's router (`GET /v1/cases?section=constitution:35`), which searches
[Pandex](https://www.pandex.io)'s collection of Supreme Court of Nigeria judgments
(`proxy/cases.mjs`). The Pandex key is a Worker secret (`PANDEX_API_KEY`) and never reaches a
browser; the route answers only the site's own origins, under the same per-visitor limit, and
keeps each section's answer for 12 hours.

A judgment is listed only when its passage names the section and the statute in one phrase,
such as "Section 35 of the 1999 Constitution". Mentions of another law's section with the same
number, and of older versions numbered differently (the 1979 Constitution, the Police Act of
2004), never count. The assistant shows the case name, date, link and the passage word for
word, and is told never to say what the court decided or that a ruling fits the visitor's
case. Many sections have no Supreme Court judgment that names them; the answer then says none
was found.

## Model calls and privacy

The assistant sends the visitor's messages, and the statute text it reads, to an AI provider.
By default the site pays: the runtime calls the site's router, a Cloudflare Worker
(`proxy/worker.mjs`), with no key. The router holds the site's key as a Worker secret, accepts
calls only from the site's own origins and only for the network's model, sets `max_tokens`,
and limits each visitor to 30 calls a minute. The key has a small daily spending cap; when it
is used up, the chat says so and a visitor can add their own key in **AI model settings**.

If you try your own key, afterwards delete the saved setup in AI model settings and close the
tab: the tab keeps using the key until it is closed.

## Other sites calling Wetin

Other agent websites can put Wetin's network URL in their agents' `tools`. Their visitor first
sees a consent card naming Wetin and the start of the request. Wetin's network then runs in
that visitor's browser, on the calling site's router or the visitor's key. Wetin's bridge
(`bridge/bridge-actions.js`) shares its five reads with every site: they return only what
Wetin's public page shows. Each runs in a hidden frame on Wetin's own origin with a fresh copy
of the statutes; nothing a visitor has open on Wetin's page is shared. Wetin's network calls
no other sites.

## Linked site

`demo-partner/` is a demo partner site, "Renters' Help Desk", made up for this demo and not a
real organisation. Its assistant (`help_desk.hocon`) asks Wetin about the law:

- **Partner URL:** `https://wetin-agentic.wetin-hotline-cloudflare.workers.dev/wetin`,
  labelled "Wetin (Nigerian law)" on the card.
- **The consent card** shows that label, Wetin's host and the first 140 characters of the
  request, before anything is sent. **Always allow** skips the card for that host until the
  page is reloaded.
- **A request** is one short question with the key facts. The assistant is told never to put
  names, emails or phone numbers in it, but the runtime does not filter it, so the visitor
  checks it on the card.
- **Wetin's network runs in the help desk visitor's browser**, on the help desk's router or
  the visitor's key, with Wetin's five shared reads. A call costs more than the card's token
  estimate: Wetin's agents make several model calls of their own.

## Run it locally

Needs Node.js 22 or newer and the agentic-web repository
(https://github.com/cognizant-ai-labs/agentic-web) for the build and serve scripts. From this
folder, with `SKILL_DIR` set to that repository's `skills/agentify-website`:

```shell
node $SKILL_DIR/scripts/build_network.mjs wetin.hocon --manifest agent-manifest.json
node --test "tests/*.test.mjs"
node $SKILL_DIR/scripts/serve_site.mjs . --port 8070 --open-as 127.0.0.1
```

For a local router instead of the hosted one, run `OTARI_API_KEY=... SITE_ORIGINS=http://127.0.0.1:8070 node proxy/dev-proxy.mjs`
and set `llm_router.base_url` in `agent-manifest.json` to `http://127.0.0.1:8787/v1`.

The tests (21) use the real runtime and corpus with a scripted model and a fake provider, and
make no model calls.

## Deploy

```shell
bash scripts/bundle.sh && npx wrangler deploy          # the site: dist/ only
cd proxy && npx wrangler deploy                         # the router
npx wrangler secret put OTARI_API_KEY                   # once, from proxy/
cd demo-partner && ./bundle.sh && npx wrangler deploy   # the demo partner
```

`scripts/bundle.sh` copies only the public files to `dist/` and writes the headers the
runtime needs: `Access-Control-Allow-Origin: *` on `agent-manifest.json`,
`wetin.network.json`, `links.json`, `agent-mcp.json` and the two `.well-known` files, and a
Content-Security-Policy on `runtime/sandbox-worker.js`. `bridge/` is never blocked from
framing.

## Files

| Path | What it is |
|---|---|
| `index.html`, `styles.css`, `ui.js`, `script.js` | The page: search, section reader, quote checker; `script.js` holds the page object and the search index |
| `site.js`, `assistant.css` | Mount the assistant on the page |
| `site-actions.js` | The page's actions for the assistant |
| `wetin.hocon` | The network's source; `wetin.network.json` is built from it |
| `agent-manifest.json`, `links.json`, `agent-mcp.json`, `.well-known/` | The manifest and discovery files |
| `bridge/` | The action bridge other sites load; `bridge-actions.js` is what it shares |
| `data/corpus.json` | The statutes |
| `proxy/` | The router: shared rules (`router.mjs`), the Worker and a local stand-in |
| `tests/` | Node tests |
| `demo-partner/` | The demo partner site |
| `runtime/` | Browser runtime copied from cognizant-ai-labs/agentic-web (`skills/agentify-website/runtime`), Apache-2.0, see `runtime/LICENSE.txt` |
