import { useEffect, useState } from 'react';
import { ArrowLeftRight, RotateCcw, Target as TargetIcon } from 'lucide-react';
import type { GamesApi } from '@/lib/games/api';
import { type Target, type TargetPeriod, type TargetUnit } from '@/lib/games/rows';
import { amountOf, dayOf, endFor, endOfDay, indiaDayOf, longDay, shortDay, timeLeft } from '@/lib/games/target';
import { cn } from '@/lib/utils';
import { Dialog, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Popup } from './Popup';
import { btn, CARD, FIELD, useLatch } from './helpers';
import { FadeAway, Morph } from './shared';
import { Picker } from './Picker';
import { TargetBar } from './TargetBar';

/* "Set target for team" on the Team page (19 December 2026, owner): HoDs and admins give every person on the team the same
   target, a number of batches or questions, ending in 7 days, a month or on a day they type. The page shows the target now
   and how far each person is; the "Set target" button opens a popup with the form (20 December 2026, owner). Saving keeps
   everyone's count, whatever the number becomes (a count past the target shows as "8 of 6 batches"); Reset progress starts
   everyone again from 0 now (the weekly reset); Remove target takes it away. Both ask first, in the popup. The database
   (games.set_target) checks all of it. */

const ENDS: { value: TargetPeriod; label: string }[] = [
  { value: 'week', label: 'Every week' },
  { value: 'month', label: 'Every month' },
  { value: 'date', label: 'Pick a date' },
];

/** A 7 day or 1 month target starts again by itself when it ends (games.target_round), so no reset is needed each week. */
const AGAIN: Record<TargetPeriod, string> = { week: ' · every week', month: ' · every month', date: '' };

type Asking = 'reset' | 'remove' | null;

export function TeamTarget({ api, target, onChange }: { api: GamesApi; target: Target | null; onChange: (t: Target | null) => void }) {
  const [open, setOpen] = useState(false);
  const [unit, setUnit] = useState<TargetUnit>('batches');
  const [amount, setAmount] = useState('6');
  const [period, setPeriod] = useState<TargetPeriod>('week');
  const [date, setDate] = useState('');
  /** Starts on, for a week or month (20 December 2026, owner): 'keep' (an existing target's start), 'today', or one of the
   * next 3 days (its first moment, YYYY-MM-DD). */
  const [startDay, setStartDay] = useState('today');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [asking, setAsking] = useState<Asking>(null);
  // the popup keeps the target it opened with while it closes (a removed one stays named until it is gone)
  const had = useLatch(open ? { t: target } : null)?.t ?? target;

  // each opening starts from the target as it is now
  useEffect(() => {
    if (!open) return;
    setUnit(target?.unit ?? 'batches');
    setAmount(String(target?.amount ?? 6));
    setPeriod(target?.period ?? 'week');
    setDate(target?.period === 'date' ? indiaDayOf(target.endsAt) : '');
    setStartDay(target ? 'keep' : 'today');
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
    setBusy(true);
    try {
      const t = await api.setTarget(unit, n, period, ends, reset || !target, startIso);
      onChange(t);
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
  // Starts on: today, or the first moment of one of the next 3 days, each with its day of the week
  const startOptions = [
    ...(target ? [{ value: 'keep', label: `Keep: ${shortDay(target.startsAt)}` }] : []),
    { value: 'today', label: `Today, ${shortDay(new Date().toISOString())}` },
    ...[1, 2, 3].map((k) => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + k); return { value: dayOf(d.toISOString()), label: shortDay(d.toISOString()) }; }),
  ];
  const repeats = period !== 'date';
  const startIso = !repeats || startDay === 'keep' ? null : startDay === 'today' ? new Date().toISOString() : new Date(`${startDay}T00:00:00`).toISOString();
  const yearOn = dayOf(new Date(Date.now() + 365 * 86_400_000).toISOString());
  // when it would end: Save keeps the start (so the count), a new target or a reset starts now
  const savedEnd = endFor(period, startIso ?? (target ? target.startsAt : Date.now()), date);
  const resetEnd = endFor(period, startIso ?? Date.now(), date);
  const passed = !!savedEnd && new Date(savedEnd).getTime() <= Date.now();

  return (
    <section aria-labelledby="target-h" className={cn(CARD, 'flex flex-col gap-4 p-4 sm:p-6')}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h2 id="target-h" className="flex items-center gap-2 text-[15px] font-semibold text-foreground">
            <TargetIcon aria-hidden className="size-4 text-warm-meta" /> Set target for team
          </h2>
          <p className="text-[14px] text-warm-secondary" data-testid="target-now">
            {target
              ? <><b className="font-semibold text-foreground">{amountOf(target.amount, target.unit)}</b> each member{AGAIN[target.period]} · ends {longDay(target.endsAt, target.period === 'date')} · {timeLeft(target)}{target.setBy ? ` · set by ${target.setBy}` : ''}</>
              : 'No target yet. Every member gets the same one, and sees how far they are on Approve questions. HoDs and admins aren\'t counted.'}
          </p>
        </div>
        <button type="button" className={btn(target ? 'card' : 'brand', 'shrink-0')} onClick={() => { setNote(''); setOpen(true); }}>
          {target ? 'Change target' : 'Set target'}
        </button>
      </div>

      {note && <FadeAway key={note} onGone={() => setNote('')}><p className="rounded-2xl bg-mint px-4 py-3 text-[14px] text-foreground" role="status">{note}</p></FadeAway>}

      {target?.people && target.people.length > 0 && (
        <ul className="-mx-1 flex flex-col divide-y divide-border border-t border-border" aria-label="How far each person is">
          {target.people.map((p) => (
            <li key={p.email} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 px-1 py-3 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)]">
              <p className="min-w-0 truncate text-[14px] font-semibold text-foreground">{p.name ?? p.email}</p>
              <TargetBar done={p.done} amount={target.amount} unit={target.unit} className="col-span-2 sm:col-span-1" />
            </li>
          ))}
        </ul>
      )}

      <Dialog open={open} onOpenChange={(o) => { if (!busy) setOpen(o); }}>
        <Popup className="max-w-md rounded-2xl bg-card">
          <DialogTitle className="pr-8">{had ? 'Change the team’s target' : 'Set a target for the team'}</DialogTitle>
          <DialogDescription>Every member gets the same target and sees how far they are on Approve questions. HoDs and admins aren’t counted.</DialogDescription>

          <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void save(false); }}>
            <div className="flex flex-wrap items-end gap-3">
              <label className="flex flex-col gap-1">
                <span className="text-[12px] font-semibold text-warm-secondary">Each person checks</span>
                <input type="number" inputMode="numeric" min={1} max={10000} step={1} value={amount} aria-label="How many"
                  onChange={(e) => { setAmount(e.target.value); setError(''); setAsking(null); }}
                  className={cn(FIELD, 'h-11 w-28 tabular-nums')} />
              </label>
              <button type="button" className={btn('card', 'min-w-[9.5rem] justify-between')} title="Click to change"
                aria-label={`${unit === 'batches' ? 'Batches' : 'Questions'} (click to change to ${unit === 'batches' ? 'questions' : 'batches'})`}
                onClick={() => { setUnit((u) => (u === 'batches' ? 'questions' : 'batches')); setAsking(null); }}>
                {unit === 'batches' ? 'batches' : 'questions'} <ArrowLeftRight aria-hidden className="text-warm-meta" />
              </button>
            </div>

            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1 text-[12px] font-semibold text-warm-secondary">Ends</legend>
              <div className="flex flex-wrap items-center gap-2">
                {ENDS.map((o) => (
                  <label key={o.value} className={cn('tap-44 inline-flex min-h-10 cursor-pointer items-center rounded-full px-4 text-[14px] font-semibold ring-1 transition-colors focus-within:ring-2 focus-within:ring-focus',
                    period === o.value ? 'bg-panel text-background ring-panel' : 'bg-card text-foreground ring-border hover:ring-warm-meta')}>
                    <input type="radio" name="target-ends" value={o.value} checked={period === o.value} className="sr-only"
                      onChange={() => { setPeriod(o.value); setError(''); setAsking(null); }} />
                    {o.label}
                  </label>
                ))}
                {repeats && (
                  <span className="flex items-center gap-2">
                    <label htmlFor="target-starts" className="whitespace-nowrap text-[13px] font-semibold text-warm-secondary">Starts on:</label>
                    <Picker id="target-starts" look="field" label="Starts on" value={startDay} options={startOptions}
                      onPick={(v) => { setStartDay(v); setError(''); setAsking(null); }} />
                  </span>
                )}
                {period === 'date' && (
                  <input type="date" aria-label="End date" value={date} min={today} max={yearOn} onChange={(e) => { setDate(e.target.value); setError(''); setAsking(null); }}
                    className={cn(FIELD, 'h-10 w-auto tabular-nums')} />
                )}
              </div>
              <p className={cn('text-[13px]', passed ? 'text-destructive' : 'text-warm-secondary')} data-testid="target-ends" aria-live="polite">
                {savedEnd
                  ? passed ? `That would end ${longDay(savedEnd, period === 'date')}, which has passed.` : `Ends ${longDay(savedEnd, period === 'date')}${period === 'date' ? '' : ', then starts again from 0 by itself'}`
                  : 'Type the day it ends.'}
              </p>
            </fieldset>

            {error && <p className="rounded-2xl bg-destructive/10 px-4 py-3 text-[14px] text-foreground" role="alert">{error}</p>}

            <Morph step={asking ?? 'form'}>
              {asking ? (
                <div className="flex flex-col gap-3 rounded-2xl bg-muted p-4" role="group" aria-label={asking === 'remove' ? 'Remove the target?' : 'Start everyone again from 0?'}>
                  <div className="flex flex-col gap-1">
                    <p className="text-[15px] font-semibold text-foreground">{asking === 'remove' ? 'Remove the target?' : 'Start everyone again from 0?'}</p>
                    <p className="text-[14px] text-warm-secondary">
                      {asking === 'remove'
                        ? 'Nobody will have a target until one is set again.'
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
                <div className="flex flex-col gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <button type="submit" className={btn('brand')} disabled={busy}>{had ? 'Save target' : 'Set target'}</button>
                    {had && (
                      <>
                        <button type="button" className={btn('card')} disabled={busy} onClick={() => setAsking('reset')}>
                          <RotateCcw aria-hidden /> Reset progress
                        </button>
                        <button type="button" className={btn('quiet', 'bg-transparent text-destructive ring-0 hover:text-destructive')} disabled={busy}
                          onClick={() => setAsking('remove')}>Remove target</button>
                      </>
                    )}
                  </div>
                  {had && <p className="text-[13px] text-warm-meta">{startIso
                    ? 'A new start day counts everyone from 0 from then.'
                    : 'Saving keeps everyone\'s count as it is. Only Reset progress starts it again from 0.'}</p>}
                </div>
              )}
            </Morph>
          </form>
        </Popup>
      </Dialog>
    </section>
  );
}
