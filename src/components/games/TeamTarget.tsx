import { useEffect, useState } from 'react';
import { ArrowLeftRight, RotateCcw, Target as TargetIcon } from 'lucide-react';
import type { GamesApi } from '@/lib/games/api';
import { ROLE_NAMES, type Target, type TargetPeriod, type TargetUnit } from '@/lib/games/rows';
import { amountOf, dayOf, endOfDay, shortDay, timeLeft } from '@/lib/games/target';
import { cn } from '@/lib/utils';
import { Dialog, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Popup } from './Popup';
import { btn, FIELD, useLatch } from './helpers';
import { TargetBar } from './TargetBar';

/* "Set target for team" on the Team page (19 December 2026, owner): HoDs and admins give every person on the team the same
   target, a number of batches or questions, ending in 7 days, a month or on a day they type. Reset progress starts everyone
   again from 0 now (the weekly reset); Remove target takes it away. The database (games.set_target) checks all of it. */

const ENDS: { value: TargetPeriod; label: string }[] = [
  { value: 'week', label: '7 days' },
  { value: 'month', label: '1 month' },
  { value: 'date', label: 'Pick a date' },
];

type Asking = { open: boolean; what: 'reset' | 'remove' };

export function TeamTarget({ api, target, onChange }: { api: GamesApi; target: Target | null; onChange: (t: Target | null) => void }) {
  const [unit, setUnit] = useState<TargetUnit>(target?.unit ?? 'batches');
  const [amount, setAmount] = useState(String(target?.amount ?? 6));
  const [period, setPeriod] = useState<TargetPeriod>(target?.period ?? 'week');
  const [date, setDate] = useState(target?.period === 'date' ? dayOf(target.endsAt) : '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [asking, setAsking] = useState<Asking | null>(null);
  const shown = useLatch(asking?.open ? asking : null);

  // a target loaded or saved elsewhere fills the form again
  useEffect(() => {
    if (!target) return;
    setUnit(target.unit);
    setAmount(String(target.amount));
    setPeriod(target.period);
    if (target.period === 'date') setDate(dayOf(target.endsAt));
  }, [target]);

  const save = async (reset: boolean) => {
    setError('');
    setNote('');
    const n = Number(amount);
    if (!Number.isInteger(n) || n < 1 || n > 10_000) { setError('Type a number from 1 to 10000.'); return; }
    const ends = period === 'date' ? endOfDay(date) : null;
    if (period === 'date' && !ends) { setError('Type the date the target ends.'); return; }
    setBusy(true);
    try {
      const t = await api.setTarget(unit, n, period, ends, reset || !target);
      onChange(t);
      setNote(reset ? `Everyone starts again from 0: ${amountOf(t.amount, t.unit)} each by ${shortDay(t.endsAt)}.` : `Target set: ${amountOf(t.amount, t.unit)} each by ${shortDay(t.endsAt)}.`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setError('');
    setNote('');
    setBusy(true);
    try {
      await api.clearTarget();
      onChange(null);
      setNote('The target was taken away.');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const today = dayOf(new Date().toISOString());
  const yearOn = dayOf(new Date(Date.now() + 365 * 86_400_000).toISOString());

  return (
    <section aria-labelledby="target-h" className="flex flex-col gap-4 rounded-[24px] bg-muted p-4 sm:p-6">
      <div className="flex flex-col gap-1">
        <h2 id="target-h" className="flex items-center gap-2 text-[15px] font-semibold text-foreground">
          <TargetIcon aria-hidden className="size-4 text-warm-meta" /> Set target for team
        </h2>
        <p className="text-[14px] text-warm-secondary" data-testid="target-now">
          {target
            ? <>Now: <b className="font-semibold text-foreground">{amountOf(target.amount, target.unit)}</b> each by {shortDay(target.endsAt)} · {timeLeft(target)}{target.setBy ? ` · set by ${target.setBy}` : ''}</>
            : 'No target yet. Everyone on the team gets the same one, and sees how far they are on Approve questions.'}
        </p>
      </div>

      <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void save(false); }}>
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-semibold text-warm-secondary">Each person checks</span>
            <input type="number" inputMode="numeric" min={1} max={10000} step={1} value={amount} aria-label="How many"
              onChange={(e) => { setAmount(e.target.value); setError(''); }}
              className={cn(FIELD, 'h-11 w-28 tabular-nums')} />
          </label>
          <button type="button" className={btn('card', 'min-w-[9.5rem] justify-between')} title="Click to change"
            aria-label={`${unit === 'batches' ? 'Batches' : 'Questions'} (click to change to ${unit === 'batches' ? 'questions' : 'batches'})`}
            onClick={() => setUnit((u) => (u === 'batches' ? 'questions' : 'batches'))}>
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
                  onChange={() => { setPeriod(o.value); setError(''); }} />
                {o.label}
              </label>
            ))}
            {period === 'date' && (
              <input type="date" aria-label="End date" value={date} min={today} max={yearOn} onChange={(e) => { setDate(e.target.value); setError(''); }}
                className={cn(FIELD, 'h-10 w-auto tabular-nums')} />
            )}
          </div>
        </fieldset>

        <div className="flex flex-wrap items-center gap-2">
          <button type="submit" className={btn('brand')} disabled={busy}>{target ? 'Save target' : 'Set target'}</button>
          {target && (
            <>
              <button type="button" className={btn('card')} disabled={busy} onClick={() => setAsking({ open: true, what: 'reset' })}>
                <RotateCcw aria-hidden /> Reset progress
              </button>
              <button type="button" className={btn('quiet', 'bg-transparent text-destructive hover:text-destructive')} disabled={busy}
                onClick={() => setAsking({ open: true, what: 'remove' })}>Remove target</button>
            </>
          )}
        </div>
      </form>

      {note && <p className="rounded-2xl bg-mint px-4 py-3 text-[14px] text-foreground" role="status">{note}</p>}
      {error && <p className="rounded-2xl bg-destructive/10 px-4 py-3 text-[14px] text-foreground" role="alert">{error}</p>}

      {target?.people && target.people.length > 0 && (
        <ul className="flex flex-col gap-1 rounded-2xl bg-card p-2" aria-label="How far each person is">
          {target.people.map((p) => (
            <li key={p.email} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 rounded-xl px-3 py-2 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)]">
              <div className="min-w-0">
                <p className="truncate text-[14px] font-semibold text-foreground">{p.name ?? p.email}</p>
                <p className="text-[12px] text-warm-meta">{ROLE_NAMES[p.role]}</p>
              </div>
              <TargetBar done={p.done} amount={target.amount} unit={target.unit} className="col-span-2 sm:col-span-1" />
            </li>
          ))}
        </ul>
      )}

      <Dialog open={!!asking?.open} onOpenChange={(o) => { if (!o) setAsking((a) => a && { ...a, open: false }); }}>
        <Popup className="max-w-md rounded-2xl bg-card">
          <DialogTitle className="pr-8">{shown?.what === 'remove' ? 'Remove the target?' : 'Start everyone again from 0?'}</DialogTitle>
          <DialogDescription>
            {shown?.what === 'remove'
              ? 'Nobody will have a target until one is set again.'
              : `Everyone's count goes back to 0 now${period === 'week' ? ', and the 7 days start again from today' : period === 'month' ? ', and the month starts again from today' : ''}.`}
          </DialogDescription>
          <div className="flex flex-col gap-2 sm:flex-row-reverse">
            <button type="button" className={btn(shown?.what === 'remove' ? 'danger' : 'brand', 'w-full sm:w-auto')}
              onClick={() => { const what = asking?.what; setAsking((a) => a && { ...a, open: false }); if (what === 'remove') void remove(); else void save(true); }}>
              {shown?.what === 'remove' ? 'Remove target' : 'Reset progress'}
            </button>
            <button type="button" className={btn('quiet', 'w-full sm:w-auto sm:mr-auto')} onClick={() => setAsking((a) => a && { ...a, open: false })}>Keep it</button>
          </div>
        </Popup>
      </Dialog>
    </section>
  );
}
