#!/usr/bin/env bash
# Type checks Client/server.ts and bundles it with Jellyfin's TypeScript SDK into the script the pages load.
set -euo pipefail
cd "$(dirname "$0")/.."

# The tools and the SDK come from package-lock.json, so every build uses the same ones.
if [ ! -f node_modules/.package-lock.json ] || [ package-lock.json -nt node_modules/.package-lock.json ]; then
  npm ci --ignore-scripts --no-audit --no-fund
fi

node_modules/.bin/tsc --noEmit -p tsconfig.json
node_modules/.bin/esbuild Jellyfin.Plugin.Necto/Client/server.ts --bundle --minify --format=esm --target=chrome103,safari16.4,firefox115 \
  --banner:js='/*! Includes @jellyfin/sdk (MPL-2.0, https://github.com/jellyfin/jellyfin-sdk-typescript) and axios (MIT). */' --legal-comments=eof --log-level=warning --outfile=Jellyfin.Plugin.Necto/Web/necto_app_server.js
