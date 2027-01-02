/**
 * The games schema (supabase/games/install.sql), run on an empty in-memory Postgres (PGlite) with Supabase's sign-in
 * stubbed: installing it (the dry run, the moderator line, the check that nothing outside `games` changes), who can call
 * what, how the sign-in counts, the fixed list of chapters and topics, sending, numbering, duplicates, rejecting,
 * approving and the team. Nothing here touches a real database. The tests in a file run in order and build on each other.
 */
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ALL_BOARDS, SUBJECTS } from './details';
import {
  addChapter, addTopic, changeCount, chaptersOf, deleteTopic, draftOf, readBulk, renameChapter, renameTopic, renumberChapter, renumberTopic, setOpen, toSave,
} from './list-draft';

type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any
type Result = { rows?: Json[]; error?: string };

const SQL = readFileSync('supabase/games/install.sql', 'utf8');
/** The moderator's email, as committed. */
const MODERATOR = 'dhairyaplayz97@gmail.com';
/** The script with a moderator and the dry run switched off, as it is run for real. */
const installable = (moderator = 'mod@x.in', dryRun = 'no') =>
  SQL.replace(`'games_install.moderator', '${MODERATOR}'`, `'games_install.moderator', '${moderator}'`).replace("'games_install.dry_run', 'yes'", `'games_install.dry_run', '${dryRun}'`);

/** An empty Postgres with what Supabase provides: the roles, and auth.uid() and auth.jwt() reading the token. */
async function supabaseLike() {
  const db = new PGlite();
  await db.exec(`
    create role anon nologin; create role authenticated nologin; create role service_role nologin;
    create schema auth;
    create function auth.jwt() returns jsonb language sql stable as $$ select nullif(current_setting('request.jwt.claims', true), '')::jsonb $$;
    create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt() ->> 'sub')::uuid $$;
    grant usage on schema auth to anon, authenticated;
    create table public.profiles (id uuid primary key, full_name text);`);
  return db;
}

const db = await supabaseLike();
const ids: Record<string, string> = {};

/** How the session was signed in: Google, an email link, a password, or another OAuth provider. */
type Via = 'google' | 'link' | 'password' | 'github';
/** A signed-in person's token, as Supabase gives it. `providers` defaults to what that sign-in would leave. */
function claims(email: string, { via = 'google', name, providers, phone = '' }: { via?: Via; name?: string | null; providers?: string[]; phone?: string } = {}) {
  ids[email] ??= `00000000-0000-0000-0000-${String(Object.keys(ids).length + 1).padStart(12, '0')}`;
  const method = { google: 'oauth', github: 'oauth', link: 'otp', password: 'password' }[via];
  return {
    sub: ids[email], email, phone, role: 'authenticated', aal: 'aal1',
    amr: [{ method, timestamp: 1_791_756_427 }],
    app_metadata: { provider: via === 'link' || via === 'password' ? 'email' : via, providers: providers ?? [via === 'link' || via === 'password' ? 'email' : via] },
    user_metadata: name === null ? {} : { full_name: name ?? email.split('@')[0] },
  };
}
type Opts = Parameters<typeof claims>[1];
async function run(on: PGlite, role: 'anon' | 'authenticated', pass: object | null, sql: string, params?: unknown[]): Promise<Result> {
  await on.exec(`set role ${role}; select set_config('request.jwt.claims', '${pass ? JSON.stringify(pass).replace(/'/g, "''") : ''}', false);`);
  try {
    return { rows: (await on.query<Json>(sql, params)).rows };
  } catch (e) {
    return { error: (e as Error).message };
  } finally {
    await on.exec('reset role');
  }
}
const anon = (sql: string) => run(db, 'anon', null, sql);
const as = (email: string, sql: string, params?: unknown[], opts?: Opts) => run(db, 'authenticated', claims(email, opts), sql, params);
/** The value a call returns; fails the test if the call fails. */
async function value(email: string, sql: string, params?: unknown[], opts?: Opts) {
  const r = await as(email, sql, params, opts);
  expect(r.error, sql).toBeUndefined();
  return Object.values(r.rows![0])[0] as Json;
}
const admin = async (sql: string, params?: unknown[]) => (await db.query<Json>(sql, params)).rows;
/** As the database owner, catching a refusal. */
const adminTry = async (sql: string): Promise<Result> => {
  try { return { rows: (await db.query<Json>(sql)).rows }; } catch (e) { return { error: (e as Error).message }; }
};
const refused = (r: Result, why: RegExp) => expect(r.error ?? 'it was allowed').toMatch(why);
/** Runs a script that should fail, ends its transaction, and gives the error. */
async function failure(on: PGlite, script: string): Promise<string> {
  try {
    await on.exec(script);
    return 'it worked';
  } catch (e) {
    return (e as Error).message;
  } finally {
    await on.exec('rollback');
  }
}
const schemas = async (on: PGlite) => (await on.query<Json>(`select count(*)::int n from pg_namespace where nspname = 'games'`)).rows[0].n;
const count = async (sql: string) => (await admin(`select count(*)::int n from ${sql}`))[0].n as number;

const Q = (question: string, answer: string, x: object = {}) => ({
  chapter_id: 'CBSE10SCI01', topic_id: 'CBSE10SCI01T01', board: 'CBSE', class: 10, subject: 'Science', chapter_no: 1,
  chapter: 'Chemical Reactions', topic_no: 1, topic: 'Equations', question, answer, difficulty: null, ...x,
});
const send = (email: string, qs: unknown, opts?: Opts) => as(email, 'select games.submit_batch($1::jsonb) r', [JSON.stringify(qs)], opts);
const sent = (email: string, qs: unknown, opts?: Opts) => value(email, 'select games.submit_batch($1::jsonb)', [JSON.stringify(qs)], opts);
const decide = (email: string, list: string[], status: string, reason = '') => as(email, 'select games.hod_set_status($1::text[], $2, $3) r', [list, status, reason]);

beforeAll(async () => {
  await db.exec(installable());
  await admin(`insert into games.team (email, role) values ('hod@x.in', 'hod'), ('ann@x.in', 'member'), ('ben@x.in', 'member'),
    ('fay@x.in', 'member'), ('dan@x.in', 'member'), ('eve@x.in', 'member'), ('zed@x.in', 'member'), ('noname@x.in', 'member'),
    ('long@x.in', 'member'), ('bulk@x.in', 'member')`);
  // a small list of chapters and topics of its own, in place of the starting list
  await admin('delete from games.chapters');
  await admin(`insert into games.chapters (chapter_id, board, class, subject, chapter_no, name) values
    ('CBSE10SCI01', 'CBSE', 10, 'Science', 1, 'Chemical Reactions'), ('CBSE10SCI02', 'CBSE', 10, 'Science', 2, 'Acids, Bases and Salts'),
    ('MH10SCI01', 'Maharashtra State Board', 10, 'Science', 1, 'Gravitation'), ('CBSE10ROB01', 'CBSE', 10, 'Robotics', 1, 'Sensors')`);
  await admin(`insert into games.topics (topic_id, chapter_id, topic_no, name) select 'CBSE10SCI01T' || lpad(n::text, 2, '0'), 'CBSE10SCI01', n,
    case n when 1 then 'Equations' else 'Topic ' || n end from generate_series(1, 5) n`);
  await admin(`insert into games.topics (topic_id, chapter_id, topic_no, name) values ('CBSE10SCI02T01', 'CBSE10SCI02', 1, 'Equations')`);
}, 60_000);

describe('installing it', () => {
  it('as committed, it is a dry run with the moderator filled in, keeping nothing', async () => {
    expect(SQL).toContain(`select set_config('games_install.moderator', '${MODERATOR}', true);`);
    const fresh = await supabaseLike();
    expect(await failure(fresh, SQL)).toMatch(/^Dry run passed: everything worked \(with 564 chapters on the list\)/);
    expect(await schemas(fresh)).toBe(0);
  }, 60_000);

  it('stops, keeping nothing, if the moderator line is not an email', async () => {
    const fresh = await supabaseLike();
    expect(await failure(fresh, installable('not an email'))).toMatch(/Put the moderator's Google email on the MODERATOR line/);
    expect(await schemas(fresh)).toBe(0);
  }, 60_000);

  it('the dry run does everything, then undoes it', async () => {
    const fresh = await supabaseLike();
    expect(await failure(fresh, installable('mod@x.in', 'yes'))).toMatch(/Dry run passed/);
    expect(await schemas(fresh)).toBe(0);
  }, 60_000);

  it('stops, keeping nothing, if anything outside games would change', async () => {
    for (const sneak of [
      `create function public.sneaky() returns int language sql as 'select 1';`,
      `grant select on public.profiles to anon;`,
      `create policy sneaky on public.profiles for select using (true);`,
      `alter default privileges grant execute on functions to anon;`,
      `create trigger sneaky after insert on public.profiles for each row execute function games.sync_question_bank();`,
    ]) {
      const fresh = await supabaseLike();
      const script = installable().replace('-- ---------------------------------------------------------------- checks', `${sneak}\n-- -------- checks`);
      expect(await failure(fresh, script), sneak).toMatch(/Stopped: this would change something outside the games schema/);
      expect(await schemas(fresh), sneak).toBe(0);
    }
  }, 60_000);

  it('stops, keeping nothing, if a row of the starting list is wrong', async () => {
    const row = "('ISC', 12, 'Biology', 13, 'Biodiversity and Conservation');";
    for (const [bad, why] of [
      [row.replace('Biology', 'Biologyy'), /^The subject "Biologyy" isn't on the site's list\.$/],
      [row.replace('13', '12'), /^Chapter 12 \(ISC class 12 Biology\) is already "/],
      [row.replace('13', '0'), /^The chapter number "0" isn't a number from 1 to 99\.$/],
      [`${row.slice(0, -1)},\n  ${row}`, /^Stopped: the starting list has 565 rows but 564 different chapters, so a chapter is on it twice\./],
    ] as const) {
      expect(SQL).toContain(row);
      const fresh = await supabaseLike();
      expect(await failure(fresh, installable().replace(row, bad)), bad).toMatch(why);
      expect(await schemas(fresh)).toBe(0);
    }
  }, 60_000);

  /* games_pending.sql is what the live database has not had yet: supabase/games/live.sql (what it holds now) plus it must
     make exactly what install.sql makes. See supabase/games/LIVE.md. */
  const pending = () => readFileSync('supabase/games/games_pending.sql', 'utf8');
  const liveDb = async () => {
    const d = await supabaseLike();
    await d.exec(readFileSync('supabase/games/live.sql', 'utf8')
      .replace(`'games_install.moderator', '${MODERATOR}'`, "'games_install.moderator', 'mod@x.in'").replace("'games_install.dry_run', 'yes'", "'games_install.dry_run', 'no'"));
    return d;
  };
  const read = async (d: PGlite, sql: string) => (await d.query<Json>(sql)).rows;
  /** Everything outside the games schema, which games_pending.sql must never touch. */
  const outside = (d: PGlite) => read(d, `select n.nspname || '.' || p.proname || ' ' || coalesce(p.proacl::text, '') as x from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname not in ('games', 'pg_catalog', 'information_schema')
    union all select n.nspname || '.' || c.relname || ' ' || c.relkind::text || coalesce(c.relacl::text, '') from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname not in ('games', 'pg_catalog', 'information_schema', 'pg_toast') order by 1`);
  const newThings = (d: PGlite) => read(d, `select to_regclass('games.day_limit') is not null or to_regclass('games.member_target') is not null or to_regprocedure('games.leaderboard()') is not null as made`);

  it('games_pending.sql takes the live database to exactly what install.sql makes, keeps every row, and can be run again', async () => {
    const live = await liveDb();
    await live.exec(`insert into games.team (email, role) values ('kept@x.in', 'member');
      insert into games.target (unit, amount, period, starts_at, ends_at) values ('batches', 6, 'week', now(), now() + interval '7 days')`);
    const rows = () => read(live, `select (select jsonb_agg(to_jsonb(t) order by t.email) from games.team t) as team, (select jsonb_agg(to_jsonb(g)) from games.target g) as target,
      (select count(*)::int from games.chapters) as chapters, (select count(*)::int from games.topics) as topics`);
    const [before, beforeOutside] = [await rows(), await outside(live)];
    if (pending().includes('begin;')) {
      // what the SQL editor shows is the last statement's answer; the second run shows it is safe to run again
      for (let run = 0; run < 2; run++) expect((await live.exec(pending())).at(-1)?.rows).toEqual([{ result: 'games_pending: ok' }]);
    }
    expect(await rows()).toEqual(before);
    expect(await outside(live)).toEqual(beforeOutside);
    // the same functions (comments aside: the pending file leaves them out), columns, row level security and permissions
    const fresh = await supabaseLike();
    await fresh.exec(installable());
    const bare = (def: string) => def.replace(/[ \t]*--[^\n]*/g, '').replace(/\n\s*\n+/g, '\n');
    const shape = async (d: PGlite) => ({
      functions: (await read(d, `select p.oid::regprocedure::text as name, pg_get_functiondef(p.oid) as def,
        has_function_privilege('anon', p.oid, 'EXECUTE') as anon, has_function_privilege('authenticated', p.oid, 'EXECUTE') as signed_in
        from pg_proc p where p.pronamespace = 'games'::regnamespace order by 1`)).map((f) => ({ ...f, def: bare(f.def as string) })),
      columns: await read(d, `select table_name, column_name, data_type, column_default, is_nullable from information_schema.columns where table_schema = 'games' order by 1, 2`),
      tables: await read(d, `select c.relname, c.relrowsecurity, has_table_privilege('anon', c.oid, 'SELECT, INSERT, UPDATE, DELETE') as anon, has_table_privilege('authenticated', c.oid, 'SELECT, INSERT, UPDATE, DELETE') as signed_in
        from pg_class c where c.relnamespace = 'games'::regnamespace and c.relkind = 'r' order by 1`),
      constraints: await read(d, `select conrelid::regclass::text as t, pg_get_constraintdef(oid) as def from pg_constraint where connamespace = 'games'::regnamespace order by 1, 2`),
    });
    const [a, b] = [await shape(live), await shape(fresh)];
    expect(a.functions.map((f) => f.name)).toEqual(b.functions.map((f) => f.name));
    for (const [i, f] of a.functions.entries()) expect(f, f.name as string).toEqual(b.functions[i]);
    expect(a).toEqual(b);
  }, 60_000);

  it('games_pending.sql stops, changing nothing, on the wrong database, an open function or a table that was already there', async () => {
    if (!pending().includes('begin;')) return; // nothing waiting
    const empty = await supabaseLike();
    expect(await failure(empty, pending())).toMatch(/not the games database/);
    expect(await schemas(empty)).toBe(0);
    const open = await liveDb();
    await open.exec(`create function games.rogue() returns int language sql as 'select 1'`); // anyone can call it
    expect(await failure(open, pending())).toMatch(/wrong people could.*games\.rogue\(\)/);
    expect(await newThings(open)).toEqual([{ made: false }]);
    const taken = await liveDb();
    await taken.exec(`create table games.member_target (email text); alter table games.member_target enable row level security; revoke all on games.member_target from public, anon, authenticated`);
    expect(await failure(taken, pending())).toMatch(/Nothing was changed|does not exist/);
    expect(await read(taken, "select to_regclass('games.day_limit') as t, to_regprocedure('games.leaderboard()') as f")).toEqual([{ t: null, f: null }]);
  }, 60_000);

  it('a second run stops at "create schema games", changing nothing', async () => {
    expect(await failure(db, installable())).toMatch(/schema "games" already exists/);
    expect(await count('games.team where moderator')).toBe(1);
  });

  it('knows exactly the boards and subjects the site knows, with the same codes', async () => {
    expect((await admin('select name, code from games.boards order by name')).map((b) => `${b.name}=${b.code}`).sort())
      .toEqual(ALL_BOARDS.map((b) => `${b.name}=${b.code}`).sort());
    expect((await admin('select name, code from games.subjects order by name')).map((s) => `${s.name}=${s.code}`).sort())
      .toEqual(SUBJECTS.map((s) => `${s.name}=${s.code}`).sort());
  });

  it('signed-out visitors can call nothing, and signed-in people only the site\'s functions', async () => {
    const callable = async (role: string) => (await admin(`select p.proname from pg_proc p where p.pronamespace = 'games'::regnamespace and has_function_privilege('${role}', p.oid, 'EXECUTE') order by 1`)).map((r) => r.proname);
    expect(await callable('anon')).toEqual([]);
    expect(await callable('authenticated')).toEqual(['admin_list', 'admin_people', 'admin_remove', 'admin_save_chapters', 'admin_set_role',
      'admin_topic_questions', 'all_rejected', 'bank', 'bank_page', 'catalog', 'claim_batches', 'claim_stats', 'claims_keepalive', 'clear_target', 'edit_question', 'hod_set_status', 'leaderboard', 'my_checked', 'my_decided', 'my_role', 'my_waiting',
      'release_batch', 'release_claims', 'reset_member', 'set_day_limit', 'set_member_target', 'set_target', 'submit_batch', 'target', 'team_activity', 'waiting_questions']);
  });
});

describe('who can call what, and how the sign-in counts', () => {
  it('signed-out visitors get nothing', async () => {
    refused(await anon('select games.my_role()'), /permission denied/);
    refused(await anon('select * from games.question_bank'), /permission denied/);
  });

  it('nobody signed in can read or write the tables directly', async () => {
    for (const t of ['team', 'batches', 'questions', 'question_bank', 'chapters', 'topics', 'settings', 'question_edits']) {
      refused(await as('mod@x.in', `select * from games.${t}`), /permission denied/);
    }
    refused(await as('mod@x.in', `insert into games.team (email, role) values ('me@x.in', 'admin')`), /permission denied/);
    refused(await as('mod@x.in', 'select games.team_role()'), /permission denied/);
  });

  it('a Google sign-in or an email link counts; a password, or another provider, doesn\'t', async () => {
    expect(await value('ann@x.in', 'select games.my_role()')).toBe('member');
    expect(await value('ann@x.in', 'select games.my_role()', [], { via: 'link' })).toBe('member');
    expect(await value('ann@x.in', 'select games.my_role()', [], { via: 'password' })).toBe('reauth');
    expect(await value('ann@x.in', 'select games.my_role()', [], { via: 'github' })).toBe('reauth');
    // the account has Google linked, but this session was signed in with its password: still not proven
    expect(await value('ann@x.in', 'select games.my_role()', [], { via: 'password', providers: ['email', 'google'] })).toBe('reauth');
    refused(await send('ann@x.in', [Q('Sneaky?', 'Yes')], { via: 'password', providers: ['email', 'google'] }), /Sign in with Google/);
    // a code sent by text message is recorded like an email link: on an account with a phone it proves nothing
    expect(await value('ann@x.in', 'select games.my_role()', [], { via: 'link', providers: ['email', 'phone'] })).toBe('reauth');
    expect(await value('ann@x.in', 'select games.my_role()', [], { via: 'link', phone: '919800000000' })).toBe('reauth');
    expect(await value('ann@x.in', 'select games.my_role()', [], { providers: ['google', 'phone'], phone: '919800000000' })).toBe('member'); // Google still counts
    expect(await value('stranger@x.in', 'select games.my_role()')).toBeNull(); // not on the team
    expect(await count(`games.team where email = 'stranger@x.in'`)).toBe(0); // and not added by asking
  });

  it('my_role notes the name, and writes nothing on a visit within 10 minutes', async () => {
    await value('hod@x.in', 'select games.my_role()', [], { name: 'Mrs Hod' });
    expect((await admin(`select name from games.team where email = 'hod@x.in'`))[0].name).toBe('Mrs Hod');
    const row = async () => (await admin(`select xmin::text x from games.team where email = 'hod@x.in'`))[0].x;
    const before = await row();
    await value('hod@x.in', 'select games.my_role()', [], { name: 'Mrs Hod' });
    expect(await row()).toBe(before);
  });

  it('only people on the team can open the approving functions (members can), and members can\'t manage the team; HoDs can\'t either', async () => {
    for (const f of ['my_waiting()', `my_decided('approved')`, `hod_set_status('{}', 'approved', '')`]) {
      refused(await as('stranger@x.in', `select games.${f}`), /Only people on the games team can approve questions/);
      expect((await as('ann@x.in', `select games.${f}`)).error, f).toBeUndefined();
    }
    for (const f of ['admin_people()', `admin_set_role('b@x.in', 'hod')`, `admin_remove('hod@x.in')`]) refused(await as('ann@x.in', `select games.${f}`), /Only a games admin/);
    refused(await as('hod@x.in', 'select games.admin_people()'), /Only a games admin/);
  });
});

describe('the team', () => {
  it('admins add people and change roles; nobody demotes or removes the moderator, or themselves', async () => {
    refused(await as('mod@x.in', `select games.admin_set_role('not-an-email', 'hod')`), /doesn't look like an email/);
    refused(await as('mod@x.in', `select games.admin_set_role('x@y.in', 'boss')`), /Unknown role/);
    await value('mod@x.in', `select games.admin_set_role('  Gus@X.IN ', 'hod')`);
    expect(await value('gus@x.in', 'select games.my_role()')).toBe('hod');
    refused(await as('mod@x.in', `select games.admin_set_role('mod@x.in', 'member')`), /own admin role/);
    refused(await as('mod@x.in', `select games.admin_remove('MOD@x.in')`), /remove yourself/);
    await value('mod@x.in', `select games.admin_set_role('dee@x.in', 'admin')`);
    refused(await as('dee@x.in', `select games.admin_set_role('mod@x.in', 'hod')`), /moderator stays an admin/);
    refused(await as('dee@x.in', `select games.admin_remove('mod@x.in')`), /moderator can't be removed/);
    await value('dee@x.in', `select games.admin_remove('gus@x.in')`);
    expect(await value('gus@x.in', 'select games.my_role()')).toBeNull();
    const people = await value('mod@x.in', 'select games.admin_people()');
    expect(people[0]).toMatchObject({ email: 'mod@x.in', moderator: true });
  });
});

describe('the fixed list and sending', () => {
  it('the team sees the list; others don\'t', async () => {
    const list = await value('ann@x.in', 'select games.catalog()');
    expect(list.map((c: Json) => c.chapter_id)).toEqual(['CBSE10ROB01', 'CBSE10SCI01', 'CBSE10SCI02', 'MH10SCI01']);
    expect(list[1].topics).toHaveLength(5);
    refused(await as('stranger@x.in', 'select games.catalog()'), /Only people on the games team/);
  });

  it('takes only chapters and topics on the list, under the list\'s names', async () => {
    refused(await send('ann@x.in', [Q('Off the list?', 'A', { chapter_id: 'CBSE10SCI07', chapter_no: 7 })]), /Chapter 7 \(CBSE, class 10, Science\) isn't on the list/);
    refused(await send('ann@x.in', [Q('Other name?', 'A', { chapter: 'Reactions' })]), /called "Chemical Reactions" on the list, not "Reactions"/);
    const r = await sent('ann@x.in', [Q('Case and spaces in the names?', 'Fine', { chapter: '  chemical   reactions ', topic: 'equations.' })]);
    expect((await admin('select chapter, topic from games.questions where question_id = $1', [r.question_ids[0]]))[0]).toEqual({ chapter: 'Chemical Reactions', topic: 'Equations' });
    expect((await send('ann@x.in', [Q('No topic where there are none?', 'Fine', { board: 'Maharashtra State Board', chapter_id: 'MH10SCI01', chapter: 'Gravitation', topic_no: null, topic_id: null, topic: '' })])).error).toBeUndefined();
  });

  it('topics nobody has used are quietly replaced by the topics a file brings; topics with questions are never touched', async () => {
    await admin(`insert into games.chapters (chapter_id, board, class, subject, chapter_no, name) values
      ('CBSE10SCI03', 'CBSE', 10, 'Science', 3, 'Metals and Non-metals'), ('CBSE10SCI04', 'CBSE', 10, 'Science', 4, 'Carbon')`);
    await admin(`insert into games.topics (topic_id, chapter_id, topic_no, name) values ('CBSE10SCI03T01', 'CBSE10SCI03', 1, 'Reactivity'), ('CBSE10SCI03T02', 'CBSE10SCI03', 2, 'Alloys'),
      ('CBSE10SCI04T01', 'CBSE10SCI04', 1, 'Bonds'), ('CBSE10SCI04T02', 'CBSE10SCI04', 2, 'Isomers')`);
    const S3 = (q: string, x: object = {}) => Q(q, 'Fine', { chapter_id: 'CBSE10SCI03', chapter_no: 3, chapter: 'Metals and Non-metals', topic_id: null, ...x });
    // none of Chapter 3's topics has a question: a file with other topics (or none) takes their place, with no error
    const r = await sent('ann@x.in', [S3('Which metal is liquid at room temperature?', { topic_no: 5, topic: 'Physical properties' }), S3('Which gas do metals give with acids?', { topic_no: 6, topic: 'Reactions' })]);
    expect(r.question_ids).toEqual(['CBSE10SCI03T05Q001', 'CBSE10SCI03T06Q001']);
    expect(await admin(`select topic_no, name, from_list from games.topics where chapter_id = 'CBSE10SCI03' order by 1`)).toEqual([
      { topic_no: 5, name: 'Physical properties', from_list: false }, { topic_no: 6, name: 'Reactions', from_list: false },
    ]);
    expect(await count(`games.list_log where action = 'topics' and detail like '%Chapter 3 (CBSE class 10 Science)%'`)).toBe(1);
    // the team sees the new topics, each with its question count
    const mine = (await value('ann@x.in', 'select games.catalog()')).find((c: Json) => c.chapter_id === 'CBSE10SCI03');
    expect(mine.topics.map((t: Json) => [t.name, t.questions])).toEqual([['Physical properties', 1], ['Reactions', 1]]);
    // one used topic and one unused: the used one stays, the unused one goes, and what was sent is added
    expect((await sent('ann@x.in', [Q('Strong bond?', 'Covalent', { chapter_id: 'CBSE10SCI04', chapter_no: 4, chapter: 'Carbon', topic_no: 1, topic: 'Bonds', topic_id: null })])).sent).toBe(1);
    const x = await sent('ann@x.in', [Q('Same formula, different structure?', 'Isomers', { chapter_id: 'CBSE10SCI04', chapter_no: 4, chapter: 'Carbon', topic_no: 7, topic: 'Compounds', topic_id: null })]);
    expect(x.question_ids).toEqual(['CBSE10SCI04T07Q001']);
    expect((await admin(`select topic_no, name from games.topics where chapter_id = 'CBSE10SCI04' order by 1`)).map((t) => `${t.topic_no} ${t.name}`)).toEqual(['1 Bonds', '7 Compounds']);
    // a topic that has questions can't be renamed or renumbered by a question: that still says so
    refused(await send('ann@x.in', [Q('Renamed?', 'A', { chapter_id: 'CBSE10SCI04', chapter_no: 4, chapter: 'Carbon', topic_no: 1, topic: 'Covalent bonds', topic_id: null })]), /Topic 1 of chapter 4 is called "Bonds"/);
  });

  it('has no limit on how many questions a topic or chapter has, and a new send adds to the questions stored, never replacing them (owner, 25 December 2026)', async () => {
    // topic 4, which no other test uses; what it sends is taken away at the end, so the tests after it see the same database
    const T4 = { topic_id: 'CBSE10SCI01T04', topic_no: 4, topic: 'Topic 4' };
    const many = (n: number, from: number) => Array.from({ length: n }, (_, i) => Q(`How many questions, number ${from + i}?`, `Answer ${from + i}`, T4));
    const mine = `games.questions where topic_id = 'CBSE10SCI01T04'`;
    const first = await sent('ann@x.in', many(85, 0));
    expect(first.sent).toBe(85);
    expect(first.question_ids[84]).toBe('CBSE10SCI01T04Q085');
    const before = await admin(`select question_id, question, answer from ${mine} order by question_id`);
    // another 40 for the same chapter and topic: numbered after the 85 stored, which stay exactly as they were
    const more = await sent('ann@x.in', many(40, 85));
    expect(more.sent).toBe(40);
    expect(more.question_ids[0]).toBe('CBSE10SCI01T04Q086');
    const after = await admin(`select question_id, question, answer from ${mine} order by question_id`);
    expect(after).toHaveLength(125);
    expect(after.slice(0, 85)).toEqual(before);
    // a question the chapter already has is left out, never sent twice or put in place of the stored one
    const again = await sent('ann@x.in', [...many(1, 0), ...many(1, 125)]);
    expect([again.sent, again.already]).toEqual([1, 1]);
    expect(await count(mine)).toBe(126);
    await admin(`delete from games.batches where batch_id in (select batch_id from ${mine})`);
  });


  it('admins see every rejected question with its reason and who rejected it, and which were sent again with the same words; nobody else does', async () => {
    const r = await sent('ann@x.in', [Q('Gas given off when zinc meets acid?', 'Oxygen'), Q('Salt in sea water?', 'Sodium chloride'), Q('Rust is which oxide?', 'Iron oxide')]);
    const [a, b] = r.question_ids;
    await admin(`update games.questions set status = 'rejected', note = 'The answer is wrong: it is hydrogen.', reviewed_by = 'hod@x.in', reviewed_at = now() where question_id = $1`, [a]);
    await admin(`update games.questions set status = 'rejected', note = 'Too easy.', reviewed_by = 'hod@x.in', reviewed_at = now() where question_id = $1`, [b]);
    refused(await as('hod@x.in', 'select games.all_rejected()'), /Only admins can see every rejected question/);
    refused(await as('ann@x.in', 'select games.all_rejected()'), /Only admins/);
    const got = await value('mod@x.in', 'select games.all_rejected()');
    // newest first, whoever rejected them
    expect(got.map((q: Json) => [q.question_id, q.note, q.reviewed_by, q.resent])).toEqual([[b, 'Too easy.', 'hod@x.in', false], [a, 'The answer is wrong: it is hydrogen.', 'hod@x.in', false]]);
    // fixed and sent again with the same question: still listed, marked as sent again (Copy for the AI leaves it out)
    await sent('ann@x.in', [Q('Gas given off when zinc meets acid?', 'Hydrogen')]);
    expect((await value('mod@x.in', 'select games.all_rejected()')).map((q: Json) => [q.question_id, q.resent])).toEqual([[b, false], [a, true]]);
  });

  it('admins read the words and answers of the questions still waiting in some chapters, for merging dropped files; nobody else does', async () => {
    const T4 = { topic_id: 'CBSE10SCI01T04', topic_no: 4, topic: 'Topic 4' };
    const r = await sent('ann@x.in', [Q('Waiting test: gas from zinc and acid?', 'Hydrogen', { ...T4, also: ['H2'] }), Q('Waiting test: salt in sea water?', 'Sodium chloride', T4), Q('Waiting test: rust is which oxide?', 'Iron oxide', T4)]);
    const [a, b, c] = r.question_ids;
    await admin(`update games.questions set status = 'approved', reviewed_by = 'hod@x.in', reviewed_at = now() where question_id = $1`, [a]);
    await admin(`update games.questions set status = 'rejected', note = 'Too easy.', reviewed_by = 'hod@x.in', reviewed_at = now() where question_id = $1`, [b]);
    refused(await as('hod@x.in', "select games.waiting_questions(array['CBSE10SCI01'])"), /Only admins can see the waiting questions/);
    refused(await as('ann@x.in', "select games.waiting_questions(array['CBSE10SCI01'])"), /Only admins/);
    // only what waits (approved ones come from bank(), rejected ones are left out), only in the chapters asked for
    const got = await value('mod@x.in', "select games.waiting_questions(array['CBSE10SCI01'])");
    const words = got.map((q: Json) => q.question);
    expect(got.find((q: Json) => q.question === 'Waiting test: rust is which oxide?')).toEqual({ chapter_id: 'CBSE10SCI01', question: 'Waiting test: rust is which oxide?', answer: 'Iron oxide', also: [] });
    expect(words).not.toContain('Waiting test: gas from zinc and acid?');
    expect(words).not.toContain('Waiting test: salt in sea water?');
    expect(await count(`games.questions where chapter_id = 'CBSE10SCI01' and status = 'pending'`)).toBe(got.length);
    expect((await value('mod@x.in', "select games.waiting_questions(array['ROB'])"))).toEqual([]);
    expect(await value('mod@x.in', 'select games.waiting_questions(null)')).toEqual([]);
    await admin(`delete from games.batches where batch_id in (select batch_id from games.questions where question_id = any($1))`, [[a, b, c]]);
  });


  it('a chapter the list gives no topics takes topics of its own: the first question under a new one adds it', async () => {
    const MH = (q: string, a: string, x: object = {}) =>
      Q(q, a, { board: 'Maharashtra State Board', chapter_id: 'MH10SCI01', chapter: 'Gravitation', topic_no: null, topic_id: null, topic: '', ...x });
    const r = await sent('ann@x.in', [
      MH('Force that pulls bodies towards the Earth?', 'Gravity', { topic_no: 1, topic: 'Universal Law' }),
      MH('Acceleration of a falling body near the Earth, in m/s^2?', '9.8', { topic_no: 2, topic: 'Free Fall' }),
      MH('Which changes on the Moon, mass or weight?', 'Weight', { topic_no: 1, topic: ' universal law. ' }),
    ]);
    expect(r.question_ids).toEqual(['MH10SCI01T01Q001', 'MH10SCI01T02Q001', 'MH10SCI01T01Q002']);
    expect(await admin(`select topic_id, name, from_list from games.topics where chapter_id = 'MH10SCI01' order by 1`)).toEqual([
      { topic_id: 'MH10SCI01T01', name: 'Universal Law', from_list: false }, { topic_id: 'MH10SCI01T02', name: 'Free Fall', from_list: false },
    ]);
    // the team sees them, and which chapters are open
    const list = await value('ann@x.in', 'select games.catalog()');
    const mh = list.find((c: Json) => c.chapter_id === 'MH10SCI01');
    expect([mh.open, mh.topics.map((t: Json) => t.name)]).toEqual([true, ['Universal Law', 'Free Fall']]);
    expect(list.find((c: Json) => c.chapter_id === 'CBSE10SCI01').open).toBe(false);
    // one number and one name each
    refused(await send('ben@x.in', [MH('Another?', 'A', { topic_no: 1, topic: 'Weightlessness' })]), /^Topic 1 of chapter 1 is called "Universal Law", not "Weightlessness"\.$/);
    refused(await send('ben@x.in', [MH('Moved?', 'A', { topic_no: 3, topic: 'free fall' })]), /^Chapter 1 \("Gravitation"\) already has "Free Fall" as topic 2\.$/);
    refused(await send('ben@x.in', [MH('Nameless?', 'A', { topic_no: 3, topic: '  ' })]), /a name of at most 120 characters/);
    // a refused batch adds no topic, and a question with no topic is still fine there
    refused(await send('ben@x.in', [MH('New topic?', 'A', { topic_no: 3, topic: 'Weightlessness' }), MH('Broken?', 'A', { also: ['b', 'b'] })]), /repeats/);
    expect(await count(`games.topics where chapter_id = 'MH10SCI01'`)).toBe(2);
    expect((await send('ben@x.in', [MH('Unit of force?', 'Newton')])).error).toBeUndefined();
  });

  it('refuses a batch that is empty, too big, or has a question with no chapter ID', async () => {
    refused(await send('ann@x.in', { not: 'a list' }), /between 1 and 500/);
    refused(await send('ann@x.in', []), /between 1 and 500/);
    refused(await send('ann@x.in', Array.from({ length: 501 }, (_, i) => Q(`Q${i}?`, 'A'))), /between 1 and 500/);
    refused(await send('ann@x.in', [Q('No chapter?', 'A', { chapter_id: null })]), /no chapter ID/);
  });

  it('takes only boards and subjects on the list, with their own codes in the chapter ID', async () => {
    for (const x of [{ subject: 'Mathematics' }, { board: 'ICSE' }, { chapter_id: 'cbse10sci01' }]) refused(await send('ann@x.in', [Q('Code check?', 'A', x)]), /doesn't match/);
    refused(await send('ann@x.in', [Q('Typo?', 'A', { subject: 'Scince' })]), /subject "Scince" isn't on the site's list/);
    refused(await send('ann@x.in', [Q('Made-up board?', 'No', { board: 'Dps Board', chapter_id: 'DPSB10SCI01' })]), /board "Dps Board" isn't on the site's list/);
  });

  it('works out each topic ID itself, and keeps to the limits', async () => {
    const r = await sent('ann@x.in', [Q('Topic ID that disagrees?', 'A', { topic_id: 'CBSE10SCI01T09' })]);
    expect((await admin('select topic_id from games.questions where question_id = $1', [r.question_ids[0]]))[0].topic_id).toBe('CBSE10SCI01T01');
    for (const x of [{ answer: 'a'.repeat(101) }, { question: 'q'.repeat(301) }, { answer: '  ' }, { difficulty: 'tough' }]) {
      expect((await send('ann@x.in', [Q('Limits?', 'Answer', x)])).error, JSON.stringify(x).slice(0, 40)).toBeDefined();
    }
    expect((await send('ann@x.in', [Q('q'.repeat(300), 'b'.repeat(100))])).error).toBeUndefined();
  });

  it('numbers questions within their topic, skips repeats, and gives batch IDs that say the day', async () => {
    const day = (await admin(`select to_char(now() at time zone 'Asia/Kolkata', 'YYYYMMDD') d`))[0].d;
    const b = await sent('ann@x.in', [Q('What is rust?', 'Iron oxide'), Q('What is rust?', 'Iron oxide'), Q('Topic two?', 'Fine', { topic_no: 2, topic: 'Topic 2' })]);
    expect(b.batch_id).toMatch(new RegExp(`^B${day}-\\d{2}$`));
    expect([b.sent, b.already]).toEqual([2, 1]);
    expect(b.question_ids).toContain('CBSE10SCI01T02Q001');
    const again = await sent('ann@x.in', [Q('WHAT IS  RUST', 'iron oxide'), Q('What is rust?!', 'Something else')]);
    expect(again).toMatchObject({ sent: 0, already: 2, batch_id: null });
    expect((await sent('ann@x.in', [Q('What is rust?', 'Iron oxide', { chapter_id: 'CBSE10SCI02', chapter_no: 2, chapter: 'Acids, Bases and Salts', topic_id: 'CBSE10SCI02T01' })])).sent).toBe(1);
    const days = (await admin(`select batch_id from games.batches where batch_id like 'B${day}-%' order by 1`)).map((x) => x.batch_id);
    expect(days).toEqual(days.map((_, i) => `B${day}-${String(i + 1).padStart(2, '0')}`)); // no gaps
  });

  it('says plainly when a topic is full (999 questions, as the IDs have three digits), and keeps nothing from that batch', async () => {
    const day = (await admin(`select to_char(now() at time zone 'Asia/Kolkata', 'YYYYMMDD') d`))[0].d;
    await admin(`insert into games.batches (batch_id, teacher, teacher_email) values ('B${day}-99', 'Bulk', 'bulk@x.in')`);
    await admin(`insert into games.questions (question_id, batch_id, chapter_id, topic_id, board, class, subject, chapter_no, chapter, topic_no, topic, question_no, question, answer)
      values ('CBSE10SCI01T05Q999', 'B${day}-99', 'CBSE10SCI01', 'CBSE10SCI01T05', 'CBSE', 10, 'Science', 1, 'Chemical Reactions', 5, 'Topic 5', 999, 'The last one?', 'Yes')`);
    const before = await count('games.questions');
    refused(await send('bulk@x.in', [Q('Fits elsewhere?', 'Yes'), Q('One too many?', 'No', { topic_no: 5, topic: 'Topic 5' })]),
      /^Topic 5 \("Topic 5"\) of chapter 1 already has 999 questions, the most it can hold\. Nothing was sent\.$/);
    expect(await count('games.questions')).toBe(before);
    await admin(`delete from games.questions where question_id = 'CBSE10SCI01T05Q999'`);
    await admin(`delete from games.batches where batch_id = 'B${day}-99'`);
  });

  it('keeps the wrong options of a multiple-choice question, and refuses broken ones', async () => {
    const r = await sent('zed@x.in', [Q('Gas in chip packets?', 'Nitrogen', { wrong_options: [' Oxygen ', 'Hydrogen', 'Carbon dioxide'] }), Q('Plain one?', 'Yes')]);
    const rows = await admin('select question, wrong_options from games.questions where question_id = any($1) order by question', [r.question_ids]);
    expect(rows).toEqual([{ question: 'Gas in chip packets?', wrong_options: ['Oxygen', 'Hydrogen', 'Carbon dioxide'] }, { question: 'Plain one?', wrong_options: [] }]);
    refused(await send('zed@x.in', [Q('Six wrong?', 'A', { wrong_options: ['b', 'c', 'd', 'e', 'f', 'g'] })]), /more than 5 wrong options/);
    refused(await send('zed@x.in', [Q('Same as the answer?', 'Nitrogen', { wrong_options: ['nitrogen.'] })]), /same as the answer/);
    refused(await send('zed@x.in', [Q('Twice?', 'A', { wrong_options: ['B', 'b'] })]), /same wrong option twice/);
    refused(await send('zed@x.in', [Q('Empty?', 'A', { wrong_options: ['  '] })]), /empty or longer than 100/);
    refused(await send('zed@x.in', [Q('Too long?', 'A', { wrong_options: ['x'.repeat(101)] })]), /empty or longer than 100/);
  });

  it('keeps the other answers and the fill-in sentence, and refuses broken ones', async () => {
    const r = await sent('zed@x.in', [Q('Brain of the computer?', 'Central Processing Unit', { also: [' CPU ', 'Processor'], fill: ' The ___ is the brain of the computer. ' })]);
    const [row] = await admin('select also, fill from games.questions where question_id = any($1)', [r.question_ids]);
    expect(row).toEqual({ also: ['CPU', 'Processor'], fill: 'The ___ is the brain of the computer.' });
    refused(await send('zed@x.in', [Q('Six others?', 'A', { also: ['b', 'c', 'd', 'e', 'f', 'g'] })]), /more than 5 other answers/);
    refused(await send('zed@x.in', [Q('Same as the answer?', 'Nitrogen', { also: ['nitrogen.'] })]), /repeats the answer/);
    refused(await send('zed@x.in', [Q('Twice?', 'A', { also: ['B', 'b'] })]), /repeats the answer or another/);
    refused(await send('zed@x.in', [Q('No blank?', 'A', { fill: 'There is no blank here.' })]), /exactly one ___/);
    refused(await send('zed@x.in', [Q('Two blanks?', 'A', { fill: 'One ___ and two ___.' })]), /exactly one ___/);
    expect(await sent('zed@x.in', [Q('Long blank?', 'A', { fill: 'One long ______ blank.' })])).toMatchObject({ sent: 1 });
    // the table itself refuses a sentence with two blanks, whoever writes it
    refused(await adminTry(`update games.questions set fill = 'a ___ b ___' where question_id = '${r.question_ids[0]}'`), /check constraint/);
  });

  it('names the batch after the person, never their email', async () => {
    await sent('noname@x.in', [Q('Nameless?', 'Ok')], { name: null });
    expect((await admin(`select teacher from games.batches where teacher_email = 'noname@x.in'`))[0].teacher).toBe('A teacher');
    await sent('long@x.in', [Q('Long name?', 'Ok')], { name: 'N'.repeat(120) });
    expect((await admin(`select char_length(teacher)::int n from games.batches where teacher_email = 'long@x.in'`))[0].n).toBe(80);
    expect(await count('games.question_bank')).toBe(0); // nothing is in the bank before approval
  });
});

describe('approving, rejecting, and the bank', () => {
  let rust = '';
  let copy = '';

  // the moderator is an admin: an admin can step in on any question (everyone else decides only what they were given, tested below)
  it('finds a waiting question to work on', async () => {
    rust = (await admin(`select question_id from games.questions where question = 'What is rust?' and chapter_id = 'CBSE10SCI01' and status = 'pending'`))[0].question_id;
    expect(rust).toBeTruthy();
  });

  it('rejecting needs a reason, and saves who and when', async () => {
    refused(await decide('mod@x.in', [rust], 'rejected', '   '), /Say why the question is being rejected/);
    refused(await decide('mod@x.in', [rust], 'done'), /Unknown status/);
    await decide('mod@x.in', [rust], 'rejected', '  Write the formula too.  ');
    expect((await admin('select * from games.questions where question_id = $1', [rust]))[0]).toMatchObject({ status: 'rejected', note: 'Write the formula too.', reviewed_by: 'mod@x.in' });
  });

  it('a rejected question just stays rejected, and the same question can be sent again as new (numbers are never reused)', async () => {
    expect(await admin('select proname from pg_proc where pronamespace = \'games\'::regnamespace and proname in (\'my_sent_back\', \'mark_sent_back_seen\')')).toEqual([]);
    const again = await sent('ann@x.in', [Q('what is rust', 'Iron Oxide.')]);
    expect(again).toMatchObject({ sent: 1, already: 0 });
    copy = again.question_ids[0];
    expect(Number(copy.slice(-3))).toBeGreaterThan(Number(rust.slice(-3)));
    expect((await admin('select status from games.questions where question_id = $1', [rust]))[0].status).toBe('rejected');
    expect(await sent('ben@x.in', [Q('What is rust?', 'Iron oxide')])).toMatchObject({ sent: 0, already: 1 }); // the copy is waiting
  });

  it('a rejected question stays rejected while its copy waits or is approved', async () => {
    for (const status of ['pending', 'approved']) expect((await decide('mod@x.in', [rust], status)).rows![0].r).toMatchObject({ changed: [], skipped: [rust] });
    await decide('mod@x.in', [copy], 'approved');
  });

  it('the list counts each chapter\'s approved and waiting questions, never the rejected ones', async () => {
    const counted = async () => (await value('ann@x.in', 'select games.catalog()')).find((c: Json) => c.chapter_id === 'CBSE10SCI01').questions;
    const kept = Number((await admin(`select count(*) n from games.questions where chapter_id = 'CBSE10SCI01' and status <> 'rejected'`))[0].n);
    expect(kept).toBeGreaterThan(0);
    expect(await counted()).toBe(kept);
    await decide('mod@x.in', [copy], 'rejected', 'Testing the count.');
    expect(await counted()).toBe(kept - 1);
    await decide('mod@x.in', [copy], 'approved');
    expect(await counted()).toBe(kept);
  });

  it('approving fills the bank with every column, and the team can read it', async () => {
    const qs = Array.from({ length: 50 }, (_, i) => Q(`Bulk question ${i}?`, `Answer ${i}`, { topic_no: (i % 5) + 1, topic: i % 5 ? `Topic ${(i % 5) + 1}` : 'Equations' }));
    const got: string[] = (await sent('bulk@x.in', qs)).question_ids;
    const done = (await decide('mod@x.in', got, 'approved')).rows![0].r;
    expect(done.changed).toHaveLength(50);
    expect(Object.keys(done).sort()).toEqual(['changed', 'skipped']); // no counts of what else is waiting or approved
    const bank = await value('ann@x.in', 'select games.bank()');
    expect(bank).toHaveLength(await count('games.question_bank'));
    expect(bank.find((b: Json) => b.question_id === got[0])).toMatchObject({ question: 'Bulk question 0?', answer: 'Answer 0', chapter: 'Chemical Reactions', teacher: 'bulk' });
    expect((await decide('mod@x.in', got, 'approved')).rows![0].r.changed).toEqual([]); // approving again changes nothing
    refused(await as('stranger@x.in', 'select games.bank()'), /Only people on the games team/);
    // the same questions a part at a time, each once
    const ids = (rows: Json[]) => rows.map((b) => b.question_id).sort();
    const parts: Json[] = [];
    for (let after = ''; ;) {
      const part = await value('ann@x.in', `select games.bank_page('${after}', 1)`);
      if (!part.length) break;
      expect(part.length).toBe(1);
      parts.push(...part);
      after = part[0].question_id;
    }
    expect(ids(parts)).toEqual(ids(bank));
    expect(ids(await value('ann@x.in', "select games.bank_page('', 100000)"))).toEqual(ids(bank));
    refused(await as('stranger@x.in', "select games.bank_page('', 10)"), /Only people on the games team/);
  });

  it('the bank keeps the other answers and the fill-in sentence', async () => {
    const [one] = (await sent('fay@x.in', [Q('Powerhouse of the cell?', 'Mitochondria', { also: ['Mitochondrion'], fill: 'The ___ release energy in a cell.' })])).question_ids;
    await decide('mod@x.in', [one], 'approved');
    expect((await value('fay@x.in', 'select games.bank()')).find((b: Json) => b.question_id === one)).toMatchObject({ also: ['Mitochondrion'], fill: 'The ___ release energy in a cell.' });
    const [bad] = (await sent('fay@x.in', [Q('Green pigment in leaves?', 'Chlorophyll', { fill: 'Leaves are green because of ___ in their cells.' })])).question_ids;
    await decide('mod@x.in', [bad], 'rejected', 'Say where in the cell.');
    expect(await sent('fay@x.in', [Q('Green pigment in leaves?', 'Chlorophyll', { fill: 'Leaves are green because of ___ in their chloroplasts.' })])).toMatchObject({ sent: 1 }); // a rejected one can be sent again
  });

  it('a multiple-choice question goes into the bank with its wrong options', async () => {
    const [mcq] = (await sent('fay@x.in', [Q('Largest planet?', 'Jupiter', { wrong_options: ['Saturn', 'Mars'] })])).question_ids;
    await decide('mod@x.in', [mcq], 'approved');
    expect((await value('fay@x.in', 'select games.bank()')).find((b: Json) => b.question_id === mcq).wrong_options).toEqual(['Saturn', 'Mars']);
    const [bad] = (await sent('fay@x.in', [Q('Smallest planet?', 'Mercury', { wrong_options: ['Pluto'] })])).question_ids;
    await decide('mod@x.in', [bad], 'rejected', 'Pluto is not a planet any more.');
    expect(await sent('fay@x.in', [Q('Smallest planet?', 'Mercury', { wrong_options: ['Mars', 'Venus'] })])).toMatchObject({ sent: 1 });
  });

  it('pages through what a person approved, newest first, with no repeats, and never shows anyone else\'s', async () => {
    const mine = await count(`games.questions where status = 'approved' and reviewed_by = 'mod@x.in'`);
    expect(mine).toBeGreaterThan(7);
    const all: Json[] = [];
    let last: Json = null;
    for (;;) {
      const page = await value('mod@x.in', `select games.my_decided('approved', $1, $2, $3)`, [last?.reviewed_at ?? null, last?.question_id ?? null, 7]);
      all.push(...page);
      if (page.length < 7) break;
      last = page[page.length - 1];
    }
    expect(all).toHaveLength(mine);
    expect(new Set(all.map((x) => x.question_id)).size).toBe(all.length);
    expect(all.every((x, i) => i === 0 || all[i - 1].reviewed_at >= x.reviewed_at)).toBe(true);
    // nothing about who wrote it or who decided, and nothing of anyone else's
    expect(JSON.stringify(all)).not.toMatch(/@|reviewed_by|teacher/);
    expect(await value('hod@x.in', `select games.my_decided('approved')`)).toEqual([]);
    expect((await value('mod@x.in', `select games.my_decided('rejected')`)).map((x: Json) => x.question_id)).toContain(rust);
    refused(await as('mod@x.in', `select games.my_decided('pending')`), /Unknown status/);
    refused(await as('stranger@x.in', `select games.my_decided('approved')`), /Only people on the games team/);
  });
});

describe('the list of chapters, for admins (the Chapters page)', () => {
  let site: PGlite;
  const on = (email: string, sql: string, params?: unknown[]) => run(site, 'authenticated', claims(email), sql, params);
  async function val(email: string, sql: string, params?: unknown[]) {
    const r = await on(email, sql, params);
    expect(r.error, sql).toBeUndefined();
    return Object.values(r.rows![0])[0] as Json;
  }
  const rows = async (sql: string) => (await site.query<Json>(sql)).rows;
  const G = { board: 'ICSE', class: 10, subject: 'Physics' };
  /** The group as the page loads it, and its draft: what the page's edits work on. */
  const opened = async () => {
    const loaded = chaptersOf((await val('mod@x.in', 'select games.admin_list()')).chapters, G);
    return { loaded, d: draftOf(loaded) };
  };
  const save = (changes: unknown, email = 'mod@x.in') => on(email, 'select games.admin_save_chapters($1::jsonb) r', [JSON.stringify(changes)]);
  const saved = async (changes: unknown) => {
    const r = await save(changes);
    expect(r.error).toBeUndefined();
    return r.rows![0].r.changes as number;
  };
  const send = (qs: unknown[]) => on('ann@x.in', 'select games.submit_batch($1::jsonb) r', [JSON.stringify(qs)]);
  const P = (no: number, chapter: string, tno: number | null, topic: string, question: string, answer: string) => ({
    chapter_id: `ICSE10PHY0${no}`, topic_id: tno === null ? null : `ICSE10PHY0${no}T0${tno}`, board: 'ICSE', class: 10, subject: 'Physics',
    chapter_no: no, chapter, topic_no: tno, topic, question, answer, difficulty: null,
  });

  beforeAll(async () => {
    site = await supabaseLike();
    await site.exec(installable());
    await site.query(`insert into games.team (email, role) values ('hod@x.in', 'hod'), ('ann@x.in', 'member')`);
    await site.query('delete from games.chapters'); // these tests make a list of their own
  }, 60_000);

  it('only a games admin can see it, save it or read its questions', async () => {
    for (const who of ['hod@x.in', 'ann@x.in', 'stranger@x.in']) {
      for (const f of ['admin_list()', `admin_save_chapters('{}')`, `admin_topic_questions('ICSE10PHY01', 1)`]) {
        refused(await on(who, `select games.${f}`), /Only a games admin can change the list of chapters/);
      }
    }
    refused(await run(site, 'anon', null, 'select games.admin_list()'), /permission denied/);
  });

  it("the install puts in the starting list: the site's chapters and the drafted ones, under the site's IDs", async () => {
    const fresh = await supabaseLike();
    await fresh.exec(installable());
    const n = async (sql: string) => (await fresh.query<Json>(sql)).rows;
    // 564 chapters, no topics (writers add their own), numbered from 1 in each subject with no gaps
    expect(await n(`select count(*)::int n, (select count(*)::int from games.topics) topics from games.chapters`)).toEqual([{ n: 564, topics: 0 }]);
    expect(await n(`select board, class, subject from games.chapters group by 1, 2, 3 having max(chapter_no) <> count(*)`)).toEqual([]);
    expect(await n(`select count(distinct (board, class, subject))::int n from games.chapters`)).toEqual([{ n: 46 }]); // 12 from the site, 34 drafted
    // the admin sees it, and where it came from; each subject saves back as the page sends it, with nothing changed
    const list = (await run(fresh, 'authenticated', claims('mod@x.in'), 'select games.admin_list() r')).rows![0].r;
    expect([list.chapters.length, list.log]).toEqual([564, [expect.objectContaining({ by: 'the install script', action: 'add', detail: 'The starting list: added 564 chapters.' })]]);
    for (const g of [{ board: 'ICSE', class: 9, subject: 'Mathematics' }, { board: 'ICSE', class: 9, subject: 'Geography' }, { board: 'ISC', class: 12, subject: 'Chemistry' }]) {
      const loaded = chaptersOf(list.chapters, g);
      const again = await run(fresh, 'authenticated', claims('mod@x.in'), 'select games.admin_save_chapters($1::jsonb) r', [JSON.stringify(toSave(g, loaded, draftOf(loaded)))]);
      expect(again.rows?.[0].r ?? again.error, `${g.board} ${g.class} ${g.subject}`).toEqual({ changes: 0 });
    }
    expect(await n(`select board, class, count(*)::int n from games.chapters where subject = 'Mathematics' group by 1, 2 order by 1, 2`)).toEqual([
      ...[[9, 12], [10, 13], [11, 14], [12, 13]].map(([c, k]) => ({ board: 'CBSE', class: c, n: k })),
      ...[[3, 10], [4, 12], [5, 15], [6, 14], [7, 15], [8, 16], [9, 20], [10, 18]].map(([c, k]) => ({ board: 'ICSE', class: c, n: k })),
      { board: 'ISC', class: 11, n: 16 }, { board: 'ISC', class: 12, n: 16 },
    ]);
    expect(await n(`select board, string_agg(distinct subject, ', ' order by subject) subjects, min(class)::int lo, max(class)::int hi from games.chapters where subject <> 'Mathematics' group by 1 order by 1`)).toEqual([
      { board: 'CBSE', subjects: 'Biology, Chemistry, Economics, Geography, History, Physics, Political Science, Science', lo: 9, hi: 12 },
      { board: 'ICSE', subjects: 'Biology, Chemistry, Geography, History & Civics, Physics', lo: 9, hi: 10 },
      { board: 'ISC', subjects: 'Biology, Chemistry, Physics', lo: 11, hi: 12 },
    ]);
    expect(await n(`select chapter_id, name from games.chapters where chapter_id in ('CBSE10MAT01', 'ICSE10HCV01', 'ICSE10HCV17', 'ISC12MAT13', 'CBSE10SCI09', 'ISC12CHE04', 'CBSE09POL01', 'ICSE09PHY05') order by 1`)).toEqual([
      { chapter_id: 'CBSE09POL01', name: 'What Is Democracy? Why Democracy?' }, { chapter_id: 'CBSE10MAT01', name: 'Real Numbers' },
      { chapter_id: 'CBSE10SCI09', name: 'Light: Reflection and Refraction' }, { chapter_id: 'ICSE09PHY05', name: 'Upthrust in Fluids and Floatation' },
      { chapter_id: 'ICSE10HCV01', name: 'Parliament' }, { chapter_id: 'ICSE10HCV17', name: 'Post-WWII World' },
      { chapter_id: 'ISC12CHE04', name: 'The d- and f-Block Elements' }, { chapter_id: 'ISC12MAT13', name: 'Application of Calculus in Commerce and Economics' },
    ]);
    expect(await n(`select name from games.chapters where name ~ '[–—]'`)).toEqual([]);
  }, 60_000);

  it("saves a subject's chapters all at once: new chapters and topics, and the team sees them", async () => {
    const { loaded, d: first } = await opened();
    let d = first;
    expect(loaded).toEqual([]);
    d = addChapter(d, 1, 'Force');
    d = addChapter(d, 2, 'Work, Energy and Power');
    d = addTopic(d, 'new2', 1, 'Work');
    d = addTopic(d, 'new2', 2, 'Energy');
    d = setOpen(d, 'new2', false);
    expect([changeCount(d), await saved(toSave(G, loaded, d))]).toEqual([4, 4]);
    expect((await opened()).loaded.map((c) => [c.chapter_id, c.open, c.topics.map((t) => t.topic_id)])).toEqual([
      ['ICSE10PHY01', true, []], ['ICSE10PHY02', false, ['ICSE10PHY02T01', 'ICSE10PHY02T02']],
    ]);
    expect((await val('ann@x.in', 'select games.catalog()')).map((c: Json) => [c.chapter_id, c.open])).toEqual([['ICSE10PHY01', true], ['ICSE10PHY02', false]]);
  });

  it('refuses a save from a list that changed since it was opened, and checks what the page checks', async () => {
    const { loaded, d } = await opened();
    const ok = toSave(G, loaded, d);
    const [one, two] = ok.after;
    refused(await save({ ...ok, before: [] }), /^The chapters of ICSE class 10 Physics changed after you opened them \(.*\)\. Nothing was saved/);
    refused(await save({ ...ok, after: [one, { ...two, chapter_no: 1 }] }), /^ICSE class 10 Physics has two chapters numbered 1\.$/);
    refused(await save({ ...ok, after: [one, { ...two, name: 'force.' }] }), /^ICSE class 10 Physics has two chapters called "/);
    refused(await save({ ...ok, after: [{ ...one, name: 'Force – Moment' }, two] }), /^No dashes in a name \("Force – Moment"\): use a colon or a comma\.$/);
    refused(await save({ ...ok, after: [{ ...one, open: false }, two] }), /^Chapter 1 \("Force"\) has no topics: add them first, then fix them\.$/);
    refused(await save({ ...ok, after: [one, { ...two, topics: [{ was: 7, topic_no: 3, name: 'Power' }] }] }), /^Chapter 2 has no topic 7 to keep\.$/);
    refused(await save({ ...ok, after: [one, { ...two, topics: [...two.topics, { was: null, topic_no: 3, name: 'energy' }] }] }), /^Chapter 2 has two topics called "/);
    refused(await save({ ...ok, after: [{ ...one, chapter_id: 'CBSE10SCI01' }, two] }), /^Chapter CBSE10SCI01 isn't one of the chapters of ICSE class 10 Physics\.$/);
    refused(await save({ ...ok, subject: 'Physix' }), /^The subject "Physix" isn't on the site's list\.$/);
  });

  it('renames reach the questions, waiting or approved, which keep their IDs; a save is kept whole or not at all', async () => {
    const q = P(2, 'Work, Energy and Power', 1, 'Work', 'SI unit of work', 'Joule');
    expect((await send([q, { ...q, question: 'Work done by a force at right angles to the motion', answer: 'Zero' }])).rows![0].r.question_ids).toEqual(['ICSE10PHY02T01Q001', 'ICSE10PHY02T01Q002']);
    await val('mod@x.in', `select games.hod_set_status(array['ICSE10PHY02T01Q001'], 'approved', '')`); // an admin steps in on a question nobody was given
    const { loaded, d: first } = await opened();
    let d = first;
    d = renameChapter(d, 'ICSE10PHY02', 'Work, Power and Energy');
    d = renameTopic(d, 'ICSE10PHY02', 't1', 'Work Done');
    // with one change the database refuses, none of the save is kept
    const bad = toSave(G, loaded, d);
    bad.after = bad.after.map((c) => (c.chapter_id === 'ICSE10PHY02' ? { ...c, topics: c.topics.filter((t) => t.was !== 1) } : c));
    refused(await save(bad), /^Topic 1 of Chapter 2 \(ICSE class 10 Physics\) has 2 questions, so it can't be deleted\. Rename it instead\.$/);
    expect(await rows(`select distinct chapter, topic from games.questions`)).toEqual([{ chapter: 'Work, Energy and Power', topic: 'Work' }]);
    expect(await saved(toSave(G, loaded, d))).toBe(2);
    expect(await rows(`select question_id, chapter, topic, status from games.questions order by 1`)).toEqual([
      { question_id: 'ICSE10PHY02T01Q001', chapter: 'Work, Power and Energy', topic: 'Work Done', status: 'approved' },
      { question_id: 'ICSE10PHY02T01Q002', chapter: 'Work, Power and Energy', topic: 'Work Done', status: 'pending' },
    ]);
    expect(await rows(`select question_id, chapter, topic from games.question_bank`)).toEqual([{ question_id: 'ICSE10PHY02T01Q001', chapter: 'Work, Power and Energy', topic: 'Work Done' }]);
    // a question sent under the old name now needs the new one, as the page will say
    refused(await send([{ ...q, question: 'Another?' }]), /is called "Work, Power and Energy" on the list/);
  });

  it('changes a number, or deletes, only while nothing has been sent for it; numbers can trade places in one save', async () => {
    let { loaded, d } = await opened();
    const now = toSave(G, loaded, d);
    const two = (f: (c: (typeof now.after)[number]) => object) => ({ ...now, after: now.after.map((c) => (c.chapter_id === 'ICSE10PHY02' ? f(c) : c)) });
    // the page doesn't offer these; the database refuses them anyway
    refused(await save(two((c) => ({ ...c, chapter_no: 5 }))), /^Chapter 2 \(ICSE class 10 Physics\) has 2 questions, so its number stays: it is part of each question's ID\.$/);
    refused(await save({ ...now, after: now.after.filter((c) => c.chapter_id !== 'ICSE10PHY02') }), /^Chapter 2 \(ICSE class 10 Physics\) has 2 questions, so it can't be deleted\. Rename it instead\.$/);
    refused(await save(two((c) => ({ ...c, topics: c.topics.map((t) => (t.was === 1 ? { ...t, topic_no: 5 } : t)) }))), /^Topic 1 of Chapter 2 \(ICSE class 10 Physics\) has 2 questions, so its number stays/);
    // chapters 1 and 3 have none: they trade places, each with its topics
    d = addChapter(d, 3, 'Machines');
    d = addTopic(d, 'new1', 1, 'Levers');
    d = addTopic(d, 'ICSE10PHY01', 1, 'Moment of a Force');
    expect(await saved(toSave(G, loaded, d))).toBe(3);
    ({ loaded, d } = await opened());
    d = renumberChapter(d, 'ICSE10PHY01', 4);
    d = renumberChapter(d, 'ICSE10PHY03', 1);
    d = renumberChapter(d, 'ICSE10PHY01', 3);
    d = deleteTopic(d, 'ICSE10PHY01', 't1');
    d = renumberTopic(d, 'ICSE10PHY02', 't2', 5);
    expect([changeCount(d), await saved(toSave(G, loaded, d))]).toEqual([4, 4]);
    expect(await rows(`select c.chapter_id, c.name, t.topic_id, t.name topic, t.from_list from games.chapters c left join games.topics t using (chapter_id) order by 1, 3`)).toEqual([
      { chapter_id: 'ICSE10PHY01', name: 'Machines', topic_id: 'ICSE10PHY01T01', topic: 'Levers', from_list: false },
      { chapter_id: 'ICSE10PHY02', name: 'Work, Power and Energy', topic_id: 'ICSE10PHY02T01', topic: 'Work Done', from_list: true },
      { chapter_id: 'ICSE10PHY02', name: 'Work, Power and Energy', topic_id: 'ICSE10PHY02T05', topic: 'Energy', from_list: true },
      { chapter_id: 'ICSE10PHY03', name: 'Force', topic_id: null, topic: null, from_list: null },
    ]);
  });

  it("opens or fixes a chapter's topics; an open chapter takes topics writers add, and a save from before that is refused", async () => {
    let { loaded, d } = await opened();
    d = setOpen(d, 'ICSE10PHY01', false);
    expect(await saved(toSave(G, loaded, d))).toBe(1);
    const pulley = P(1, 'Machines', 2, 'Pulleys', 'Simple machine made of a wheel and a rope', 'Pulley');
    // a topic with a question in it is held to the list: a topic the list doesn't have is refused (an unused one would have been replaced)
    expect((await send([P(1, 'Machines', 1, 'Levers', 'A rigid bar turning on a fixed point', 'Lever')])).error).toBeUndefined();
    refused(await send([pulley]), /no topic 2 on the list/);
    ({ loaded, d } = await opened());
    d = setOpen(d, 'ICSE10PHY01', true);
    expect(await saved(toSave(G, loaded, d))).toBe(1);
    expect((await send([pulley])).error).toBeUndefined();
    refused(await save(toSave(G, loaded, renameChapter(d, 'ICSE10PHY01', 'Simple Machines'))), /changed after you opened them/);
  });

  it("gives up to 20 of a topic's questions, in order, with how many it has", async () => {
    const more = Array.from({ length: 25 }, (_, i) => P(1, 'Machines', 2, 'Pulleys', `Pulley question ${i + 1}`, `Answer ${i + 1}`));
    expect((await send(more)).error).toBeUndefined();
    const r = await val('mod@x.in', `select games.admin_topic_questions('ICSE10PHY01', 2)`);
    expect([r.total, r.questions.length, r.questions[0], r.questions[19].question_id]).toEqual([
      26, 20, { question_id: 'ICSE10PHY01T02Q001', question: 'Simple machine made of a wheel and a rope', answer: 'Pulley', status: 'pending' }, 'ICSE10PHY01T02Q020',
    ]);
    // and a chapter's questions under no topic
    expect((await send([P(3, 'Force', null, '', 'SI unit of force', 'Newton')])).error).toBeUndefined();
    expect(await val('mod@x.in', `select games.admin_topic_questions('ICSE10PHY03', null)`)).toMatchObject({ total: 1, questions: [{ question_id: 'ICSE10PHY03T00Q001' }] });
  });

  it('notes every change, newest first, with who made it', async () => {
    const log = (await val('mod@x.in', 'select games.admin_list()')).log as Json[];
    expect(log[0]).toMatchObject({ by: 'mod@x.in', action: 'topics', detail: 'Chapter 1 (ICSE class 10 Physics): topics opened.' });
    expect(new Set(log.map((l) => l.action))).toEqual(new Set(['add', 'rename', 'renumber', 'delete', 'topics']));
    expect(log.map((l) => l.detail)).toEqual(expect.arrayContaining([
      'Chapter 2 (ICSE class 10 Physics) topic 1: "Work" renamed "Work Done".',
      'Chapter 1 (ICSE class 10 Physics) "Force" is now chapter 3.',
      'Chapter 3 (ICSE class 10 Physics) topic 1 "Moment of a Force" deleted.',
      'Chapter 2 (ICSE class 10 Physics) topic 2 "Energy" is now topic 5.',
    ]));
  });

  it('saves several subjects at once (Bulk add), all of them or none', async () => {
    const list = (await val('mod@x.in', 'select games.admin_list()')).chapters;
    const bulk = readBulk('Board: ICSE\nClass: 10\nSubject: Chemistry\n1. Periodic Table\n- Periodicity\n\nSubject: Biology\n1. Cell Cycle', list);
    expect(bulk.problems).toEqual([]);
    const saves = bulk.groups.map((g) => toSave(g.group, g.loaded, g.draft));
    const stale = [saves[0], { ...saves[1], before: [{ chapter_id: 'ICSE10BIO01', chapter_no: 1, name: 'Old', open: true, topics: [] }] }];
    refused(await save(stale), /^The chapters of ICSE class 10 Biology changed after you opened them/);
    expect(await rows(`select count(*)::int n from games.chapters where subject in ('Chemistry', 'Biology')`)).toEqual([{ n: 0 }]);
    expect(await saved(saves)).toBe(3);
    expect(await rows(`select c.chapter_id, t.topic_id from games.chapters c left join games.topics t using (chapter_id) where c.subject in ('Chemistry', 'Biology') order by 1`)).toEqual([
      { chapter_id: 'ICSE10BIO01', topic_id: null }, { chapter_id: 'ICSE10CHE01', topic_id: 'ICSE10CHE01T01' },
    ]);
    refused(await save([]), /^Save between 1 and 200 subjects at a time\.$/);
    refused(await save([saves[0], 'x']), /changed after you opened them|Each subject to save must be one object/);
  });
});

describe('Get questions: giving batches to reviewers', () => {
  const E = (cls: number, board: string, text: string, no = 1) => Q(text, 'Answer', {
    chapter_id: `${board === 'CBSE' ? 'CBSE' : 'ICSE'}${String(cls).padStart(2, '0')}ENG01`, topic_id: null, topic_no: null, topic: '', board, class: cls, subject: 'English', chapter_no: no, chapter: 'Prose',
  });
  /** `other`: another board than their own, which the page asks for once they have said yes to it (lowest class first, up to their own). */
  const claim = (email: string, board: string, grade: number, subjects: string[] = [], want = 3, other = false) =>
    value(email, 'select games.claim_batches($1, $2, $3::text[], $4, $5)', [board, grade, subjects, want, other]) as Promise<{ claimed: string[]; holding: string[]; next_board: string | null }>;
  let batches: Record<string, string>;
  /** A batch of more than one chapter, as an older version of the site could send: submit_batch refuses one now, so the rows are joined by hand. */
  const legacyMixed = async (who: string, qs: unknown[]) => {
    const ids: string[] = [];
    for (const q of qs) ids.push((await sent(who, [q]) as { batch_id: string }).batch_id);
    await admin('update games.questions set batch_id = $1 where batch_id = any($2)', [ids[0], ids]);
    await admin('delete from games.batches where batch_id = any($1) and batch_id <> $2', [ids, ids[0]]);
    return ids[0];
  };

  beforeAll(async () => {
    await admin("delete from games.questions where status = 'pending'"); // start with nothing waiting
    await admin(`insert into games.team (email, role, name) values ('hod2@x.in', 'hod', 'Second Hod') on conflict do nothing`);
    await admin(`insert into games.chapters (chapter_id, board, class, subject, chapter_no, name) values
      ('CBSE08ENG01', 'CBSE', 8, 'English', 1, 'Prose'), ('CBSE10ENG01', 'CBSE', 10, 'English', 1, 'Prose'),
      ('CBSE12ENG01', 'CBSE', 12, 'English', 1, 'Prose'), ('ICSE10ENG01', 'ICSE', 10, 'English', 1, 'Prose') on conflict do nothing`);
    const one = async (who: string, qs: unknown[]) => (await sent(who, qs) as { batch_id: string }).batch_id;
    batches = {
      c8: await one('ann@x.in', [E(8, 'CBSE', 'Claim test eight')]),
      c10: await one('ben@x.in', [E(10, 'CBSE', 'Claim test ten')]),
      c12: await one('fay@x.in', [E(12, 'CBSE', 'Claim test twelve')]),
      i10: await one('dan@x.in', [E(10, 'ICSE', 'Claim test icse')]),
      mixed: await legacyMixed('eve@x.in', [E(8, 'CBSE', 'Claim test mixed eight'), E(12, 'CBSE', 'Claim test mixed twelve')]),
    };
  });

  it('gives a reviewer batches of their board at or below their grade, the highest grade first, never a mixed or higher one', async () => {
    const got = await claim('hod@x.in', 'CBSE', 10, ['English']);
    expect([...got.claimed].sort()).toEqual([batches.c10, batches.c8].sort()); // not the ICSE, higher-grade or mixed ones
    expect([...got.holding].sort()).toEqual([...got.claimed].sort());
    // and nothing more while a batch of theirs still has a question waiting: Get questions comes back when all are decided
    const more = await claim('hod@x.in', 'CBSE', 10, ['English']);
    expect(more.claimed).toEqual([]);
    expect([...more.holding].sort()).toEqual([...got.claimed].sort());
  });

  it('never gives a batch somebody holds to anyone else; someone holding nothing waiting is given up to three', async () => {
    expect((await claim('hod2@x.in', 'CBSE', 10, ['English'])).claimed).toEqual([]);
    expect((await claim('hod2@x.in', 'CBSE', 12, ['English'])).claimed.sort()).toEqual([batches.c12, batches.mixed].sort()); // a higher grade takes the rest
    expect(await count('games.claims')).toBe(4);
    expect(await count('games.claim_log')).toBe(4); // one row per batch given
  });

  it('a held batch can only be approved or rejected by its holder or an admin', async () => {
    refused(await decide('hod2@x.in', ['CBSE10ENG01T00Q001'], 'approved'), /^Some of these questions are not in a batch you were given\. Press Get questions\.$/); // someone else's: and it says nothing of who holds it
    expect((await decide('hod@x.in', ['CBSE10ENG01T00Q001'], 'approved')).error).toBeUndefined();
    expect((await decide('mod@x.in', ['CBSE08ENG01T00Q001'], 'approved')).error).toBeUndefined();
  });

  it('shows a reviewer only the waiting questions of the batches they hold: no names, no emails, nobody else\'s', async () => {
    const mine = await value('hod2@x.in', 'select games.my_waiting()') as Json[];
    expect([...new Set(mine.map((q) => q.batch_id))].sort()).toEqual([batches.c12, batches.mixed].sort()); // the others have nothing waiting any more
    expect(mine.every((q) => q.status === 'pending' && q.sent_at)).toBe(true);
    expect(JSON.stringify(mine)).not.toMatch(/@|reviewed_by|teacher/);
    expect(await value('ann@x.in', 'select games.my_waiting()')).toEqual([]); // holding nothing, they see nothing, however much is waiting
    refused(await as('stranger@x.in', 'select games.my_waiting()'), /Only people on the games team/);
  });

  it('a reviewer decides only what they were given, or what they decided themselves; an admin can step in anywhere', async () => {
    await admin(`insert into games.team (email, role) values ('kim@x.in', 'member') on conflict (email) do update set role = 'member'`);
    const loose = await sent('ben@x.in', [E(8, 'CBSE', 'Nobody holds this question')]) as { batch_id: string; question_ids: string[] };
    refused(await decide('kim@x.in', loose.question_ids, 'approved'), /^Some of these questions are not in a batch you were given\. Press Get questions\.$/);
    expect((await decide('mod@x.in', loose.question_ids, 'pending')).error).toBeUndefined(); // an admin may (nothing to change here)
    await admin(`insert into games.claims (batch_id, reviewer) values ($1, 'kim@x.in')`, [loose.batch_id]);
    expect((await decide('kim@x.in', loose.question_ids, 'approved')).rows![0].r).toEqual({ changed: loose.question_ids, skipped: [] });
    // the hold ends (given back, or lapsed and taken): what they decided is still theirs to change, and nobody else's
    await admin('delete from games.claims where batch_id = $1', [loose.batch_id]);
    refused(await decide('ann@x.in', loose.question_ids, 'pending'), /not in a batch you were given/);
    expect((await decide('kim@x.in', loose.question_ids, 'rejected', 'Changed my mind.')).rows![0].r.changed).toEqual(loose.question_ids);
    expect(await value('kim@x.in', `select games.my_decided('rejected')`)).toHaveLength(1);
    expect(await value('kim@x.in', `select games.my_decided('approved')`)).toEqual([]);
    await admin('delete from games.batches where batch_id = $1', [loose.batch_id]); // so it is not given to anyone in the tests below
  });

  it('a send with questions of two chapters is refused whole: one batch is one chapter', async () => {
    const before = await count('games.batches');
    refused(await send('ann@x.in', [E(8, 'CBSE', 'Two chapters one'), E(12, 'CBSE', 'Two chapters two')]), /^A batch is one chapter: send each chapter on its own\.$/);
    expect(await count('games.batches')).toBe(before);
    expect(await count(`games.questions where question like 'Two chapters%'`)).toBe(0);
  });

  it('taking someone off the team gives their held batches back at once', async () => {
    await admin(`insert into games.team (email, role) values ('lou@x.in', 'member') on conflict (email) do update set role = 'member'`);
    const held = await sent('ben@x.in', [E(8, 'CBSE', 'Lou holds this question')]) as { batch_id: string };
    await admin(`insert into games.claims (batch_id, reviewer) values ($1, 'lou@x.in')`, [held.batch_id]);
    expect((await as('mod@x.in', `select games.admin_remove('lou@x.in')`)).error).toBeUndefined();
    expect(await count(`games.claims where reviewer = 'lou@x.in'`)).toBe(0);
    await admin('delete from games.batches where batch_id = $1', [held.batch_id]);
  });

  it('only HoDs and admins can ask, and only admins read the stats', async () => {
    refused(await as('stranger@x.in', `select games.claim_batches('CBSE', 10, '{}', 3)`), /Only people on the games team/);
    refused(await as('hod@x.in', 'select games.claim_stats()'), /Only a games admin/);
    refused(await as('hod@x.in', `select games.claim_batches('CBSE', 0, '{}', 3)`), /Pick your grade/);
    refused(await as('hod@x.in', `select games.claim_batches('', 10, '{}', 3)`), /Pick your board/);
    const stats = await value('mod@x.in', 'select games.claim_stats()') as { reviewer: string; batches: number; questions: number; approved: number }[];
    const hod = stats.find((s) => s.reviewer === 'hod@x.in')!;
    expect(hod).toMatchObject({ name: 'Mrs Hod', batches: 2, questions: 2 });
    expect(hod.approved).toBeGreaterThan(0); // everything they have approved, ever
  });

  it('a member can approve and be given what others wrote, but never approves or rejects their own questions', async () => {
    await admin(`insert into games.team (email, role) values ('gus@x.in', 'member') on conflict (email) do update set role = 'member'`);
    const own = await sent('gus@x.in', [E(10, 'CBSE', 'Claim test from a member')]) as { batch_id: string; question_ids: string[] };
    // a member is given batches too, but never their own
    const got = await claim('gus@x.in', 'CBSE', 12, ['English'], 10);
    expect(got.claimed).not.toContain(own.batch_id);
    refused(await decide('gus@x.in', own.question_ids, 'approved'), /You can't approve or reject your own questions/);
    refused(await decide('gus@x.in', own.question_ids, 'rejected', 'no'), /your own questions/);
    // another member approves it (once Get questions has given it to them)
    refused(await decide('ann@x.in', own.question_ids, 'approved'), /not in a batch you were given/);
    await admin(`insert into games.claims (batch_id, reviewer) values ($1, 'ann@x.in') on conflict (batch_id) do update set reviewer = 'ann@x.in', seen_at = now()`, [own.batch_id]);
    expect((await decide('ann@x.in', own.question_ids, 'approved')).error).toBeUndefined();
    await admin('delete from games.claims where batch_id = $1', [own.batch_id]);
  });

  it('a hold is a lease the page keeps renewing; one that lapses (tab closed, person away) can be taken by someone else', async () => {
    // renewing keeps it: still theirs a while after, and the hold's time moves on
    await admin(`update games.claims set seen_at = now() - interval '90 seconds' where batch_id = '${batches.c12}'`);
    expect(await value('hod2@x.in', 'select games.claims_keepalive()')).toContain(batches.c12);
    expect((await admin(`select seen_at > now() - interval '1 minute' as fresh from games.claims where batch_id = '${batches.c12}'`))[0].fresh).toBe(true);
    expect((await claim('hod@x.in', 'CBSE', 12, ['English'], 1)).claimed).toEqual([]); // still held by hod2
    // after 2 minutes without a renewal it lapses: it is no longer theirs, and renewing does not bring it back
    await admin(`update games.claims set seen_at = now() - interval '3 minutes' where batch_id = '${batches.c12}'`);
    expect(await value('hod2@x.in', 'select games.claims_keepalive()')).not.toContain(batches.c12);
    expect((await value('hod2@x.in', 'select games.my_waiting()') as Json[]).filter((q) => q.batch_id === batches.c12)).toEqual([]);
    expect((await claim('hod@x.in', 'CBSE', 12, ['English'], 1)).claimed).toEqual([batches.c12]);
    refused(await decide('hod2@x.in', ['CBSE12ENG01T00Q001'], 'approved'), /not in a batch you were given/);
    expect(await count('games.claims')).toBe(4);
  });

  it('preferred subjects: the more of a batch is in them the earlier it comes, whatever its age; with none picked, the highest grade first', async () => {
    await admin(`insert into games.chapters (chapter_id, board, class, subject, chapter_no, name) values ('CBSE07ENG01', 'CBSE', 7, 'English', 1, 'Prose'), ('CBSE07MAT01', 'CBSE', 7, 'Mathematics', 1, 'Numbers') on conflict do nothing`);
    const M = (cls: number, subject: string, code: string, text: string) => Q(text, 'Answer', { chapter_id: `CBSE0${cls}${code}01`, topic_id: null, topic_no: null, topic: '', board: 'CBSE', class: cls, subject, chapter_no: 1, chapter: code === 'ENG' ? 'Prose' : 'Numbers' });
    // older: one English question among three Mathematics ones; newer: all English
    const mixed = await legacyMixed('ann@x.in', [M(7, 'English', 'ENG', 'Pref test one'), M(7, 'Mathematics', 'MAT', 'Pref test two'), M(7, 'Mathematics', 'MAT', 'Pref test three'), M(7, 'Mathematics', 'MAT', 'Pref test four')]);
    const allEnglish = (await sent('ben@x.in', [M(7, 'English', 'ENG', 'Pref test five'), M(7, 'English', 'ENG', 'Pref test six')]) as { batch_id: string }).batch_id;
    expect((await claim('dee@x.in', 'CBSE', 7, ['English'], 1)).claimed).toEqual([allEnglish]);
    await admin(`delete from games.claims where batch_id = '${allEnglish}'`);
    // Mathematics first for someone who picks it: the mixed batch has more of it
    expect((await claim('dee@x.in', 'CBSE', 7, ['Mathematics'], 1)).claimed).toEqual([mixed]);
  });

  it('gives a person all of their board up to their class; another board is offered when theirs runs out, lowest class first, never above', async () => {
    await admin(`insert into games.team (email, role) values ('oli@x.in', 'member') on conflict (email) do update set role = 'member'`);
    await admin(`insert into games.chapters (chapter_id, board, class, subject, chapter_no, name) values
      ('ICSE08ENG01', 'ICSE', 8, 'English', 1, 'Prose'), ('ICSE09ENG01', 'ICSE', 9, 'English', 1, 'Prose'), ('ICSE12ENG01', 'ICSE', 12, 'English', 1, 'Prose') on conflict do nothing`);
    const I = (cls: number, text: string) => Q(text, 'Answer', { chapter_id: `ICSE${String(cls).padStart(2, '0')}ENG01`, topic_id: null, topic_no: null, topic: '', board: 'ICSE', class: cls, subject: 'English', chapter_no: 1, chapter: 'Prose' });
    const made: Record<string, string> = {};
    made.i12 = (await sent('ann@x.in', [I(12, 'Other board twelve')]) as { batch_id: string }).batch_id;
    made.i9 = (await sent('ben@x.in', [I(9, 'Other board nine')]) as { batch_id: string }).batch_id;
    made.i8 = (await sent('dan@x.in', [I(8, 'Other board eight')]) as { batch_id: string }).batch_id;
    const free = (who: string) => admin('delete from games.claims where reviewer = $1', [who]);
    // their own board: everything up to their class (never class 12 for a class 10 student)
    const own = await claim('oli@x.in', 'ICSE', 10, [], 3);
    expect(own.claimed).toEqual(expect.arrayContaining([made.i9, made.i8]));
    expect(own.claimed).not.toContain(made.i12);
    await free('oli@x.in');
    // a board with nothing for them: nothing is given, and the board that has something is named (not the one asked for)
    const none = await claim('oli@x.in', 'Nowhere Board', 10);
    expect(none.claimed).toEqual([]);
    expect(none.holding).toEqual([]);
    expect(['CBSE', 'ICSE']).toContain(none.next_board);
    // another board once they say yes: the lowest class first, going up to theirs
    const other = await claim('oli@x.in', 'ICSE', 10, [], 3, true);
    expect(other.claimed.slice(0, 2)).toEqual([made.i8, made.i9]);
    expect(other.claimed).not.toContain(made.i12);
    await free('oli@x.in');
    // when something is given or held, no other board is offered
    expect((await claim('oli@x.in', 'ICSE', 10, [], 1)).next_board).toBeNull();
    await free('oli@x.in');
    await admin('delete from games.batches where batch_id = any($1)', [Object.values(made)]);
  });

  it('gives at most three batches, however many are asked for', async () => {
    await admin(`insert into games.team (email, role) values ('ned@x.in', 'member') on conflict (email) do update set role = 'member'`);
    const made: string[] = [];
    for (const who of ['ann@x.in', 'ben@x.in', 'dan@x.in', 'eve@x.in', 'fay@x.in']) made.push((await sent(who, [E(8, 'CBSE', `Cap test from ${who}`)]) as { batch_id: string }).batch_id);
    const got = await claim('ned@x.in', 'CBSE', 12, [], 10);
    expect(got.claimed).toHaveLength(3);
    await admin('delete from games.claims where reviewer = $1', ['ned@x.in']);
    await admin('delete from games.batches where batch_id = any($1)', [made]);
  });

  it('a person can\'t change what someone else decided, even in a batch they now hold', async () => {
    await admin(`insert into games.team (email, role) values ('lou@x.in', 'member') on conflict (email) do update set role = 'member'`);
    const dd = await sent('ben@x.in', [E(8, 'CBSE', 'Decided by one, held by another')]) as { batch_id: string; question_ids: string[] };
    await admin(`insert into games.claims (batch_id, reviewer) values ($1, 'kim@x.in')`, [dd.batch_id]);
    expect((await decide('kim@x.in', dd.question_ids, 'approved')).error).toBeUndefined();
    await admin(`update games.claims set reviewer = 'lou@x.in', seen_at = now() where batch_id = $1`, [dd.batch_id]); // kim's hold lapsed and lou took it over
    refused(await decide('lou@x.in', dd.question_ids, 'rejected', 'No.'), /not in a batch you were given/);
    expect((await admin('select status from games.questions where question_id = $1', [dd.question_ids[0]]))[0].status).toBe('approved');
    expect((await decide('kim@x.in', dd.question_ids, 'pending')).error).toBeUndefined(); // their own decision is still theirs to change
    await admin('delete from games.batches where batch_id = $1', [dd.batch_id]);
  });

  it('renews a hold for at most three hours, then lets it lapse', async () => {
    const held = await sent('ben@x.in', [E(8, 'CBSE', 'Held for hours')]) as { batch_id: string };
    await admin(`insert into games.claims (batch_id, reviewer, claimed_at, seen_at) values ($1, 'kim@x.in', now() - interval '4 hours', now() - interval '1 minute')`, [held.batch_id]);
    await value('kim@x.in', 'select games.claims_keepalive()');
    expect((await admin('select seen_at < now() - interval \'30 seconds\' as old from games.claims where batch_id = $1', [held.batch_id]))[0].old).toBe(true); // not renewed
    await admin('delete from games.batches where batch_id = $1', [held.batch_id]);
  });

  it('a question with no topic does not delete the unused topics of a chapter the list fixes', async () => {
    await admin(`insert into games.chapters (chapter_id, board, class, subject, chapter_no, name) values ('CBSE06ENG01', 'CBSE', 6, 'English', 1, 'Prose') on conflict do nothing`);
    await admin(`insert into games.topics (topic_id, chapter_id, topic_no, name, from_list) values ('CBSE06ENG01T01', 'CBSE06ENG01', 1, 'Poems', true) on conflict do nothing`);
    refused(await send('ann@x.in', [Q('No topic here?', 'Answer', { chapter_id: 'CBSE06ENG01', topic_id: null, topic_no: null, topic: '', board: 'CBSE', class: 6, subject: 'English', chapter_no: 1, chapter: 'Prose' })]), /has no topic/);
    expect(await count(`games.topics where chapter_id = 'CBSE06ENG01'`)).toBe(1);
  });

  it('the sign-in\'s name is taken once and never replaces the team\'s own', async () => {
    await admin(`update games.team set name = 'Ann Real' where email = 'ann@x.in'`);
    await value('ann@x.in', 'select games.my_role()', [], { name: 'Someone Else' });
    expect((await admin(`select name from games.team where email = 'ann@x.in'`))[0].name).toBe('Ann Real');
  });

  it('the team page: HoDs and admins see what each person approved and rejected, last 7 days and all time; members and strangers do not', async () => {
    refused(await as('ann@x.in', 'select games.team_activity()'), /Only HoDs and admins/);
    refused(await as('stranger@x.in', 'select games.team_activity()'), /Only HoDs and admins/);
    const from = async (who: string) => await value(who, 'select games.team_activity()') as { email: string; role: string; approved_week: number; rejected_week: number; approved_all: number; rejected_all: number }[];
    const base = (await from('hod@x.in')).find((p) => p.email === 'hod2@x.in')!;
    // two approved and one rejected by hod2 now, plus one approved and one rejected long ago
    const qs = await sent('ann@x.in', ['Activity one', 'Activity two', 'Activity three'].map((t) => Q(t, 'Fine')));
    const ids = qs.question_ids as string[];
    const give = (batch: string) => admin(`insert into games.claims (batch_id, reviewer) values ($1, 'hod2@x.in') on conflict (batch_id) do update set reviewer = 'hod2@x.in', seen_at = now()`, [batch]);
    await give(qs.batch_id);
    await decide('hod2@x.in', [ids[0], ids[1]], 'approved');
    await decide('hod2@x.in', [ids[2]], 'rejected', 'Not needed.');
    const old = await sent('ben@x.in', ['Activity four', 'Activity five'].map((t) => Q(t, 'Fine')));
    await give(old.batch_id);
    await decide('hod2@x.in', [old.question_ids[0]], 'approved');
    await decide('hod2@x.in', [old.question_ids[1]], 'rejected', 'Too old.');
    await admin(`update games.questions set reviewed_at = now() - interval '10 days' where question_id = any($1::text[])`, [old.question_ids]);
    const now = (await from('mod@x.in')).find((p) => p.email === 'hod2@x.in')!; // an admin sees it too
    expect([now.approved_week - base.approved_week, now.rejected_week - base.rejected_week]).toEqual([2, 1]);
    expect([now.approved_all - base.approved_all, now.rejected_all - base.rejected_all]).toEqual([3, 2]);
    // everyone on the team is listed except the moderator: members first, then HoDs, then admins; nothing decided shows as 0
    const all = await from('hod@x.in');
    expect(all.some((p) => p.email === 'mod@x.in')).toBe(false);
    const order = all.map((p) => ({ member: 0, hod: 1, admin: 2 })[p.role as 'member']);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(all[0].role).toBe('member');
    expect(all.find((p) => p.email === 'zed@x.in')).toMatchObject({ approved_week: 0, rejected_all: 0 });
  });

  it('giving holds back at once frees them for others, and only the caller\'s own', async () => {
    const mine = (await value('hod@x.in', 'select games.claims_keepalive()')) as string[];
    expect(mine.length).toBeGreaterThan(0);
    expect(await value('hod@x.in', 'select games.release_claims()')).toBe(mine.length);
    expect(await value('hod@x.in', 'select games.claims_keepalive()')).toEqual([]);
    expect(await value('hod2@x.in', 'select games.claims_keepalive()')).not.toEqual([]); // hod2's are untouched
    refused(await as('stranger@x.in', 'select games.release_claims()'), /Only people on the games team/);
    refused(await as('stranger@x.in', 'select games.claims_keepalive()'), /Only people on the games team/);
  });
});


describe('Skip batch and the from-memory flag', () => {
  const E7 = (text: string) => Q(text, 'Answer', { chapter_id: 'CBSE07ENG01', topic_id: null, topic_no: null, topic: '', board: 'CBSE', class: 7, subject: 'English', chapter_no: 1, chapter: 'Prose' });
  const hold = (batch: string, who: string) => admin(`insert into games.claims (batch_id, reviewer) values ($1, $2) on conflict (batch_id) do update set reviewer = excluded.reviewer, claimed_at = now(), seen_at = now()`, [batch, who]);
  const claim = (email: string, skip: string[]) =>
    value(email, 'select games.claim_batches($1, $2, $3::text[], $4, $5, $6::text[])', ['CBSE', 7, [], 3, false, skip]) as Promise<{ claimed: string[]; holding: string[] }>;

  beforeAll(async () => {
    await admin(`insert into games.chapters (chapter_id, board, class, subject, chapter_no, name) values ('CBSE07ENG01', 'CBSE', 7, 'English', 1, 'Prose') on conflict do nothing`);
  });

  it('a question sent with from_memory keeps the flag, and the reviewer\'s lists carry it; one sent without is not flagged', async () => {
    const r = await sent('ann@x.in', [{ ...Q('Memory flag question one', 'Alpha'), from_memory: true }, Q('Memory flag question two', 'Beta')]) as { question_ids: string[]; batch_id: string };
    expect(await admin('select from_memory from games.questions where question_id = any($1::text[]) order by question', [r.question_ids])).toEqual([{ from_memory: true }, { from_memory: false }]);
    await hold(r.batch_id, 'hod@x.in');
    const mine = (await value('hod@x.in', 'select games.my_waiting()')) as Json[];
    expect(mine.filter((q) => q.batch_id === r.batch_id).map((q) => [q.question, q.from_memory]).sort()).toEqual([['Memory flag question one', true], ['Memory flag question two', false]]);
    await admin('delete from games.claims where batch_id = $1', [r.batch_id]);
  });

  it('release_batch gives back one batch of the caller\'s and no other, and says whether it did', async () => {
    const a = (await sent('ann@x.in', [E7('Release batch test one')]) as { batch_id: string }).batch_id;
    const b = (await sent('ben@x.in', [E7('Release batch test two')]) as { batch_id: string }).batch_id;
    await hold(a, 'hod@x.in'); await hold(b, 'hod@x.in');
    expect(await value('hod2@x.in', 'select games.release_batch($1)', [a])).toBe(0); // not theirs: nothing happens
    expect(await value('hod@x.in', 'select games.release_batch($1)', [a])).toBe(1);
    expect(await value('hod@x.in', 'select games.release_batch($1)', [a])).toBe(0); // already gone
    expect((await admin('select batch_id from games.claims where batch_id = any($1::text[]) order by 1', [[a, b]])).map((x) => x.batch_id)).toEqual([b]); // the other one is still held
    expect(await value('hod@x.in', 'select games.release_batch($1)', [''])).toBe(0);
    refused(await as('stranger@x.in', 'select games.release_batch($1)', [b]), /Only people on the games team/);
    await admin('delete from games.claims where batch_id = any($1::text[])', [[a, b]]);
  });

  it('Get questions never gives a batch the person skipped (the list is sent from their own device), and gives it to others', async () => {
    await admin(`delete from games.claims`);
    await admin(`delete from games.questions where chapter_id = 'CBSE07ENG01'`);
    const a = (await sent('ann@x.in', [E7('Skip list batch one')]) as { batch_id: string }).batch_id;
    const b = (await sent('ben@x.in', [E7('Skip list batch two')]) as { batch_id: string }).batch_id;
    // batches other tests left waiting are held by someone else for this test, so only a and b can be given
    await admin(`insert into games.claims (batch_id, reviewer) select distinct q.batch_id, 'parked@x.in' from games.questions q where q.status = 'pending' and q.batch_id <> all($1::text[])`, [[a, b]]);
    const first = await claim('hod2@x.in', [a]);
    expect(first.claimed).toContain(b);
    expect(first.claimed).not.toContain(a);
    await admin('delete from games.claims where reviewer = $1', ['hod2@x.in']);
    expect((await claim('hod2@x.in', [a, b])).claimed).toEqual([]); // both skipped: nothing for them
    expect((await claim('hod@x.in', [])).claimed.sort()).toEqual([a, b].sort()); // someone who skipped nothing is given both
    await admin(`delete from games.claims where reviewer <> 'parked@x.in'`);
    // an empty list, or none at all, behaves as before
    expect((await value('hod2@x.in', 'select games.claim_batches($1, $2, $3::text[], $4, $5)', ['CBSE', 7, [], 3, false]) as { claimed: string[] }).claimed.sort()).toEqual([a, b].sort());
    await admin('delete from games.claims');
  });
});

describe('Edit on Approve questions', () => {
  const E7 = (text: string, x: object = {}) => Q(text, 'Answer', { chapter_id: 'CBSE07ENG01', topic_id: null, topic_no: null, topic: '', board: 'CBSE', class: 7, subject: 'English', chapter_no: 1, chapter: 'Prose', ...x });
  const edit = (email: string, id: string, q: string, a: string, also: string[] = [], fill: string | null = null, wrong: string[] = []) =>
    as(email, 'select games.edit_question($1, $2, $3, $4::text[], $5, $6::text[]) r', [id, q, a, also, fill, wrong]);
  beforeAll(async () => {
    await admin(`insert into games.chapters (chapter_id, board, class, subject, chapter_no, name) values ('CBSE07ENG01', 'CBSE', 7, 'English', 1, 'Prose') on conflict do nothing`);
  });

  it('the person holding the batch edits a waiting question: it is checked like a sent one, marked edited, and how it was is kept', async () => {
    const r = await sent('ann@x.in', [E7('Edit test the rusting one', { answer: 'Rusting', fill: 'Iron rusting is called ___.', wrong_options: ['Melting', 'Boiling'] }), E7('Edit test the other one')]) as { batch_id: string; question_ids: string[] };
    const [id, other] = r.question_ids;
    await admin(`insert into games.claims (batch_id, reviewer) values ($1, 'hod@x.in')`, [r.batch_id]);
    // the Fill sentence repeats the answer next to the gap: one word fixed
    expect((await edit('hod@x.in', id, 'Edit test the rusting one', 'Rusting', [], 'The slow change of iron in damp air is called ___.', ['Melting', 'Boiling'])).error).toBeUndefined();
    expect(await admin('select fill, edited from games.questions where question_id = $1', [id])).toEqual([{ fill: 'The slow change of iron in damp air is called ___.', edited: true }]);
    const kept = await admin('select edited_by, before, after from games.question_edits where question_id = $1', [id]);
    expect(kept).toEqual([{ edited_by: 'hod@x.in', before: { question: 'Edit test the rusting one', answer: 'Rusting', also: [], fill: 'Iron rusting is called ___.', wrong_options: ['Melting', 'Boiling'] },
      after: { question: 'Edit test the rusting one', answer: 'Rusting', also: [], fill: 'The slow change of iron in damp air is called ___.', wrong_options: ['Melting', 'Boiling'] } }]);
    // the same again changes nothing and keeps no second copy; the other question is not marked
    await edit('hod@x.in', id, 'Edit test the rusting one', 'Rusting', [], 'The slow change of iron in damp air is called ___.', ['Melting', 'Boiling']);
    expect(await admin('select count(*)::int n from games.questions q join games.question_edits e using (question_id) where q.question_id = $1', [id])).toEqual([{ n: 1 }]);
    expect(await admin('select edited from games.questions where question_id = $1', [other])).toEqual([{ edited: false }]);
    // my_waiting carries the mark
    expect(((await value('hod@x.in', 'select games.my_waiting()')) as Json[]).find((q) => q.question_id === id)?.edited).toBe(true);
    // the same checks as a sent question
    refused(await edit('hod@x.in', id, '', 'Rusting'), /question needs 1 to 300/);
    refused(await edit('hod@x.in', id, 'Q', 'Rusting', [], 'No gap here.'), /exactly one ___/);
    refused(await edit('hod@x.in', id, 'Q', 'Rusting', [], null, ['rusting']), /not the answer/);
    refused(await edit('hod@x.in', id, 'Q', 'Rusting', ['Rusting']), /not the answer/);
    refused(await edit('hod@x.in', id, 'Q', 'Rusting', [], null, ['Iron', 'iron']), /once/);
    refused(await edit('hod@x.in', id, 'Q', 'Rusting', [], null, ['a', 'b', 'c', 'd', 'e', 'f']), /at most 5 other answers and 5 wrong options/);
    // a refused edit changes nothing
    expect(await admin('select question from games.questions where question_id = $1', [id])).toEqual([{ question: 'Edit test the rusting one' }]);
    refused(await edit('hod@x.in', id, 'Edit test the other one', 'Rusting'), /already has that question/);
    // only the person holding it (or an admin), only while it waits, and never someone off the team
    refused(await edit('hod2@x.in', id, 'Q', 'A'), /not waiting in a batch you were given/);
    refused(await edit('stranger@x.in', id, 'Q', 'A'), /Only people on the games team/);
    expect((await edit('mod@x.in', id, 'Edit test the rusting one', 'Rust')).error).toBeUndefined();
    await decide('hod@x.in', [id], 'approved');
    refused(await edit('hod@x.in', id, 'Q', 'A'), /not waiting in a batch you were given/);
    refused(await as('hod@x.in', 'select * from games.question_edits'), /permission denied/);
    refused(await run(db, 'anon', {}, 'select games.edit_question($1, $2, $3)', [id, 'Q', 'A']), /permission denied/);
    await admin('delete from games.claims where batch_id = $1', [r.batch_id]);
  });
});

describe("The team's target", () => {
  type Target = { unit: string; amount: number; period: string; starts_at: string; ends_at: string; set_by: string; mine: number; people?: { email: string; done: number }[] | null } | null;
  const target = async (who: string) => await value(who, 'select games.target()') as Target;
  const set = (who: string, unit: string, amount: number, period: string, ends: string | null = null, reset = false) =>
    as(who, 'select games.set_target($1, $2, $3, $4::timestamptz, $5) r', [unit, amount, period, ends, reset]);
  beforeAll(async () => { await admin(`insert into games.team (email, role) values ('tgt@x.in', 'member') on conflict (email) do nothing`); });
  afterAll(async () => { await admin('delete from games.target'); });

  it('only HoDs and admins set it; everyone on the team reads it, with their own progress, and only HoDs and admins see everyone\'s', async () => {
    await admin('delete from games.target');
    expect(await target('ann@x.in')).toBeNull();
    refused(await set('ann@x.in', 'batches', 6, 'week'), /Only HoDs and admins/);
    refused(await set('stranger@x.in', 'batches', 6, 'week'), /Only HoDs and admins/);
    refused(await as('stranger@x.in', 'select games.target()'), /Only people on the games team/);
    refused(await run(db, 'anon', {}, 'select games.target()'), /permission denied/);
    refused(await set('hod@x.in', 'pages', 6, 'week'), /batches or questions/);
    refused(await set('hod@x.in', 'batches', 0, 'week'), /from 1 to 10000/);
    refused(await set('hod@x.in', 'batches', 6, 'date'), /Type the date/);
    refused(await set('hod@x.in', 'batches', 6, 'date', new Date(Date.now() - 86_400_000).toISOString()), /already passed/);
    refused(await set('hod@x.in', 'batches', 6, 'date', new Date(Date.now() + 400 * 86_400_000).toISOString()), /at most a year/);
    expect((await set('hod@x.in', 'batches', 6, 'week')).error).toBeUndefined();
    const t = (await target('hod@x.in'))!;
    // only members work towards it: an HoD or admin has no count of their own and is not in the list (owner, 20 December 2026)
    expect(t).toMatchObject({ unit: 'batches', amount: 6, period: 'week', mine: null });
    expect((await target('ann@x.in'))?.mine).toBe(0);
    expect(t.people?.length).toBeGreaterThan(0);
    expect(t.people?.every((p) => (p as { role?: string }).role === 'member')).toBe(true);
    expect(t.people?.some((p) => p.email === 'hod@x.in')).toBe(false);
    expect(new Date(t.ends_at).getTime() - new Date(t.starts_at).getTime()).toBe(7 * 86_400_000);
    expect(t.people?.some((p) => p.email === 'ann@x.in')).toBe(true);
    expect(t.people?.some((p) => p.email === 'mod@x.in')).toBe(false);
    expect((await target('ann@x.in'))?.people).toBeNull();
    refused(await as('hod@x.in', 'select * from games.target'), /permission denied/);
    refused(await as('hod@x.in', 'select games.target_done($1, null)', ['hod@x.in']), /permission denied/);
  });

  it('counts questions decided since the start, and a batch once nothing of it is left waiting or it went back; reset starts again', async () => {
    await set('hod@x.in', 'questions', 10, 'month', null, true);
    const qs = await sent('ann@x.in', ['Target one', 'Target two', 'Target three'].map((t) => Q(t, 'Fine'))) as { batch_id: string; question_ids: string[] };
    const ids = qs.question_ids;
    await admin(`insert into games.claims (batch_id, reviewer) values ($1, 'tgt@x.in') on conflict (batch_id) do update set reviewer = 'tgt@x.in', seen_at = now()`, [qs.batch_id]);
    await decide('tgt@x.in', [ids[0], ids[1]], 'approved');
    expect((await target('tgt@x.in'))?.mine).toBe(2);
    // batches: one still waiting in a held batch doesn't count it yet; the last one decided does
    await set('hod@x.in', 'batches', 6, 'week', null, true); // starts now: the two decided before don't count, the batch does once it is finished
    expect((await target('tgt@x.in'))?.mine).toBe(0);
    await decide('tgt@x.in', [ids[2]], 'rejected', 'Not needed.');
    expect((await target('tgt@x.in'))?.mine).toBe(1);
    expect((await target('hod@x.in'))?.people?.find((p) => p.email === 'tgt@x.in')?.done).toBe(1);
    // a batch given back with a question still waiting counts too
    const more = await sent('ben@x.in', ['Target four', 'Target five'].map((t) => Q(t, 'Fine'))) as { batch_id: string; question_ids: string[] };
    await admin(`insert into games.claims (batch_id, reviewer) values ($1, 'tgt@x.in')`, [more.batch_id]);
    await decide('tgt@x.in', [more.question_ids[0]], 'approved');
    expect((await target('tgt@x.in'))?.mine).toBe(1);
    await as('tgt@x.in', 'select games.release_batch($1)', [more.batch_id]);
    expect((await target('tgt@x.in'))?.mine).toBe(2);
    // changing the number keeps the count; reset starts it again from now; a week target ends a week after the start
    const before = (await target('hod@x.in'))!;
    await set('hod@x.in', 'batches', 8, 'week');
    expect(await target('tgt@x.in')).toMatchObject({ amount: 8, mine: 2, starts_at: before.starts_at });
    await set('hod@x.in', 'batches', 8, 'week', null, true);
    expect((await target('tgt@x.in'))?.mine).toBe(0);
    // a week target starts again by itself: 8 days on from its start it is the second week, from 1 day ago (owner, 20 December 2026);
    // the anchor stays, so Save keeps the week, and nothing in the table changed
    await admin(`update games.target set starts_at = now() - interval '8 days', ends_at = now() - interval '1 day'`);
    const week2 = (await target('hod@x.in'))!;
    expect(Math.round((Date.now() - new Date(week2.starts_at).getTime()) / 3_600_000)).toBe(24);
    expect(new Date(week2.ends_at).getTime() - new Date(week2.starts_at).getTime()).toBe(7 * 86_400_000);
    expect((await admin(`select ends_at < now() as ok from games.target`))[0]).toMatchObject({ ok: true });
    await set('hod@x.in', 'batches', 9, 'week');
    expect((await target('hod@x.in'))!.starts_at).toBe(week2.starts_at);
    // a month target too: 40 days on from its start, the second month
    await admin(`update games.target set period = 'month', starts_at = now() - interval '40 days', ends_at = now() - interval '40 days' + interval '1 month'`);
    const month2 = (await target('hod@x.in'))!;
    expect((await admin(`select abs(extract(epoch from (now() - interval '40 days' + interval '1 month') - $1::timestamptz)) < 60 as ok`, [month2.starts_at]))[0]).toMatchObject({ ok: true });
    expect(new Date(month2.ends_at).getTime()).toBeGreaterThan(Date.now());
    // a date target ends, and what is decided after it doesn't count
    await admin(`update games.target set period = 'date', starts_at = now() - interval '8 days', ends_at = now() - interval '1 day'`);
    expect((await target('tgt@x.in'))?.mine).toBe(0);
    // a date of their own, and taking it away
    const end = new Date(Date.now() + 3 * 86_400_000).toISOString();
    expect((await set('hod@x.in', 'questions', 20, 'date', end, true)).error).toBeUndefined();
    expect(new Date((await target('ann@x.in'))!.ends_at).getTime()).toBe(new Date(end).getTime());
    // Starts on (20 December 2026, owner): a week can start on a day in the next few days; until then everyone is at 0
    const monday = new Date(Date.now() + 2 * 86_400_000).toISOString();
    expect((await as('hod@x.in', 'select games.set_target($1, $2, $3, null, false, $4::timestamptz) r', ['batches', 6, 'week', monday])).error).toBeUndefined();
    const later = (await target('tgt@x.in'))!;
    expect(new Date(later.starts_at).getTime()).toBe(new Date(monday).getTime());
    expect(new Date(later.ends_at).getTime() - new Date(monday).getTime()).toBe(7 * 86_400_000);
    expect(later.mine).toBe(0);
    refused(await as('hod@x.in', 'select games.set_target($1, $2, $3, null, false, $4::timestamptz) r', ['batches', 6, 'week', new Date(Date.now() + 20 * 86_400_000).toISOString()]), /up to 2 days ago or in the next few days/);
    // ... or on one of the 2 days before today (26 December 2026, owner), never further back
    refused(await as('hod@x.in', 'select games.set_target($1, $2, $3, null, false, $4::timestamptz) r', ['batches', 6, 'week', new Date(Date.now() - 4 * 86_400_000).toISOString()]), /up to 2 days ago/);
    const twoBack = new Date(Date.now() - 2 * 86_400_000).toISOString();
    const back = await value('hod@x.in', 'select games.set_target($1, $2, $3, null, false, $4::timestamptz)', ['batches', 6, 'week', twoBack]);
    expect(new Date(back.starts_at).getTime()).toBe(new Date(twoBack).getTime());
    // the batches each person has checked in the last 7 days, for anyone on the team: the same counting as the target
    expect(await value('tgt@x.in', 'select games.my_checked()')).toBe(2);
    expect(await value('hod@x.in', 'select games.my_checked()')).toEqual(expect.any(Number));
    refused(await as('stranger@x.in', 'select games.my_checked()'), /Only people on the games team/);
    refused(await run(db, 'anon', {}, 'select games.my_checked()'), /permission denied/);
    refused(await as('ann@x.in', 'select games.clear_target()'), /Only HoDs and admins/);
    expect((await as('mod@x.in', 'select games.clear_target()')).error).toBeUndefined();
    expect(await target('ann@x.in')).toBeNull();
  });

  it('counting everyone at once gives what counting one person, chapter or topic at a time gives (2 January 2027)', async () => {
    await admin(`insert into games.target (unit, amount, period, starts_at, ends_at) values ('batches', 6, 'week', now() - interval '6 days', now() + interval '1 day') on conflict (only_row) do nothing`);
    const people = await admin(`select n.batches, n.questions, games.target_done(n.email, t) as b, games.target_done(n.email, row(t.only_row, 'questions', t.amount, t.period, t.starts_at, t.ends_at, t.set_by, t.set_at)::games.target) as q
      from games.target t cross join lateral games.target_counts(t) n`);
    expect(people.length).toBe(await count('games.team'));
    expect(people.some((p) => p.questions > 0)).toBe(true);
    for (const p of people) expect([p.batches, p.questions]).toEqual([p.b, p.q]);
    const one = (kept: string) => admin(`select c.chapter_id, (select count(*)::int from games.questions q where q.chapter_id = c.chapter_id ${kept}) as questions,
      not exists (select 1 from games.topics t where t.chapter_id = c.chapter_id and t.from_list) as open,
      (select coalesce(jsonb_agg(jsonb_build_array(t.topic_id, (select count(*) from games.questions q where q.chapter_id = c.chapter_id and q.topic_no = t.topic_no)) order by t.topic_no), '[]') from games.topics t where t.chapter_id = c.chapter_id) as topics
      from games.chapters c order by c.board, c.class, c.subject, c.chapter_no`);
    const short = (list: Json[]) => list.map((c) => ({ chapter_id: c.chapter_id, questions: c.questions, open: c.open, topics: c.topics.map((t: Json) => [t.topic_id, t.questions]) }));
    expect(short(await value('ann@x.in', 'select games.catalog()'))).toEqual(await one("and q.status <> 'rejected'"));
    expect(short((await value('mod@x.in', 'select games.admin_list()')).chapters)).toEqual(await one(''));
    refused(await as('hod@x.in', 'select * from games.target_counts(null)'), /permission denied/);
    await admin('delete from games.target');
  });

  it('a member\'s most batches a day, their own target and their own reset (owner, 28 December 2026)', async () => {
    type Claim = { claimed: string[]; holding: string[]; next_board: string | null; day_limit: number | null };
    await admin('delete from games.target');
    await admin(`insert into games.team (email, role) values ('cap@x.in', 'member') on conflict (email) do nothing`);
    await admin("delete from games.questions where status = 'pending'"); // only the batches below are waiting
    await admin('delete from games.claims');
    const batches: { batch_id: string; question_ids: string[] }[] = [];
    for (const text of ['Cap one', 'Cap two', 'Cap three', 'Cap four']) batches.push(await sent('ann@x.in', [Q(text, 'Fine'), Q(`${text} again`, 'Good')]) as { batch_id: string; question_ids: string[] });
    const claim = () => value('cap@x.in', 'select games.claim_batches($1, $2)', ['CBSE', 12]) as Promise<Claim>;
    const people = async () => (await value('hod@x.in', 'select games.target()') as { people: Json[] }).people.find((p) => p.email === 'cap@x.in')!;

    // only HoDs and admins, and only for a member
    for (const [sql, params] of [['select games.set_day_limit($1)', [2]], ['select games.set_member_target($1, 3, 1)', ['cap@x.in']], ['select games.reset_member($1)', ['cap@x.in']]] as const) {
      refused(await as('cap@x.in', sql, [...params]), /Only HoDs and admins/);
      refused(await run(db, 'anon', {}, sql, [...params]), /permission denied/);
    }
    refused(await as('hod@x.in', 'select games.set_day_limit(0)'), /from 1 to 1000/);
    refused(await as('hod@x.in', 'select games.set_member_target($1, 3, 1)', ['hod@x.in']), /isn't a member/);
    refused(await as('hod@x.in', 'select games.reset_member($1)', ['']), /isn't a member/);
    refused(await as('hod@x.in', 'select games.today_batches($1)', ['cap@x.in']), /permission denied/);
    refused(await as('hod@x.in', 'select * from games.member_target'), /permission denied/);

    await set('hod@x.in', 'batches', 6, 'week', null, true);
    await as('hod@x.in', 'select games.set_day_limit(2)');
    expect(await value('cap@x.in', 'select games.target()')).toMatchObject({ amount: 6, max_batches: 2 });
    // two a day, though Get questions gives up to three
    const first = await claim();
    expect([first.claimed.length, first.day_limit]).toEqual([2, null]);
    for (const b of batches.filter((b) => first.claimed.includes(b.batch_id))) await decide('cap@x.in', [b.question_ids[0]], 'approved');
    // one left half done and let go of is already counted: it comes back, and nothing new with it
    await as('cap@x.in', 'select games.release_claims()');
    const again = await claim();
    expect([...again.claimed].sort()).toEqual([...first.claimed].sort());
    // both finished: no more today, and no other board is offered
    for (const b of batches.filter((b) => first.claimed.includes(b.batch_id))) await decide('cap@x.in', [b.question_ids[1]], 'approved');
    expect(await claim()).toMatchObject({ claimed: [], day_limit: 2, next_board: null });
    // their own most beats the team's; decisions from yesterday don't count today
    await as('hod@x.in', 'select games.set_member_target($1, null, 3)', ['cap@x.in']);
    expect(await people()).toMatchObject({ amount: 6, own_amount: null, own_max: 3, done: 2 });
    const third = await claim();
    expect(third.claimed.length).toBe(1);
    await as('cap@x.in', 'select games.release_claims()');
    await as('hod@x.in', 'select games.set_member_target($1, 10, null)', ['cap@x.in']);
    await admin(`update games.questions set reviewed_at = date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata' - interval '1 minute' where reviewed_by = 'cap@x.in'`);
    expect((await claim()).claimed.length).toBe(2);
    // their own number is theirs alone: the HoD still reads the team's
    expect(await value('cap@x.in', 'select games.target()')).toMatchObject({ amount: 10, max_batches: 2 });
    expect(await value('hod@x.in', 'select games.target()')).toMatchObject({ amount: 6, max_batches: 2 });
    expect(await people()).toMatchObject({ amount: 10, own_amount: 10, own_max: null });
    // reset one person: only their count starts again, and nothing they decided is touched
    await admin(`update games.questions set reviewed_at = now() where reviewed_by = 'cap@x.in'`);
    expect((await people()).done).toBe(2);
    const decided = async () => (await admin(`select count(*)::int n from games.questions where reviewed_by = 'cap@x.in'`))[0].n;
    const was = await decided();
    await as('hod@x.in', 'select games.reset_member($1)', ['cap@x.in']);
    expect(await people()).toMatchObject({ done: 0, own_amount: 10 });
    expect(await decided()).toBe(was);
    // no limit again; removing the target clears everyone's own settings and the limit
    await as('hod@x.in', 'select games.set_day_limit(null)');
    expect(await value('cap@x.in', 'select games.target()')).toMatchObject({ max_batches: null });
    await as('hod@x.in', 'select games.set_day_limit(5)');
    await as('hod@x.in', 'select games.clear_target()');
    expect(await admin('select * from games.member_target')).toEqual([]);
    expect(await admin('select * from games.day_limit')).toEqual([]);
    await admin("delete from games.questions where status = 'pending'");
    await admin('delete from games.claims');
  });

  it('the decided counts are since the target\'s last reset, a member\'s own included; with no target, the last 7 days (owner, 28 December 2026)', async () => {
    type Row = { email: string; since: string | null; approved_week: number; rejected_week: number; approved_all: number };
    const row = async () => (await value('hod@x.in', 'select games.team_activity()') as Row[]).find((p) => p.email === 'cap@x.in')!;
    await admin('delete from games.target');
    const b = await sent('ann@x.in', [Q('Since one', 'Fine'), Q('Since two', 'Good')]) as { batch_id: string; question_ids: string[] };
    await admin(`insert into games.claims (batch_id, reviewer) values ($1, 'cap@x.in') on conflict (batch_id) do update set reviewer = 'cap@x.in', seen_at = now()`, [b.batch_id]);
    await decide('cap@x.in', [b.question_ids[0]], 'approved');
    await admin(`update games.questions set reviewed_at = now() - interval '3 days' where question_id = $1`, [b.question_ids[0]]);
    const none = await row();
    expect([none.since, none.approved_week > 0]).toEqual([null, true]);
    // a reset: those decided before it are no longer counted there, all time keeps them
    await set('hod@x.in', 'batches', 6, 'week', null, true);
    const after = await row();
    expect([after.approved_week, after.rejected_week, after.approved_all]).toEqual([0, 0, none.approved_all]);
    expect(after.since).not.toBeNull();
    await decide('cap@x.in', [b.question_ids[1]], 'rejected', 'Not needed.');
    expect((await row()).rejected_week).toBe(1);
    await as('hod@x.in', 'select games.reset_member($1)', ['cap@x.in']);
    expect((await row()).rejected_week).toBe(0);
    // a weekly target's next week starts them again by itself
    await admin(`delete from games.member_target`);
    await admin(`update games.target set starts_at = now() - interval '8 days', ends_at = now() - interval '1 day'`);
    await admin(`update games.questions set reviewed_at = now() - interval '2 days' where question_id = $1`, [b.question_ids[1]]);
    expect((await row()).rejected_week).toBe(0); // decided in the week before
    await admin('delete from games.target');
    await admin('delete from games.claims');
  });

  it('the leaderboard everyone on the team sees: who checked something in this round, most first, names only (owner, 26 December 2026)', async () => {
    type Board = { unit: string; amount: number | null; starts_at: string; ends_at: string | null; people: { name: string; batches: number; questions: number; me: boolean }[] };
    const board = async (who: string) => await value(who, 'select games.leaderboard()') as Board;
    refused(await as('stranger@x.in', 'select games.leaderboard()'), /Only people on the games team/);
    refused(await run(db, 'anon', {}, 'select games.leaderboard()'), /permission denied/);
    // most questions first, whatever the target counts (owner, 26 December 2026)
    const inOrder = (b: Board) => b.people.every((p, i, a) => p.questions > 0 && (i === 0 || a[i - 1].questions > p.questions || (a[i - 1].questions === p.questions && a[i - 1].batches >= p.batches)));
    // no target: everyone's batches of the last 7 days
    await admin('delete from games.target');
    const none = await board('ann@x.in');
    expect([none.unit, none.amount, none.ends_at]).toEqual(['batches', null, null]);
    expect(inOrder(none)).toBe(true);
    expect(JSON.stringify(none)).not.toMatch(/@/); // never an email
    // a target that started 2 days ago: members only, counted from then, the same counts as the target's
    const twoBack = new Date(Date.now() - 2 * 86_400_000).toISOString();
    expect((await as('hod@x.in', 'select games.set_target($1, $2, $3, null, false, $4::timestamptz) r', ['questions', 50, 'week', twoBack])).error).toBeUndefined();
    const b = await board('tgt@x.in');
    expect([b.unit, b.amount]).toEqual(['questions', 50]);
    expect(inOrder(b)).toBe(true);
    const everyone = (await target('hod@x.in'))!.people!;
    // (several test members have no name, so the counts are compared as lists, most first)
    const counts = (xs: number[]) => xs.filter((n) => n > 0).sort((x, y) => y - x);
    // the lines' questions are the target's counts (the target counts questions here)
    expect(counts(b.people.map((p) => p.questions))).toEqual(counts(everyone.map((p) => p.done)));
    expect(b.people.length).toBe(everyone.filter((p) => p.done > 0).length);
    // ... and its batches the count a batches target would give: the same function, read with the other unit
    expect((await as('hod@x.in', 'select games.set_target($1, $2, $3, null, false, $4::timestamptz) r', ['batches', 50, 'week', twoBack])).error).toBeUndefined();
    const asBatches = (await target('hod@x.in'))!.people!;
    expect(counts(b.people.map((p) => p.batches))).toEqual(counts(asBatches.map((p) => p.done)));
    expect(b.people.every((p) => p.questions >= p.batches)).toBe(true); // a batch counts only with a question decided in it
    // the caller's own line is marked, and only theirs
    const mine = (await target('tgt@x.in'))!.mine;
    expect(b.people.filter((p) => p.me).map((p) => p.batches)).toEqual(mine > 0 ? [mine] : []);
    expect((await board('hod@x.in')).people.some((p) => p.me)).toBe(false); // an HoD isn't on a target's board
    await admin('delete from games.target');
  });
});
