-- The AI trust counter and the Pipeline page, quick after a quiet spell too. Measured 24 Dec 2026.
--
-- After a minute or two without visitors the server is slow with every page of a table it has not touched lately, so
-- the first person to open a staff screen waits for the number of DIFFERENT pages it opens. Two steps opened nearly the
-- whole questions table (8,371 pages) to find a few rows:
--   * ai_trust_overall() looked for the 888 questions the AI decided. 8,371 pages before, 54 with this list.
--   * admin_pipeline_route() looked for "read by the swarm" inside each question's source. 4,452 pages before, 1,176 after.
-- First call after a quiet spell: 4.9 s for the counter and 1.9 s for the second step. Both lists together are 312 kB.
-- No function changes: the conditions below are written exactly as those functions write them.

create index if not exists audit_questions_ai_decided_idx
  on public.audit_questions (id) include (ai_decided_at)
  where ai_decision in ('pass', 'fix') and ai_decided_at is not null;

create index if not exists audit_questions_swarm_paper_idx
  on public.audit_questions (paper_id)
  where jsonb_exists(source, 'swarm');
