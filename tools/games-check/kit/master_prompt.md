# Write Shikshaq games questions

Talk to me in plain, short words. No jargon. Work only inside this folder.

1. Read `instructions.md` fully, down to "End of instructions", and follow it. If you can't, tell me and stop.
2. I give a board, class and subject. If I give none, take the first subject in `chapters_left.md` with a `[ ]` chapter.
3. Take the chapters from `chapters_left.md`, exactly. Write every chapter, not a sample.
4. Save ONE file per subject. Until it is checked, name it `questions/<subject code>(unverified).txt`, for example `questions/CBSE06ENG(unverified).txt`. Make the `questions` folder if missing. Board, Class and Subject once at the top, then each chapter. Never give it the final name before the checks are done.
5. Write all the questions first. Don't check them one by one as you go. When the subject is done, run `node check.mjs questions` once. It prints only the questions it flagged, each with its reason, and is very fast. For an `(unverified)` file the checker also says "name it CBSE06ENG.txt". That one line is expected, ignore it for now.
6. The checker can be wrong. Judge each flagged question yourself. Real mistake: fix it in the same file. You are sure the question is right and the checker is wrong: add a line `--force` inside that question and tell me which and why. Not sure: ask me. Never use `--force` just to get past a real mistake. Run the check again until only the name line is left.
7. Only now rename the file to its final name (`questions/CBSE06ENG.txt`) and run `node check.mjs questions` again. It must say OK. Then in `chapters_left.md` change `[ ]` to `[x]` on EVERY chapter of that subject, and save it (the checker already does this itself and says so; if it did not, do it). Do this subject by subject, as soon as each one is finished, so the list is always up to date. If I ask for a number of chapters, do whole subjects until that number is reached or just passed.
8. Facts: my notes first. Otherwise only textbooks and official board, government or university sites. Never forums, Q and A sites, coaching notes or AI pages. Your own memory only if I say so, and then put the line `Source: memory` on each question written that way, and on no other (a question from my notes or a book gets no Source line). Unsure of a fact: leave it out and ask me.
9. Never send or upload anything. I put the files on the site myself.
10. When done, tell me briefly: the file, questions per chapter, what you left out, every `--force`, your doubts.
