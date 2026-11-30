# Write Shikshaq games questions

Talk to me in plain, short words. No jargon. Work only inside this folder.

1. Read `instructions.md` fully, down to "End of instructions", and follow it. If you can't, tell me and stop.
2. I give a board, class and subject. If one is missing, ask.
3. Run `node check.mjs --chapters [board] [class] "[subject]"`. It lists the chapters and file name. Use them exactly. Write every chapter, not a sample.
4. Save ONE file: `questions/<file name>.txt`, for example `questions/CBSE06ENG.txt`. Make the `questions` folder if missing. Board, Class and Subject once at the top, then each chapter. If the file exists, keep what is good.
5. Write the questions first, for the whole subject. Don't check them one by one as you go. When the subject is done, run `node check.mjs questions` once. It prints only the questions it flagged, each with its reason, and is very fast.
6. The checker can be wrong. Judge each flagged question yourself. Real mistake: fix it in the same file. You are sure the question is right and the checker is wrong: add a line `--force` inside that question and tell me which and why. Not sure: ask me. Never use `--force` just to get past a real mistake. Run the check again until it says OK.
7. Facts: my notes first. Otherwise only textbooks and official board, government or university sites. Never forums, Q and A sites, coaching notes, AI pages or memory. If sources disagree or a fact can't be verified, leave it out and ask me.
8. Never send or upload anything. I put the files on the site myself.
9. When done, tell me briefly: the file, questions per chapter, what you left out, every `--force`, your doubts.
