/**
 * The bot door (supabase/games/PASTE_IN_SUPABASE_SQL_EDITOR_bot_door.sql), run on top of the games schema in an empty
 * in-memory Postgres (PGlite) with Supabase's roles stubbed: the placeholder stops it, the dry run keeps nothing, a
 * script with only the public key can send questions to Waiting with a key, a wrong or turned-off key is refused, the
 * daily limit, and that nothing else is open to a signed-out visitor. Nothing here touches a real database.
 */
import { PGlite } from '@electric-sql/pglite';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';

type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any
type Result = { rows?: Json[]; error?: string };

const INSTALL = readFileSync('supabase/games/install.sql', 'utf8');
const DOOR = readFileSync('supabase/games/PASTE_IN_SUPABASE_SQL_EDITOR_bot_door.sql', 'utf8');
const KEY = 'gk_test_0123456789abcdefghijklmnopqrstuvwxyz';
const HASH = createHash('sha256').update(KEY).digest('hex');
const door = (dryRun = 'no', hash = HASH) =>
  DOOR.replace("'games_bot.dry_run', 'yes'", `'games_bot.dry_run', '${dryRun}'`).replace('PASTE_THE_64_LETTER_HASH_HERE', hash);

async function supabaseLike() {
  const d = new PGlite();
  await d.exec(`
    create role anon nologin; create role authenticated nologin; create role service_role nologin;
    create schema auth;
    create function auth.jwt() returns jsonb language sql stable as $$ select nullif(current_setting('request.jwt.claims', true), '')::jsonb $$;
    create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt() ->> 'sub')::uuid $$;
    grant usage on schema auth to anon, authenticated;
    create table public.profiles (id uuid primary key, full_name text);`);
  return d;
}
async function failure(on: PGlite, script: string): Promise<string> {
  try { await on.exec(script); return 'it worked'; } catch (e) { return (e as Error).message; } finally { await on.exec('rollback'); }
}
const db = await supabaseLike();
const asAnon = async (sql: string, params?: unknown[]): Promise<Result> => {
  await db.exec(`set role anon; select set_config('request.jwt.claims', '', false);`);
  try { return { rows: (await db.query<Json>(sql, params)).rows }; } catch (e) { return { error: (e as Error).message }; } finally { await db.exec('reset role'); }
};
const admin = async (sql: string) => (await db.query<Json>(sql)).rows;
const Q = (question: string, answer: string, x: object = {}) => ({
  chapter_id: 'CBSE10SCI01', topic_id: 'CBSE10SCI01T01', board: 'CBSE', class: 10, subject: 'Science', chapter_no: 1,
  chapter: 'Chemical Reactions', topic_no: 1, topic: 'Equations', question, answer, difficulty: null, ...x,
});
const bot = (key: string, qs: unknown[]) => asAnon('select games.bot_submit_batch($1, $2::jsonb) r', [key, JSON.stringify(qs)]);

beforeAll(async () => {
  await db.exec(INSTALL.replace("'games_install.moderator', 'dhairyaplayz97@gmail.com'", "'games_install.moderator', 'mod@x.in'").replace("'games_install.dry_run', 'yes'", "'games_install.dry_run', 'no'"));
  await admin('delete from games.chapters');
  await admin(`insert into games.chapters (chapter_id, board, class, subject, chapter_no, name) values ('CBSE10SCI01', 'CBSE', 10, 'Science', 1, 'Chemical Reactions')`);
  await admin(`insert into games.topics (topic_id, chapter_id, topic_no, name) values ('CBSE10SCI01T01', 'CBSE10SCI01', 1, 'Equations')`);
  await admin(`insert into games.team (email, role) values ('ann@x.in', 'member')`);
}, 60_000);

describe('installing the door', () => {
  it('as committed it stops at the placeholder, keeping nothing', async () => {
    const fresh = await supabaseLike();
    await fresh.exec(INSTALL.replace("'games_install.moderator', 'dhairyaplayz97@gmail.com'", "'games_install.moderator', 'mod@x.in'").replace("'games_install.dry_run', 'yes'", "'games_install.dry_run', 'no'"));
    expect(DOOR).toContain("select set_config('games_bot.dry_run', 'yes', true);");
    expect(await failure(fresh, DOOR)).toMatch(/Put the key's 64-letter hash on the KEY HASH line/);
    expect((await fresh.query<Json>(`select to_regclass('games.bots') t`)).rows[0].t).toBeNull();
  }, 120_000);

  it('a dry run with a hash passes and keeps nothing', async () => {
    const fresh = await supabaseLike();
    await fresh.exec(INSTALL.replace("'games_install.moderator', 'dhairyaplayz97@gmail.com'", "'games_install.moderator', 'mod@x.in'").replace("'games_install.dry_run', 'yes'", "'games_install.dry_run', 'no'"));
    expect(await failure(fresh, door('yes'))).toMatch(/^Dry run passed: everything worked and nothing outside the bot door would change/);
    expect((await fresh.query<Json>(`select to_regclass('games.bots') t`)).rows[0].t).toBeNull();
    expect((await fresh.query<Json>(`select has_function_privilege('anon', 'games.my_role()', 'EXECUTE') a`)).rows[0].a).toBe(false);
  }, 120_000);

  it('installs, and ends with the check saying ok', async () => {
    const out = await db.exec(door('no'));
    const last = out[out.length - 1].rows[0];
    expect(last).toEqual({ check: 'ok', bots: 1, door_open: true, normal_door_still_closed: true });
  });

  it('inside, the checks and saving are games.submit_batch\'s own, line for line', async () => {
    const body = async (name: string) => {
      const src = (await admin(`select prosrc from pg_proc where pronamespace = 'games'::regnamespace and proname = '${name}'`))[0].prosrc as string;
      return src.slice(src.indexOf("if jsonb_typeof(questions) is distinct from 'array'"));
    };
    expect(await body('_submit_core')).toBe(await body('submit_batch'));
  });
});

describe('sending with the key', () => {
  it('a script with only the public key sends questions to Waiting, under the bot\'s name', async () => {
    const r = await bot(KEY, [Q('Substance that speeds up a reaction', 'Catalyst'), Q('Gas given off when zinc meets acid', 'Hydrogen')]);
    expect(r.error).toBeUndefined();
    expect(r.rows![0].r).toMatchObject({ sent: 2, already: 0, sent_back: 0 });
    const rows = await admin(`select q.status, b.teacher, b.teacher_email from games.questions q join games.batches b using (batch_id) order by q.question_id`);
    expect(rows).toEqual([
      { status: 'pending', teacher: 'Sir Quiz-a-Lot', teacher_email: 'bot:sir-quiz-a-lot' },
      { status: 'pending', teacher: 'Sir Quiz-a-Lot', teacher_email: 'bot:sir-quiz-a-lot' },
    ]);
  });

  it('the same question again is already there, and a chapter that is not on the list is refused', async () => {
    const again = await bot(KEY, [Q('Substance that speeds up a reaction', 'Catalyst')]);
    expect(again.rows![0].r).toMatchObject({ sent: 0, already: 1 });
    const off = await bot(KEY, [Q('x question here', 'Y', { chapter_id: 'CBSE10SCI09', chapter_no: 9, chapter: 'Nope' })]);
    expect(off.error).toMatch(/isn't on the list of chapters/);
  });

  it('a wrong key, no key, or a turned-off bot is refused', async () => {
    expect((await bot('gk_wrong', [Q('A question that is fine', 'Fine')])).error).toMatch(/That key isn't valid/);
    expect((await asAnon('select games.bot_submit_batch(null, $1::jsonb)', [JSON.stringify([Q('A question that is fine', 'Fine')])])).error).toMatch(/That key isn't valid/);
    await admin(`update games.bots set active = false`);
    expect((await bot(KEY, [Q('A question that is fine', 'Fine')])).error).toMatch(/turned off/);
    await admin(`update games.bots set active = true`);
    expect((await bot(KEY, [Q('Another question that is fine', 'Fine')])).error).toBeUndefined();
  }, 30_000);

  it('the daily limit refuses a send that would pass it, keeping nothing of it', async () => {
    const used = Number((await admin(`select count(*)::int n from games.questions`))[0].n);
    await admin(`update games.bots set daily_cap = ${used + 2}`);
    const over = await bot(KEY, [Q('Limit question one here', 'One'), Q('Limit question two here', 'Two'), Q('Limit question three here', 'Three')]);
    expect(over.error).toMatch(/limit is \d+ questions a day/);
    expect(Number((await admin(`select count(*)::int n from games.questions`))[0].n)).toBe(used);
    expect((await bot(KEY, [Q('Limit question one here', 'One'), Q('Limit question two here', 'Two')])).error).toBeUndefined();
    expect((await bot(KEY, [Q('Limit question four here', 'Four')])).error).toMatch(/limit is/);
  });
});

describe('what a signed-out visitor can reach', () => {
  it('only the door: no other function, no table, and not the inner function', async () => {
    for (const call of ['games.my_role()', 'games.catalog()', 'games.bank()', 'games.waiting_count()', 'games.submit_batch(\'[]\'::jsonb)', 'games._submit_core(\'a\', \'b\', \'[]\'::jsonb)']) {
      expect((await asAnon(`select ${call}`)).error, call).toMatch(/permission denied/);
    }
    for (const table of ['games.bots', 'games.questions', 'games.batches', 'games.team']) {
      expect((await asAnon(`select * from ${table}`)).error, table).toMatch(/permission denied/);
    }
    // and the key's hash isn't readable by signed-in people either
    await db.exec(`set role authenticated`);
    await expect(db.query('select * from games.bots')).rejects.toThrow(/permission denied/);
    await db.exec('reset role');
  });
});
