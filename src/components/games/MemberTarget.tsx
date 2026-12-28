import { useEffect, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import type { GamesApi } from '@/lib/games/api';
import type { Target } from '@/lib/games/rows';
import { amountOf } from '@/lib/games/target';
import { cn } from '@/lib/utils';
import { Dialog, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Popup } from './Popup';
import { btn, FIELD, useLatch } from './helpers';
import { Morph } from './shared';

/* One member's own settings, from their row under the team's target (28 December 2026, owner): their own target number, their
   own most batches a day (both blank: the team's), and resetting their progress alone. HoDs and admins only. */

type Person = NonNullable<Target['people']>[number];

/** A typed number: null when blank, NaN when it isn't a whole number from 1 to `top`. */
export const typedNumber = (typed: string, top: number) => {
  const t = typed.trim();
  if (!t) return null;
  const n = Number(t);
  return Number.isInteger(n) && n >= 1 && n <= top ? n : NaN;
};

export function MemberTarget({ api, target, person, onChange, onDone, onClose }: {
  api: GamesApi; target: Target | null; /** Whose settings are open; null: shut. */ person: Person | null;
  onChange: (t: Target | null) => void; /** What was done, to say on the page. */ onDone: (note: string) => void; onClose: () => void;
}) {
  const [amount, setAmount] = useState('');
  const [max, setMax] = useState('');
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // the popup keeps the person it opened with while it closes
  const shown = useLatch(person);
  const email = person?.email;

  useEffect(() => {
    if (!person) return;
    setAmount(String(person.ownAmount ?? ''));
    setMax(String(person.ownMax ?? ''));
    setAsking(false);
    setError('');
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only on opening, not when the target is read again meanwhile
  }, [email]);

  const name = shown?.name ?? shown?.email ?? '';
  const run = async (change: () => Promise<Target | null>, done: string) => {
    setError('');
    setBusy(true);
    try {
      onChange(await change());
      onDone(done);
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
      setAsking(false);
    }
  };
  const save = () => {
    const a = typedNumber(amount, 10_000);
    const m = typedNumber(max, 1000);
    if (Number.isNaN(a)) { setError('Their target is a number from 1 to 10000, or blank for the team’s.'); return; }
    if (Number.isNaN(m)) { setError('Batches a day is a number from 1 to 1000, or blank for the team’s.'); return; }
    void run(() => api.setMemberTarget(shown!.email, a, m), `Saved for ${name}.`);
  };

  const label = 'text-[13px] font-semibold text-warm-secondary';
  const teamMax = target?.people ? target.maxBatches : null;
  const unit = target?.unit ?? 'batches';

  return (
    <Dialog open={!!person} onOpenChange={(o) => { if (!o && !busy) onClose(); }}>
      <Popup className="max-w-md gap-5 rounded-2xl bg-card">
        <div className="flex flex-col gap-1.5">
          <DialogTitle className="pr-8">{name}</DialogTitle>
          <DialogDescription>
            {shown && target ? `${shown.done} of ${amountOf(shown.amount ?? target.amount, unit)} so far. ` : ''}Leave a box blank to use the team’s.
          </DialogDescription>
        </div>
        <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); save(); }}>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5">
              <span className={label}>Their target ({unit})</span>
              <input type="text" inputMode="numeric" value={amount} placeholder={`Team: ${target?.amount ?? ''}`}
                onChange={(e) => { setAmount(e.target.value); setError(''); }} className={cn(FIELD, 'h-11 w-full tabular-nums')} />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className={label}>Most batches a day</span>
              <input type="text" inputMode="numeric" value={max} placeholder={teamMax ? `Team: ${teamMax}` : 'No limit'}
                onChange={(e) => { setMax(e.target.value); setError(''); }} className={cn(FIELD, 'h-11 w-full tabular-nums')} />
            </label>
          </div>
          {error && <p className="rounded-2xl bg-destructive/10 px-4 py-3 text-[14px] text-foreground" role="alert">{error}</p>}
          <Morph step={asking ? 'reset' : 'form'}>
            {asking ? (
              <div className="flex flex-col gap-3 rounded-2xl bg-muted p-4" role="group" aria-label={`Start ${name} again from 0?`}>
                <div className="flex flex-col gap-1">
                  <p className="text-[15px] font-semibold text-foreground">Start {name} again from 0?</p>
                  <p className="text-[14px] text-warm-secondary">Only their count towards this target. Nothing they approved or rejected is undone.</p>
                </div>
                <div className="flex flex-col gap-2 sm:flex-row-reverse">
                  <button type="button" className={btn('brand', 'w-full sm:w-auto')} disabled={busy}
                    onClick={() => void run(() => api.resetMember(shown!.email), `${name} starts again from 0.`)}>Yes, reset</button>
                  <button type="button" className={btn('quiet', 'w-full sm:w-auto sm:mr-auto')} onClick={() => setAsking(false)}>Keep it</button>
                </div>
              </div>
            ) : (
              <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center">
                <button type="button" className={btn('quiet', 'bg-transparent ring-0 sm:mr-auto')} disabled={busy} onClick={() => setAsking(true)}>
                  <RotateCcw aria-hidden /> Reset their progress
                </button>
                <button type="submit" className={btn('brand', 'w-full sm:w-auto')} disabled={busy}>Save</button>
              </div>
            )}
          </Morph>
        </form>
      </Popup>
    </Dialog>
  );
}
