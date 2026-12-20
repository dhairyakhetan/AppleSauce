import { Check } from 'lucide-react';
import type { Checked, Target, TargetUnit } from '@/lib/games/rows';
import { amountOf, share, shortDay, timeLeft } from '@/lib/games/target';
import { plural } from './helpers';
import { cn } from '@/lib/utils';

/** How far one person is: a thin bar that fills in the brand colour (green once reached) and "2 of 6 batches". */
export function TargetBar({ done, amount, unit, className }: { done: number; amount: number; unit: TargetUnit; className?: string }) {
  const reached = done >= amount;
  return (
    <div className={cn('flex min-w-0 items-center gap-3', className)}>
      <div className="h-1.5 min-w-16 flex-1 overflow-hidden rounded-full bg-foreground/10" role="progressbar" aria-valuemin={0} aria-valuemax={amount} aria-valuenow={Math.min(done, amount)}
        aria-label={`${done} of ${amountOf(amount, unit)}`}>
        <div className={cn('h-full origin-left rounded-full transition-transform duration-500 ease-out motion-reduce:transition-none', reached ? 'bg-mint-solid' : 'bg-brand')}
          style={{ transform: `scaleX(${share(done, amount)})` }} />
      </div>
      <span className={cn('flex shrink-0 items-center gap-1 text-[13px] tabular-nums', reached ? 'font-semibold text-success-subtle-text' : 'text-warm-secondary')}>
        {reached && <Check aria-hidden className="size-3.5" />}
        {done} of {amountOf(amount, unit)}
      </span>
    </div>
  );
}

/** Approve questions: what the person has checked, always (20 December 2026, owner): a member with a target sees it against
 * the target; everyone else (no target yet, or an HoD or admin, who don't work towards it) sees their own counts. */
export function TargetLine({ target, checked }: { target: Target | null | undefined; checked?: Checked }) {
  if (!target || target.mine === null) {
    if (!checked) return null;
    return (
      <p className="px-1 text-[13px] text-warm-secondary" data-testid="my-checked">
        {checked.batchesAll
          ? <>You've checked <b className="font-semibold text-foreground">{plural(checked.batchesWeek, 'batch', 'batches')}</b> in the last 7 days · {checked.batchesAll} all time</>
          : 'You haven\'t checked a batch yet.'}
      </p>
    );
  }
  const later = new Date(target.startsAt).getTime() > Date.now();
  if (later) {
    return (
      <p className="px-1 text-[13px] font-semibold text-foreground" data-testid="my-target">
        Your target <span className="font-normal text-warm-meta">· {amountOf(target.amount, target.unit)}, starts {shortDay(target.startsAt)}</span>
      </p>
    );
  }
  const ended = new Date(target.endsAt).getTime() <= Date.now();
  const reached = target.mine >= target.amount;
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-1" data-testid="my-target">
      <p className="text-[13px] font-semibold text-foreground">
        {reached ? 'Target reached' : ended ? 'Last target' : 'Your target'}{' '}
        <span className="font-normal text-warm-meta">· {ended ? timeLeft(target) : `ends ${shortDay(target.endsAt)} · ${timeLeft(target)}`}</span>
      </p>
      <TargetBar done={target.mine} amount={target.amount} unit={target.unit} className="min-w-[12rem] flex-1 sm:max-w-md" />
    </div>
  );
}
