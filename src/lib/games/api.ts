import type { SupabaseClient } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';
import { toRecord, type AdminList, type Bank, type BankQuestion, type Batch, type ClaimResult, type GamesRole, type ListChapter, type ListSave, type Person, type RoleCheck, type ReviewerDetails, type TeamActivity, type Row, type Status, type TopicQuestions } from './rows';

/*
 * Everything the games pages ask the database, as one object, so the same pages run against the real database or,
 * in dummy mode, an in-memory fake (src/dummy/games-fake-api.ts).
 *
 * The real one talks to the `games` schema (supabase/games/install.sql), through its functions only, never its tables.
 * It reads nothing of Shikshaq's own tables. Until that schema is installed (and added to the API's exposed schemas)
 * every call fails, so nobody is shown the games team: the account menu's check reads a failure as "not on the team".
 */

/** What "Send" gives back: the new batch IDs, and how many were sent or skipped as already sent. */
export interface SendResult { batchIds: string[]; sent: number; already: number }
/** What a saved decision gives back: what changed, and what stayed rejected (the same question is already waiting or approved). */
export interface SaveResult { changed: string[]; skipped: string[] }

export interface GamesApi {
  /**
   * Whether the database has the Get questions update (supabase/games/games_update.sql). A database without it is still
   * fully usable: Write questions, Try the games, the Team and Chapters pages work as before, and Approve questions shows what
   * is waiting the way it used to (HoDs and admins only, no Get questions). Asked once and remembered.
   */
  hasUpdate(): Promise<boolean>;
  /** The signed-in person's role on the games team; null when they aren't on it; 'reauth' when this sign-in (a
   * password) doesn't prove their email. Asked every time a page opens. */
  myRole(): Promise<RoleCheck>;
  /** The fixed list of chapters and their topics: questions can only be written for these. */
  loadCatalog(): Promise<ListChapter[]>;
  /** Sends questions to wait for an HoD: one batch per chapter. */
  sendBatch(rows: Row[]): Promise<SendResult>;
  /** The questions this person is checking now: the waiting ones of the batches Get questions gave them. Nobody else's, and no counts. */
  loadMine(): Promise<Bank>;
  /** What this person approved or rejected themselves, newest first, `APPROVED_PAGE` at a time: those decided before `after`. */
  loadDecided(status: 'approved' | 'rejected', after?: BankQuestion): Promise<Bank>;
  /** Approve, reject (with a reason) or move back to waiting; only questions they were given or decided themselves. */
  saveStatus(ids: string[], status: Status, reason?: string): Promise<SaveResult>;
  /** Get questions. Gives the person a few batches (up to `want`, counting any they still hold) that fit their
   * details: their board, their class and the ones below it, never one above (`other`: a board they said yes to instead of their own, lowest class first); no batch
   * ever goes to two people. */
  claimBatches(details: ReviewerDetails, want?: number, other?: boolean, skip?: string[]): Promise<ClaimResult>;
  /** Whether the database can give one batch back (Skip batch); false until games_update.sql has been run in its newest form. */
  hasSkip(): Promise<boolean>;
  /** Gives back one batch the person holds, so someone else can be given it. Which ones they skipped is kept on their own device. */
  skipBatch(batchId: string): Promise<void>;
  /** Renews the person's holds (a 15 minute lease, asked every couple of minutes while the page is open and in use) and
   * gives back the batches still held: one that lapsed is gone, and the person fetches again. */
  keepClaims(): Promise<string[]>;
  /** Gives the person's holds back at once (the tab is closing). */
  releaseClaims(): Promise<void>;
  /** Every approved question, in order: the games and the download. */
  loadQuestionBank(): Promise<BankQuestion[]>;
  /** HoDs and admins: what each person on the team has approved and rejected, in the last 7 days and all time. */
  loadTeamActivity(): Promise<TeamActivity[]>;
  /** Admins: the team. */
  loadPeople(): Promise<Person[]>;
  /** Admins: add someone, or change their role. */
  setPersonRole(email: string, role: GamesRole): Promise<void>;
  /** Admins: take someone off the team. */
  removePerson(email: string): Promise<void>;

  /** Admins: the list as the Chapters page shows it, with question counts and the latest changes. */
  loadList(): Promise<AdminList>;
  /**
   * Admins: saves the changes made to one board, class and subject's chapters (or, from Bulk add, to several), all at
   * once, or none of them if any is refused (or the list changed since `before`). Gives back how many changes were made.
   */
  saveChapters(save: ListSave | ListSave[]): Promise<{ changes: number }>;
  /** Admins: up to 20 of a topic's questions (`topicNo` null: the chapter's questions under no topic), and how many it has. */
  topicQuestions(chapterId: string, topicNo: number | null): Promise<TopicQuestions>;
}

/** The most questions the database takes in one batch; more are sent as several batches, one after another. */
export const BATCH_MAX = 500;

/** One batch is one chapter: the rows grouped by chapter (a chapter over BATCH_MAX questions is cut into more batches). */
export function batchesOf<T extends { chapter_id: string | null }>(rows: T[]): T[][] {
  const by = new Map<string, T[]>();
  for (const r of rows) by.set(r.chapter_id ?? '', [...(by.get(r.chapter_id ?? '') ?? []), r]);
  return [...by.values()].flatMap((all) => Array.from({ length: Math.ceil(all.length / BATCH_MAX) }, (_, i) => all.slice(i * BATCH_MAX, (i + 1) * BATCH_MAX)));
}
/** A person's approved or rejected questions load this many at a time. */
export const APPROVED_PAGE = 200;

// ---------------------------------------------------------------- the real database

/* The typed client only knows the `public` schema; `games` is reached untyped. */
const db = () => (supabase as unknown as SupabaseClient).schema('games');

const OFFLINE = "Couldn't reach the question bank. Check the internet connection and try again.";
/** The database's own words for a value it won't store ("violates check constraint ..."): something is missing or too long. */
const REFUSED = /violates|constraint|invalid input|value too long|out of range/i;

/** Runs a database call and turns its error into a plain sentence. */
async function ask<T>(call: PromiseLike<{ data: T | null; error: { message: string } | null }>): Promise<T> {
  let r: { data: T | null; error: { message: string } | null };
  try {
    r = await call;
  } catch {
    throw new Error(OFFLINE);
  }
  if (!r.error) return r.data as T;
  const m = r.error.message;
  throw new Error(/fetch/i.test(m) ? OFFLINE : REFUSED.test(m) ? 'The question bank refused this: something in it is missing or too long. Check the lines and boxes marked in red or amber, then try again.' : m);
}

/** A row from the questions or question_bank table, with the batch's teacher and date where there is one. */
interface DbQuestion extends Omit<Row, 'line'> {
  question_id: string; batch_id?: string; status?: Status; note?: string; reviewed_at?: string | null;
  approved_at?: string; teacher?: string; sent_at?: string;
  /** `Source: memory`: written from the AI's own knowledge, not the official book. */
  from_memory?: boolean;
}
const fromDb = (r: DbQuestion): BankQuestion => ({
  ...r, line: 0, also: r.also ?? [], fill: r.fill ?? null, wrong_options: r.wrong_options ?? [], id: r.question_id, batch: r.batch_id ?? '', status: r.status ?? 'approved', note: r.note ?? '', reviewedAt: r.reviewed_at ?? r.approved_at ?? null, fromMemory: r.from_memory === true ? true : undefined,
});

/** Questions from the HoD desk's functions, with their batches. */
function toBank(rows: DbQuestion[]): Bank {
  const batches = new Map<string, Batch>();
  for (const r of rows) if (r.batch_id && !batches.has(r.batch_id)) batches.set(r.batch_id, { id: r.batch_id, at: r.sent_at ?? '' });
  return { batches: [...batches.values()], questions: rows.map(fromDb) };
}

/** The database's words for a function (or the whole `games` schema) that isn't there: the update hasn't been run. */
export const NOT_THERE = /could not find the function|schema cache|PGRST202|PGRST106|42883|function [^ ]+ does not exist|schema "?games"? does not exist/i;

let updateKnown: Promise<boolean> | null = null;
/** Asks once whether the update is on the database, by calling one of its harmless functions; the answer is kept. A failed
 * connection or a refusal says nothing about it, so it counts as "yes" and is asked again next time. */
export function hasUpdate(): Promise<boolean> {
  updateKnown ??= (async () => {
    try {
      const r = await db().rpc('claims_keepalive');
      if (r.error && NOT_THERE.test(r.error.message)) return false;
      return true;
    } catch {
      updateKnown = null;
      return true;
    }
  })();
  return updateKnown;
}
/** Whether the update has the one-batch release (Skip batch): asked once the same way. */
let skipKnown: Promise<boolean> | null = null;
export function hasSkip(): Promise<boolean> {
  skipKnown ??= (async () => {
    if (!(await hasUpdate())) return false;
    try {
      const r = await db().rpc('release_batch', { p_batch: '' });
      return !(r.error && NOT_THERE.test(r.error.message));
    } catch {
      skipKnown = null;
      return false;
    }
  })();
  return skipKnown;
}
/** Forgets the answers (a test, or after the update has just been run). */
export const forgetUpdate = () => { updateKnown = null; skipKnown = null; };

const NEEDS_UPDATE = "Get questions isn't set up on the database yet. Ask the moderator to run games_update.sql.";

export const realGamesApi: GamesApi = {
  hasUpdate,
  myRole: () => ask<RoleCheck>(db().rpc('my_role')),
  loadCatalog: () => ask<ListChapter[]>(db().rpc('catalog')),

  async sendBatch(rows) {
    const ready = rows.filter((r) => r.chapter_id && r.chapter);
    const out: SendResult = { batchIds: [], sent: 0, already: 0 };
    for (const part of batchesOf(ready)) {
      let r: { batch_id: string | null; sent: number; already: number };
      try {
        r = await ask(db().rpc('submit_batch', { questions: part.map(toRecord) }));
      } catch (e) {
        // more than one batch, and a later one failed: say that the earlier ones went through
        if (out.sent) throw new Error(`${(e as Error).message} The first ${out.sent} questions were sent before this; send again for the rest (those already sent are skipped).`);
        throw e;
      }
      if (r.batch_id) out.batchIds.push(r.batch_id);
      out.sent += r.sent;
      out.already += r.already;
    }
    return out;
  },

  /* Without the update the older functions answer (HoDs and admins only, everything that is waiting, no names shown). */
  loadMine: async () => {
    if (!(await hasUpdate())) return toBank((await ask<DbQuestion[]>(db().rpc('hod_questions'))).filter((q) => q.status === 'pending'));
    return toBank(await ask<DbQuestion[]>(db().rpc('my_waiting')));
  },
  loadDecided: async (status, after) => {
    if (!(await hasUpdate())) {
      if (status === 'rejected') return toBank(after ? [] : (await ask<DbQuestion[]>(db().rpc('hod_questions'))).filter((q) => q.status === 'rejected'));
      return toBank(await ask<DbQuestion[]>(db().rpc('hod_approved', { before_at: after?.reviewedAt ?? null, before_id: after?.id ?? null, take: APPROVED_PAGE })));
    }
    return toBank(await ask<DbQuestion[]>(db().rpc('my_decided', { p_status: status, before_at: after?.reviewedAt ?? null, before_id: after?.id ?? null, take: APPROVED_PAGE })));
  },
  saveStatus: (ids, status, reason = '') => ask<SaveResult>(db().rpc('hod_set_status', { ids, new_status: status, reason })),
  hasSkip,
  skipBatch: async (batchId) => { await ask<number>(db().rpc('release_batch', { p_batch: batchId })); },
  claimBatches: async (d, want = 3, other = false, skip = []) => {
    if (!(await hasUpdate())) throw new Error(NEEDS_UPDATE);
    // the skipped list goes only to a database that can read it (the older Get questions has no such argument)
    const skipped = skip.length && (await hasSkip()) ? { p_skip: skip.slice(-500) } : {};
    const r = await ask<{ claimed: string[]; holding: string[]; next_board?: string | null }>(db().rpc('claim_batches', { p_board: d.board, p_grade: d.grade, p_subjects: d.subjects, p_want: want, p_other: other, ...skipped }));
    return { claimed: r.claimed, holding: r.holding, nextBoard: r.next_board ?? null };
  },
  keepClaims: async () => ((await hasUpdate()) ? ask<string[]>(db().rpc('claims_keepalive')) : []),
  releaseClaims: async () => { if (await hasUpdate()) await ask<number>(db().rpc('release_claims')); },

  /* The whole bank in one answer (a function, not a table read, so there is no 1,000-row page limit), in order. */
  loadQuestionBank: async () => (await ask<DbQuestion[]>(db().rpc('bank'))).map(fromDb),

  loadTeamActivity: async () => (!(await hasUpdate()) ? [] : await ask<{ email: string; name: string | null; role: GamesRole; moderator: boolean; approved_week: number; rejected_week: number; approved_all: number; rejected_all: number }[]>(db().rpc('team_activity')))
    .map((p): TeamActivity => ({ email: p.email, name: p.name, role: p.role, moderator: p.moderator, approvedWeek: p.approved_week, rejectedWeek: p.rejected_week, approvedAll: p.approved_all, rejectedAll: p.rejected_all })),
  loadPeople: () => ask<Person[]>(db().rpc('admin_people')),
  setPersonRole: async (email, role) => { await ask<null>(db().rpc('admin_set_role', { person: email, new_role: role })); },
  removePerson: async (email) => { await ask<null>(db().rpc('admin_remove', { person: email })); },

  loadList: () => ask<AdminList>(db().rpc('admin_list')),
  saveChapters: (save) => ask<{ changes: number }>(db().rpc('admin_save_chapters', { changes: save })),
  topicQuestions: (chapterId, topicNo) => ask<TopicQuestions>(db().rpc('admin_topic_questions', { chapter: chapterId, topic_no: topicNo })),
};
