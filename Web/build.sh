#!/bin/bash
set -eu
cd "$(dirname "$0")"
base="$HOME/Developer/personal/miniswift/web/v1-web"
node "$base/scripts/compile.mjs" Sources site/app.wasm > build.log 2>&1 || { head -18 build.log; exit 1; }
head -4 build.log
cp "$base"/dist/{engine.min.js,app_worker.mjs,seam_tree.mjs,wasm_os_seams.mjs,stdlib.wasm} site/
