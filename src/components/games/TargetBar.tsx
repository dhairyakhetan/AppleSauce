import { Check } from 'lucide-react';
import type { Target, TargetUnit } from '@/lib/games/rows';
import { amountOf, share, shortDay, timeLeft } from '@/lib/games/target';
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

/** Approve questions: the person's own target, one quiet line. Nothing when no target is set, or for an HoD or admin (only members work towards it). */
export function TargetLine({ target }: { target: Target | null | undefined }) {
  if (!target || target.mine === null) return null;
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
