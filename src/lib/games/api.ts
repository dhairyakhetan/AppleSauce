import type { SupabaseClient } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';
import type { Known } from './merge';
import { toRecord, type AdminList, type Bank, type BankQuestion, type Batch, type ClaimResult, type GamesRole, type Leaderboard, type ListChapter, type ListSave, type Person, type QuestionEdit, type RoleCheck, type ReviewerDetails, type Target, type TargetPeriod, type TargetUnit, type TeamActivity, type Row, type Status, type TopicQuestions } from './rows';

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
  /** Whether the database can give one batch back (Skip batch); false until the database has it. */
  hasSkip(): Promise<boolean>;
  /** Gives back one batch the person holds, so someone else can be given it. Which ones they skipped is kept on their own device. */
  skipBatch(batchId: string): Promise<void>;
  /** Whether the database can save an edit (Edit on Approve questions); false until games_pending.sql part 1 has been run. */
  hasEdit(): Promise<boolean>;
  /** Changes a waiting question in a batch the person holds, before it is decided (the database checks it as it checks a sent one). */
  editQuestion(id: string, q: QuestionEdit): Promise<void>;
  /** Renews the person's holds (a 2 minute lease, asked every 45 seconds while the page is open) and
   * gives back the batches still held: one that lapsed is gone, and the person fetches again. */
  keepClaims(): Promise<string[]>;
  /** Gives the person's holds back at once (the tab is closing). */
  releaseClaims(): Promise<void>;
  /** Every approved question, in order: the games and the download. */
  loadQuestionBank(): Promise<BankQuestion[]>;
  /** HoDs and admins: what each person on the team has approved and rejected, in the last 7 days and all time. */
  loadTeamActivity(): Promise<TeamActivity[]>;
  /** The team's target with the person's own count (and, for HoDs and admins, everyone's); null when none is set;
   * undefined when the database doesn't have it yet (games_pending.sql part 3). */
  loadTarget(): Promise<Target | null | undefined>;
  /** HoDs and admins: sets the target. `endsAt` only for a date of their own; `reset` starts everyone's count again from now;
   * `startsAt` (Starts on: today or one of the next few days) moves the start there instead. */
  setTarget(unit: TargetUnit, amount: number, period: TargetPeriod, endsAt: string | null, reset: boolean, startsAt?: string | null): Promise<Target>;
  /** What the person signed in has checked, the last 7 days and all time; undefined when the database doesn't have it yet. */
  /** The batches the person signed in has checked in the last 7 days (games.my_checked). */
  loadChecked(): Promise<number | undefined>;
  /** The leaderboard everyone on the team sees (undefined before the SQL is run). */
  loadLeaderboard(): Promise<Leaderboard | undefined>;
  /** HoDs and admins: takes the target away, with the daily limit and everyone's own settings. */
  clearTarget(): Promise<void>;
  /** Whether the database has the daily limit and one person's own settings (games_pending.sql). */
  hasLimits(): Promise<boolean>;
  /** HoDs and admins: the most batches a member can be given in a day; null for no limit. Gives back the target. */
  setDayLimit(max: number | null): Promise<Target | null>;
  /** HoDs and admins: one member's own target number and most batches a day; null for either is the team's. */
  setMemberTarget(email: string, amount: number | null, max: number | null): Promise<Target | null>;
  /** HoDs and admins: one member's count towards the target starts again from now. */
  resetMember(email: string): Promise<Target | null>;
  /** Admins: every rejected question of the team, newest first, each marked `resent` once one with the same words was
   * sent again; undefined when the database doesn't have games.all_rejected yet. */
  loadAllRejected(): Promise<Bank | undefined>;
  /** Admins: the words and answers of the questions still waiting in these chapters, for merging dropped files (undefined before the SQL is run). */
  loadWaiting(chapters: string[]): Promise<Known[] | undefined>;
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
  /** Changed on Approve questions before it was decided. */
  edited?: boolean;
}
const fromDb = (r: DbQuestion): BankQuestion => ({
  ...r, line: 0, also: r.also ?? [], fill: r.fill ?? null, wrong_options: r.wrong_options ?? [], id: r.question_id, batch: r.batch_id ?? '', status: r.status ?? 'approved', note: r.note ?? '', reviewedAt: r.reviewed_at ?? r.approved_at ?? null, fromMemory: r.from_memory === true ? true : undefined, edited: r.edited === true ? true : undefined,
});

type DbPerson = Omit<NonNullable<Target['people']>[number], 'ownAmount' | 'ownMax'> & { own_amount?: number | null; own_max?: number | null };
interface DbTarget { unit: TargetUnit; amount: number; period: TargetPeriod; starts_at: string; ends_at: string; set_by: string | null; mine: number | null; max_batches?: number | null; people: DbPerson[] | null }
const fromDbTarget = (t: DbTarget): Target => ({
  unit: t.unit, amount: t.amount, period: t.period, startsAt: t.starts_at, endsAt: t.ends_at, setBy: t.set_by, mine: t.mine, maxBatches: t.max_batches ?? null,
  people: t.people?.map(({ own_amount, own_max, ...p }) => ({ ...p, ownAmount: own_amount ?? null, ownMax: own_max ?? null })) ?? null,
});
/** A change to the target, given back as it now is. */
async function changed(call: PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<Target | null> {
  const t = await ask(call as PromiseLike<{ data: DbTarget | null; error: { message: string } | null }>);
  return t ? fromDbTarget(t) : null;
}

/** Questions from the HoD desk's functions, with their batches. */
function toBank(rows: DbQuestion[]): Bank {
  const batches = new Map<string, Batch>();
  for (const r of rows) if (r.batch_id && !batches.has(r.batch_id)) batches.set(r.batch_id, { id: r.batch_id, at: r.sent_at ?? '' });
  return { batches: [...batches.values()], questions: rows.map(fromDb) };
}

/** The database's words for a function (or the whole `games` schema) that isn't there: its SQL hasn't been run. */
export const NOT_THERE = /could not find the function|schema cache|PGRST202|PGRST106|42883|function [^ ]+ does not exist|schema "?games"? does not exist/i;

/** Whether the database has the one-batch release (Skip batch and Skip question, games_pending.sql): asked once, by calling it
 * with no batch, and remembered; a lost connection is asked again next time. */
let skipKnown: Promise<boolean> | null = null;
export function hasSkip(): Promise<boolean> {
  skipKnown ??= (async () => {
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
/** Whether the database has Edit (games.edit_question): asked once the same way, with no question (which it refuses). */
let editKnown: Promise<boolean> | null = null;
export function hasEdit(): Promise<boolean> {
  editKnown ??= (async () => {
    try {
      const r = await db().rpc('edit_question', { p_id: '', p_question: '', p_answer: '', p_also: [], p_fill: null, p_wrong: [] });
      return !(r.error && NOT_THERE.test(r.error.message));
    } catch {
      editKnown = null;
      return false;
    }
  })();
  return editKnown;
}
/** Whether the database has the daily limit: asked once the same way, with nobody's email (which it refuses, changing nothing). */
let limitsKnown: Promise<boolean> | null = null;
export function hasLimits(): Promise<boolean> {
  limitsKnown ??= (async () => {
    try {
      const r = await db().rpc('reset_member', { p_email: '' });
      return !(r.error && NOT_THERE.test(r.error.message));
    } catch {
      limitsKnown = null;
      return false;
    }
  })();
  return limitsKnown;
}
/** The question bank loads this many questions at a time. */
export const BANK_PAGE = 4000;
/** The part asked for, or null from a database that doesn't have games.bank_page. */
const tolerant = async (call: PromiseLike<{ data: unknown; error: { message: string } | null }>) => {
  const r = await call;
  return r.error && NOT_THERE.test(r.error.message) ? { data: null, error: null } : (r as { data: DbQuestion[]; error: { message: string } | null });
};
/** Class, subject, chapter, topic (no topic last), question: the order games.bank() gives. */
const inBankOrder = (a: DbQuestion, b: DbQuestion) =>
  Number(a.class) - Number(b.class) || a.subject.localeCompare(b.subject) || Number(a.chapter_no) - Number(b.chapter_no)
  || Number(a.topic_no ?? Infinity) - Number(b.topic_no ?? Infinity) || Number(a.question_no) - Number(b.question_no) || (a.question_id < b.question_id ? -1 : 1);
/** Forgets the answers (a test). */
export const forgetSkip = () => { skipKnown = null; editKnown = null; limitsKnown = null; };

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

  loadMine: async () => toBank(await ask<DbQuestion[]>(db().rpc('my_waiting'))),
  loadDecided: async (status, after) => toBank(await ask<DbQuestion[]>(db().rpc('my_decided', { p_status: status, before_at: after?.reviewedAt ?? null, before_id: after?.id ?? null, take: APPROVED_PAGE }))),
  saveStatus: (ids, status, reason = '') => ask<SaveResult>(db().rpc('hod_set_status', { ids, new_status: status, reason })),
  hasSkip,
  skipBatch: async (batchId) => { await ask<number>(db().rpc('release_batch', { p_batch: batchId })); },
  hasEdit,
  editQuestion: async (id, q) => {
    await ask<unknown>(db().rpc('edit_question', { p_id: id, p_question: q.question, p_answer: q.answer, p_also: q.also, p_fill: q.fill, p_wrong: q.wrong_options }));
  },
  claimBatches: async (d, want = 3, other = false, skip = []) => {
    // the skipped list goes only to a database that can read it (the older Get questions has no such argument)
    const skipped = skip.length && (await hasSkip()) ? { p_skip: skip.slice(-500) } : {};
    const r = await ask<{ claimed: string[]; holding: string[]; next_board?: string | null; day_limit?: number | null }>(db().rpc('claim_batches', { p_board: d.board, p_grade: d.grade, p_subjects: d.subjects, p_want: want, p_other: other, ...skipped }));
    return { claimed: r.claimed, holding: r.holding, nextBoard: r.next_board ?? null, dayLimit: r.day_limit ?? null };
  },
  keepClaims: () => ask<string[]>(db().rpc('claims_keepalive')),
  releaseClaims: async () => { await ask<number>(db().rpc('release_claims')); },

  /* The bank a part at a time, put in order here: in one answer it had grown past the time the database allows (30 December
   * 2026). A database without games.bank_page yet is asked for all of it at once, as before. */
  loadQuestionBank: async () => {
    const all: DbQuestion[] = [];
    for (;;) {
      const r = await ask(tolerant(db().rpc('bank_page', { p_after: all[all.length - 1]?.question_id ?? '', p_take: BANK_PAGE })));
      if (r === null) return (await ask<DbQuestion[]>(db().rpc('bank'))).map(fromDb);
      all.push(...r);
      if (r.length < BANK_PAGE) return all.sort(inBankOrder).map(fromDb);
    }
  },

  loadTeamActivity: async () => (await ask<{ email: string; name: string | null; role: GamesRole; moderator: boolean; approved_week: number; rejected_week: number; approved_all: number; rejected_all: number; since?: string | null }[]>(db().rpc('team_activity')))
    .map((p): TeamActivity => ({ email: p.email, name: p.name, role: p.role, moderator: p.moderator, approvedWeek: p.approved_week, rejectedWeek: p.rejected_week, approvedAll: p.approved_all, rejectedAll: p.rejected_all, since: p.since ?? null })),
  loadTarget: async () => {
    const r = await db().rpc('target');
    if (r.error && NOT_THERE.test(r.error.message)) return undefined;
    const t = await ask<DbTarget | null>(Promise.resolve(r));
    return t ? fromDbTarget(t) : null;
  },
  setTarget: async (unit, amount, period, endsAt, reset, startsAt = null) =>
    fromDbTarget(await ask<DbTarget>(db().rpc('set_target', { p_unit: unit, p_amount: amount, p_period: period, p_ends_at: endsAt, p_reset: reset, p_starts_at: startsAt }))),
  loadChecked: async () => {
    const r = await db().rpc('my_checked');
    if (r.error && NOT_THERE.test(r.error.message)) return undefined;
    return ask<number>(Promise.resolve(r));
  },
  loadLeaderboard: async () => {
    const r = await db().rpc('leaderboard');
    if (r.error && NOT_THERE.test(r.error.message)) return undefined;
    const b = await ask<{ unit: TargetUnit; amount: number | null; starts_at: string; ends_at: string | null; people: Leaderboard['people'] }>(Promise.resolve(r));
    return { unit: b.unit, amount: b.amount, startsAt: b.starts_at, endsAt: b.ends_at, people: b.people };
  },
  clearTarget: async () => { await ask<null>(db().rpc('clear_target')); },
  hasLimits,
  setDayLimit: (max) => changed(db().rpc('set_day_limit', { p_max: max })),
  setMemberTarget: (email, amount, max) => changed(db().rpc('set_member_target', { p_email: email, p_amount: amount, p_max: max })),
  resetMember: (email) => changed(db().rpc('reset_member', { p_email: email })),
  loadAllRejected: async () => {
    const r = await db().rpc('all_rejected');
    if (r.error && NOT_THERE.test(r.error.message)) return undefined;
    const rows = await ask<(DbQuestion & { resent?: boolean })[]>(Promise.resolve(r));
    const bank = toBank(rows);
    bank.questions.forEach((q, i) => { if (rows[i].resent) q.resent = true; });
    return bank;
  },
  loadWaiting: async (chapters) => {
    const r = await db().rpc('waiting_questions', { p_chapters: chapters });
    if (r.error && NOT_THERE.test(r.error.message)) return undefined;
    return (await ask<{ chapter_id: string; question: string; answer: string; also: string[] | null }[]>(Promise.resolve(r))).map((q) => ({ ...q, also: q.also ?? [] }));
  },
  loadPeople: () => ask<Person[]>(db().rpc('admin_people')),
  setPersonRole: async (email, role) => { await ask<null>(db().rpc('admin_set_role', { person: email, new_role: role })); },
  removePerson: async (email) => { await ask<null>(db().rpc('admin_remove', { person: email })); },

  loadList: () => ask<AdminList>(db().rpc('admin_list')),
  saveChapters: (save) => ask<{ changes: number }>(db().rpc('admin_save_chapters', { changes: save })),
  topicQuestions: (chapterId, topicNo) => ask<TopicQuestions>(db().rpc('admin_topic_questions', { chapter: chapterId, topic_no: topicNo })),
};
