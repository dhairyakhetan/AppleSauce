import { useEffect, useState } from 'react';
import { CalendarDays, Clock, Layers, Minus, Plus, RotateCcw, SlidersHorizontal, Target as TargetIcon, Trash2, Users } from 'lucide-react';
import type { GamesApi } from '@/lib/games/api';
import { type Target, type TargetPeriod, type TargetUnit } from '@/lib/games/rows';
import { amountOf, dayOf, endFor, endOfDay, indiaDayOf, longDay, shortDay, timeLeft } from '@/lib/games/target';
import { cn } from '@/lib/utils';
import { Dialog, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Popup } from './Popup';
import { btn, CARD, FIELD, useLatch } from './helpers';
import { FadeAway, Morph, SlidingPill } from './shared';
import { Picker } from './Picker';
import { TargetBar } from './TargetBar';
import { MemberTarget, typedNumber } from './MemberTarget';

/* "Set target for team" on the Team page (19 December 2026, owner): HoDs and admins give every person on the team the same
   target, a number of batches or questions, ending in 7 days, a month or on a day they type. The page shows the target now
   and how far each person is; the "Set target" button opens a popup with the form (20 December 2026, owner). Saving keeps
   everyone's count, whatever the number becomes (a count past the target shows as "8 of 6 batches"); Reset progress starts
   everyone again from 0 now (the weekly reset); Remove target takes it away. Both ask first, in the popup. The database
   (games.set_target) checks all of it. Since 28 December 2026 (owner): the popup also has "Most batches a day" for every member
   (blank: no limit), and each member's row opens their own settings (MemberTarget.tsx). */

const ENDS: { value: TargetPeriod; label: string }[] = [
  { value: 'week', label: 'Every week' },
  { value: 'month', label: 'Every month' },
  { value: 'date', label: 'Pick a date' },
];

/** A 7 day or 1 month target starts again by itself when it ends (games.target_round), so no reset is needed each week. */
const AGAIN: Record<TargetPeriod, string> = { week: ' · every week', month: ' · every month', date: '' };

type Asking = 'reset' | 'remove' | null;

/** The 5 days Starts on offers: 2 before today, today and 2 after (YYYY-MM-DD). */
const nearDays = () => [-2, -1, 0, 1, 2].map((k) => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + k); return dayOf(d.toISOString()); });

export function TeamTarget({ api, target, onChange }: { api: GamesApi; target: Target | null; onChange: (t: Target | null) => void }) {
  const near = nearDays();
  const [open, setOpen] = useState(false);
  const [unit, setUnit] = useState<TargetUnit>('batches');
  const [amount, setAmount] = useState('6');
  const [period, setPeriod] = useState<TargetPeriod>('week');
  const [date, setDate] = useState('');
  /** Starts on, for a week or month (26 December 2026, owner: "2 days before the current day and 2 days after"): 'today', or
   * another of those days (its first moment, YYYY-MM-DD); 'keep' is an existing target's start when it is none of them. */
  const [startDay, setStartDay] = useState('today');
  const [busy, setBusy] = useState(false);
  /** The most batches a day, as typed; blank is no limit. */
  const [maxDay, setMaxDay] = useState('');
  /** Whether the database has the daily limit and members' own settings (games_pending.sql). */
  const [limits, setLimits] = useState(false);
  /** The member whose own settings are open. */
  const [member, setMember] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [asking, setAsking] = useState<Asking>(null);
  // the popup keeps the target it opened with while it closes (a removed one stays named until it is gone)
  const had = useLatch(open ? { t: target } : null)?.t ?? target;

  useEffect(() => {
    let live = true;
    void api.hasLimits().then((x) => { if (live) setLimits(x); });
    return () => { live = false; };
  }, [api]);

  // each opening starts from the target as it is now
  useEffect(() => {
    if (!open) return;
    setUnit(target?.unit ?? 'batches');
    setAmount(String(target?.amount ?? 6));
    setPeriod(target?.period ?? 'week');
    setDate(target?.period === 'date' ? indiaDayOf(target.endsAt) : '');
    setMaxDay(String(target?.maxBatches ?? ''));
    setStartDay(target ? (near.includes(dayOf(target.startsAt)) ? (dayOf(target.startsAt) === near[2] ? 'today' : dayOf(target.startsAt)) : 'keep') : 'today');
    setError('');
    setAsking(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only on opening, not when the target is read again meanwhile
  }, [open]);

  const save = async (reset: boolean) => {
    setError('');
    setAsking(null);
    const n = Number(amount);
    if (!Number.isInteger(n) || n < 1 || n > 10_000) { setError('Type a number from 1 to 10000.'); return; }
    const ends = period === 'date' ? endOfDay(date) : null;
    if (period === 'date' && !ends) { setError('Type the date the target ends.'); return; }
    const max = typedNumber(maxDay, 1000);
    if (Number.isNaN(max)) { setError('Batches a day is a number from 1 to 1000, or blank for no limit.'); return; }
    setBusy(true);
    try {
      const t = await api.setTarget(unit, n, period, ends, reset || !target, startIso);
      onChange(t);
      if (limits && max !== (t.maxBatches ?? null)) onChange(await api.setDayLimit(max));
      setNote(reset ? `Everyone starts again from 0: ${amountOf(t.amount, t.unit)} each member by ${shortDay(t.endsAt, t.period === 'date')}.` : `Target set: ${amountOf(t.amount, t.unit)} each member by ${shortDay(t.endsAt, t.period === 'date')}.`);
      setOpen(false);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setError('');
    setAsking(null);
    setBusy(true);
    try {
      await api.clearTarget();
      onChange(null);
      setNote('The target was taken away.');
      setOpen(false);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const today = dayOf(new Date().toISOString());
  // Starts on: today, or the first moment of one of the 2 days before or after, each with its day of the week; a target
  // set further back keeps its own day as an option too
  const ownDay = target ? dayOf(target.startsAt) : null;
  const startOptions = [
    ...(ownDay && !near.includes(ownDay) ? [{ value: 'keep', label: shortDay(target!.startsAt) }] : []),
    ...near.map((d) => (d === today ? { value: 'today', label: `Today, ${shortDay(new Date().toISOString())}` } : { value: d, label: shortDay(new Date(`${d}T12:00:00`).toISOString()) })),
  ];
  const repeats = period !== 'date';
  // the day it starts now is no change (the count stays); any other day moves the start
  const picked = startDay === 'today' ? today : startDay;
  const startIso = !repeats || startDay === 'keep' || picked === ownDay ? null : startDay === 'today' ? new Date().toISOString() : new Date(`${startDay}T00:00:00`).toISOString();
  const yearOn = dayOf(new Date(Date.now() + 365 * 86_400_000).toISOString());
  // when it would end: Save keeps the start (so the count), a new target or a reset starts now
  const savedEnd = endFor(period, startIso ?? (target ? target.startsAt : Date.now()), date);
  const resetEnd = endFor(period, startIso ?? Date.now(), date);
  const passed = !!savedEnd && new Date(savedEnd).getTime() <= Date.now();

  const reachedCount = target?.people?.filter((p) => p.done >= (p.amount ?? target.amount)).length ?? 0;
  const members = target?.people?.length ?? 0;
  const chip = 'inline-flex items-center gap-1.5 rounded-full bg-muted px-2.5 py-1 text-[13px] text-foreground tabular-nums';
  const label = 'text-[13px] font-semibold text-warm-secondary';
  // a segment of a sliding choice: the white highlight behind the chosen one glides between them (SlidingPill)
  const seg = (on: boolean) => cn('relative z-[1] flex min-h-10 min-w-0 flex-1 items-center justify-center rounded-[10px] px-1.5 text-[14px] font-semibold transition-colors duration-200 sm:px-3',
    on ? 'text-foreground' : 'text-warm-secondary hover:text-foreground');
  const pill = 'rounded-[10px] bg-card shadow-sm ring-1 ring-border';

  return (
    <section aria-labelledby="target-h" className={cn(CARD, 'flex flex-col gap-5 p-4 sm:p-6')}>
      <div className="flex items-start justify-between gap-3">
        <h2 id="target-h" className="flex items-center gap-2 text-[15px] font-semibold text-foreground">
          <TargetIcon aria-hidden className="size-4 text-warm-meta" /> Set target for team
        </h2>
        <button type="button" className={btn(target ? 'card' : 'brand', 'shrink-0')} onClick={() => { setNote(''); setOpen(true); }}>
          {target ? 'Change target' : 'Set target'}
        </button>
      </div>

      <div data-testid="target-now" className="-mt-2 flex flex-col gap-3">
        {target ? (
          <>
            <p className="flex flex-wrap items-baseline gap-x-2 text-warm-secondary">
              <b className="text-[28px] font-semibold leading-none text-foreground tabular-nums">{amountOf(target.amount, target.unit)}</b>{' '}
              <span className="text-[15px]">each member{AGAIN[target.period]}</span>
            </p>
            <p className="flex flex-wrap items-center gap-2">
              <span className={chip}><CalendarDays aria-hidden className="size-3.5 text-warm-meta" />{shortDay(target.startsAt)} → {shortDay(target.endsAt, target.period === 'date')}</span>
              <span className="sr-only"> · ends {longDay(target.endsAt, target.period === 'date')} · </span>
              <span className={chip}><Clock aria-hidden className="size-3.5 text-warm-meta" />{timeLeft(target)}</span>
              {!!target.maxBatches && !!target.people && <span className={chip}><Layers aria-hidden className="size-3.5 text-warm-meta" />At most {amountOf(target.maxBatches, 'batches')} a day</span>}
              {members > 0 && <span className={chip}><Users aria-hidden className="size-3.5 text-warm-meta" />{reachedCount} of {members} {members === 1 ? 'member' : 'members'} there</span>}
              {target.setBy && <span className="text-[13px] text-warm-meta"> · set by {target.setBy}</span>}
            </p>
          </>
        ) : (
          <p className="max-w-prose text-[14px] text-warm-secondary">No target yet. Every member gets the same one, and sees how far they are on Approve questions. HoDs and admins aren&apos;t counted.</p>
        )}
      </div>

      {note && <FadeAway key={note} onGone={() => setNote('')}><p className="rounded-2xl bg-mint px-4 py-3 text-[14px] text-foreground" role="status">{note}</p></FadeAway>}

      {target?.people && target.people.length > 0 && (
        <ul className="-mx-1 flex flex-col divide-y divide-border border-t border-border" aria-label="How far each person is">
          {target.people.map((p) => (
            <li key={p.email} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1.5 px-1 py-2 sm:grid-cols-[minmax(0,12rem)_minmax(0,1fr)_auto]">
              <div className="flex min-w-0 flex-col">
                <p className="truncate text-[14px] font-semibold text-foreground">{p.name ?? p.email}</p>
                {!!p.ownMax && <p className="text-[12px] text-warm-meta">At most {p.ownMax} a day</p>}
              </div>
              <TargetBar done={p.done} amount={p.amount ?? target.amount} unit={target.unit} className="order-last col-span-2 sm:order-none sm:col-span-1" />
              {limits && (
                <button type="button" aria-haspopup="dialog" aria-label={`Options for ${p.name ?? p.email}`} title="Their target, daily limit and reset"
                  className="flex size-11 items-center justify-center rounded-full text-warm-secondary transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                  onClick={() => { setNote(''); setMember(p.email); }}>
                  <SlidersHorizontal aria-hidden className="size-4" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      <MemberTarget api={api} target={target} person={target?.people?.find((p) => p.email === member) ?? null}
        onChange={onChange} onDone={setNote} onClose={() => setMember(null)} />

      <Dialog open={open} onOpenChange={(o) => { if (!busy) setOpen(o); }}>
        <Popup className="max-h-[calc(100dvh-1.5rem)] max-w-lg gap-5 overflow-y-auto rounded-2xl bg-card">
          <div className="flex flex-col gap-1.5">
            <DialogTitle className="pr-8">{had ? 'Change the team’s target' : 'Set a target for the team'}</DialogTitle>
            <DialogDescription>The same for every member. HoDs and admins aren’t counted.</DialogDescription>
          </div>

          <form className="flex flex-col gap-5" onSubmit={(e) => { e.preventDefault(); void save(false); }}>
            <div className="flex flex-col gap-2">
              <span className={label}>Each member checks</span>
              <div className="grid grid-cols-2 gap-3">
                <div className="flex h-11 items-center rounded-xl bg-card ring-1 ring-border focus-within:ring-2 focus-within:ring-focus">
                  <button type="button" aria-label="One fewer" className="flex size-11 items-center justify-center rounded-l-xl text-warm-secondary hover:text-foreground disabled:opacity-40"
                    disabled={Number(amount) <= 1} onClick={() => { setAmount(String(Math.max(1, (Number(amount) || 1) - 1))); setError(''); setAsking(null); }}>
                    <Minus aria-hidden className="size-4" />
                  </button>
                  <input type="number" inputMode="numeric" min={1} max={10000} step={1} value={amount} aria-label="How many"
                    onChange={(e) => { setAmount(e.target.value); setError(''); setAsking(null); }}
                    className="h-full min-w-0 flex-1 bg-transparent text-center text-[17px] font-semibold text-foreground tabular-nums outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none" />
                  <button type="button" aria-label="One more" className="flex size-11 items-center justify-center rounded-r-xl text-warm-secondary hover:text-foreground disabled:opacity-40"
                    disabled={Number(amount) >= 10000} onClick={() => { setAmount(String(Math.min(10000, (Number(amount) || 0) + 1))); setError(''); setAsking(null); }}>
                    <Plus aria-hidden className="size-4" />
                  </button>
                </div>
                <button type="button" title="Click to change" className="relative flex h-11 min-w-0 items-center gap-1 rounded-xl bg-muted p-1"
                  aria-label={`${unit === 'batches' ? 'Batches' : 'Questions'} (click to change to ${unit === 'batches' ? 'questions' : 'batches'})`}
                  onClick={() => { setUnit((u) => (u === 'batches' ? 'questions' : 'batches')); setAsking(null); }}>
                  <SlidingPill active={unit} className={pill} />
                  <span aria-hidden data-pill="batches" className={seg(unit === 'batches')}>Batches</span>
                  <span aria-hidden data-pill="questions" className={seg(unit === 'questions')}>Questions</span>
                </button>
              </div>
            </div>

            <fieldset className="flex flex-col gap-2">
              <legend className={cn(label, 'mb-2')}>How long</legend>
              <div className="relative flex items-center gap-1 rounded-xl bg-muted p-1">
                <SlidingPill active={period} className={pill} />
                {ENDS.map((o) => (
                  <label key={o.value} data-pill={o.value} className={cn(seg(period === o.value), 'cursor-pointer has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-focus')}>
                    <input type="radio" name="target-ends" value={o.value} checked={period === o.value} className="sr-only"
                      onChange={() => { setPeriod(o.value); setError(''); setAsking(null); }} />
                    {o.label}
                  </label>
                ))}
              </div>
            </fieldset>

            <Morph step={repeats ? 'repeats' : 'date'} className="rounded-2xl">
            <div className="flex flex-col gap-3 rounded-2xl bg-muted p-4">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                {repeats ? (
                  <>
                    <label htmlFor="target-starts" className={label}>Starts on</label>
                    <Picker id="target-starts" look="field" label="Starts on" value={startDay} options={startOptions}
                      onPick={(v) => { setStartDay(v); setError(''); setAsking(null); }} />
                  </>
                ) : (
                  <>
                    <label htmlFor="target-date" className={label}>Ends on</label>
                    <input id="target-date" type="date" aria-label="End date" value={date} min={today} max={yearOn} onChange={(e) => { setDate(e.target.value); setError(''); setAsking(null); }}
                      className={cn(FIELD, 'h-10 w-auto tabular-nums')} />
                  </>
                )}
              </div>
              <div className="flex items-start gap-3 border-t border-border pt-3">
                <CalendarDays aria-hidden className={cn('mt-0.5 size-4 shrink-0', passed ? 'text-destructive' : 'text-warm-meta')} />
                <div className="flex min-w-0 flex-col gap-0.5" aria-live="polite">
                  <p className={cn('text-[15px] font-semibold', passed ? 'text-destructive' : 'text-foreground')} data-testid="target-ends">
                    {savedEnd ? (passed ? `That would end ${longDay(savedEnd, period === 'date')}, which has passed.` : `Ends ${longDay(savedEnd, period === 'date')}`) : 'Type the day it ends.'}
                  </p>
                  {savedEnd && !passed && (
                    <p className="text-[13px] text-warm-secondary">
                      {period === 'date' ? 'It just ends then.' : 'Then it starts again from 0 by itself.'}
                      {had && (startIso ? ' A new start day counts everyone from 0 from then.' : ' Saving keeps everyone\'s count as it is.')}
                    </p>
                  )}
                </div>
              </div>
            </div>
            </Morph>

            {limits && (
              <div className="flex flex-col gap-2">
                <label htmlFor="target-max" className={label}>Most batches a day</label>
                <input id="target-max" type="text" inputMode="numeric" placeholder="No limit" value={maxDay} aria-describedby="target-max-hint"
                  onChange={(e) => { setMaxDay(e.target.value); setError(''); setAsking(null); }} className={cn(FIELD, 'h-11 w-full tabular-nums')} />
                <p id="target-max-hint" className="text-[13px] text-warm-secondary">For each member, midnight to midnight. Leave blank for no limit.</p>
              </div>
            )}

            {error && <p className="rounded-2xl bg-destructive/10 px-4 py-3 text-[14px] text-foreground" role="alert">{error}</p>}

            <Morph step={asking ?? 'form'}>
              {asking ? (
                <div className="flex flex-col gap-3 rounded-2xl bg-muted p-4" role="group" aria-label={asking === 'remove' ? 'Remove the target?' : 'Start everyone again from 0?'}>
                  <div className="flex flex-col gap-1">
                    <p className="text-[15px] font-semibold text-foreground">{asking === 'remove' ? 'Remove the target?' : 'Start everyone again from 0?'}</p>
                    <p className="text-[14px] text-warm-secondary">
                      {asking === 'remove'
                        ? 'Nobody will have a target or a daily limit until one is set again.'
                        : `Everyone's count goes back to 0 now${resetEnd ? `, and the target ends ${longDay(resetEnd)}` : ''}.`}
                    </p>
                  </div>
                  <div className="flex flex-col gap-2 sm:flex-row-reverse">
                    <button type="button" className={btn(asking === 'remove' ? 'danger' : 'brand', 'w-full sm:w-auto')} disabled={busy}
                      onClick={() => { if (asking === 'remove') void remove(); else void save(true); }}>
                      {asking === 'remove' ? 'Yes, remove it' : 'Yes, reset'}
                    </button>
                    <button type="button" className={btn('quiet', 'w-full sm:w-auto sm:mr-auto')} onClick={() => setAsking(null)}>Keep it</button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center">
                  {had && (
                    <div className="flex items-center gap-1 sm:mr-auto">
                      <button type="button" className={btn('quiet', 'bg-transparent ring-0')} disabled={busy} onClick={() => setAsking('reset')}>
                        <RotateCcw aria-hidden /> Reset progress
                      </button>
                      <button type="button" className={btn('quiet', 'bg-transparent text-destructive ring-0 hover:text-destructive')} disabled={busy}
                        onClick={() => setAsking('remove')}><Trash2 aria-hidden /> Remove target</button>
                    </div>
                  )}
                  <button type="submit" className={btn('brand', 'w-full sm:ml-auto sm:w-auto')} disabled={busy}>{had ? 'Save target' : 'Set target'}</button>
                </div>
              )}
            </Morph>
          </form>
        </Popup>
      </Dialog>
    </section>
  );
}
