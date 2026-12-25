import type { Target, TargetUnit } from './rows';

/* The team's target, in words: how far a person is, how long is left, and the end of a day typed in. */

const DAY = 86_400_000;

/** India is UTC+5:30 all year (no daylight saving). A typed day ends there, whatever this device's clock says. */
const INDIA_OFFSET = 5.5 * 3_600_000;

/** The end of a typed day (YYYY-MM-DD) in India time, as the database stores it; null when it isn't a real date. */
export function endOfDay(typed: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(typed.trim());
  if (!m) return null;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 23, 59, 59, 999));
  if (d.getUTCMonth() !== Number(m[2]) - 1) return null;
  return new Date(d.getTime() - INDIA_OFFSET).toISOString();
}

/** A moment as its day in India, YYYY-MM-DD: what `endOfDay` was given (for putting a saved end date back in the date box). */
export function indiaDayOf(iso: string): string {
  return new Date(new Date(iso).getTime() + INDIA_OFFSET).toISOString().slice(0, 10);
}

/** A day as YYYY-MM-DD on this device's clock (for a date box). */
export function dayOf(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** "6 batches", "1 question". */
export const amountOf = (n: number, unit: TargetUnit) => `${n} ${n === 1 ? (unit === 'batches' ? 'batch' : 'question') : unit}`;

/** Whole days left, rounded up: 0 once it has ended. */
export const daysLeft = (t: Pick<Target, 'endsAt'>, now = Date.now()) => Math.max(0, Math.ceil((new Date(t.endsAt).getTime() - now) / DAY));

/** "Sat 27 Dec". */
export const shortDay = (iso: string, inIndia = false) => new Date(iso).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', ...(inIndia ? { timeZone: 'Asia/Kolkata' } : {}) });

/** How long is left, in words: "5 days left", "1 day left", "Ended Sat 27 Dec". */
export function timeLeft(t: Pick<Target, 'endsAt'>, now = Date.now()): string {
  if (new Date(t.endsAt).getTime() <= now) return `Ended ${shortDay(t.endsAt)}`;
  const n = daysLeft(t, now);
  return n === 1 ? '1 day left' : `${n} days left`;
}

/** A count against the target, from 0 to 1, for a bar. */
export const share = (done: number, amount: number) => (amount > 0 ? Math.min(1, done / amount) : 0);

/** A month on from a day, n times, as Postgres adds months: from 31 January, 28 February (or 29), then 31 March. */
function addMonths(iso: string | number, n: number): number {
  const d = new Date(iso);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + n);
  d.setUTCDate(Math.min(day, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()));
  return d.getTime();
}

/** The stretch a target counts now, as the database works it out (games.target_round): a 7 day or 1 month target starts
 * again by itself when it ends, so it is the week or month from its first start that holds `now`; a date target is as set. */
export function roundOf(period: Target['period'], startsAt: string | number, endsAt: string | number, now = Date.now()): { startsAt: string; endsAt: string } {
  const start = new Date(startsAt).getTime();
  if (period === 'week' && now >= new Date(endsAt).getTime()) {
    const k = Math.floor((now - start) / (7 * DAY));
    return { startsAt: new Date(start + k * 7 * DAY).toISOString(), endsAt: new Date(start + (k + 1) * 7 * DAY).toISOString() };
  }
  if (period === 'month' && now >= new Date(endsAt).getTime()) {
    let k = 0;
    while (addMonths(start, k + 1) <= now) k++;
    return { startsAt: new Date(addMonths(start, k)).toISOString(), endsAt: new Date(addMonths(start, k + 1)).toISOString() };
  }
  return { startsAt: new Date(start).toISOString(), endsAt: new Date(endsAt).toISOString() };
}

/** When a target counting from `start` ends now: 7 days or a month on (again and again, as it starts again by itself; a month
 * from 31 January is 28 February, as in Postgres), or the end of the day typed. Null for a date not yet typed. */
export function endFor(period: Target['period'], start: string | number, typed = '', now = Date.now()): string | null {
  if (period === 'date') return endOfDay(typed);
  const first = period === 'week' ? new Date(start).getTime() + 7 * DAY : addMonths(start, 1);
  return roundOf(period, start, first, now).endsAt;
}

/** "Saturday 27 December": the end of a target in full words, the day of the week first. */
export const longDay = (iso: string, inIndia = false) => new Date(iso).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', ...(inIndia ? { timeZone: 'Asia/Kolkata' } : {}) });
