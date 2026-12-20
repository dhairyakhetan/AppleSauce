# Old games SQL, kept for the record (11 and 19 December 2026)

Do not run these. They have all been run on the live database (19 December 2026); `../games_pending.sql` holds anything newer.

- `games_pending_run_20261219.sql`: the pending file as it was run on 19 December 2026 (Skip batch and the from-memory flag, holds
  of 2 minutes).
- `install_as_live_20261219.sql`: `install.sql` as at AppleSauce 84f83514 (19 December 2026), which is what the live database holds
  now. `database.test.ts` installs it and runs `games_pending.sql` on it, to prove the two together give exactly what a fresh
  `install.sql` gives.
- `install_as_live_20261207.sql`: `install.sql` as it was at Shikshaq commit 5be81d8 (7 December 2026), what the live database
  held until 19 December.
- `games_skip_and_memory.sql` (9 December) and `games_hold_2min.sql` (11 December): the two separate paste files, now merged.
