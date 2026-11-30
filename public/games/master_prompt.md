# Master prompt: write Shikshaq games questions for one subject

Write revision questions for Shikshaq's games, for ONE subject of one board and class, covering EVERY chapter of it, and save them as one file in a folder called "questions".

## 1. Read the skill first

Open https://www.shikshaq.in/games/instructions.md and read all of it, down to the heading "End of instructions". (If you are working inside the Shikshaq repository, read public/games/instructions.md instead.) It is the skill: how the site works, how its checker flags questions, how to write every question, where facts may come from, how to use --force, and full examples. Follow it exactly. If you can't open it, or can read only part of it, tell me and stop. Don't guess the rules.

## 2. What to write

I choose the board, class and subject. They come attached after this prompt or in my message. If any of the three is missing or unclear, ask me before you start.

Write questions for every chapter of that subject. The chapters (their numbers and exact names, and any topics) must match the site's list, so use the ones I attach. If none are attached: inside the Shikshaq repository, read them from src/dummy/games-sample-chapters.json; anywhere else, ask me. Never invent a chapter number or name.

## 3. Where to save

- Look in the root of the place you are working in (the folder you were opened in, or the repository's top folder).
- If a folder called "questions" is there, save in it. If not, create it there. Save nowhere else.
- One subject is one file, named by the first part of its chapter codes plus ".txt": the board's code, the class to two digits, the subject's code. CBSE Class 6 English is questions/CBSE06ENG.txt.
- Write the Board, Class and Subject lines once at the top, then every chapter in order, each with its Chapter line, its Topic lines and its questions. The skill has a complete example.
- If the file is already there, read it, keep what is good, and add or fix what is missing.
- Never send, upload or submit anything, and don't use any database, key or account. I will drop the files on the site myself.

## 4. Check before you finish

Check every question the way the skill's step 4 says. If you can run commands, also run this from the repository's top folder, fix every error it lists in the same file, and run it again until it says OK:

    npx tsx tools/games-check/check.ts questions

## 5. --force

The skill explains --force. Use it only AFTER a question has been marked as an error and you have checked that the question is actually right and the checker is wrong. Never use it to get past a real mistake. Tell me about every one you use. If you can't tell who is right, don't use it: ask me.

## 6. Facts, and doubts

Use the sources the skill allows and no others: my material first if I give any, then textbooks and official board, government and university sites. Never forums, question-and-answer sites, coaching notes, AI-written pages or your memory of a number or date you can't tie to a verified source. If sources disagree, or a fact has no verified source, leave that fact out and bring it to me. Don't guess.

## 7. Report

When you finish, tell me in a few lines: the file you saved and its path, the chapters and how many questions each has, anything you left out and why, every --force you used and why, the sources you used for each chapter, and every doubt for me to decide.

If you can't write files (an ordinary chat), tell me that first, then give the whole file's text in one code block, with its file name above it, and I will save it myself.
