-- Shikshaq games: EVERYTHING the live database has not had yet. One file, run once.
-- The live database is as it was on 19 December 2026 (install.sql at AppleSauce 84f83514, kept as archive/install_as_live_20261219.sql):
-- the file run then is archive/games_pending_run_20261219.sql. Every games change to the database made since is added here (see the
-- list). Paste the whole file into the Supabase SQL editor and press Run.
-- Take a backup first: the games schema cannot be restored once changed.
-- Only the games schema is touched; no row is changed or removed. It runs as one transaction (all or nothing) and is safe to run twice.
-- The site works before it is run; once it is run, a reload switches everything on.
--
-- What is in it:
--   Nothing yet. There is nothing to run.
--
-- At the end it shows the check: every row should say ok.

begin;

commit;

-- The check: every row should say ok.
select 'nothing to run' as what, 'ok' as result;
