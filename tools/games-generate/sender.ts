/*
 * Sending checked question files through the bot door (games.bot_submit_batch). No network of its own: `post` is the
 * call to the database, so the whole thing is tested with the real door on PGlite (send.test.ts).
 */
import { createHash } from 'node:crypto';
import { toRecord, type ListChapter } from '../../src/lib/games/rows';
import { check } from './loop';

/** What the database says about one batch it took. */
export interface Taken { batch_id: string | null; sent: number; already: number; sent_back: number; sent_back_ids: string[]; question_ids: string[] }
/** One call to games.bot_submit_batch (the key is added by whoever makes `post`). */
export type Post = (questions: object[]) => Promise<Taken>;

export interface FileResult {
  file: string;
  /** Questions in the file. */
  questions: number;
  /** Sent now, already in the database, or sent back to the bot before and unchanged. */
  sent: number; already: number; sentBack: number;
  batches: string[];
  /** Why the file was not sent (or not all of it), in plain words; empty when all is well. */
  problem?: string;
  skipped?: 'already sent' | 'dry run';
}
export interface Ledger { [file: string]: { hash: string; batches: string[]; at: string } }

/** The most questions one call takes (the same as BATCH_MAX in src/lib/games/api.ts and the 500 in the database). */
const BATCH_MAX = 500;

export const hashOf = (text: string) => createHash('sha256').update(text).digest('hex');

/** The questions of one file as the database takes them, or the reason the file can't be sent (it has errors). */
export function prepare(text: string, list: ListChapter[]): { records: object[]; problem?: string } {
  const { rows, issues } = check(text, list);
  const errors = issues.filter((x) => x.level === 'error');
  if (errors.length) return { records: [], problem: `${errors.length} error(s) in it (first: line ${errors[0].line}: ${errors[0].fix ?? errors[0].text}). Run check.ts on it and fix them first.` };
  const ready = rows.filter((r) => r.chapter_id && r.chapter);
  if (ready.length !== rows.length) return { records: [], problem: 'a question has no chapter lines above it.' };
  if (!ready.length) return { records: [], problem: 'it has no questions.' };
  return { records: ready.map(toRecord) };
}

/**
 * Sends each file (`files`: name and text). Nothing is sent when `dry`. `first` sends only that many questions of the
 * first file(s), for a test. A file whose text hasn't changed since it was sent (the ledger) is skipped; the database
 * skips repeats anyway, so this only saves calls. Returns the results and the new ledger.
 */
export async function sendFiles(
  files: { name: string; text: string }[], list: ListChapter[], post: Post,
  opts: { dry?: boolean; first?: number; ledger?: Ledger; now?: () => string } = {},
): Promise<{ results: FileResult[]; ledger: Ledger }> {
  const ledger: Ledger = { ...(opts.ledger ?? {}) };
  const results: FileResult[] = [];
  let left = opts.first ?? Infinity;
  for (const f of files) {
    const base: FileResult = { file: f.name, questions: 0, sent: 0, already: 0, sentBack: 0, batches: [] };
    const hash = hashOf(f.text);
    if (!opts.first && ledger[f.name]?.hash === hash) { results.push({ ...base, skipped: 'already sent' }); continue; }
    const { records, problem } = prepare(f.text, list);
    if (problem) { results.push({ ...base, problem }); continue; }
    if (left <= 0) break;
    const take = records.slice(0, Math.min(records.length, left));
    base.questions = take.length;
    if (opts.dry) { results.push({ ...base, skipped: 'dry run' }); left -= take.length; continue; }
    try {
      for (let i = 0; i < take.length; i += BATCH_MAX) {
        const r = await post(take.slice(i, i + BATCH_MAX));
        base.sent += r.sent; base.already += r.already; base.sentBack += r.sent_back;
        if (r.batch_id) base.batches.push(r.batch_id);
      }
    } catch (e) {
      const sentSoFar = base.sent ? ` The first ${base.sent} were sent before this; send again for the rest (repeats are skipped).` : '';
      results.push({ ...base, problem: `${(e as Error).message}${sentSoFar}` });
      break; // a refusal (a wrong key, the daily limit) would repeat for every file
    }
    left -= take.length;
    // only a whole file is remembered as sent: a test of the first few questions must not hide the rest
    if (!opts.first) ledger[f.name] = { hash, batches: base.batches, at: (opts.now ?? (() => new Date().toISOString()))() };
    results.push(base);
  }
  return { results, ledger };
}

/** The call to games.bot_submit_batch over the project's REST address, with only the public key and the bot's key. */
export function doorPost(url: string, publicKey: string, botKey: string): Post {
  return async (questions) => {
    let res: Response;
    try {
      res = await fetch(`${url.replace(/\/+$/, '')}/rest/v1/rpc/bot_submit_batch`, {
        method: 'POST',
        headers: { apikey: publicKey, Authorization: `Bearer ${publicKey}`, 'Content-Type': 'application/json', 'Content-Profile': 'games' },
        body: JSON.stringify({ secret: botKey, questions }),
      });
    } catch {
      throw new Error("Couldn't reach the database. Check the internet connection and the address.");
    }
    const body = await res.json().catch(() => null) as (Taken & { message?: string }) | null;
    if (!res.ok) throw new Error(body?.message ?? `The database answered ${res.status}.`);
    return body as Taken;
  };
}

