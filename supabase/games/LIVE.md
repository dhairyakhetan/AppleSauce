# What the live database holds, and what it still needs

Three files, nothing else:

| File | What it is |
|---|---|
| `install.sql` | the whole database as the code expects it now (a fresh install) |
| `live.sql` | `install.sql` as it was the last time SQL was run on the live database |
| `games_pending.sql` | the one file still to be run: `live.sql` plus this makes `install.sql` |

## Last run and last merge (keep this table up to date)

| | When | Which AppleSauce commit |
|---|---|---|
| SQL last run on the live database (owner) | 25 December 2026 | `335f882` = `live.sql` |
| Last games merge into `kushalsethia/Shikshaq` | 20 December 2026, their pull request 174 | `2cf9f4b` |

Checked 28 December 2026: their later pull requests up to 183 are their own work, not a merge from here.

Checked on the live database 2 January 2027: it has everything in `games_pending.sql` **except `bank_page`**. The faster lists
(`target_counts`, the two indexes, the new `catalog`, `admin_list`, `target` and `leaderboard`) were run that day as one stand-alone
file on the owner's yes. `games_pending.sql` can still be run as it is. To undo the faster lists: `UNDO_games_faster_lists.sql` in the
papers folder, `archive\games-lists-before-20270102`.

See what changed since either one:

    git log --oneline 335f882..HEAD -- supabase/games/install.sql src/components/games src/lib/games
    git diff 335f882 HEAD -- supabase/games/install.sql

## Changing the database

1. Change `install.sql`, and put the same change in `games_pending.sql` (one transaction, safe to run twice, games schema only,
   no row changed, its checks inside the transaction so a failed one keeps nothing). Never a second paste file.
2. `npx vitest run src/lib/games/database.test.ts`: it fails if `live.sql` + `games_pending.sql` is not exactly `install.sql`.
3. Send the owner `games_pending.sql`. It answers "games_pending: ok" when it has worked.

## When the owner says it has been run

1. Copy `install.sql` (as it was in the file that was run) over `live.sql`.
2. Replace `games_pending.sql` with the one line `-- Nothing waiting.`
3. Put the date and commit in the table above. After a merge into `kushalsethia/Shikshaq`, update its row too.
