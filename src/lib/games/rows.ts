/**
 * The games team's question rows: the shape every part agrees on (the question formatter makes them, the HoD desk
 * approves them, the games read them), the files they download as, and the bank's statuses.
 *
 * Pure: no Supabase here. The database calls are in api.ts (real) and src/dummy/games-fake-api.ts (dummy mode).
 */

// ---------------------------------------------------------------- a question row

export type Difficulty = 'easy' | 'medium' | 'hard';
export const DIFFICULTIES: Difficulty[] = ['easy', 'medium', 'hard'];

/** The columns of a row, in order. These are the column names of the CSV and the keys of the JSON. */
export const COLUMNS = ['chapter_id', 'topic_id', 'board', 'class', 'subject', 'chapter_no', 'chapter', 'topic_no', 'topic', 'question_no', 'question', 'answer', 'also', 'fill', 'wrong_options', 'difficulty'] as const;

export interface Row {
  /** Board code + class + subject code + chapter number, such as CBSE10SCI01. Null until all four are known. */
  chapter_id: string | null;
  /** Chapter ID + "T" + topic number, such as CBSE10SCI01T02. */
  topic_id: string | null;
  board: string;
  class: number | null;
  subject: string;
  chapter_no: number | null;
  chapter: string;
  topic_no: number | null;
  topic: string;
  /** Position of the question within its topic (within its chapter when there is no topic), from 1. */
  question_no: number;
  question: string;
  answer: string;
  /** Other answers that count as right (up to 5). */
  also: string[];
  /** The fill-in-the-blank version: a sentence with ___ where the answer goes. Null when none was written. */
  fill: string | null;
  /** Multiple choice: the wrong options shown beside the answer (3 to 5). Empty for an ordinary question. */
  wrong_options: string[];
  difficulty: Difficulty | null;
  /** The line of the Questions box the question starts on (its Q: line). Not exported. */
  line: number;
  /** Its last line, and the detail lines it is under (Board, Class, Subject, Chapter, Topic). Not exported. */
  end?: number;
  under?: number[];
  /** Sent with `--force`: what the checker said was wrong with it, which was set aside. Not exported. */
  forced?: string[];
  /** Written from the AI's own knowledge, not the official book (`Source: memory`): the approver checks its facts harder. */
  fromMemory?: boolean;
}

// ---------------------------------------------------------------- rows as files

type Record_ = Record<(typeof COLUMNS)[number], string | number | string[] | null> & { from_memory?: boolean };

/** A row as the database sees it: the columns only, with an empty value as null (and an empty list as []). */
export function toRecord(r: Row): Record_ {
  const out = {} as Record_;
  for (const c of COLUMNS) out[c] = r[c] === '' ? null : r[c];
  if (r.fromMemory) out.from_memory = true; // only what the database should keep; the files and CSV are unchanged
  return out;
}

/** A header row, then one line per question. Other answers and wrong options go in one cell each, separated by "; ". */
function table(rows: Row[], sep: string, cell: (v: string) => string): string {
  const line = (r: Row) => {
    const rec = toRecord(r);
    return COLUMNS.map((c) => { const v = rec[c]; return cell(Array.isArray(v) ? v.join('; ') : String(v ?? '')); }).join(sep);
  };
  return [COLUMNS.join(sep), ...rows.map(line)].join('\n');
}

/**
 * CSV with a header row (RFC 4180 quoting, no byte-order mark), ready to import into a table. A cell starting with
 * = + - @ (or a tab or return) would run as a formula in a spreadsheet, so it gets a ' in front, which spreadsheets read
 * as "this is text" and don't show.
 */
const plain = (v: string) => (/^[=+\-@\t\r]/.test(v) ? `'${v}` : v);
export const toCSV = (rows: Row[]) => table(rows, ',', (raw) => { const v = plain(raw); return /[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; }) + '\n';

export const toJSON = (rows: Row[]) => JSON.stringify(rows.map(toRecord), null, 2) + '\n';

/** Tab-separated with a header row, for pasting into Google Sheets or Excel. */
export const toTSV = (rows: Row[]) => table(rows, '\t', (v) => v.replace(/\t/g, ' '));

// ---------------------------------------------------------------- the question bank

export type Status = 'pending' | 'approved' | 'rejected';
/** A batch of questions, one chapter. `id` is its batch ID, such as B20261009-03 (the 3rd batch sent that day); `at` when it was sent. Never who sent it. */
export interface Batch { id: string; at: string }
/** What a reviewer tells Get questions about themselves (kept in this browser): board, grade, and subjects they'd like first. */
export interface ReviewerDetails { board: string; grade: number; subjects: string[] }
/** What Get questions gives back: the batches just given, all the batches the person holds, and (when there is nothing for them and they
 * hold nothing) the name of another board that has batches for them. */
export interface ClaimResult { claimed: string[]; holding: string[]; nextBoard: string | null;
  /** The person's most batches a day, set when that is why nothing was given. */
  dayLimit?: number | null }
/** A question in the bank. `id` is its question ID, such as CBSE10SCI01T02Q003 (chapter, topic 02, question 003). */
export interface BankQuestion extends Row { id: string; batch: string; status: Status; note: string; reviewedAt: string | null;
  /** Changed on Approve questions before it was decided (Edit); how it was is kept in the database. */
  edited?: boolean;
  /** Rejected, and one with the same words was sent again since (an admin's Rejected tab: Copy for the AI leaves it out). */
  resent?: boolean }
/** What Edit on Approve questions can change in a waiting question. */
export type QuestionEdit = Pick<Row, 'question' | 'answer' | 'also' | 'fill' | 'wrong_options'>;
export interface Bank { batches: Batch[]; questions: BankQuestion[] }

/** Approve, reject (with a reason) or move back to waiting, on the page's copy of the bank. */
export function setStatus(bank: Bank, ids: string[], status: Status, note: string, at: string): Bank {
  const pick = new Set(ids);
  return {
    ...bank,
    questions: bank.questions.map((q) => (pick.has(q.id) ? { ...q, status, note: status === 'rejected' ? note.trim() : '', reviewedAt: status === 'pending' ? null : at } : q)),
  };
}

export const counts = (bank: Bank): Record<Status, number> => ({
  pending: bank.questions.filter((q) => q.status === 'pending').length,
  approved: bank.questions.filter((q) => q.status === 'approved').length,
  rejected: bank.questions.filter((q) => q.status === 'rejected').length,
});

// ---------------------------------------------------------------- the games team

/**
 * What a person on the games team may do: member (write and send questions, and approve or reject what others wrote), hod (also
 * approve them) or admin (also manage the team). Only people on the team list get in; everyone else gets null.
 */
export type GamesRole = 'admin' | 'hod' | 'member';
export const ROLE_NAMES: Record<GamesRole, string> = { admin: 'Admin', hod: 'HoD', member: 'Member' };

/** What the database says about the signed-in person: their role, null when not on the team, or 'reauth' when they
 * signed in in a way that doesn't prove their email (a password): they must sign in with Google or an email link. */
export type RoleCheck = GamesRole | 'reauth' | null;

/** Someone on the games team. `moderator`: the admin who runs it, whom nobody can remove or demote. */
/** What one person on the team has decided (what they hold now): questions approved and rejected in the last 7 days, and all time. */
/** The team's target (19 December 2026): every person checks `amount` batches or questions between `startsAt` and `endsAt`.
 * `mine`: the signed-in person's count so far; `people`: everyone's, for HoDs and admins only (null for a member). */
export type TargetUnit = 'batches' | 'questions';
export type TargetPeriod = 'week' | 'month' | 'date';
export interface Target {
  unit: TargetUnit; amount: number; period: TargetPeriod; startsAt: string; endsAt: string; setBy: string | null; mine: number | null;
  /** The most batches a day (null: no limit): a member's own, or for HoDs and admins the team's. */
  maxBatches?: number | null;
  /** `amount`: this person's own number (the team's unless `ownAmount`); `ownMax`: their own most batches a day, if set. */
  people: { email: string; name: string | null; role: GamesRole; done: number; amount?: number; ownAmount?: number | null; ownMax?: number | null }[] | null;
}
/** The leaderboard (games.leaderboard()): who has checked something in this round of the target, each with the batches and the
 * questions they checked then, most questions first; with no target (`amount` null) everyone's of the last 7 days.
 * Names only; `me` is the reader's own line. */
export interface Leaderboard { unit: TargetUnit; amount: number | null; startsAt: string; endsAt: string | null; people: { name: string; batches: number; questions: number; me: boolean; /** Their own number, where it differs from the team's. */ amount?: number | null }[] }
export interface TeamActivity { email: string; name: string | null; role: GamesRole; moderator: boolean; approvedWeek: number; rejectedWeek: number; approvedAll: number; rejectedAll: number;
  /** With a target: when `approvedWeek` and `rejectedWeek` count from (its last reset or round); absent, they are the last 7 days. */
  since?: string | null }
export interface Person { email: string; name: string | null; role: GamesRole; moderator: boolean; added_at: string; last_seen_at: string | null }

// ---------------------------------------------------------------- the fixed list of chapters and topics

/** `questions`: how many the topic has, of any status (left out when not known). A topic with none is quietly replaced by the topics a file brings. */
export interface ListTopic { topic_id: string; topic_no: number; name: string; questions?: number }
/**
 * A chapter on the list, with its topics. `board` and `subject` are their names, as on the site's lists. `open`: the list
 * doesn't fix its topics, so its questions may go under topics of their own; `topics` are then the ones already used
 * (when it is left out, a chapter with no topics is open). `questions`: how many it has, approved and waiting (rejected ones
 * left out); missing until games_pending.sql part 2 has been run.
 */
export interface ListChapter { chapter_id: string; board: string; class: number; subject: string; chapter_no: number; name: string; topics: ListTopic[]; open?: boolean; questions?: number }

/** A chapter as admins see it on the Chapters page, with how many questions it and each topic have (of any status:
 * while it has any, its number stays and it can't be deleted). */
export interface AdminChapter extends Omit<ListChapter, 'topics' | 'open'> { open: boolean; questions: number; topics: (ListTopic & { questions: number })[] }
/** A change an admin made to the list. `by` is their name on the team (else their email). */
export interface ListChange { at: string; by: string; action: 'add' | 'rename' | 'renumber' | 'delete' | 'topics'; detail: string }
/** The list for the Chapters page, with the latest changes, newest first. */
export interface AdminList { chapters: AdminChapter[]; log: ListChange[] }

/** One board, class and subject: the Chapters page shows and saves the list one of these at a time. */
export interface ListGroup { board: string; class: number; subject: string }
/** A chapter of a group as the page was shown it (games.list_group): sent back on saving, so nothing changed since is
 * overwritten. */
export interface SavedChapter { chapter_id: string; chapter_no: number; name: string; open: boolean; topics: { topic_no: number; name: string }[] }
/** A chapter of a group as it is to be: `chapter_id` null for a new one; each topic's `was` is its number until now
 * (null for a new topic). A chapter or topic left out is deleted. */
export interface ChapterToSave { chapter_id: string | null; chapter_no: number; name: string; open: boolean; topics: { was: number | null; topic_no: number; name: string }[] }
/** What "Save changes" sends: one group, as it was and as it is to be. */
export interface ListSave extends ListGroup { before: SavedChapter[]; after: ChapterToSave[] }
/** A question under a topic on the Chapters page. */
export interface TopicQuestion { question_id: string; question: string; answer: string; status: Status }
/** Up to 20 of a topic's questions, in order, and how many it has. */
export interface TopicQuestions { total: number; questions: TopicQuestion[] }
/** The most questions the Chapters page shows under a topic. */
export const TOPIC_QUESTIONS_MAX = 20;

/** For searching: lower case, accents and extra spaces gone. */
const searchable = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();

/** Search on the Approved and Rejected tabs: whether every word typed is somewhere in the question, its answers and
 * options, its chapter or topic, or the reason it was rejected (in any order, case and accents ignored). */
export function matchesSearch(q: BankQuestion, typed: string): boolean {
  const words = searchable(typed).split(' ').filter(Boolean);
  if (!words.length) return true;
  const all = searchable([q.question, q.answer, ...q.also, q.fill ?? '', ...q.wrong_options, q.chapter, q.topic, q.note, q.chapter_no === null ? '' : `chapter ${q.chapter_no}`].join(' '));
  return words.every((w) => all.includes(w));
}

/** A text cut into the parts a search found (`hit`) and the rest, for highlighting: each word typed, wherever it is,
 * case and accents ignored, as `matchesSearch` finds it. */
export function searchParts(text: string, typed: string): { text: string; hit: boolean }[] {
  const words = searchable(typed).split(' ').filter(Boolean);
  if (!words.length || !text) return [{ text, hit: false }];
  // the text as searched, one character for each of the text's own, so a place found maps back
  const chars = [...text];
  const plainChars = chars.map((c) => { const p = c.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase(); return p.length === 1 ? p : c.toLowerCase().slice(0, 1) || c; });
  const flat = plainChars.join('');
  const hit = new Array<boolean>(chars.length).fill(false);
  for (const w of words) {
    for (let at = flat.indexOf(w); at !== -1; at = flat.indexOf(w, at + 1)) for (let k = at; k < at + w.length; k++) hit[k] = true;
  }
  const out: { text: string; hit: boolean }[] = [];
  chars.forEach((c, i) => {
    const last = out[out.length - 1];
    if (last && last.hit === hit[i]) last.text += c;
    else out.push({ text: c, hit: hit[i] });
  });
  return out;
}
