#!/usr/bin/env bash
# Copy the demo partner's public files into dist/ with the kit's headers.
set -euo pipefail
cd "$(dirname "$0")"
rm -rf dist && mkdir -p dist
cp -r index.html styles.css assistant.css site.js site-actions.js agent-manifest.json agent-mcp.json \
  links.json help_desk.network.json .well-known bridge runtime dist/
cat > dist/_headers <<'H'
/agent-manifest.json
  Access-Control-Allow-Origin: *
/help_desk.network.json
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
echo "dist/: $(find dist -type f | wc -l) files"
