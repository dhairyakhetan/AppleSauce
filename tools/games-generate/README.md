# Question tools for /games

Everything here runs on your own computer (or a cloud session), never on the site. It has its own `package.json`, so the
Anthropic SDK is not a dependency of the site. Run `npm install` in this folder once, from the top of the repository use
`npx tsx tools/games-generate/<file>.ts`.

| File | What it does | Needs |
|---|---|---|
| `check.ts` | Checks a question file with the site's own rules. Errors say what to change; notes are for the HoD. Exit 1 on errors. | nothing |
| `generate.ts` | Asks Claude (Haiku, Sonnet or Opus) for a chapter's questions, checks them, sends the problems back for up to 3 fixes, drops what is still wrong, saves `games-questions/<ChapterId>.txt`. `--dry` spends nothing. | `ANTHROPIC_API_KEY` (API credits, not the plan) |
| `make-bot-key.ts` | Makes the bot's key and its hash. The hash goes in the SQL file; the key stays only in `GAMES_BOT_KEY`. | nothing |
| `send.ts` | Sends the checked files in `games-questions/` through the bot door; they land in Waiting for HoDs. A dry run unless `--yes`; `--first 1 --yes` sends one question as a test. Files with errors are never sent; unchanged files already sent are skipped. | `GAMES_BOT_KEY`, the project address and public key (`.env` has them), and the bot door installed (`supabase/games/PASTE_IN_SUPABASE_SQL_EDITOR_bot_door.sql`) |
| `WRITER_PROMPT.md` | The prompt for **Sir Quiz-a-Lot**, to paste into any Claude session (your computer, cloud or chat) with the chapter attached after it. It reads the rules, writes and checks the files with no API key, asks if no chapter is attached, and sends only if told to. | nothing |

Shared code: `loop.ts` (the write, check and fix loop), `sender.ts` (files to the door), `list.ts` (the chapter list).
Tests (`npx vitest run tools/games-generate`) use a fake model and the real door on an in-memory Postgres.

**The usual order:** a cloud session or `generate.ts` writes the files, `check.ts` passes them, then once the door is
installed, `send.ts --first 1 --yes` as a test and `send.ts --yes` for the rest.
