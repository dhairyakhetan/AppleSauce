#!/usr/bin/env bash
# Builds the question-writing kit: a zip to unpack into an empty folder and open Claude there. It holds the prompt, the
# skill, the checker as one file (node check.mjs, nothing to install) and an empty "questions" folder.
#   bash tools/games-check/build-kit.sh [output.zip]
set -euo pipefail
cd "$(dirname "$0")/../.."
out="$(realpath -m "${1:-shikshaq-questions-kit.zip}")"
tmp="$(mktemp -d)"
kit="$tmp/shikshaq-questions"
mkdir -p "$kit/questions"
npx esbuild tools/games-check/check.ts --bundle --platform=node --format=esm --log-level=warning \
  --banner:js="import { createRequire } from 'module'; const require = createRequire(import.meta.url);" --outfile="$kit/check.mjs"
cp tools/games-check/kit/CLAUDE.md tools/games-check/kit/master_prompt.md "$kit/"
# the skill, with its commands and paths for this folder
sed -e 's#`npx tsx tools/games-check/check.ts questions`, in the Shikshaq repository#`node check.mjs questions`#' \
    -e 's#`npx tsx tools/games-check/check.ts questions`#`node check.mjs questions`#g' \
    -e 's#or in the Shikshaq repository read them from src/dummy/games-sample-chapters.json#or run `node check.mjs --chapters <board> <class> "<subject>"`, which prints them#' \
    -e 's#(public/games/master_prompt.md in the Shikshaq folder)#(master_prompt.md in this folder)#' \
    public/games/instructions.md > "$kit/instructions.md"
if grep -n "tools/games-check\|src/dummy\|Shikshaq repository\|npx tsx" "$kit/instructions.md"; then echo "instructions.md still names repository paths" >&2; exit 1; fi
rm -f "$out"
(cd "$tmp" && zip -qr "$out" shikshaq-questions)
rm -rf "$tmp"
echo "$out"
