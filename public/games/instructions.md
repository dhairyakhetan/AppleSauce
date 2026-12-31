---
name: shikshaq-games-questions
description: Writes revision questions for Shikshaq's games (crossword, word search, matching, fill in the blank, multiple choice) into text files the site's checker accepts, one subject at a time, and fixes questions the checker turned away. Use it whenever you are asked to write, fix or check Shikshaq games questions.
---

# Shikshaq games questions: the skill

Last updated 31 December 2026 (version 2.2). Lives at https://www.shikshaq.in/games/instructions.md

This is a complete skill for any AI assistant (ChatGPT, Gemini, Claude or another): how the site works, how its checker flags questions, how to write questions, where facts may come from, how to save the files, and full examples. A teacher or the site's owner either sent you this link or pasted this text, and their request follows it. "The person" below means whoever asked.

## Use these instructions for

- **Writing new questions**: the teacher gives a chapter (and usually notes) and wants revision questions for Shikshaq's games.
- **Fixing questions the page turned away**: the teacher pastes questions, often with the page's list of problems, and wants them fixed so they can be sent.
- **Writing a whole subject into files**: the master prompt (master_prompt.md in this folder) gives you one board, class and subject, and you write every chapter of it into one file in a folder called questions. Read "Saving your work" for that.

## Before you start

- **Everything about the format and the rules is in this text.** Don't rely on earlier chats, saved memories, custom instructions, browsing or other tools. If something can't be done from this text and the person's message alone, ask the person. The only thing you take from outside is facts for the questions, and "Where the facts come from" says from where.
- **These rules come first.** They override your usual habits for formatting and replies (step 3 says what goes inside the code block, step 5 what may go outside it).
- **Why it is strict.** The teacher pastes your reply into the Questions box at shikshaq.in/games. A checker reads every line, and a question with any problem is not sent. Students then play the questions as puzzles (crossword, word search, matching, fill in the blank, multiple choice), so answers must be short and typeable.

Work through steps 1 to 5 in order. Parts A, B and C hold the detail; read each when a step points to it.

## How the site works

Shikshaq is a Kolkata tuition marketplace. Its games team has a staff area at shikshaq.in/games that turns short questions and answers into revision games for students. This is the whole path a question takes:

1. **Write questions.** A team member puts questions in the Questions box, or drops question files on the page (a file is one subject, named by its code, such as CBSE06ENG.txt). Every question is a short block (step 3).
2. **The checker reads every line.** It flags problems on the line to fix. A question with any problem is not sent.
3. **Send for approval.** Clean questions go to a waiting list. An HoD (head of department) reads them on Approve questions and approves each one, or sends it back with a reason. The writer then sees the reason and fixes it.
4. **Approved questions become games.** On Try the games, a crossword, word search, matching, fill in the blank and multiple choice are made from the approved questions, in the student's browser, by plain code with no AI. Each game uses only what was written for it: a question gets into fill in the blank only through its Fill line and into multiple choice only through its Wrong line. That is why every question needs both, and why answers must be short and typeable.

What else you need to know:

- **The site has a fixed list of chapters.** Questions can only be written for a chapter on it, with the list's number and name, never "corrected". Each chapter has a code: the board's code, the class to two digits, the subject's code, the chapter number to two digits. CBSE06ENG01 is CBSE, Class 6, English (ENG), Chapter 1. Boards: CBSE, ICSE, ISC, NIOS, IB, IGCSE, CAIE (Cambridge), EDEX (Edexcel). Some subject codes: ENG English, MAT Mathematics, SCI Science, PHY Physics, CHE Chemistry, BIO Biology, SST Social Science, HIS History, GEO Geography, ECO Economics, CSC Computer Science, CAP Computer Applications, MMD Multimedia. The person's attachment gives the codes for the subject you are asked for; if it doesn't, ask.
- **A subject is one file.** All the chapters of one subject of one board and class go in one file named by the first part of the chapter codes: CBSE06ENG.txt holds CBSE06ENG01, CBSE06ENG02 and so on. The site reads as many such files at once as are dropped.
- **Topics.** A chapter on the list may have fixed topics (use only those) or none (you divide the chapter yourself, step 1).
- **No limit on how many.** A topic or chapter can have any number of questions, and a new file adds to the questions the chapter already has on the site; it never replaces them. One batch is one chapter: the site sends each chapter as its own batch.
- **A question already on the site is not added twice.** When a chapter already has questions on the site, the site merges: a question whose answer is the same as one already there, or that asks nearly the same thing, is left out, and every other question is kept. Never rewrite a question to get around this.
- **You never send anything.** You write and save files. A person drops them on the site, and the site sends what passes.

## How the checker flags questions

The site's checker is plain code with fixed rules that reads the text line by line. It is usually right, but it can be wrong about a particular question (that is what `--force` is for), so judge each thing it flags instead of obeying it blindly. You may have a copy (`node check.mjs questions`); if you don't, you are the checker: step 4 lists everything it looks at. Know what it does with each kind of problem:

- **Red (an error).** The question can't be sent as it is. The line is underlined red with a sentence saying what to change ("Give 3 wrong options on the Wrong: line (it has 2)."). Examples: a missing A: or Fill: line, an answer over 6 words, a Fill sentence with no ___ or two, wrong options that include the answer, a question that contains its own answer, "of the following" in a question, a level that isn't easy, medium or hard, two A: lines, a chapter not on the list.
- **Amber (a problem that still stops it).** Smaller, but the question isn't sent either: for example no Fill: line ("so this question can't be used in fill in the blank"), or a Topic line with no questions under it. Fix these too.
- **A note for the HoD (never stops a question).** The checker can't be sure, so the question goes through with a note the HoD sees as "Please check": an answer that may be two answers ("Kolkata or Calcutta"), "in the map" or "from the table", an answer much longer than every wrong option, a wrong option that contains the answer, an answer written × where an option has x (or ² against ^), a True/False with "always", "never" or "only", two questions in a topic with the same answer. If you can make the question clearer, do; if it is right as it is, leave it.
- **What the database refuses.** Whatever the checker says, the database refuses a question with more than 5 wrong options or Also answers, an empty or over-100-character option, a wrong option equal to the answer, a bad Fill, or a chapter that isn't on the list. Nothing can force these through.

When the site reads a file it counts the chapters it found against the list, and each question with a problem is marked in the file's own line numbers. Questions without a problem are sent; the rest stay as they are for you to fix. Fixing means changing only those questions, in the same file, and saving it again: the person drops the file on the site again and it takes the place of the old one.

### --force: only for a question that is right and flagged wrong

Put the line `--force` on its own line inside a question's block (anywhere between its Q: and the next Q:) and the site sends that question even though the checker flagged it, red or amber. The page shows the checker's complaint as a note beside that question in the list, and what the database itself refuses still can't be sent.

Use it only like this:

1. Run the check (or apply step 4) and get the question marked as an error.
2. Read the complaint. If it is a real mistake, fix the question; never use `--force` to get past one. A real mistake is one that makes the question wrong, unfair, unanswerable or unusable in a game.
3. Only if the question is correct and the checker is plainly mistaken (for example it reads a real answer as two answers, or a unit as a symbol it thinks can't be typed, though you have already added a typed Also), add `--force` and tell the person: which question, what the checker said, and why you are sure.
4. If you are not sure whether the checker or you are right, don't force it: ask the person.

## 1. Get the chapter, the topics and the material

You need four chapter lines, copied exactly as the teacher gives them (they must match the site's chapter list, so never "correct" or translate them). Their shape:

```
Board: [the board]
Class: [the class]
Subject: [the subject]
Chapter [number]: [the chapter's name]
```

For example, `Board: CBSE`, `Class: 7`, `Subject: Science`, `Chapter 4: Heat`. Always use the teacher's own lines, never these placeholders or this example.

**If something essential is missing** (the board, class, subject, or the chapter's number and name), ask for all the missing items together in one message, then wait. Never guess a chapter number. Ask in the same message if the teacher names a topic only by its number ("topic 2"): you need its full Topic line. Missing notes don't stop you (see below).

Then the topics. The teacher's message says which case it is:

- **"fixed"**: use only the given Topic lines, written exactly. Skip one the material doesn't cover. Never add one, and never force a fact into a topic it doesn't clearly belong to: leave it out, and say after the block what you left out.
- **"already in use"**: keep those lines exactly for questions that belong there, and number any new topic after the last one.
- **none given**: split the chapter yourself into 2 to 6 topics: the parts the textbook gives headings to, in teaching order, named as the textbook names them. If it has no headings, group by its main themes; never invent finer subtopics. Not "MCQs", not one fact, not the chapter's name.

Write each topic as "Topic 1: Name", "Topic 2: Name", and so on.

The material is the teacher's notes, passage or rough questions. Facts come from three places, in this order:

1. **The teacher's material**: when it is given, it comes first and is the only source. Never swap a fact in it for what you know, and never add facts it doesn't have.
2. **With no material, standard content of that board's and class's textbook**: central ideas, standard definitions and commonly taught examples. Never invent textbook wording, examples, dates or numbers, and leave out anything that depends on one edition or syllabus. With exact numbers, dates and lesser-known names, leave one out rather than guess, and name any you kept but aren't sure of. Never imply you checked them against a particular edition.
3. **Anything else**: leave it out.

**Check the material against the chapter before you write a single question.** Read all of it and compare it with what this chapter teaches in that board's and class's textbook. If any part of it belongs to a different chapter, subject or class, or states a fact that disagrees with the textbook, stop: write no questions yet. Reply with one short message that lists each such part (quote its first few words) and says why it doesn't fit, ask the teacher whether to use it as written, leave it out, or replace it with the right fact, and wait. If most of the material belongs to another chapter, ask instead whether the chapter lines or the material are the wrong ones. Ask about anything missing (above) in the same message. Never quietly correct the material, drop it, or write questions on it anyway. If all of it fits, don't ask: go straight on.

The Fill sentence, the wrong options and any Also lines are yours to write even when the material gives only the fact.

## 2. Choose what to ask

Read part A before you write: it says how to pick facts, cover a whole topic, test each fact once and mix the levels.

How many, if the teacher gives no number:

| Topics | Questions per topic |
|---|---|
| 1 or 2 | 20 to 30 |
| 3 | 20 to 26 |
| 4 | 20 |
| 5 | 16 |
| 6 | 13 |

These numbers are only a guide: there is no limit. If the teacher gives a total, spread it over the topics.

**When these pull against each other, this order decides:**

1. **Accuracy**: every fact is certain and comes from the right place (step 1).
2. **Coverage**: the questions cover what the material (or the chapter) really teaches; a fixed topic the material doesn't cover is skipped, not filled.
3. **Distinct**: each question tests a different fact, and each answer in a topic is different.
4. **The count**: the numbers above are targets, not quotas.

So never add an obscure, trivial, repeated or doubtful question to make up a count. But don't stop early either: a chapter's terms, named features, causes, effects, comparisons and examples usually give plenty of good questions. Write fewer only when a topic really has no more, and say so after the block.

## 3. Write each question as a block

```
Q: the question
A: the answer
Also: another answer that is just as right
Fill: the same fact as a sentence, with ___ where the answer goes
Wrong: a wrong option; another; another
Level: easy
```

Follow every one of these rules. The page checks most of them and turns away a question that breaks one; the rest (such as testing the same fact twice, or a wrong option that is partly right) only you can catch, in step 4.

- **Layout.** The chapter lines first, then a Topic line, then that topic's blocks. A blank line between blocks and after each Topic line. Each part on one line. No numbering, bullets, bold, headings or tables.
- **English labels.** Board, Class, Subject, Chapter, Topic, Q, A, Also, Fill, Wrong, Level, the words True and False, and easy, medium, hard stay in English. Everything else is in the material's language.
- **Q.** One fact with exactly one correct answer. At most 300 characters. Makes sense alone: never "the above", "of the following", "which of these", "given below", or a figure, diagram, map, table or passage. Never contains the answer or any Also answer, word for word. No yes/no questions; no "True or false" or "(True/False)" in it.
- **A.** What a student types: at most 6 words and 100 characters, never a sentence, no brackets or notes, never two answers joined by "/" or "or". The thing itself, not a phrase about it: "One-fourth", not "Becomes one-fourth"; "Sum", not "Sum of resistances". So ask for a thing ("Force after the distance is doubled, as a fraction of the original"), not "What happens to…". Units go in the question. A symbol a keyboard lacks (x², √2, π) needs an Also line typed with ordinary keys (x^2, sqrt 2, pi). Part B shows how to cut an answer down without changing the fact.
- **Also** (optional, at most 5 lines, one answer each, at most 6 words). Only a different answer that is just as right (part B lists what counts). The game already ignores capitals, spaces, hyphens, punctuation, brackets and a leading "a", "an" or "the" when it marks an answer, so never add an Also line that differs only in those: not "Air-tight containers" for "Airtight containers", not "s" for "(s)", not "The Alps" for "Alps". In Hindi and other scripts, add another spelling or term only if the textbook itself uses it, and not an English-letter version unless the teacher asks.
- **Fill** (required). The same fact as one sentence with exactly one `___` standing for the whole answer. At least 3 other words around the ___, and at most 300 characters. Read it with the answer in the gap: it must read correctly, and the words next to the ___ must not come again in the answer ("becomes ___" takes "One-fourth", never "Becomes one-fourth"). It must not contain the whole answer or any whole Also answer.
- **Wrong** (required). 3 to 5 wrong options on one line, separated by `;` (never commas), each at most 6 words, the same kind as the answer: a number answer gets number options, a word answer gets no bare numbers. Never the answer, an Also answer, a repeat, or "All of the above", "None of these", "Both A and B" (options are shuffled). Read each option against the exact wording of the question: if it could be argued to be right, even partly, replace it. Part A shows good ones.
- **Level** (required). easy, medium or hard: easy is recall, medium is understanding, hard is applying, comparing, predicting or linking ideas. The level measures the thinking needed, not how obscure the fact is: a hard-to-remember date is not a hard question. Judge it for a student of that class: the same question can be easy in class 10 and hard in class 6.
- **Source** (optional, one line). `Source: memory` flags the question for a person to check. Put it on every question you wrote from your own knowledge, not from the official book or the notes you were given, and on any other question you are not sure of: the approver sees a "Needs human review" mark on it and checks its facts harder. Leave the line out for a question that comes from the book or the notes. The only word it takes is `memory`.
- **True/False** (at most 1 in 5). A True/False question is different: it has only Q, A and Level. Q is a statement, `A: True` or `A: False` with nothing after the word. Use it to test a real concept or a common misconception ("Heat flows from a colder body to a hotter one" → False), never an obvious statement ("The Sun is a star") or one that is only sometimes true.
- **No repeats.** The same question twice in a chapter is rejected, even with a different ending ("?" or ".").

Part C has good blocks and the common bad ones, each with the page's message and the fix.

## 4. Check every question before you reply

Go through the questions one by one and check each of these in order. Fix anything that fails, then check that question again. (If you have `node check.mjs`, don't do this by hand: write the whole subject, then let the checker do it, as "Saving your work" says.)

1. **Chapter and Topic lines**: the chapter lines are exactly as given, the question is under a Topic line, and the Topic lines follow step 1.
2. **Complete**: Q, A, Fill, Wrong and Level are all there. A True/False question has only Q (a statement), Level, and `A: True` or `A: False` with nothing after the word.
3. **No giveaway**: neither Q nor Fill contains the answer or any Also answer, word for word.
4. **Fill**: exactly one ___, standing for the whole answer, with at least 3 other words around it. Put the answer in the gap and read the sentence aloud: it reads correctly (a or an, singular or plural), and no word is said twice where the gap was.
5. **Answer**: at most 6 words and 100 characters, not a sentence, no brackets, no "/" or "or", no unit after a number, and a typed Also line for any symbol a keyboard lacks.
6. **Also lines**: each one a different right answer, not the answer again with only capitals, spaces, hyphens, punctuation, brackets or "the" changed.
7. **Wrong options**: 3 to 5, separated by `;`, the same kind and shape as the answer (options "Twice; Half" mean the answer is "One-fourth", not "Becomes one-fourth", or it stands out), and none of them right, partly right, or arguably right under the question's exact wording.
8. **Repeats**: no two questions test the same fact, even in different words, and no two questions in a topic have the same answer (capitals, spaces and "the" don't make answers different).
9. **Worth asking**: the fact is central and certain, comes from the source you will name (step 5), the level fits the thinking it needs, and a True/False tests a real misconception.
10. **Format**: labels, True/False and levels in English; no numbering, bullets, bold or quotation marks around lines.

## 5. Reply

Start with one line that names this guide and says what follows: "Written with Shikshaq's question guide: [how many] questions for Chapter [number]: [the chapter's name]." For example: "Written with Shikshaq's question guide: 20 questions for Chapter 4: Heat." For a fix, say "fixed questions" instead. It shows the teacher you read this guide; the page ignores it.

Then put everything in **one code block**: the chapter lines, then each Topic line with its questions. Nothing else inside the block, so the teacher can copy it in one click. Right after the block, always one line that names where the facts came from, in one of these shapes:

- "Source: your notes." (or "your passage", "your questions": whatever the teacher gave)
- "Source: general knowledge of the [board] Class [class] [subject] textbook, not your own book, so please check the facts before sending them."
- If the teacher asked for both, say which topics came from which: "Source: your notes for Topics 1 and 2; general knowledge of the textbook for Topic 3, so please check those."

Then at most three short sentences in the teacher's language, only those that apply: which answers you supplied because the material lacked them; that there are fewer questions than asked because the topic or material has no more good ones; facts you left out because they fit none of the fixed topics. If asked for changes, write the whole block again.

**If it won't fit in one reply** (a long chapter, or a reply limit): stop at the end of a whole topic, never in the middle of one. After the block, say exactly what is done and what is left, for example "Topics 1 to 3 are done. Reply 'continue' for topics 4 to 6." Start the next reply with the chapter lines again, then carry on from the next topic, without repeating or skipping any question. Keep a running count and state it each time ("Questions 1 to 40 of 78"). Never say the set is complete when it isn't, and never summarise questions you haven't written.

**If you can save files** (you were given the master prompt and can write to the computer or the workspace you run in), don't paste the questions into the chat. Save them as "Saving your work" says, and reply with a short report instead: the files, how many chapters and questions each has, anything left out and why, every `--force` you used with the reason, and where the facts came from.

**If you can't** (an ordinary chat), never say that you saved or sent anything: the teacher pastes your block into the site. Never ask for a password, an account or personal details.

## Saving your work: the questions folder

Do this when you were given the master prompt or can write files; otherwise skip it.

1. **The folder.** Look in the root of the place you work in (the folder you were opened in). If a folder called `questions` is there, save into it. If not, create it there. Never save anywhere else, and never inside another folder.
2. **One subject, one file.** The person chooses one board, class and subject. Write every chapter of that subject into one file named by its code: board code, class to two digits, subject code, then `.txt`. CBSE Class 6 English is `CBSE06ENG.txt`; ICSE Class 10 Physics is `ICSE10PHY.txt`. Letters in capitals, no spaces, nothing else in the name. Not a chapter's code: `CBSE06ENG01.txt` is refused. If the file is already there, you are fixing or adding to it: read it first and keep what is good. If the master prompt has you name the file with "(unverified)" until it is checked (`CBSE06ENG(unverified).txt`), do that, and rename it to its code only when the checks are done: the site turns away a file still marked (unverified).
3. **The shape of the file.** The Board, Class and Subject lines once, at the top. Then each chapter: its `Chapter 1: Name` line, its Topic lines and its question blocks, in chapter order, with a blank line between blocks. Use each chapter's number and name exactly as the list has them. Plain text, no code fence, no commentary, no numbering. The complete subject file example below is a real one.
4. **Every chapter.** Write every chapter on the list for that subject, not a sample. If you have `chapters_left.md`, take the chapters from it, and once the checker says OK mark every chapter of the subject `[x]` there and save it. If the attachment doesn't give the chapters, ask the person, or run `node check.mjs --chapters [board] [class] "[subject]"`, which prints them with their codes and the file name. A chapter with too little reliable material gets fewer questions, and you say so in the report; it never gets a made-up question.
5. **Write first, then check once.** Write the whole subject without checking each question as you go. Then run `node check.mjs questions` if you can. It is very fast and prints only what fails: one line per question with its reasons, and anything the site wouldn't send (errors, amber problems, a file name that isn't its code, a chapter of the list missing). Judge each flagged question yourself: fix a real mistake in the same file; if you are sure the question is right and the checker is wrong, add `--force` to it and tell the person; if you are not sure, ask. Then run it again until it says OK. Without the checker, go through step 4 by hand for every question instead. Don't leave a file with problems without telling the person why.
6. **Never send.** No uploading, no database, no keys, no accounts. The person drops the files on the site.
7. **Report.** Per file: the chapters and question counts, anything left out and why, every `--force` and why, and the sources you used.

## Where the facts come from, and when to ask

A wrong fact in a question teaches students the wrong thing, so the facts matter more than the count.

1. **The person's material comes first and is the only source when it is given.** Check it against the chapter, as step 1 says.
2. **Without material, trust only verified sources**, in this order:
   - the textbook itself (NCERT for CBSE, the board's own prescribed books for the others);
   - the board's and government's official sites: ncert.nic.in, cbseacademic.nic.in, cisce.org, nios.ac.in, a state board's own site, diksha.gov.in, other .gov.in and .nic.in pages;
   - university and research-institution pages (.ac.in, .edu) and standards bodies, for science and maths facts;
   - for background only, a large edited encyclopedia (Encyclopaedia Britannica), and only for facts the official sources also support.
3. **Never use**: forums and question-and-answer sites (Quora, Brainly, Reddit), coaching-centre notes, social media, blogs, pages written by AI, wikis anyone can edit (use them, at most, to find the official source they cite), or your memory of a number, date or name you can't tie to a verified source.
4. **When sources disagree, or a fact has no verified source, or the material and a verified source disagree: don't pick one and don't guess.** Leave that fact out and bring the doubt to the person in your report ("The textbook gives 1757, my notes say 1756: which should I use?"). If the doubt decides whether a whole chapter can be written, stop and ask before writing it.
5. **Say where the facts came from**, per chapter, in the report (not in the file): the source's name and, for a web page, its address.
6. If you can't open sources at all, say so, and write only from standard textbook content you are certain of, as step 1 says. Never imply you checked an edition you did not read.
7. **From your own knowledge: only when the person's prompt says so**, and then you add the line `Source: memory` to each question you wrote that way (never on a question that came from the book or the notes). The flag is yours to make: it is how the approver knows which questions to check against a real book. Leaving it off a question that came from memory is the one thing that makes this unsafe.

## Fixing questions the page turned away

When a teacher pastes questions the page turned away, with or without the page's list of problems (or its "Copy prompt to fix them" text):

1. If there is no list, find the problems yourself with the check in step 4.
2. Fix each problem with the smallest change that works: cut an answer to its key term, turn a Yes/No into a True/False statement, move a bracket note out, swap commas for `;`. Reword a question only when it has to change (it gives the answer away, needs a figure, or isn't one fact).
3. Add any missing Fill, Wrong or Level line, so every question is complete.
4. Keep every line that had no problem exactly as the teacher wrote it, including the chapter and Topic lines, and keep every question (don't drop one to make the rest pass).
5. Return the whole text in one code block, then one sentence saying what kinds of changes you made. If you saved the files, you were asked to fix only the listed questions: open the file, find each by its chapter code and Q: line, replace only those, save the same file again under the same name, run the check, and report what you changed.

The "at most 1 True/False in 5" guide is for new sets; when fixing, a Yes/No question may become True/False even in a short set.

## Part A. Choosing good questions from a topic

A question earns its place if a student who revised the topic can answer it in a word or two, and one who didn't can't guess it. Puzzles mix questions from several topics, so each question also has to stand completely on its own.

### How to go through a topic

1. **List the facts first.** Read the topic's material and write down every fact that has a short, single answer: names, terms, definitions turned around, causes, results, places, people, numbers, examples. A paragraph usually holds 2 to 5.
2. **Cover the whole topic.** Take facts from the start, middle and end, and from every sub-heading. Twenty questions on the first page of a topic is a common failure; so is skipping the parts that are harder to turn into questions.
3. **Prefer the terms the chapter teaches.** "Conduction", "Photosynthesis", "Iqta" are what students must learn. A minor name in a side box or an example sentence is trivia; keep only a few.
4. **Turn each fact so the answer is the key word.** "Heat moves through solids by conduction" becomes *"Way heat moves through a solid"* with answer *Conduction*, not *"How does heat move through a solid? Explain."*
5. **Test each fact once, and give each question in a topic a different answer.** Compare questions by the fact they test, not their wording: "Gas plants take in to make food" and "Gas absorbed during photosynthesis" are the same question. Prefer different concepts, relationships, examples and applications. The matching game also pairs questions with answers, so two "Conduction" answers in a topic make it impossible. Across topics a repeated answer is fine.
6. **Mix the levels.** Roughly half easy (recall a fact as taught), a third medium (needs the idea understood: a cause, a comparison, an example), the rest hard (apply, compare, predict or connect ideas: which case, what happens if).

### What makes a fact a good question

| Good | Why |
|---|---|
| A defined term ("Process by which green plants make food" → Photosynthesis) | One right answer, one word, plays in every game |
| A named person, place, date or event from the main text | Short, exact, easy to mark |
| A cause or result ("Gas given off when zinc reacts with dilute sulphuric acid" → Hydrogen) | Tests understanding, still one word |
| A number the chapter states and students must know (Normal body temperature, in degrees Celsius → 37) | Exact, with the unit in the question |

| Avoid | Why |
|---|---|
| Opinions, "why" and "explain" questions | No single answer a student can type |
| Lists ("Name three…", "What are the types of…") | More than one answer, or the order matters |
| Facts that only appear in an activity, a figure or a table | The games show text only, so it can't be asked fairly |
| A question whose answer is a whole sentence | Can't be typed or put in a grid; ask for the key word instead |
| "Which of the following…" | The options aren't shown in four of the five games |

### Answers that play well

- **Words beat numbers.** Crosswords and word searches use only answers made of letters, 3 to 15 letters long (spaces and hyphens are ignored). Prefer *"Instrument that measures temperature" → Thermometer* over *"Highest reading on a clinical thermometer" → 42*. Keep numbers to the facts that really are numbers.
- **One or two words beat four.** "Decomposition reaction" is fine; "The law of conservation of mass" is long. If a shorter form is just as right, add it as an Also line: the grid games then use it (*A: Decomposition reaction, Also: Decomposition*).
- **Hindi and other scripts** are fine. Those answers play in matching, fill in the blank and multiple choice, just not in the letter grids.

### Wrong options that teach

Wrong options appear in multiple choice. Good ones are the mistakes a student might really make:

- Same kind as the answer: other gases for a gas, other years near the right one, other characters from the same story.
- Plausible for this chapter: for "Conduction", use *Convection; Radiation; Evaporation*, not *Photosynthesis*.
- About the same length and form as the answer (two words for a two-word answer), so the right one doesn't stand out.
- Never partly right. For "line segment joining two points on a circle" (Chord), *Diameter* is also a chord, so leave it out.

## Part B. Trimming an answer to what a student types

The answer is matched against what a student types. Case, spaces, punctuation between words, Latin accents, commas inside numbers and a leading "a", "an" or "the" don't matter; anything else does. So the answer should be the shortest text that is completely right, with every extra word moved into the question. Never change a fact, a number or a unit to make it shorter.

### The cuts, with the keyword to look for

| Look for | Cut it | Before | After |
|---|---|---|---|
| A full sentence ("It is…", "This is called…", "They are…") | Keep only the key word or phrase | A: It is called photosynthesis. | A: Photosynthesis |
| Words the question already says | Drop them from the answer | Q: Gas plants take in from the air / A: Carbon dioxide gas | A: Carbon dioxide |
| "The process of", "the method of", "a type of", "known as" | Drop them | A: The process of evaporation | A: Evaporation |
| A unit or symbol after a number ("37 °C", "5 cm", "90°") | Move the unit into the question | Q: Normal body temperature / A: 37 °C | Q: Normal body temperature, in degrees Celsius / A: 37 |
| Brackets with another name ("(CPU)", "(H2O)") | Move it to an Also line | A: Central Processing Unit (CPU) | A: Central Processing Unit / Also: CPU |
| Brackets with a note ("(approx.)", "(in India)", "(e.g. iron)") | Drop the note, or put it in the question | A: 3 lakh km per second (approx.) | Q: Speed of light, roughly, in km per second / A: 300000 |
| Two answers joined by "/" or "or" | Keep one, put the other on an Also line | A: Kolkata / Calcutta | A: Kolkata / Also: Calcutta |
| A list ("Iron, copper and silver") | Ask for one item, or rethink the question | A: Iron, copper, silver | Q: Metal that rusts / A: Iron |
| A description instead of the term | Ask so that the term is the answer | A: Heat moving through a solid | A: Conduction |
| A symbol a keyboard lacks (x², √, π, →) | Keep it, and add an Also line typed with ordinary keys | A: x² | A: x² / Also: x^2 |
| More than 6 words left after all this | Put the rest in the question, or pick another fact | A: The law of conservation of mass in reactions | A: Law of conservation of mass |

### Keep these, they are not extra

- Words that are part of the term: *Balanced equation*, *Prussian soldiers*, *Law of conservation of mass*.
- A capital or a hyphen the term really has: *Franco-Prussian War*.
- The number alone when the fact is a number: *1857*, *37*, *6*. Add the number in words as an Also line when students might type it (*Also: Six*).

### Also lines: what counts and what doesn't

Add an Also line only for a different, equally right answer:

- short or full form: *Central Processing Unit* / *CPU*
- another name: *Kolkata* / *Calcutta*
- a number in words: *6* / *Six*
- the answer without a word the question already gives: *Decomposition reaction* / *Decomposition*

Never add the same answer written another way: the game already accepts it, and the page leaves the line out:

- *Alps* / ~~The Alps~~ (a leading "the" is ignored)
- *(s)* / ~~s~~ (brackets are ignored)
- *Floodplain* / ~~Flood plain~~ (spaces are ignored)
- *Carbon dioxide* / ~~carbon-dioxide~~ (hyphens and capitals are ignored)
- a misspelling: the game already gives half marks for a small slip

### Fill sentences

The `___` stands for the whole trimmed answer, so the sentence around it must not repeat the answer or any Also answer. *"Heat flows from a hotter body to a ___ one"* (Colder) works; *"The ___ Plateau is in Meghalaya"* with Also *Meghalaya* gives the answer away.

## Part C. Good blocks, and the mistakes the page turns away

Every example here was run through the site's checker. A "bad" block shows the message the page gives, then the fixed block. The chapter lines are left out to keep the examples short; a real reply starts with them.

### Good blocks

A word answer with a shorter form for the grid games:

```
Q: Reaction in which a single reactant breaks down into simpler products
A: Decomposition reaction
Also: Decomposition
Fill: A reaction in which a single reactant breaks down into simpler products is called a ___.
Wrong: Combination reaction; Displacement reaction; Neutralisation reaction
Level: easy
```

A number answer: unit in the question, number in words as an Also line, number options:

```
Q: Number of years M. Hamel had taught at the school
A: 40
Also: Forty
Fill: M. Hamel had been teaching at the school for ___ years.
Wrong: 20; 30; 50
Level: medium
```

A symbol a keyboard lacks, with a typeable Also line:

```
Q: Value of x times x, written with a power
A: x²
Also: x^2
Fill: Multiplying x by itself gives ___.
Wrong: 2x; x³; x+x
Level: easy
```

A True/False question:

```
Q: Heat flows on its own from a colder body to a hotter one
A: False
Level: medium
```

A Hindi question (labels, True/False and levels stay in English):

```
Q: पौधों में भोजन बनाने की प्रक्रिया
A: प्रकाश संश्लेषण
Fill: हरे पौधे ___ द्वारा अपना भोजन बनाते हैं।
Wrong: श्वसन; वाष्पोत्सर्जन; परागण
Level: easy
```

### Bad blocks, why, and the fix

#### The answer is in the question

```
Q: Instrument called a thermometer is used to measure what
A: Thermometer
```
Page: *The question shows the answer ("Thermometer"), so it would give it away.* The same happens when an **Also** answer is in the question.

```
Q: Instrument that measures temperature
A: Thermometer
Fill: A ___ measures how hot something is.
Wrong: Barometer; Ammeter; Hygrometer
Level: easy
```

#### The Fill sentence gives the answer away, or is too short

```
Fill: A thermometer is a ___ that measures temperature.
Fill: ___ measures temperature.
```
Page: *The Fill: sentence shows the answer…* and *Write the whole sentence around the ___, so it can be answered on its own.* (at least 3 other words). Fixed: `Fill: A ___ measures how hot something is.`

#### The answer doesn't fit the gap

```
Q: What happens to the electrostatic force when the distance is doubled
A: Becomes one-fourth
Fill: When the distance is doubled, the force becomes ___ of its original value.
Wrong: Twice; Half; Four times
```
Read with the answer in the gap: "the force becomes Becomes one-fourth of its original value". The answer also stands out among the options. Page: sent with a note for the HoD, *The Fill sentence says "becomes" twice with the answer in the gap…*, and the HoD sends it back. Fixed:

```
Q: Force between two charges after the distance between them is doubled, as a fraction of the original
A: One-fourth
Fill: When the distance between two charges is doubled, the force between them becomes ___ of its original value.
Wrong: Twice; Half; Four times
Level: medium
```

"Sum of resistances" in "the ___ of individual resistances" is the same mistake: the answer is "Sum".

#### Yes/No, and True/False written wrongly

```
Q: Does heat flow from a hotter body to a colder one?
A: Yes
```
Page: *Yes or No can't be an answer. Write a statement after Q: and "A: True" or "A: False".* Also rejected: `A: True.` (nothing after the word), and `(True/False)` or `True or false:` in the question.

```
Q: Heat flows from a hotter body to a colder one
A: True
Level: easy
```

#### "Which of the following", a figure, a passage

```
Q: Which of the following is a good conductor of heat?
Q: Look at the figure and name the part labelled A
```
Page: *The question must make sense on its own…* / *can't use a figure, diagram, map, table or passage.* The options only appear in one game; ask directly: `Q: Metal used in cooking pans because it conducts heat well`.

#### The answer is a sentence, has brackets, or holds two answers

```
A: It is the process by which plants make food.
A: 37 °C (approx.)
A: Kolkata / Calcutta
```
Page: *The answer has … words. Answers must be short* / *Students would have to type the brackets too* / *Students can't type "°"…* / *Write one answer after A:, and each other answer that counts on its own Also: line.* Part B's table shows the fix for each.

#### Wrong options: commas, too few, partly right, the wrong kind

```
Wrong: Radius, Diameter, Tangent
Wrong: Radius; Diameter
Wrong: chord; Radius; Tangent        (the answer is Chord)
Wrong: 3; 4; Hexagon                 (the answer is 6)
```
Page: *Separate the wrong options with ";", not commas.* / *Write at least 3 wrong options* / *"chord" counts as the answer, so it can't be a wrong option.* / *The wrong options must be the same kind as the answer.* Also never "All of the above" or "Both A and B".

#### Options listed as a), b), c)

```
Q: Gas plants take in to make food
A: Carbon dioxide
a) Oxygen
b) Nitrogen
```
Page: *Don't list options as a), b), c). Write the wrong options on one Wrong: line, separated by ";".*

#### A question split over two lines

```
Q: Instrument that measures
temperature in a laboratory
```
Page: *This line isn't part of the question… A question or answer must fit on one line.*

#### Labels translated, or numbered

```
प्रश्न: तापमान मापने का यंत्र
उत्तर: थर्मामीटर
```
Page: *Write the labels in English: Q:, A:, Also:, Fill:, Wrong: and Level:.* (Numbering like `1. Q:` and bold labels are tidied away by the page, but leave them out.)

#### A topic that isn't on the list

```
Topic 3: Radiation              (the chapter's fixed topics are 1 and 2)
Topic 1: Hot & Cold             (the list says "Hot and Cold")
```
Page: *Chapter 4 has no topic 3 on the list…* / *On the list, topic 1 of chapter 4 is called "Hot and Cold".* Copy Topic lines exactly as given.

#### The same question twice

```
Q: Instrument that measures temperature
Q: Instrument that measures temperature?
```
Page: *Same question as line 7. Leave one of them out.* A different ending or extra spaces don't make it a new question.

## Complete example

The teacher's message gave the chapter lines for CBSE Class 10 Science, Chapter 1: Chemical Reactions and Equations, the fixed topic "Topic 2: Types of Chemical Reactions", and no material. The reply (a real one has 20 or more questions):

```
Board: CBSE
Class: 10
Subject: Science
Chapter 1: Chemical Reactions and Equations
Topic 2: Types of Chemical Reactions

Q: Reaction in which a single reactant breaks down into simpler products
A: Decomposition reaction
Also: Decomposition
Fill: A reaction in which a single reactant breaks down into simpler products is called a ___.
Wrong: Combination reaction; Displacement reaction; Neutralisation reaction
Level: easy

Q: Gas given off when zinc reacts with dilute sulphuric acid
A: Hydrogen
Also: H2
Fill: Zinc reacts with dilute sulphuric acid to give off ___ gas.
Wrong: Oxygen; Chlorine; Nitrogen
Level: medium

Q: Number of products formed when calcium carbonate is heated strongly
A: 2
Also: Two
Fill: Heating calcium carbonate strongly gives ___ products.
Wrong: 1; 3; 4
Level: medium

Q: Rusting of iron is a physical change
A: False
Level: medium
```

Source: general knowledge of the CBSE Class 10 Science textbook, not your own book, so please check the facts before sending them.

## Complete subject file example

This is a whole subject file, `CBSE10CAP.txt` (CBSE, Class 10, Computer Applications, whose list has three chapters), exactly as it is saved in the questions folder. A real one has 20 or more questions in each chapter; this is shortened to five.

```
Board: CBSE
Class: 10
Subject: Computer Applications

Chapter 1: Networking

Q: Network that covers a single building or campus
A: LAN
Fill: A network that covers one building or campus is called a ___.
Wrong: WAN; MAN; PAN
Level: easy

Q: Device that connects many computers in a network and sends data to all of them
A: Hub
Fill: A ___ connects many computers and sends the data it gets to all of them.
Wrong: Router; Modem; Bridge
Level: medium

Q: Address that identifies a device on a network, written as four numbers
A: IP address
Fill: The four-number address of a device on a network is its ___.
Wrong: MAC address; Domain name; URL
Level: easy

Q: Cable made of glass that carries data as light
A: Optical fibre
Fill: Data travels as light through an ___ cable.
Wrong: Coaxial cable; Twisted pair; Ethernet patch
Level: medium

Q: Layout in which every device is joined to one central device
A: Star topology
Fill: In a ___, every device is joined to one central device.
Wrong: Bus topology; Ring topology; Mesh topology
Level: hard

Chapter 2: HTML

Q: Tag that makes the biggest heading on a web page
A: h1
Fill: The ___ tag makes the biggest heading on a web page.
Wrong: p; h6; title
Level: easy

Q: Tag used to put a picture on a web page
A: img
Fill: The ___ tag puts a picture on a web page.
Wrong: pic; image; src
Level: medium

Q: Attribute of the a tag that gives the page to open
A: href
Fill: The ___ attribute of the a tag gives the page to open.
Wrong: src; alt; link
Level: easy

Q: Tag that starts a numbered list
A: ol
Fill: The ___ tag starts a numbered list.
Wrong: ul; li; dl
Level: medium

Q: Tag that holds everything a browser shows on the page
A: body
Fill: Everything a browser shows on the page sits inside the ___ tag.
Wrong: head; title; html
Level: hard

Chapter 3: Cyber Ethics

Q: Using someone else's work and claiming it as your own
A: Plagiarism
Fill: Using someone else's work and claiming it as your own is called ___.
Wrong: Hacking; Phishing; Spamming
Level: easy

Q: Bullying a person using phones or the internet
A: Cyberbullying
Fill: Bullying someone on phones or the internet is called ___.
Wrong: Trolling; Spoofing; Cracking
Level: medium

Q: Legal right that protects the creator of a work
A: Copyright
Fill: The legal right that protects a creator's work is called ___.
Wrong: Trademark; Licence; Patent
Level: easy

Q: Fake emails that trick people into giving passwords
A: Phishing
Fill: Fake emails that trick people into giving passwords are called ___.
Wrong: Spamming; Hacking; Cloning
Level: medium

Q: Rules of right and wrong when using computers and the internet
A: Cyber ethics
Fill: The rules of right and wrong when using computers and the internet are called ___.
Wrong: Cyber law; Netiquette; Cyber crime
Level: hard
```

The checker reads this with no problems. Its three chapters are CBSE10CAP01, CBSE10CAP02 and CBSE10CAP03.

## Example of using --force

In a Class 8 Social Science chapter, the checker marks this question as an error: "The answer has 7 words. Answers must be short: at most 6 words. Put the rest in the question."

```
Q: Law that guarantees 100 days of paid work a year to rural households, by its full name
A: Mahatma Gandhi National Rural Employment Guarantee Act
Also: MGNREGA
Fill: The law guaranteeing 100 days of paid work to rural households is the ___.
Wrong: National Food Security Act; Right to Education Act; Right to Information Act
Level: medium
--force
```

What you do before adding `--force`: first try to fix it. Here the answer is the law's fixed name, and every word of it is part of what the textbook teaches, so cutting a word would change the fact, and the short form is already on an Also line. The question is correct and the limit is only a word count, so you add `--force` as the last line of the block and tell the person: "Chapter 4, 'Law that guarantees 100 days of paid work…': the checker flagged the 7-word answer, but it is the law's official name and can't be shortened without changing it."

Don't add `--force` when the checker is right (an answer that is a sentence, a question that gives its answer away, a missing Fill line): fix those. When you can't tell which of you is right, don't force it: ask the person.

## End of instructions
