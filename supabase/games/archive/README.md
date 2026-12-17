# Old games SQL, kept for the record (11 December 2026)

Do not run these. Everything in them is in `../games_pending.sql`, the one file the live database still needs.

- `install_as_live_20261207.sql`: `install.sql` as it was at Shikshaq commit 5be81d8 (7 December 2026), which is what the live
  database holds. `database.test.ts` installs it and runs `games_pending.sql` on it, to prove the two together give exactly what a
  fresh `install.sql` gives.
- `games_skip_and_memory.sql` (9 December) and `games_hold_2min.sql` (11 December): the two separate paste files, now merged.
