-- The few questions that carry scanner junk (see 20261223120000_hod_desk_speed.sql). It must run by itself, not inside a
-- transaction: working out the answers takes about 25 seconds, and "concurrently" lets checkers keep saving meanwhile.
-- If it is ever interrupted: drop index if exists public.audit_questions_noise_idx; and run it again.
create index concurrently if not exists audit_questions_noise_idx on public.audit_questions (paper_id) where set_aside_at is null and public.question_has_noise(flag_reasons, body, instructions);
