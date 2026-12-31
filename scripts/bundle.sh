#!/usr/bin/env bash
# Type checks Client/ and bundles what the pages load from it: the client with Jellyfin's TypeScript SDK, and the reader with the engines that open each format.
set -euo pipefail
cd "$(dirname "$0")/.."

# The tools and the packages come from package-lock.json, so every build uses the same ones.
if [ ! -f node_modules/.package-lock.json ] || [ package-lock.json -nt node_modules/.package-lock.json ]; then
  npm ci --ignore-scripts --no-audit --no-fund
fi

CLIENT=Jellyfin.Plugin.Necto/Client
WEB=Jellyfin.Plugin.Necto/Web
bundle() {
  node_modules/.bin/esbuild "$1" --bundle --minify --format=esm --target=chrome103,safari16.4,firefox115 --legal-comments=eof --log-level=warning --outfile="$2" "${@:3}"
}

node_modules/.bin/tsc --noEmit -p tsconfig.json
bundle "$CLIENT/server.ts" "$WEB/necto_app_server.js" \
  --banner:js='/*! Includes @jellyfin/sdk (MPL-2.0, https://github.com/jellyfin/jellyfin-sdk-typescript) and axios (MIT). */'
# foliate-js also opens formats and has tools the reader does not use, which stay out.
bundle "$CLIENT/reader/engine.ts" "$WEB/necto_app_engine.js" \
  --external:./vendor/zip.js --external:./vendor/fflate.js --external:./comic-book.js --external:./fb2.js --external:./mobi.js --external:./pdf.js --external:./fixed-layout.js --external:./search.js --external:./tts.js \
  --banner:js="/*! Includes foliate-js (MIT, https://github.com/readest/foliate-js) and zip.js (BSD-3-Clause, https://github.com/gildas-lormeau/zip.js).

$(cat node_modules/foliate-js/LICENSE)

$(cat node_modules/@zip.js/zip.js/LICENSE)
*/"
bundle "$CLIENT/reader/pdf.ts" "$WEB/necto_app_pdf.js" \
  --banner:js='/*! Includes pdf.js (Apache-2.0, https://github.com/mozilla/pdf.js). */'
bundle node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs "$WEB/necto_app_pdfworker.js" \
  --banner:js='/*! pdf.js (Apache-2.0, https://github.com/mozilla/pdf.js). */'
bundle "$CLIENT/reader/unpack.worker.ts" "$WEB/necto_app_unpack.js" --loader:.wasm=binary --external:module \
  --banner:js="/*! Includes libarchive.js (MIT, https://github.com/nika-begiashvili/libarchivejs) with libarchive (BSD-2-Clause, https://github.com/libarchive/libarchive).

$(cat node_modules/libarchive.js/LICENSE)
*/"
node scripts/pdf-data.mjs "$WEB/necto_app_pdfdata.zip"
