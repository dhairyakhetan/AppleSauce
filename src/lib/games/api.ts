import type { SupabaseClient } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';
import { toRecord, type AdminList, type Bank, type BankQuestion, type Batch, type Claim, type ClaimResult, type GamesRole, type ListChapter, type ListSave, type Person, type RoleCheck, type ReviewerDetails, type TeamActivity, type Row, type Status, type TopicQuestions } from './rows';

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
/** What a saved decision gives back: what changed, what stayed rejected (the same question is already waiting or
 * approved), and how many are waiting and approved now. */
export interface SaveResult { changed: string[]; skipped: string[]; waiting: number; approved: number }

export interface GamesApi {
  /** The signed-in person's role on the games team; null when they aren't on it; 'reauth' when this sign-in (a
   * password) doesn't prove their email. Asked every time a page opens. */
  myRole(): Promise<RoleCheck>;
  /** The fixed list of chapters and their topics: questions can only be written for these. */
  loadCatalog(): Promise<ListChapter[]>;
  /** Sends questions to wait for an HoD: one batch per chapter. */
  sendBatch(rows: Row[]): Promise<SendResult>;
  /** HoDs and admins: every question waiting or rejected, with its batch. */
  loadForHod(): Promise<Bank>;
  /** HoDs and admins: approved questions, newest first, `APPROVED_PAGE` at a time: those approved before `after`. */
  loadApproved(after?: BankQuestion): Promise<Bank>;
  /** How many questions the bank holds. */
  approvedCount(): Promise<number>;
  /** HoDs and admins: approve, reject (with a reason) or move back to waiting. */
  saveStatus(ids: string[], status: Status, reason?: string): Promise<SaveResult>;
  /** HoDs and admins: Get questions. Gives the person a few batches (up to `want`, counting any they still hold) that fit their
   * details; no batch ever goes to two people. */
  claimBatches(details: ReviewerDetails, want?: number): Promise<ClaimResult>;
  /** Everyone on the team: who holds which waiting batch. */
  loadClaims(): Promise<Claim[]>;
  /** Renews the person's holds (a 15 minute lease, asked every couple of minutes while the page is open and in use) and
   * gives back the batches still held: one that lapsed is gone, and the person fetches again. */
  keepClaims(): Promise<string[]>;
  /** Gives the person's holds back at once (the tab is closing). */
  releaseClaims(): Promise<void>;
  /** The number on the Approve tab. HoDs and admins only. */
  waitingCount(): Promise<number>;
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
/** Approved questions load this many at a time on the HoD desk. */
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
  approved_at?: string; teacher?: string; teacher_email?: string | null; sent_at?: string;
}
const fromDb = (r: DbQuestion): BankQuestion => ({
  ...r, line: 0, also: r.also ?? [], fill: r.fill ?? null, wrong_options: r.wrong_options ?? [], id: r.question_id, batch: r.batch_id ?? '', status: r.status ?? 'approved', note: r.note ?? '', reviewedAt: r.reviewed_at ?? r.approved_at ?? null,
});

/** Questions from the HoD desk's functions, with their batches. */
function toBank(rows: DbQuestion[]): Bank {
  const batches = new Map<string, Batch>();
  for (const r of rows) if (r.batch_id && !batches.has(r.batch_id)) batches.set(r.batch_id, { id: r.batch_id, by: r.teacher ?? '', email: r.teacher_email ?? '', at: r.sent_at ?? '' });
  return { batches: [...batches.values()], questions: rows.map(fromDb) };
}

export const realGamesApi: GamesApi = {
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

  loadForHod: async () => toBank(await ask<DbQuestion[]>(db().rpc('hod_questions'))),
  loadApproved: async (after) =>
    toBank(await ask<DbQuestion[]>(db().rpc('hod_approved', { before_at: after?.reviewedAt ?? null, before_id: after?.id ?? null, take: APPROVED_PAGE }))),
  approvedCount: () => ask<number>(db().rpc('bank_count')),
  saveStatus: (ids, status, reason = '') => ask<SaveResult>(db().rpc('hod_set_status', { ids, new_status: status, reason })),
  waitingCount: () => ask<number>(db().rpc('waiting_count')),
  claimBatches: (d, want = 3) => ask<ClaimResult>(db().rpc('claim_batches', { p_board: d.board, p_grade: d.grade, p_subjects: d.subjects, p_want: want })),
  keepClaims: () => ask<string[]>(db().rpc('claims_keepalive')),
  releaseClaims: async () => { await ask<number>(db().rpc('release_claims')); },
  loadClaims: async () => (await ask<{ batch_id: string; reviewer: string; mine: boolean }[]>(db().rpc('claims_now'))).map((c) => ({ batch: c.batch_id, reviewer: c.reviewer, mine: c.mine })),

  /* The whole bank in one answer (a function, not a table read, so there is no 1,000-row page limit), in order. */
  loadQuestionBank: async () => (await ask<DbQuestion[]>(db().rpc('bank'))).map(fromDb),

  loadTeamActivity: async () => (await ask<{ email: string; name: string | null; role: GamesRole; moderator: boolean; approved_week: number; rejected_week: number; approved_all: number; rejected_all: number }[]>(db().rpc('team_activity')))
    .map((p): TeamActivity => ({ email: p.email, name: p.name, role: p.role, moderator: p.moderator, approvedWeek: p.approved_week, rejectedWeek: p.rejected_week, approvedAll: p.approved_all, rejectedAll: p.rejected_all })),
  loadPeople: () => ask<Person[]>(db().rpc('admin_people')),
  setPersonRole: async (email, role) => { await ask<null>(db().rpc('admin_set_role', { person: email, new_role: role })); },
  removePerson: async (email) => { await ask<null>(db().rpc('admin_remove', { person: email })); },

  loadList: () => ask<AdminList>(db().rpc('admin_list')),
  saveChapters: (save) => ask<{ changes: number }>(db().rpc('admin_save_chapters', { changes: save })),
  topicQuestions: (chapterId, topicNo) => ask<TopicQuestions>(db().rpc('admin_topic_questions', { chapter: chapterId, topic_no: topicNo })),
};
