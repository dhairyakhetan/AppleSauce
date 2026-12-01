#!/usr/bin/env bash
# Builds the question-writing kit: a zip whose files are at its top level, to unpack into an empty folder and open Claude
# there: the prompt, the skill, the list of chapters left (chapters_left.md), the checker as one file (node check.mjs, nothing to install) and an empty "questions" folder.
#   bash tools/games-check/build-kit.sh [output.zip]
set -euo pipefail
cd "$(dirname "$0")/../.."
out="$(realpath -m "${1:-shikshaq-questions-kit.zip}")"
tmp="$(mktemp -d)"
kit="$tmp/shikshaq-questions"
mkdir -p "$kit/questions"
npx esbuild tools/games-check/check.ts --bundle --platform=node --format=esm --log-level=warning \
  --banner:js="import { createRequire } from 'module'; const require = createRequire(import.meta.url);" --outfile="$kit/check.mjs"
node "$kit/check.mjs" --checklist > "$kit/chapters_left.md"
cp tools/games-check/kit/CLAUDE.md tools/games-check/kit/master_prompt.md "$kit/"
cp public/games/instructions.md "$kit/instructions.md"
if grep -n "tools/games-check\|src/dummy\|Shikshaq repository\|npx tsx\|public/games" "$kit/instructions.md" "$kit/master_prompt.md"; then echo "the kit names repository paths" >&2; exit 1; fi
rm -f "$out"
(cd "$kit" && zip -qr "$out" .)
rm -rf "$tmp"
echo "$out"
