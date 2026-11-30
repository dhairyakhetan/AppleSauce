/**
 * Sending files through the bot door, end to end: the real checker turns text into questions, the real door
 * (supabase/games/PASTE_IN_SUPABASE_SQL_EDITOR_bot_door.sql) takes them, on PGlite. And the call to the database
 * (doorPost) with a fake fetch.
 */
import { PGlite } from '@electric-sql/pglite';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { loadList } from './list';
import { doorPost, hashOf, prepare, sendFiles, type Post, type Taken } from './sender';

const KEY = 'gk_send_test_0123456789abcdefghijklmnopqrstuv';
const INSTALL = readFileSync('supabase/games/install.sql', 'utf8').replace("'games_install.moderator', 'dhairyaplayz97@gmail.com'", "'games_install.moderator', 'mod@x.in'").replace("'games_install.dry_run', 'yes'", "'games_install.dry_run', 'no'");
const DOOR = readFileSync('supabase/games/PASTE_IN_SUPABASE_SQL_EDITOR_bot_door.sql', 'utf8')
  .replace("'games_bot.dry_run', 'yes'", "'games_bot.dry_run', 'no'").replace('PASTE_THE_64_LETTER_HASH_HERE', createHash('sha256').update(KEY).digest('hex'));

const list = loadList();
const ch = list.find((c) => c.board === 'CBSE' && c.class === 8 && c.subject === 'Social Science' && c.chapter_no === 4)!;
const HEAD = `Board: CBSE\nClass: 8\nSubject: Social Science\nChapter 4: ${ch.name}\nTopic 1: The Company in Bengal\n\n`;
const block = (q: string, a: string, fill: string, wrong: string) => `Q: ${q}\nA: ${a}\nFill: ${fill}\nWrong: ${wrong}\nLevel: easy`;
const q1 = block('Battle of 1757 in which Robert Clive defeated Sirajuddaula', 'Plassey', 'In 1757 Robert Clive won the battle of ___ against the Nawab.', 'Buxar; Panipat; Haldighati');
const q2 = block('River on whose banks the first English factory in Bengal was set up in 1651', 'Hooghly', 'The first English factory in Bengal was set up on the banks of the ___ in 1651.', 'Ganga; Yamuna; Godavari');
const q3 = block('Right to collect land revenue granted to the Company in 1765', 'Diwani', 'In 1765 the Mughal emperor gave the Company the ___ of Bengal.', 'Nizamat; Jagir; Mansab');
const file = (...qs: string[]) => HEAD + qs.join('\n\n') + '\n';

let db: PGlite;
beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon nologin; create role authenticated nologin; create role service_role nologin;
    create schema auth;
    create function auth.jwt() returns jsonb language sql stable as $$ select nullif(current_setting('request.jwt.claims', true), '')::jsonb $$;
    create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt() ->> 'sub')::uuid $$;
    grant usage on schema auth to anon, authenticated;
    create table public.profiles (id uuid primary key, full_name text);`);
  await db.exec(INSTALL);
  await db.exec(DOOR);
  await db.exec('delete from games.chapters');
  await db.query(`insert into games.chapters (chapter_id, board, class, subject, chapter_no, name) values ($1, 'CBSE', 8, 'Social Science', 4, $2)`, [ch.chapter_id, ch.name]);
}, 120_000);

/** The door as the script reaches it: signed out, with the bot's key. */
const door = (key = KEY): Post => async (questions) => {
  await db.exec(`set role anon; select set_config('request.jwt.claims', '', false);`);
  try {
    return (await db.query<{ r: Taken }>('select games.bot_submit_batch($1, $2::jsonb) r', [key, JSON.stringify(questions)])).rows[0].r;
  } finally {
    await db.exec('reset role');
  }
};
const count = async () => Number((await db.query<{ n: number }>('select count(*)::int n from games.questions')).rows[0].n);

describe('preparing a file', () => {
  it('turns a clean file into the records the database takes', () => {
    const { records, problem } = prepare(file(q1, q2), list);
    expect(problem).toBeUndefined();
    expect(records).toHaveLength(2);
    expect(records[0]).toMatchObject({ chapter_id: ch.chapter_id, question: expect.stringContaining('Robert Clive'), answer: 'Plassey', topic_no: 1 });
  });

  it('refuses a file with an error, a file with no questions, and a question with no chapter above it', () => {
    expect(prepare(file(q1, q2.replace('Wrong: Ganga; Yamuna; Godavari', 'Wrong: Ganga; Yamuna')), list).problem).toMatch(/1 error\(s\) in it .*Run check\.ts/);
    expect(prepare(HEAD, list).problem).toBeDefined();
    expect(prepare(q1, list).problem).toBeDefined();
  });
});

describe('sending through the real door', () => {
  it('a dry run sends nothing and says how many it would send', async () => {
    const { results } = await sendFiles([{ name: 'a.txt', text: file(q1, q2) }], list, door(), { dry: true });
    expect(results[0]).toMatchObject({ questions: 2, skipped: 'dry run', sent: 0 });
    expect(await count()).toBe(0);
  });

  it('--first sends only that many, and does not remember the file as sent', async () => {
    const text = file(q1, q2, q3);
    const one = await sendFiles([{ name: 'a.txt', text }], list, door(), { first: 1 });
    expect(one.results[0]).toMatchObject({ questions: 1, sent: 1 });
    expect(one.ledger['a.txt']).toBeUndefined();
    expect(await count()).toBe(1);
    // the rest later: the first is already there, the other two are new
    const rest = await sendFiles([{ name: 'a.txt', text }], list, door(), { ledger: one.ledger });
    expect(rest.results[0]).toMatchObject({ questions: 3, sent: 2, already: 1 });
    expect(await count()).toBe(3);
    expect((await db.query<{ n: number }>(`select count(*)::int n from games.questions where status = 'pending'`)).rows[0].n).toBe(3);
  });

  it('a file already sent and unchanged is skipped; a changed one goes again (repeats are skipped by the database)', async () => {
    const text = file(q1, q2, q3);
    const first = await sendFiles([{ name: 'b.txt', text }], list, door());
    expect(first.ledger['b.txt'].hash).toBe(hashOf(text));
    const again = await sendFiles([{ name: 'b.txt', text }], list, vi.fn() as unknown as Post, { ledger: first.ledger });
    expect(again.results[0].skipped).toBe('already sent');
    const changed = await sendFiles([{ name: 'b.txt', text: text + '\n' }], list, door(), { ledger: first.ledger });
    expect(changed.results[0]).toMatchObject({ sent: 0, already: 3 });
  });

  it('a wrong key stops the whole run with the database\'s words, and the key is not in them', async () => {
    const { results } = await sendFiles([{ name: 'c.txt', text: file(q1) }, { name: 'd.txt', text: file(q2) }], list, door('gk_wrong_key_value'));
    expect(results).toHaveLength(1); // stopped at the first refusal
    expect(results[0].problem).toMatch(/That key isn't valid/);
    expect(JSON.stringify(results)).not.toContain('gk_wrong_key_value');
  }, 20_000);

  it('a file with an error is left out and the others still go', async () => {
    const bad = file(q1.replace('Level: easy', 'Level: nope'));
    const { results } = await sendFiles([{ name: 'bad.txt', text: bad }, { name: 'ok.txt', text: file(q1) }], list, door());
    expect(results[0].problem).toMatch(/error/);
    expect(results[1].problem).toBeUndefined();
  });

  it('a chapter with more questions than the limit of 80 is refused whole, not sent in part', async () => {
    const qs = Array.from({ length: 81 }, (_, i) => block(`Question number ${i} about the East India Company in Bengal`, `Answer${i}`, `The company in Bengal wrote down ___ number ${i} here.`, `Wrong${i}a; Wrong${i}b; Wrong${i}c`));
    const { results } = await sendFiles([{ name: 'big.txt', text: file(...qs) }], list, door());
    expect(results[0].problem).toMatch(/error\(s\) in it/);
    expect(results[0].sent).toBe(0);
  }, 60_000);
});

describe('the call to the database', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('posts to the games function with the public key and the bot key, and returns what it says', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ batch_id: 'B1', sent: 1, already: 0, sent_back: 0, sent_back_ids: [], question_ids: ['x'] }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const r = await doorPost('https://x.supabase.co/', 'public-key', 'bot-key')([{ a: 1 }]);
    expect(r.sent).toBe(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://x.supabase.co/rest/v1/rpc/bot_submit_batch');
    expect(init.headers).toMatchObject({ apikey: 'public-key', Authorization: 'Bearer public-key', 'Content-Profile': 'games' });
    expect(JSON.parse(init.body as string)).toEqual({ secret: 'bot-key', questions: [{ a: 1 }] });
  });

  it('turns a refusal and a dead connection into plain sentences, never showing the key', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ message: 'That key isn\'t valid, or the bot is turned off.' }), { status: 400 })));
    await expect(doorPost('https://x.supabase.co', 'p', 'secret-bot-key')([])).rejects.toThrow(/That key isn't valid/);
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<html>', { status: 502 })));
    await expect(doorPost('https://x.supabase.co', 'p', 'secret-bot-key')([])).rejects.toThrow('The database answered 502.');
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('fetch failed secret-bot-key'); }));
    const e = await doorPost('https://x.supabase.co', 'p', 'secret-bot-key')([]).catch((x: Error) => x);
    expect((e as Error).message).toMatch(/Couldn't reach the database/);
    expect((e as Error).message).not.toContain('secret-bot-key');
  });
});
