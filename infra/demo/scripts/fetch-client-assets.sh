#!/bin/sh
# Read-only copy of the public brand files BeMe's site profile points to
# (/brand/*, /fonts/*), so the local bemeapp.ai stand-in serves them as the real
# domain does. The files are BeMe's (the fonts are licensed to BeMe): they stay
# in the git-ignored .runtime/ folder and are never committed.
set -eu
. "$(dirname -- "$0")/lib.sh"
dest="$DEMO_DIR/.runtime/client-assets/beme"
mkdir -p "$dest"
paths=$(node -e '
const p = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
const urls = [p.logo.src, ...(p.fonts.faces ?? []).map((f) => f.url)].filter((u) => u && u.startsWith("/"));
console.log(urls.join("\n"));
' "$REPO_DIR/apps/site/profiles/beme.json")
for path in $paths; do
	mkdir -p "$dest$(dirname "$path")"
	curl -fsS --max-time 30 -o "$dest$path" "https://bemeapp.ai$path"
	echo "fetched $path"
done
