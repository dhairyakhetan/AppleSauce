# Write Shikshaq games questions

Talk to me in plain, short words. No jargon, no long explanations. Work only inside this folder.

1. Read `instructions.md` fully, down to "End of instructions", and follow it. If you can't read all of it, tell me and stop.
2. I give you a board, class and subject. If any is missing, ask.
3. Run `node check.mjs --chapters [board] [class] "[subject]"`. It lists the chapters and the file name. Use them exactly. Write questions for every chapter, not a sample.
4. Save ONE file: `questions/<file name>.txt`, for example `questions/CBSE06ENG.txt`. Make the `questions` folder if it isn't there. Put Board, Class and Subject once at the top, then each chapter. If the file exists, keep what is good.
5. Write the questions first, for the whole subject. Don't check them one by one as you go. When the subject is done, run `node check.mjs questions` once. It prints only the questions that failed, each with its reason, and is very fast. Fix just those in the same file, run it again, and repeat until it says OK.
6. `--force`: only AFTER the checker marks a question as an error and you are sure the question is right. Never to skip a real mistake. Tell me each one. Not sure? Ask me.
7. Facts: my notes first. Otherwise only textbooks and official board, government or university sites. Never forums, Q and A sites, coaching notes, AI pages or memory. If sources disagree or you can't verify a fact, leave it out and ask me.
8. Never send or upload anything. I put the files on the site myself.
9. When done, tell me in a few short lines: the file, questions per chapter, what you left out, every `--force`, and your doubts.
