#!/usr/bin/env bash
# Copy the site's public files into dist/ for static hosting (Cloudflare Pages), with the
# headers the agentify-website kit asks for ("Static hosting"). Tests, the proxy, the
# network source and private/ stay out.
set -euo pipefail
cd "$(dirname "$0")/.."
rm -rf dist && mkdir -p dist
cp -r index.html styles.css assistant.css script.js ui.js site.js site-actions.js \
  agent-manifest.json agent-mcp.json links.json wetin.network.json \
  .well-known bridge data runtime dist/
cat > dist/_headers <<'H'
/agent-manifest.json
  Access-Control-Allow-Origin: *
/wetin.network.json
  Access-Control-Allow-Origin: *
/links.json
  Access-Control-Allow-Origin: *
/agent-mcp.json
  Access-Control-Allow-Origin: *
/.well-known/nsdeploy.json
  Access-Control-Allow-Origin: *
/.well-known/nsdeploy-agent.json
  Access-Control-Allow-Origin: *
/runtime/sandbox-worker.js
  Content-Security-Policy: default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'
/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
H
echo "dist/: $(find dist -type f | wc -l) files, $(du -sh dist | cut -f1)"
