# games-check

The games site's checker as a command, for an AI (or a person) that has written question files. No network, no key, no database.

```
npx tsx tools/games-check/check.ts questions                  every .txt in the folder "questions"
npx tsx tools/games-check/check.ts questions/CBSE06ENG.txt    one file
```

It lists, per file, the chapters it found against the site's list, every question with an error and what to change, and the notes an HoD would see. Exit code 1 when a file has errors. The list of chapters it checks against is `src/dummy/games-sample-chapters.json` (25 November 2026): a chapter added to the live site since is reported as not on the list here.

`samples/` holds two example files: `CBSE10CAP.txt` (clean) and `CBSE10MMD.txt` (four mistakes on purpose), to drop on Write questions and see how it reads them.

The prompt is `kit/master_prompt.md`, and the skill it reads is `public/games/instructions.md`. The AI saves its files in a folder called `questions` and you drop them on the site; nothing here sends anything.

## The kit (a zip to run it anywhere)

`bash tools/games-check/build-kit.sh out.zip` builds a zip (files at its top level, no folder around them) with a short prompt (`kit/master_prompt.md`), the skill, `chapters_left.md` (every chapter on the list as a tick list, CBSE first; the AI takes its chapters from it and marks a subject `[x]` once its file checks OK), the checker as one file (`node check.mjs ...`, nothing to install) and an empty `questions` folder. Unpack it into an empty folder, open Claude there and say "Do CBSE class 6 English". Rebuild it after changing the skill or the checker. The AI names a subject's file `CBSE06ENG(unverified).txt` until it is checked, then renames it to its code and checks again; the checker, on a clean check of a file under its final name, ticks that subject's chapters in `chapters_left.md` itself (and says so), and the site turns away a file still named (unverified). `node check.mjs --subjects CBSE 6` and `--chapters CBSE 6 English` list what the site's list has.
