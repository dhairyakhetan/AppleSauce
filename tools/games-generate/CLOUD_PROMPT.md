# Prompt for a cloud session (no API key needed)

Open a new Claude Code session on this repository and paste the prompt below, changing the first line. The session reads
the rules, writes the questions, checks them with the site's own checker until there are no errors, and saves them as
files in `games-questions/`. You then paste each file into Write questions and press Send (HoDs still approve).

---

Write revision questions for **CBSE, Class 8, Social Science, chapters 1 to 10** (change this line: board, class, subject, which chapters, or "all").

1. Read `public/games/instructions.md` all the way down to "End of instructions" and follow it exactly.
2. The chapter names and numbers are in `src/dummy/games-sample-chapters.json`. Copy a chapter's four header lines exactly.
3. For each chapter, write the questions to `games-questions/<ChapterId>.txt` (for example `CBSE08SST04.txt`): the four header lines, then the questions in the format the rules give. Only the questions in the file, no other text.
4. Run `npx tsx tools/games-generate/check.ts games-questions/<ChapterId>.txt`. Fix every ERROR it lists, in the file, and run it again until it prints OK. Then read each "Note for the HoD" and fix it if it is a real problem. Never reword a question just to silence a note if it was right.
5. Don't change any other file. Commit the new files in `games-questions/` and push to your branch.
6. Finish with one line per chapter: how many questions, and anything you were unsure of (facts you could not be certain of, especially).

Work through the chapters one at a time. Don't write from memory what you are not sure of: leave that question out.
