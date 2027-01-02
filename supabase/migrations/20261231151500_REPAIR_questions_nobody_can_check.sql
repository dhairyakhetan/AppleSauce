-- Shikshaq: REPAIR, FOR THE OWNER TO RUN. Moves stuck questions from the student pile to the HOD (31 Dec 2026).
-- Paste this whole file into the Supabase SQL editor and press Run. Then read the lines at the bottom.
--
-- !! THIS ONE CHANGES REAL PAPERS (which pile a question is in, nothing else). Claude has not run it. !!
--
-- WHEN: after 20261231150200_send_back_only_what_students_can_check.sql, which stops new questions from getting stuck.
-- If the page-finding job is still going to be run on these papers, run that first: a question whose page is found goes
-- to a checker by itself, and this file then leaves it alone.
--
-- WHY: papers that an HOD sent back to checking hold questions no checker can be shown, because the picture of their
-- page is missing. Checkers are never given them, and HODs are told they are "still with the student checkers".
--
-- WHAT THIS DOES: each such question moves to Needs you, where an HOD can pass, fix or leave it out. Only questions that
-- an HOD sent back before, that are still open, on a pipeline paper that is not on the site. Each move gets a line in the
-- history. No words, marks, options, pictures or passes are changed, and nothing goes live. Run twice it moves nothing
-- the second time.
--
-- UNDO: run the block at the very bottom (inside the comment). It puts back every question this file moved that is still open
-- and still with the HOD.

begin;

insert into public.log_action_catalog (action, kind, meaning) values
  ('repair_to_hod', 'system', 'A question no checker could be shown was moved to the HOD, because the picture of its page is missing')
on conflict (action) do nothing;

with stuck as (
  select q.id, q.paper_id
    from public.audit_questions q
    join public.audit_papers ap on ap.id = q.paper_id
   where q.kind = 'question' and q.review_bucket = 'kid'
     and not q.question_passed and q.set_aside_at is null and q.live_bank_question_id is null
     and ap.source = 'new_ocr' and ap.live_bank_paper_id is null and ap.approval_state is null
     and public.checker_question_servable(q) is not true
     and exists (select 1 from public.audit_review_log l
                  where l.question_id = q.id and l.action in ('hod_reopen_for_checking', 'hod_send_back', 'hod_send_back_cleared'))
   for update of q
), moved as (
  update public.audit_questions q set review_bucket = 'admin', locked_by = null, locked_until = null
    from stuck s where q.id = s.id
  returning q.id, q.paper_id
)
insert into public.audit_review_log (reviewer_id, actor_user_id, paper_id, question_id, action, field, before, after, note)
select null, null, m.paper_id, m.id, 'repair_to_hod', 'review_bucket', to_jsonb('kid'::text), to_jsonb('admin'::text),
       'No checker could be shown this question, so it came to the HOD.'
  from moved m;

commit;

select 'questions moved to the HOD so far' as what, count(*)::text as result from public.audit_review_log where action = 'repair_to_hod' and undone_at is null
union all
select 'papers they are on', count(distinct paper_id)::text from public.audit_review_log where action = 'repair_to_hod' and undone_at is null
union all
select 'sent back and still stuck (should be 0)', count(*)::text
  from public.audit_questions q join public.audit_papers ap on ap.id = q.paper_id
 where q.kind = 'question' and q.review_bucket = 'kid' and not q.question_passed and q.set_aside_at is null
   and q.live_bank_question_id is null and ap.source = 'new_ocr' and ap.live_bank_paper_id is null and ap.approval_state is null
   and public.checker_question_servable(q) is not true
   and exists (select 1 from public.audit_review_log l
                where l.question_id = q.id and l.action in ('hod_reopen_for_checking', 'hod_send_back', 'hod_send_back_cleared'));

/* UNDO (run only this part):
with back as (
  update public.audit_questions q set review_bucket = 'kid'
   where q.review_bucket = 'admin' and not q.question_passed and q.set_aside_at is null
     and (select l.action from public.audit_review_log l
           where l.question_id = q.id and l.undone_at is null order by l.at desc, l.id desc limit 1) = 'repair_to_hod'
  returning q.id
)
update public.audit_review_log l set undone_at = now() from back b
 where l.question_id = b.id and l.action = 'repair_to_hod' and l.undone_at is null;
*/
