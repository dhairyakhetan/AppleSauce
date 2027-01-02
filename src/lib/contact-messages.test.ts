import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const rpc = vi.fn();
vi.mock('@/integrations/supabase/client', () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a) } }));
import { contactProblem, replyBy, replyHref, sendContactMessage } from './contact-messages-api';

const ADMIN = '00000000-0000-4000-8000-0000000000a1';
const SQL = readFileSync('supabase/migrations/20270102100000_contact_messages.sql', 'utf8').replace(/^\uFEFF/, '');
const M = { reason: 'teacher' as const, name: ' Priya ', contact: '98300 00001', message: ' Hello ' };

describe('what the contact form accepts and says', () => {
  beforeEach(() => rpc.mockReset());

  it('takes an email or a number we can reply to, and nothing else', () => {
    for (const ok of ['priya@example.com', '9830000001', '+91 98300 00001', '098300-00001']) expect(contactProblem(ok), ok).toBeUndefined();
    for (const bad of ['', 'hello', '12345', 'priya@', '1234567890123456']) expect(contactProblem(bad), bad).toBeTruthy();
    expect(replyBy('a@b.co')).toBe('by email');
    expect(replyBy('9830000001')).toBe('on WhatsApp');
  });

  it('says sent only when the database says yes', async () => {
    rpc.mockResolvedValueOnce({ data: true, error: null });
    expect(await sendContactMessage(M)).toEqual({ ok: true });
    expect(rpc).toHaveBeenCalledWith('contact_submit', { p_reason: 'teacher', p_name: 'Priya', p_contact: '98300 00001', p_message: 'Hello' });
    rpc.mockResolvedValueOnce({ data: null, error: null });
    expect(await sendContactMessage(M)).toEqual({ ok: false, why: null });
    rpc.mockResolvedValueOnce({ data: null, error: { code: 'PGRST202', message: 'Could not find the function' } });
    expect(await sendContactMessage(M)).toEqual({ ok: false, why: null });
    rpc.mockRejectedValueOnce(new Error('offline'));
    expect(await sendContactMessage(M)).toEqual({ ok: false, why: null });
    rpc.mockResolvedValueOnce({ data: null, error: { code: '54000', message: 'You have already sent 5 messages today.' } });
    expect(await sendContactMessage(M)).toEqual({ ok: false, why: 'You have already sent 5 messages today.' });
  });

  it('a reply opens the right chat or email', () => {
    expect(replyHref({ name: 'x', contact: '98300 00001' })).toBe('https://wa.me/919830000001');
    expect(replyHref({ name: 'x', contact: '+91 98300 00001' })).toBe('https://wa.me/919830000001');
    expect(replyHref({ name: 'x', contact: '098300 00001' })).toBe('https://wa.me/919830000001');
    expect(replyHref({ name: 'x', contact: 'a@b.co' })).toContain('mailto:a@b.co?');
  });

  it('the page keeps the address, the WhatsApp way out and the honest wording', () => {
    const page = readFileSync('src/pages/Contact.tsx', 'utf8');
    expect(page).toContain("getWhatsAppLink('8240980312')");
    expect(page).toContain('It did not send. Your message is still here.');
    expect(page).not.toContain('window.location.href = composeMailto');
    expect(readFileSync('src/lib/contact-draft.ts', 'utf8')).toContain("'ngo.aquaterra@gmail.com'");
  });
});

describe('the message store, on a real database', () => {
  let db: PGlite;
  const as = async (role: 'anon' | 'authenticated', uid: string | null, sql: string) => {
    await db.exec(`select set_config('test.uid', '${uid ?? ''}', false); set role ${role};`);
    try {
      return (await db.query<Record<string, unknown>>(sql)).rows;
    } finally {
      await db.exec('reset role');
    }
  };
  const code = async (p: Promise<unknown>) => p.then(() => 'ok', (e: { code?: string }) => e.code);
  const send = (contact: string, message: string, uid: string | null = null, reason = 'teacher') =>
    as(uid ? 'authenticated' : 'anon', uid, `select public.contact_submit('${reason}', 'Priya', '${contact}', '${message}') as ok`);
  const count = async () => (await db.query<{ n: number }>('select count(*)::int n from public.contact_messages')).rows[0].n;

  beforeAll(async () => {
    db = new PGlite();
    await db.exec(`
      create role anon nologin; create role authenticated nologin;
      create schema auth; grant usage on schema auth, public to anon, authenticated;
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
      create table public.profiles (id uuid primary key, full_name text); insert into public.profiles values ('${ADMIN}', 'Asha Admin');
      create function public.is_admin() returns boolean language sql stable as $$ select auth.uid() = '${ADMIN}'::uuid $$;
      alter default privileges in schema public grant all on tables to anon, authenticated;
      alter default privileges in schema public grant execute on functions to anon, authenticated;`);
    const out = await db.exec(SQL);
    expect(out[out.length - 1].rows.map((r) => (r as { result: string }).result)).toEqual(['ok', 'ok', 'ok']);
    await db.exec(SQL); // run twice, nothing breaks
  }, 120_000);
  afterEach(async () => { await db.exec('truncate public.contact_messages'); });

  it('a visitor can send, and the same message twice is kept once', async () => {
    expect(await send('98300 00001', 'Hello')).toEqual([{ ok: true }]);
    expect(await send('+91 9830000001', 'Hello')).toEqual([{ ok: true }]);
    expect(await count()).toBe(1);
  });

  it('refuses what we could not reply to', async () => {
    for (const c of ['', 'hello', '12345', 'a@b']) expect(await code(send(c, 'x')), c).toBe('22023');
    expect(await code(send('9830000001', '  '))).toBe('22023');
    expect(await code(send('9830000001', 'x', null, 'spam'))).toBe('22023');
    expect(await count()).toBe(0);
  });

  it('five a day from one number, written any way, or from one account; others still get through', async () => {
    for (const [i, c] of ['9830000001', '+919830000001', '09830000001', '98300-00001', '98300 00001'].entries()) await send(c, `m${i}`);
    expect(await code(send('9830000001', 'six'))).toBe('54000');
    expect(await code(send('9830000002', 'other person'))).toBe('ok');
    const uid = '00000000-0000-4000-8000-0000000000b1';
    for (let i = 0; i < 5; i++) await send(`983000010${i}`, `acc${i}`, uid);
    expect(await code(send('9830000999', 'same account', uid))).toBe('54000');
  });

  it('two hundred a day in all', async () => {
    await db.exec(`insert into public.contact_messages (reason, name, contact, sender_key, message)
      select 'paper', 'x', '9830000000', 'k' || g, 'm' from generate_series(1, 200) g`);
    expect(await code(send('9830000003', 'late'))).toBe('54000');
  });

  it('only an admin reads, counts or settles messages, and nobody reads the table', async () => {
    await send('9830000001', 'Hello');
    const id = (await db.query<{ id: string }>('select id from public.contact_messages')).rows[0].id;
    const calls = ['select public.admin_contact_messages()', 'select public.admin_contact_waiting()', `select public.admin_contact_done('${id}', true)`];
    for (const q of [...calls, 'select * from public.contact_messages', 'delete from public.contact_messages']) {
      expect(await code(as('anon', null, q)), q).toBe('42501');
      expect(await code(as('authenticated', '00000000-0000-4000-8000-0000000000b1', q)), q).toBe('42501');
    }
    expect((await as('authenticated', ADMIN, 'select public.admin_contact_waiting() n'))[0].n).toBe(1);
    await as('authenticated', ADMIN, `select public.admin_contact_done('${id}', true)`);
    expect((await as('authenticated', ADMIN, 'select public.admin_contact_waiting() n'))[0].n).toBe(0);
    const done = (await as('authenticated', ADMIN, 'select public.admin_contact_messages(false) r'))[0].r as { total: number; rows: Record<string, unknown>[] };
    expect(done.total).toBe(1);
    expect(done.rows[0]).toMatchObject({ contact: '9830000001', done_by_name: 'Asha Admin' });
    expect(done.rows[0]).not.toHaveProperty('sender_key');
    await as('authenticated', ADMIN, `select public.admin_contact_done('${id}', false)`);
    expect((await as('authenticated', ADMIN, 'select public.admin_contact_waiting() n'))[0].n).toBe(1);
  });
});
