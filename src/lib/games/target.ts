import type { Target, TargetUnit } from './rows';

/* The team's target, in words: how far a person is, how long is left, and the end of a day typed in. */

const DAY = 86_400_000;

/** The end of a typed day (YYYY-MM-DD) on this device's clock, as the database stores it; null when it isn't a real date. */
export function endOfDay(typed: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(typed.trim());
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 23, 59, 59, 999);
  return d.getMonth() === Number(m[2]) - 1 ? d.toISOString() : null;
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
export const shortDay = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });

/** How long is left, in words: "5 days left", "1 day left", "Ended Sat 27 Dec". */
export function timeLeft(t: Pick<Target, 'endsAt'>, now = Date.now()): string {
  if (new Date(t.endsAt).getTime() <= now) return `Ended ${shortDay(t.endsAt)}`;
  const n = daysLeft(t, now);
  return n === 1 ? '1 day left' : `${n} days left`;
}

/** A count against the target, from 0 to 1, for a bar. */
export const share = (done: number, amount: number) => (amount > 0 ? Math.min(1, done / amount) : 0);

/** When a target would end, as the database works it out (games.set_target): 7 days or a month on from its start (a month
 * from 31 January is 28 February, as in Postgres), or the end of the day typed. Null for a date not yet typed. */
export function endFor(period: Target['period'], start: string | number, typed = ''): string | null {
  if (period === 'date') return endOfDay(typed);
  const d = new Date(start);
  if (period === 'week') return new Date(d.getTime() + 7 * DAY).toISOString();
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + 1);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d.toISOString();
}

/** "Saturday 27 December": the end of a target in full words, the day of the week first. */
export const longDay = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
