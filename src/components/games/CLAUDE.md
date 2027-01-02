# The /games site: working notes

> **ONLY FOLLOW THIS FILE FOR CHANGES IN THE /GAMES SITE, AND NOTHING ELSE.** It covers the games team's pages and
> everything behind them: `src/components/games/`, `src/lib/games/`, `src/pages/Games.tsx`, `src/hooks/useGamesRoleBadge.ts`,
> `src/dummy/games-*` and `GamesDummy.tsx`, and `supabase/games/`. Everything else about Shikshaq (the checks, the
> design rules, the security model) is in the root `CLAUDE.md`, which applies here too.

## The live database

The `games` schema goes into Shikshaq's live database, which cannot be restored: there is no backup history to go back
to, so anything changed there stays changed.

- Everything that already exists is read-only: no insert, update or delete on its tables, and no drop, alter, rename or
  truncate. No `create or replace` of a function that already exists, and no new trigger, policy, grant, index or
  foreign key on an existing table (a foreign key adds hidden triggers to the table it points at).
- Everything new goes in the `games` schema, made with plain `create` the first time (not `or replace`, not
  `if not exists`), so a name that is already taken stops the whole script instead of changing what is there. Removing
  all of it is then one `drop schema games cascade`.
- Never run SQL that writes on the live database yourself. Give it to the user, rehearsed first inside a transaction
  that raises at the end, with a backup taken before it is run.

## SQL the live database still needs: ONE file, `supabase/games/games_pending.sql` (owner, 11 December 2026)

**`supabase/games/LIVE.md` says what the live database holds, when SQL was last run and when the last merge into
`kushalsethia/Shikshaq` was: read it first and keep it up to date.** `live.sql` is the database as last run (25 December 2026).
**Waiting to be run:** every rejected question for admins (`games.all_rejected`), the waiting questions for merging dropped files
(`games.waiting_questions`), `set_target` allowing a start up to 2 days ago, the leaderboard (`games.leaderboard`), the daily
limit, members' own settings and the decided counts since the target's last reset. It is ONE short file with no comments (owner,
19 December 2026): one line at the top says what is in it, then `begin;` ... `commit;` and one "games_pending: ok" row. **Every
new database change goes into `games_pending.sql`** (added to its one-line summary at the top), never into a separate paste
file, and the file is sent to the owner after every change to it. **Safety (28 December 2026):** it stops at once if this is not
the games database it expects, gives up after 5 seconds rather than wait on a lock, and checks who can call and read what
INSIDE the transaction, so a failed check keeps nothing. `database.test.ts` installs `live.sql`, runs the file twice and
requires every games function (comments aside), column, constraint and grant to equal a fresh `install.sql`, the rows to be
untouched and nothing outside `games` to change. Older SQL files were deleted on 28 December 2026 (owner); git history has them.
**Counting once (2 January 2027):** `catalog()` and `admin_list()` count every question in one read (they counted again for each
chapter and topic: 4 seconds), and `target()` and `leaderboard()` use `games.target_counts(t)`, everyone's batches and questions
at once by the rules of `target_done` (up to 15 seconds before). Two small indexes hold just what they count (`questions_topics`,
`questions_decided`). Change a counting rule in BOTH `target_done` and `target_counts`; a test compares them. This one change was
also given to the owner as a file of its own, because the rest of `games_pending.sql` was not chosen; running both, in either
order, is safe.

## The games team (`/games`)

A staff team like the papers and teachers teams, for the revision games: people
on it write short questions and answers, HoDs approve them, and the games
(crossword, word search, matching, fill in the blank, multiple choice) are made from the approved
ones on the device, with no AI. Brought in from the games site (`main` of
`dhairyakhetan/AppleSauce`, shikshaq-games.vercel.app).

- **One route, five parts:** Approve questions is the main one (30 November 2026): `/games` opens it for everyone on the team, first in the tabs
  (`/games/approve` still works); **since 1 December 2026 every member can approve too**
  (the Approve tab and Get questions are theirs as well; `games.can_approve()` is the one rule, and the database says
  "Only people on the games team can approve questions" to anyone else). A member never approves or sends back their own questions
  (`hod_set_status` refuses; Get questions never gives it to them, so they never see it on Approve).
  HoDs and admins can still approve their own. Write questions is
  `/games/write` (everyone on the team); `/games/play` Try the games
  (everyone on the team), `/games/team` Team (admins), `/games/chapters`
  Chapters (admins). `pages/Games.tsx` picks
  the part; `RouteTransition` in `App.tsx` keeps `/games/*` mounted, so the text
  being written survives moving between parts. Footerless, like `/hod`, every part including Write questions (`FOOTERLESS_ROUTES` in `lib/chromeless-routes.ts`; Write was added 26 December 2026), and
  without the "Ask AI" button (`Chatbot.tsx` treats `/games` as a work tool).
- **Who gets in:** only emails on the games team's own list, in its own
  `games` schema. Being a Shikshaq admin, HOD or checker doesn't put anyone on
  it, and nothing reads Shikshaq's own tables. The account menu's "Games team"
  links come from `useGamesRoleBadge` (`games.my_role()`); any failure means no
  link, which is also what happens until the schema is installed.
- **The database:** `supabase/games/install.sql` makes the whole `games`
  schema in one transaction (a dry run by default; it stops if anything outside
  `games` would change), and puts in the starting list of chapters (rows
  near its end, through `games.list_add_chapters`, the checks the site's add
  uses: 564, the site's Mathematics chapters and others drafted from the
  syllabus for classes 9 to 12, still to be checked). From then on the list is
  kept on the site, on Chapters (`/games/chapters`, admins:
  `components/games/Chapters.tsx`): one board, class and subject at a time,
  edits kept and marked on the page (`lib/games/list-draft.ts`) until "Save
  changes" sends them all at once to `games.admin_save_chapters`, which checks
  them again and refuses a save from a list that changed since it was loaded.
  Picking another board, class or subject with changes not saved asks first (19 December 2026): a popup, "Drop your
  changes?", with Keep editing and Drop and switch (`chapters.e2e.ts`).
  Bulk add, at the bottom (`components/games/BulkAdd.tsx`, `readBulk`), takes
  Board, Class and Subject lines with chapters under them, for any number of
  subjects, and saves them all in one call (a list of saves, all or none).
  Its red button switches it to Bulk remove (`readBulkRemove`): the same lines, then the chapters to delete by number,
  name or both, or a subject with no chapters under it to delete all of them; chapters with questions are kept (the
  database's rule), anything not on the list is a problem on its line, and the red bar asks twice. In both modes a
  Board line starts afresh and a Class line forgets the subject once the block above has had chapters, so nothing goes
  to a subject left over from it (Bulk add takes the three lines in any order before a block's first chapter; Bulk
  remove wants Subject after Board and Class). A kept chapter named twice is listed once. In Bulk remove, a block with
  no chapter lines removes every chapter of its subject, even if another block names some; a failed delete asks twice again. Bulk remove has its own
  text (a list written to add is never read as one to delete), and any change to the text or the list disarms its
  second press. The Chapter dropdown's counts load again after each send and each time Write is opened again.
  Until it is installed on the live database, every call in
  `lib/games/api.ts` (`realGamesApi`) fails and the pages say so. The site calls functions only; no role can read the tables.
  `lib/games/database.test.ts` runs the script on PGlite.
- **Sign-in rule:** an email counts only if the session signed in with Google
  (or another provider in `games.settings`) or an email link, read from the
  token's `amr`. A password sign-in gets `'reauth'` from `games.my_role()` and
  a "sign in with Google" page: with "Confirm email" off, a password account
  can be made with someone else's email and later merges with their Google
  account (measured on a local GoTrue).
- **The fixed list:** questions can only be sent for a chapter on
  `games.chapters`, under the list's name. Topics: where the list gives a
  chapter topics (`games.topics.from_list`), only those; where it gives none
  the chapter is open, and the first question sent under a new topic adds it
  (one number and one name per topic). `lib/games/catalog.ts` checks the
  Questions box against it as people write (the database refuses the rest
  anyway); Board, Class, Subject and Chapter are dropdowns of what is on
  the list (typing boxes only if the list can't load; classes highest first, here and on every games page), each waiting for the one before (greyed out, "Select Board first" on hover),
  the Chapter dropdown showing "N questions" for each chapter: approved and waiting together, rejected left out, with no
  breakdown (owner, 19 December 2026). The number is `catalog()`'s chapter `questions` (part 2 of `games_pending.sql`); until
  that is run it is the approved count from `bank()`. Sent questions count at once, and coming back to Write (from Approve,
  say) loads the list again; the topics become buttons.
- **Dummy mode:** `?dummy=1` on any `/games` page, or the preview toggle's
  "Games team" buttons, runs the real pages against
  `dummy/games-fake-api.ts`, which keeps the database's rules (list included). Its list of chapters is exactly
  `dummy/games-sample-chapters.json` (the games list as of 25 November 2026, about 1,300 chapters, CBSE's Classes 9 to 12
  electives and skill subjects less the rarest removed on 25 November 2026), so the Board dropdown's counts are the real
  list's. The made-up questions and their topics sit on real chapters of it (`HOMES` in `games-fake-api.ts`: for example
  the made-up Heat is the list's Heat Transfer in Nature), and their header lines are rewritten to match (`MOVED`).
  It starts with something for every part: approved questions the games play with; waiting batches, one of them
  (Meera Iyer's ISC Class 12 Physics, `WAITING_PHYSICS`) mostly fine but with one of each "Please check" note, so
  Approve all asks first and the flagged box has work (it has the notes that existed on 2 December; the Dummy questions batches below have every note); and a few rejected questions with their reasons (`REJECTED_HEAT`, `REJECTED_REACTIONS`) for the Rejected tab.
  The 2028 CISCE syllabus pass (9 December 2026) took 12 chapters out of this list (ICSE 9 Biology 13 and 16, ICSE 9 History & Civics 4 and 5, ICSE 9 Maths 4, 7 and 20, ISC 11 Maths 4 and 14, ISC 12 Maths 13, 14 and 16) and added ICSE 10 Biology 15 The Respiratory System; the numbers of the others were not changed, so the codes of existing questions stay. The live list is changed on the Chapters page (Bulk remove, Bulk add), never by this file. The tests start with the made-up chapters only (`createFakeGamesApi(false, false)`).
  Dummy mode is in its own chunk loaded only in the test build, so none of this reaches the live site.
  Its banner switches between admin, HoD, member, not on the team, and signed
  in with a password.
- **Files:** `lib/games/` (rows and exports, `format.ts` the formatter,
  `details.ts` boards, subjects and IDs, `catalog.ts` the list check,
  `prompt.ts` what "Copy chatbot prompt" copies (and the Chapters page's
  Bulk add prompt), `engine/` the games: each has a
  maker and a separate checker, and a puzzle is only shown after its checker
  passes it; `answers.ts` marks typed answers), `components/games/` (the five parts, `Picker.tsx` the dropdown every games page uses instead of `<select>`, `Revise.tsx` the game
  picker and player used full size by Try the games and small by the preview,
  the guide; `games.css` is only what utility classes can't say, in Shikshaq's
  colour variables).
- **The format is one block per question** (`Q:`, `A:`, `Also:`, `Fill:`,
  `Wrong:`, `Level:`), and `lib/games/format.ts` checks it strictly: every
  problem is on the line to fix and says what to change, and a question with
  any problem (red or amber) isn't sent. Send then offers "Remove those and
  send" or "Copy prompt to fix them" (`fixPrompt` in `prompt.ts`).
- **What the page can't be sure of goes to the HoD** (`doubts` in `format.ts`): an answer that may be two
  answers ("Kolkata or Calcutta"), "in the map" or "from the table", a full stop on only some of the answer and
  options, a wrong option that contains the answer (only for answers made of words: a formula option such as "kq/r^2"
  holding "kq/r" is plainly wrong, and "dV/dr" isn't two answers), an answer that repeats a word next to the ___ so it
  doesn't fit the gap (`fillGap`: the answer starts with the words before the ___ or ends with the words after it, named
  whole, "of iron"; or a word after it is inside the answer, small words such as "of" not counting; or the answer's last word
  comes again a few words on), an answer much longer than every wrong option, an answer and options that write × and x (or ² and ^)
  differently, a True statement with "always", "never", "none", "no one" or "nothing" (a False one is false because of the word, as a
  rule, and "all", "every" and "only" are in plainly true statements too often), and two questions in one topic with the same
  answer (`doubts(r, others)`, with the batch or the Questions box as `others`). **Added 11 December 2026:** an answer whose unit no wrong option shares while the
  options all share one ("6 V" among "6 A; 2 A; 1.5 A", or a unit on the answer only; ² and ^2 count as one unit, and mixed units
  among the options say nothing: a wrong unit is a fair distractor); an answer that alone starts with a capital, or alone with a small
  letter (short forms such as DNA and words like pH say nothing); an answer that is an option's letter ("(b)", "b)", "Option C"; a bare
  B or C is boron or carbon); and a Which/What/Name question asking for what is NOT something (not, never, except, cannot...), as
  outside multiple choice many answers fit. A fifth, "another question of the chapter has this answer in its words", was tried and
  dropped: it fired on 19 of the 165 good example questions (the dummy batches, both sample files and the guide's examples); the four
  kept fire on none of them. Approve works the notes out on every load, so batches already waiting get them too; no database change.
  Tests: the HoD block of `format.test.ts`, and the last test of `e2e/games/flagged.e2e.ts` (one question per note, in dummy mode).
  **Audited 19 December 2026 (owner):** a unit such as "343 metre/second" or "Joule/second" is no longer "two answers" (`PER_UNIT`, or
  an answer starting with a number); "on the table" is no longer a picture (a book on a table is physics; "in" or "from the table"
  still is); the True/False note above; and the Fill note names the whole repeated phrase.
  `public/games/instructions.md` (its list of notes, line 50) does not name the four yet: changing it means a new version and an
  entry in `docs/GAMES_SKILL_TEST_KIT.md`. These don't stop a question: Write questions shows "Sent with
  a note for the HoD", and Approve questions works out the same notes from the question and shows "Please check".
  Each note says, in plain words, what it found (quoting the answer or option), why it matters and what to do ("The
  wrong option "-1.6 x 10^-20" uses the letter "x", while the answer and the other options use the times sign "×". In
  multiple choice it is easy to rule out, so write them all the same way."). The × and x (or ² and ^) note says which is
  the odd one out: only an answer written differently from every wrong option gives the answer away; a wrong option
  written differently is only easy to rule out. It names each in words, as the letter x and × look the same at 12px. a question with two or more
  notes shows them as a numbered list (`RowsTable` in `shared.tsx`).
  Nothing is stored, so it needs no database change. Clear mistakes stay errors. On Approve questions a cross clears a
  question's notes until the page is opened again (`cleared`, in memory only); "Approve all" on a batch with flagged
  questions asks first (View them, Approve all anyway); the flagged box shows only those, with Clear all and Send all
  back (one typed reason), then what was done, with Approve all the rest and Undo. The asking and the flagged box are
  one popup whose steps change in place (`Morph` in `shared.tsx`: the box eases to its new size and the new step rises
  in), so nothing closes and opens again in between. Each batch has Copy batch (its
  questions as text, any size: a browser can't put a file on the clipboard).
- **Unused topics are replaced quietly (2 December 2026):** when a question's topic is not one its chapter has, and the chapter's topics have no questions (of any status), those topics are deleted and the topics the file brings take their place, with no error (`submit_batch` does it and notes it in the list's log; `catalog()` now gives each topic's `questions` count; `checkList` in `catalog.ts` and the dummy `onTheList` do the same, treating the chapter as one that takes topics of its own). Topics that do have questions stay, and a chapter that was replaced is no longer held to the list (`from_list` false). Without the count (an old database) it is as strict as before. **Dummy mode:** the made-up starting questions (`demo`) never hold a topic, so the made-up topics sitting on real chapters ("Polygons", "Mountains"...) are always replaced by a file's own; only questions someone sends in the dummy session hold topics. A file with no topic under such a chapter is fine too.
- **Since reset (28 December 2026, owner):** with a target, the table's first two columns count the target's round, as the
  bars do (from the last reset, a member's own included, or the week or month it is in; a date target up to its end) and are
  headed "Since reset"; with none they are the last 7 days as before. `team_activity()` gives each row `since`; in
  `games_pending.sql`.
- **Team page numbers (2 December 2026):** `/games/team` is open to HoDs as well as admins. Everyone who opens it sees "What each person has decided": per person (members first, then HoDs, then admins; the moderator is left out), questions approved and rejected in the last 7 days and all time (`games.team_activity()`, HoDs and admins only; it counts what they hold now, so a question moved back to waiting stops counting). Only admins also get Add someone and the role and remove controls (`Team` takes `canManage`). Tests: the end of `database.test.ts`, `games-fake-api.test.ts`, `e2e/games/team.e2e.ts`.
- **Rejected (2 December 2026):** the tab and every button that said "Sent back" / "Send back" now say **Rejected** / **Reject** (Reject all, Reject N). There is NO "questions sent back to you" for the writer: no panel, no notification, no "See why", no `my_sent_back` / `mark_sent_back_seen`, no unseen count on Write questions. A rejected question just sits in the Rejected tab with its reason (the reason is still required); sending the same question again sends it as new; `hod_set_status` still keeps a rejected question rejected while an identical one waits or is approved (the unique index would otherwise refuse it).
- **Get questions** (Approve questions, 1 December 2026; `GetQuestions.tsx`, `lib/games/reviewer-details.ts`, `supabase/games/claims` in `install.sql`): copies the checker's "My details"
  and hand-out without the school and without an HoD handing out. **Get questions is the main event**: a big button in the middle of Approve questions. **Details** (a small button on the right of the
  tabs) opens "Your details" as a popup (`Dialog`: board, grade, subjects wanted first, optional); it also **opens by itself once**, the first
  time someone arrives with no details saved (`games.detailsAsked`), and pressing Get questions with none asks for them and goes on; they are kept
  in this browser (`games.reviewerDetails`). The first time batches arrive, a **tour** points at each real button in turn like `/checker`'s
  walkthrough (`Tour.tsx`, `APPROVE_TOUR`, `data-tour` attributes; seen once, `games.approveTourSeen`). **The flow is final (2 December 2026), dummy mode included:** the person opens Approve, the Details popup opens by itself the first time, and NOTHING is given until they press Get questions (with no details saved, it opens the popup and goes on once saved). They may keep asking for batches. `claim_batches(board, grade, subjects, want, p_other)` gives batches of their board in **their class and every class below it, never above** (subject match first, then the highest class). When their board has nothing left it returns `next_board` (the other board with the most batches for them, a name only) and the page asks "The questions for ISC Class 11 and below are finished. Would you like to check CBSE Class 11 and below?" with **Yes, continue** (`p_other`: that board, the lowest class first going up to theirs; remembered for the page's life and tried after their own board on every later press) and **No, leave** (back to the empty page; pressing Get questions asks again); **since 11 December 2026 both cases are ONE short popup** (`finished`, opening out of the Get questions button like every games popup: `Popup.tsx`): a green tick, "No more ISC questions", "For Class 12 and below."
  and, when another board has some, **Go to CBSE?** (that board, lowest class first) and **Not now**; when none has, "Try again later."
  with **OK** and **Change details** (opens Your details; saving goes on to Get questions with the new details). It used to be two
  popups and a line of text. **No celebration (removed 11 December 2026, owner):** a person checks as many batches as they like with
  nothing popping up; the ten-batch dialog, its confetti (`Confetti.tsx`, deleted) and the `games.batchesChecked` count are gone (an old
  count left in a browser is ignored). In dummy mode only, what the dummy "you" sends is held by them at once (the real database never gives anyone their own batch), so write, send and approve can be tried alone.
  **Approve questions shows a person only their own (2 December 2026, the main new thing):** Waiting is just the batches they were given (`games.my_waiting()`), Approved and Rejected are what THEY approved or rejected
  (`games.my_decided(status, ...)`, a page at a time, on `reviewed_by`). Nobody sees the whole waiting pile, how many are waiting, who wrote a batch (no name or email anywhere in Approve) or what others decided: no counts on the tabs
  or the Approve link, and `waiting_count`, `hod_questions`, `hod_approved`, `bank_count`, `claims_now` no longer exist. `hod_set_status` lets a non-admin decide only questions in a batch they hold (even a lapsed lease nobody took over) or that they decided themselves
  ("not in a batch you were given": one message for every refusal, so it never says who holds what; and only a WAITING question in a held batch, never someone else's decision), returns only `changed` and `skipped`, and a moved-back question shows in Waiting again only while its batch is still theirs. The page asks the database first and shows a loading state; the empty Waiting page is the hero with Get questions
  (or "All checked. Nice work!"). Tests: the Get questions block of `database.test.ts`, `getquestions.e2e.ts` ("only what they approved and rejected themselves"). `games.claim_batches(board, grade, subjects, want=3)` gives up to three batches, **and only when none of the batches the person holds has a question still waiting** (the page hides the Get questions button until every question they were given is decided, and says so)
  whose every waiting question is of that board and at or below that grade, never their own batch, subject match first, then the highest grade,
  then the oldest. It takes a lock first, so two people pressing together are served one after the other and **a batch never goes to two people**
  (`games.claims`, one row per batch, is the one place a hold lives). **A hold is a 2 minute lease** (`seen_at`; see "Holds" below for how the page renews it and when it gives the batches
  back itself; `games.claims_keepalive()` renews, `games.release_claims()` gives back). Closed or left alone, it lapses, the batch goes back to the pool (its questions
  never left Supabase), and the page, noticing on its next renewal or when the tab is back, says "Press Get questions to fetch again".
  Waiting shows only the person's own batches, oldest first, with no tag (the Reject buttons are red); `hod_set_status` refuses a batch held by someone else unless the caller is an admin. Taking someone off the team gives their held batches back at once.
  Stats: every claim is also in `games.claim_log`; admins read `select jsonb_pretty(games.claim_stats());` (batches and questions given,
  approved and rejected, per reviewer). Tests: the end of
  `database.test.ts`, `games-fake-api.test.ts`, `reviewer-details.test.ts`, `e2e/games/getquestions.e2e.ts`.
- **No fallback for a database without the Get questions update (removed 11 December 2026):** from 5 to 11 December the site carried a second
  mode (`hasUpdate()`, `noUpdate`, `?dummy=1&legacy=1`, the older `hod_questions` and `hod_approved`) for a database that had not had
  the Get questions update. The live database has it (everything up to Shikshaq commit 5be81d8 was run), so the mode could never
  happen and was taken out: Approve questions always uses `my_waiting` and `my_decided`, members always have it, and `/games` always
  opens it. The one check left is `hasSkip()` for `games_pending.sql` (Skip batch, Skip question, the skipped list sent with Get
  questions): `lib/games/api-skip.test.ts`.
- **Skip batch (9 December 2026):** next to Copy batch on Approve questions, "Skip batch" (with a "Yes, skip it" / "Keep it" ask) lets a person
  give a batch back when they don't know its topic. `release_batch(p_batch)` deletes their hold on it (`can_approve` only; nothing else changes), the
  page drops it from Waiting, and the batch ids are kept only in the browser (`lib/games/skipped.ts`, `localStorage` `games.skippedBatches` =
  `{since, ids}`; forgotten 14 days after the FIRST skip, at most 500) and sent with every Get questions as `claim_batches(..., p_skip)`, which never
  gives those batches back to that person. `hasSkip()` (`api.ts`) probes `release_batch('')` once; without the SQL the button is hidden and
  `p_skip` is not sent, so an older database still works. Dummy mode: `fake api` `skipBatch` and `claimBatches(..., skip)`. Tests: `skipped.test.ts`,
  the end of `database.test.ts`.
- **`Source: memory` (9 December 2026):** an optional line in a question's block that the AI writes itself on every question it wrote from its own
  knowledge instead of the owner's material or an official book (`format.ts`: any other word is an error, a second one is an error; `Row.fromMemory`;
  `blockOf` writes it back; `toRecord` sends `from_memory: true` only when set; `games.questions.from_memory`, filled by `submit_batch`). Since 11 December 2026
  it is a real note (`MEMORY_NOTE` from `doubts`), so a batch with one counts as flagged (Approve all asks first, the flagged box shows
  it, Write questions sends it "with a note"); being the most important note it is drawn first and apart, orange ("Made from memory:",
  `bg-brand-subtle`, `RowsTable`), the others staying blue under "Please check". The files panel counts them. **Since 31 December 2026 it
  reads "Needs human review"** (owner: the AI uses `Source: memory` for any question a person should check, from memory or unsure;
  no new flag, no database change; files panel "N need human review"). The skill and the
  kit's master prompt tell the AI to use it only when the owner's prompt allows its own memory. Without the SQL column the flag is simply not stored.
- **Try the games** (`TryGames.tsx`, `Revise.tsx` full size): the same Board, Class, Subject and Chapter dropdowns as Write
  questions (`Picker`), listing only chapters with enough approved questions for at least one game (`playable`), highest
  class first and opening there. With none, it plays the page's own example (its good questions) and says "(demo mode)"
  (`demoQuestions`); dummy mode's banner has "No approved questions" to see it. How the games play (`GameView.tsx`): in
  the crossword and fill in the blank nothing is marked while answers are being typed; once every square or gap is
  filled they are all checked at once (the crossword says how many letters are wrong and checks again as they are
  changed; fill in the blank's Check answers, or Enter on the last gap). Enter goes to the next clue or gap not yet
  answered (Shift+Enter back, in the crossword), and finishing a crossword word goes on to the next one. The clue being
  answered is a light line just above the grid. In the word search a rounded highlight follows the finger between
  letters along the nearest of the eight directions, settles on whole letters on letting go, stays round each word found
  in its colour, and fades out red on a miss. Matching and multiple choice still answer at once (a tap is the answer).
  The crossword's clue line is `w-0 min-w-full` (as wide as the grid, never widening its column) and two lines tall at
  least, so the clue list and the grid don't move as the clue changes. Multiple choice shows each question as its own
  card ("3 of 10") with lettered options (A, B, C…) on cards of their own. Matching shows two headed columns, Questions numbered
  1, 2… and Answers lettered A, B…; either side can be picked first, the other side then waits (dashed edges); a
  matched pair takes one colour on both sides (any but the bright blue of a picked card, `PAIR_COLOURS`) and each shows
  its partner's label ("→ G", "← 1"); a wrong pair flashes red with a small shake.
  The layout pass (unslop, 27 November 2026): the crossword and word search grids size their squares to the card's
  width (`.games-fit`, a container in `games.css`, and `100cqw` in `--cell`), so on a phone they fit inside the card
  instead of running off it; the crossword's clue numbers are at least 9px. The four dropdowns sit two a row on a
  phone (Subject and Chapter full width) and four a row from `sm`. The five game tabs are one row that scrolls sideways
  on a narrow screen, with New puzzle beside it. Each game's instruction is one short sentence or two. An empty Fill
  gap is a grey box that turns white with a blue edge when typed in. `play.e2e.ts` checks the fit and the one row at
  390px.
- **One question per answer in every game (25 December 2026, owner):** no crossword, word search, matching, fill in the
  blank or multiple choice round ever has two questions with the same answer, counting their Also answers, compared without
  capitals, spaces, hyphens, punctuation or a leading "a", "an" or "the" (`answerKey`, `oneEach` and `sharedAnswer` in
  `engine/shared.ts`). `makeGame` draws from `gamePool` (`poolFor`, then `oneEach` with the seed, then `balanced`), so which
  of the questions sharing an answer goes in is picked at random and changes with New puzzle; `checkGame` refuses a puzzle
  with two of them. With few different answers a game is simply smaller, down to its least size (`distinctFor`, which
  Try the games' `playable` uses); How it plays (`one-question.ts`) never joins a question to others with its answer. Tests:
  `engine/one-each.test.ts`, the stress test (it checks against `gamePool`).
- **An admin's Rejected tab is everyone's, and Copy rejected (25 December 2026, owner: "feed the rejected questions
  back with their reason to the AI so it can correct them and send them back"; "for admin, Rejected shows ALL questions rejected"):**
  for admins (`canSeeAll`) the Rejected tab loads every rejected question of the team at once from `games.all_rejected()`
  (admins only, newest first, at most 5000, each with `resent` true once a question with the same words was sent again and
  waits or is approved), saying "Every rejected question on the team, with its reason."; HoDs and members still see only their
  own. A small button beside the search, **Copy rejected** (26 December 2026, owner: "nothing other than the question and its rejection reason"), copies what the tab already holds (no second load), less the `resent` ones, or only
  what the open search finds, as plain lines and nothing else (`rejectedPrompt` in `prompt.ts`): for each question "Chapter code:
  CBSE07SCI04", then the whole question as it was sent (`blockOf`: Q, A, Also, Fill, Wrong, Level, Source), then "Rejection reason:
  ..." on one line, with a blank line between questions; no instruction line and no link (it is pasted in the question maker's
  folder, whose files carry the rules). "Copied N rejected questions" shows in
  a small popup at the bottom that goes by itself (`showToast` and `ToastBar` in `Toast.tsx`, where the Undo bar sits).
  Without the SQL the tab is the person's own and the button says to run it. `games.all_rejected` is in `games_pending.sql`.
  Tests: "admins see every rejected question" in `database.test.ts`, the Rejected test in `prompt.test.ts`, "an admin copies
  the new rejected questions" and "only what they approved and rejected themselves" in `getquestions.e2e.ts`.
  **Copied (26 December 2026, owner: "once I copy them they move to a section below called Copied, so I always copy new ones"):**
  the button copies only rejected questions not copied before (still less `resent`, still only what an
  open search finds); the ids it copied are kept in this browser (`lib/games/copied.ts`, `localStorage` `games.copiedRejected`, at
  most 5000, newest kept) and those questions, with the `resent` ones, move under a closed "Copied N questions" section below the
  list (open while searching). The Undo bar says "Copied N rejected questions" and Undo moves them back. Nothing copied new says
  "No new rejected questions to copy". Tests: `copied.test.ts`, the two Copy tests in `getquestions.e2e.ts`.
- **No limit on how many questions (25 December 2026, owner):** the 30 per topic and 80 per chapter are gone from the
  checker (`format.ts`, so `check.mjs` too), the guide and the rules page (version 2.1). The database never had them: a
  send adds to the chapter's stored questions, numbered after them (`max(question_no) + 1`, up to 999 per topic, the
  question ID's three digits), and a question the chapter already has is left out (`already`), never put in place of
  the stored one. Test: "has no limit on how many questions..." in `database.test.ts`.
- **Nothing is guessed from a question.** Each game uses only what was written
  for it: `Also` lines are the only other answers that count, `Fill` is the
  only fill-in sentence, `Wrong` the only multiple-choice options
  (`engine/index.ts` `usableIn`). Marking (`engine/answers.ts`) is strict on
  purpose: no synonym, unit, title or number-word lists. The user asked for the
  work to fall on the writer, not on sorting answers.
- **The autocorrect** (`lib/games/tidy.ts`, run by the Questions box a second after typing stops and when the box is
  left): only sure fixes, never the words of a question, answer, Fill or option. Board, Class and Subject the site's
  way ("cbsu", "cBsE" → CBSE), Chapter and Topic lines in the list's wording when the number or name makes it clear,
  label capitals ("q1:" → "Q:"), levels in lower case, commas to ";" in a Wrong line, a blank line before each Q:, and
  the four chapter lines put back at the top if deleted, once the writer has moved below them. The caret's own line
  only gets changes that keep its length; the rest waits until the writer moves on. It goes in as an edit of the box,
  so Ctrl+Z still works. Never a guess: a Topic number and name that disagree, topics under a chapter it couldn't
  match, and a Wrong line whose parts may hold a comma of their own ("Copper, zinc and tin") are left as written. The
  timed fix runs only while the Questions box itself has focus and no keyboard is composing a word. The line being typed
  never gets its Wrong commas changed; in a pasted reply only the code block is fixed; a fix taken back with Ctrl+Z is
  not made again; a whole-text paste or an emptied box forgets the old chapter lines; and when the box is left, the
  caret line follows any lines the fix added (so a Topic button still lands where the caret was). A fix made when the
  box is left isn't in the browser's undo history, so it shows its own "Tidied the questions" Undo; taking any fix back
  (Ctrl+Z or that Undo) keeps it from being made again, including a blank line put before a Q: or a chapter line put
  back. Undo on Try an example, Fix it or Clear brings back the old text's own chapter lines too.
- **Colours in the Questions box:** each kind of line has its own colour (chapter lines grey, Topic purple, Q dark,
  A green, Also teal, Fill blue, Wrong orange-brown, Level grey; a label has its line's colour: a lighter label fell under 4.5:1 in both themes, 4 December 2026). The textarea's text is
  see-through and the copy behind it (`games-backdrop` in `WriteQuestions.tsx`, `lineKind` in `helpers.ts`) is what shows, so the copy
  must keep exactly the textarea's font, padding and width: no bold, no other font size.
- **Write questions, small behaviours:** a dropdown pick or a topic button types its line into the box a letter at a
  time (`typeTo`, about half a second, at once with reduced motion; the box is read-only meanwhile, and anything that
  reads the text finishes it first with `settled`). Changing a Board, Class, Subject or Chapter already set when the box
  has questions of the writer's own asks "Clear your questions for the new chapter?" (Clear and change, with Undo; Keep
  them; Cancel); the example's questions, or none, are cleared without asking. Setting a detail for the first time
  never asks. Clear (and "Start a new batch") removes the questions but keeps the chapter
  lines; Try an example asks first when the box has questions of your own (Undo works either way); both keep the
  pressed button where it was on screen (`steady`), so the page never jumps. Topic buttons show a tick and how many
  questions are under each topic. In the preview, a greyed-out game's tab says on hover what it needs, and tapping it says so under the tabs (for phones).
- **Write questions, the layout pass (unslop):** The problem list has one entry per line, the
  line number coloured red or amber and the text dark; clicking it centres the whole question in the box (measured on
  the copy behind the box, as lines wrap). Under each result only the games it is left out of ("Not in: Word search").
  Step 3 has the same card colour as the others, with a Full screen button by its heading; the small preview's
  crossword uses at most 8 answers. Send for approval stays in view (sticky) beside the preview. The phone's "problems
  to fix" button shows only while the results are still below.
- **Writing questions with an AI (no keys, no database)** (`public/games/instructions.md`, `tools/games-check/`): the AI never talks to
  Supabase and nothing is sent by it. `bash tools/games-check/build-kit.sh out.zip` builds the kit: a zip with its files at the top level
  (`CLAUDE.md`, `master_prompt.md` from `tools/games-check/kit/`, `instructions.md`, `check.mjs` and an empty `questions/`), to unpack into an
  empty folder and open Claude in. The master prompt is short and plain: read `instructions.md`; get the chapters with
  `node check.mjs --chapters [board] [class] "[subject]"`; write every chapter into ONE file `questions/CBSE06ENG.txt` (board code, class
  to two digits, subject code); run `node check.mjs questions` until OK; `--force` only after a question is marked as an error and the AI is
  sure; facts from the owner's notes, textbooks and official board, government or university sites only, doubts to the owner; never send.
  `instructions.md` is the skill (version 2.0): how the site works, how the checker flags questions, the five steps, saving, sources, parts
  A, B and C, and complete examples (a whole subject file, which is `tools/games-check/samples/CBSE10CAP.txt` and is tested to match, and a
  `--force` example). It is also what the site's copied chatbot prompts link to (the online page), so it names only the kit's commands.
  `check.ts` (bundled as `check.mjs`) is the site's own checker as a command: `--subjects`, `--chapters`, and a folder or file; it passes a
  file only when the site would send everything in it (no red error, no amber problem, a name that is its code, every chapter of the list,
  one subject), and prints the notes an HoD would see. Its list is `src/dummy/games-sample-chapters.json` (25 November 2026). Tests that keep
  the prompt, the skill and the checker matching: `prompt.test.ts` and `kit.test.ts` (builds the zip, unpacks it and runs it with no
  repository around). The API generator, the bot-door SQL, the key tool and the sender were removed.
- **`--force`** (`format.ts`, `dbRefuses`): a line `--force` inside a question's block makes the site send that question although the
  checker called it an error: the errors and amber problems on its own lines are set aside (kept on `Row.forced`, shown as a note in the list: "Sent with
  --force. The checker said: ..."). What the database itself refuses (`dbRefuses`: the same checks as `games.submit_batch` and the table's
  limits: more than 5 wrong options or Also answers, empty or over-100 options, an option equal to the answer, a bad Fill, no chapter
  code, a question over 300 or answer over 100 characters) stays an error with "--force can't send this question". Errors on the Board,
  Class, Subject, Chapter or Topic lines, and the list's own refusals (a chapter not on it), are not forced. The skill says to use it
  only after a question is marked as an error and the AI is sure the checker is wrong, and to tell the owner.
- **Question files** (`components/games/AttachFiles.tsx`, `lib/games/subject-files.ts`): dragging files over Write questions blurs the
  page and says "Drop files here" in a dashed border (`DropOverlay`; the browser shows only a file's type while dragging, so any file
  type shows it, with "Only .txt files can be dropped" when every file has another type). A drop is read on the device (no server):
  only `.txt` files named by their code are taken (`CBSE06ENG.txt`: board, class to two digits and subject code, the start of every
  chapter's code, `CBSE06ENG01`; `subjectId`/`namedId`, so no two subjects share a name and a name must be a board, class 1 to 12 and
  subject on the site), any number of files, each at most 2 MB; anything else, including a chapter's code, is refused with a reason. The dropped text becomes the Questions box's text as
  written (`joinFiles`, with Undo) and, while files are here, `FilesPanel` replaces the Write, Check, preview and Send sections with: counts
  of files, subjects, chapters and questions; each file's board, class, subject, chapters against the list and each chapter's own code
  (`CBSE10CAP01`; every chapter of the list has a unique one, tested); its errors and notes; and "Send all N questions", which sends every
  question without a problem through the usual `send`. Questions with a problem stay as written and aren't sent. Once the send worked, the files are removed, the box is emptied and the page goes back to the top of Write questions with the result under Send for approval (and "N questions with problems were left out", which stay in the files on the person's computer); a failed send keeps the files here; "Copy prompt to fix the errors" copies a prompt that names each file, each
  chapter by its exact code (`CBSE10MMD01`) and each question with a problem (its lines and what to change) and asks the AI to replace only
  those in the file it saved in `questions/`, save it again under the same name and check; dropping that file again takes the place of the
  old one (a file with the same name replaces it). A file is never turned away because the site has questions for its subject: it is **merged** (3 December 2026). `ignoredRows` in `lib/games/merge.ts` leaves out, per chapter, each question whose answer (or an accepted other answer, but never True/False/Yes/No) equals one already approved on the site or whose words overlap 80% or more with an approved question (`WriteQuestions` `merged`); the rest are sent unchanged, and the files panel says how many were left out. **Since 26 December 2026** (owner: "merge old and new question files"): a question a file has twice in a chapter (the very same words, or 80% of them with the same answer) is no longer an error with files dropped: every copy but the last is left out (`repeatRows` in `merge.ts`, used by `describe` and `WriteQuestions` `merged`; the panel says "N left out: written twice in a file, so only the last copy is kept"); like questions are now the same only when their answer is too ("lower portion of a bifocal lens", Convex, is not "upper portion", Concave), the very same words counting whatever the answer; and the moderator's files are merged with the questions still WAITING in their chapters as well as the approved ones (`games.waiting_questions(p_chapters)`, admins only, in `games_pending.sql`; `loadWaiting`; empty until it is run). A "Reading and checking your files…" card (`Processing`) shows from the drop until the merged text is drawn. **One batch is one chapter**: `batchesOf` in `api.ts` groups rows by chapter before `submit_batch` (real and dummy), a chapter over 500 questions is cut into several batches; the database itself does not enforce it. Approve questions names a batch by its chapter, never by who sent it (the name and email are not shown). Names
  and files turned away show their reason, hold a few seconds, then fade while the rest slides up and they remove themselves (`Fading`).
  **Leaving with files dropped (2 December 2026):** the files live only on Write questions. Leaving it (a tab, or any link that goes elsewhere) asks "Do you want to close this page?" (`Games.tsx`: a capture-phase click listener while `fileCount` > 0, a `Dialog`); Leave removes the files (`discard` goes up, `WriteQuestions` clears them and keeps the typed text), Stay keeps them. The back button can't be asked, but the files go all the same; closing or reloading the tab asks through `beforeunload` (`unsaved` is true while any file is attached). Files can only be dropped while Write is the part on screen (`active`): it stays mounted but hidden on other parts, and used to take drops there. Drops are taken one after the other (`dropQueue`), each file is described once (`described` cache) and the decision for each new file is `vetFiles` in `subject-files.ts`, unit-tested. **Only the moderator** (the one admin the database marks `moderator`, found by `loadPeople()` in `pages/Games.tsx`; in dummy mode the
  made-up admin stands in) can drop files: for anyone else `DropOverlay` shows nothing and `takeFiles` returns at once (the drop is still
  caught, so the browser doesn't open the file). **No limit on how many files.** Each new file is turned away, quickest first, when: it
  was named with "(unverified)" (`whyNot`: a file is named that while it is still being checked, and gets its code as its name only once the checks are done; the kit's prompt says so), it
  was sent from this browser unchanged (`sent-files.ts` keeps name to `fingerprint`, a short code of the text, after each send; sent
  questions only reach the site's list once approved, so the list can't say yet), it has no chapter or question or a name that isn't its
  chapters' code (`contentProblem`), a chapter in it is already in another attached
  file (`chapterClash`). While files show, the Write, check, preview and send sections are not built at all (they used to be hidden with CSS and were still drawn for every question of every file on each change of page: 50 files took 6.7 s to leave, now 0.5 s), and emptying the text is immediate (no deferred stale text). Earlier the same slowness: React was slow
  adding thousands of lines (about 41 s for 50 files of 300 questions, 1.7 s without it, measured in the dev build). Warnings: a chapter of the list missing, two subjects in one
  file, the same subject twice. Samples: `tools/games-check/samples/CBSE10CAP.txt` (clean: Class 10 Computer Applications, 3 chapters) and
  `CBSE10MMD.txt` (Class 10 Multimedia, 4 mistakes on purpose). Tests: `subject-files.test.ts`, `e2e/games/attach.e2e.ts`.
- **Undo is ONE bar along the bottom, for the last change only (`Undo.tsx`; one bar since 19 December 2026, the last change
  only since 20 December 2026, owner: "just undo the last change, no need to keep the rest").** `offerUndo(what, restore, kept?)`
  puts a change on it and keeps the one before for good at once (its `kept` runs): approving the next question ends the last
  one's Undo. No "N more" and no stack. Each Undo lasts 4 seconds (`UNDO_MS`; a line along the bar's foot runs down). Only
  keyboard focus on the bar stops the time (`:focus-visible`): a click never does, and Undo and the cross let go of the focus,
  as a bar that stopped after a click and never went felt broken. The cross closes it, keeping the change. `keepUndo(id)` ends
  one early. `<UndoBar />` sits once on the games page. Tests: `getquestions.e2e.ts` ("one Undo bar, for the last change
  only"), `attach.e2e.ts`.

- **The team's target (20 December 2026, owner):** at the top of Team (HoDs and admins), "Set target for team"
  (`TeamTarget.tsx`): the target now ("6 batches each · ends Saturday 27 December · 5 days left · set by ...") and a **Set
  target** button (Change target once one is set) that opens a popup with the form: a number, batches or questions (one button,
  "click to change"), and an end: 7 days, 1 month or Pick a date (a date box to type in), with the day it would end written
  under it ("Ends Saturday 27 December", `endFor` in `lib/games/target.ts`, worked out as the database does). **Save target keeps
  everyone's count** whatever the new number (so a count can pass the target: "8 of 6 batches", never capped); **Reset progress**
  starts every count again from now, and a 7 day or 1 month target runs again from today (the weekly reset); Remove target takes
  it away. **A 7 day or 1 month target starts again by itself (20 December 2026, owner: "progress shouldn't need resetting"):**
  nothing is stored or deleted when a week ends; `games.target_round` (not callable; `roundOf` in `lib/games/target.ts` and the dummy
  do the same) works out the week or month from the first start that holds now, so every count starts again from 0 each week, and
  the end shown is this week's; the choices read "Every week" and "Every month". A date target just ends. Reset moves the first
  start to now and deletes nothing. **Starts on** (owner, 20 December 2026), for a week or month: a dropdown of today and the next 3 days, each with its day
  ("Mon 21 Dec"), and "Keep: Fri 18 Dec" for a target already set; a day picked moves the start (`set_target`'s `p_starts_at`, today
  to 8 days on), so counts start from 0 then, and until then the line says "starts Mon 21 Dec". **Everyone sees what they have
  checked, beside Details (owner, 20 December 2026: "just have a x/X batches completed beside Details", no all time):** a member
  with a target sees "2/6 batches completed" (green with a tick once reached; "starts Mon 21 Dec" added while it is still to come);
  anyone else (no target, or an HoD or admin) sees "2 batches completed", the last 7 days (`games.my_checked()`, one number, the same
  counting as the target through `target_done`; `loadChecked`; `MyProgress` in `TargetBar.tsx`). The end and days left are in its hover
  title, and a phone shows the numbers only. Approve keeps the last target and count in `localStorage` (`games.myTarget`,
  `games.myBatchesWeek`), so it shows at once while the new one loads. Reset and Remove ask first inside the popup (a step that changes in place, `Morph`: "Yes, reset" / "Yes, remove it" /
  "Keep it"). Dates are written the British way with the day of the week (`shortDay`, `longDay`, `en-GB`). **Only members work towards
  it (owner, 20 December 2026: "HoDs are excluded, and admins also"):** every member gets the same target; under it each member's bar
  (`TargetBar`, no HoD, admin or moderator; `games.target()` lists `role = 'member'` only and gives an HoD or admin `mine` null). On
  Approve each member sees their own "2/6 batches completed" beside Details, read again a moment after each
  decision, again once that decision is saved, and each time Approve comes back on screen (`active`). **Team reads the target
  each time it comes on screen and every 30 seconds while it shows** (2 January 2027: it used to be read once per page load, and
  as the games pages stay mounted, approvals made later never showed there, "0/6" until a reload; "What each person has decided" is read
  with it, and after the target popup changes anything). A question counts once approved or rejected after the start
  and before the end; a batch once a question in it was decided then and nothing of it is left waiting, or it went back (Skip
  batch, Return all, the 5 minute hold). One row, `games.target`; `games.target()` (anyone on the team: their own count, and
  everyone's for HoDs and admins), `games.set_target(unit, amount, period, ends_at, reset)` (keeps the start unless `reset`) and
  `games.clear_target()` (HoDs and admins), `games.target_done` (not callable). Part 3 of `games_pending.sql`; until it is run
  the section and the line don't show (`loadTarget` gives undefined). Dummy mode starts with 6 batches a week set by Vikram
  Singh two days ago, and every case of it (20 December 2026, owner; a bigger team on 26 December 2026, owner: "bigger numbers, more
  people"): twelve members (`MORE` and Kabir Shah are only on the dummy page), batches of 200 to 375 questions like the live site's, so the leaderboard ranked
  by questions differs from batches: Rohan first and past the target (14 batches, 4,200 questions), Priya close behind with fewer batches
  (11, 4,125), Arjun with more batches than Ananya but fewer questions (12 and 2,700 against 9 and 3,150), Ishaan and Sana tied on the
  target (6 and 1,800 each, sharing a place), the rest part of the way, You (dummy) 97 questions behind Dev Malhotra, and Kabir, new, at 0. These
  are counts only (`pastDecisions`, `State.past`: never questions, so the tabs and Try the games are unchanged), in the target and in
  Team's table, with older batches from 8 days back for its "all time"; Reset progress clears them like any other. Tests: "The team's target" in `database.test.ts`, `target.test.ts`, the target test in `team.e2e.ts`.
- **Most batches a day, and one member's own settings (28 December 2026, owner: "a max number of batches ... leaving it blank
  for no limit", "NOT SESSION, MAKE IT DAY", and for one member: reset their progress, their own daily most):** the target popup
  has "Most batches a day" (blank: none; `games.day_limit`, `set_day_limit`). Each member's row on Team has an options button
  (`MemberTarget.tsx`): their own target number, their own most batches a day (blank: the team's; `set_member_target`) and Reset
  their progress (`reset_member`: only their count starts again, nothing they decided is touched), all in `games.member_target`.
  The database holds the limit, in `claim_batches`: members only (HoDs and admins have none), a day is midnight to midnight in
  India, and what counts is the batches they have checked something of today (`today_batches`), so a skipped one they never
  checked doesn't count. A batch started today and let go of comes back without taking room. At the limit Get questions returns
  `day_limit` and Approve says "That's all for today". `target()` gives a member their own number (`amount`) and daily most
  (`max_batches`), HoDs and admins the team's with each member's beside their name; the leaderboard's "to go" uses each one's
  own number. Remove target clears the limit and everyone's own settings. Until `games_pending.sql` is run none of it shows
  (`hasLimits`). Tests: "a member's most batches a day..." in `database.test.ts`, `games-fake-api.test.ts`, the last test of
  `team.e2e.ts`.
- **The leaderboard (26 December 2026, owner: "a leaderboard everyone sees, when we click x/6 batches completed, of the people
  who have started checking since the reset; it tracks batches and questions"):** on Approve the "2/6 batches completed" chip
  beside Details is a button (a trophy before it, `MyProgress` with `api`) that opens a popup (`LeaderboardBody` in `TargetBar.tsx`,
  loaded again each time it opens) made to feel like a game (owner, 26 December 2026, "make it feel like a game", then an unslop
  pass the same day): a dark header with a plain gold trophy, "Ranked by questions checked this round", and two chips (the dates
  with the days left, the target); a podium for the first three under one "Batches checked" label (second, first, third;
  gold, silver and bronze blocks, gold the brightest, rising one after another, standing on one floor line; no pictures or
  initials of people (owner, 26 December 2026: "find another way instead of the pfps", then "gold, silver and bronze stars"):
  each has a star in its place's metal with the place on it (`Star`), a crown on first place, the batches counting up, the questions under them); the rest ranked under it
  (the place in a small grey circle, the name, batches and under them questions on the right; the reader's row tinted); and how far the reader is from the next
  place pinned at the foot ("97 questions to catch Dev Malhotra", or "You are in the lead"); the popup is wider from `sm` (`max-w-2xl`, owner 26 December 2026: "make it wider so more numbers fit") and numbers are written with commas ("4,200", `en-IN`). "You" shows beside the reader's
  name unless the name already starts with it. The same counts share a place. Everyone who has checked a question in this
  round of the target, members only as the target; **only who has checked at least one question is on it** (owner, 26 December
  2026); **no ticks**: someone short of the target has their batches greyed and "3 batches to go" in orange under them; **batches are the main number and questions the sub number, but questions
  decide the order** (owner, 26 December 2026), then batches, whatever the target counts. With no
  target it is everyone's of the last 7 days. Names only, never an email. The motion is `games-lb-*` in `games.css`, still
  with reduced motion.
  `games.leaderboard()` (anyone on the team; both counts through `target_done`, read once per unit), in `games_pending.sql`;
  until it is run the popup says so. Tests: the leaderboard test in "The team's target" in `database.test.ts`, `team.e2e.ts`.
- **The target, redone (26 December 2026, owner: "overhaul the set target UI"):** on Team the target reads as a big figure
  ("6 batches", then "each member · every week") over three chips: the dates ("Thu 24 Dec → Thu 31 Dec"), the days left and how
  many members have reached it ("2 of 4 members there"), then "set by". The popup: "Each member checks" is a − / number / + stepper
  beside one Batches | Questions switch (still one button, "click to change"); "How long" is a three-way segmented choice (Every
  week, Every month, Pick a date); a muted box holds Starts on (or the end date) and a preview of the end with what happens then;
  Save target is the one solid button (full width on a phone), with Reset progress and Remove target as quiet text buttons beside it.
  Names the tests use are kept (`target-now`, `target-ends`, "How many", the switch's label). Checked at 1366 and 390 wide.
  The same day (owner): the white highlight of both switches slides to the choice (`SlidingPill`), and the dates box eases to
  its new size with the new row rising in (`Morph`); **Starts on offers 2 days before today, today and 2 days after** ("Thu 24
  Dec" ... "Today, Sat 26 Dec" ... "Mon 28 Dec"; no "Keep:"; the day it starts now is chosen and saving it changes nothing; a
  start further back is listed too), and `set_target` allows a start up to 3 days back (in `games_pending.sql`).
- **Approve questions, the unslop pass (20 December 2026, owner: all but "less colour"):** the page is named once ("Games
  team" as the title, the part in the heading for screen readers only); the parts are text tabs with a line under the
  chosen one (`SlidingPill line`), unlike the pill tabs inside a part; the batch strip is one line ("1 batch to check · Get
  questions comes back when it's done", Return all as a text button); a batch is one white card with a hairline (no card
  inside a card), its header one row (title and chips; Reject all, Approve all N and a ⋯ menu with Copy batch and Skip
  batch), with a thin green line "4 of 12 done" under it (`BatchProgress`, the size first seen kept per batch); questions
  numbered 1 to N through the batch (`RowsTable numberAll`); the level is quiet text ("Easy"), beside the answer on a phone;
  Also and Wrong options are small chips each (`Options`); the notes' text is dark with only the label in colour; the empty
  page is "Nothing to check yet", one line and Get questions. Each question's green Approve and red Reject stay as they were.
- **The Approve look on every games page (20 December 2026, owner: "apply the general design changes of approve questions to
  all games pages"):** every card is `CARD` in `helpers.ts` (white, a hairline, `rounded-[24px]`), never a card inside a card:
  Write questions' four steps and the guide, Try the games' two boxes (the puzzle sits straight in its card), Team's target,
  table, Add someone and the team list (one card, rows split by hairlines), and Chapters' list (one card, rows split by hairlines,
  a changed or new chapter's row tinted), Add a chapter and Bulk add. What sits inside a card is plain or a muted step (`bg-muted`):
  Starting from notes?, the files panel's counts and files, a chapter's topics. The small preview on Write is a muted box inside
  the white step card, its own boxes white. `btn('card')` and `chip('card')` carry a hairline, so they show on white and on muted.
- **The other games pages, the simplicity pass (20 December 2026, owner: all but the footer on Write):** Write questions shows
  only steps 1 and 2 until there are questions (step 2 says how), then the preview and Send; the guide is closed behind a "How
  to write your questions" button (`Guide.tsx`, `Reveal`); the check list puts the answer and options under the question
  (`RowsTable stack`); the problem list has one entry per line however many problems it has, red first (`byProblem`); the hint
  under the Questions box is gone. The crossword's and word search's squares also fit the screen's height (`100dvh` in
  `--cell`, at least 24px). Try the games' chosen topics are green with a tick. A row that scrolls sideways fades at the edge
  with more beyond it (`useEdgeFade` in `helpers.ts`: the game tabs, Team's table, which also says "Swipe the table sideways
  for All time" on a phone). Team: "On the games team" is a button that opens the list (closed at first; "use the list below"
  opens it), the roles' explanation sits in Add someone, and Add is always pressable ("Type their Google email first.").
  Chapters: labelled Board, Class and Subject boxes like Write's; a row shows only counts that aren't 0, then its code lighter;
  dates the British way (`when`: "20 Nov, 03:27"); "Switch to Bulk remove" is a quiet text link. Buttons: `btn('quiet')` is white
  with a hairline (it looked disabled), and a disabled `btn('brand')` is grey, not pale orange.
- **Messages in cards go by themselves (20 December 2026, owner: "the green popups that come in cards should fade out"):**
  `FadeAway` in `shared.tsx` holds a message 6 seconds (8 for Sent N questions and a finished game, 10 for "Your batches went
  back"; longer while the pointer is on it, but only before it starts to fade: once fading it always finishes. Until 28 December 2026 it never did: the change to fading cancelled its own later timers and left an invisible box holding its space), then it fades while what is below slides up, and is gone. It takes the gap of the row or column it sits in away with it as it closes (a negative margin the size of the gap, 20 December 2026, owner: "the cards fading shouldn't leave the gap"), so nothing jumps when it is removed. Used by Team's and the
  target's notes, Approve's notes, Write's "Sent N questions" (the Start a new batch button stays) and a game's finished card
  (New puzzle stays by the game tabs). Errors (red) stay until they are fixed.
- **Browser tests:** `npm run e2e` (Playwright, `playwright.config.ts`, files in `e2e/games/*.e2e.ts`) starts the dev
  server with the preview tools on and a placeholder Supabase address, and drives Write questions and Chapters in dummy
  mode: the autocorrect and its Undo, the dropdowns (typed in, and asking before a change clears questions), the merged
  problem list, flagged batches on Approve questions (`flagged.e2e.ts`), Try the games (`play.e2e.ts`), the preview's greyed-out games, Bulk add and
  Bulk remove. No database or keys needed. `@playwright/test` is pinned to the Playwright version whose browser is
  installed. Not in `npm test` or CI (vitest runs in node with no browser); run it after changing these pages.
- **Motion (Apple's fluid-interface rules: settle with no bounce, start from where things are, turn around mid-way):**
  the tab rows (the parts, Approve's Waiting/Approved/Rejected, the games) have one highlight that glides to the tab
  chosen (`SlidingPill` in `shared.tsx`, inside a `relative` row; tabs carry `data-pill`); a new part, tab or puzzle
  fades and rises in without being mounted again (`useEnter` in `helpers.ts`); parts that open and close ("Show the N questions",
  Approve's chapter rows and "Why is this being rejected?") grow and shrink from their
  current height (`Reveal` in `shared.tsx`; a `flow-root`, so its margins are counted the same while it moves and after,
  and nothing shifts when it settles). When a part's height changes, the blocks below the change (sections, list rows,
  anything `data-flip`) slide to their new place instead of jumping (`useSmoothLayout` in `helpers.ts`, on the part's
  element in `pages/Games.tsx`): each block's place is noted in its part or parent block, again just before each press
  or key, and the browser's own scroll to keep the view steady is allowed for, so a change above the view moves
  nothing on screen; it leaves what a `Reveal` is already moving alone. While a pick types its line in, the page checks the finished text, so no
  error shows for a half-typed line. All of it is still with reduced motion. `e2e/games/motion.e2e.ts` measures it.
- **Popups open and close smoothly:** every games popup stays mounted and is opened with `open`; a popup's words are kept as
  they were while it closes (`useLatch` in `helpers.ts`), as clearing or replacing changes them at once.
- **Every popup opens out of its button (19 December 2026, owner: "all popups identical, opening from the button"):** every games
  dialog is `Popup` (`Popup.tsx`, never `DialogContent` itself): it grows from the place and size of the button just pressed to its
  own, and closes back into it if that button is still on screen (else it shrinks a little where it is). A press on a menu item or a
  dropdown option counts as a press on the menu's own button (the ⋯ menu's See it in the games opens from ⋯). A popup that opens by
  itself (the first-visit Details: `from="here"`) grows in where it is; so does the tour's card (`games-pop-here`), which also glides
  from step to step with its ring. One motion for all (`games-pop-in` 320ms, `games-pop-out` 220ms, in `games.css`); with less motion
  the site's plain fade. Tests: the popup tests at the end of `e2e/games/motion.e2e.ts` (measured at the first and last frame).
  **Except a yes or no question (20 December 2026, owner):** a popup that only asks (`Popup from="slide"`: Drop your changes?,
  Clear your questions for the new chapter?, Replace your questions with the example?, There are errors in the questions, Do you
  want to close this page?, No more ISC questions) does not grow out of its button: it rises a little and fades in, the site's
  own dialog motion (`overlay-modal-in`). Work popups (Your details, the flagged box, How it plays, See how it plays, the chapter
  picker, Set target) still open out of their button.
- **Questions and answers are never reworded.** Only a bullet or number before
  a label, Markdown bold around it, quotes or bold around a whole part, and
  extra spaces are removed.
- **The chatbot prompt is short and made for one chapter** on the list: it
  sends the chatbot to the rules at `https://www.shikshaq.in/games/instructions.md`
  (`INSTRUCTIONS_URL` in `prompt.ts`) and gives what that page can't know: the
  chapter's lines, its topics (fixed, already in use, or none given, in the
  page's own words) and a place for the teacher's material.
  `lib/games/prompt.test.ts` fails if the prompt, the page, the labels, limits,
  levels or examples drift from the checker. Change `prompt.ts`,
  `public/games/instructions.md`, `Guide.tsx` and `format.ts` together.
- **The rules page (the question-writing skill):** `public/games/instructions.md`, served at
  `/games/instructions.md` as plain text (`vercel.json` sets `text/plain`). One set of rules for any
  chatbot, for every way it is used: the copied prompt links to it, and teachers can paste it whole into
  ChatGPT, Gemini or Claude. Its top line has the date it was last updated and a version number (with any change, update both
  and add the change to the list in `docs/GAMES_SKILL_TEST_KIT.md`). Replies start with "Written with Shikshaq's
  question guide", the number of questions and the chapter, which shows the chatbot read the page, ends with an empty "End of instructions" heading
  that the copied prompt names as the end of the page, and covers when to use it, the 5 steps, a question-by-question check, long chapters over several replies,
  fixing rejected questions, and parts A (choosing questions), B (trimming answers) and C (good and bad
  examples with the page's messages). `prompt.test.ts` checks its limits, its worked example and every
  good block in part C against the checker. `docs/GAMES_SKILL_TEST_KIT.md` is the test to rerun in
  fresh chats after a change. The checker leaves out a chatbot's own sentences around its code block,
  so a whole reply can be pasted.
- **Dummy questions never run out (11 December 2026, dummy mode ONLY):** `createFakeGamesApi(..., endless)` is true only in
  `GamesDummy.tsx` (the tests keep the real rules). When the person's own board has nothing real left, Get questions makes "Dummy
  questions" batches (`DUMMY_BLOCKS` in `games-fake-api.ts`, 15 short questions such as "Dummy: unit differs", each tripping one
  note, the two "same answer" ones together, and "Dummy: made from memory" with its orange "Needs human review" note) in their board, class and subjects (in turn): without end for Class 9 and
  below, and four PER BOARD from Class 10 (`DUMMY_HIGH_MAX`), so the "No more" popup can be seen. A board taken with Go to gets its
  own four too, and once nothing real is left the popup offers a board for the class that still has some (CBSE, and ICSE up to
  Class 10 or ISC from Class 11), so Go to keeps working until every one is done, then "Try again later". (Before 11 December the
  other board got none, so it ran dry after a batch or two and no Go to was offered.)
  The live site never makes anything up. Tests: `games-fake-api.test.ts` ("dummy page only"), `getquestions.e2e.ts`.
- **Search on Approved and Rejected (19 December 2026, owner: "make it a small button"):** a small round Search button
  beside the tab's line opens a box; every word typed must be in the question, its answers or options, its chapter or topic,
  or the reason (case and accents ignored: `matchesSearch` in `rows.ts`, `search.test.ts`). Every chapter found is open;
  Escape or the cross closes it; another tab starts closed. Only the pages loaded so far are searched, and it says so.
  The box slides open out of the button and back into it (`games-search-open` in `games.css`, a `clip-path` from the button's
  circle; the button takes the focus back), and every place a word typed was found is highlighted in yellow, in the questions,
  answers, options, chapter names and reasons (`searchParts` in `rows.ts`, `Found`, `RowsTable`'s `mark`). Tests:
  `getquestions.e2e.ts` ("a small Search button"), `motion.e2e.ts` (the slide).
- **A row on its way out takes no second press (19 December 2026):** a quick double click on Approve used to decide the
  question twice, with two Undos (`leavingNow` in `act`).
- **Return all (11 December 2026):** in the "N batches to check" strip at the top of Waiting, one tap gives back EVERY batch the person
  holds (`release_claims`, which the live database already has), with no question asked (pressed Get questions by mistake, or not now).
  The batches are not remembered as skipped, so they can be given to them again. (It was a Return batch button on each batch for a day.)
  **It has an Undo (19 December 2026):** the batches leave the page at once but stay held until the Undo goes (its `kept`), so
  Undo brings the same batches back with no new database function. Get questions pressed meanwhile gives them back first, and
  leaving the page gives them back then.
- **Skip question (11 December 2026):** a small "Skip" after Approve and Reject on each waiting question (`aria-label` "Skip question";
  shown only when the database has `release_batch`, like Skip batch). The question is hidden from the person's batch (kept for the
  browser tab in `sessionStorage` `games.skippedQuestions`) and left out of everything: Approve all N, Reject all, the flagged box, the
  batch count. Nothing is stored on the server for one question: once a batch has nothing left but skipped questions, the page gives the
  batch back (`release_batch`) and puts it on the device's skip list, so the skipped questions go to someone else and Get questions comes
  back. Test: "Skip question ..." in `getquestions.e2e.ts`.
- **Batch header (11 December 2026):** one main action. The title is bigger; under it the board, class and subject chips, then Copy
  batch and Skip batch as small text buttons (`GHOST`); on the right Reject all (red text on a card, 5.3:1 in dark mode) and Approve all
  N (solid green, last). Each question's Skip is smaller still.
- **Holds: 5 minutes on the page, 2 minutes closed (11 December 2026):** the page renews every 45 seconds while it is open (hidden
  tabs included; `BEAT_MS`), and gives the batches back itself after 5 minutes with no click, key, scroll or touch (`IDLE_MS`), saying
  "Your batches went back". Closing or reloading no longer gives them back at once: the database lets a hold go 2 minutes after the
  last renewal, so a reload keeps them. That was run on 19 December 2026 (`my_waiting`,
  `claim_batches` and `claims_keepalive` with "15 minutes" changed to "2 minutes"), and `install.sql` and `live.sql` both say 2 minutes. Tests: `database.test.ts` (the lease test, at 2 minutes),
  `games-fake-api.test.ts`, `getquestions.e2e.ts` ("5 minutes").
- **Edit a waiting question (19 December 2026, owner):** on Approve questions each waiting question has a small "Edit" (`aria-label` "Edit
  question") after Skip. It opens the question's Q, A, Also, Fill and Wrong lines in a box (`EditQuestion.tsx`; Level and Source can't be
  changed there), checked as they are typed by the same `format`, `dbRefuses` and `doubts` as Write questions: a red error stops Save; amber
  problems (such as "No Fill: line", which a sent question may have) and the "Please check" notes show under it and go once fixed. Save sends `games.edit_question(id, question, answer, also,
  fill, wrong)` (returns nothing), which refuses anyone but the person holding the batch (or an admin) and any question no longer waiting.
  The table's own rules check the lengths, the counts and the Fill line (one message for a broken one); the function checks only what
  they don't (each option or other answer at most 100 characters, once, never the answer: a second message) and turns the table's
  duplicate refusal into "This chapter already has that question". It keeps the question as it was and as it became in
  `games.question_edits` (no id or index: one row per real change, read only by an admin in the SQL editor), and sets `games.questions.edited`. The question stays waiting, to be approved or rejected as usual,
  and shows "Edited" (and "Edited before it was decided" under Approved and Rejected). The words are changed only by a person on purpose and
  the old ones are kept, which the owner accepted against "never reworded". Needs part 1 of `games_pending.sql`: until it is run `hasEdit()`
  (probing `edit_question` with an empty id) hides the button. Dummy mode has it (`fake api` `editQuestion`). Writers have no page that shows
  edits. Tests: "Edit on Approve questions" in `database.test.ts`, `e2e/games/edit.e2e.ts`.
- **How it plays, per question (19 December 2026, owner):** every question on Approve questions (waiting, approved and rejected, edited
  ones with their new words) has a small "Games" button (`aria-label` "See it in the games"). It opens "How it plays"
  (`QuestionGames.tsx`): the question in each game it can go in, one after another (game tabs, "1 of 4", Back and Next game), playable,
  made by the real engine (`lib/games/one-question.ts`, `gamesOf`). Multiple choice and fill in the blank use the question alone; a
  crossword, word search or matching needs 3, so up to 5 others of its batch join and the puzzle is made again (24 seeds) until it holds
  this question, and the page says where it is ("This question is 5 Across."). The games it is left out of are listed under it with the
  reason (no Fill line, no Wrong options, letters, True or False, answer in the question, too few in its batch). The puzzles are made once
  per opening. No database change. Tests: `one-question.test.ts`, the last test of `e2e/games/edit.e2e.ts`.
- **Phone and laptop layout pass (19 December 2026):** the parts row (Approve, Write, Try the games, Team, Chapters) is one row on
  every screen, scrolling sideways on a phone with the part on screen scrolled into view (`partsRow` in `pages/Games.tsx`; the
  page itself never moves). Approve's Waiting, Approved and Rejected tabs and Details share one line (Details is its icon below `sm`,
  `aria-label` "Details"). A waiting question's buttons: on a phone Approve and Reject share the width, with Skip, Edit and Games on a
  line under them; from `sm` all on one line, lined up with the question and its notes (the row's `extra` has no extra indent there).
  How it plays keeps Back, "1 of 4" and Next game in a bar stuck to the bottom of the popup while a tall puzzle scrolls, and the popup
  is at most 92% of the visible screen height (`dvh`). Checked with screenshots at 390 by 844 and 1366 by 860, every part and popup.
- **Wide screens (19 December 2026, owner "use the horizontal space"):** from `lg` a question's buttons sit in a column on the right
  of its row, on the question's line (`RowsTable` `side`; Approve's `rowButtons`), and what opens under it (Reject's reason, Edit, a
  rejected question's reason) stays below (`extra`, `rowActions`). Below `lg` the buttons go under the notes as before. How it plays is
  up to `max-w-4xl` from `lg`.
  **Calmer the same day (owner: "this looks so bad"):** the first try (solid green and red pills with labelled Skip, Edit and Games on
  every row, and `auto` columns that moved from row to row) was replaced: from `lg` the row's columns have fixed widths (question,
  answer 14rem, level 4.5rem, buttons 16.5rem), so every row lines up; each question's Approve and Reject are soft (`approveSoft`,
  `rejectSoft` in `helpers.ts`: a light tint, solid under the pointer), the batch's Approve all staying the one solid button; and
  Skip, Edit and Games are icons only from `lg` (their names stay for screen readers and as the hover title). "Edited" is a line
  under the question. Checked at 1024, 1366 and 1600 wide, light and dark.
- **The ⋯ menu (19 December 2026, owner):** a waiting question has only Approve, Reject and a "⋯" button (`aria-label` "More options for
  this question") on every screen, phone included (Approve and Reject share the width there, ⋯ beside them). It opens a menu
  (`DropdownMenu`, not modal) with **Skip question** (when the database has `release_batch`), **Edit question** (when it has
  `edit_question`) and **See it in the games**; its focus is not handed back to ⋯ on closing, so the edit box keeps it. Approved and
  rejected questions keep Move to waiting and the small Games button. The buttons column from `lg` is 13rem. Tests open the menu
  (`more()` in `edit.e2e.ts`, the Skip question test in `getquestions.e2e.ts`).
- **How it plays opens with the usual slide (19 December 2026, owner):** it used to freeze the page for about 100 ms as it opened,
  which ate the start of the slide-up every popup has. Three causes, three fixes: the puzzles are made while the ⋯ menu is open or
  the Games button is hovered (`warmGames`, kept by the questions' words in `made`); the popup is opened through a small store of its
  own (`openGames`, `useSyncExternalStore`), so opening it no longer redraws Approve's whole list; and the puzzle itself is drawn
  just after the popup opens (`POP_MS` from `Popup.tsx`, "Making the puzzle…" meanwhile; at once with reduced motion), in a popup of fixed height
  (`min(90dvh, 46rem)`, Back and Next pinned to its bottom) so drawing it moves nothing. Measured with the browser's long-task
  record: 100 ms before, none after.
